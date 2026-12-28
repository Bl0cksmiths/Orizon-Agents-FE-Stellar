"use client";

/**
 * A v3 receipt step's ratings on ReputationLedger v3 (S2-33): Orizon's
 * automatic rating and the buyer's own, each with its transaction, and — for
 * the payer of a step the backend calls rateable — the prompt to sign one.
 *
 * The prompt is a fieldset of five native radios (one tab stop, arrows
 * between them) and a "Sign rating" button that waits for a choice. Every
 * change of state is said in the prompt's own polite live region: an
 * undisputed step has no other one within reach. Before the wallet opens the
 * region names the decoded call and its network fee, because xBull shows a
 * Soroban call only as raw XDR. A declined signature leaves the prompt as it
 * was; a submit lost in flight is said to have maybe landed and is never
 * retried by itself.
 *
 * Offered only where it can succeed: this build pins ledger v3 and the
 * escrow instance the run settled on, and no dispute on the step is open or
 * being resolved — the ledger refuses a buyer rating on a disputed hold
 * (OD-S32-C). The signing flow (lib/ratings.ts, and the SDK behind its
 * guard) loads only when the buyer clicks.
 */

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  StellarExpertLink,
  defaultExplorerNetwork,
} from "@/components/ui/stellar-link";
import { pinnedEscrowV3Asset } from "@/lib/escrow-v3-address";
import { formatStroops } from "@/lib/money";
import { starsForRating, type Stars } from "@/lib/rating-stars";
import type {
  PrepareOutcome,
  PreparedRating,
  RatingOutcome,
  prepareRating,
  signRating,
} from "@/lib/ratings";
import { pinnedLedgerV3Id } from "@/lib/reputation-v3-address";
import type {
  DisputeViewer,
  SettlementStepView,
  SettlementView,
  StepRatingEntry,
} from "@/lib/types";

const STAR_CHOICES: readonly Stars[] = [1, 2, 3, 4, 5];

type Phase =
  | { kind: "choosing"; note: string }
  | { kind: "busy"; note: string }
  | { kind: "done"; note: string; tx: string | null; ok: boolean };

const shortId = (id: string) => `${id.slice(0, 7)}…${id.slice(-4)}`;

/** What the wallet is about to be asked to sign, in words. */
function decodedCall(step: SettlementStepView, p: PreparedRating): string {
  return (
    `Check your wallet: rate step ${step.step_index + 1} ` +
    `${p.rating / 20} of 5 (${p.rating}/100) on ledger ${shortId(p.ledger)}, ` +
    `network fee ${formatStroops(p.feeStroops, "native")}.`
  );
}

/** Stars drawn as glyphs, read as words. */
function StarLine({ rating }: { rating: number }) {
  const stars = starsForRating(rating);
  return (
    <>
      <span aria-hidden="true" className="text-cyan">
        {"★".repeat(stars)}
        {"☆".repeat(5 - stars)}
      </span>
      <span className="sr-only">{stars} of 5 stars</span>
    </>
  );
}

function TxLink({ tx, what }: { tx: string; what: string }) {
  return (
    <StellarExpertLink kind="tx" id={tx} className="gap-[1ch]">
      view {what} transaction
      <span aria-hidden="true"> ▸</span>
    </StellarExpertLink>
  );
}

function RecordedRatings({
  auto,
  buyer,
  viewer,
}: {
  auto: StepRatingEntry | null;
  buyer: StepRatingEntry | null;
  viewer: DisputeViewer;
}) {
  if (auto === null && buyer === null) return null;
  return (
    <ul className="space-y-1 text-xs leading-relaxed text-muted">
      {buyer !== null && (
        <li className="flex flex-wrap items-center gap-x-2">
          <span>
            {viewer === "payer" ? "You rated " : "The buyer rated "}
            <StarLine rating={buyer.rating} />
          </span>
          {buyer.tx && (
            <TxLink
              tx={buyer.tx}
              what={viewer === "payer" ? "your rating's" : "the buyer's rating"}
            />
          )}
        </li>
      )}
      {auto !== null && (
        <li className="flex flex-wrap items-center gap-x-2">
          <span>Orizon&apos;s automatic rating: {auto.rating}/100</span>
          {auto.tx && <TxLink tx={auto.tx} what="automatic rating" />}
        </li>
      )}
    </ul>
  );
}

export function RatingPrompt({
  settlement,
  step,
  viewer,
  signXdr,
  onRated,
  disputeOpen = false,
  prepare,
  sign,
}: {
  settlement: SettlementView;
  step: SettlementStepView;
  viewer: DisputeViewer;
  /** The connected wallet's signer (`useWallet().signXdr`). */
  signXdr: (xdr: string) => Promise<string>;
  /** A rating landed, or may have: re-read the receipt. */
  onRated: () => void;
  /** A dispute on this step is open or being resolved. */
  disputeOpen?: boolean;
  /** The flow's two halves, for tests; lib/ratings.ts, loaded on click,
   *  otherwise. */
  prepare?: (
    args: Parameters<typeof prepareRating>[0],
  ) => Promise<PrepareOutcome>;
  sign?: typeof signRating;
}) {
  const name = useId();
  const [stars, setStars] = useState<Stars | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "choosing", note: "" });

  const rating = step.rating;
  if (!rating) return null;
  const pinned =
    pinnedLedgerV3Id(defaultExplorerNetwork) !== null &&
    pinnedEscrowV3Asset(defaultExplorerNetwork, settlement.escrow_contract) !==
      null;
  const offered =
    viewer === "payer" &&
    pinned &&
    rating.rateable &&
    rating.buyer === null &&
    !disputeOpen &&
    step.hold_state !== "disputed";

  const submit = async () => {
    if (stars === null) return;
    setPhase({
      kind: "busy",
      note: "Checking the rating before your wallet opens…",
    });
    const flow =
      prepare && sign
        ? { prepareRating: prepare, signRating: sign }
        : await import("@/lib/ratings");
    const built = await flow.prepareRating({
      settlement,
      step,
      payer: settlement.payer,
      stars,
      network: defaultExplorerNetwork,
    });
    if (built.kind === "refused") {
      setPhase({ kind: "choosing", note: built.message });
      return;
    }
    setPhase({ kind: "busy", note: decodedCall(step, built.prepared) });
    const outcome: RatingOutcome = await flow.signRating(
      built.prepared,
      signXdr,
      {
        onSigned: () =>
          setPhase({
            kind: "busy",
            note: "Recording your rating on the ledger…",
          }),
      },
    );
    switch (outcome.stage) {
      case "rejected":
        setPhase({
          kind: "choosing",
          note: "You declined in your wallet. Nothing was signed.",
        });
        return;
      case "sign_error":
        setPhase({
          kind: "choosing",
          note: `${outcome.error.title}. ${outcome.error.detail}`,
        });
        return;
      case "refused":
        setPhase({ kind: "choosing", note: outcome.message });
        return;
      case "submit_error":
        setPhase({
          kind: "done",
          ok: false,
          tx: null,
          note: "The network dropped while your rating was being sent. It may have landed: the receipt will show it once it has. Check before signing another.",
        });
        onRated();
        return;
      case "settled":
        setPhase({
          kind: "done",
          ok: outcome.outcome.ok,
          tx: outcome.outcome.hash || null,
          note: outcome.outcome.ok
            ? `You rated this step ${stars} of 5.`
            : outcome.outcome.message,
        });
        if (outcome.outcome.ok) onRated();
        return;
    }
  };

  const busy = phase.kind === "busy";
  const finished = phase.kind === "done" && (phase.ok || phase.tx === null);

  return (
    <div className="mt-3 space-y-3 border-t border-border/50 pt-3">
      <RecordedRatings
        auto={rating.auto}
        buyer={rating.buyer}
        viewer={viewer}
      />
      {offered && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="space-y-2"
        >
          {!finished && (
            <>
              <fieldset disabled={busy}>
                <legend className="text-xs font-medium text-text">
                  Rate this step
                </legend>
                <div className="mt-1 flex gap-1">
                  {STAR_CHOICES.map((n) => (
                    <label
                      key={n}
                      className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center text-lg has-[:checked]:text-cyan has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cyan"
                    >
                      <input
                        type="radio"
                        name={name}
                        value={n}
                        checked={stars === n}
                        onChange={() => setStars(n)}
                        aria-label={n === 1 ? "1 star" : `${n} stars`}
                        className="sr-only"
                      />
                      <span aria-hidden="true">
                        {stars !== null && n <= stars ? "★" : "☆"}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="text-[11px] leading-relaxed text-muted">
                Your wallet signs this rating. It counts only because you paid
                for this step, and it is weighted by what you paid.
              </p>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={stars === null || busy}
              >
                Sign rating
              </Button>
            </>
          )}
        </form>
      )}
      <p
        role="status"
        aria-live="polite"
        className="text-xs leading-relaxed text-muted"
      >
        {phase.note}
        {phase.kind === "done" && phase.tx && (
          <>
            {" "}
            <TxLink tx={phase.tx} what="this rating's" />
          </>
        )}
      </p>
    </div>
  );
}
