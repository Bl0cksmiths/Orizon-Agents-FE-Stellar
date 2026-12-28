/**
 * Unit tests for lib/authorize-guard.ts — the payment's decode-before-sign
 * check on escrow v2 and v3, and the auth id read off its result (S2-31).
 * Transactions come from e2e/fixtures/xdr.ts, built with the real SDK.
 */

import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import {
  NATIVE_SAC,
  authorizeV2Xdr,
  authorizeV3Xdr,
  custodyTransfer,
} from "@/e2e/fixtures/xdr";
import pinsV2 from "./escrow-address.json";
import pinsV3 from "./escrow-v3-address.json";
import {
  MAX_EXPIRY_SLACK_S,
  authIdHexOf,
  checkAuthorizeBuild,
  confirmedAuthIdHex,
} from "./authorize-guard";
import { XdrMismatch, authIdFor } from "./xdr-guard";
import type { AuthorizeBuild } from "./types";

const PAYER = Keypair.random().publicKey();
const V2 = pinsV2.testnet;
const V3_XLM = pinsV3.testnet.xlm;
const V3_USDC = pinsV3.testnet.usdc;
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const NOW_S = 1_790_000_000;
const TTL = 1_800;
const CAP = 1_230_000n;
const LABEL = "pln_1a2b3c4d";
const NONCE = "5a".repeat(16);
const request = { payer: PAYER, label: LABEL, cap: CAP, ttlSeconds: TTL };

async function v3Build(
  over: Partial<AuthorizeBuild> = {},
  tamper: Parameters<typeof authorizeV3Xdr>[1] = {},
  contract = V3_XLM,
  sac = NATIVE_SAC,
): Promise<AuthorizeBuild> {
  return {
    xdr: authorizeV3Xdr(
      {
        contract,
        payer: PAYER,
        nonceHex: NONCE,
        label: LABEL,
        max: CAP,
        expiresAt: NOW_S + TTL,
        sac,
        nowS: NOW_S,
      },
      tamper,
    ),
    expires_at: NOW_S + TTL,
    escrow_version: 3,
    escrow_contract: contract,
    auth_id_hex: await authIdFor(PAYER, NONCE),
    ...over,
  };
}

function v2Build(tamper: Parameters<typeof authorizeV2Xdr>[1] = {}) {
  return {
    xdr: authorizeV2Xdr(
      {
        contract: V2,
        payer: PAYER,
        label: LABEL,
        max: CAP,
        expiresAt: NOW_S + TTL,
        nowS: NOW_S,
      },
      tamper,
    ),
    expires_at: NOW_S + TTL,
  };
}

const check = (build: AuthorizeBuild, req = request) =>
  checkAuthorizeBuild(build, req, "testnet", NOW_S);

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "passed";
  } catch (err) {
    if (err instanceof XdrMismatch) return err.code;
    throw err;
  }
}

describe("checkAuthorizeBuild — escrow v3", () => {
  it("vouches for an honest v3 authorize and derives its id", async () => {
    const out = await check(await v3Build());
    expect(out).toMatchObject({
      escrowVersion: 3,
      escrowContract: V3_XLM,
      expectedAuthIdHex: await authIdFor(PAYER, NONCE),
    });
    expect(out?.checked.feeStroops).toBe(100_000n);
  });

  it("holds the USDC instance to the USDC token, derived from its issuer", async () => {
    const build = await v3Build({}, {}, V3_USDC, USDC_SAC);
    expect((await check(build))?.escrowContract).toBe(V3_USDC);
    const wrongToken = await v3Build({}, {}, V3_USDC, NATIVE_SAC);
    expect(await codeOf(check(wrongToken))).toBe("foreign_auth");
  });

  it("refuses a v3 build naming an escrow this build does not pin", async () => {
    const other = `C${"A".repeat(55)}`;
    expect(await codeOf(check(await v3Build({ escrow_contract: other })))).toBe(
      "wrong_contract",
    );
    expect(
      await codeOf(check(await v3Build({ escrow_contract: undefined }))),
    ).toBe("wrong_contract");
  });

  it("refuses a pinned escrow named while the call goes to the other one", async () => {
    const build = await v3Build({ escrow_contract: V3_USDC });
    expect(await codeOf(check(build))).toBe("wrong_contract");
  });

  it("refuses a build id that is not the one the transaction derives", async () => {
    expect(
      await codeOf(check(await v3Build({ auth_id_hex: "00".repeat(32) }))),
    ).toBe("wrong_arg");
    expect(await codeOf(check(await v3Build({ auth_id_hex: undefined })))).toBe(
      "wrong_arg",
    );
  });

  it("refuses another cap, label or payer than the buyer's", async () => {
    const build = await v3Build();
    expect(await codeOf(check(build, { ...request, cap: CAP + 1n }))).toBe(
      "wrong_arg",
    );
    expect(await codeOf(check(build, { ...request, label: "pln_x" }))).toBe(
      "wrong_arg",
    );
    const other = Keypair.random().publicKey();
    expect(await codeOf(check(build, { ...request, payer: other }))).toBe(
      "wrong_source",
    );
  });

  it("refuses an expiry past the card's ttl and its slack", async () => {
    const late = NOW_S + TTL + MAX_EXPIRY_SLACK_S + 1;
    const build = await v3Build({
      xdr: authorizeV3Xdr({
        contract: V3_XLM,
        payer: PAYER,
        nonceHex: NONCE,
        label: LABEL,
        max: CAP,
        expiresAt: late,
        nowS: NOW_S,
      }),
    });
    expect(await codeOf(check(build))).toBe("wrong_arg");
  });

  it("refuses a custody transfer anywhere but the pinned escrow", async () => {
    const theft = custodyTransfer({
      sac: NATIVE_SAC,
      payer: PAYER,
      escrow: V2,
      max: CAP,
    });
    const build = await v3Build({}, { subs: [theft] });
    expect(await codeOf(check(build))).toBe("foreign_auth");
  });
});

describe("checkAuthorizeBuild — escrow v2", () => {
  it("vouches for an honest v2 authorize, with no id to derive", async () => {
    expect(await check(v2Build())).toMatchObject({
      escrowVersion: 2,
      escrowContract: V2,
      expectedAuthIdHex: null,
    });
  });

  it("holds a build with no version to the v2 pin", async () => {
    const build = { ...v2Build(), escrow_version: 2 };
    expect((await check(build))?.escrowVersion).toBe(2);
    expect(await codeOf(check(v2Build({ contract: V3_XLM })))).toBe(
      "wrong_contract",
    );
  });

  it("refuses a v2 authorize with no custody transfer under it", async () => {
    expect(await codeOf(check(v2Build({ subs: [] })))).toBe("foreign_auth");
  });

  it("checks nothing where this build pins no escrow (escrow v1)", async () => {
    await expect(
      checkAuthorizeBuild(v2Build(), request, "public", NOW_S),
    ).resolves.toBeNull();
  });
});

describe("authIdHexOf", () => {
  const v2Id = "0123456789abcdef0123456789abcdef";
  const v3Id = "ab".repeat(32);

  it("reads a 16- or 32-byte id from hex, base64 and a byte list", () => {
    expect(authIdHexOf(v2Id.toUpperCase())).toBe(v2Id);
    expect(authIdHexOf(v3Id)).toBe(v3Id);
    expect(
      authIdHexOf(btoa(String.fromCharCode(...Array(32).fill(0xab)))),
    ).toBe(v3Id);
    expect(authIdHexOf(Array(32).fill(0xab))).toBe(v3Id);
    expect(authIdHexOf(Array(16).fill(1))).toBe("01".repeat(16));
  });

  it("reads nothing else", () => {
    expect(authIdHexOf("ab".repeat(24))).toBeNull();
    expect(authIdHexOf(Array(24).fill(1))).toBeNull();
    expect(authIdHexOf(Array(16).fill(256))).toBeNull();
    expect(authIdHexOf("%%%")).toBeNull();
    expect(authIdHexOf(42)).toBeNull();
  });
});

describe("confirmedAuthIdHex", () => {
  it("accepts the chain's v3 id only when it is the one derived", async () => {
    const checked = await check(await v3Build());
    const derived = checked?.expectedAuthIdHex ?? "";
    expect(confirmedAuthIdHex(derived, checked)).toBe(derived);
    expect(() => confirmedAuthIdHex("cd".repeat(32), checked)).toThrow(
      /mismatch/,
    );
  });

  it("accepts a v2 id only at v2's width", async () => {
    const checked = await check(v2Build());
    expect(confirmedAuthIdHex("01".repeat(16), checked)).toBe("01".repeat(16));
    expect(() => confirmedAuthIdHex("01".repeat(32), checked)).toThrow(
      /mismatch/,
    );
  });

  it("refuses an unreadable id", () => {
    expect(() => confirmedAuthIdHex(null, null)).toThrow(/auth_id/);
  });
});
