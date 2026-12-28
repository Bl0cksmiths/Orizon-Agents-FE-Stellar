import { formatRemaining } from "@/lib/disputes";
import { formatLocalTime } from "@/lib/local-time";
import type { DisputePanelView } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The settled view's window, lifted from the frozen type so the two cannot drift. */
export type DisputeWindow = Extract<
  DisputePanelView,
  { kind: "settled" }
>["window"];

// Moved to lib/local-time so the plan card can date a reclaim without this
// module's dispute imports; re-exported so every caller here is unchanged.
export { formatLocalTime };

/**
 * Whether the dispute window is open, and until when.
 *
 * Pure: it renders the `remainingMs` it is handed and keeps no clock of its
 * own. The page's dispute hook owns the one clock — server-corrected, and
 * ticking as fast as the label can change — so a second timer here would only
 * give the countdown two opinions of what time it is. It follows that this
 * never decides the window has closed: that flips when the view says so.
 *
 * Screen readers: the countdown sits in an `aria-live="off"` span, so
 * it is readable on demand but never announced — which also holds if the page
 * ever wraps this panel in a live region, since the nearest `aria-live` wins.
 * What IS announced is the one-sentence summary above it: a polite status
 * that names the absolute closing time, so its text changes exactly once, when
 * the window closes. The visible label and time it duplicates are hidden from
 * assistive tech so the same sentence is not read twice.
 */
export function WindowState({
  window: win,
  settledAtMs,
  holds = false,
  className,
}: {
  window: DisputeWindow;
  /** Epoch ms, server clock — where the window started, for the gauge. */
  settledAtMs: number;
  /**
   * Escrow v3: each step's payout is held until the window closes and then
   * released to its operator, so the countdown says so — it is the one
   * countdown for every hold of the run (D-11).
   */
  holds?: boolean;
  className?: string;
}) {
  const { remainingMs } = win;
  const closesAt = formatLocalTime(win.closesAtMs);
  const closesAtIso = new Date(win.closesAtMs).toISOString();

  // Share of the window still to run, for the gauge only. A malformed window
  // (closing at or before settlement) draws empty rather than dividing by it.
  const span = win.closesAtMs - settledAtMs;
  const leftPct =
    span > 0 ? Math.min(100, Math.max(0, (remainingMs / span) * 100)) : 0;

  return (
    <div
      className={cn(
        "clip-cyber-sm border px-4 py-3",
        win.open ? "border-cyan/30 bg-cyan/5" : "border-border/60 bg-bg/40",
        className,
      )}
    >
      {/* Kept as the first child in both states so React reuses the node:
          its text changing in place is what makes the close announced. */}
      <p role="status" className="sr-only">
        {win.open
          ? `Dispute window open until ${closesAt}.${holds ? " Held payouts are released to their operators then, unless disputed." : ""}`
          : `The dispute window closed on ${closesAt}.`}
      </p>

      {win.open ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span
              aria-hidden="true"
              className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.25em] text-cyan"
            >
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-cyan shadow-[0_0_8px_#00FFD1] motion-reduce:animate-none" />
              Dispute window open
            </span>
            <span
              aria-live="off"
              className="font-mono text-sm tabular-nums text-text"
            >
              {formatRemaining(remainingMs)}
            </span>
          </div>
          <div aria-hidden="true" className="mt-3 h-1 bg-white/5">
            <div
              className="h-full bg-cyan/70 shadow-[0_0_8px_#00FFD1]"
              style={{ width: `${leftPct}%` }}
            />
          </div>
          <p
            aria-hidden="true"
            className="mt-2 font-mono text-[11px] text-muted"
          >
            {holds
              ? "closes, and held payouts release to their operators, "
              : "closes "}
            <time dateTime={closesAtIso}>{closesAt}</time>
          </p>
        </>
      ) : (
        <>
          <span
            aria-hidden="true"
            className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.25em] text-muted"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-border" />
            Dispute window closed
          </span>
          <p
            aria-hidden="true"
            className="mt-2 font-mono text-[11px] text-muted"
          >
            closed <time dateTime={closesAtIso}>{closesAt}</time>
          </p>
        </>
      )}
    </div>
  );
}
