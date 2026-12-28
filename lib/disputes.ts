/**
 * Disputes (stories 4.05–4.06): the buyer's side of a settled workflow, as
 * pure code.
 *
 * Every product rule of the receipt panel lives here — who may act, on which
 * step, until when, what a stranger holding a shared trace link may see, and
 * how far each dispute's receipt may vouch for its refund and rating — so the
 * components that draw it decide nothing. The panel renders `disputeView`'s
 * answer, each disputed step carrying `disputeReceipt`'s; the dialog runs
 * `raiseDispute` and switches on `disputeErrorCode`.
 *
 * The wallet signature is the only credential for raising one. No account and
 * no task token authorizes it (the token only scopes the READ): the backend
 * checks the signer against the payer it recorded at settlement, and so does
 * this module before offering anything.
 */

import {
  ApiError,
  GET_TIMEOUT_MS,
  buildOpenDispute,
  ensure,
  fetchWithTimeout,
  httpError,
  post,
  submitSigned,
  taskAuthHeaders,
} from "./api";
import type { ExplorerNetwork } from "./contract-addresses";
import { pinnedEscrowV3Asset, pinnedEscrowV3Id } from "./escrow-v3-address";
import { DISPUTE_READ_GRANT_HEADER } from "./dispute-read-grant";
import { STROOPS_PER_UNIT, formatSettled, parseStroops } from "./money";
import { reconcileSettlement } from "./reconcile";
import type { RegisterOutcome } from "./register-submit";
import { signAndSubmit } from "./sign-submit";
import type { FriendlyError } from "./wallet-errors";
import {
  XdrMismatch,
  assertInvocation,
  assertSameTransaction,
  sha256Hex,
} from "./xdr-guard";
import type {
  CreditPolicy,
  Dispute,
  DisputeArtifact,
  DisputeChallenge,
  DisputeChallengeReq,
  DisputeErrorCode,
  DisputePanelView,
  DisputeReceiptView,
  DisputeStatus,
  DisputeViewer,
  OpenDisputeReq,
  SealKind,
  SealState,
  SettlementRemainder,
  SettlementState,
  SettlementStepView,
  SettlementView,
  StepDisputeState,
  StepPayout,
  SubmitResult,
  TaskDisputes,
  WireAmount,
} from "./types";
import { readSettlementState } from "./settlement-state";
import { readSealKind, readSealState } from "./seal-state";

/**
 * The longest reason the dialog accepts, after trimming. The backend allows
 * more; this is the product's bound — a paragraph about what went wrong, not
 * an essay — counted in UTF-16 units exactly as a textarea's `maxLength` is,
 * so the counter under the field and this check can never disagree.
 */
export const MAX_DISPUTE_REASON_CHARS = 500;

/**
 * A dispute refused, carrying its contract code, a message fit to show the
 * buyer, and — for `duplicate_dispute` alone — the dispute that already
 * exists.
 *
 * Thrown on the client before anything reaches the network, carrying the code
 * the server would have answered with; and by `openDispute` for the server's
 * own refusals whose body says more than its code. Not an `ApiError` either
 * way: an early refusal made no request, so there is no status to report,
 * and a fabricated one would read as the server's verdict. It exists so the
 * dialog handles every refusal through the same `disputeErrorCode` switch —
 * a bad reason lands under the field whether the dialog or the backend
 * caught it.
 */
export class DisputeRefusal extends Error {
  readonly code: DisputeErrorCode;
  /**
   * On `duplicate_dispute`, the step's original dispute as the 409 body
   * carried it, so the page can show it without a second read; null when the
   * body held none this build can read, and on every other code.
   */
  readonly dispute: Dispute | null;

  constructor(
    code: DisputeErrorCode,
    message: string,
    opts: { dispute?: Dispute | null; cause?: unknown } = {},
  ) {
    super(
      message,
      opts.cause === undefined ? undefined : { cause: opts.cause },
    );
    this.name = "DisputeRefusal";
    this.code = code;
    this.dispute = opts.dispute ?? null;
  }
}

const DISPUTE_ERROR_CODES: ReadonlySet<string> = new Set([
  "reason_invalid",
  "reason_required",
  "unknown_job",
  "signature_malformed",
  "challenge_expired",
  "not_the_payer",
  "dispute_window_closed",
  "step_not_settled",
  "nothing_was_charged",
  "duplicate_dispute",
  "rate_limited",
  "hold_not_held",
  "dispute_offchain",
  "escrow_unpinned",
] satisfies DisputeErrorCode[]);

const isDisputeErrorCode = (v: unknown): v is DisputeErrorCode =>
  typeof v === "string" && DISPUTE_ERROR_CODES.has(v);

/**
 * The dispute-contract code behind a rejection, or null when the failure is
 * not one the contract names: a network drop, a client-side timeout, a
 * malformed payload, a wallet that refused to sign, or a code invented by a
 * backend newer than this build.
 *
 * A 429 is `rate_limited` whatever its body says. The limiter can answer from
 * a proxy in front of the backend, without the envelope, and the right screen
 * — wait, then try again — does not depend on who said it.
 */
export function disputeErrorCode(err: unknown): DisputeErrorCode | null {
  if (err instanceof DisputeRefusal) return err.code;
  if (!(err instanceof ApiError)) return null;
  if (isDisputeErrorCode(err.code)) return err.code;
  return err.status === 429 ? "rate_limited" : null;
}

// ── response guards ─────────────────────────────────────────────
//
// Local rather than in lib/guards.ts because nothing else reads these shapes,
// and in the same spirit: a payload the panel would compute with or render
// wrongly fails here, into the hook's error state, instead of mid-render.

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

const isStr = (v: unknown): v is string => typeof v === "string";

/** A string or an explicit null. Absent is refused too: every shape here was
 * born with these keys (the backend serialises `None` as null), so a missing
 * one is a broken payload, and letting it through would hand the panel an
 * `undefined` its `=== null` checks do not expect. */
const isNullableStr = (v: unknown): v is string | null =>
  v === null || isStr(v);

/** A finite number or an explicit null, on `isNullableStr`'s terms. */
const isNullableNum = (v: unknown): v is number | null =>
  v === null || isNum(v);

const isBool = (v: unknown): v is boolean => typeof v === "boolean";

/** A boolean or an explicit null, on `isNullableStr`'s terms. */
const isNullableBool = (v: unknown): v is boolean | null =>
  v === null || typeof v === "boolean";

/**
 * The deliberate exception to the rule above, for fields a shape gained after
 * it was born: this client deploys on merge and the backend does not, so it
 * meets answers that predate them. ABSENT passes — it means "not known" — but
 * a key that is present must still pass `guard`: `rating_confirmed: "false"`
 * is truthy, and a string amount is not one the receipt can print as paid.
 */
const isAbsentOr = (v: unknown, guard: (x: unknown) => boolean): boolean =>
  v === undefined || guard(v);

/** A step index is sent back to the server in the challenge, so it must be
 * the integer the settlement record holds — never a float that rounds. */
const isStepIndex = (v: unknown): v is number =>
  isNum(v) && Number.isInteger(v) && v >= 0;

/** Checked as a set: the status picks the badge and the copy beside it, and
 * an unlisted one would render as though nothing had happened to it. */
const DISPUTE_STATUSES: ReadonlySet<string> = new Set([
  "open",
  "upheld",
  "crediting",
  "credited",
  "rejected",
  "resolving",
  "refunded",
] satisfies Dispute["status"][]);

/** The policy is shown to the buyer as the terms they dispute under, so a
 * value the copy cannot state truthfully is refused rather than drawn: the
 * literals are checked exactly, and they must belong together. Escrow v2's
 * platform credit carries a fraction; escrow v3's held payout carries none
 * — the arbiter decides the share — and states the most it may refund. A
 * mix of the two is neither, and the settlement carrying it is refused. */
function isCreditPolicy(v: unknown): v is CreditPolicy {
  if (!isRecord(v)) return false;
  if (v.funded_by === "platform") {
    return (
      isNum(v.credited_fraction) &&
      v.credited_fraction >= 0 &&
      v.credited_fraction <= 1 &&
      v.adjudicated_by === "platform"
    );
  }
  return (
    v.funded_by === "escrow" &&
    v.credited_fraction === null &&
    v.adjudicated_by === "arbiter" &&
    isNum(v.max_refund_bps) &&
    Number.isInteger(v.max_refund_bps) &&
    v.max_refund_bps > 0 &&
    v.max_refund_bps <= 10_000
  );
}

/** An amount of money that moved: a finite number no smaller than zero, or
 * an explicit null. A negative payout or refund is not a figure a receipt
 * can print as paid, so the settlement carrying one is refused whole. */
const isNullableAmount = (v: unknown): v is number | null =>
  v === null || (isNum(v) && v >= 0);

/** `delivered` strictly boolean: it decides whether a step can be disputed at
 * all, and the string "false" is truthy. Escrow v2's payout fields are
 * optional — a v1 backend sends neither — and typed whenever they are sent. */
/** An exact amount (`money.Amount`) — whole, non-negative stroops and the
 *  backend's display string — or an explicit null. */
const isNullableWireAmount = (v: unknown): boolean =>
  v === null ||
  (isRecord(v) && parseStroops(v.stroops) !== null && isStr(v.display));

/** The settlement's totals: `charged` always, the rest exact or null. */
const isSettlementTotals = (v: unknown): boolean =>
  v === null ||
  (isRecord(v) &&
    isRecord(v.charged) &&
    isNullableWireAmount(v.charged) &&
    isNullableWireAmount(v.authorized) &&
    isNullableWireAmount(v.planned) &&
    isNullableWireAmount(v.returned) &&
    isNullableWireAmount(v.surplus));

/** The settlement's asset: a code, an optional issuer and decimals. */
const isNullableAsset = (v: unknown): boolean =>
  v === null ||
  (isRecord(v) &&
    isStr(v.code) &&
    isAbsentOr(v.issuer, isNullableStr) &&
    isAbsentOr(v.decimals, isNullableNum));

/** A share in basis points, as escrow v3's `resolve` takes it: a whole
 *  number from 0 to 10000, or an explicit null. */
const isNullableBps = (v: unknown): v is number | null =>
  v === null || (isNum(v) && Number.isInteger(v) && v >= 0 && v <= 10_000);

/** An escrow generation: a whole number, or an explicit null. */
const isNullableVersion = (v: unknown): v is number | null =>
  v === null || (isNum(v) && Number.isInteger(v) && v > 0);

/** One ledger v3 rating: a whole 0–100 and, when sent, its transaction. */
const isNullableRatingEntry = (v: unknown): boolean =>
  v === null ||
  (isRecord(v) &&
    isNum(v.rating) &&
    Number.isInteger(v.rating) &&
    v.rating >= 0 &&
    v.rating <= 100 &&
    isAbsentOr(v.tx, isNullableStr));

/** A step's ledger v3 ratings. `rateable` strictly boolean: it decides
 *  whether the buyer is offered the prompt, and the string "false" is
 *  truthy. */
const isNullableStepRating = (v: unknown): boolean =>
  v === null ||
  (isRecord(v) &&
    isNullableRatingEntry(v.auto) &&
    isNullableRatingEntry(v.buyer) &&
    typeof v.rateable === "boolean");

function isSettlementStep(v: unknown): v is SettlementStepView {
  return (
    isRecord(v) &&
    isStepIndex(v.step_index) &&
    isStr(v.agent_id) &&
    isNullableStr(v.agent_name) &&
    isNum(v.price_usdc) &&
    typeof v.delivered === "boolean" &&
    isNum(v.creditable_usdc) &&
    isNullableStr(v.output_summary) &&
    isAbsentOr(v.paid_usdc, isNullableAmount) &&
    isAbsentOr(v.receipt_id_hex, isNullableStr) &&
    isAbsentOr(v.unpaid_reason, isNullableStr) &&
    // The exact figures, when sent, are whole stroops or nothing: a price
    // of 1.5 stroops is unprintable, and the step is refused with it.
    isAbsentOr(v.payee, isNullableStr) &&
    isAbsentOr(v.payee_role, isNullableStr) &&
    isAbsentOr(v.planned, isNullableWireAmount) &&
    isAbsentOr(v.charged, isNullableWireAmount) &&
    isAbsentOr(v.returned, isNullableWireAmount) &&
    // Escrow v3's hold, when sent. The state is any string — `holdView`
    // reads one this build cannot name as unknown — but a release time that
    // is not a number would put a countdown on a guess.
    isAbsentOr(v.hold_id_hex, isNullableStr) &&
    isAbsentOr(v.hold_state, isNullableStr) &&
    isAbsentOr(v.release_after, isNullableNum) &&
    isAbsentOr(v.release_tx, isNullableStr) &&
    isAbsentOr(v.dispute_tx, isNullableStr) &&
    isAbsentOr(v.resolve_tx, isNullableStr) &&
    isAbsentOr(v.refund_bps, isNullableBps) &&
    isAbsentOr(v.held, isNullableWireAmount) &&
    isAbsentOr(v.refund, isNullableWireAmount) &&
    isAbsentOr(v.paid_out, isNullableWireAmount) &&
    isAbsentOr(v.rating, isNullableStepRating)
  );
}

function isSettlement(v: unknown): v is SettlementView {
  return (
    isRecord(v) &&
    isStr(v.job_id_hex) &&
    isStr(v.payer) &&
    isNum(v.settled_at) &&
    isNum(v.window_closes_at) &&
    isNum(v.settled_usdc) &&
    isNullableStr(v.charge_tx) &&
    isNullableStr(v.proof_tx) &&
    Array.isArray(v.steps) &&
    v.steps.every(isSettlementStep) &&
    isCreditPolicy(v.policy) &&
    isAbsentOr(v.returned_usdc, isNullableAmount) &&
    isAbsentOr(v.totals, isSettlementTotals) &&
    isAbsentOr(v.asset, isNullableAsset) &&
    isAbsentOr(v.escrow_version, isNullableVersion) &&
    isAbsentOr(v.escrow_contract, isNullableStr)
  );
}

/** A dispute in every respect but its status, which is judged separately so
 * a status this build has never heard of costs the receipt nothing. */
type UnjudgedDispute = Omit<Dispute, "status"> & { status: string };

function isDisputeRow(v: unknown): v is UnjudgedDispute {
  return (
    isRecord(v) &&
    isStr(v.id) &&
    isStr(v.job_id_hex) &&
    isStr(v.task_id) &&
    isStepIndex(v.step_index) &&
    isStr(v.agent_id) &&
    isStr(v.payer) &&
    isStr(v.reason) &&
    isStr(v.status) &&
    isNum(v.charged_usdc) &&
    isNum(v.creditable_usdc) &&
    isNum(v.opened_at) &&
    isNullableNum(v.resolved_at) &&
    isNullableStr(v.refund_tx) &&
    isNullableStr(v.rating_tx) &&
    // Story 4.06's fields: optional, and typed whenever they are sent.
    isAbsentOr(v.credited_usdc, isNullableNum) &&
    isAbsentOr(v.updated_at, isNullableNum) &&
    isAbsentOr(v.rating_confirmed, isNullableBool) &&
    isAbsentOr(v.rejection_reason, isNullableStr) &&
    isAbsentOr(v.refund_confirmed, isNullableBool) &&
    // D-067's: strictly boolean, since it decides whether the payer is
    // offered a wallet signature, and the string "false" is truthy.
    isAbsentOr(v.reason_withheld, isBool) &&
    // Escrow v3's (S2-30): optional, typed whenever sent.
    isAbsentOr(v.escrow_version, isNullableVersion) &&
    isAbsentOr(v.hold_id_hex, isNullableStr) &&
    isAbsentOr(v.open_tx, isNullableStr) &&
    isAbsentOr(v.resolve_tx, isNullableStr) &&
    isAbsentOr(v.refund_bps, isNullableBps) &&
    isAbsentOr(v.refund, isNullableWireAmount) &&
    isAbsentOr(v.paid, isNullableWireAmount)
  );
}

function isDispute(v: unknown): v is Dispute {
  return isDisputeRow(v) && DISPUTE_STATUSES.has(v.status);
}

/**
 * One dispute row as this build can use it, or null when it cannot use it at
 * all — so a row it fails to read costs that row and never the receipt.
 *
 * `isAbsentOr` buys forward-compatibility for a few FIELDS and nothing else,
 * but this client deploys ahead of the backend in both directions: a newer
 * backend that names a new status, or widens a field, would otherwise fail
 * `ensure` and lose the whole payload — the settlement, every step and every
 * other dispute — and, because the panel keeps its last snapshot on error, go
 * on polling and failing every five seconds under a permanent banner.
 *
 * A status this build cannot name is kept as `open`. Dropping the row would
 * show the step as disputable again and walk the buyer into a
 * `duplicate_dispute`; mapping it to any outcome would claim one. "Raised,
 * awaiting a decision" is what is certainly true of it, and it is the status
 * that claims the least: no refund, no rating, no rejection, no final amount.
 *
 * The settlement is NOT treated this way. A step's price or a credited
 * fraction that this build cannot read is unprintable, not merely unknown,
 * and a receipt is worth nothing if its figures are guesses.
 */
function acceptedDispute(v: unknown): Dispute | null {
  if (isDispute(v)) return v;
  if (isDisputeRow(v)) return { ...v, status: "open" };
  return null;
}

/** The answer as it arrives: every dispute row still unjudged. */
type RawTaskDisputes = Omit<
  TaskDisputes,
  "disputes" | "settlement_state" | "seal" | "seal_kind"
> & {
  disputes: unknown[];
  settlement_state?: string | null;
  seal?: string | null;
  seal_kind?: string | null;
};

/**
 * `settlement` is checked only when the key is present. Absent is a backend
 * that predates the field — the panel hides — while `null` is that backend's
 * real answer that nothing has settled yet. Both are valid; a malformed
 * settlement is not, and neither is a `now` that is not a number, since the
 * window is judged on it.
 *
 * The dispute rows are only required to BE a list here; each is judged on its
 * own by `acceptedDispute`, so one row this build cannot read never costs the
 * whole answer.
 */
function isTaskDisputes(v: unknown): v is RawTaskDisputes {
  return (
    isRecord(v) &&
    isStr(v.task_id) &&
    isNullableNum(v.window_closes_at) &&
    (v.now === undefined || isNum(v.now)) &&
    (v.settlement === undefined ||
      v.settlement === null ||
      isSettlement(v.settlement)) &&
    Array.isArray(v.disputes) &&
    // Any string: one this build cannot name is read by
    // `readSettlementState`, never a reason to lose the receipt.
    isAbsentOr(v.settlement_state, isNullableStr) &&
    // Likewise the seal (`readSealState`), and its transaction hash.
    isAbsentOr(v.seal, isNullableStr) &&
    isAbsentOr(v.seal_kind, isNullableStr) &&
    isAbsentOr(v.proof_tx, isNullableStr)
  );
}

/** A non-empty nonce: the message is checked to END with it, and an empty one
 * would make that check pass for any message at all. */
function isDisputeChallenge(v: unknown): v is DisputeChallenge {
  return (
    isRecord(v) &&
    isStr(v.message) &&
    isStr(v.nonce) &&
    v.nonce.length > 0 &&
    isNum(v.expires_at)
  );
}

// ── wire calls ──────────────────────────────────────────────────

/**
 * GET /api/tasks/{task_id}/disputes — the workflow's settlement and every
 * dispute raised against it, in one read.
 *
 * Deliberately NOT through lib/api's deduped `get`. Two things depend on this
 * answer being fresh: the server clock the window is judged on is measured
 * when it arrives, and the refresh after a submit must see the dispute it just
 * opened. A response replayed from the dedupe window would get both wrong —
 * and the refetch fired when a live run finishes, often within a second of
 * the first read, would be handed the pre-settlement answer and report that
 * nothing was charged.
 *
 * Sends the task read token like every other per-task read; the route is
 * gated by it once the backend's enforcement flag flips. Sends the payer's
 * read grant too when the caller holds one (D-067): without either, the
 * backend withholds both reasons.
 */
export async function getTaskDisputes(
  taskId: string,
  readGrant: string | null = null,
): Promise<TaskDisputes> {
  const path = `/tasks/${encodeURIComponent(taskId)}/disputes`;
  const token = taskAuthHeaders(taskId);
  const headers =
    readGrant === null
      ? token
      : { ...token, [DISPUTE_READ_GRANT_HEADER]: readGrant };
  const res = await fetchWithTimeout(
    "GET",
    path,
    { cache: "no-store", ...(headers ? { headers } : {}) },
    GET_TIMEOUT_MS,
  );
  if (!res.ok) throw await httpError("GET", path, res);
  const json: unknown = await res.json();
  const raw = ensure(path, isTaskDisputes)(json);
  const disputes: Dispute[] = [];
  for (const row of raw.disputes) {
    const accepted = acceptedDispute(row);
    if (accepted !== null) disputes.push(accepted);
  }
  const {
    settlement_state: state,
    seal: rawSeal,
    seal_kind: rawKind,
    ...rest
  } = raw;
  const settlementState = readSettlementState(state);
  const seal = readSealState(rawSeal);
  const sealKind = readSealKind(rawKind);
  return {
    ...rest,
    disputes,
    // Absent stays absent: it is how a backend that predates the field is
    // told apart from one that answered null.
    ...(settlementState === undefined
      ? {}
      : { settlement_state: settlementState }),
    ...(seal === undefined ? {} : { seal }),
    ...(sealKind === undefined ? {} : { seal_kind: sealKind }),
  };
}

/**
 * POST /api/disputes/challenge — a single-use nonce, and the exact message
 * the payer's wallet must sign to dispute this one step.
 *
 * The message is signed verbatim and never rebuilt here (see
 * `DisputeChallenge.message`), but it IS checked to address what was asked
 * for, `createBindChallenge`'s reasoning: a wallet prompt shows the buyer an
 * opaque string, so a proxy answering with a challenge for another step —
 * dearer, or another agent's — would have them sign a dispute they never
 * meant.
 *
 * PARSED, not searched. A substring test for `:{job}:{step}:` matches
 * anywhere, so `orizon-dispute:v1:{otherJob}:9:{job}:{step}:{nonce}` passed
 * as a challenge for (job, step) while being one for step 9 of another job:
 * it read like a binding check without being one. The segments are compared
 * one by one instead — the domain, the job, the step, and the nonce the rest
 * of the message must be. The VERSION segment is left free, because the
 * backend returns the message precisely so its format can move without this
 * build; a nonce holding colons of its own is free too, as the whole tail.
 */
export function createDisputeChallenge(
  req: DisputeChallengeReq,
): Promise<DisputeChallenge> {
  const path = "/disputes/challenge";
  return post<DisputeChallenge, DisputeChallengeReq>(
    path,
    req,
    ensure(path, isDisputeChallenge),
  ).then((challenge) => {
    const { message, nonce } = challenge;
    const [domain, , job, step, ...tail] = message.split(":");
    const addressesStep =
      domain === "orizon-dispute" &&
      job === req.job_id_hex &&
      step === String(req.step_index) &&
      tail.join(":") === nonce;
    if (!addressesStep) {
      throw new Error(
        `malformed response from ${path} — challenge does not address step ${req.step_index} of job ${req.job_id_hex}`,
      );
    }
    return challenge;
  });
}

/** A server sentence as the dialog shows it: capitalised, and ended. Only
 * ever handed text that is not blank once trimmed. */
function asSentence(text: string): string {
  const t = text.trim();
  const cased = t[0].toUpperCase() + t.slice(1);
  return /[.!?]$/.test(cased) ? cased : `${cased}.`;
}

/** What the reason must be, when no server sentence says so. */
const REASON_RULE = `Say what went wrong with this step in 1 to ${MAX_DISPUTE_REASON_CHARS} characters, at least one of them visible.`;

/**
 * The sentence to show for a refused reason, or null when `err` is not a
 * refusal of the reason at all.
 *
 * Three answers mean the same thing, and each is folded into the one
 * `reason_invalid`:
 * - `reason_invalid`, the backend's one code for every unusable reason; its
 *   envelope message names the limit and quotes nothing the buyer sent.
 * - `reason_required`, which the backend before it sent for a blank reason.
 * - a 422 `validation_error`, which the backend before THAT answered its
 *   pydantic bounds with. Its envelope message only says the request failed
 *   validation, so the sentence is the reason field's own entry when the body
 *   names one. A body naming ANOTHER field is not the reason's refusal and is
 *   left alone: telling the buyer to fix words that were fine would send them
 *   round the same failure again.
 */
function reasonRefusalMessage(err: ApiError): string | null {
  const body = isRecord(err.body) ? err.body : {};
  if (err.code === "reason_invalid" || err.code === "reason_required") {
    const envelope = isRecord(body.error) ? body.error : {};
    return isStr(envelope.message) && envelope.message.trim()
      ? asSentence(envelope.message)
      : REASON_RULE;
  }
  if (err.status !== 422 || err.code !== "validation_error") return null;
  if (!Array.isArray(body.detail)) return REASON_RULE;
  const fields = body.detail.filter(
    (e): e is Record<string, unknown> => isRecord(e) && Array.isArray(e.loc),
  );
  if (fields.length === 0) return REASON_RULE;
  const onReason = fields.find(
    (e) => Array.isArray(e.loc) && e.loc.includes("reason"),
  );
  if (onReason === undefined) return null;
  return isStr(onReason.msg) && onReason.msg.trim()
    ? asSentence(onReason.msg)
    : REASON_RULE;
}

/**
 * The step's original dispute off a `duplicate_dispute` 409, or null.
 *
 * Read on the listing's terms (`acceptedDispute`), and only when it is the
 * dispute of the step that was asked about: a body naming another job or
 * another step is not this step's answer, whatever produced it.
 */
function duplicateOf(err: ApiError, req: DisputeChallengeReq): Dispute | null {
  const body = err.body;
  if (!isRecord(body)) return null;
  const original = acceptedDispute(body.dispute);
  if (original === null) return null;
  return original.job_id_hex === req.job_id_hex &&
    original.step_index === req.step_index
    ? original
    : null;
}

/**
 * POST /api/disputes — open the dispute, presenting the payer's signature
 * over the challenge. Resolves to the stored dispute, status `open`.
 *
 * The answer is read on the listing's terms (`acceptedDispute`), not the
 * strict guard: by the time it arrives the dispute is RECORDED, so a status
 * this build cannot name is kept as `open` exactly as the next read of the
 * listing will keep it. Refusing it as malformed told the buyer their
 * dispute "couldn't be submitted", and the retry that invited cost a second
 * signature to be answered `duplicate_dispute`.
 *
 * A `duplicate_dispute` 409 rejects as a `DisputeRefusal` of that code
 * carrying the step's ORIGINAL dispute off the 409 body (`.dispute`), so the
 * page can show the dispute the step already has even when the re-read that
 * follows fails. A refused reason — however the backend worded it, see
 * `reasonRefusalMessage` — rejects as one `DisputeRefusal("reason_invalid")`
 * carrying the server's sentence. Every other refusal rejects as the
 * `ApiError` it was.
 */
export function openDispute(req: OpenDisputeReq): Promise<Dispute> {
  const path = "/disputes";
  const parse = (v: unknown): Dispute => {
    const recorded = acceptedDispute(v);
    if (recorded === null) throw new Error(`malformed response from ${path}`);
    return recorded;
  };
  return post<Dispute, OpenDisputeReq>(path, req, parse).catch(
    (err: unknown) => {
      if (err instanceof ApiError && err.code === "duplicate_dispute") {
        throw new DisputeRefusal(
          "duplicate_dispute",
          "This step already has a dispute.",
          { dispute: duplicateOf(err, req), cause: err },
        );
      }
      if (err instanceof ApiError) {
        const message = reasonRefusalMessage(err);
        if (message !== null) {
          throw new DisputeRefusal("reason_invalid", message, { cause: err });
        }
      }
      throw err;
    },
  );
}

// ── the window's clock ──────────────────────────────────────────

/**
 * How far the server's clock runs ahead of this browser's, in ms: add it to
 * `Date.now()` to read the server's clock.
 *
 * The window closes on the server's clock — that is where the refusal comes
 * from — and a laptop whose clock is a few minutes off would otherwise offer a
 * dispute the server has already stopped taking, or hide one it still would.
 *
 * Measured against the moment the request was SENT, not the moment its answer
 * arrived. The server stamped `now` somewhere inside that exchange and the
 * client cannot tell where, so every offset in
 * `[now - receivedAt, now - sentAt]` is consistent with what came back. This
 * takes the top of that range: the latest the server's clock could be, so the
 * panel understates the window by at most one round trip and never overstates
 * it by any. Nothing is lost by closing a 24-hour window a minute early;
 * offering a button the server has stopped honouring costs the buyer a wallet
 * signature and answers it with `dispute_window_closed`.
 *
 * Measuring on arrival instead charged the whole exchange the other way, and
 * the exchange is not small: `GET_TIMEOUT_MS` is a minute precisely because
 * the backend cold-starts in 30-60 s on Render's free tier.
 *
 * 0 — trust the local clock — when the backend predates `now`.
 */
export function serverClockOffsetMs(
  res: TaskDisputes,
  sentAtMs: number,
): number {
  if (!isNum(res.now) || !isNum(sentAtMs)) return 0;
  return Math.round(res.now * 1_000 - sentAtMs);
}

// ── the panel, derived ──────────────────────────────────────────

const HIDDEN: DisputePanelView = { kind: "hidden" };

/**
 * Who is looking, judged against the payer the settlement recorded.
 *
 * The comparison is EXACT, not case-folded. A Stellar G-address has one
 * spelling — StrKey is upper-case base32, and a lower-cased one is not a valid
 * key at all — so there is nothing to normalise; and the backend compares the
 * claimed payer with `!=` before it verifies a thing. Folding case here could
 * only ever offer an action to an address the server is going to refuse.
 */
function viewerOf(payer: string, address: string | null): DisputeViewer {
  if (!address) return "anonymous";
  return address === payer ? "payer" : "other";
}

/**
 * Whether `a` was raised before `b`: earlier `opened_at` first, then the lower
 * id, so the answer never depends on the order the list arrived in.
 */
const openedBefore = (a: Dispute, b: Dispute): boolean =>
  a.opened_at < b.opened_at || (a.opened_at === b.opened_at && a.id < b.id);

/**
 * Each step's dispute, for the job this settlement records.
 *
 * The job is checked as well as the step index, because the index alone does
 * not name a step: a task that is re-executed holds more than one job while
 * `res.settlement` is a single record, and the read answers with every
 * dispute the task has. Keyed on the index alone, the other run's dispute
 * took this run's row — its badge, its refund amount, its reason — and the
 * step it landed on lost its Dispute button, since a step with a dispute is
 * never disputable.
 *
 * A step has at most one dispute — the backend answers a second attempt with
 * the first, unchanged — so should the data ever hold two, the EARLIEST is
 * the one kept: it is the dispute the server itself treats as the step's, and
 * the one a `duplicate_dispute` refusal hands back.
 */
function disputesByStep(
  disputes: Dispute[],
  jobIdHex: string,
): Map<number, Dispute> {
  const byStep = new Map<number, Dispute>();
  for (const d of disputes) {
    if (d.job_id_hex !== jobIdHex) continue;
    const held = byStep.get(d.step_index);
    if (held === undefined || openedBefore(d, held))
      byStep.set(d.step_index, d);
  }
  return byStep;
}

/**
 * The refund transfer, stated only as far as the record can vouch for it.
 *
 * - `credited` with its `refund_tx` is the one confirmed case: the backend
 *   writes `credited` only once the transfer has landed, alongside the hash
 *   that proves it — UNLESS it also sends `refund_confirmed: false`, which is
 *   that same backend withdrawing the word. Absent is not a no: no backend
 *   sends the field today, and reading absent as unconfirmed would leave
 *   every real refund pending for ever. See `Dispute.refund_confirmed` for
 *   the invariant the absent case rests on.
 * - `credited` WITHOUT a `refund_tx` is pending, with no hash — never
 *   confirmed. The backend's own operator tooling treats that record as
 *   unreconciled and refuses to write anything against it until the payer's
 *   account has been checked on-chain, so the status alone cannot say that
 *   money moved, and "refunded" beside nothing to link is exactly the
 *   premature success the receipt exists to avoid.
 * - `crediting` is a transfer in flight: pending, carrying its hash when one
 *   was recorded, so the buyer can watch it land.
 * - `upheld` is decided but not yet sent: pending, and never a hash. One left
 *   on an upheld record belongs to an attempt that was released because it
 *   moved nothing.
 * - `open` and `rejected` have no transfer to speak of.
 *
 * Escrow v3's refund is the arbiter's `resolve` itself, so its hash is
 * `resolve_tx`, never `refund_tx` (v2's platform transfer):
 * - `refunded` is confirmed with its `resolve_tx` — the backend writes it
 *   only after reading the resolved hold back from the chain — and pending
 *   without one, on `credited`'s terms;
 * - `resolving` is a `resolve` in flight: pending, with its hash once known;
 * - a v3 `rejected` moved the hold to the operator, not to the buyer, so it
 *   has no refund to speak of, as on v2.
 *
 * An empty hash is no hash: there would be nothing to link.
 */
function refundArtifact(d: Dispute): DisputeArtifact {
  const txHash = d.refund_tx || null;
  const resolveTx = d.resolve_tx || null;
  switch (d.status) {
    case "refunded":
      return resolveTx === null
        ? { txHash: null, state: "pending" }
        : { txHash: resolveTx, state: "confirmed" };
    case "resolving":
      return { txHash: resolveTx, state: "pending" };
    case "credited":
      if (txHash === null) return { txHash: null, state: "pending" };
      // The hash stays linked either way: a transfer the buyer can watch is
      // worth more than a blank, and `pending` says what it is worth.
      return d.refund_confirmed === false
        ? { txHash, state: "pending" }
        : { txHash, state: "confirmed" };
    case "crediting":
      return { txHash, state: "pending" };
    case "upheld":
      return { txHash: null, state: "pending" };
    case "open":
    case "rejected":
      return { txHash: null, state: "none" };
  }
}

/**
 * The dispute rating, on the same terms. A `rating_tx` is recorded when the
 * rating lands and ALSO when its submission times out, so the hash alone
 * proves nothing: only `rating_confirmed === true` — the ledger having vouched
 * for it — reads as done. `false` is in flight, and absent or null is a
 * backend that cannot say, which is not the same as yes.
 */
function ratingArtifact(d: Dispute): DisputeArtifact {
  if (!d.rating_tx) return { txHash: null, state: "none" };
  return {
    txHash: d.rating_tx,
    state: d.rating_confirmed === true ? "confirmed" : "pending",
  };
}

/**
 * Whether this dispute's receipt is still waiting on the chain — something
 * that will change on its own, without the buyer touching anything.
 *
 * The question the poll must ask, and it is NOT the raw status. `credited`
 * and `rejected` read as final, but `refundArtifact` calls `credited` without
 * a transfer pending, and a backend can withdraw its word on one outright:
 * exactly the receipts whose copy is hedged and waiting, and the only
 * unresolved ones nothing ever re-read. They could not resolve without a
 * reload.
 *
 * A rating counts only when the backend says `rating_confirmed: false` — it
 * is in flight, and the answer is coming. ABSENT or null is a backend that
 * cannot say, which never becomes a yes: polling on it would re-read every
 * five seconds for the life of the tab and never stop.
 */
export function receiptAwaitsChain(dispute: Dispute): boolean {
  if (refundArtifact(dispute).state === "pending") return true;
  return (
    dispute.rating_confirmed === false &&
    ratingArtifact(dispute).state === "pending"
  );
}

/**
 * Whether this dispute's refund has landed and its rating is still owed: the
 * gap between the two writes one uphold makes, the credit first and the
 * rating a few seconds after it (D-069).
 *
 * Distinct from `receiptAwaitsChain` because it is not a transaction in
 * flight. No hash is on record, so nothing is sure to land: a rating that
 * failed, or timed out before it had a hash, leaves the record exactly like
 * this until a person upholds again. So the panel waits for it on a bounded
 * schedule (see `disputePollMs`), not for as long as the record stays put.
 *
 * `rating_confirmed` must be PRESENT. A backend that sends the field and
 * leaves it null is saying "no rating yet", which becomes a yes; one that
 * omits it cannot say anything, which never does, and is not waited on.
 */
export function ratingStillComing(dispute: Dispute): boolean {
  return (
    dispute.status === "credited" &&
    refundArtifact(dispute).state === "confirmed" &&
    dispute.rating_confirmed !== undefined &&
    dispute.rating_confirmed !== true &&
    !dispute.rating_tx
  );
}

/**
 * Whether this dispute's receipt can still change without the buyer touching
 * anything: a decision still to come (`open`), something in flight on the
 * chain — v3's `resolving` among them, through `receiptAwaitsChain` — or a
 * rating still owed after its refund
 * (`ratingStillComing`). What the poll reads for, and what a receipt must
 * stop calling live once the poll has stopped.
 */
export function receiptStillMoving(dispute: Dispute): boolean {
  return (
    dispute.status === "open" ||
    receiptAwaitsChain(dispute) ||
    ratingStillComing(dispute)
  );
}

/**
 * What the refund actually moved, as a number the receipt can print, or
 * undefined/null where the record does not say: v2's `credited_usdc`, or v3's
 * exact `refund` from the resolve, converted from stroops.
 */
function settledRefund(dispute: Dispute): number | null | undefined {
  if (dispute.status !== "refunded") return dispute.credited_usdc;
  const stroops = parseStroops(dispute.refund?.stroops);
  return stroops === null ? null : Number(stroops) / STROOPS_PER_UNIT;
}

/**
 * Everything the receipt says about one dispute, for this viewer, under this
 * policy: status, when it was raised and last changed, the amount and who
 * funds it, the refund and the rating each with how far the record vouches
 * for it, and — for the payer alone — the words on both sides.
 *
 * - The amount is FINAL only when the refund is confirmed and the backend
 *   recorded what it transferred (`credited_usdc`). Anything short of that —
 *   an upheld or in-flight credit, a `credited` record with no transfer to
 *   link, a backend from before `credited_usdc` — prints the promise frozen
 *   at opening, marked as such, so the copy never calls a promise a payment.
 * - The last change falls back from `updated_at` to `resolved_at` to
 *   `opened_at`: an older backend stamps no transitions, and the closest time
 *   it did record is still true.
 * - A rating still owed is `ratingStalled` once the panel has given up
 *   reading (`waitOver`), and never before; any receipt still moving is
 *   `stoppedChecking` then.
 * - The buyer's reason and the adjudicator's rejection are both written for
 *   the buyer. Anyone else — including a connected wallet that did not pay —
 *   gets null for each, whatever the record holds, and a rejection reason
 *   exists only on a rejected dispute. A reason of only whitespace is none,
 *   and so is an empty one: the backend withholds free text as `""` rather
 *   than null, and a "Your reason" heading drawn over nothing reads as though
 *   the buyer gave none (D-068).
 */
export function disputeReceipt(
  dispute: Dispute,
  viewer: DisputeViewer,
  policy: CreditPolicy,
  waitOver = false,
): DisputeReceiptView {
  const refund = refundArtifact(dispute);
  const credited = settledRefund(dispute);
  const isPayer = viewer === "payer";
  const rejection = dispute.rejection_reason;
  return {
    status: dispute.status,
    openedAtMs: dispute.opened_at * 1_000,
    lastChangedAtMs:
      (dispute.updated_at ?? dispute.resolved_at ?? dispute.opened_at) * 1_000,
    amount:
      refund.state === "confirmed" && isNum(credited)
        ? { usdc: credited, final: true }
        : { usdc: dispute.creditable_usdc, final: false },
    fundedBy: policy.funded_by,
    refund,
    rating: ratingArtifact(dispute),
    ratingStalled: waitOver && ratingStillComing(dispute),
    stoppedChecking: waitOver && receiptStillMoving(dispute),
    reason: isPayer && dispute.reason.trim() ? dispute.reason : null,
    rejectionReason:
      isPayer && dispute.status === "rejected" && rejection?.trim()
        ? rejection
        : null,
  };
}

/**
 * The status a dispute receipt's badge shows: the record's own, except in the
 * one case where it would claim a success the chain has not confirmed. A
 * dispute recorded `credited` whose refund transfer is not confirmed — no
 * transaction on record, which the operator script treats as unreconciled —
 * reads as `crediting` ("Refund in progress"). A green "Refunded" above a line
 * saying the transfer is unconfirmed is the premature success story 4.06
 * forbids, and the badge is what a screenshot is read by first.
 */
export function receiptBadgeStatus(view: DisputeReceiptView): DisputeStatus {
  return view.status === "credited" && view.refund.state !== "confirmed"
    ? "crediting"
    : view.status;
}

/**
 * One step's state for this viewer. The order is the product's: a step that
 * cost nothing says so whatever else is true, a dispute outlives the window
 * it was raised in, and only then do the window and the viewer decide.
 *
 * "Not charged" covers more than an undelivered step: a free step, or a
 * workflow whose charge moved nothing, has no money a credit could return, and
 * the backend refuses those as `nothing_was_charged`. Offering the button
 * would only walk the buyer through a signature to be told so.
 *
 * A disputed step is visible to everyone — a shared trace may show THAT a step
 * was disputed — but the buyer's own words are for the buyer, and so is the
 * adjudicator's answer to them. For anyone else both are blanked out of the
 * view as well as flagged, and the receipt carries neither: the panel cannot
 * leak what it was never handed.
 */
function stepState(
  step: SettlementStepView,
  dispute: Dispute | undefined,
  settlement: SettlementView,
  open: boolean,
  viewer: DisputeViewer,
  waitOver: boolean,
  settlementState: SettlementState | null | undefined,
): StepDisputeState {
  // A settlement that is not confirmed has paid nobody yet, as far as anyone
  // can say; one that failed, released or skipped paid nobody at all.
  if (settlementState === "unconfirmed") return { kind: "payout_unconfirmed" };
  if (
    settlementState === "failed" ||
    settlementState === "released" ||
    settlementState === "skipped"
  ) {
    return { kind: "not_charged" };
  }
  // Under v2 each step is paid its own amount, and 0 is a step nobody was
  // paid for — a free one, or a seeded platform agent's, whose share went
  // back to the buyer. Neither can be disputed. `null` is a v1 settlement,
  // judged by its run total as before.
  const unpaid =
    step.paid_usdc !== undefined && step.paid_usdc !== null
      ? step.paid_usdc <= 0
      : false;
  const charged =
    step.delivered &&
    step.price_usdc > 0 &&
    settlement.settled_usdc > 0 &&
    !unpaid;
  if (!charged) return { kind: "not_charged" };
  if (dispute !== undefined) {
    const receipt = disputeReceipt(
      dispute,
      viewer,
      settlement.policy,
      waitOver,
    );
    return viewer === "payer"
      ? { kind: "disputed", dispute, showReason: true, receipt }
      : {
          kind: "disputed",
          dispute: { ...dispute, reason: "", rejection_reason: null },
          showReason: false,
          receipt,
        };
  }
  if (!open) return { kind: "window_closed" };
  return viewer === "payer" ? { kind: "disputable" } : { kind: "view_only" };
}

// ── escrow v3 holds ─────────────────────────────────────────────

/**
 * How long before a hold's release the dispute stops being offered, in ms
 * (OD-E15): the backend refuses `open_dispute` builds within 60 s of
 * `release_after`, because a ledger close plus a wallet prompt can take that
 * long, and the contract refuses one that lands at or after it.
 */
export const DISPUTE_MARGIN_MS = 60_000;

const HOLD_ID = /^[0-9a-f]{64}$/i;

/** A step's escrow v3 hold id, lower-cased, or null when it has none — a
 *  v1 or v2 step, or a value that is not 32 bytes of hex, which is drawn on
 *  v2's terms rather than trusted as a hold. */
export function v3HoldId(step: SettlementStepView): string | null {
  const id = step.hold_id_hex;
  return typeof id === "string" && HOLD_ID.test(id) ? id.toLowerCase() : null;
}

/** Whether a settlement settled into escrow v3 holds. Per run: a v2 run
 *  stays v2 after new runs move to v3. */
export function isV3Settlement(settlement: SettlementView): boolean {
  return settlement.escrow_version === 3;
}

/**
 * One step's escrow v3 hold, as the receipt states it. `dispute` is null on
 * the dispute-side states when the chain says a dispute exists that the
 * backend has not adopted into a record yet (D-15): the state is still true,
 * and the record follows.
 */
export type HoldView =
  | { kind: "not_held" }
  | {
      kind: "held";
      /** Epoch ms, on the clock `holdView` was given. */
      releaseAtMs: number;
      remainingMs: number;
      /** The viewer is the payer and the release is more than
       *  `DISPUTE_MARGIN_MS` away. */
      canDispute: boolean;
    }
  | { kind: "release_due"; releaseAtMs: number }
  | { kind: "released"; tx: string | null; paid: WireAmount | null }
  | { kind: "disputed"; dispute: Dispute | null; tx: string | null }
  | { kind: "resolving"; dispute: Dispute | null }
  | {
      kind: "refunded";
      dispute: Dispute | null;
      /** The share refunded, in basis points; null when not reported. */
      refundBps: number | null;
      refund: WireAmount | null;
      paid: WireAmount | null;
      tx: string | null;
    }
  | {
      kind: "rejected";
      dispute: Dispute | null;
      paid: WireAmount | null;
      tx: string | null;
    }
  | { kind: "unknown" };

/**
 * One step's hold state, purely, from the step, its dispute, the clock and
 * who is looking. The dispute's status comes first — it is the record of a
 * decision, and the hold read beside it can lag a write — then the hold's
 * chain state:
 *
 * - no 64-hex hold → `not_held` (a v2 step, an unpaid one);
 * - a dispute `resolving`, `refunded`, `rejected`, or anything else (`open`)
 *   → that state, with its transaction off the dispute or the step;
 * - `released` → paid to the operator; `disputed` with no record yet →
 *   disputed; `resolved` with no record → by the step's refund share;
 * - `held` → counting down to `release_after`, or `release_due` once the
 *   clock passes it (anyone may release it then; the sweeper will);
 * - anything else, or a held step with no release time → `unknown`: a state
 *   this build cannot name is never read as released.
 *
 * `nowMs` must be on the server's clock (`serverClockOffsetMs`); the ledger
 * clock `release_after` is stamped on runs within seconds of it.
 */
export function holdView(
  step: SettlementStepView,
  dispute: Dispute | undefined,
  nowMs: number,
  viewer: DisputeViewer,
): HoldView {
  if (v3HoldId(step) === null) return { kind: "not_held" };
  const refundBps = dispute?.refund_bps ?? step.refund_bps ?? null;
  const resolveTx = dispute?.resolve_tx || step.resolve_tx || null;
  const refunded = (d: Dispute | null): HoldView => ({
    kind: "refunded",
    dispute: d,
    refundBps,
    refund: dispute?.refund ?? step.refund ?? null,
    paid: dispute?.paid ?? step.paid_out ?? null,
    tx: resolveTx,
  });
  const rejected = (d: Dispute | null): HoldView => ({
    kind: "rejected",
    dispute: d,
    paid: dispute?.paid ?? step.paid_out ?? null,
    tx: resolveTx,
  });
  if (dispute !== undefined) {
    switch (dispute.status) {
      case "resolving":
        return { kind: "resolving", dispute };
      case "refunded":
        return refunded(dispute);
      case "rejected":
        return rejected(dispute);
      default:
        return {
          kind: "disputed",
          dispute,
          tx: dispute.open_tx || step.dispute_tx || null,
        };
    }
  }
  switch (step.hold_state) {
    case "released":
      return {
        kind: "released",
        tx: step.release_tx || null,
        paid: step.paid_out ?? null,
      };
    case "disputed":
      return { kind: "disputed", dispute: null, tx: step.dispute_tx || null };
    case "resolved":
      if (refundBps === null) return { kind: "unknown" };
      return refundBps > 0 ? refunded(null) : rejected(null);
    case "held": {
      const after = step.release_after;
      if (typeof after !== "number" || !Number.isFinite(after)) {
        return { kind: "unknown" };
      }
      const releaseAtMs = after * 1_000;
      const remainingMs = releaseAtMs - nowMs;
      if (!(remainingMs > 0)) return { kind: "release_due", releaseAtMs };
      return {
        kind: "held",
        releaseAtMs,
        remainingMs,
        canDispute: viewer === "payer" && remainingMs > DISPUTE_MARGIN_MS,
      };
    }
    default:
      return { kind: "unknown" };
  }
}

/**
 * Whether an agent id belongs to the seeded platform catalogue. The backend
 * reserves the `agt_` prefix for it (`_reserved_id_message`: an operator
 * cannot register one), and those agents have no on-chain owner, so escrow v2
 * cannot pay them: `settle` leaves their steps out and their share goes back
 * to the buyer.
 */
export function isPlatformAgent(agentId: string): boolean {
  return agentId.startsWith("agt_");
}

/**
 * What the receipt may say one step's operator was paid, or undefined where
 * it says nothing new (a backend that reports no settlement state, or a v1
 * settlement, which paid one total for the run).
 *
 * `paid` needs BOTH a confirmed settlement and an amount the backend
 * reported: a payout is never inferred from a price, a plan or a total. The
 * transaction is the settlement's own — v2 pays every step inside the one
 * `settle` — and is offered only when it was recorded.
 */
export function stepPayout(
  step: SettlementStepView,
  settlementState: SettlementState | null | undefined,
  settleTx: string | null,
): StepPayout | undefined {
  if (settlementState === undefined || settlementState === null)
    return undefined;
  switch (settlementState) {
    case "unconfirmed":
      return { kind: "pending" };
    case "failed":
    case "released":
    case "skipped":
      return { kind: "not_paid" };
    case "settled": {
      const paid = step.paid_usdc;
      if (paid === undefined || paid === null) return undefined;
      if (paid > 0) {
        return {
          kind: "paid",
          usdc: paid,
          tx: settleTx,
          receiptIdHex: step.receipt_id_hex ?? null,
          payee: step.payee ?? null,
          payeeRole: step.payee_role ?? null,
        };
      }
      return unpaidPayout(step);
    }
  }
}

/**
 * Why a settled step was paid nothing: the backend's own reason first; the
 * reserved `agt_` prefix only for a record written before it named one.
 */
function unpaidPayout(step: SettlementStepView): StepPayout {
  switch (step.unpaid_reason) {
    case "no_onchain_owner":
      return { kind: "platform" };
    case "free":
      return { kind: "not_billed", reason: "free" };
    case "owner_unreadable":
      return { kind: "not_billed", reason: "owner_unreadable" };
    case "over_authorized_cap":
      return { kind: "not_billed", reason: "over_cap" };
    case undefined:
    case null:
      return isPlatformAgent(step.agent_id)
        ? { kind: "platform" }
        : { kind: "not_paid" };
    default:
      return { kind: "not_paid" };
  }
}

/**
 * What the receipt may say came back to the payer, on `stepPayout`'s terms.
 *
 * `returned` only on a confirmed settlement that REPORTED the amount. The
 * backend's record does not carry the `settled` event's `returned` figure
 * today, so a settled receipt says the rest was returned in the settlement
 * transaction and that the amount is not reported — it is never worked out
 * here from the cap and the payouts, a figure the chain was not read for.
 * Undefined where there is nothing new to say: no state reported, or v1's
 * `skipped`, which held no custody.
 */
export function settlementRemainder(
  settlement: SettlementView | null,
  settlementState: SettlementState | null | undefined,
): SettlementRemainder | undefined {
  const state = settlementState;
  switch (state) {
    case undefined:
    case null:
    case "skipped":
      return undefined;
    case "unconfirmed":
      return { kind: "pending" };
    case "failed":
      return { kind: "held" };
    case "settled":
    case "released": {
      // A v1 settlement — no step carries a payout of its own — charged a
      // total and held no custody, so it returned nothing to anyone.
      const v2 =
        state === "released" ||
        (settlement?.steps.some(
          (s) => s.paid_usdc !== undefined && s.paid_usdc !== null,
        ) ??
          false);
      if (!v2) return undefined;
      const returned = settlement?.returned_usdc;
      return returned === undefined || returned === null
        ? { kind: "unreported" }
        : { kind: "returned", usdc: returned };
    }
  }
}

/** The run's seal and what it attests, each only where the backend says. */
function sealFields(res: TaskDisputes): {
  seal?: SealState | null;
  sealKind?: SealKind | null;
} {
  return {
    ...(res.seal === undefined ? {} : { seal: res.seal }),
    ...(res.seal_kind === undefined ? {} : { sealKind: res.seal_kind }),
  };
}

/** The receipt of a run with no settlement on record. */
function notSettledView(
  res: TaskDisputes,
  workflowDone: boolean,
  waitOver: boolean,
): DisputePanelView {
  const settlementState = res.settlement_state;
  return {
    kind: "not_settled",
    running: !workflowDone,
    ...(settlementState === undefined ? {} : { settlementState }),
    ...(settlementState === "unconfirmed" && waitOver
      ? { settlementStoppedChecking: true }
      : {}),
    // A delivery-only run seals with no settlement: its attestation is
    // still this receipt's to state.
    ...sealFields(res),
  };
}

/**
 * The whole receipt panel from the backend's answer, the connected wallet,
 * whether the run has finished, and the clock — the panel renders this and
 * decides nothing. `nowMs` must already be on the SERVER's clock (see
 * `serverClockOffsetMs`); this function trusts it as given.
 *
 * - demo mode, or no answer yet → hidden. Loading and failure are the hook's
 *   to report; neither may read as "not settled".
 * - an answer without a `settlement` key → hidden: a backend that predates
 *   receipts, which is not an error the buyer can do anything about.
 * - `settlement: null` → not settled, and whether the run is still going says
 *   which of "not yet" and "nothing was charged" it is.
 * - otherwise the receipt, with the window open strictly before its close on
 *   the server's clock. A `nowMs` that is not a number closes it: failing
 *   shut hides a button, failing open offers one the server will refuse.
 *
 * `waitOver` is the hook's word that it has stopped re-reading while a
 * receipt was still moving; the receipts it concerns then say so.
 */
export function disputeView(input: {
  res: TaskDisputes | null;
  viewerAddress: string | null;
  workflowDone: boolean;
  nowMs: number;
  demo: boolean;
  waitOver?: boolean;
}): DisputePanelView {
  const { res, viewerAddress, workflowDone, nowMs, demo } = input;
  const waitOver = input.waitOver ?? false;
  if (demo || res === null) return HIDDEN;
  const settlement = res.settlement;
  const settlementState = res.settlement_state;
  if (settlement === undefined) return HIDDEN;
  if (settlement === null) return notSettledView(res, workflowDone, waitOver);

  const viewer = viewerOf(settlement.payer, viewerAddress);
  const closesAtMs = settlement.window_closes_at * 1_000;
  const leftMs = closesAtMs - nowMs;
  // Escrow v3's window is its holds' release, and a dispute must land before
  // it: the offer stops `DISPUTE_MARGIN_MS` early, as the backend's build
  // does. v2's window closes on its own second, as it always has.
  const open = leftMs > (isV3Settlement(settlement) ? DISPUTE_MARGIN_MS : 0);
  const byStep = disputesByStep(res.disputes, settlement.job_id_hex);
  const steps = [...settlement.steps]
    .sort((a, b) => a.step_index - b.step_index)
    .map((step) => {
      const payout = stepPayout(step, settlementState, settlement.charge_tx);
      return {
        step,
        state: stepState(
          step,
          byStep.get(step.step_index),
          settlement,
          open,
          viewer,
          waitOver,
          settlementState,
        ),
        ...(payout === undefined ? {} : { payout }),
      };
    });
  const remainder = settlementRemainder(settlement, settlementState);
  const reconciliation = reconcileSettlement(settlement, settlementState);

  return {
    kind: "settled",
    viewer,
    window: { open, closesAtMs, remainingMs: open ? leftMs : 0 },
    jobIdHex: settlement.job_id_hex,
    payer: settlement.payer,
    settledAtMs: settlement.settled_at * 1_000,
    settledUsdc: settlement.settled_usdc,
    chargeTx: settlement.charge_tx,
    // The seal's own hash, from the task, once known: the settlement record
    // was written before the seal confirmed and may not carry it.
    proofTx: res.proof_tx ?? settlement.proof_tx,
    ...sealFields(res),
    policy: settlement.policy,
    ...(settlement.escrow_version === undefined
      ? {}
      : { escrowVersion: settlement.escrow_version }),
    ...(settlement.escrow_contract === undefined
      ? {}
      : { escrowContract: settlement.escrow_contract }),
    steps,
    ...(settlementState === undefined ? {} : { settlementState }),
    ...(remainder === undefined ? {} : { remainder }),
    ...(reconciliation === null ? {} : { reconciliation }),
    ...(settlementState === "unconfirmed" && waitOver
      ? { settlementStoppedChecking: true }
      : {}),
    // Only the payer is ever offered the signature, and only when the backend
    // said, in so many words, that it withheld something from them: an absent
    // flag is a backend with no grant to give.
    reasonsWithheld:
      viewer === "payer" &&
      res.disputes.some(
        (d) =>
          d.job_id_hex === settlement.job_id_hex && d.reason_withheld === true,
      ),
  };
}

// ── raising one ─────────────────────────────────────────────────

/**
 * A challenge to put in front of the wallet: the one the server issued, or a
 * replacement when that one was dead on arrival.
 *
 * Exactly one replacement is ever asked for. Both requests are cheap and
 * silent; a wallet prompt is neither, which is the whole point of checking
 * before one is raised — so a replacement that is dead too is refused as
 * `challenge_expired` rather than signed. Signing it spent a prompt on a
 * nonce this build already knew the server would refuse, and on a clock that
 * disagrees by more than latency a second request cannot do better; a fresh
 * attempt later, with a fresh measurement of the server's clock, can.
 *
 * Only when the caller MEASURED the server's clock, though. On the laptop's
 * own clock "dead" may only mean the laptop runs fast, and refusing then would
 * lock a buyer with a fast clock out of every dispute; the replacement is
 * signed and the server, whose clock it is, decides.
 */
async function liveChallenge(
  target: DisputeChallengeReq,
  clockOffsetMs: number,
  clockMeasured: boolean,
): Promise<DisputeChallenge> {
  const alive = (c: DisputeChallenge) =>
    c.expires_at * 1_000 > Date.now() + clockOffsetMs;
  const challenge = await createDisputeChallenge(target);
  if (alive(challenge)) return challenge;
  const replacement = await createDisputeChallenge(target);
  if (alive(replacement) || !clockMeasured) return replacement;
  throw new DisputeRefusal(
    "challenge_expired",
    "The platform's signing challenge expired before it could be signed. Nothing was signed — try again in a moment.",
  );
}

/** The buyer's reason, trimmed, or a `reason_invalid` refusal with its own
 *  sentence — an over-long reason is never told it is empty. The same rule
 *  on escrow v2 and v3. */
function checkedReason(raw: string): string {
  const reason = raw.trim();
  if (reason.length === 0) {
    throw new DisputeRefusal(
      "reason_invalid",
      "Say what went wrong with this step, in words.",
    );
  }
  if (reason.length > MAX_DISPUTE_REASON_CHARS) {
    throw new DisputeRefusal(
      "reason_invalid",
      `Keep the reason to ${MAX_DISPUTE_REASON_CHARS} characters — it is ${reason.length} now.`,
    );
  }
  return reason;
}

/** Refuses a wallet that is not the recorded payer, before anything is
 *  asked of the network or the wallet. */
function requirePayer(payer: string, settlement: SettlementView): void {
  if (payer !== settlement.payer) {
    throw new DisputeRefusal(
      "not_the_payer",
      "Only the wallet that paid for this workflow can dispute it.",
    );
  }
}

/**
 * Challenge → wallet signature → open, for one step.
 *
 * Refused before any network call, as a `DisputeRefusal` the dialog reads
 * through `disputeErrorCode` like a server refusal: a reason that is empty
 * once trimmed or longer than `MAX_DISPUTE_REASON_CHARS` (`reason_invalid`,
 * each with its own sentence — an over-long reason is never told it is empty),
 * and a wallet that is not the recorded payer (`not_the_payer`) — the server
 * would refuse both, but only after the buyer had been asked to sign.
 *
 * The challenge's message is signed VERBATIM. A wallet that declines rejects
 * with its own error, untouched, so the dialog can run it through
 * `classifyError` and tell "you cancelled" from "it failed", exactly as the
 * bind page does.
 *
 * A challenge that arrives ALREADY dead is replaced before the wallet is
 * asked for anything. `expires_at` says when the nonce dies, and a buyer who
 * came back to a page that had been open a while used to be prompted, sent
 * round trip, refused `challenge_expired`, and prompted a SECOND time for the
 * retry below — two wallet popups for one dispute. One re-request, not a
 * loop: if the replacement is dead too, the clocks disagree about more than
 * latency, and — on a measured clock — it is refused as `challenge_expired`
 * with nothing signed.
 *
 * The WINDOW is judged here too, on the server's clock, before a challenge
 * is asked for and again immediately before every signature: a dialog left
 * open across the close would otherwise put a prompt in front of the buyer
 * for a dispute the server has already stopped taking, and answer their
 * signature with `dispute_window_closed`. The refusal is the same code, so
 * the dialog reaches the same screen as the server's own.
 *
 * One retry, on `challenge_expired` only: the nonce lives five minutes and a
 * wallet popup can sit open for longer, which is nobody's fault and is cured
 * by a fresh challenge and a second signature. A second expiry throws —
 * something other than a slow buyer is wrong. Nothing else is retried: every
 * other refusal is an answer, and `duplicate_dispute` in particular means the
 * step already has its dispute, which the refusal carries (see
 * `openDispute`).
 */
export async function raiseDispute(args: {
  settlement: SettlementView;
  step: SettlementStepView;
  reason: string;
  payer: string;
  signMessage: (m: string) => Promise<string>;
  /**
   * The server's clock minus this browser's — `useDisputePanel`'s `offsetMs`.
   * The nonce dies and the window closes on the server's clock, so that is
   * the one both are judged on; 0 — trust the local clock — when the caller
   * holds no measurement.
   */
  offsetMs?: number;
  /**
   * When the window closes, in epoch ms on the server's clock — the panel
   * view's `window.closesAtMs`, which is exact. Falls back to the
   * settlement's own `window_closes_at`, which a caller may have rounded.
   */
  windowClosesAtMs?: number;
}): Promise<Dispute> {
  const { settlement, step, payer, signMessage } = args;
  const clockOffsetMs = args.offsetMs ?? 0;
  const closesAtMs =
    args.windowClosesAtMs ?? settlement.window_closes_at * 1_000;
  /** Refuses once the window has closed on the server's clock. Failing shut:
   * a close that is not a number is a window this build cannot vouch for. */
  const requireOpenWindow = () => {
    if (!(closesAtMs > Date.now() + clockOffsetMs)) {
      throw new DisputeRefusal(
        "dispute_window_closed",
        "The dispute window for this workflow has closed.",
      );
    }
  };
  const reason = checkedReason(args.reason);
  requirePayer(payer, settlement);

  const target: DisputeChallengeReq = {
    job_id_hex: settlement.job_id_hex,
    step_index: step.step_index,
  };
  for (let attempt = 1; ; attempt += 1) {
    requireOpenWindow();
    const challenge = await liveChallenge(
      target,
      clockOffsetMs,
      args.offsetMs !== undefined,
    );
    requireOpenWindow();
    const signature_b64 = await signMessage(challenge.message);
    try {
      return await openDispute({
        ...target,
        reason,
        payer,
        nonce: challenge.nonce,
        signature_b64,
      });
    } catch (err) {
      if (attempt === 1 && disputeErrorCode(err) === "challenge_expired") {
        continue;
      }
      throw err;
    }
  }
}

// ── formatting ──────────────────────────────────────────────────

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** `4m 12s`, or `4m` when the smaller unit is zero — never a "0m" or "0s". */
const pair = (
  big: number,
  bigUnit: string,
  small: number,
  smallUnit: string,
) => (small > 0 ? `${big}${bigUnit} ${small}${smallUnit}` : `${big}${bigUnit}`);

/**
 * What is left of the window, readable at every scale: "1d 2h left",
 * "22h 59m left", "4m 12s left", "less than a minute left".
 *
 * Seconds appear only in the final hour, where the panel ticks every second
 * and they are worth watching; under a minute a running number would only
 * make the buyer race it, so the copy stops counting. Units are floored, so
 * the label never promises time that is not there. Nothing left — or a value
 * that is not a number — reads "no time left", never a negative or a zero.
 */
export function formatRemaining(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "no time left";
  if (ms < MINUTE_MS) return "less than a minute left";
  if (ms < HOUR_MS) {
    const minutes = Math.floor(ms / MINUTE_MS);
    const seconds = Math.floor((ms % MINUTE_MS) / SECOND_MS);
    return `${pair(minutes, "m", seconds, "s")} left`;
  }
  if (ms < DAY_MS) {
    const hours = Math.floor(ms / HOUR_MS);
    const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);
    return `${pair(hours, "h", minutes, "m")} left`;
  }
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  return `${pair(days, "d", hours, "h")} left`;
}

/**
 * An amount as the receipt prints it, in the network's settlement asset:
 * "0.05 XLM" on testnet, "0.0025" while the asset is unknown.
 *
 * The unit is the network route's `asset`, through lib/money's `assetLabel` —
 * the same label the plan card and My Agents print — and never the "usdc" in
 * a wire field's name. Testnet's escrow SAC wraps the NATIVE asset, so every
 * `*_usdc` figure on a settlement is XLM there, and a receipt that said
 * "USDC" was stating a currency no transfer moved (friction F-022). With no
 * asset known the figure prints bare: a guessed unit is the false claim.
 *
 * lib/money's `formatSettled` is the codebase's one definition of settled
 * value, so this only converts to it. It prints to the stroop — the chain's
 * own precision — which matters here: a credit of half a 0.005 step is 0.0025,
 * and a fixed three places would round the buyer's refund up to 0.003, a
 * figure the backend computed precisely so the UI would never re-derive it.
 *
 * FLOORED to the stroop, not rounded. Every figure here is money that has
 * moved or that the platform is about to move, and the chain moves whole
 * stroops: rounding half up printed a tenth of a millionth of a unit that no
 * transfer could carry, which on a receipt is a promise. The nudge before
 * the floor is for binary floating point alone — 0.57 * 10_000_000 is
 * 5699999.999999999 — and is a thousandth of a stroop, far below anything
 * the chain can express, so it restores the figure without inventing one.
 *
 * A value that is not a number prints as a dash, never "NaN XLM", and so
 * does a NEGATIVE one: nothing upstream rejects a backend sign error, and a
 * minus sign beside "Refunded" tells the buyer they owe the platform money.
 * A dash says what is true — the figure cannot be stated — where a clamp to
 * zero would state one the record does not support.
 */
export function formatAmount(
  n: number,
  asset: string | null | undefined,
): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  const stroops = Math.floor(Number((n * STROOPS_PER_UNIT).toFixed(3)));
  return formatSettled(stroops, asset);
}

/**
 * A credit share as the buyer is told it: "50%", "12.5%", "6.25%".
 *
 * The one definition, because the receipt and the dialog quote the SAME
 * policy at the same buyer and disagreed: `Intl.NumberFormat` at one decimal
 * read 0.0625 as "6.3%" beside the form's "6.25%", and it rounded UP —
 * promising a credit a fraction larger than the one the backend will pay.
 * So this floors to the hundredth of a percent: the figure is never more than
 * the policy in force, and trailing zeros are dropped so an exact half is
 * "50%" and not "50.00%".
 *
 * The nudge before flooring is for binary floating point alone — 0.57 *
 * 10_000 is 5699.999999999999 — and is far smaller than any share a policy can
 * express, so it restores the figure without inventing a hundredth.
 * A value that is not a number prints as a dash, as `formatAmount` does.
 */
export function formatCreditShare(fraction: number): string {
  if (!Number.isFinite(fraction)) return "—";
  const hundredthsOfPercent = Math.floor(fraction * 10_000 + 1e-6);
  return `${Number((hundredthsOfPercent / 100).toFixed(2))}%`;
}

/**
 * How a settled step names its agent: the registered name, or the agent id
 * when there is none.
 *
 * The one definition, because `agent_name ?? agent_id` and
 * `agent_name?.trim() || agent_id` disagreed on a name that is present but
 * empty — the same step read "Step 2 · ," in the dialog and "Step 2 ()" in
 * the confirmation. A name of only whitespace is no name: the id always
 * identifies the agent, and a blank never does.
 */
export function agentLabel(step: SettlementStepView): string {
  return step.agent_name?.trim() || step.agent_id;
}

// ── raising one on chain (escrow v3) ────────────────────────────

/**
 * What a submitted `open_dispute` came to, on `RegisterOutcome`'s terms, plus
 * the dispute code a FAILED one maps to and the dispute the backend adopted.
 */
export type DisputeSubmitOutcome = RegisterOutcome & {
  /** The refusal a FAILED call carries, as the dialog names refusals; null
   *  on success and for a failure the contract does not name. */
  code: DisputeErrorCode | null;
  /** The dispute the backend recorded off the landed call, when its submit
   *  hook answered in time (`SubmitResult.recorded`). */
  disputeId: string | null;
};

/** Escrow v3's `open_dispute` refusals (CANON §2). The call makes no
 *  cross-contract call, so a contract code here is the escrow's own. */
const OPEN_DISPUTE_CODES: Readonly<Record<number, DisputeErrorCode>> = {
  1: "not_the_payer",
  2: "step_not_settled",
  11: "dispute_window_closed",
  13: "hold_not_held",
};

const CONTRACT_CODE = [
  /Error\(Contract, #(\d+)\)/,
  /contract_code=<Uint32 \[uint32=(\d+)\]>/,
];

/** A submitted `open_dispute` in the buyer's terms. Never throws. */
export function interpretDisputeSubmit(r: SubmitResult): DisputeSubmitOutcome {
  const ok = r.status.toUpperCase() === "SUCCESS";
  const recorded = r.recorded;
  const disputeId =
    ok &&
    recorded?.kind === "dispute" &&
    typeof recorded.dispute_id === "string"
      ? recorded.dispute_id
      : null;
  if (ok) {
    return {
      ok,
      hash: r.hash,
      message: "Dispute opened on Stellar.",
      code: null,
      disputeId,
    };
  }
  const diagnostic = r.diagnostic ?? "";
  const match = CONTRACT_CODE.map((re) => re.exec(diagnostic)).find(Boolean);
  const code = match ? (OPEN_DISPUTE_CODES[Number(match[1])] ?? null) : null;
  return {
    ok,
    hash: r.hash,
    message: `The dispute transaction failed on Stellar (${r.status}).`,
    code,
    disputeId: null,
  };
}

/**
 * A v3 dispute built by the backend and checked here, ready for the buyer to
 * confirm and sign. Everything the confirm step shows comes from this — the
 * call as decoded, the reason as hashed, the fee as it will be charged — so
 * the buyer signs the hash of words they can see.
 */
export type PreparedDispute = {
  xdr: string;
  /** The reason exactly as the backend cleaned and hashed it. */
  reason: string;
  /** The cleaned reason differs from what the buyer typed (trimmed): the
   *  dialog then shows it on its own before the wallet opens (OD-S31-F). */
  cleaned: boolean;
  stepIndex: number;
  holdIdHex: string;
  /** This build's pin the call was held to. */
  escrowContract: string;
  /** The transaction's whole network fee, in stroops. */
  feeStroops: bigint;
  /** What the signed envelope must hash to (`assertSameTransaction`). */
  hashHex: string;
  /** When the hold releases, epoch ms on the server's clock. */
  releaseAtMs: number;
};

/** Refuses once a hold's release is within `DISPUTE_MARGIN_MS` on the
 *  server's clock — the backend's margin, so the buyer is never asked to
 *  sign a call the contract would refuse as `WindowClosed`. */
function requireHoldOpen(releaseAtMs: number, offsetMs: number): void {
  if (!(releaseAtMs - (Date.now() + offsetMs) > DISPUTE_MARGIN_MS)) {
    throw new DisputeRefusal(
      "dispute_window_closed",
      "This step's payout is about to be released, so it can no longer be disputed.",
    );
  }
}

/**
 * A build refusal in the dialog's codes. `hold_not_held` with the hold
 * already `disputed` is this step's dispute landing first — from another tab,
 * or a submit whose answer was lost (D-15) — so it reads as a duplicate and
 * the page re-reads the receipt.
 */
function buildRefusal(err: unknown, target: DisputeChallengeReq): unknown {
  if (!(err instanceof ApiError)) return err;
  if (err.code === "duplicate_dispute") {
    return new DisputeRefusal(
      "duplicate_dispute",
      "This step already has a dispute.",
      { dispute: duplicateOf(err, target), cause: err },
    );
  }
  if (err.code === "hold_not_held") {
    const body = isRecord(err.body) ? err.body : {};
    const envelope = isRecord(body.error) ? body.error : {};
    const state = body.state ?? envelope.state;
    return state === "disputed"
      ? new DisputeRefusal(
          "duplicate_dispute",
          "This step's payout is already disputed on Stellar.",
          { cause: err },
        )
      : new DisputeRefusal(
          "hold_not_held",
          "This step's payout is no longer held in escrow — it was released or already decided — so it can't be disputed.",
          { cause: err },
        );
  }
  const reasonMessage = reasonRefusalMessage(err);
  return reasonMessage === null
    ? err
    : new DisputeRefusal("reason_invalid", reasonMessage, { cause: err });
}

/**
 * Validate → build → check, for one step of an escrow v3 settlement (S2-31):
 * everything before the wallet is asked for anything.
 *
 * Refused before any request, as the dialog's `DisputeRefusal`s: a reason
 * the v2 rule refuses, a wallet that is not the payer, a step with no hold, a
 * hold whose release is within the margin, and a settlement on an escrow this
 * build does not pin (`escrow_unpinned` — the expectation is always the PIN,
 * never the backend's word). Then the backend builds the call, and its answer
 * is refused as an `XdrMismatch` unless it is for this step's hold on that
 * pin, its reason hash is the SHA-256 of the cleaned words it returned, and
 * the decoded transaction is exactly `open_dispute(payer, hold, hash)` from
 * the buyer's wallet (`assertInvocation`). The window is judged again once
 * the build is back: a slow build must not hand the wallet a dead call.
 */
export async function prepareDisputeOnChain(args: {
  settlement: SettlementView;
  step: SettlementStepView;
  reason: string;
  payer: string;
  network: ExplorerNetwork;
  /** The server's clock minus this browser's (`useDisputePanel`). */
  offsetMs?: number;
  build?: typeof buildOpenDispute;
}): Promise<PreparedDispute> {
  const { settlement, step, payer, network } = args;
  const offsetMs = args.offsetMs ?? 0;
  const typed = checkedReason(args.reason);
  requirePayer(payer, settlement);
  const hold = v3HoldId(step);
  if (hold === null) {
    throw new DisputeRefusal(
      "step_not_settled",
      "This step has no payout held in escrow, so there is nothing to dispute on it.",
    );
  }
  const releaseAtMs =
    (step.release_after ?? settlement.window_closes_at) * 1_000;
  requireHoldOpen(releaseAtMs, offsetMs);
  const asset = pinnedEscrowV3Asset(network, settlement.escrow_contract);
  const pin = asset === null ? null : pinnedEscrowV3Id(network, asset);
  if (pin === null) {
    throw new DisputeRefusal(
      "escrow_unpinned",
      "This site can't vouch for the escrow this run settled on, so it won't ask your wallet to sign anything. Nothing was sent.",
    );
  }
  const target = {
    job_id_hex: settlement.job_id_hex,
    step_index: step.step_index,
  };
  const built = await (args.build ?? buildOpenDispute)({
    payer,
    ...target,
    reason: typed,
  }).catch((err: unknown) => {
    throw buildRefusal(err, target);
  });
  if (built.escrow_contract !== pin) {
    throw new XdrMismatch(
      "wrong_contract",
      "The dispute the server built is not for this run's escrow.",
    );
  }
  if (built.hold_id_hex !== hold) {
    throw new XdrMismatch(
      "wrong_arg",
      "The dispute the server built is not for this step.",
    );
  }
  const reasonHash = await sha256Hex(built.reason);
  if (
    built.reason.trim().length === 0 ||
    reasonHash !== built.reason_hash_hex
  ) {
    throw new XdrMismatch(
      "wrong_arg",
      "The reason the server would record is not the one it showed.",
    );
  }
  const checked = await assertInvocation(built.xdr, {
    contract: pin,
    fn: "open_dispute",
    source: payer,
    args: [
      { kind: "address", value: payer },
      { kind: "bytes", hex: hold },
      { kind: "bytes", hex: reasonHash },
    ],
  });
  requireHoldOpen(releaseAtMs, offsetMs);
  return {
    xdr: built.xdr,
    reason: built.reason,
    cleaned: built.reason !== typed,
    stepIndex: step.step_index,
    holdIdHex: hold,
    escrowContract: pin,
    feeStroops: checked.feeStroops,
    hashHex: checked.hashHex,
    releaseAtMs,
  };
}

/** How a wallet-signed `open_dispute` ended, on `signAndSubmit`'s stages. */
export type OnChainDisputeOutcome =
  | { stage: "rejected" }
  | { stage: "sign_error"; error: FriendlyError }
  /** The submit dropped: the dispute MAY have landed. Never retried here —
   *  the receipt is re-read instead (D-15). */
  | { stage: "submit_error"; error: FriendlyError }
  | { stage: "settled"; result: SubmitResult; outcome: DisputeSubmitOutcome };

/**
 * Sign → check → submit a prepared dispute. The window is judged once more
 * before the wallet opens; the wallet's answer must hash exactly as the
 * checked transaction did (`assertSameTransaction`, thrown as the
 * `XdrMismatch` it is, with nothing submitted); and the submit runs through
 * the one shared sequence, `signAndSubmit`, so a declined prompt, a wallet
 * failure and a dropped submit read exactly as they do everywhere else.
 */
export async function signDisputeOnChain(
  prepared: PreparedDispute,
  args: {
    signXdr: (xdr: string) => Promise<string>;
    offsetMs?: number;
    submit?: (signedXdr: string) => Promise<SubmitResult>;
    onSigned?: () => void;
  },
): Promise<OnChainDisputeOutcome> {
  requireHoldOpen(prepared.releaseAtMs, args.offsetMs ?? 0);
  let mismatch: XdrMismatch | null = null;
  const signChecked = async (xdr: string): Promise<string> => {
    const signed = await args.signXdr(xdr);
    try {
      await assertSameTransaction(signed, prepared.hashHex);
    } catch (err) {
      if (err instanceof XdrMismatch) mismatch = err;
      throw err;
    }
    return signed;
  };
  const out = await signAndSubmit(prepared.xdr, signChecked, {
    submit: args.submit ?? submitSigned,
    onSigned: args.onSigned,
    interpret: interpretDisputeSubmit,
  });
  if (mismatch !== null) throw mismatch;
  if (out.stage !== "settled") return out;
  return {
    stage: "settled",
    result: out.result,
    outcome: interpretDisputeSubmit(out.result),
  };
}
