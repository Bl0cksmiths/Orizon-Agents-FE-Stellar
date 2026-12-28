import { describe, expect, it } from "vitest";

import {
  AUTHORIZE_FEE_HEADROOM_STROOPS,
  AUTHORIZE_TTL_SECONDS,
  BASE_RESERVE_STROOPS,
  checkEscrowFunds,
  authorizeAmountMismatch,
  classifyAuthorizeError,
  insufficientEscrowFunds,
} from "./escrow";

describe("AUTHORIZE_TTL_SECONDS", () => {
  // The backend refuses anything outside 30–3600 s with a 422, after the
  // buyer pressed Authorize; the constant has to sit inside that bound.
  it("sits inside the backend's accepted range", () => {
    expect(AUTHORIZE_TTL_SECONDS).toBeGreaterThanOrEqual(30);
    expect(AUTHORIZE_TTL_SECONDS).toBeLessThanOrEqual(3600);
    expect(Number.isInteger(AUTHORIZE_TTL_SECONDS)).toBe(true);
  });
});

describe("checkEscrowFunds", () => {
  const cap = 3_000_000n; // 0.3 XLM
  const floor = cap + AUTHORIZE_FEE_HEADROOM_STROOPS + BASE_RESERVE_STROOPS;

  it("passes a wallet that covers the maximum, the fee and the reserve", () => {
    expect(
      checkEscrowFunds({ balance: "100.0000000", cap, asset: "native" }),
    ).toEqual({ kind: "enough" });
  });

  // Exactly enough is enough: compared in stroops, never in floats that turn
  // 0.028 + 0.1 + 1 into 1.1280000000000001 and refuse a wallet of 1.128.
  it.each([
    [cap, "1.4000000"],
    [280_000n, "1.1280000"],
  ])("passes a wallet holding exactly what a %s-stroop cap needs", (c, b) => {
    expect(checkEscrowFunds({ balance: b, cap: c, asset: "native" })).toEqual({
      kind: "enough",
    });
  });

  it("refuses a wallet a stroop short, and says by how much", () => {
    expect(
      checkEscrowFunds({ balance: "1.3999999", cap, asset: "native" }),
    ).toEqual({ kind: "short", needed: floor, available: 13_999_999n });
  });

  // The reserve is the part a buyer does not expect: a wallet holding the
  // maximum and the fee, and nothing else, still cannot move it.
  it("refuses a wallet that holds the maximum but not the reserve", () => {
    const result = checkEscrowFunds({
      balance: "0.4",
      cap,
      asset: "native",
    });
    expect(result.kind).toBe("short");
  });

  it("judges a cap far past 2^53 stroops without losing one", () => {
    const huge = 90_071_992_547_409_930n;
    const exact = huge + AUTHORIZE_FEE_HEADROOM_STROOPS + BASE_RESERVE_STROOPS;
    const asDecimal = (n: bigint) =>
      `${n / 10_000_000n}.${(n % 10_000_000n).toString().padStart(7, "0")}`;
    expect(
      checkEscrowFunds({
        balance: asDecimal(exact),
        cap: huge,
        asset: "native",
      }),
    ).toEqual({ kind: "enough" });
    expect(
      checkEscrowFunds({
        balance: asDecimal(exact - 1n),
        cap: huge,
        asset: "native",
      }).kind,
    ).toBe("short");
  });

  // An unread balance is not a zero and not a pass: the chain decides.
  it.each([
    ["the balance is unread", { balance: null, asset: "native" }],
    ["the balance is blank", { balance: " ", asset: "native" }],
    ["the balance is not a number", { balance: "lots", asset: "native" }],
    ["the balance is negative", { balance: "-1", asset: "native" }],
    ["the unit is not known yet", { balance: "0", asset: null }],
  ])("reports unknown when %s", (_name, input) => {
    expect(checkEscrowFunds({ ...input, cap })).toEqual({ kind: "unknown" });
  });

  // A USDC escrow is funded in USDC; an XLM balance says nothing about it.
  it("does not judge a non-native escrow by the XLM balance", () => {
    expect(checkEscrowFunds({ balance: "0", cap, asset: "USDC" })).toEqual({
      kind: "not_native",
    });
  });
});

describe("insufficientEscrowFunds", () => {
  it("is a typed insufficient-balance error naming both figures exactly", () => {
    const e = insufficientEscrowFunds({
      kind: "short",
      needed: 14_000_001n,
      available: 2_500_000n,
    });
    expect(e.kind).toBe("insufficient_balance");
    expect(e.detail).toContain("1.4000001 XLM");
    expect(e.detail).toContain("0.250 XLM");
    // The custody fact, and that nothing happened yet.
    expect(e.detail).toContain("moves the plan's maximum into escrow");
    expect(e.detail).toContain("Nothing was signed or moved.");
  });
});

describe("classifyAuthorizeError", () => {
  it.each([
    [
      "the SAC's message",
      "authorize tx FAILED · HostError: balance is not sufficient to spend",
    ],
    [
      "the native reserve refusal",
      "resulting balance is not within the allowed range",
    ],
    ["the host's error code", "authorize tx FAILED · Error(Contract, #10)"],
    [
      "the backend's SDK repr of the code",
      "authorize tx FAILED · <SCVal [type=2, error=<SCError [type=0, contract_code=<Uint32 [uint32=10]>]>]>",
    ],
    ["a fee the wallet cannot pay", "submit failed (tx_insufficient_balance)"],
  ])("maps %s to a typed insufficient balance", (_name, message) => {
    const e = classifyAuthorizeError(new Error(message));
    expect(e.kind).toBe("insufficient_balance");
    expect(e.detail).toContain("into escrow");
    expect(e.raw).toBe(message);
  });

  // An escrow refusal with another code is not a balance problem.
  it("leaves another contract error to the shared classifier", () => {
    const e = classifyAuthorizeError(
      new Error("authorize tx FAILED · Error(Contract, #4)"),
    );
    expect(e.kind).not.toBe("insufficient_balance");
  });

  it("names the likely cause of a failed build without claiming it", () => {
    const e = classifyAuthorizeError(
      Object.assign(
        new Error("POST /stellar/build/authorize → 400 — build_failed"),
        {
          status: 400,
          code: "build_failed",
        },
      ),
    );
    expect(e.kind).toBe("unknown");
    expect(e.title).toBe("The authorization could not be prepared");
    expect(e.detail).toContain("nothing was signed or moved");
    expect(e.detail).toContain("most common cause");
  });

  it("passes a declined signature through the shared classifier", () => {
    expect(classifyAuthorizeError(new Error("User declined")).kind).toBe(
      "user_rejected",
    );
  });
});

describe("checkEscrowFunds — the network's unread asset", () => {
  it("says nothing while the backend could not read the SAC", () => {
    expect(
      checkEscrowFunds({ balance: "100", cap: 1n, asset: "unknown" }),
    ).toEqual({ kind: "unknown" });
  });
});

describe("authorizeAmountMismatch", () => {
  const refusal = Object.assign(
    new Error("plan pln_1 totals 1513457 stroops; authorize exactly that"),
    { code: "authorization_amount_mismatch", status: 409 },
  );

  it("reads the backend's refusal of an amount that is not the plan's total", () => {
    const e = authorizeAmountMismatch(refusal);
    expect(e?.title).toBe("This plan's price changed");
    expect(e?.detail).toBe(
      "The platform holds a different total for this plan than the one on this card, so nothing was signed or moved. Build a fresh plan to see its current price.",
    );
  });

  it("reads nothing into any other failure", () => {
    expect(authorizeAmountMismatch(new Error("build_failed"))).toBeNull();
    expect(
      authorizeAmountMismatch(
        Object.assign(new Error("x"), { code: "build_failed" }),
      ),
    ).toBeNull();
  });
});

describe("checkEscrowFunds — against the built transaction's fee", () => {
  // Escrow v3's authorize pays rent: a fee of 0.86 XLM was measured, and a
  // wallet the 0.1 XLM headroom passed must still be refused before signing.
  const cap = 30_000_000n;
  const fee = 8_633_232n;
  const exact = cap + fee + BASE_RESERVE_STROOPS;
  const asDecimal = (n: bigint) =>
    `${n / 10_000_000n}.${(n % 10_000_000n).toString().padStart(7, "0")}`;

  it("passes a wallet holding the cap, the real fee and the reserve", () => {
    expect(
      checkEscrowFunds({
        balance: asDecimal(exact),
        cap,
        asset: "native",
        feeStroops: fee,
      }),
    ).toEqual({ kind: "enough" });
  });

  it("refuses one a stroop short, naming the real fee", () => {
    const short = checkEscrowFunds({
      balance: asDecimal(exact - 1n),
      cap,
      asset: "native",
      feeStroops: fee,
    });
    expect(short).toEqual({
      kind: "short",
      needed: exact,
      available: exact - 1n,
      fee,
    });
    if (short.kind !== "short") throw new Error("unreachable");
    expect(insufficientEscrowFunds(short).detail).toContain("0.8633232 XLM");
  });
});
