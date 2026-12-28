// @vitest-environment jsdom
/**
 * The rating prompt on a v3 receipt step (S2-33): offered to the payer only,
 * and only on a step the backend calls rateable; five keyboard-reachable
 * radios and a "Sign rating" button that waits for a choice; its own polite
 * live region; and the ratings already recorded, with their transactions.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";

import type {
  PrepareOutcome,
  PreparedRating,
  RatingOutcome,
} from "@/lib/ratings";
import type {
  DisputeViewer,
  SettlementStepView,
  SettlementView,
} from "@/lib/types";
import { RatingPrompt } from "./rating-prompt";

const pinnedLedgerV3Id = vi.hoisted(() =>
  vi.fn<(network: string) => string | null>(),
);
vi.mock("@/lib/reputation-v3-address", () => ({ pinnedLedgerV3Id }));

// The flow the prompt loads on click when none is injected.
const lazyFlow = vi.hoisted(() => ({
  prepareRating: vi.fn(),
  signRating: vi.fn(),
}));
vi.mock("@/lib/ratings", () => lazyFlow);

afterEach(() => {
  cleanup();
  pinnedLedgerV3Id.mockReset();
});

const PAYER = "GBPAYER".padEnd(56, "A");
const LEDGER = "CLEDGER".padEnd(56, "L");
const HOLD = "ab".repeat(32);

function step(over: Partial<SettlementStepView> = {}): SettlementStepView {
  return {
    step_index: 1,
    agent_id: "agt_1",
    agent_name: "agent 1",
    price_usdc: 0.01,
    delivered: true,
    creditable_usdc: 0.005,
    output_summary: "wrote the summary",
    hold_id_hex: HOLD,
    hold_state: "released",
    rating: {
      auto: { rating: 82, tx: "tx_auto" },
      buyer: null,
      rateable: true,
    },
    ...over,
  };
}

/** The pinned escrow v3 XLM instance (lib/escrow-v3-address.json). */
const ESCROW_XLM = "CDLGVMX3U3VPZOWYVPVGBIRYNRETV5W7J5WVXL2BDZSNXQAAVEHHB2NY";

const SETTLEMENT = {
  payer: PAYER,
  escrow_version: 3,
  escrow_contract: ESCROW_XLM,
} as SettlementView;

const PREPARED: PreparedRating = {
  xdr: "AAAA",
  hashHex: "00".repeat(32),
  feeStroops: 123_456n,
  rating: 80,
  ledger: LEDGER,
  escrow: "CESCROW".padEnd(56, "E"),
  holdHex: HOLD,
};

function mount(
  over: {
    step?: SettlementStepView;
    viewer?: DisputeViewer;
    settlement?: SettlementView;
    ledgerPin?: string | null;
    disputeOpen?: boolean;
    prepare?: () => Promise<PrepareOutcome>;
    sign?: () => Promise<RatingOutcome>;
  } = {},
) {
  const prepare = vi.fn(
    over.prepare ??
      (async (): Promise<PrepareOutcome> => ({
        kind: "ready",
        prepared: PREPARED,
      })),
  );
  const sign = vi.fn(
    over.sign ??
      (async (): Promise<RatingOutcome> => ({
        stage: "settled",
        result: { hash: "tx_rate", status: "SUCCESS", return_value: null },
        outcome: { ok: true, hash: "tx_rate", message: "Rating recorded." },
      })),
  );
  const onRated = vi.fn();
  pinnedLedgerV3Id.mockReturnValue(
    over.ledgerPin === undefined ? LEDGER : over.ledgerPin,
  );
  render(
    <RatingPrompt
      settlement={over.settlement ?? SETTLEMENT}
      disputeOpen={over.disputeOpen}
      step={over.step ?? step()}
      viewer={over.viewer ?? "payer"}
      signXdr={async (x) => x}
      onRated={onRated}
      prepare={prepare}
      sign={sign}
    />,
  );
  return { prepare, sign, onRated };
}

const status = () => screen.getByRole("status");

async function rate(stars: number) {
  fireEvent.click(screen.getByRole("radio", { name: `${stars} stars` }));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Sign rating" }));
  });
}

describe("RatingPrompt — who is offered it", () => {
  it.each(["other", "anonymous"] as const)(
    "offers no prompt to a viewer who is %s",
    (viewer) => {
      mount({ viewer });
      expect(
        screen.queryByRole("group", { name: "Rate this step" }),
      ).toBeNull();
    },
  );

  it("offers no prompt on a step the backend does not call rateable", () => {
    mount({
      step: step({
        rating: { auto: null, buyer: null, rateable: false },
      }),
    });
    expect(screen.queryByRole("group", { name: "Rate this step" })).toBeNull();
  });

  // Every click would end in "not available": the ledger is deployed later,
  // and its pin stays null until then.
  it("offers no prompt while this build pins no ledger v3", () => {
    mount({ ledgerPin: null });
    expect(screen.queryByRole("group", { name: "Rate this step" })).toBeNull();
    expect(screen.getByText(/Orizon's automatic rating: 82\/100/)).toBeTruthy();
  });

  it("offers no prompt on a run settled on an escrow this build does not pin", () => {
    mount({
      settlement: { ...SETTLEMENT, escrow_contract: LEDGER },
    });
    expect(screen.queryByRole("group", { name: "Rate this step" })).toBeNull();
  });

  // The dispute record can be ahead of the hold read beside it.
  it("offers no prompt while a dispute on the step is open or resolving", () => {
    mount({ disputeOpen: true });
    expect(screen.queryByRole("group", { name: "Rate this step" })).toBeNull();
  });

  // The ledger refuses a buyer rating on a disputed hold (OD-S32-C); the
  // prompt never offers one, whatever a stale verdict says.
  it("offers no prompt while the hold is disputed", () => {
    mount({ step: step({ hold_state: "disputed" }) });
    expect(screen.queryByRole("group", { name: "Rate this step" })).toBeNull();
  });

  it("renders nothing for a step with no ledger v3 ratings", () => {
    mount({ step: step({ rating: undefined }) });
    expect(screen.queryByText(/rating/i)).toBeNull();
  });
});

describe("RatingPrompt — choosing and signing", () => {
  it("lists five keyboard-reachable stars and says what the signature means", () => {
    mount();
    const group = screen.getByRole("group", { name: "Rate this step" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-label") ?? "")).toEqual([
      "1 star",
      "2 stars",
      "3 stars",
      "4 stars",
      "5 stars",
    ]);
    // Native radios: one tab stop, arrows between them.
    for (const radio of radios) expect(radio.tagName).toBe("INPUT");
    expect(
      screen.getByText(/It counts only because you paid for this step/),
    ).toBeTruthy();
  });

  it("keeps Sign rating disabled until a choice is made", () => {
    mount();
    const button = screen.getByRole("button", { name: "Sign rating" });
    expect(button).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("radio", { name: "4 stars" }));
    expect(button).toHaveProperty("disabled", false);
  });

  it("prepares the chosen stars, shows the decoded call and fee, then signs", async () => {
    const { prepare, sign, onRated } = mount();
    await rate(4);
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ stars: 4 }));
    expect(sign).toHaveBeenCalledWith(
      PREPARED,
      expect.any(Function),
      expect.any(Object),
    );
    expect(status().textContent).toMatch(/You rated this step 4 of 5/);
    expect(onRated).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("link", { name: /this rating's transaction/ }),
    ).toHaveProperty("href", expect.stringContaining("/tx/tx_rate"));
  });

  it("announces the decoded call and the fee while the wallet is open", async () => {
    let release: (o: RatingOutcome) => void = () => {};
    mount({
      sign: () =>
        new Promise<RatingOutcome>((resolve) => {
          release = resolve;
        }),
    });
    await rate(4);
    expect(status().textContent).toMatch(
      /Check your wallet: rate step 2 4 of 5 \(80\/100\) on ledger CLEDGER…LLLL/,
    );
    expect(status().textContent).toMatch(/network fee 0\.0123456 XLM/);
    await act(async () => release({ stage: "rejected" }));
  });

  it("stays neutral when the buyer declines in the wallet", async () => {
    const { onRated } = mount({ sign: async () => ({ stage: "rejected" }) });
    await rate(3);
    expect(status().textContent).toMatch(/declined in your wallet/);
    expect(screen.getByRole("button", { name: "Sign rating" })).toHaveProperty(
      "disabled",
      false,
    );
    expect(onRated).not.toHaveBeenCalled();
  });

  it("never opens the wallet for a refused build", async () => {
    const { sign } = mount({
      prepare: async () => ({
        kind: "refused",
        code: "wrong_build",
        message: "The rating the server built is not the one you chose.",
      }),
    });
    await rate(5);
    expect(sign).not.toHaveBeenCalled();
    expect(status().textContent).toMatch(/not the one you chose/);
  });

  it("words a ledger refusal with its transaction", async () => {
    mount({
      sign: async () => ({
        stage: "settled",
        result: { hash: "tx_failed", status: "FAILED", return_value: null },
        outcome: {
          ok: false,
          hash: "tx_failed",
          message: "This step was fully refunded, so there is nothing to rate.",
        },
      }),
    });
    await rate(2);
    expect(status().textContent).toMatch(/fully refunded/);
    expect(
      screen.getByRole("link", { name: /this rating's transaction/ }),
    ).toHaveProperty("href", expect.stringContaining("/tx/tx_failed"));
  });

  it("says a lost submit may have landed, and does not retry by itself", async () => {
    const { sign, onRated } = mount({
      sign: async () => ({
        stage: "submit_error",
        error: {
          kind: "unknown",
          title: "Network",
          detail: "dropped",
          raw: "",
        },
      }),
    });
    await rate(4);
    expect(status().textContent).toMatch(/may have landed/);
    expect(sign).toHaveBeenCalledTimes(1);
    expect(onRated).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Sign rating" })).toBeNull();
  });
});

describe("RatingPrompt — the flow it loads", () => {
  it("loads the signing flow only when the buyer clicks", async () => {
    lazyFlow.prepareRating.mockResolvedValue({
      kind: "refused",
      code: "ratings_unavailable",
      message: "Ratings are not available for this step yet.",
    });
    pinnedLedgerV3Id.mockReturnValue(LEDGER);
    render(
      <RatingPrompt
        settlement={SETTLEMENT}
        step={step()}
        viewer="payer"
        signXdr={async (x) => x}
        onRated={() => {}}
      />,
    );
    expect(lazyFlow.prepareRating).not.toHaveBeenCalled();
    await rate(4);
    expect(lazyFlow.prepareRating).toHaveBeenCalledWith(
      expect.objectContaining({ stars: 4, payer: PAYER, network: "testnet" }),
    );
    expect(lazyFlow.signRating).not.toHaveBeenCalled();
    expect(status().textContent).toMatch(/not available/);
  });
});

describe("RatingPrompt — recorded ratings", () => {
  it("shows Orizon's automatic rating with its transaction to anyone", () => {
    mount({ viewer: "other" });
    expect(screen.getByText(/Orizon's automatic rating: 82\/100/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /automatic rating transaction/ }),
    ).toHaveProperty("href", expect.stringContaining("/tx/tx_auto"));
  });

  it("shows the payer their own rating in stars, and no prompt", () => {
    mount({
      step: step({
        rating: {
          auto: null,
          buyer: { rating: 80, tx: "tx_buyer" },
          rateable: false,
        },
      }),
    });
    expect(screen.getByText("4 of 5 stars")).toBeTruthy();
    expect(screen.getByText(/You rated/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Rate this step" })).toBeNull();
  });

  it("names the buyer's rating as theirs to anyone else", () => {
    mount({
      viewer: "anonymous",
      step: step({
        rating: { auto: null, buyer: { rating: 60 }, rateable: false },
      }),
    });
    expect(screen.getByText(/The buyer rated/)).toBeTruthy();
    expect(screen.getByText("3 of 5 stars")).toBeTruthy();
  });
});
