"use client";

/**
 * One escrow v3 step's hold, in one line (S2-31): where its payout is now —
 * held, due for release, released, disputed, being decided, refunded, or
 * paid after a rejected dispute — with the transaction that put it there.
 *
 * No countdown of its own (D-11): every hold of one settle releases at the
 * same instant, and the settlement's `WindowState` already counts down to
 * it on the receipt's one clock. No button either: the step's Dispute action
 * stays where every receipt has it, offered to the payer alone.
 */

import { StellarExpertLink } from "@/components/ui/stellar-link";
import type { HoldView } from "@/lib/disputes";
import type { DisputeViewer, WireAmount } from "@/lib/types";
import { cn } from "@/lib/utils";

const LINE = "font-mono text-[10px] leading-relaxed";

/** A share in basis points as a percentage: 2500 → "25%", 3333 → "33.33%". */
export function formatBps(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}

const amount = (a: WireAmount | null) => (a === null ? null : a.display);

function TxLink({
  tx,
  stepNumber,
  what,
}: {
  tx: string | null;
  stepNumber: number;
  what: string;
}) {
  if (!tx) return null;
  return (
    <StellarExpertLink
      kind="tx"
      id={tx}
      className="inline-flex min-h-6 items-center gap-[1ch]"
    >
      view step {stepNumber} {what} on stellar.expert
      <span aria-hidden="true"> ▸</span>
    </StellarExpertLink>
  );
}

/** What the line says for each state; null where there is nothing to say. */
function sentence(hold: HoldView, viewer: DisputeViewer): string | null {
  switch (hold.kind) {
    case "not_held":
      return null;
    case "held":
      return "held in escrow until the window closes";
    case "release_due":
      return "release due: paying the operator";
    case "released": {
      const paid = amount(hold.paid);
      return paid
        ? `released: ${paid} paid to the operator`
        : "released to the operator";
    }
    case "disputed":
      return "disputed: held in escrow while the arbiter decides";
    case "resolving":
      return "decision being recorded on Stellar";
    case "refunded": {
      const refund = amount(hold.refund);
      const share =
        hold.refundBps === null ? "" : ` (${formatBps(hold.refundBps)})`;
      const head = refund
        ? `refunded ${refund}${share} from escrow`
        : `refunded from escrow${share}`;
      return viewer === "payer" ? `${head} to you` : head;
    }
    case "rejected": {
      const paid = amount(hold.paid);
      return paid
        ? `dispute rejected: ${paid} paid to the operator`
        : "dispute rejected: paid to the operator";
    }
    case "unknown":
      return "hold state not readable: check the transaction on Stellar";
  }
}

export function HoldStateLine({
  hold,
  viewer,
  stepNumber,
}: {
  hold: HoldView;
  viewer: DisputeViewer;
  stepNumber: number;
}) {
  const text = sentence(hold, viewer);
  if (text === null) return null;
  const tone =
    hold.kind === "released" || hold.kind === "refunded"
      ? "text-emerald-300"
      : hold.kind === "disputed" ||
          hold.kind === "resolving" ||
          hold.kind === "release_due"
        ? "text-amber-300"
        : "text-muted";
  return (
    <span className="flex flex-col items-start gap-1 sm:items-end">
      <span className={cn(LINE, tone)}>{text}</span>
      {hold.kind === "released" && (
        <TxLink tx={hold.tx} stepNumber={stepNumber} what="release" />
      )}
      {hold.kind === "disputed" && (
        <TxLink tx={hold.tx} stepNumber={stepNumber} what="dispute" />
      )}
      {(hold.kind === "refunded" || hold.kind === "rejected") && (
        <TxLink tx={hold.tx} stepNumber={stepNumber} what="decision" />
      )}
      {/* Said to the payer alone: it is their dispute that was turned down. */}
      {hold.kind === "rejected" && viewer === "payer" && (
        <span className={cn(LINE, "max-w-[18rem] text-muted sm:text-right")}>
          The arbiter did not uphold your dispute, so this step&apos;s payout
          went to the operator.
        </span>
      )}
    </span>
  );
}
