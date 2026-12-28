/**
 * Raising a dispute on escrow v3 (S2-31): the buyer signs `open_dispute` in
 * their own wallet. The backend builds the call; everything here holds it to
 * the receipt and the decoded transaction before the wallet opens, holds the
 * wallet's answer to the hash that was checked, and reads the submit in the
 * buyer's terms.
 *
 * Its own module, apart from lib/disputes.ts, so the trace page's first load
 * carries none of it: only the dispute dialog, loaded when a buyer opens it,
 * imports this.
 */
import { ApiError, buildOpenDispute, submitSigned } from "./api";
import type { ExplorerNetwork } from "./contract-addresses";
import {
  DISPUTE_MARGIN_MS,
  DisputeRefusal,
  checkedReason,
  duplicateOf,
  reasonRefusalMessage,
  requirePayer,
  v3HoldId,
} from "./disputes";
import { pinnedEscrowV3Asset, pinnedEscrowV3Id } from "./escrow-v3-address";
import type { RegisterOutcome } from "./register-submit";
import { signAndSubmit } from "./sign-submit";
import type {
  DisputeChallengeReq,
  DisputeErrorCode,
  SettlementStepView,
  SettlementView,
  SubmitResult,
} from "./types";
import type { FriendlyError } from "./wallet-errors";
import {
  XdrMismatch,
  assertInvocation,
  assertSameTransaction,
  sha256Hex,
} from "./xdr-guard";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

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
