/**
 * The buyer's signed rating (S2-33): stars to the ledger's 0–100, the
 * build-time pins every rate build is held to, the decode-before-sign guard
 * with the step's own escrow instance, the signed-hash check, and the copy
 * for each refusal the backend or the ledger can give.
 */
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { rateXdr, signedXdr } from "@/e2e/fixtures/xdr";
import { ApiError } from "./api";
import type {
  RateXdrResponse,
  SettlementStepView,
  SettlementView,
  SubmitResult,
} from "./types";

const LEDGER = StrKey.encodeContract(Buffer.alloc(32, 7));
/** The pinned escrow v3 instances (lib/escrow-v3-address.json). */
const ESCROW_XLM = "CDLGVMX3U3VPZOWYVPVGBIRYNRETV5W7J5WVXL2BDZSNXQAAVEHHB2NY";
const ESCROW_USDC = "CBU27OISDX3ESU7QZ576BOX5L7NTES4EBA34GXDI4P7NVAD5LXQJTUUX";
const HOLD = "ab".repeat(32);
const NOW_S = 1_790_000_000;

const pinnedLedgerV3Id = vi.hoisted(() =>
  vi.fn<(network: string) => string | null>(),
);
vi.mock("./reputation-v3-address", () => ({ pinnedLedgerV3Id }));

const buyer = Keypair.random();
const PAYER = buyer.publicKey();

function step(over: Partial<SettlementStepView> = {}): SettlementStepView {
  return {
    step_index: 0,
    agent_id: "agt_0",
    agent_name: "agent 0",
    price_usdc: 0.01,
    delivered: true,
    creditable_usdc: 0.005,
    output_summary: "wrote the summary",
    hold_id_hex: HOLD,
    hold_state: "released",
    rating: {
      auto: { rating: 82, tx: "tx_auto" },
      buyer: null,
      rateable: true,
    },
    ...over,
  };
}

function settlement(over: Partial<SettlementView> = {}): SettlementView {
  return {
    job_id_hex: "0123456789abcdef0123456789abcdef",
    payer: PAYER,
    settled_at: NOW_S - 3600,
    window_closes_at: NOW_S + 3600,
    settled_usdc: 0.01,
    charge_tx: null,
    proof_tx: null,
    steps: [step()],
    policy: {
      credited_fraction: null,
      funded_by: "escrow",
      adjudicated_by: "arbiter",
      max_refund_bps: 10_000,
    },
    escrow_version: 3,
    escrow_contract: ESCROW_XLM,
    ...over,
  };
}

/** What an honest backend builds for `rating` on `escrow`. */
function honestBuild(
  rating: number,
  escrow = ESCROW_XLM,
  tamper: Parameters<typeof rateXdr>[1] = {},
): RateXdrResponse {
  return {
    xdr: rateXdr(
      {
        ledger: LEDGER,
        payer: PAYER,
        escrow,
        holdHex: HOLD,
        rating,
        nowS: NOW_S,
      },
      tamper,
    ),
    ledger_contract: LEDGER,
    escrow_contract: escrow,
    hold_id_hex: HOLD,
    rating,
  };
}

async function load() {
  return import("./ratings");
}

afterEach(() => {
  pinnedLedgerV3Id.mockReset();
});

describe("stars and ratings", () => {
  it("maps 1–5 stars to 20..100 (OD-E12)", async () => {
    const { STAR_TO_RATING, ratingForStars } = await load();
    expect(STAR_TO_RATING).toEqual([20, 40, 60, 80, 100]);
    expect([1, 2, 3, 4, 5].map((s) => ratingForStars(s as 1))).toEqual([
      20, 40, 60, 80, 100,
    ]);
  });

  it("draws a stored 0–100 rating as whole stars, rounded", async () => {
    const { starsForRating } = await load();
    expect(starsForRating(80)).toBe(4);
    expect(starsForRating(82)).toBe(4);
    expect(starsForRating(90)).toBe(5);
    expect(starsForRating(0)).toBe(0);
    expect(starsForRating(100)).toBe(5);
  });
});

describe("prepareRating", () => {
  const prepare = async (
    over: {
      build?: (body: unknown) => Promise<RateXdrResponse>;
      settlement?: SettlementView;
      step?: SettlementStepView;
      stars?: 1 | 2 | 3 | 4 | 5;
      ledgerPin?: string | null;
    } = {},
  ) => {
    pinnedLedgerV3Id.mockReturnValue(
      over.ledgerPin === undefined ? LEDGER : over.ledgerPin,
    );
    const { prepareRating } = await load();
    const build = vi.fn(over.build ?? (async () => honestBuild(80)));
    const outcome = await prepareRating({
      settlement: over.settlement ?? settlement(),
      step: over.step ?? step(),
      payer: PAYER,
      stars: over.stars ?? 4,
      network: "testnet",
      build,
      nowS: NOW_S,
    });
    return { outcome, build };
  };

  it("builds the chosen rating and vouches for the checked transaction", async () => {
    const { outcome, build } = await prepare();
    expect(build).toHaveBeenCalledWith({
      payer: PAYER,
      hold_id_hex: HOLD,
      rating: 80,
    });
    expect(outcome.kind).toBe("ready");
    if (outcome.kind !== "ready") return;
    expect(outcome.prepared).toMatchObject({
      rating: 80,
      ledger: LEDGER,
      escrow: ESCROW_XLM,
      holdHex: HOLD,
      feeStroops: 100_000n,
    });
    expect(outcome.prepared.hashHex).toMatch(/^[0-9a-f]{64}$/);
  });

  // Without the step's asset the pin defaults to XLM, and every hold on the
  // USDC instance would be refused as a mismatch.
  it("holds a USDC-instance step to the USDC escrow pin", async () => {
    const { outcome } = await prepare({
      settlement: settlement({ escrow_contract: ESCROW_USDC }),
      build: async () => honestBuild(80, ESCROW_USDC),
    });
    expect(outcome.kind === "ready" && outcome.prepared.escrow).toBe(
      ESCROW_USDC,
    );
  });

  it.each([
    ["the ledger is not pinned", { ledgerPin: null }],
    [
      "the run settled on an escrow this build does not pin",
      { settlement: settlement({ escrow_contract: LEDGER }) },
    ],
    [
      "the run names no escrow",
      { settlement: settlement({ escrow_contract: null }) },
    ],
    ["the step has no v3 hold", { step: step({ hold_id_hex: null }) }],
  ])("refuses without a build when %s", async (_, over) => {
    const { outcome, build } = await prepare(over);
    expect(outcome).toMatchObject({
      kind: "refused",
      code: "ratings_unavailable",
    });
    expect(build).not.toHaveBeenCalled();
  });

  it.each([
    ["another ledger", { ...honestBuild(80), ledger_contract: ESCROW_USDC }],
    ["another escrow", honestBuild(80, ESCROW_USDC)],
    ["another hold", { ...honestBuild(80), hold_id_hex: "cd".repeat(32) }],
    ["another rating", honestBuild(100)],
  ])("refuses a build echoing %s", async (_, built) => {
    const { outcome } = await prepare({ build: async () => built });
    expect(outcome).toMatchObject({ kind: "refused", code: "wrong_build" });
  });

  // The echo can be honest and the XDR still not: the transaction is what
  // the wallet signs, so it is decoded against the pins too.
  it.each([
    [
      "a transaction on another contract",
      { contract: ESCROW_USDC },
      "wrong_contract",
    ],
    [
      "a transaction calling another function",
      { fn: "submit_for_receipt" },
      "wrong_function",
    ],
    [
      "a transaction from another account",
      { source: Keypair.random().publicKey() },
      "wrong_source",
    ],
    ["a fee above 1 XLM", { fee: 10_000_001 }, "fee_too_high"],
  ] as const)("refuses %s before the wallet opens", async (_, tamper, code) => {
    const { outcome } = await prepare({
      build: async () => honestBuild(80, ESCROW_XLM, tamper),
    });
    expect(outcome).toMatchObject({ kind: "refused", code });
    expect(outcome.kind === "refused" && outcome.message).toMatch(
      /Nothing was signed\.$/,
    );
  });

  it.each([
    ["ratings_unavailable", 503, /not available/],
    ["unknown_hold", 404, /no record of this step's hold/],
    ["not_the_payer", 403, /Only the wallet that paid/],
    ["rating_after_resolution", 409, /after the arbiter decides/],
    ["already_rated", 409, /already rated this agent/],
  ])("words the backend's %s refusal", async (code, status, copy) => {
    const { outcome } = await prepare({
      build: () => Promise.reject(new ApiError(code, status, undefined, code)),
    });
    expect(outcome).toMatchObject({ kind: "refused", code });
    expect(outcome.kind === "refused" && outcome.message).toMatch(copy);
  });

  it("reports a build that failed for any other reason", async () => {
    const { outcome } = await prepare({
      build: () => Promise.reject(new ApiError("upstream timed out", 504)),
    });
    expect(outcome).toMatchObject({ kind: "refused", code: "build_failed" });
  });
});

describe("signRating", () => {
  const ready = async () => {
    pinnedLedgerV3Id.mockReturnValue(LEDGER);
    const { prepareRating } = await load();
    const outcome = await prepareRating({
      settlement: settlement(),
      step: step(),
      payer: PAYER,
      stars: 4,
      network: "testnet",
      build: async () => honestBuild(80),
      nowS: NOW_S,
    });
    if (outcome.kind !== "ready") throw new Error("not ready");
    return outcome.prepared;
  };

  const landed = (over: Partial<SubmitResult> = {}): SubmitResult => ({
    hash: "tx_rate",
    status: "SUCCESS",
    return_value: null,
    ...over,
  });

  it("signs the checked transaction and submits the wallet's answer", async () => {
    const prepared = await ready();
    const { signRating } = await load();
    const submit = vi.fn(async () => landed());
    const outcome = await signRating(
      prepared,
      async (x) => signedXdr(x, buyer),
      { submit },
    );
    expect(submit).toHaveBeenCalledWith(signedXdr(prepared.xdr, buyer));
    expect(outcome).toMatchObject({
      stage: "settled",
      outcome: { ok: true, hash: "tx_rate" },
    });
  });

  it("never submits a signed transaction other than the checked one", async () => {
    const prepared = await ready();
    const { signRating } = await load();
    const submit = vi.fn(async () => landed());
    const other = honestBuild(100).xdr;
    const outcome = await signRating(
      prepared,
      async () => signedXdr(other, buyer),
      { submit },
    );
    expect(outcome).toMatchObject({
      stage: "refused",
      code: "signed_mismatch",
    });
    expect(submit).not.toHaveBeenCalled();
  });

  it("stays neutral when the buyer declines in the wallet", async () => {
    const prepared = await ready();
    const { signRating } = await load();
    const submit = vi.fn(async () => landed());
    const outcome = await signRating(
      prepared,
      () => Promise.reject(new Error("User declined access")),
      { submit },
    );
    expect(outcome).toEqual({ stage: "rejected" });
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("interpretRatingSubmit", () => {
  const failed = (code: number) => ({
    hash: "tx_failed",
    status: "FAILED",
    return_value: null,
    diagnostic: `HostError: Error(Contract, #${code})`,
  });

  it("reads a landed rating as recorded", async () => {
    const { interpretRatingSubmit } = await load();
    expect(
      interpretRatingSubmit({
        hash: "tx_rate",
        status: "SUCCESS",
        return_value: null,
      }),
    ).toEqual({ ok: true, hash: "tx_rate", message: "Rating recorded." });
  });

  it.each([
    [21, /does not show this wallet paying for the step/],
    [22, /fully refunded, so there is nothing to rate/],
    [20, /paused/],
    [7, /already has your rating/],
    [100, /out of range/],
  ])("words the ledger's #%i", async (code, copy) => {
    const { interpretRatingSubmit } = await load();
    const outcome = interpretRatingSubmit(failed(code));
    expect(outcome.ok).toBe(false);
    expect(outcome.hash).toBe("tx_failed");
    expect(outcome.message).toMatch(copy);
  });

  it("names any other failure with its status", async () => {
    const { interpretRatingSubmit } = await load();
    expect(
      interpretRatingSubmit({
        hash: "tx_failed",
        status: "FAILED",
        return_value: null,
      }).message,
    ).toMatch(/The ledger did not record this rating \(FAILED\)/);
  });
});
