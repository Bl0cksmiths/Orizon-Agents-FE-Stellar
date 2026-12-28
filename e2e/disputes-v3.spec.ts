/**
 * Escrow v3 disputes end to end (S2-31): the receipt's hold states under one
 * countdown, and a dispute the buyer signs in their own wallet — built by the
 * backend, checked in the browser before the wallet opens, held to the hash
 * that was checked, and recorded off the landed call.
 *
 * Everything runs on mocks (e2e/dispute-v3-mocks.ts): the build answers with
 * real XDR from e2e/fixtures/xdr.ts, and the emulated wallet hands it back
 * unchanged (`echoXdr`), as a signature would leave its hash.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";

import { disputeScan } from "./dispute-axe";
import {
  V3_PINS,
  holdIdFor,
  mockDisputeApiV3,
  mockOpenDisputeTx,
  type DisputeV3Calls,
  type MockDisputeApiV3Options,
} from "./dispute-v3-mocks";
import {
  mockApi,
  mockDispute,
  mockDisputeTaskId,
  mockOtherOwnerAddress,
  mockSettlementSteps,
  mockTaskReadToken,
  mockTraceStream,
  mockWallet,
  walletSigns,
} from "./mocks";
import { mockNetwork } from "./plan-fixtures";

const HOUR_S = 60 * 60;
const nowS = () => Math.floor(Date.now() / 1000);
const [briefStep, codeStep] = mockSettlementSteps;
const REASON = "the calculator it built does not compute anything";

async function openTrace(
  page: Page,
  over: Partial<MockDisputeApiV3Options> = {},
): Promise<DisputeV3Calls> {
  await mockTaskReadToken(page);
  await mockWallet(page, { echoXdr: true });
  await mockApi(page);
  await mockNetwork(page);
  await mockTraceStream(page, mockDisputeTaskId);
  const calls = await mockDisputeApiV3(page, {
    settledAtS: nowS() - HOUR_S,
    ...over,
  });
  await page.goto(`/app/trace?task=${mockDisputeTaskId}`);
  await expect(page.getByText("workflow settled")).toBeVisible();
  return calls;
}

const receipt = (page: Page): Locator =>
  page.getByRole("region", { name: "Receipt" });
const stepRow = (page: Page, agent: string): Locator =>
  receipt(page).getByRole("listitem").filter({ hasText: agent });
const dialog = (page: Page): Locator => page.getByRole("dialog");

async function openDialog(page: Page, reason = REASON): Promise<void> {
  await stepRow(page, codeStep.agent_id)
    .getByRole("button", { name: /dispute/i })
    .click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole("textbox", { name: "Your reason" }).fill(reason);
}

/** Every finite CSS transition and animation has run out, so axe measures
 *  the colours a control settles on, not a frame of its change of state. */
async function transitionsDone(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
}

const primary = (page: Page): Locator =>
  dialog(page).getByRole("button", { name: /sign/i });

test.describe("escrow v3 receipt", () => {
  test("shows each step's hold under the one countdown, and passes axe", async ({
    page,
  }) => {
    await openTrace(page, {
      holds: {
        0: {
          hold_state: "released",
          release_tx: "7a".repeat(32),
          paid_out: { stroops: "90000", display: "0.009 XLM" },
        },
      },
    });
    await expect(stepRow(page, briefStep.agent_id)).toContainText(
      "released: 0.009 XLM paid to the operator",
    );
    await expect(stepRow(page, codeStep.agent_id)).toContainText(
      "held in escrow until the window closes",
    );
    await expect(receipt(page)).toContainText(
      "held payouts release to their operators",
    );
    await expect(receipt(page).getByText(/\d+h \d+m left/)).toHaveCount(1);
    expect(await disputeScan(page)).toEqual([]);
  });

  test("shows a decided hold: refunded to the payer, with its transaction", async ({
    page,
  }) => {
    const decided = {
      ...mockDispute(codeStep, {
        openedAtS: nowS() - 1800,
        reason: REASON,
        status: "refunded",
      }),
      escrow_version: 3,
      hold_id_hex: holdIdFor(codeStep.step_index),
      open_tx: mockOpenDisputeTx,
      resolve_tx: "6c".repeat(32),
      refund_bps: 5_000,
      refund: { stroops: "270000", display: "0.027 XLM" },
      paid: { stroops: "270000", display: "0.027 XLM" },
    };
    await openTrace(page, {
      holds: { 1: { hold_state: "resolved", refund_bps: 5_000 } },
      disputes: [decided],
    });
    const row = stepRow(page, codeStep.agent_id);
    await expect(row).toContainText("refunded 0.027 XLM (50%) from escrow");
    await expect(
      row.getByRole("link", {
        name: /view step 2 decision on stellar\.expert/,
      }),
    ).toBeVisible();
    expect(await disputeScan(page)).toEqual([]);
  });

  test("offers no dispute to a wallet that did not pay", async ({ page }) => {
    await openTrace(page, { payer: mockOtherOwnerAddress });
    await expect(
      receipt(page).getByRole("button", { name: /dispute step/i }),
    ).toHaveCount(0);
  });
});

test.describe("escrow v3 dispute, signed in the wallet", () => {
  test("signs one transaction, never a message, and the step turns disputed", async ({
    page,
  }) => {
    const calls = await openTrace(page);
    await openDialog(page);
    await expect(dialog(page)).toContainText("to sign a transaction");
    await primary(page).click();

    await expect(dialog(page)).toContainText("is disputed on Stellar");
    expect(await walletSigns(page)).toEqual({ transactions: 1, messages: 0 });
    expect(calls).toEqual({ builds: 1, submits: 1 });
    await dialog(page).getByRole("button", { name: "Done" }).click();
    await expect(stepRow(page, codeStep.agent_id)).toContainText(
      "disputed: held in escrow while the arbiter decides",
    );
  });

  test("shows the cleaned words, the call and the fee before the wallet opens", async ({
    page,
  }) => {
    await openTrace(page);
    await openDialog(page, "the calculator   does not\n\ncompute");
    await primary(page).click();

    await expect(
      dialog(page).getByText("the calculator does not compute", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(dialog(page)).toContainText(
      `open_dispute on escrow ${V3_PINS.xlm.slice(0, 4)}…${V3_PINS.xlm.slice(-4)} for step 2`,
    );
    await expect(dialog(page)).toContainText(/Network fee\s*[\d.]+ XLM/);
    expect(await walletSigns(page)).toEqual({ transactions: 0, messages: 0 });
    await transitionsDone(page);
    expect(await disputeScan(page)).toEqual([]);

    await expect(primary(page)).toHaveText(/Sign in wallet/);
    await primary(page).click();
    await expect(dialog(page)).toContainText("is disputed on Stellar");
    expect(await walletSigns(page)).toEqual({ transactions: 1, messages: 0 });
  });

  test("refuses a build for another escrow and never opens the wallet", async ({
    page,
  }) => {
    const calls = await openTrace(page, { build: "tampered" });
    await openDialog(page);
    await primary(page).click();

    await expect(dialog(page).getByRole("alert")).toContainText(
      "your wallet was not opened",
    );
    expect(await walletSigns(page)).toEqual({ transactions: 0, messages: 0 });
    expect(calls.submits).toBe(0);
    await transitionsDone(page);
    expect(await disputeScan(page)).toEqual([]);
  });

  test("disputes a run settled on the USDC instance", async ({ page }) => {
    await openTrace(page, { asset: "usdc" });
    await openDialog(page);
    await primary(page).click();
    await expect(dialog(page)).toContainText("is disputed on Stellar");
    expect(await walletSigns(page)).toEqual({ transactions: 1, messages: 0 });
  });

  test("never offers a second signature after a submit whose answer was lost", async ({
    page,
  }) => {
    const calls = await openTrace(page, { submit: "lost" });
    await openDialog(page);
    await primary(page).click();

    await expect(dialog(page).getByRole("alert")).toContainText(
      "Don't sign it again",
    );
    await expect(
      dialog(page).getByRole("button", { name: /sign/i }),
    ).toHaveCount(0);
    expect(await walletSigns(page)).toEqual({ transactions: 1, messages: 0 });
    expect(calls.submits).toBe(1);
  });
});
