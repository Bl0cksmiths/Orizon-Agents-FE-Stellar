import { afterEach, describe, expect, it, vi } from "vitest";

import pins from "./reputation-v3-address.json";
import { pinnedLedgerV3Id } from "./reputation-v3-address";

const LEDGER = `C${"L".repeat(55)}`;
const CONTRACT_ID = /^C[A-Z2-7]{55}$/;

/** The accessor, loaded against `file` in place of the committed pins. */
async function accessorWith(file: unknown) {
  vi.resetModules();
  vi.doMock("./reputation-v3-address.json", () => ({ default: file }));
  return (await import("./reputation-v3-address")).pinnedLedgerV3Id;
}

afterEach(() => {
  vi.doUnmock("./reputation-v3-address.json");
  vi.resetModules();
});

describe("the ledger v3 pins", () => {
  // Never a guessed id: each segment is a strkey or null, and both are
  // present, so a missing entry cannot read as "unpinned".
  it("holds null or a contract id for exactly the two explorer segments", () => {
    expect(Object.keys(pins).sort()).toEqual(["public", "testnet"]);
    for (const pin of Object.values(pins) as unknown[]) {
      expect(pin === null || CONTRACT_ID.test(String(pin))).toBe(true);
    }
  });

  it("reads the committed pin for this build's network", () => {
    expect(pinnedLedgerV3Id("testnet")).toBe(pins.testnet ?? null);
    expect(pinnedLedgerV3Id("public")).toBe(pins.public ?? null);
  });
});

describe("pinnedLedgerV3Id", () => {
  it("reads the pinned id", async () => {
    const pinned = await accessorWith({ public: null, testnet: LEDGER });
    expect(pinned("testnet")).toBe(LEDGER);
  });

  it("is null on a network the ledger has not reached", async () => {
    const pinned = await accessorWith({ public: null, testnet: LEDGER });
    expect(pinned("public")).toBeNull();
  });

  it("is null while the ledger is deployed nowhere", async () => {
    const pinned = await accessorWith({ public: null, testnet: null });
    expect(pinned("testnet")).toBeNull();
    expect(pinned("public")).toBeNull();
  });

  // The address checker refuses these in CI; at runtime they must still read
  // as "no pin", never as an id to compare a build against.
  it("is null for anything that is not a contract strkey", async () => {
    for (const testnet of [
      `G${"A".repeat(55)}`,
      "",
      7,
      undefined,
      { xlm: LEDGER },
      [LEDGER],
      `${LEDGER}X`,
    ]) {
      const pinned = await accessorWith({ public: null, testnet });
      expect(pinned("testnet"), JSON.stringify(testnet)).toBeNull();
    }
  });
});
