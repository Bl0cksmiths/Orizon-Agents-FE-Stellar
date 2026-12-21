// @vitest-environment jsdom
/**
 * Unit tests for WhyThisAgent, the plan card's "why this agent" disclosure.
 *
 * Written against what it claims and when. The claims that matter most are
 * the ones it must not make: a disclosure on a plan whose backend sent no
 * selection, a "not eligible" over agents that were eligible and merely
 * ranked past the cut, and a number for an agent with no score yet.
 *
 * The accessibility scan of the open disclosure is in e2e/a11y.spec.ts: this
 * repo runs axe in Playwright only.
 *
 * Assertions are plain DOM checks — this repo does not install jest-dom.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { PlanStep } from "@/lib/types";
import { WhyThisAgent } from "./why-this-agent";

afterEach(cleanup);

function candidate(over: Record<string, unknown> = {}) {
  return {
    agent_id: "agt_01h8",
    agent_name: "copywrite.v3",
    admission: "built_in",
    score: 7240,
    lower_bound: 6100,
    metrics: {
      delivered: 38,
      counted_failures: 2,
      delivered_bps: 9500,
      p90_ms: 3100,
      settled_jobs: 31,
      dispute_ub_bps: 420,
      verdict: "fresh",
    },
    eligible: true,
    exclusion: null,
    shortlisted: true,
    chosen: false,
    executor: "built_in",
    ...over,
  };
}

const out = (agent_id: string, exclusion: string, eligible = false) =>
  candidate({
    agent_id,
    agent_name: null,
    shortlisted: false,
    eligible,
    exclusion,
  });

function step(selection?: Record<string, unknown>): PlanStep {
  return {
    agent_id: "agt_01h8",
    agent_name: "copywrite.v3",
    rationale: "writes the launch copy",
    price_stroops: 1_000_000,
    est_eta_seconds: 3,
    ...(selection === undefined
      ? {}
      : {
          role: "copy",
          selection: {
            role: "copy",
            reason: "strongest delivery record for short launch copy",
            path: "planner",
            candidates: [
              candidate({ chosen: true }),
              candidate({
                agent_id: "weather_bot",
                agent_name: "Weather Bot",
                admission: "admitted",
                executor: "external",
                score: 6810,
              }),
            ],
            excluded_more: 0,
            ...selection,
          } as unknown as PlanStep["selection"],
        }),
  };
}

const toggle = () => screen.getByRole("button", { name: /why this agent/i });
const open = () => fireEvent.click(toggle());

describe("WhyThisAgent — when it renders at all", () => {
  it("renders nothing for a backend that sends no selection", () => {
    const { container } = render(<WhyThisAgent step={step()} index={0} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders nothing for a selection it cannot trust", () => {
    const { container } = render(
      <WhyThisAgent step={step({ candidates: [{ score: 1 }] })} index={0} />,
    );
    expect(container.innerHTML).toBe("");
  });
});

describe("WhyThisAgent — the disclosure", () => {
  it("starts closed, names its step and controls its panel", () => {
    render(<WhyThisAgent step={step({})} index={2} />);
    const button = toggle();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.textContent).toContain("for step 3");
    const panel = document.getElementById(
      button.getAttribute("aria-controls") ?? "",
    );
    expect(panel).not.toBeNull();
    expect(panel?.hidden).toBe(true);
  });

  it("opens on click and closes again, keeping its name", () => {
    render(<WhyThisAgent step={step({})} index={0} />);
    open();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(
      toggle().getAttribute("aria-controls") ?? "",
    );
    expect(panel?.hidden).toBe(false);
    open();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });

  it("quotes the reason under its path's lead", () => {
    render(<WhyThisAgent step={step({})} index={0} />);
    open();
    expect(document.body.textContent).toContain(
      "The planner's reason: “strongest delivery record for short launch copy”",
    );
  });

  it("leads a kit step and a fallback step differently", () => {
    render(<WhyThisAgent step={step({ path: "kit" })} index={0} />);
    const kit = document.body.textContent ?? "";
    cleanup();
    render(<WhyThisAgent step={step({ path: "fallback" })} index={0} />);
    const fallback = document.body.textContent ?? "";
    expect(kit).toContain("Curated demo plan:");
    expect(fallback).toContain("Fallback:");
    expect(kit).not.toContain("Fallback:");
  });

  it("badges the newcomer slot", () => {
    render(<WhyThisAgent step={step({ exploration: true })} index={0} />);
    expect(document.body.textContent).toContain("newcomer slot");
  });
});

describe("WhyThisAgent — the shortlist table", () => {
  it("captions the table with the role and lists the shortlist", () => {
    render(<WhyThisAgent step={step({ role: "build_web" })} index={0} />);
    open();
    const table = screen.getByRole("table");
    expect(table.querySelector("caption")?.textContent).toContain(
      "shortlisted for the build web role",
    );
    expect(screen.getAllByRole("rowheader").map((h) => h.textContent)).toEqual([
      "✓ copywrite.v3 (chosen)platform agent",
      "Weather Botoperator agent",
    ]);
  });

  // Selection's rank order is the story: the chosen agent can sit second,
  // behind a higher-ranked agent the planner passed over, and a table that
  // re-sorted by name or score would tell a different one.
  it("keeps the backend's rank order, with the chosen agent once", () => {
    render(
      <WhyThisAgent
        step={step({
          candidates: [
            candidate({ agent_id: "zeta", agent_name: "zeta", score: 5100 }),
            candidate({
              agent_name: "copywrite.v3",
              score: 9800,
              chosen: true,
            }),
            candidate({ agent_id: "alpha", agent_name: "alpha", score: 7000 }),
            out("aaa", "below_floor"),
          ],
        })}
        index={0}
      />,
    );
    open();
    const rows = screen
      .getAllByRole("row")
      .filter((r) => r.querySelector("th[scope=row]"));
    expect(rows.map((r) => r.querySelector("th")?.textContent)).toEqual([
      "zetaplatform agent",
      "✓ copywrite.v3 (chosen)platform agent",
      "alphaplatform agent",
    ]);
    expect(rows.filter((r) => r.hasAttribute("aria-current"))).toHaveLength(1);
    expect(rows[1].getAttribute("aria-current")).toBe("true");
  });

  it("marks the chosen row for assistive tech, not by colour alone", () => {
    render(<WhyThisAgent step={step({})} index={0} />);
    open();
    const [chosen, other] = screen
      .getAllByRole("row")
      .filter((r) => r.querySelector("th[scope=row]"));
    expect(chosen.getAttribute("aria-current")).toBe("true");
    expect(chosen.querySelector(".sr-only")?.textContent).toBe(" (chosen)");
    expect(other.hasAttribute("aria-current")).toBe(false);
  });

  it("prints the measured figures, and new for an agent with no score", () => {
    render(
      <WhyThisAgent
        step={step({
          candidates: [
            candidate({ chosen: true }),
            candidate({ agent_id: "fresh_bot", agent_name: null, score: null }),
          ],
        })}
        index={0}
      />,
    );
    open();
    const cells = screen
      .getAllByRole("row")
      .slice(1)
      .map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent));
    expect(cells).toEqual([
      ["72", "95%", "3.1s", "≤5%", "31"],
      ["new", "95%", "3.1s", "≤5%", "31"],
    ]);
  });

  // Under the name, which wraps, so the score column stays as narrow as its
  // header on a phone.
  it("says under the agent's name when its score rests on an estimate", () => {
    const metrics = { ...candidate().metrics, verdict: "prior" };
    render(
      <WhyThisAgent
        step={step({ candidates: [candidate({ metrics, chosen: true })] })}
        index={0}
      />,
    );
    open();
    expect(screen.getAllByRole("cell")[0].textContent).toBe("72");
    expect(screen.getByRole("rowheader").textContent).toBe(
      "✓ copywrite.v3 (chosen)platform agent · scored on an estimate",
    );
  });

  it("heads its columns in short words", () => {
    render(<WhyThisAgent step={step({})} index={0} />);
    open();
    expect(
      screen.getAllByRole("columnheader").map((h) => h.textContent),
    ).toEqual([
      "Agent",
      "Score /100",
      "Delivered",
      "p90 time",
      "Disputes",
      "Jobs",
    ]);
  });

  it("lets a long unbroken name wrap rather than widen the card", () => {
    const long = "x".repeat(100);
    render(
      <WhyThisAgent
        step={step({
          candidates: [candidate({ agent_name: long, chosen: true })],
        })}
        index={0}
      />,
    );
    open();
    const name = screen.getByRole("rowheader");
    expect(name.className).toContain("[overflow-wrap:anywhere]");
  });

  it("puts the table in a keyboard-scrollable region", () => {
    render(<WhyThisAgent step={step({})} index={1} />);
    open();
    const region = screen.getByRole("region", { name: "Shortlist for step 2" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.contains(screen.getByRole("table"))).toBe(true);
  });
});

describe("WhyThisAgent — the agents left off the shortlist", () => {
  it("counts them by reason, never calling the past-the-cut ineligible", () => {
    render(
      <WhyThisAgent
        step={step({
          candidates: [
            candidate({ chosen: true }),
            out("a", "not_shortlisted", true),
            out("b", "not_shortlisted", true),
            out("c", "below_floor"),
          ],
        })}
        index={0}
      />,
    );
    const text = document.body.textContent ?? "";
    expect(text).toContain(
      "3 other agents considered for the copy role did not make the shortlist: 2 ranked below the shortlist cut, 1 below the reputation floor.",
    );
    expect(text).not.toMatch(/not eligible/i);
  });

  it("reads a code it does not know neutrally", () => {
    render(
      <WhyThisAgent
        step={step({
          candidates: [candidate({ chosen: true }), out("a", "solar_flare")],
        })}
        index={0}
      />,
    );
    expect(document.body.textContent).toContain(
      "1 other agent considered for the copy role did not make the shortlist: 1 not shortlisted.",
    );
  });

  it("says how many more were left off without itemising them", () => {
    render(
      <WhyThisAgent
        step={step({
          candidates: [candidate({ chosen: true }), out("a", "below_floor")],
          excluded_more: 4,
        })}
        index={0}
      />,
    );
    expect(document.body.textContent).toContain(
      "5 other agents considered for the copy role did not make the shortlist: 1 below the reputation floor, and 4 more not itemised.",
    );
  });

  it("says when the chosen agent was the only one considered", () => {
    render(
      <WhyThisAgent
        step={step({ candidates: [candidate({ chosen: true })] })}
        index={0}
      />,
    );
    expect(document.body.textContent).toContain(
      "It was the only agent considered for the copy role.",
    );
  });
});
