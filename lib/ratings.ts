/**
 * The buyer's signed rating of one paid step, on ReputationLedger v3
 * (S2-33).
 *
 * The buyer picks 1–5 stars on the receipt; the ledger takes 0–100, so the
 * stars travel as 20, 40, 60, 80 or 100 (OD-E12). The backend builds
 * `rate(payer, escrow, hold_id, rating)` with the buyer's wallet as the
 * source and the only signer, and the ledger weighs the rating by what the
 * escrow receipt says was charged — no amount is ever sent.
 *
 * Nothing the backend says is taken on trust. Before the wallet opens:
 *
 * - the ledger is this build's pin (lib/reputation-v3-address.ts), and the
 *   escrow is the pin of the instance the run settled on — matched by the
 *   settlement's `escrow_contract`, so a USDC-instance hold is held to the
 *   USDC pin and never refused as an XLM mismatch;
 * - the build must echo exactly the hold and the rating the buyer chose;
 * - the XDR is decoded and held to all of that by the decode-before-sign
 *   guard (lib/xdr-guard.ts), fee included.
 *
 * After the wallet signs, the signed envelope must hash exactly as the
 * checked one did before it is submitted. The sign → submit sequence itself
 * is the shared one (lib/sign-submit.ts).
 */

import { ApiError, buildRate, submitSigned } from "./api";
import type { ExplorerNetwork } from "./contract-addresses";
import { v3HoldId } from "./disputes";
import { pinnedEscrowV3Asset, pinnedEscrowV3Id } from "./escrow-v3-address";
import type { RegisterOutcome } from "./register-submit";
import { pinnedLedgerV3Id } from "./reputation-v3-address";
import { signAndSubmit, type SignSubmitOutcome } from "./sign-submit";
import type {
  RateBuildReq,
  RateXdrResponse,
  SettlementStepView,
  SettlementView,
  SubmitResult,
} from "./types";
import { classifyError } from "./wallet-errors";
import {
  XdrMismatch,
  assertInvocation,
  assertSameTransaction,
  type XdrMismatchCode,
} from "./xdr-guard";

/** The ledger's 0–100 for 1–5 stars (OD-E12). */
export const STAR_TO_RATING = [20, 40, 60, 80, 100] as const;

export type Stars = 1 | 2 | 3 | 4 | 5;

export const ratingForStars = (stars: Stars): number =>
  STAR_TO_RATING[stars - 1];

/** A stored 0–100 rating drawn as whole stars, rounded: 82 is ★★★★☆. */
export const starsForRating = (rating: number): number =>
  Math.min(5, Math.max(0, Math.round(rating / 20)));

/** Why a rating never reached the wallet, or was not submitted. */
export type RatingRefusalCode =
  | "ratings_unavailable"
  | "unknown_hold"
  | "not_the_payer"
  | "rating_after_resolution"
  | "already_rated"
  | "build_failed"
  | "wrong_build"
  | XdrMismatchCode;

/** The backend's refusals of a rate build, worded for the buyer. */
const BUILD_REFUSALS: Partial<Record<RatingRefusalCode, string>> = {
  ratings_unavailable:
    "Ratings are not available for this step yet. Nothing was signed.",
  unknown_hold:
    "The backend has no record of this step's hold, so it cannot be rated here. Nothing was signed.",
  not_the_payer:
    "Only the wallet that paid for this step can rate it. Nothing was signed.",
  rating_after_resolution:
    "This step is disputed. Rate it after the arbiter decides. Nothing was signed.",
  already_rated:
    "You already rated this agent for this job. Nothing was signed.",
};

const NOTHING_SIGNED = "Nothing was signed.";

/** A rate transaction checked and ready for the wallet. */
export type PreparedRating = {
  /** The unsigned envelope, exactly as checked. */
  xdr: string;
  /** Its hash: the signed envelope must hash the same. */
  hashHex: string;
  /** The network fee the buyer's wallet will pay, in stroops. */
  feeStroops: bigint;
  rating: number;
  ledger: string;
  escrow: string;
  holdHex: string;
};

export type PrepareOutcome =
  | { kind: "ready"; prepared: PreparedRating }
  | { kind: "refused"; code: RatingRefusalCode; message: string };

export type RatingOutcome =
  | SignSubmitOutcome
  | { stage: "refused"; code: RatingRefusalCode; message: string };

const refused = (
  code: RatingRefusalCode,
  message: string,
): Extract<PrepareOutcome, { kind: "refused" }> => ({
  kind: "refused",
  code,
  message,
});

/** The pinned escrow v3 instance the run settled on, or null when it is
 *  neither of this build's pins. */
function escrowFor(
  network: ExplorerNetwork,
  settlement: SettlementView,
): string | null {
  const asset = pinnedEscrowV3Asset(network, settlement.escrow_contract);
  return asset === null ? null : pinnedEscrowV3Id(network, asset);
}

/**
 * Builds and checks the buyer's rate transaction. Resolves `ready` with what
 * the wallet will be asked to sign — and its fee, to show first — or
 * `refused` with copy for the buyer; never asks the wallet for anything.
 */
export async function prepareRating(args: {
  settlement: SettlementView;
  step: SettlementStepView;
  payer: string;
  stars: Stars;
  network: ExplorerNetwork;
  build?: (body: RateBuildReq) => Promise<RateXdrResponse>;
  /** This browser's clock, in epoch seconds (the guard's lifetime bound). */
  nowS?: number;
}): Promise<PrepareOutcome> {
  const ledger = pinnedLedgerV3Id(args.network);
  const escrow = escrowFor(args.network, args.settlement);
  const holdHex = v3HoldId(args.step);
  if (ledger === null || escrow === null || holdHex === null) {
    return refused(
      "ratings_unavailable",
      BUILD_REFUSALS.ratings_unavailable ?? NOTHING_SIGNED,
    );
  }
  const rating = ratingForStars(args.stars);

  let built: RateXdrResponse;
  try {
    built = await (args.build ?? buildRate)({
      payer: args.payer,
      hold_id_hex: holdHex,
      rating,
    });
  } catch (err) {
    const code = err instanceof ApiError ? err.code : undefined;
    const known =
      code !== undefined
        ? BUILD_REFUSALS[code as RatingRefusalCode]
        : undefined;
    if (code !== undefined && known !== undefined) {
      return refused(code as RatingRefusalCode, known);
    }
    const friendly = classifyError(err);
    return refused(
      "build_failed",
      `${friendly.title}. ${friendly.detail} ${NOTHING_SIGNED}`,
    );
  }

  if (
    built.ledger_contract !== ledger ||
    built.escrow_contract !== escrow ||
    built.hold_id_hex !== holdHex ||
    built.rating !== rating
  ) {
    return refused(
      "wrong_build",
      `The rating the server built is not the one you chose. ${NOTHING_SIGNED}`,
    );
  }

  try {
    const checked = await assertInvocation(
      built.xdr,
      {
        contract: ledger,
        fn: "rate",
        source: args.payer,
        args: [
          { kind: "address", value: args.payer },
          { kind: "address", value: escrow },
          { kind: "bytes", hex: holdHex },
          { kind: "u32", value: rating },
        ],
      },
      args.nowS,
    );
    return {
      kind: "ready",
      prepared: {
        xdr: built.xdr,
        hashHex: checked.hashHex,
        feeStroops: checked.feeStroops,
        rating,
        ledger,
        escrow,
        holdHex,
      },
    };
  } catch (err) {
    if (err instanceof XdrMismatch) {
      return refused(err.code, `${err.message} ${NOTHING_SIGNED}`);
    }
    throw err;
  }
}

/**
 * Asks the wallet to sign a prepared rating, refuses the answer unless it is
 * the checked transaction, and submits it. A refused answer is never
 * submitted.
 */
export async function signRating(
  prepared: PreparedRating,
  signXdr: (xdr: string) => Promise<string>,
  opts: {
    submit?: (signedXdr: string) => Promise<SubmitResult>;
    onSigned?: () => void;
  } = {},
): Promise<RatingOutcome> {
  // Set from inside the wallet step, which the shared sequence classifies as
  // a signing error; read back here so a mismatch reads as a refusal.
  const caught: { mismatch: XdrMismatch | null } = { mismatch: null };
  const outcome = await signAndSubmit(
    prepared.xdr,
    async (xdr) => {
      const signed = await signXdr(xdr);
      try {
        await assertSameTransaction(signed, prepared.hashHex);
      } catch (err) {
        if (err instanceof XdrMismatch) caught.mismatch = err;
        throw err;
      }
      return signed;
    },
    {
      submit: opts.submit ?? submitSigned,
      interpret: interpretRatingSubmit,
      onSigned: opts.onSigned,
    },
  );
  const refusal = caught.mismatch;
  if (refusal !== null) {
    return {
      stage: "refused",
      code: refusal.code,
      message: `${refusal.message} Nothing was submitted.`,
    };
  }
  return outcome;
}

/** The ledger's refusals, by contract error number, worded for the buyer. */
const LEDGER_REFUSALS: Readonly<Record<number, string>> = {
  // ReceiptMismatch: another payer, or the payer owns the agent (OD-S32-A).
  21: "The ledger refused this rating: the escrow receipt does not show this wallet paying for the step, or this wallet owns the agent.",
  // NotSettled: nothing charged on the hold (D-15, OD-E12).
  22: "This step was fully refunded, so there is nothing to rate.",
  20: "Ratings are paused: the ledger does not accept this escrow right now.",
  7: "This step already has your rating.",
  100: "The rating was out of range.",
};

const CONTRACT_ERROR = /error\(contract, #(\d+)\)/i;

/**
 * A submitted rating's on-chain result, as the prompt shows it. The submit
 * answers 200 even for a FAILED transaction, so the status decides, and the
 * ledger's contract error names the reason. Pure and total.
 */
export function interpretRatingSubmit(result: SubmitResult): RegisterOutcome {
  if (result.status.toUpperCase() === "SUCCESS") {
    return { ok: true, hash: result.hash, message: "Rating recorded." };
  }
  const code = CONTRACT_ERROR.exec(
    `${result.status} ${result.diagnostic ?? ""}`,
  )?.[1];
  const known = code === undefined ? undefined : LEDGER_REFUSALS[Number(code)];
  return {
    ok: false,
    hash: result.hash,
    message:
      known ?? `The ledger did not record this rating (${result.status}).`,
  };
}
