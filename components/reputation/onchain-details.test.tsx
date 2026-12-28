// @vitest-environment jsdom
/**
 * The ledger card on /app/reputation names both ledgers a score is read from:
 * v2, the legacy history, and v3, which takes a rating only against an escrow
 * receipt (S2-33). v3's id is the backend's report, held against the build's
 * pin; while neither names one the card says v3 is not deployed, and never
 * shows a guessed id.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

import type { ReputationParams } from "@/lib/types";

const pinnedLedgerV3Id = vi.hoisted(() =>
  vi.fn<(network: string) => string | null>(() => null),
);
vi.mock("@/lib/reputation-v3-address", () => ({ pinnedLedgerV3Id }));

const LEGACY = "CDCSOBEVZUPQZV5GV4D6KYHZCLNGW2KXY74RUHSZ3EZUXF34DPW422ZT";
const V3 = `C${"V".repeat(55)}`;
const OTHER_V3 = `C${"W".repeat(55)}`;

const PARAMS: ReputationParams = {
  enabled: true,
  prior_bps: 7000,
  prior_weight_usdc: 12,
  floor_bps: 5500,
  max_rating_weight_usdc: 100,
  read_ttl_seconds: 15,
  wilson_z: 1,
  epoch_seconds: 604_800,
  decay_bps_per_epoch: 9_250,
  max_decay_epochs: 96,
  contract_id: LEGACY,
  network: "testnet",
};

/** The card, loaded with `pin` as this build's ledger v3 pin. */
async function card(
  pin: string | null,
  props: { ledgerV3?: string | null; params?: ReputationParams | null } = {},
) {
  pinnedLedgerV3Id.mockReturnValue(pin);
  vi.resetModules();
  const { OnchainDetails } = await import("./onchain-details");
  render(
    <OnchainDetails
      params={props.params === undefined ? PARAMS : props.params}
      asset="native"
      ledgerV3={props.ledgerV3}
    />,
  );
}

/** The row that names one ledger, by its label. */
const row = (label: RegExp) => {
  const item = screen.getByText(label).closest("li");
  if (!item) throw new Error(`no row for ${label}`);
  return within(item);
};

afterEach(() => {
  cleanup();
  pinnedLedgerV3Id.mockReset();
});

describe("OnchainDetails — both reputation ledgers", () => {
  it("names the legacy ledger as v2's history, with the backend's id", async () => {
    await card(null);
    const v2 = row(/v2 · legacy history/);
    expect(v2.getByLabelText(LEGACY)).toBeTruthy();
    expect(
      v2.getByRole("link", { name: /view v2 on stellar\.expert/ }),
    ).toHaveProperty(
      "href",
      `https://stellar.expert/explorer/testnet/contract/${LEGACY}`,
    );
    expect(v2.queryByText("unverified")).toBeNull();
  });

  it("says v3 is not deployed while neither the backend nor the build names it", async () => {
    await card(null);
    const v3 = row(/v3 · receipt-bound/);
    expect(v3.getByText("not deployed yet")).toBeTruthy();
    expect(v3.queryByRole("link")).toBeNull();
    expect(screen.getByText(/Every score is read from v2/)).toBeTruthy();
  });

  it("links the v3 ledger the backend reports and says scores add both", async () => {
    await card(V3, { ledgerV3: V3 });
    const v3 = row(/v3 · receipt-bound/);
    expect(v3.getByLabelText(V3)).toBeTruthy();
    expect(
      v3.getByRole("link", { name: /view v3 on stellar\.expert/ }),
    ).toHaveProperty(
      "href",
      `https://stellar.expert/explorer/testnet/contract/${V3}`,
    );
    expect(v3.queryByText("unverified")).toBeNull();
    expect(
      screen.getByText(/Scores add the decayed evidence of both ledgers/),
    ).toBeTruthy();
  });

  it("reads a reported v3 ledger as verified before this build pins one", async () => {
    await card(null, { ledgerV3: V3 });
    const v3 = row(/v3 · receipt-bound/);
    expect(v3.getByLabelText(V3)).toBeTruthy();
    expect(v3.queryByText("unverified")).toBeNull();
  });

  it("marks the build's pin unverified until the backend reports it", async () => {
    await card(V3);
    const v3 = row(/v3 · receipt-bound/);
    expect(
      v3.getByLabelText(
        `${V3}, this build's pin, not confirmed by the backend`,
      ),
    ).toBeTruthy();
    expect(v3.getByText("unverified")).toBeTruthy();
    expect(screen.getByText(/not yet reported by the backend/)).toBeTruthy();
  });

  // The receipt refuses to ask for a signature on a ledger it does not pin,
  // so the card must not show the two as one.
  it("flags a reported v3 ledger that differs from the build's pin", async () => {
    await card(V3, { ledgerV3: OTHER_V3 });
    const v3 = row(/v3 · receipt-bound/);
    expect(
      v3.getByLabelText(`${OTHER_V3}, differs from this build's pin ${V3}`),
    ).toBeTruthy();
    expect(v3.getByText("differs from build")).toBeTruthy();
    expect(
      screen.getByText(/no receipt will ask a wallet to sign a rating/),
    ).toBeTruthy();
  });

  it("keeps the legacy fallback unverified while params are missing", async () => {
    await card(null, { params: null });
    const v2 = row(/v2 · legacy history/);
    expect(v2.getByText("unverified")).toBeTruthy();
    expect(
      screen.getByText(/v2 contract id not confirmed by the backend/),
    ).toBeTruthy();
  });

  it("documents v3's receipt-bound writes and its error codes", async () => {
    await card(null);
    for (const method of ["submit_for_receipt", "rate", "record_dispute"]) {
      expect(screen.getByRole("rowheader", { name: method })).toBeTruthy();
    }
    for (const code of [
      "NotAllowed = 20 (v3)",
      "ReceiptMismatch = 21 (v3)",
      "NotSettled = 22 (v3)",
    ]) {
      expect(screen.getByText(code)).toBeTruthy();
    }
    expect(screen.getByText("Replay = 7")).toBeTruthy();
  });
});
