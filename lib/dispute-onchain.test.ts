/**
 * Raising a dispute on escrow v3 (S2-31): the build checked against the
 * receipt and the decoded transaction before the wallet opens, the signed
 * envelope held to the checked hash, and the submit read in the buyer's
 * terms. The transactions are real XDR from e2e/fixtures/xdr.ts — the same
 * builders the Playwright mocks answer with.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  openDisputeXdr,
  signedXdr,
  sourceAccountAuth,
} from "@/e2e/fixtures/xdr";

import { ApiError } from "./api";
import {
  interpretDisputeSubmit,
  prepareDisputeOnChain,
  signDisputeOnChain,
  type PreparedDispute,
} from "./dispute-onchain";
import { DISPUTE_MARGIN_MS, DisputeRefusal } from "./disputes";
import { pinnedEscrowV3Id } from "./escrow-v3-address";
import type {
  OpenDisputeBuild,
  SettlementStepView,
  SettlementView,
  SubmitResult,
} from "./types";
import { XdrMismatch, sha256Hex } from "./xdr-guard";

const NOW_MS = 1_790_000_000_000;
const NOW_S = NOW_MS / 1000;
const PIN = pinnedEscrowV3Id("testnet", "xlm") as string;
const USDC_PIN = pinnedEscrowV3Id("testnet", "usdc") as string;
/** A pin, but not the run's: the XLM run's build must not name it. */
const OTHER_PIN = USDC_PIN;
const PAYER = Keypair.random();
const HOLD = "ab".repeat(32);
const REASON = "the summary it returned was empty";

function step(over: Partial<SettlementStepView> = {}): SettlementStepView {
  return {
    step_index: 1,
    agent_id: "summarizer",
    agent_name: "Summarizer",
    price_usdc: 0.01,
    paid_usdc: 0.01,
    creditable_usdc: 0.01,
    output_summary: "an empty summary",
    hold_id_hex: HOLD,
    hold_state: "held",
    release_after: NOW_S + 86_400,
    ...over,
  } as SettlementStepView;
}

function settlement(over: Partial<SettlementView> = {}): SettlementView {
  return {
    job_id_hex: "0123456789abcdef0123456789abcdef",
    payer: PAYER.publicKey(),
    settled_at: NOW_S - 60,
    window_closes_at: NOW_S + 86_400,
    settled_usdc: 0.02,
    charge_tx: "f".repeat(64),
    proof_tx: null,
    steps: [step()],
    policy: {
      credited_fraction: null,
      funded_by: "escrow",
      adjudicated_by: "arbiter",
      max_refund_bps: 10_000,
    },
    escrow_version: 3,
    escrow_contract: PIN,
    ...over,
  } as SettlementView;
}

/** The backend's answer: the call for `reason`, as it would clean it. */
async function built(
  over: Partial<OpenDisputeBuild> = {},
  tx: { contract?: string; holdHex?: string; reason?: string } = {},
): Promise<OpenDisputeBuild> {
  const reason = over.reason ?? REASON;
  const hash = await sha256Hex(tx.reason ?? reason);
  return {
    xdr: openDisputeXdr({
      contract: tx.contract ?? PIN,
      payer: PAYER.publicKey(),
      holdHex: tx.holdHex ?? HOLD,
      reasonHashHex: hash,
      nowS: NOW_S,
    }),
    hold_id_hex: HOLD,
    escrow_contract: PIN,
    reason_hash_hex: hash,
    reason,
    release_after: NOW_S + 86_400,
    ...over,
  };
}

function prepare(
  answer: OpenDisputeBuild | Promise<OpenDisputeBuild> | Error,
  over: {
    settlement?: SettlementView;
    step?: SettlementStepView;
    reason?: string;
    payer?: string;
    offsetMs?: number;
  } = {},
) {
  const build = vi.fn(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );
  const run = prepareDisputeOnChain({
    settlement: over.settlement ?? settlement(),
    step: over.step ?? step(),
    reason: over.reason ?? REASON,
    payer: over.payer ?? PAYER.publicKey(),
    network: "testnet",
    offsetMs: over.offsetMs,
    build,
  });
  return { run, build };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW_MS);
});
afterEach(() => vi.useRealTimers());

describe("prepareDisputeOnChain — before anything is built", () => {
  it("refuses a blank reason without asking the server", async () => {
    const { run, build } = prepare(await built(), { reason: "   " });
    await expect(run).rejects.toMatchObject({ code: "reason_invalid" });
    expect(build).not.toHaveBeenCalled();
  });

  it("refuses a wallet that did not pay", async () => {
    const { run, build } = prepare(await built(), {
      payer: Keypair.random().publicKey(),
    });
    await expect(run).rejects.toMatchObject({ code: "not_the_payer" });
    expect(build).not.toHaveBeenCalled();
  });

  it("refuses a step with no hold", async () => {
    const { run } = prepare(await built(), {
      step: step({ hold_id_hex: null }),
    });
    await expect(run).rejects.toMatchObject({ code: "step_not_settled" });
  });

  it("refuses a hold that releases within the margin, on the server's clock", async () => {
    const { run, build } = prepare(await built(), {
      step: step({ release_after: NOW_S + 3600 }),
      // The server is an hour ahead: the release is due now.
      offsetMs: 3_600_000 - DISPUTE_MARGIN_MS + 1,
    });
    await expect(run).rejects.toMatchObject({
      code: "dispute_window_closed",
    });
    expect(build).not.toHaveBeenCalled();
  });

  it("refuses a run settled on an escrow this build does not pin", async () => {
    const { run, build } = prepare(await built(), {
      settlement: settlement({ escrow_contract: `C${"Q".repeat(55)}` }),
    });
    await expect(run).rejects.toMatchObject({ code: "escrow_unpinned" });
    expect(build).not.toHaveBeenCalled();
  });

  it("sends the trimmed reason, the step and the payer to the build", async () => {
    const { run, build } = prepare(await built(), {
      reason: `  ${REASON}  `,
    });
    await run;
    expect(build).toHaveBeenCalledWith({
      payer: PAYER.publicKey(),
      job_id_hex: "0123456789abcdef0123456789abcdef",
      step_index: 1,
      reason: REASON,
    });
  });
});

describe("prepareDisputeOnChain — the build held to the receipt", () => {
  it("passes a build that is exactly this step's open_dispute", async () => {
    const { run } = prepare(await built());
    const prepared = await run;
    expect(prepared).toMatchObject({
      reason: REASON,
      cleaned: false,
      stepIndex: 1,
      holdIdHex: HOLD,
      escrowContract: PIN,
      releaseAtMs: (NOW_S + 86_400) * 1000,
    });
    expect(prepared.feeStroops).toBeGreaterThan(0n);
    expect(prepared.hashHex).toMatch(/^[0-9a-f]{64}$/);
  });

  it("marks a reason the server cleaned, so the dialog can show it first", async () => {
    const { run } = prepare(await built({ reason: "the summary was empty" }));
    await expect(run).resolves.toMatchObject({
      reason: "the summary was empty",
      cleaned: true,
    });
  });

  it("accepts a run on the USDC pin", async () => {
    const answer = await built(
      { escrow_contract: USDC_PIN },
      { contract: USDC_PIN },
    );
    const { run } = prepare(answer, {
      settlement: settlement({ escrow_contract: USDC_PIN }),
    });
    await expect(run).resolves.toMatchObject({ escrowContract: USDC_PIN });
  });

  it("refuses a build for another escrow than the run's", async () => {
    const { run } = prepare(await built({ escrow_contract: OTHER_PIN }));
    await expect(run).rejects.toMatchObject({ code: "wrong_contract" });
  });

  it("refuses a build for another step's hold", async () => {
    const { run } = prepare(await built({ hold_id_hex: "cd".repeat(32) }));
    await expect(run).rejects.toMatchObject({ code: "wrong_arg" });
  });

  it("refuses a reason hash that is not the hash of the reason shown", async () => {
    const { run } = prepare(await built({ reason_hash_hex: "ee".repeat(32) }));
    await expect(run).rejects.toBeInstanceOf(XdrMismatch);
  });

  it("refuses a transaction that hashes other words than the ones shown", async () => {
    const { run } = prepare(await built({}, { reason: "something else" }));
    await expect(run).rejects.toMatchObject({ code: "wrong_arg" });
  });

  it("refuses a transaction for another hold than the one it names", async () => {
    const { run } = prepare(await built({}, { holdHex: "cd".repeat(32) }));
    await expect(run).rejects.toMatchObject({ code: "wrong_arg" });
  });

  it("refuses a transaction sent to another contract than the pin", async () => {
    const { run } = prepare(await built({}, { contract: OTHER_PIN }));
    await expect(run).rejects.toMatchObject({ code: "wrong_contract" });
  });

  it("refuses a transaction that carries an authorization for anything", async () => {
    const answer = await built();
    answer.xdr = openDisputeXdr(
      {
        contract: PIN,
        payer: PAYER.publicKey(),
        holdHex: HOLD,
        reasonHashHex: answer.reason_hash_hex,
        nowS: NOW_S,
      },
      {
        auth: [
          sourceAccountAuth({ contract: OTHER_PIN, fn: "drain", args: [] }),
        ],
      },
    );
    const { run } = prepare(answer);
    await expect(run).rejects.toMatchObject({ code: "foreign_auth" });
  });

  it("refuses when the window closed while the build was out", async () => {
    let finish: (b: OpenDisputeBuild) => void = () => undefined;
    const pending = new Promise<OpenDisputeBuild>((r) => (finish = r));
    const answer = await built();
    const { run } = prepare(pending, {
      step: step({ release_after: NOW_S + 120 }),
    });
    vi.setSystemTime(NOW_MS + 61_000);
    finish(answer);
    await expect(run).rejects.toMatchObject({
      code: "dispute_window_closed",
    });
  });
});

describe("prepareDisputeOnChain — the build's refusals", () => {
  const refusal = (code: string, status: number, body: object = {}) =>
    new ApiError("refused", status, undefined, code, {
      error: { code, ...body },
    });

  it("reads a hold already disputed as this step's duplicate", async () => {
    const { run } = prepare(
      refusal("hold_not_held", 409, { state: "disputed" }),
    );
    await expect(run).rejects.toMatchObject({ code: "duplicate_dispute" });
  });

  it("reads a released hold as no longer disputable", async () => {
    const { run } = prepare(
      refusal("hold_not_held", 409, { state: "released" }),
    );
    const err = await run.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DisputeRefusal);
    expect(err).toMatchObject({ code: "hold_not_held" });
  });

  it("passes the dispute a duplicate_dispute carried", async () => {
    const { run } = prepare(refusal("duplicate_dispute", 409));
    await expect(run).rejects.toMatchObject({ code: "duplicate_dispute" });
  });

  it("leaves a refusal it has no words for as the server's", async () => {
    const err = refusal("dispute_offchain", 409);
    const { run } = prepare(err);
    await expect(run).rejects.toBe(err);
  });
});

describe("signDisputeOnChain", () => {
  async function prepared(): Promise<PreparedDispute> {
    return prepareDisputeOnChain({
      settlement: settlement(),
      step: step(),
      reason: REASON,
      payer: PAYER.publicKey(),
      network: "testnet",
      build: async () => built(),
    });
  }
  const ok: SubmitResult = {
    hash: "a".repeat(64),
    status: "SUCCESS",
    return_value: null,
    recorded: { kind: "dispute", dispute_id: "dsp_1" },
  };

  it("signs, checks the signed hash and submits, reading the recorded dispute", async () => {
    const p = await prepared();
    const submit = vi.fn(async () => ok);
    const onSigned = vi.fn();
    const out = await signDisputeOnChain(p, {
      signXdr: async (x) => signedXdr(x, PAYER),
      submit,
      onSigned,
    });
    expect(onSigned).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
    expect(out).toMatchObject({
      stage: "settled",
      outcome: { ok: true, disputeId: "dsp_1", code: null },
    });
  });

  it("refuses a wallet that returns another transaction, and submits nothing", async () => {
    const p = await prepared();
    const other = openDisputeXdr({
      contract: PIN,
      payer: PAYER.publicKey(),
      holdHex: "cd".repeat(32),
      reasonHashHex: "ee".repeat(32),
      nowS: NOW_S,
    });
    const submit = vi.fn(async () => ok);
    await expect(
      signDisputeOnChain(p, {
        signXdr: async () => signedXdr(other, PAYER),
        submit,
      }),
    ).rejects.toMatchObject({ code: "signed_mismatch" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("reads a declined prompt as rejected, with nothing submitted", async () => {
    const p = await prepared();
    const submit = vi.fn(async () => ok);
    const out = await signDisputeOnChain(p, {
      signXdr: async () => {
        throw new Error("User declined access");
      },
      submit,
    });
    expect(out.stage).toBe("rejected");
    expect(submit).not.toHaveBeenCalled();
  });

  it("reports a dropped submit as such, never retrying it", async () => {
    const p = await prepared();
    const submit = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const out = await signDisputeOnChain(p, {
      signXdr: async (x) => signedXdr(x, PAYER),
      submit,
    });
    expect(out.stage).toBe("submit_error");
    expect(submit).toHaveBeenCalledOnce();
  });

  it("never opens the wallet once the hold is within the margin", async () => {
    const p = await prepared();
    vi.setSystemTime(p.releaseAtMs - DISPUTE_MARGIN_MS);
    const signXdr = vi.fn(async (x: string) => x);
    await expect(signDisputeOnChain(p, { signXdr })).rejects.toMatchObject({
      code: "dispute_window_closed",
    });
    expect(signXdr).not.toHaveBeenCalled();
  });
});

describe("interpretDisputeSubmit", () => {
  const failed = (diagnostic: string): SubmitResult => ({
    hash: "b".repeat(64),
    status: "FAILED",
    return_value: null,
    diagnostic,
  });

  it("reads success, with the dispute the backend recorded", () => {
    expect(
      interpretDisputeSubmit({
        hash: "h",
        status: "success",
        return_value: null,
        recorded: { kind: "dispute", dispute_id: "dsp_9" },
      }),
    ).toEqual({
      ok: true,
      hash: "h",
      message: "Dispute opened on Stellar.",
      code: null,
      disputeId: "dsp_9",
    });
  });

  it("reads success with no record as a dispute still to be read", () => {
    expect(
      interpretDisputeSubmit({
        hash: "h",
        status: "SUCCESS",
        return_value: null,
      }).disputeId,
    ).toBeNull();
  });

  it.each([
    ["Error(Contract, #1)", "not_the_payer"],
    ["Error(Contract, #2)", "step_not_settled"],
    ["Error(Contract, #11)", "dispute_window_closed"],
    ["contract_code=<Uint32 [uint32=13]>", "hold_not_held"],
  ])("names the contract's refusal %s as %s", (diagnostic, code) => {
    expect(interpretDisputeSubmit(failed(diagnostic))).toMatchObject({
      ok: false,
      code,
      disputeId: null,
    });
  });

  it("leaves a failure the contract does not name without a code", () => {
    expect(interpretDisputeSubmit(failed("Error(Contract, #99)")).code).toBe(
      null,
    );
    expect(interpretDisputeSubmit(failed("txBadSeq")).code).toBeNull();
  });
});
