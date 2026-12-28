"use client";
import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisputeDialogCloseReason } from "@/components/disputes/dispute-dialog";
import { AmountAssetProvider } from "@/components/disputes/amount-asset";
import {
  ReceiptPanel,
  type RatingControl,
} from "@/components/disputes/receipt-panel";
import {
  RECEIPT_RECOVERED,
  ReceiptOutageNote,
  receiptOutageStatus,
} from "@/components/disputes/receipt-outage";
import { ReclaimControl } from "@/components/escrow/reclaim-control";
import { Card } from "@/components/ui/card";
import { ErrorNote } from "@/components/ui/error-note";
import { LoadingStatus, Skeleton } from "@/components/ui/skeleton";
import type {
  Dispute,
  DisputePanelView,
  SettlementStepView,
  SettlementView,
} from "@/lib/types";
import {
  getHeldAuthorization,
  type HeldAuthorization,
} from "@/lib/held-authorizations";
import type { EscrowGeneration } from "@/lib/escrow-generation";
import { useDisputePanel } from "@/lib/use-dispute-panel";
import { useReasonUnlock } from "@/lib/use-reason-unlock";
import { cn } from "@/lib/utils";
import { useWallet } from "@/lib/wallet";

type SettledView = Extract<DisputePanelView, { kind: "settled" }>;

// The form and its entrance motion are 34 KB of the trace page's first load
// (445 KB → 411 KB) that only a payer inside an open window can ever use — not
// a stranger on a shared link, not anyone once the window has closed — so
// they are fetched the moment such a payer is on the page, and not before.
const loadDisputeDialog = () => import("@/components/disputes/dispute-dialog");
const DisputeDialog = dynamic(
  () => loadDisputeDialog().then((m) => m.DisputeDialog),
  { ssr: false },
);

/**
 * The settlement a dispute is raised against, rebuilt from the panel's view.
 * The view carries every field of the record, renamed and in milliseconds,
 * so this is a lossless inverse rather than a second source of truth.
 */
function settlementOf(view: SettledView): SettlementView {
  return {
    job_id_hex: view.jobIdHex,
    payer: view.payer,
    settled_at: Math.round(view.settledAtMs / 1000),
    window_closes_at: Math.round(view.window.closesAtMs / 1000),
    settled_usdc: view.settledUsdc,
    charge_tx: view.chargeTx,
    proof_tx: view.proofTx,
    steps: view.steps.map((s) => s.step),
    policy: view.policy,
    // The run's own escrow, which picks the dialog's path (D-7): without it
    // a v3 run would be offered v2's signed message.
    ...(view.escrowVersion === undefined
      ? {}
      : { escrow_version: view.escrowVersion }),
    ...(view.escrowContract === undefined
      ? {}
      : { escrow_contract: view.escrowContract }),
  };
}

/**
 * The step a dialog is about, the settlement it was charged under, and the
 * exact instant its window closes — the view's, in ms, where the settlement
 * rebuilt above rounds it to whole seconds.
 */
type DisputeTarget = {
  step: SettlementStepView;
  settlement: SettlementView;
  closesAtMs: number;
};

/**
 * A skeleton bar centred in a line box of the text it stands in for, so each
 * placeholder takes the height its real line will: the bar is the shimmer,
 * the box is the layout.
 */
function Line({
  box,
  bar,
  className,
}: {
  box: string;
  bar: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center", box, className)}>
      <Skeleton className={bar} />
    </div>
  );
}

/**
 * An invisible stand-in exactly as long as the value it holds a place for, in
 * that value's font, under a shimmer: it wraps wherever the real value will,
 * at every width, where a count of skeleton lines could only be tuned for
 * one or two.
 */
function Ghost({ text }: { text: string }) {
  return (
    <div className="relative">
      <span className="invisible">{text}</span>
      <Skeleton className="absolute inset-x-0 inset-y-0.5" />
    </div>
  );
}

/**
 * The receipt's facts as the panel lists them, with values as long as the
 * real ones: a G-address is 56 characters and a transaction hash 64, set in
 * the same monospace, so they break onto as many lines as the real ones do.
 */
const FACTS = [
  { label: "payer", value: "G".repeat(56), link: true },
  { label: "settled", value: "Sep 30, 2026, 12:00 PM GMT+8", link: false },
  { label: "charge", value: "0".repeat(64), link: true },
  { label: "seal", value: "0".repeat(64), link: true },
] as const;

/** As long as the credit terms line the panel shows beside its actions. */
const TERMS_GHOST =
  "terms · An upheld dispute credits a share of that step's charge back to you, paid by the platform and never clawed back from the agent. The platform decides each dispute; there is no on-chain arbitration.";

/**
 * How many step rows the skeleton reserves when nothing better is known.
 * Every other dimension here is measured against the real panel; this one
 * cannot be, because the count only arrives with the answer.
 */
const DEFAULT_SKELETON_STEPS = 3;

/** Where a task's last known step count is kept; see `useSkeletonSteps`. */
const STEPS_KEY = "orizon.receipt-steps";

/**
 * The step count remembered for this task, or the default.
 *
 * The rows are the tallest part of the receipt and their number was a
 * literal three, which is right for one fixture and wrong for every other
 * workflow: at 360px a one-step receipt yanked the trace log 383px UP under
 * the reader, and a six-step one pushed it 579px down — two thirds of a phone
 * screen, the exact jump the skeleton exists to prevent. A first visit still
 * cannot know; a reload, a revisit or a back-navigation can, and those are
 * how a settled trace is usually seen loading at all.
 *
 * Read after mount, never during render: there is no `sessionStorage` on the
 * server, and a first paint that disagreed with the server's would be a
 * hydration mismatch. The skeleton stands for a whole round trip, so the
 * correction lands long before the receipt does.
 *
 * Session storage, not local: a placeholder height has no business outliving
 * the session that measured it. Every access is guarded — a private window or
 * blocked site data throws on the property itself, and a skeleton is never
 * worth an error.
 */
function useSkeletonSteps(taskId: string | null, settled: number | null) {
  const [steps, setSteps] = useState(DEFAULT_SKELETON_STEPS);

  useEffect(() => {
    if (taskId === null) return;
    try {
      const held = window.sessionStorage.getItem(`${STEPS_KEY}:${taskId}`);
      const count = held === null ? NaN : Number(held);
      if (Number.isInteger(count) && count >= 0) setSteps(count);
    } catch {
      // No storage to read: the default stands.
    }
  }, [taskId]);

  useEffect(() => {
    if (taskId === null || settled === null) return;
    try {
      window.sessionStorage.setItem(`${STEPS_KEY}:${taskId}`, String(settled));
    } catch {
      // No storage to write: the next load reserves the default.
    }
  }, [taskId, settled]);

  return steps;
}

/**
 * The receipt's own frame, drawn empty while it loads: the card, header,
 * facts, window, terms and step rows of a settled receipt, each in the line
 * boxes the panel's text occupies at a phone's width and a desktop's.
 *
 * A short placeholder reserved none of it, and the settlement arriving then
 * shoved the trace log most of a screen down under the reader. Measured
 * against the rendered panel by the dispute e2e spec, which fails the build if
 * the log moves by more than a line when the receipt lands.
 */
function ReceiptSkeleton({ steps }: { steps: number }) {
  return (
    <div aria-busy="true">
      <LoadingStatus label="Loading the receipt…" />
      <Card className="p-4 sm:p-6">
        {/* Card wraps its children in one div, so the stack's spacing has to
            live on a div of its own inside it. */}
        <div className="space-y-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex h-7 items-center gap-2">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-20" />
              </div>
              <Line box="mt-1 h-5" bar="h-3.5 w-36" />
            </div>
            <div className="flex flex-col sm:items-end">
              <Line box="h-[15px]" bar="h-2.5 w-24" />
              <Line box="mt-3 h-9" bar="h-7 w-40" />
            </div>
          </div>

          <div className="space-y-3 font-mono text-sm">
            {FACTS.map(({ label, value, link }) => (
              <div
                key={label}
                className="flex items-start justify-between gap-4 border-b border-border/40 pb-2 last:border-0"
              >
                <div className="pt-1 text-[10px] uppercase tracking-widest">
                  <Ghost text={label} />
                </div>
                <div className="break-all text-right">
                  <Ghost text={value} />
                  {/* h-6: the explorer link's 24px target (WCAG 2.5.8). */}
                  {link && <Line box="mt-1 h-6 justify-end" bar="h-2.5 w-36" />}
                </div>
              </div>
            ))}
          </div>

          <div className="clip-cyber-sm border border-border/60 px-4 py-3">
            {/* Label and countdown, in their own fonts: they share a line or
                wrap onto two exactly where the real pair does. */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <div className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.25em]">
                <div className="h-2 w-2 shrink-0" />
                <Ghost text="Dispute window open" />
              </div>
              <div className="font-mono text-sm tabular-nums">
                <Ghost text="22h 59m left" />
              </div>
            </div>
            <Skeleton className="mt-3 h-1 w-full" />
            <div className="mt-2 font-mono text-[11px]">
              <Ghost text="closes Sep 30, 2026, 12:00 PM GMT+8" />
            </div>
          </div>

          <div className="max-w-2xl text-xs leading-relaxed">
            <Ghost text={TERMS_GHOST} />
          </div>

          <div className="space-y-3 border-t border-border/60 pt-5">
            <Line box="h-[16.5px]" bar="h-2.5 w-12" />
            {Array.from({ length: steps }).map((_, i) => (
              <div
                key={i}
                className="clip-cyber-sm flex h-[180px] flex-col gap-3 border border-border/60 p-4 sm:h-[115px] sm:flex-row sm:justify-between"
              >
                <div className="flex min-w-0 gap-3">
                  <Skeleton className="h-7 w-7 shrink-0" />
                  <div className="min-w-0 space-y-3">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-44 max-w-full" />
                  </div>
                </div>
                <div className="flex flex-col gap-2 pl-10 sm:items-end sm:pl-0">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-8 w-24" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}

type Props = {
  taskId: string | null;
  /** The trace stream has sealed, so the workflow can have settled. */
  workflowDone: boolean;
  /** The trace page's demo replay: a run nobody paid for. */
  demo: boolean;
  /**
   * The network route's `asset`, which every amount on the receipt and the
   * dispute form is denominated in ("native" → XLM on testnet). null or
   * undefined while it is unknown, and amounts then print with no unit.
   */
  asset?: string | null;
  /**
   * The escrow the deployment settles through (`escrowGeneration`). Only v2
   * holds a failed settlement's funds, so only v2 is offered a reclaim.
   */
  escrowGeneration: EscrowGeneration;
};

/**
 * The receipt and the dispute action for one workflow, mounted above the
 * trace.
 *
 * Everything that changes on the window's tick lives in here — the hook's
 * clock, the panel it feeds, the open dialog — so a tick re-renders this
 * subtree and never the trace page. Memoized on its four primitive props for
 * the same reason in the other direction: the page re-renders on every trace
 * line, and no trace line changes what the receipt says.
 */
/**
 * The way back for funds a failed settlement left in escrow, offered on the
 * receipt only to the session that signed the authorization.
 */
function ReceiptReclaim({ held }: { held: HeldAuthorization }) {
  return (
    <section
      aria-labelledby="receipt-reclaim-heading"
      className="clip-cyber-sm border border-magenta/40 bg-magenta/5 p-4"
    >
      <h3
        id="receipt-reclaim-heading"
        className="text-sm font-semibold tracking-tight"
      >
        Reclaim your funds
      </h3>
      <p className="mt-1 mb-3 text-xs leading-relaxed text-muted">
        You signed this run&apos;s authorization in this browser session, so you
        can take back what it moved into escrow here. If the platform has
        already returned it, the escrow says so and nothing is sent.
      </p>
      <ReclaimControl held={held} />
    </section>
  );
}

export const DisputeSection = memo(function DisputeSection({
  taskId,
  workflowDone,
  demo,
  asset,
  escrowGeneration,
}: Props) {
  const {
    view,
    loading,
    error,
    outage,
    outageGaveUp,
    refresh,
    offsetMs,
    adopt,
    expectSentDispute,
  } = useDisputePanel(taskId, {
    workflowDone,
    demo,
  });
  const { connect, signXdr } = useWallet();
  // A v3 step's rating is signed by the connected wallet, and a landed one
  // re-reads the receipt. The demo's receipt is not on chain: no prompt.
  const rating = useMemo<RatingControl | null>(
    () =>
      demo
        ? null
        : { signXdr: (xdr) => signXdr(xdr), onRated: () => void refresh() },
    [demo, signXdr, refresh],
  );
  // A settlement that FAILED leaves whatever the authorization moved into
  // escrow there, and the platform may not have released it. The reclaim
  // needs the authorization id, which the receipt deliberately does not
  // carry — only the session that signed it holds it. Read after mount:
  // sessionStorage does not exist on the server, and reading it in render
  // would draw a different tree on each side of hydration.
  const settlementFailed =
    (view.kind === "not_settled" || view.kind === "settled") &&
    view.settlementState === "failed";
  const [reclaimable, setReclaimable] = useState<HeldAuthorization | null>(
    null,
  );
  useEffect(() => {
    setReclaimable(
      settlementFailed && taskId ? getHeldAuthorization(taskId) : null,
    );
  }, [settlementFailed, taskId]);
  // The payer's own words, withheld from a tab without the task's token,
  // shown again on their signature (D-067). Only a click signs.
  const unlock = useReasonUnlock(demo ? null : taskId, refresh);
  const { unlock: runUnlock } = unlock;
  const onUnlock = useCallback(() => {
    void runUnlock();
  }, [runUnlock]);
  const skeletonSteps = useSkeletonSteps(
    demo ? null : taskId,
    view.kind === "settled" ? view.steps.length : null,
  );
  // Where the dialog puts focus when it closes onto a page that no longer has
  // the button it was opened from — which is every successful dispute, since
  // the step swaps its action for its receipt the moment the refresh lands.
  // The receipt's own heading is the one node on the panel that survives that
  // swap, so a keyboard or screen-reader user comes back to the receipt they
  // were reading instead of to the top of the document.
  const receiptHeadingRef = useRef<HTMLHeadingElement>(null);
  // The open dialog's step, and the settlement as it stood at the click. A
  // settlement record never changes once written, so the snapshot is exact —
  // and the dialog is not handed a new object on every tick of the countdown.
  const [target, setTarget] = useState<DisputeTarget | null>(null);

  const canDispute =
    view.kind === "settled" &&
    view.steps.some(({ state }) => state.kind === "disputable");
  // Fetched as soon as there is a Dispute button, so the form is ready by the
  // time it is pressed.
  useEffect(() => {
    if (canDispute) void loadDisputeDialog();
  }, [canDispute]);

  // Said once a submit turned out to be a second dispute on a step that
  // already had one: the dialog closes itself on that answer, and the step
  // swapping its action for a receipt is not, by itself, an explanation.
  const [alreadyDisputed, setAlreadyDisputed] = useState<string | null>(null);

  const onDispute = (step: SettlementStepView) => {
    if (view.kind !== "settled") return;
    setAlreadyDisputed(null);
    setTarget({
      step,
      settlement: settlementOf(view),
      closesAtMs: view.window.closesAtMs,
    });
  };
  const onConnect = useCallback(() => {
    void connect();
  }, [connect]);
  // Every way out but a plain dismissal means the receipt is out of date: a
  // `duplicate_dispute` (the step already had one, raised elsewhere) or a
  // refusal that proves the window or the step is not what it shows. The
  // re-read is what makes the step show that dispute, or lose its action,
  // instead of offering one the server would refuse.
  //
  // A `duplicate_dispute` comes with the step's ORIGINAL dispute when the 409
  // carried one: it is shown on the step at once, whether or not the re-read
  // lands (D-057). Waiting on the re-read alone left a step whose re-read
  // failed offering Dispute again — and a second signature for nothing.
  // Focus, once a re-read that a close or a submit asked for has landed. The
  // dialog hands focus back to the Dispute button it was opened from — and
  // then the re-read takes that button away (the step is disputed now, or
  // the window has closed), leaving focus on <body>, from where the next Tab
  // starts the whole page again (WCAG 2.4.3). The receipt's heading is the
  // one node that outlives the swap. Only a focus that was lost is moved: a
  // buyer already somewhere else keeps their place.
  //
  // Checked in an effect, after the commit, never straight off the resolved
  // promise: the answer can resolve before React has drawn it, and the button
  // is only gone — and focus only lost — once it has.
  const [refocusAfter, setRefocusAfter] = useState(0);
  const keepFocus = useCallback(() => setRefocusAfter((n) => n + 1), []);
  useEffect(() => {
    if (refocusAfter === 0) return;
    const active = document.activeElement;
    if (active === null || active === document.body || !active.isConnected) {
      receiptHeadingRef.current?.focus();
    }
  }, [refocusAfter]);

  const onClose = useCallback(
    (reason: DisputeDialogCloseReason, existing?: Dispute | null) => {
      if (reason === "duplicate_dispute") {
        if (existing) adopt(existing);
        setAlreadyDisputed(
          existing
            ? `Step ${existing.step_index + 1} (${existing.agent_id}) already had a dispute, raised earlier — perhaps from another tab — so no second one was raised. It is shown below.`
            : "This step already had a dispute, raised earlier — perhaps from another tab — so no second one was raised.",
        );
      }
      setTarget(null);
      if (reason !== "dismissed") void refresh().then(keepFocus);
    },
    [refresh, adopt, keepFocus],
  );
  // A dispute raised here is shown on its step at once, from the record the
  // server returned, and then re-read: a re-read that fails cannot put the
  // step's Dispute action back.
  const onSubmitted = useCallback(
    (dispute: Dispute) => {
      adopt(dispute);
      void refresh().then(keepFocus);
    },
    [refresh, adopt, keepFocus],
  );
  // Escrow v3: the buyer's own call was sent — landed, or with its answer
  // lost — and the backend records the dispute off a landed one. Read now,
  // and on the in-flight ladder until the step shows it (D-15).
  const onSentOnChain = useCallback(
    (stepIndex: number) => {
      expectSentDispute(stepIndex);
      void refresh().then(keepFocus);
    },
    [expectSentDispute, refresh, keepFocus],
  );
  // `refresh` never rejects and resolves once its answer is on screen, so the
  // retry control can say it is working and not take a second press.
  const [retrying, setRetrying] = useState(false);
  const retry = useCallback(async () => {
    setRetrying(true);
    await refresh();
    setRetrying(false);
  }, [refresh]);

  // What the polite region says about an outage: that the panel is retrying,
  // that it stopped, and — once a read lands — that the records are back.
  // Only these transitions, never a countdown: the banner's own alert has
  // already said what failed. A read that is merely loading again (a
  // reader's retry with nothing on screen) says nothing either way.
  const [outageNotice, setOutageNotice] = useState("");
  const outageShown = outage !== null;
  const failed = error !== null;
  useEffect(() => {
    if (outageShown) {
      setOutageNotice(receiptOutageStatus(outageGaveUp));
    } else if (!loading) {
      setOutageNotice((said) =>
        said !== "" && !failed ? RECEIPT_RECOVERED : "",
      );
    }
  }, [outageShown, outageGaveUp, failed, loading]);

  if (demo || !taskId) return null;
  // Only before the first answer: a refresh keeps the receipt on screen.
  if (loading) return <ReceiptSkeleton steps={skeletonSteps} />;
  // An older backend answers without a settlement, and nothing is drawn: not
  // an empty box, which would still take a gap in the page's stack.
  //
  // An OPEN dialog holds the section up regardless. A poll can be answered by
  // a backend older than the one that served the receipt — a rollback, or a
  // proxy in front of two versions — and hiding the panel then would unmount
  // the form mid-signature without `onClose` ever firing: the wallet prompt
  // left standing over a page that no longer knows it asked for anything.
  if (view.kind === "hidden" && !error && target === null) return null;

  // A flex gap, not `space-y`: the dialog is a child here, and space-y's
  // sibling margin outranks the `mt-auto` that seats it as a bottom sheet on
  // a phone and centres it above. A closed <dialog> is display:none and an
  // open one sits in the top layer, so neither takes a gap.
  return (
    <AmountAssetProvider asset={asset}>
      <div className="flex flex-col gap-4">
        {/* Mounted from the first outage on, and kept, so the changes after
            it are announced — a region has to exist before its text changes,
            and the outage's own start is the alert's to say. A receipt that
            never met one carries no extra status. Out of flow (sr-only is
            absolute), so it takes no gap in the stack. */}
        {(outageShown || outageNotice !== "") && (
          <output aria-live="polite" className="sr-only">
            {outageNotice}
          </output>
        )}
        {error && outage ? (
          // An outage, said in words: the technical line is folded away
          // beneath it, and the panel retries on its own meanwhile.
          <ReceiptOutageNote
            shown={view.kind}
            outage={outage}
            gaveUp={outageGaveUp}
            error={error}
            onRetry={() => void retry()}
            retrying={retrying}
          />
        ) : error ? (
          // Beside the receipt, never instead of the page: the trace below
          // renders from its own stream whatever this read did.
          <ErrorNote
            onRetry={() => void retry()}
            retrying={retrying}
            retryLabel="↻ retry"
          >
            {/* A failed re-read deliberately KEEPS the receipt on screen, so
              "unavailable" would be printed directly above a fully drawn one.
              The words follow what is actually there: nothing to show, or
              something that may have moved since it was read. */}
            {view.kind === "hidden"
              ? `⚠ receipt unavailable — ${error}`
              : `⚠ this receipt may be out of date — ${error}`}
          </ErrorNote>
        ) : null}
        {alreadyDisputed && (
          <p
            role="status"
            className="clip-cyber-sm border border-violet/40 bg-violet/5 px-4 py-3 text-xs leading-relaxed text-text/90"
          >
            {alreadyDisputed}
          </p>
        )}
        <ReceiptPanel
          view={view}
          headingRef={receiptHeadingRef}
          onDispute={onDispute}
          onConnect={onConnect}
          reasonUnlock={
            unlock.unavailable ? null : { status: unlock.status, onUnlock }
          }
          escrowGeneration={escrowGeneration}
          rating={rating}
        />
        {/* v1 took no custody, so there is nothing to reclaim; while the
            escrow is unknown nothing is offered either. */}
        {reclaimable && escrowGeneration === "v2" && (
          <ReceiptReclaim held={reclaimable} />
        )}
        {/* Mounted while a step can be disputed — which keeps a half-typed
          reason across an accidental close — or while its dialog is still
          open after the last step stopped being disputable. */}
        {(canDispute || target !== null) && (
          <DisputeDialog
            open={target !== null}
            step={target?.step ?? null}
            settlement={target?.settlement ?? null}
            onClose={onClose}
            onSubmitted={onSubmitted}
            onSentOnChain={onSentOnChain}
            returnFocusRef={receiptHeadingRef}
            // The panel's own verdict, on the server-corrected clock: a dialog
            // left open across the close stops offering a signature (D-060).
            // A view that is not a settled one says nothing about the window,
            // and the dialog's own guards on the server's clock still hold.
            windowOpen={view.kind === "settled" ? view.window.open : true}
            offsetMs={offsetMs}
            windowClosesAtMs={target?.closesAtMs ?? 0}
          />
        )}
      </div>
    </AmountAssetProvider>
  );
});
