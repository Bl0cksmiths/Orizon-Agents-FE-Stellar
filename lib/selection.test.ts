import { describe, expect, it } from "vitest";

import {
  NEW_AGENT_DISPATCHES,
  NOT_CHOSEN_REASONS,
  SELECTION_EXCLUSIONS,
  SELECTION_PATHS,
  exclusionDetail,
  exclusionLabel,
  notChosenDetail,
  pathLead,
  readStepSelection,
  reasonCounts,
} from "./selection";

/** One candidate as S2-13's `Candidate.to_record()` sends it, plus the
 *  plan card's extras; shortlisted unless a test says otherwise. */
function candidate(over: Record<string, unknown> = {}) {
  return {
    agent_id: "agt_01h8",
    agent_name: "copywrite.v3",
    role: "copy",
    admission: "built_in",
    score: 7240,
    lower_bound: 6100,
    metrics: {
      dispatches: 40,
      delivered: 38,
      counted_failures: 2,
      delivered_bps: 9500,
      p90_ms: 3100,
      upheld_disputes: 0,
      settled_jobs: 31,
      settled_stroops: "9007199254740993",
      dispute_ub_bps: 420,
      quality_lb_bps: 6100,
      reliability_lb_bps: 8800,
      speed_bps: 7000,
      value_bps: 10000,
      verdict: "fresh",
    },
    eligible: true,
    exclusion: null,
    exploration: false,
    rank: 1,
    shortlisted: true,
    chosen: false,
    executor: "built_in",
    ...over,
  };
}

function selection(over: Record<string, unknown> = {}) {
  return {
    role: "copy",
    reason: "strongest delivery record for short marketing copy",
    path: "planner",
    exploration: false,
    candidates: [candidate({ chosen: true })],
    excluded_more: 0,
    ...over,
  };
}

describe("readStepSelection — what it refuses", () => {
  it("is null for a backend that sends no selection", () => {
    expect(readStepSelection(undefined)).toBeNull();
    expect(readStepSelection(null)).toBeNull();
  });

  it("is null for a record missing what the card states", () => {
    expect(readStepSelection(selection({ role: "" }))).toBeNull();
    expect(readStepSelection(selection({ reason: 7 }))).toBeNull();
    expect(readStepSelection(selection({ path: null }))).toBeNull();
    expect(readStepSelection(selection({ candidates: "all" }))).toBeNull();
    expect(readStepSelection([selection()])).toBeNull();
  });

  // Half a shortlist is a false one: the card shows nothing instead.
  it("is null when any candidate has no usable id", () => {
    const bad = [candidate({ chosen: true }), candidate({ agent_id: 42 })];
    expect(readStepSelection(selection({ candidates: bad }))).toBeNull();
    expect(
      readStepSelection(selection({ candidates: [candidate(), "agt_x"] })),
    ).toBeNull();
  });
});

describe("readStepSelection — the shortlist and the rest", () => {
  // `eligible` is not `shortlisted`: an agent past the cut is eligible.
  it("splits on shortlisted, never on eligible", () => {
    const view = readStepSelection(
      selection({
        candidates: [
          candidate({ chosen: true }),
          candidate({
            agent_id: "weather_bot",
            shortlisted: false,
            exclusion: "not_shortlisted",
          }),
        ],
      }),
    );
    expect(view?.rows.map((r) => r.agentId)).toEqual(["agt_01h8"]);
    expect(view?.excludedTotal).toBe(1);
    expect(view?.excludedBy).toEqual([
      { label: "ranked below the shortlist cut", count: 1 },
    ]);
  });

  it("reads S2-13's own record when the shortlisted flag is absent", () => {
    const { shortlisted: _drop, ...bare } = candidate({ chosen: true });
    const pastCut = {
      ...bare,
      agent_id: "weather_bot",
      chosen: false,
      exclusion: "not_shortlisted",
    };
    const view = readStepSelection(selection({ candidates: [bare, pastCut] }));
    expect(view?.rows.map((r) => r.agentId)).toEqual(["agt_01h8"]);
    expect(view?.excludedTotal).toBe(1);
  });

  it("keeps a chosen agent that was not on the shortlist", () => {
    const view = readStepSelection(
      selection({
        path: "kit",
        candidates: [
          candidate({ agent_id: "agt_01h8" }),
          candidate({
            agent_id: "agt_05x7",
            shortlisted: false,
            eligible: false,
            exclusion: "below_floor",
            chosen: true,
          }),
        ],
      }),
    );
    expect(view?.rows.map((r) => [r.agentId, r.chosen])).toEqual([
      ["agt_01h8", false],
      ["agt_05x7", true],
    ]);
    expect(view?.excludedTotal).toBe(0);
  });

  // The backend sends the shortlist in selection's rank order, newcomer slot
  // last. Re-sorting by id or score would show a different ranking from the
  // one that picked the agent.
  it("keeps selection's rank order, never the ids' or the scores'", () => {
    const view = readStepSelection(
      selection({
        candidates: [
          candidate({ agent_id: "zeta", rank: 1, score: 6000 }),
          candidate({ agent_id: "alpha", rank: 2, score: 9000, chosen: true }),
          candidate({
            agent_id: "mid",
            rank: 3,
            score: null,
            exploration: true,
          }),
          candidate({
            agent_id: "aaa",
            rank: null,
            shortlisted: false,
            eligible: false,
            exclusion: "below_floor",
          }),
        ],
      }),
    );
    expect(view?.rows.map((r) => r.agentId)).toEqual(["zeta", "alpha", "mid"]);
  });

  // Listed after the shortlist and before the capped excluded rows: however
  // many were cut, the chosen agent is one row, and never counted as left off.
  it("lists the chosen agent exactly once, past any cut", () => {
    const out = (agent_id: string) =>
      candidate({
        agent_id,
        shortlisted: false,
        eligible: false,
        exclusion: "below_floor",
      });
    const view = readStepSelection(
      selection({
        path: "fallback",
        candidates: [
          candidate({ agent_id: "first" }),
          candidate({ agent_id: "second" }),
          candidate({
            agent_id: "backstop",
            shortlisted: false,
            eligible: false,
            exclusion: "not_admitted",
            chosen: true,
          }),
          out("x1"),
          out("x2"),
        ],
        excluded_more: 9,
      }),
    );
    expect(view?.rows.map((r) => [r.agentId, r.chosen])).toEqual([
      ["first", false],
      ["second", false],
      ["backstop", true],
    ]);
    expect(view?.rows.filter((r) => r.chosen)).toHaveLength(1);
    expect(view?.excludedTotal).toBe(11);
    expect(view?.excludedBy).toEqual([
      { label: "below the reputation floor", count: 2 },
    ]);
  });

  it("counts the unitemised beyond the listed, and groups the listed", () => {
    const out = (agent_id: string, exclusion: string) =>
      candidate({ agent_id, shortlisted: false, eligible: false, exclusion });
    const view = readStepSelection(
      selection({
        candidates: [
          candidate({ chosen: true }),
          out("a", "below_floor"),
          out("b", "not_admitted"),
          out("c", "below_floor"),
        ],
        excluded_more: 5,
      }),
    );
    expect(view?.excludedTotal).toBe(8);
    expect(view?.unitemised).toBe(5);
    expect(view?.excludedBy).toEqual([
      { label: "below the reputation floor", count: 2 },
      { label: "not admitted yet", count: 1 },
    ]);
  });

  it("reads a malformed unitemised count as none", () => {
    const view = readStepSelection(selection({ excluded_more: "lots" }));
    expect(view?.unitemised).toBe(0);
    expect(view?.excludedTotal).toBe(0);
  });

  it("carries the role, the reason, its lead and the newcomer flag", () => {
    const view = readStepSelection(selection({ exploration: true }));
    expect(view).toMatchObject({
      role: "copy",
      reason: "strongest delivery record for short marketing copy",
      lead: "The planner's reason:",
      exploration: true,
    });
  });
});

describe("readStepSelection — a row's figures", () => {
  const row = (over: Record<string, unknown>) =>
    readStepSelection(selection({ candidates: [candidate(over)] }))?.rows[0];

  it("formats the measured record", () => {
    expect(row({})).toEqual({
      agentId: "agt_01h8",
      name: "copywrite.v3",
      runBy: "platform",
      score: "72",
      scoreNote: null,
      delivered: "95%",
      p90: "3.1s",
      disputes: "≤5%",
      jobs: "31",
      chosen: false,
    });
  });

  it("names the agent by id when the record names none", () => {
    expect(row({ agent_name: null })?.name).toBe("agt_01h8");
    expect(row({ agent_name: "  " })?.name).toBe("agt_01h8");
  });

  it("says who runs it, or nothing when the record does not say", () => {
    expect(row({ executor: "external", admission: "admitted" })?.runBy).toBe(
      "operator",
    );
    expect(row({ executor: undefined, admission: "built_in" })?.runBy).toBe(
      "platform",
    );
    expect(row({ executor: "robot", admission: "admitted" })?.runBy).toBeNull();
  });

  it("shows new for no score, the newcomer slot, or a canary with little work", () => {
    expect(row({ score: null })?.score).toBe("new");
    expect(row({ exploration: true })?.score).toBe("new");
    const little = {
      ...candidate().metrics,
      delivered: NEW_AGENT_DISPATCHES - 2,
      counted_failures: 1,
    };
    expect(row({ admission: "canary", metrics: little })?.score).toBe("new");
    const enough = { ...little, counted_failures: 2 };
    expect(row({ admission: "canary", metrics: enough })?.score).toBe("72");
  });

  it("notes a score whose quality term was not a fresh reading", () => {
    const m = candidate().metrics;
    const scored = (verdict: string) => {
      const r = row({ metrics: { ...m, verdict } });
      return [r?.score, r?.scoreNote];
    };
    expect(scored("cached")).toEqual([
      "72",
      "scored on its last known reading",
    ]);
    expect(scored("prior")).toEqual(["72", "scored on an estimate"]);
    expect(scored("stale")).toEqual(["72", null]);
    // An inherited property is not a note.
    expect(scored("constructor")).toEqual(["72", null]);
  });

  it("notes nothing beside new", () => {
    const m = { ...candidate().metrics, verdict: "prior" };
    expect(row({ score: null, metrics: m })?.scoreNote).toBeNull();
  });

  it("rounds the dispute bound up, so it stays a bound", () => {
    const m = candidate().metrics;
    expect(row({ metrics: { ...m, dispute_ub_bps: 1 } })?.disputes).toBe("≤1%");
    expect(row({ metrics: { ...m, dispute_ub_bps: 0 } })?.disputes).toBe("≤0%");
  });

  it("prints a dash for a figure that is absent or the wrong type", () => {
    const shown = row({
      metrics: {
        delivered_bps: null,
        p90_ms: "fast",
        dispute_ub_bps: -1,
        settled_jobs: 2.5,
      },
    });
    expect(shown).toMatchObject({
      delivered: "—",
      p90: "—",
      disputes: "—",
      jobs: "—",
    });
    expect(row({ metrics: "none" })?.jobs).toBe("—");
  });
});

describe("selection copy", () => {
  it("has a lead for every path and a neutral one otherwise", () => {
    for (const path of SELECTION_PATHS) {
      expect(pathLead(path)).not.toBe("Reason:");
    }
    expect(pathLead("kit")).not.toBe(pathLead("fallback"));
    expect(pathLead("auction")).toBe("Reason:");
    expect(pathLead("constructor")).toBe("Reason:");
  });

  it("words every one of S2-13's ten exclusion codes", () => {
    expect(SELECTION_EXCLUSIONS).toHaveLength(10);
    const labels = new Set<string>();
    for (const code of SELECTION_EXCLUSIONS) {
      labels.add(exclusionLabel(code));
      expect(exclusionDetail(code)).toEqual(expect.any(String));
    }
    expect(labels.size).toBe(10);
    expect(labels.has("not shortlisted")).toBe(false);
  });

  it("reads an unknown or absent code neutrally", () => {
    expect(exclusionLabel("solar_flare")).toBe("not shortlisted");
    expect(exclusionLabel("toString")).toBe("not shortlisted");
    expect(exclusionLabel(null)).toBe("not shortlisted");
    expect(exclusionDetail("solar_flare")).toBeNull();
    expect(exclusionDetail("__proto__")).toBeNull();
  });

  it("words every not-chosen reason, and no unknown one", () => {
    for (const code of NOT_CHOSEN_REASONS) {
      expect(notChosenDetail(code)).toEqual(expect.any(String));
    }
    expect(notChosenDetail("luck")).toBeNull();
    expect(notChosenDetail("hasOwnProperty")).toBeNull();
  });

  it("never says an excluded agent failed work", () => {
    for (const code of SELECTION_EXCLUSIONS) {
      expect(exclusionDetail(code)).not.toMatch(/\bfail(ed|s)? (work|the|a) /i);
    }
  });
});

describe("reasonCounts", () => {
  it("lists codes most common first, with their sentences", () => {
    expect(
      reasonCounts(
        { below_floor: 1, not_shortlisted: 3, odd: 1 },
        exclusionDetail,
      ),
    ).toEqual([
      {
        code: "not_shortlisted",
        detail: exclusionDetail("not_shortlisted"),
        count: 3,
      },
      {
        code: "below_floor",
        detail: exclusionDetail("below_floor"),
        count: 1,
      },
      { code: "odd", detail: null, count: 1 },
    ]);
  });

  it("drops zero and malformed counts, and reads absent as none", () => {
    expect(
      reasonCounts(
        { fit: 0, outscored: -2, exploration: 1.5 } as Record<string, number>,
        notChosenDetail,
      ),
    ).toEqual([]);
    expect(reasonCounts(undefined, notChosenDetail)).toEqual([]);
    expect(reasonCounts(null, notChosenDetail)).toEqual([]);
  });
});
