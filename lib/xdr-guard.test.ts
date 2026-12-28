/**
 * Unit tests for lib/xdr-guard.ts — the decode-before-sign guard (S2-31).
 *
 * Every transaction here is built offline with the real SDK by
 * e2e/fixtures/xdr.ts, the same builders the Playwright mocks answer with,
 * so each refusal is pinned against a real envelope and names the attack it
 * stops. One test per `XdrMismatchCode`, plus the auth-tree rule (OD-E8 as
 * amended): source-account credentials only, and exactly the listed sub-calls.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Account,
  Address,
  Asset,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import {
  NATIVE_SAC,
  addressAuth,
  authorizeV3Xdr,
  contractCallXdr,
  custodyTransfer,
  feeBumpXdr,
  openDisputeArgs,
  openDisputeXdr,
  rateArgs,
  rateXdr,
  signedXdr,
  sourceAccountAuth,
} from "@/e2e/fixtures/xdr";
import { NETWORK_PASSPHRASE } from "./env";
import {
  DEFAULT_FEE_CAP_STROOPS,
  FEE_CAPS,
  XdrMismatch,
  assertInvocation,
  assertSameTransaction,
  authIdFor,
  sacContractId,
  type ArgCheck,
  type ExpectedCall,
} from "./xdr-guard";

const PAYER = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
/** The pinned escrow v3 instance on XLM (lib/escrow-v3-address.json). */
const ESCROW = "CDLGVMX3U3VPZOWYVPVGBIRYNRETV5W7J5WVXL2BDZSNXQAAVEHHB2NY";
const OTHER_ESCROW = "CBU27OISDX3ESU7QZ576BOX5L7NTES4EBA34GXDI4P7NVAD5LXQJTUUX";
const HOLD = "ab".repeat(32);
const REASON_HASH = "cd".repeat(32);
const NOW_S = 1_790_000_000;

const dispute = {
  contract: ESCROW,
  payer: PAYER,
  holdHex: HOLD,
  reasonHashHex: REASON_HASH,
  nowS: NOW_S,
};

function disputeExpect(over: Partial<ExpectedCall> = {}): ExpectedCall {
  return {
    contract: ESCROW,
    fn: "open_dispute",
    source: PAYER,
    args: [
      { kind: "address", value: PAYER },
      { kind: "bytes", hex: HOLD },
      { kind: "bytes", hex: REASON_HASH },
    ],
    ...over,
  };
}

/** The code `assertInvocation` refuses with, or "passed". */
async function verdict(
  txXdr: string,
  expect: ExpectedCall,
  nowS = NOW_S,
): Promise<string> {
  try {
    await assertInvocation(txXdr, expect, nowS);
    return "passed";
  } catch (err) {
    if (err instanceof XdrMismatch) return err.code;
    throw err;
  }
}

const MAX = 12_345_678n;
const NONCE = "11".repeat(16);
const EXPIRES = NOW_S + 1800;

const authorize = {
  contract: ESCROW,
  payer: PAYER,
  nonceHex: NONCE,
  label: "pln_1a2b3c4d",
  max: MAX,
  expiresAt: EXPIRES,
  nowS: NOW_S,
};

function authorizeExpect(over: Partial<ExpectedCall> = {}): ExpectedCall {
  return {
    contract: ESCROW,
    fn: "authorize",
    source: PAYER,
    args: [
      { kind: "address", value: PAYER },
      { kind: "bytesLen", len: 16 },
      { kind: "symbol", value: "pln_1a2b3c4d" },
      { kind: "i128", value: MAX },
      { kind: "u64Max", max: BigInt(NOW_S + 7200) },
    ],
    subCalls: [
      {
        contract: NATIVE_SAC,
        fn: "transfer",
        args: [
          { kind: "address", value: PAYER },
          { kind: "address", value: ESCROW },
          { kind: "i128", value: MAX },
        ],
      },
    ],
    ...over,
  };
}

afterEach(() => {
  vi.doUnmock("@stellar/stellar-sdk");
  vi.resetModules();
});

describe("assertInvocation — open_dispute", () => {
  it("accepts the exact open_dispute call", async () => {
    expect(await verdict(openDisputeXdr(dispute), disputeExpect())).toBe(
      "passed",
    );
  });

  it("vouches for the fee, the hash and the bytes it checked", async () => {
    const checked = await assertInvocation(
      openDisputeXdr(dispute, { fee: 123_456 }),
      disputeExpect(),
      NOW_S,
    );
    expect(checked.feeStroops).toBe(123_456n);
    expect(checked.hashHex).toMatch(/^[0-9a-f]{64}$/);
    expect(checked.bytesArgs.get(1)).toBe(HOLD);
    expect(checked.bytesArgs.get(2)).toBe(REASON_HASH);
  });

  it("refuses a different contract", async () => {
    expect(
      await verdict(
        openDisputeXdr(dispute, { contract: OTHER_ESCROW }),
        disputeExpect(),
      ),
    ).toBe("wrong_contract");
  });

  it("refuses a different function (release)", async () => {
    expect(
      await verdict(
        openDisputeXdr(dispute, { fn: "release" }),
        disputeExpect(),
      ),
    ).toBe("wrong_function");
  });

  it("refuses two operations", async () => {
    expect(
      await verdict(
        openDisputeXdr(dispute, { extraOp: true }),
        disputeExpect(),
      ),
    ).toBe("op_count");
  });

  it("refuses a fee-bump envelope", async () => {
    const bumped = feeBumpXdr(openDisputeXdr(dispute), Keypair.random());
    expect(await verdict(bumped, disputeExpect())).toBe("fee_bump");
  });

  it("refuses another source account", async () => {
    expect(
      await verdict(
        openDisputeXdr(dispute, { source: OTHER }),
        disputeExpect(),
      ),
    ).toBe("wrong_source");
  });

  it("refuses an operation acting for another account", async () => {
    expect(
      await verdict(
        openDisputeXdr(dispute, { opSource: OTHER }),
        disputeExpect(),
      ),
    ).toBe("wrong_source");
  });

  it.each([
    ["the hold id", { holdHex: "ef".repeat(32) }],
    ["the reason hash", { reasonHashHex: "00".repeat(32) }],
    ["the payer argument", { payer: OTHER }],
  ])("refuses a call whose %s differs", async (_, over) => {
    const args = openDisputeArgs({ ...dispute, ...over });
    const tx = contractCallXdr({
      contract: ESCROW,
      fn: "open_dispute",
      args,
      source: PAYER,
      nowS: NOW_S,
    });
    expect(await verdict(tx, disputeExpect())).toBe("wrong_arg");
  });

  it("compares bytes by the ScVal's own type: a string of the same hex is not bytes", async () => {
    const args = openDisputeArgs(dispute);
    args[1] = xdr.ScVal.scvString(HOLD);
    const tx = contractCallXdr({
      contract: ESCROW,
      fn: "open_dispute",
      args,
      source: PAYER,
      nowS: NOW_S,
    });
    expect(await verdict(tx, disputeExpect())).toBe("wrong_arg");
  });

  it("refuses a missing or extra argument", async () => {
    const tx = contractCallXdr({
      contract: ESCROW,
      fn: "open_dispute",
      args: openDisputeArgs(dispute).slice(0, 2),
      source: PAYER,
      nowS: NOW_S,
    });
    expect(await verdict(tx, disputeExpect())).toBe("arg_count");
  });

  it("refuses an auth entry with a sub-invocation (a token transfer)", async () => {
    const tx = openDisputeXdr(dispute, {
      auth: [
        sourceAccountAuth({
          contract: ESCROW,
          fn: "open_dispute",
          args: openDisputeArgs(dispute),
          subs: [
            custodyTransfer({
              sac: NATIVE_SAC,
              payer: PAYER,
              escrow: OTHER_ESCROW,
              max: 1n,
            }),
          ],
        }),
      ],
    });
    expect(await verdict(tx, disputeExpect())).toBe("foreign_auth");
  });

  it("refuses address credentials: the wallet would be asked to sign another entry", async () => {
    const tx = openDisputeXdr(dispute, {
      auth: [
        addressAuth(PAYER, {
          contract: ESCROW,
          fn: "open_dispute",
          args: openDisputeArgs(dispute),
        }),
      ],
    });
    expect(await verdict(tx, disputeExpect())).toBe("foreign_auth");
  });

  it("refuses an auth root on another call or with other args", async () => {
    const otherRoot = openDisputeXdr(dispute, {
      auth: [
        sourceAccountAuth({
          contract: ESCROW,
          fn: "open_dispute",
          args: openDisputeArgs({ ...dispute, holdHex: "ef".repeat(32) }),
        }),
      ],
    });
    const otherFn = openDisputeXdr(dispute, {
      auth: [sourceAccountAuth({ contract: ESCROW, fn: "release", args: [] })],
    });
    expect(await verdict(otherRoot, disputeExpect())).toBe("foreign_auth");
    expect(await verdict(otherFn, disputeExpect())).toBe("foreign_auth");
  });

  it("refuses a second auth entry", async () => {
    const honest = sourceAccountAuth({
      contract: ESCROW,
      fn: "open_dispute",
      args: openDisputeArgs(dispute),
    });
    const tx = openDisputeXdr(dispute, { auth: [honest, honest] });
    expect(await verdict(tx, disputeExpect())).toBe("foreign_auth");
  });

  it("refuses a fee above the function's cap, and passes one at it", async () => {
    const cap = FEE_CAPS.open_dispute;
    expect(
      await verdict(openDisputeXdr(dispute, { fee: cap }), disputeExpect()),
    ).toBe("passed");
    expect(
      await verdict(openDisputeXdr(dispute, { fee: cap + 1 }), disputeExpect()),
    ).toBe("fee_too_high");
  });

  it("caps an unlisted function at the default, and honours an explicit cap", async () => {
    const tx = contractCallXdr(
      { contract: ESCROW, fn: "release", args: [], source: PAYER, nowS: NOW_S },
      { fee: DEFAULT_FEE_CAP_STROOPS + 1 },
    );
    const release = {
      contract: ESCROW,
      fn: "release",
      source: PAYER,
      args: [],
    };
    expect(await verdict(tx, release)).toBe("fee_too_high");
    expect(
      await verdict(tx, {
        ...release,
        maxFeeStroops: DEFAULT_FEE_CAP_STROOPS * 2,
      }),
    ).toBe("passed");
  });

  it("refuses no time bound, or one more than 600 s away", async () => {
    expect(
      await verdict(openDisputeXdr(dispute, { lifetimeS: 0 }), disputeExpect()),
    ).toBe("too_long_lived");
    expect(
      await verdict(
        openDisputeXdr(dispute, { lifetimeS: 601 }),
        disputeExpect(),
      ),
    ).toBe("too_long_lived");
  });

  it("refuses garbage", async () => {
    expect(await verdict("not-an-envelope", disputeExpect())).toBe(
      "undecodable",
    );
  });

  it("refuses a call that is not a contract call", async () => {
    const payment = new TransactionBuilder(new Account(PAYER, "1"), {
      fee: "100",
      networkPassphrase: NETWORK_PASSPHRASE,
      timebounds: { minTime: 0, maxTime: NOW_S + 300 },
    })
      .addOperation(
        Operation.payment({
          destination: OTHER,
          asset: Asset.native(),
          amount: "1",
        }),
      )
      .build()
      .toXDR();
    expect(await verdict(payment, disputeExpect())).toBe("not_contract_call");
  });

  it("never imports the SDK until called", async () => {
    vi.resetModules();
    const loaded = vi.fn();
    vi.doMock("@stellar/stellar-sdk", async (original) => {
      loaded();
      return original();
    });
    const guard = await import("./xdr-guard");
    expect(loaded).not.toHaveBeenCalled();
    await guard
      .assertInvocation("not-an-envelope", disputeExpect(), NOW_S)
      .catch(() => undefined);
    expect(loaded).toHaveBeenCalledTimes(1);
  });
});

describe("assertInvocation — authorize with its custody transfer", () => {
  it("accepts authorize with the one SAC transfer into the pinned escrow", async () => {
    expect(await verdict(authorizeV3Xdr(authorize), authorizeExpect())).toBe(
      "passed",
    );
  });

  it("returns the client nonce the auth id derives from", async () => {
    const checked = await assertInvocation(
      authorizeV3Xdr(authorize),
      authorizeExpect(),
      NOW_S,
    );
    expect(checked.bytesArgs.get(1)).toBe(NONCE);
  });

  it("refuses authorize with no transfer under it", async () => {
    expect(
      await verdict(authorizeV3Xdr(authorize, { subs: [] }), authorizeExpect()),
    ).toBe("foreign_auth");
  });

  it.each([
    [
      "another token",
      { sac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" },
    ],
    ["another destination", { escrow: OTHER_ESCROW }],
    ["more than the cap", { max: MAX + 1n }],
    ["another payer", { payer: OTHER }],
  ])("refuses a transfer to %s", async (_, over) => {
    const sub = custodyTransfer({
      sac: NATIVE_SAC,
      payer: PAYER,
      escrow: ESCROW,
      max: MAX,
      ...over,
    });
    expect(
      await verdict(
        authorizeV3Xdr(authorize, { subs: [sub] }),
        authorizeExpect(),
      ),
    ).toBe("foreign_auth");
  });

  it("refuses a second sub-call, or one with calls of its own", async () => {
    const honest = custodyTransfer({
      sac: NATIVE_SAC,
      payer: PAYER,
      escrow: ESCROW,
      max: MAX,
    });
    const nested = { ...honest, subs: [honest] };
    expect(
      await verdict(
        authorizeV3Xdr(authorize, { subs: [honest, honest] }),
        authorizeExpect(),
      ),
    ).toBe("foreign_auth");
    expect(
      await verdict(
        authorizeV3Xdr(authorize, { subs: [nested] }),
        authorizeExpect(),
      ),
    ).toBe("foreign_auth");
  });

  it("refuses a different cap, label or a nonce of another width", async () => {
    expect(
      await verdict(
        authorizeV3Xdr({ ...authorize, max: MAX + 1n }),
        authorizeExpect(),
      ),
    ).toBe("wrong_arg");
    expect(
      await verdict(
        authorizeV3Xdr({ ...authorize, label: "pln_ffffffff" }),
        authorizeExpect(),
      ),
    ).toBe("wrong_arg");
    expect(
      await verdict(
        authorizeV3Xdr({ ...authorize, nonceHex: "11".repeat(32) }),
        authorizeExpect(),
      ),
    ).toBe("wrong_arg");
  });

  it("refuses an expiry past its bound", async () => {
    expect(
      await verdict(
        authorizeV3Xdr({ ...authorize, expiresAt: NOW_S + 7201 }),
        authorizeExpect(),
      ),
    ).toBe("wrong_arg");
  });

  it("allows the v3 authorize fee up to 2 XLM, and no more", async () => {
    expect(FEE_CAPS.authorize).toBe(20_000_000);
    expect(
      await verdict(
        authorizeV3Xdr(authorize, { fee: 8_633_232 }),
        authorizeExpect(),
      ),
    ).toBe("passed");
    expect(
      await verdict(
        authorizeV3Xdr(authorize, { fee: 20_000_001 }),
        authorizeExpect(),
      ),
    ).toBe("fee_too_high");
  });

  it("types a u32 and an i128 by the ScVal, not the number", async () => {
    const u32: ArgCheck = { kind: "u32", value: 7 };
    const tx = (v: xdr.ScVal) =>
      contractCallXdr({
        contract: ESCROW,
        fn: "rate",
        args: [v],
        source: PAYER,
        nowS: NOW_S,
      });
    const call = (check: ArgCheck) => ({
      contract: ESCROW,
      fn: "rate",
      source: PAYER,
      args: [check],
    });
    expect(await verdict(tx(xdr.ScVal.scvU32(7)), call(u32))).toBe("passed");
    expect(
      await verdict(tx(nativeToScVal(7, { type: "u64" })), call(u32)),
    ).toBe("wrong_arg");
    expect(
      await verdict(
        tx(nativeToScVal(7, { type: "i128" })),
        call({ kind: "i128", value: 7n }),
      ),
    ).toBe("passed");
    expect(
      await verdict(
        tx(new Address(PAYER).toScVal()),
        call({ kind: "symbol", value: PAYER }),
      ),
    ).toBe("wrong_arg");
  });
});

describe("assertSameTransaction", () => {
  it("accepts the checked transaction once the wallet signed it", async () => {
    const built = openDisputeXdr(dispute);
    const { hashHex } = await assertInvocation(built, disputeExpect(), NOW_S);
    const signed = signedXdr(built, Keypair.random());
    await expect(assertSameTransaction(signed, hashHex)).resolves.toBe(
      undefined,
    );
  });

  it("refuses a signed transaction whose body differs from the checked one", async () => {
    const { hashHex } = await assertInvocation(
      openDisputeXdr(dispute),
      disputeExpect(),
      NOW_S,
    );
    const other = signedXdr(
      openDisputeXdr(dispute, { fee: 100_001 }),
      Keypair.random(),
    );
    await expect(assertSameTransaction(other, hashHex)).rejects.toMatchObject({
      code: "signed_mismatch",
    });
  });

  it("refuses an unreadable or fee-bumped answer from the wallet", async () => {
    const built = openDisputeXdr(dispute);
    const { hashHex } = await assertInvocation(built, disputeExpect(), NOW_S);
    await expect(
      assertSameTransaction("garbage", hashHex),
    ).rejects.toMatchObject({ code: "undecodable" });
    await expect(
      assertSameTransaction(feeBumpXdr(built, Keypair.random()), hashHex),
    ).rejects.toMatchObject({ code: "fee_bump" });
  });
});

describe("authIdFor", () => {
  it("derives the contract's golden auth id: sha256(payer ScVal XDR ‖ nonce)", async () => {
    expect(
      await authIdFor(
        "GA7AI5TAJEZA27I666DSJC4MUJYBEWUYNNZWPU7R2ONA7IZQVO6R5OQV",
        "11".repeat(16),
      ),
    ).toBe("69674817df02349835cafafe3a53ff863ae97c1e0a59806f640afd69d919f958");
  });

  it("refuses a nonce that is not 16 bytes of hex", async () => {
    await expect(authIdFor(PAYER, "11".repeat(15))).rejects.toThrow(/nonce/);
  });
});

describe("sacContractId", () => {
  it("derives the native and Circle USDC SACs on this network", async () => {
    expect(await sacContractId(null)).toBe(NATIVE_SAC);
    expect(
      await sacContractId({
        code: "USDC",
        issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      }),
    ).toBe("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  });
});

// ── ledger v3's rate (S2-33) ──────────────────────────────────

describe("assertInvocation — rate", () => {
  const LEDGER = StrKey.encodeContract(Buffer.alloc(32, 7));
  const rate = {
    ledger: LEDGER,
    payer: PAYER,
    escrow: ESCROW,
    holdHex: HOLD,
    rating: 80,
    nowS: NOW_S,
  };
  const rateExpect = (over: Partial<ExpectedCall> = {}): ExpectedCall => ({
    contract: LEDGER,
    fn: "rate",
    source: PAYER,
    args: [
      { kind: "address", value: PAYER },
      { kind: "address", value: ESCROW },
      { kind: "bytes", hex: HOLD },
      { kind: "u32", value: 80 },
    ],
    ...over,
  });

  it("accepts the exact rate call", async () => {
    expect(await verdict(rateXdr(rate), rateExpect())).toBe("passed");
  });

  it("refuses another escrow, hold or rating than the buyer chose", async () => {
    for (const other of [
      { escrow: OTHER_ESCROW },
      { holdHex: "ef".repeat(32) },
      { rating: 100 },
    ]) {
      expect(
        await verdict(rateXdr({ ...rate, ...other }), rateExpect()),
        JSON.stringify(other),
      ).toBe("wrong_arg");
    }
  });

  // The ledger reads the escrow's receipt, which needs no authorization: a
  // rate whose auth tree covers any sub-call is asking for something else.
  it("refuses a rate whose authorization covers a sub-call", async () => {
    const tx = rateXdr(rate, {
      auth: [
        sourceAccountAuth({
          contract: LEDGER,
          fn: "rate",
          args: rateArgs(rate),
          subs: [
            custodyTransfer({
              sac: NATIVE_SAC,
              payer: PAYER,
              escrow: OTHER_ESCROW,
              max: MAX,
            }),
          ],
        }),
      ],
    });
    expect(await verdict(tx, rateExpect())).toBe("foreign_auth");
  });

  it("refuses a rate another wallet is asked to authorize", async () => {
    const tx = rateXdr(rate, {
      auth: [
        addressAuth(OTHER, {
          contract: LEDGER,
          fn: "rate",
          args: rateArgs(rate),
        }),
      ],
    });
    expect(await verdict(tx, rateExpect())).toBe("foreign_auth");
  });

  it("caps the rate fee at 1 XLM", async () => {
    expect(FEE_CAPS.rate).toBe(10_000_000);
    expect(
      await verdict(rateXdr(rate, { fee: FEE_CAPS.rate }), rateExpect()),
    ).toBe("passed");
    expect(
      await verdict(rateXdr(rate, { fee: FEE_CAPS.rate + 1 }), rateExpect()),
    ).toBe("fee_too_high");
  });
});
