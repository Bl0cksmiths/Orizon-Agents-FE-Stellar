// @vitest-environment jsdom
/**
 * DisputeSection's one escrow v2 duty: a receipt whose settlement FAILED
 * offers the reclaim — but only to the session that signed the
 * authorization, which is the only place its id is held. The panel and its
 * hooks are stubbed; they have suites of their own.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import type { DisputePanelView } from "@/lib/types";

const { panel } = vi.hoisted(() => ({
  panel: { view: { kind: "hidden" } as DisputePanelView },
}));
vi.mock("@/lib/use-dispute-panel", () => ({
  useDisputePanel: () => ({
    view: panel.view,
    loading: false,
    error: null,
    outage: null,
    outageGaveUp: false,
    refresh: vi.fn(),
    offsetMs: 0,
    adopt: vi.fn(),
    expectSentDispute: vi.fn(),
  }),
}));
vi.mock("@/lib/use-reason-unlock", () => ({
  useReasonUnlock: () => ({
    status: { kind: "idle" },
    unavailable: true,
    unlock: vi.fn(),
  }),
}));
vi.mock("@/lib/wallet", () => ({
  useWallet: () => ({
    connected: false,
    address: null,
    connect: vi.fn(),
    signXdr: vi.fn(),
    refreshBalance: vi.fn(),
  }),
}));

import { rememberHeldAuthorization } from "@/lib/held-authorizations";
import { DisputeSection } from "./dispute-section";

const HELD = {
  authIdHex: "0123456789abcdef0123456789abcdef",
  payer: "GBPAYER".padEnd(56, "A"),
  expiresAt: 1_700_000_000,
};
const reclaimHeading = () =>
  screen.queryByRole("heading", { name: "Reclaim your funds" });

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe("DisputeSection — reclaim after a failed settlement", () => {
  it("offers it when the settlement failed and this session signed", async () => {
    rememberHeldAuthorization("task_1", HELD);
    panel.view = {
      kind: "not_settled",
      running: false,
      settlementState: "failed",
    };
    render(
      <DisputeSection
        taskId="task_1"
        workflowDone
        demo={false}
        escrowGeneration="v2"
      />,
    );
    expect(
      await screen.findByRole("heading", { name: "Reclaim your funds" }),
    ).toBeTruthy();
    expect(document.body.textContent).toContain(HELD.payer);
  });

  it("offers nothing when this session did not sign the authorization", () => {
    panel.view = {
      kind: "not_settled",
      running: false,
      settlementState: "failed",
    };
    render(
      <DisputeSection
        taskId="task_1"
        workflowDone
        demo={false}
        escrowGeneration="v2"
      />,
    );
    expect(reclaimHeading()).toBeNull();
  });

  // v1 took no custody: a failed settlement left nothing in escrow. And
  // while the escrow is unknown, nothing is offered either.
  it.each(["v1", "unknown"] as const)(
    "offers nothing when the escrow is %s, even to the session that signed",
    async (generation) => {
      rememberHeldAuthorization("task_1", HELD);
      panel.view = {
        kind: "not_settled",
        running: false,
        settlementState: "failed",
      };
      render(
        <DisputeSection
          taskId="task_1"
          workflowDone
          demo={false}
          escrowGeneration={generation}
        />,
      );
      // Past the effect that reads the session's authorization.
      await screen.findByRole("status");
      expect(reclaimHeading()).toBeNull();
      expect(screen.queryByRole("button", { name: /reclaim/i })).toBeNull();
    },
  );

  it.each(["released", "unconfirmed", "skipped", null] as const)(
    "offers nothing when the settlement state is %s",
    (state) => {
      rememberHeldAuthorization("task_1", HELD);
      panel.view = {
        kind: "not_settled",
        running: false,
        settlementState: state,
      };
      render(
        <DisputeSection
          taskId="task_1"
          workflowDone
          demo={false}
          escrowGeneration="v2"
        />,
      );
      expect(reclaimHeading()).toBeNull();
    },
  );
});

// ── ledger v3 ratings (S2-33) ─────────────────────────────────

const pinnedLedgerV3Id = vi.hoisted(() =>
  vi.fn<(network: string) => string | null>(),
);
vi.mock("@/lib/reputation-v3-address", () => ({ pinnedLedgerV3Id }));

describe("DisputeSection — the rating prompt", () => {
  const rateable: DisputePanelView = {
    kind: "settled",
    viewer: "payer",
    window: { open: false, closesAtMs: 1_790_086_400_000, remainingMs: 0 },
    jobIdHex: "c".repeat(64),
    payer: HELD.payer,
    settledAtMs: 1_790_000_000_000,
    settledUsdc: 0.01,
    chargeTx: null,
    proofTx: null,
    policy: {
      credited_fraction: null,
      funded_by: "escrow",
      adjudicated_by: "arbiter",
      max_refund_bps: 10_000,
    },
    steps: [
      {
        step: {
          step_index: 0,
          agent_id: "agt_0",
          agent_name: "agent 0",
          price_usdc: 0.01,
          delivered: true,
          creditable_usdc: 0.005,
          output_summary: null,
          hold_id_hex: "cd".repeat(32),
          hold_state: "released",
          rating: { auto: null, buyer: null, rateable: true },
        },
        state: { kind: "window_closed" },
      },
    ],
    reasonsWithheld: false,
    escrowVersion: 3,
    // The pinned escrow v3 XLM instance (lib/escrow-v3-address.json).
    escrowContract: "CDLGVMX3U3VPZOWYVPVGBIRYNRETV5W7J5WVXL2BDZSNXQAAVEHHB2NY",
  };
  const prompt = () => screen.queryByRole("group", { name: "Rate this step" });

  afterEach(() => pinnedLedgerV3Id.mockReset());

  it("offers the payer a rating on a v3 receipt, signed by their wallet", async () => {
    pinnedLedgerV3Id.mockReturnValue(`C${"L".repeat(55)}`);
    panel.view = rateable;
    render(
      <DisputeSection
        taskId="task_1"
        workflowDone
        demo={false}
        escrowGeneration="v2"
      />,
    );
    expect(
      await screen.findByRole("group", { name: "Rate this step" }),
    ).toBeTruthy();
  });

  it("offers none on the demo's receipt", () => {
    pinnedLedgerV3Id.mockReturnValue(`C${"L".repeat(55)}`);
    panel.view = rateable;
    render(
      <DisputeSection
        taskId="task_1"
        workflowDone
        demo
        escrowGeneration="v2"
      />,
    );
    expect(prompt()).toBeNull();
  });
});
