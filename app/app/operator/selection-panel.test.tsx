// @vitest-environment jsdom
/**
 * Unit tests for SelectionPanel, how the planner treated one operator's agent.
 *
 * Like the settlement panel's suite, these pin what it must not say: a zero
 * for a lookup that failed, an error for a backend that simply predates the
 * route, a verdict for an agent no plan has considered yet, and the reason
 * text or plan ids the operator route never carries.
 *
 * Assertions are plain DOM checks — this repo does not install jest-dom.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { AgentSelectionSummary } from "@/lib/types";

// Hoisted: the vi.mock factory runs before module-scope consts exist.
const { getAgentSelection } = vi.hoisted(() => ({
  getAgentSelection: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ getAgentSelection }));

import { SelectionPanel } from "./selection-panel";

const AGENT = "weather_bot";

/** A rejection useFetch will NOT retry on its own, so assertions do not race
 *  a backoff timer. */
const HARD_FAILURE = "malformed response from /agents/{id}/selection";

function summary(
  over: Partial<AgentSelectionSummary> = {},
): AgentSelectionSummary {
  return {
    agent_id: AGENT,
    window_days: 30,
    shortlisted: 5,
    chosen: 2,
    not_chosen: 3,
    excluded: 4,
    not_chosen_reasons: { outscored: 2, fit: 1 },
    exclusion_reasons: { not_shortlisted: 3, solar_flare: 1 },
    ...over,
  };
}

const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

/** A StatTile's figure, by its label. */
function tile(label: string): string {
  const wrapper = screen.getByText(label, { exact: true }).parentElement;
  return wrapper?.children[1]?.textContent?.trim() ?? "";
}

afterEach(() => {
  cleanup();
  getAgentSelection.mockReset();
});

describe("SelectionPanel — before an answer", () => {
  it("announces the read and shows no figure while it is in flight", () => {
    getAgentSelection.mockReturnValue(new Promise(() => {}));
    render(<SelectionPanel agentId={AGENT} />);
    expect(screen.getByRole("status").textContent).toContain(
      `Reading selection history for ${AGENT}`,
    );
    expect(screen.queryByText("chosen", { exact: true })).toBeNull();
  });

  it("asks for this agent's own summary", () => {
    getAgentSelection.mockReturnValue(new Promise(() => {}));
    render(<SelectionPanel agentId="team/agent one" />);
    expect(getAgentSelection).toHaveBeenCalledWith(
      "team/agent one",
      expect.any(AbortSignal),
    );
  });
});

describe("SelectionPanel — when there is nothing to count", () => {
  it("renders a failed lookup as a failure, never as a zero, with a retry", async () => {
    getAgentSelection.mockRejectedValue(new Error(HARD_FAILURE));
    render(<SelectionPanel agentId={AGENT} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      `Selection history could not be loaded for ${AGENT}`,
    );
    expect(alert.textContent).toContain("not a zero");
    expect(screen.queryByText("chosen", { exact: true })).toBeNull();

    getAgentSelection.mockResolvedValue(summary());
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("chosen", { exact: true })).toBeTruthy();
  });

  // A backend predating the route answers 404, which the api folds to null.
  it("says a backend without the route has no history, not an error", async () => {
    getAgentSelection.mockResolvedValue(null);
    render(<SelectionPanel agentId={AGENT} />);
    expect(
      await screen.findByText(/Selection history is not available/),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // OD-3: an agent that is not routable is never a candidate, so its zero is
  // not "nobody needed it" — the checklist on the card says which it is.
  it("points an agent no plan considered at the onboarding checklist", async () => {
    getAgentSelection.mockResolvedValue(
      summary({
        shortlisted: 0,
        chosen: 0,
        not_chosen: 0,
        excluded: 0,
        not_chosen_reasons: {},
        exclusion_reasons: {},
      }),
    );
    render(<SelectionPanel agentId={AGENT} />);
    await screen.findByText(/No plan in the last 30 days considered/);
    expect(text()).toContain(
      "Either no buyer's request has needed one of its roles yet, or it was not ready to be routed when one did. The onboarding checklist at the top of this card shows whether it is ready, and which step is still open.",
    );
    expect(screen.queryByText("chosen", { exact: true })).toBeNull();
  });
});

describe("SelectionPanel — the counts and their reasons", () => {
  it("states the four counts over the window", async () => {
    getAgentSelection.mockResolvedValue(summary());
    render(<SelectionPanel agentId={AGENT} />);
    await screen.findByText("chosen", { exact: true });
    expect(tile("shortlisted")).toBe("5");
    expect(tile("chosen")).toBe("2");
    expect(tile("not chosen")).toBe("3");
    expect(tile("left off the shortlist")).toBe("4");
    expect(text()).toContain("in the last 30 days");
  });

  it("explains each reason in words, most common first", async () => {
    getAgentSelection.mockResolvedValue(summary());
    render(<SelectionPanel agentId={AGENT} />);
    const chosen = await screen.findByRole("list", {
      name: "Why it was not chosen",
    });
    expect(
      [...chosen.querySelectorAll("li")].map((li) => li.textContent),
    ).toEqual([
      "2×Another shortlisted agent had a higher measured score.",
      "1×The planner judged another shortlisted agent a closer fit for the request.",
    ]);
    const left = screen.getByRole("list", {
      name: "Why it was left off the shortlist",
    });
    expect(left.querySelectorAll("li")[0].textContent).toBe(
      "3×It passed every check but ranked below the agents that filled the shortlist.",
    );
  });

  it("shows a code it has no wording for as the code itself, neutrally", async () => {
    getAgentSelection.mockResolvedValue(summary());
    render(<SelectionPanel agentId={AGENT} />);
    const left = await screen.findByRole("list", {
      name: "Why it was left off the shortlist",
    });
    expect(left.querySelectorAll("li")[1].textContent).toBe(
      "1×Left out for a reason this dashboard has no wording for yet: solar_flare",
    );
  });

  it("lists no reasons a backend did not send", async () => {
    getAgentSelection.mockResolvedValue(
      summary({ not_chosen_reasons: null, exclusion_reasons: undefined }),
    );
    render(<SelectionPanel agentId={AGENT} />);
    await screen.findByText("chosen", { exact: true });
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says it carries counts and codes, never the buyers' requests", async () => {
    getAgentSelection.mockResolvedValue(summary());
    render(<SelectionPanel agentId={AGENT} />);
    await screen.findByText("chosen", { exact: true });
    expect(text()).toContain(
      "Counts and reason codes only: the requests behind them stay with the buyers who made them.",
    );
  });
});
