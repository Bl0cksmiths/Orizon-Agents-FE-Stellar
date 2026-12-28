/**
 * The ratings on an escrow v3 receipt (S2-33), drawn from a MOCKED backend
 * and judged by the same axe scan as the dispute receipt.
 *
 * Ledger v3 is deployed later by the owner, so this build pins no ledger v3
 * id yet (lib/reputation-v3-address.json is null). Until it does, the
 * receipt draws the ratings already recorded and offers the buyer no prompt:
 * every signature would be refused as "not available". The signed path is
 * proven in lib/ratings.test.ts and rating-prompt.test.tsx against decodable
 * fixtures; its browser spec lands with the pin, as the escrow v2 specs did.
 */
import { test, expect, type Page } from "@playwright/test";
import ledgerPins from "../lib/reputation-v3-address.json";
import escrowV3Pins from "../lib/escrow-v3-address.json";
import type { SettlementStepView, SettlementView } from "../lib/types";
import { disputeScan } from "./dispute-axe";
import {
  mockApi,
  mockDisputeApi,
  mockDisputeTaskId,
  mockSettlementSteps,
  mockSettlementView,
  mockTaskReadToken,
  mockTraceStream,
  mockWallet,
} from "./mocks";
import { mockNetwork, mockTestnetNetwork } from "./plan-fixtures";

const HOUR_S = 60 * 60;
const nowS = () => Math.floor(Date.now() / 1000);
const receipt = (page: Page) => page.getByRole("region", { name: "Receipt" });

const ledgerPinned = ledgerPins.testnet !== null;
const ESCROW_XLM = escrowV3Pins.testnet?.xlm ?? null;

/** A v3 settlement a day old: both delivered steps released to their
 *  operators, rated by Orizon; code.gen rated by its buyer too. */
function v3Settlement(): SettlementView {
  const settledAtS = nowS() - 25 * HOUR_S;
  const steps: SettlementStepView[] = mockSettlementSteps.map((step, i) =>
    step.delivered
      ? {
          ...step,
          paid_usdc: step.price_usdc,
          hold_id_hex: `${"ab".repeat(31)}0${i}`,
          hold_state: "released",
          release_after: settledAtS + 24 * HOUR_S,
          release_tx: `${"e".repeat(63)}${i}`,
          rating: {
            auto: { rating: 82, tx: `${"f".repeat(63)}${i}` },
            buyer: i === 1 ? { rating: 80, tx: `${"d".repeat(63)}${i}` } : null,
            rateable: i !== 1,
          },
        }
      : step,
  );
  return {
    ...mockSettlementView({ settledAtS }),
    steps,
    policy: {
      credited_fraction: null,
      funded_by: "escrow",
      adjudicated_by: "arbiter",
      max_refund_bps: 10_000,
    },
    escrow_version: 3,
    escrow_contract: ESCROW_XLM,
  };
}

async function openTrace(page: Page) {
  await mockTaskReadToken(page);
  await mockWallet(page);
  await mockApi(page);
  await mockNetwork(page, mockTestnetNetwork);
  await mockTraceStream(page, mockDisputeTaskId);
  await mockDisputeApi(page, {
    settlement: v3Settlement(),
    settlementState: "settled",
  });
  await page.goto(`/app/trace?task=${mockDisputeTaskId}`);
  await expect(receipt(page)).toBeVisible();
}

test.describe("ledger v3 ratings on the receipt", () => {
  test("shows each step's recorded ratings with their transactions", async ({
    page,
  }) => {
    await openTrace(page);
    const code = receipt(page)
      .getByRole("listitem")
      .filter({ hasText: "code.gen" });
    await expect(code).toContainText("Orizon's automatic rating: 82/100");
    await expect(code).toContainText("4 of 5 stars");
    await expect(
      code.getByRole("link", { name: /automatic rating transaction/ }),
    ).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/testnet/tx/${"f".repeat(63)}1`,
    );
    // An undelivered step was never paid, so it holds no rating.
    const ocr = receipt(page)
      .getByRole("listitem")
      .filter({ hasText: "vision.ocr" });
    await expect(ocr).not.toContainText("rating");
    expect(await disputeScan(page)).toEqual([]);
  });

  test("offers no prompt while this build pins no ledger v3", async ({
    page,
  }) => {
    test.skip(ledgerPinned, "ledger v3 is pinned: the prompt is offered");
    await openTrace(page);
    await expect(receipt(page)).toContainText(
      "Orizon's automatic rating: 82/100",
    );
    await expect(
      receipt(page).getByRole("group", { name: "Rate this step" }),
    ).toHaveCount(0);
    await expect(
      receipt(page).getByRole("button", { name: "Sign rating" }),
    ).toHaveCount(0);
  });

  for (const width of [1440, 360]) {
    test(`fits the ratings on the receipt at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openTrace(page);
      const code = receipt(page)
        .getByRole("listitem")
        .filter({ hasText: "code.gen" });
      await expect(code).toContainText("Orizon's automatic rating");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
    });
  }
});
