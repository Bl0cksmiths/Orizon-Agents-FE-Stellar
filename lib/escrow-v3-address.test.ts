import { afterEach, describe, expect, it, vi } from "vitest";

import pins from "./escrow-v3-address.json";
import {
  USDC_ISSUER,
  escrowV3TokenAsset,
  holdsBackNewRuns,
  newRunsHoldBack,
  pinnedEscrowV3Asset,
  pinnedEscrowV3Id,
} from "./escrow-v3-address";
import type { StellarNetworkInfo } from "./types";
import { sacContractId } from "./xdr-guard";

const XLM = `C${"X".repeat(55)}`;
const USDC = `C${"U".repeat(55)}`;
const CONTRACT_ID = /^C[A-Z2-7]{55}$/;

/** The accessor, loaded against `file` in place of the committed pins. */
async function accessorWith(file: unknown) {
  vi.resetModules();
  vi.doMock("./escrow-v3-address.json", () => ({ default: file }));
  return (await import("./escrow-v3-address")).pinnedEscrowV3Id;
}

afterEach(() => {
  vi.doUnmock("./escrow-v3-address.json");
  vi.resetModules();
});

describe("the escrow v3 pins", () => {
  // Never a guessed id: each segment is null or a map of both assets, each a
  // strkey or null, so a missing entry cannot read as "unpinned".
  it("holds null or an xlm and usdc pin for exactly the two explorer segments", () => {
    expect(Object.keys(pins).sort()).toEqual(["public", "testnet"]);
    for (const segment of Object.values(pins) as unknown[]) {
      if (segment === null) continue;
      expect(Object.keys(segment as object).sort()).toEqual(["usdc", "xlm"]);
      for (const pin of Object.values(segment as object) as unknown[]) {
        expect(pin === null || CONTRACT_ID.test(String(pin))).toBe(true);
      }
    }
  });

  it("reads the committed pin for this build's network", () => {
    expect(pinnedEscrowV3Id("testnet")).toBe(pins.testnet?.xlm ?? null);
    expect(pinnedEscrowV3Id("testnet", "usdc")).toBe(
      pins.testnet?.usdc ?? null,
    );
    expect(pinnedEscrowV3Id("public")).toBeNull();
  });
});

describe("pinnedEscrowV3Id", () => {
  const filled = { public: null, testnet: { xlm: XLM, usdc: USDC } };

  it("defaults to the xlm instance", async () => {
    const pinned = await accessorWith(filled);
    expect(pinned("testnet")).toBe(XLM);
  });

  it("reads the usdc instance when asked", async () => {
    const pinned = await accessorWith(filled);
    expect(pinned("testnet", "usdc")).toBe(USDC);
  });

  it("is null on a network escrow v3 has not reached", async () => {
    const pinned = await accessorWith(filled);
    expect(pinned("public")).toBeNull();
    expect(pinned("public", "usdc")).toBeNull();
  });

  it("is null for an instance not deployed yet", async () => {
    const pinned = await accessorWith({
      public: null,
      testnet: { xlm: XLM, usdc: null },
    });
    expect(pinned("testnet")).toBe(XLM);
    expect(pinned("testnet", "usdc")).toBeNull();
  });

  // The address checker refuses these in CI; at runtime they must still read
  // as "no pin", never as an id to compare a live escrow against.
  it("is null for anything that is not a contract strkey", async () => {
    for (const testnet of [
      { xlm: `G${"A".repeat(55)}`, usdc: "" },
      { xlm: 7, usdc: undefined },
      XLM,
      [XLM, USDC],
    ]) {
      const pinned = await accessorWith({ public: null, testnet });
      expect(pinned("testnet"), JSON.stringify(testnet)).toBeNull();
      expect(pinned("testnet", "usdc"), JSON.stringify(testnet)).toBeNull();
    }
  });
});

describe("pinnedEscrowV3Asset", () => {
  it("names the instance a pinned id is, and nothing else", () => {
    expect(pinnedEscrowV3Asset("testnet", pins.testnet.xlm)).toBe("xlm");
    expect(pinnedEscrowV3Asset("testnet", pins.testnet.usdc)).toBe("usdc");
    expect(pinnedEscrowV3Asset("testnet", `C${"Z".repeat(55)}`)).toBeNull();
    expect(pinnedEscrowV3Asset("testnet", null)).toBeNull();
    expect(pinnedEscrowV3Asset("public", pins.testnet.xlm)).toBeNull();
  });
});

describe("the escrow v3 token assets", () => {
  it("derives the address book's usdc_sac from the pinned issuer", async () => {
    const asset = escrowV3TokenAsset("testnet", "usdc");
    expect(asset).toEqual({ code: "USDC", issuer: USDC_ISSUER.testnet });
    expect(await sacContractId(asset ?? null)).toBe(
      "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    );
  });

  it("holds native XLM on the xlm instance, and knows no mainnet issuer", () => {
    expect(escrowV3TokenAsset("testnet", "xlm")).toBeNull();
    expect(escrowV3TokenAsset("public", "usdc")).toBeUndefined();
  });
});

const V2_ESCROW = `C${"V".repeat(55)}`;

describe("holdsBackNewRuns", () => {
  const V3 = `C${"T".repeat(55)}`;
  const net = (over: Partial<StellarNetworkInfo> = {}): StellarNetworkInfo => ({
    network: "testnet",
    rpc_url: "https://soroban-testnet.stellar.org",
    network_passphrase: "Test SDF Network ; September 2015",
    admin: "GADMIN",
    contracts: { payment_escrow: V2_ESCROW, payment_escrow_v3_xlm: V3 },
    asset: "native",
    asset_sac: "CSAC",
    escrow_version_for_new_runs: 3,
    ...over,
  });

  it("is true when new runs go to v3 and the backend's v3 is this build's pin", () => {
    expect(holdsBackNewRuns(net(), V3)).toBe(true);
  });

  it("is false before the flip, or on a backend that does not say", () => {
    expect(holdsBackNewRuns(net({ escrow_version_for_new_runs: 2 }), V3)).toBe(
      false,
    );
    expect(
      holdsBackNewRuns(net({ escrow_version_for_new_runs: undefined }), V3),
    ).toBe(false);
    expect(holdsBackNewRuns(null, V3)).toBe(false);
  });

  it("is false when nothing is pinned or the backend names another v3", () => {
    expect(holdsBackNewRuns(net(), null)).toBe(false);
    expect(
      holdsBackNewRuns(net({ contracts: { payment_escrow: V2_ESCROW } }), V3),
    ).toBe(false);
    expect(holdsBackNewRuns(net(), `C${"O".repeat(55)}`)).toBe(false);
  });

  it("reads this build's own pin", () => {
    expect(newRunsHoldBack(net())).toBe(false);
    expect(
      newRunsHoldBack(
        net({
          contracts: {
            payment_escrow: V2_ESCROW,
            payment_escrow_v3_xlm:
              "CDLGVMX3U3VPZOWYVPVGBIRYNRETV5W7J5WVXL2BDZSNXQAAVEHHB2NY",
          },
        }),
      ),
    ).toBe(true);
  });
});
