import { assetLabel } from "@/lib/money";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ErrorNote } from "@/components/ui/error-note";
import {
  StellarExpertLink,
  defaultExplorerNetwork,
} from "@/components/ui/stellar-link";
import { fallbackReputationLedgerId } from "@/lib/contract-addresses";
import { pinnedLedgerV3Id } from "@/lib/reputation-v3-address";
import type { ReputationParams } from "@/lib/types";
import { cn } from "@/lib/utils";

// Fallback until /reputation/params loads. The id comes from the shared
// address book (lib/contract-addresses.ts) rather than a local constant so
// there is one place in this repo to be stale, and so CI can compare that one
// place against the deploy scripts' address book. Resolved against the BUILD's
// network — a fallback is shown precisely when the backend has not told us
// which network it is on, so its own reported network cannot select it.
const FALLBACK_CONTRACT_ID = fallbackReputationLedgerId(defaultExplorerNetwork);

// The receipt-bound ledger this build holds a buyer's rating to, against the
// same build-time network. Null until ledger v3 is deployed there: never a
// guessed id (lib/reputation-v3-address.ts).
const PINNED_LEDGER_V3_ID = pinnedLedgerV3Id(defaultExplorerNetwork);

/**
 * What can be said about ledger v3's id. The backend's report is the reading
 * of the chain; the build's pin is what a buyer's rating is held to before
 * the wallet opens. Shown as the backend reports it, and flagged when the two
 * disagree, because the receipt then refuses to ask for a signature.
 */
type LedgerV3View =
  | { kind: "none" }
  | { kind: "live"; id: string }
  | { kind: "pinned"; id: string }
  | { kind: "mismatch"; id: string; pinned: string };

/** What the card says scores are read from, for each state of ledger v3. */
const LEDGER_SUMMARY: Record<
  LedgerV3View["kind"],
  (network: string) => string
> = {
  none: (network) =>
    `Every score is read from v2. ReputationLedger v3, which takes a rating only against a paid step's escrow receipt, is not deployed on ${network} yet.`,
  pinned: () =>
    "ReputationLedger v3, which takes a rating only against a paid step's escrow receipt, is pinned by this build but not yet reported by the backend, so scores may still be read from v2 alone.",
  live: () =>
    "Scores add the decayed evidence of both ledgers. v2 keeps the history it holds; v3 takes a rating only against a paid step's escrow receipt, weighted by what that receipt says was charged.",
  mismatch: () =>
    "Scores add the decayed evidence of both ledgers. v2 keeps the history it holds; v3 takes a rating only against a paid step's escrow receipt, weighted by what that receipt says was charged.",
};

function ledgerV3View(
  live: string | null,
  pinned: string | null,
): LedgerV3View {
  if (live) {
    return pinned !== null && pinned !== live
      ? { kind: "mismatch", id: live, pinned }
      : { kind: "live", id: live };
  }
  return pinned !== null ? { kind: "pinned", id: pinned } : { kind: "none" };
}

const METHODS = [
  {
    method: "submit",
    signature:
      "submit(caller, agent_id, job_id, rating_0_to_100, weight, payer, kind)",
    notes:
      'v2 only — scorer-gated write, replay-guarded per (agent, job); kind is "auto" | "buyer" | "dispute"',
  },
  {
    method: "submit_for_receipt",
    signature:
      "submit_for_receipt(caller, escrow, hold_id, rating_0_to_100, kind)",
    notes:
      "v3 only — the scorer's automatic rating of a paid step, weighted by what its escrow receipt says was charged; never while the hold is disputed",
  },
  {
    method: "rate",
    signature: "rate(payer, escrow, hold_id, rating_0_to_100)",
    notes:
      "v3 only — the paying wallet's own rating, once per hold; refused while disputed and when the payer owns the agent",
  },
  {
    method: "record_dispute",
    signature: "record_dispute(caller, escrow, hold_id)",
    notes:
      "v3 only — scorer-gated; counts a dispute the arbiter refunded, adds no weight",
  },
  {
    method: "rep_state",
    signature: "rep_state(agent_id)",
    notes:
      "decayed evidence state (sum_w, weight, count, disputed), on each ledger",
  },
  {
    method: "avg_bps",
    signature: "avg_bps(agent_id)",
    notes: "decayed raw mean, 0–10000",
  },
  {
    method: "rep_bps",
    signature: "rep_bps(agent_id, prior_bps, prior_weight)",
    notes: "prior-smoothed mean computed on-chain",
  },
  {
    method: "dispute_rate_bps",
    signature: "dispute_rate_bps(agent_id)",
    notes: "dispute share of an agent's evidence, 0–10000",
  },
  {
    method: "set_scorer",
    signature: "set_scorer(new_scorer)",
    notes: "admin only",
  },
];

const ERRORS = [
  { name: "Unauthorized", code: 1 },
  { name: "NotFound", code: 2 },
  { name: "Replay", code: 7 },
  { name: "OutOfRange", code: 100 },
  { name: "NotAllowed", code: 20, ledger: "v3" },
  { name: "ReceiptMismatch", code: 21, ledger: "v3" },
  { name: "NotSettled", code: 22, ledger: "v3" },
];

/** A ledger's id, shortened, with its full id for hover and screen readers. */
function LedgerChip({ id, note }: { id: string; note: string | null }) {
  return (
    <span
      title={note ? `${id} — ${note}` : id}
      aria-label={note ? `${id}, ${note}` : id}
      className={cn(
        "clip-cyber-sm border px-2 py-0.5 font-mono text-[10px] tracking-widest",
        note
          ? "border-magenta/40 bg-magenta/5 text-magenta"
          : "border-border bg-bg/60 text-muted",
      )}
    >
      {id.slice(0, 8)}…{id.slice(-4)}
    </span>
  );
}

/**
 * ReputationLedger reference card — both ledgers' contract ids with explorer
 * links (v2, the legacy history, and v3, which takes ratings only against an
 * escrow receipt), the method interface, error codes, and a constants strip
 * driven by the /reputation/params response (em dashes while params is null).
 *
 * When that read fails the constants strip is replaced by an announced error:
 * five em dashes look like a ledger with nothing configured rather than a
 * backend we could not reach.
 */
export function OnchainDetails({
  params,
  loading = false,
  error = null,
  retrying = false,
  onRetry,
  asset = null,
  ledgerV3 = null,
}: {
  params: ReputationParams | null;
  loading?: boolean;
  error?: string | null;
  /** An automatic retry is scheduled or in flight (`useFetch.retrying`). */
  retrying?: boolean;
  onRetry?: () => void;
  /** The network route's `asset`: what evidence weight is denominated in
   *  ("native" → XLM on testnet). Unknown → no unit, never "USDC". */
  asset?: string | null;
  /** Ledger v3's id as the backend reports it on the network route
   *  (`contracts.reputation_ledger_v3`); null until it does. */
  ledgerV3?: string | null;
}) {
  const unit = assetLabel(asset);
  // A hardcoded id is a guess about the chain, not a reading of it: the
  // backend may be pointed at a redeployed ledger. Rendered as "unverified"
  // so a stale constant is never mistaken for on-chain truth.
  const verified = Boolean(params?.contract_id);
  const contractId = params?.contract_id ?? FALLBACK_CONTRACT_ID;
  const network = params?.network ?? defaultExplorerNetwork;
  const v3 = ledgerV3View(ledgerV3, PINNED_LEDGER_V3_ID);
  const constants = [
    {
      label: "epoch length",
      value: params ? `${params.epoch_seconds / 86400} days` : null,
    },
    {
      label: "retention per epoch",
      value: params ? `${params.decay_bps_per_epoch / 100}%` : null,
    },
    {
      label: "full-forget horizon",
      value: params ? `${params.max_decay_epochs} epochs` : null,
    },
    {
      label: "weight cap",
      value: params
        ? `${params.max_rating_weight_usdc}${unit ? ` ${unit}` : ""}`
        : null,
    },
    {
      label: "read cache TTL",
      value: params ? `${params.read_ttl_seconds}s` : null,
    },
  ];

  return (
    <Card>
      <h2 className="text-lg font-semibold tracking-tight">ReputationLedger</h2>
      <p className="mt-1 text-sm text-muted">
        {LEDGER_SUMMARY[v3.kind](network)}
      </p>

      <ul className="mt-4 space-y-2">
        <li className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
            v2 · legacy history
          </span>
          <LedgerChip
            id={contractId}
            note={
              verified
                ? null
                : "hardcoded fallback, not confirmed by the backend"
            }
          />
          {!verified && <Badge tone="magenta">unverified</Badge>}
          <StellarExpertLink kind="contract" id={contractId} network={network}>
            view v2 on stellar.expert ▸
          </StellarExpertLink>
        </li>
        <li className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
            v3 · receipt-bound
          </span>
          {v3.kind === "none" ? (
            <span className="font-mono text-[10px] text-muted">
              not deployed yet
            </span>
          ) : (
            <>
              <LedgerChip
                id={v3.id}
                note={
                  v3.kind === "pinned"
                    ? "this build's pin, not confirmed by the backend"
                    : v3.kind === "mismatch"
                      ? `differs from this build's pin ${v3.pinned}`
                      : null
                }
              />
              {v3.kind === "pinned" && <Badge tone="magenta">unverified</Badge>}
              {v3.kind === "mismatch" && (
                <Badge tone="magenta">differs from build</Badge>
              )}
              <StellarExpertLink kind="contract" id={v3.id} network={network}>
                view v3 on stellar.expert ▸
              </StellarExpertLink>
            </>
          )}
        </li>
      </ul>

      {!verified && (
        <p className="mt-2 font-mono text-[10px] text-magenta">
          v2 contract id not confirmed by the backend — showing the build-time
          fallback for {defaultExplorerNetwork}. Verify on-chain before trusting
          it.
        </p>
      )}
      {v3.kind === "mismatch" && (
        <p className="mt-2 font-mono text-[10px] text-magenta">
          The backend reports a v3 ledger this build does not pin, so no receipt
          will ask a wallet to sign a rating until the two agree.
        </p>
      )}

      {/* Stacked on a phone, like the rubric, and the signature wraps at its
          commas: held to one line it pushed the notes off the card up to md. Roles are explicit because changing
          a table part's `display` drops its semantics in some browsers. */}
      <div className="mt-5">
        <table role="table" className="block w-full text-sm sm:table">
          <thead
            role="rowgroup"
            className="sr-only sm:not-sr-only sm:table-header-group"
          >
            <tr
              role="row"
              className="border-b border-border font-mono text-[10px] uppercase tracking-[0.25em] text-muted"
            >
              <th
                role="columnheader"
                scope="col"
                className="pb-3 pr-4 text-left"
              >
                method
              </th>
              <th
                role="columnheader"
                scope="col"
                className="pb-3 pr-4 text-left"
              >
                signature
              </th>
              <th role="columnheader" scope="col" className="pb-3 text-left">
                notes
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block sm:table-row-group">
            {METHODS.map((row) => (
              <tr
                role="row"
                key={row.method}
                className="block border-b border-border/50 py-3 last:border-0 sm:table-row sm:py-0"
              >
                <th
                  role="rowheader"
                  scope="row"
                  className="block pr-4 text-left sm:table-cell sm:py-3 font-mono font-normal text-cyan"
                >
                  {row.method}
                </th>
                <td
                  role="cell"
                  className="block break-all py-1 pr-4 font-mono text-xs text-text sm:table-cell sm:break-normal sm:py-3"
                >
                  {row.signature}
                </td>
                <td
                  role="cell"
                  className="block text-muted sm:table-cell sm:py-3"
                >
                  {row.notes}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
          error codes
        </span>
        {ERRORS.map((e) => (
          <Badge key={e.name} tone="magenta">
            {e.name} = {e.code}
            {e.ledger ? ` (${e.ledger})` : ""}
          </Badge>
        ))}
      </div>

      <div className="mt-5 border-t border-border/50 pt-4">
        {/* Error before the constants strip, and it stays put across an
            automatic retry — the alternative is five em dashes blinking in
            and out of a card that claims to describe the live ledger. */}
        {error ? (
          <ErrorNote
            className="clip-cyber-sm"
            onRetry={onRetry}
            retrying={retrying || loading}
          >
            ledger constants unavailable — epoch length, decay, weight cap and
            cache TTL could not be read from the backend. {error}
          </ErrorNote>
        ) : (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {constants.map((c) => (
              <div key={c.label}>
                <dt className="text-[10px] uppercase tracking-widest text-muted">
                  {c.label}
                </dt>
                <dd className="mt-1 font-mono text-sm text-text">
                  {c.value ?? "—"}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </Card>
  );
}
