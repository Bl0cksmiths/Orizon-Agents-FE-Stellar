// @vitest-environment jsdom
/**
 * HoldStateLine: one escrow v3 step's hold in one line, with no clock and no
 * action of its own (D-11).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { HoldView } from "@/lib/disputes";
import type { DisputeViewer } from "@/lib/types";

import { HoldStateLine, formatBps } from "./hold-state";

afterEach(cleanup);

const TX = "d".repeat(64);
const XLM = (display: string) => ({ stroops: "1", display });

function line(hold: HoldView, viewer: DisputeViewer = "payer") {
  return render(<HoldStateLine hold={hold} viewer={viewer} stepNumber={2} />)
    .container;
}

describe("HoldStateLine", () => {
  it("says nothing for a step with no hold", () => {
    expect(line({ kind: "not_held" }).textContent).toBe("");
  });

  it.each<[HoldView, string]>([
    [
      { kind: "held", releaseAtMs: 1, remainingMs: 1, canDispute: true },
      "held in escrow until the window closes",
    ],
    [
      { kind: "release_due", releaseAtMs: 1 },
      "release due: paying the operator",
    ],
    [
      { kind: "released", tx: TX, paid: XLM("0.01 XLM") },
      "released: 0.01 XLM paid to the operator",
    ],
    [{ kind: "released", tx: null, paid: null }, "released to the operator"],
    [
      { kind: "disputed", dispute: null, tx: TX },
      "disputed: held in escrow while the arbiter decides",
    ],
    [
      { kind: "resolving", dispute: null },
      "decision being recorded on Stellar",
    ],
    [
      {
        kind: "refunded",
        dispute: null,
        refundBps: 2_500,
        refund: XLM("0.0025 XLM"),
        paid: XLM("0.0075 XLM"),
        tx: TX,
      },
      "refunded 0.0025 XLM (25%) from escrow to you",
    ],
    [
      { kind: "rejected", dispute: null, paid: XLM("0.01 XLM"), tx: TX },
      "dispute rejected: 0.01 XLM paid to the operator",
    ],
    [{ kind: "unknown" }, "hold state not readable"],
  ])("names the %o state", (hold, text) => {
    expect(line(hold).textContent).toContain(text);
  });

  it("never counts down and never offers an action", () => {
    const c = line({
      kind: "held",
      releaseAtMs: 1,
      remainingMs: 3_600_000,
      canDispute: true,
    });
    expect(c.textContent).not.toMatch(/\d+h|\d+m/);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("tells a refund to the payer as theirs, and to anyone else as a fact", () => {
    const hold: HoldView = {
      kind: "refunded",
      dispute: null,
      refundBps: null,
      refund: null,
      paid: null,
      tx: null,
    };
    expect(line(hold, "payer").textContent).toBe("refunded from escrow to you");
    cleanup();
    expect(line(hold, "other").textContent).toBe("refunded from escrow");
  });

  it("explains a rejected dispute to the payer alone", () => {
    const hold: HoldView = {
      kind: "rejected",
      dispute: null,
      paid: null,
      tx: null,
    };
    expect(line(hold, "payer").textContent).toContain(
      "did not uphold your dispute",
    );
    cleanup();
    expect(line(hold, "other").textContent).not.toContain("your dispute");
  });

  it("links the transaction that put the payout where it is", () => {
    line({ kind: "disputed", dispute: null, tx: TX });
    const link = screen.getByRole("link", {
      name: /view step 2 dispute on stellar\.expert/,
    });
    expect(link.getAttribute("href")).toContain(TX);
  });

  it("formats basis points as a percentage", () => {
    expect(formatBps(10_000)).toBe("100%");
    expect(formatBps(3_333)).toBe("33.33%");
    expect(formatBps(50)).toBe("0.5%");
  });
});
