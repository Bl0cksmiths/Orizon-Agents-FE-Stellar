/**
 * Tests for the shallow runtime guards in lib/guards.ts.
 *
 * Each guard accepts a realistic valid payload (extra unknown keys included —
 * the guards are deliberately non-exhaustive) and rejects payloads where an
 * arithmetic-critical field carries the wrong type.
 */

import { describe, expect, it } from "vitest";
import {
  droppedCount,
  isAgentBinding,
  isAgentSelectionSummary,
  isAgentIdAvailability,
  isArtifactResponse,
  isAuthorizeBuild,
  isBindChallenge,
  isBindErrorCode,
  isEndpointCheck,
  isFlow,
  isLegacyOverview,
  isOverviewV2,
  isReputationInfo,
  isReputationParams,
  isStellarNetworkInfo,
  isSubmitResult,
  isSyncResponse,
  isTask,
  isTaskList,
  isTraceLine,
  isTraceLineList,
  isRateXdrResponse,
  isXdrResponse,
  screenAgentList,
  screenDecomposeResponse,
  screenReputationBatch,
} from "./guards";
import {
  AGENT_SOURCES,
  AGENT_STATUSES,
  PLAN_FLOOR_NOTICE_KINDS,
  REPUTATION_SOURCES,
  isAgentSource,
  isAgentStatus,
  isPlanFloorNoticeKind,
  isReputationSource,
} from "./types";

import { readStepSelection } from "./selection";
import { taskSpent } from "./trace-amounts";

describe("screenAgentList", () => {
  const agent = {
    id: "agt_01",
    name: "copywrite.v3",
    skills: ["content", "seo"],
    price: 0.012,
    rep: 4.6,
    status: "online",
    runs: 1284,
    real: true,
  };

  /** The agents a screen kept, or null when it rejected the payload. */
  const kept = (v: unknown) => screenAgentList(v);
  /** Whether this one agent survives the screen beside a healthy one. The
   * list itself must always survive: a bad agent is dropped, never the list. */
  const keeps = (a: unknown) => {
    const list = screenAgentList([agent, a]);
    expect(list).not.toBeNull();
    return list?.length === 2;
  };

  it("keeps a valid list, and the empty list, with nothing dropped", () => {
    const list = kept([agent]);
    expect(list).toEqual([agent]);
    expect(list && droppedCount(list)).toBe(0);
    expect(kept([])).toEqual([]);
  });

  it("rejects a payload that is not a list at all", () => {
    expect(kept({ agents: [agent] })).toBeNull();
    expect(kept(null)).toBeNull();
    expect(kept("<html>proxy error</html>")).toBeNull();
  });

  it("drops an agent with a non-numeric price (feeds .toFixed)", () => {
    expect(keeps({ ...agent, price: "0.012" })).toBe(false);
  });

  it("drops an agent with no runs count (feeds .toLocaleString)", () => {
    const { runs: _drop, ...rest } = agent;
    expect(keeps(rest)).toBe(false);
  });

  it("drops an agent with a non-numeric rep (feeds rep * 2000)", () => {
    expect(keeps({ ...agent, rep: null })).toBe(false);
  });

  it("drops an agent whose skills are not an array of strings (feeds .map)", () => {
    expect(keeps({ ...agent, skills: "content" })).toBe(false);
    expect(keeps({ ...agent, skills: [{ name: "content" }] })).toBe(false);
  });

  it("keeps an agent whose status this build does not know, as data", () => {
    const suspended = { ...agent, status: "suspended" };
    expect(kept([suspended])).toEqual([suspended]);
  });

  it("drops an agent with no status, or a status that is not a string", () => {
    expect(keeps({ ...agent, status: undefined })).toBe(false);
    expect(keeps({ ...agent, status: 3 })).toBe(false);
  });

  it("keeps an agent whose provenance this build does not know, as data", () => {
    const partner = { ...agent, source: "partner" };
    expect(kept([partner])).toEqual([partner]);
  });

  it("drops an agent whose provenance is not a string", () => {
    expect(keeps({ ...agent, source: { kind: "onchain" } })).toBe(false);
  });

  it("keeps an owner as a G-address, absent, or null (seeded agents)", () => {
    expect(
      keeps({
        ...agent,
        owner: "GBVN3FUM3TPMZXNSBMEGBLYBM2QFGXN7QCZL4TWZ5PJ7V36E",
      }),
    ).toBe(true);
    expect(keeps(agent)).toBe(true);
    expect(keeps({ ...agent, owner: null })).toBe(true);
  });

  it("drops an agent with a non-string owner (compared against the wallet)", () => {
    expect(keeps({ ...agent, owner: 42 })).toBe(false);
  });

  it("drops only the unusable agent, keeps the rest, and counts the drop", () => {
    const other = { ...agent, id: "agt_02", status: "suspended" };
    const list = kept([agent, { ...agent, price: undefined }, other]);
    expect(list).toEqual([agent, other]);
    expect(list && droppedCount(list)).toBe(1);
  });

  it("counts every dropped agent, down to a list with none left", () => {
    const list = kept([{ id: "agt_01" }, "agt_02", null]);
    expect(list).toEqual([]);
    expect(list && droppedCount(list)).toBe(3);
  });
});

describe("droppedCount", () => {
  it("reads 0 for a payload that never went through a screen", () => {
    expect(droppedCount([])).toBe(0);
    expect(droppedCount({})).toBe(0);
  });
});

describe("isLegacyOverview field checks", () => {
  const valid = {
    agents_online: 128,
    tasks_per_sec: 0.42,
    avg_completion: 0.97,
    avg_trust: 4.6,
    throughput: [1, 2, 3],
    skills: [{ name: "code", pct: 62, tone: "violet" }],
  };

  it("accepts a valid payload (extra keys tolerated)", () => {
    expect(isLegacyOverview({ ...valid, extra: "ignored" })).toBe(true);
  });

  it("rejects non-objects", () => {
    expect(isLegacyOverview(null)).toBe(false);
    expect(isLegacyOverview([])).toBe(false);
    expect(isLegacyOverview("<html>proxy error</html>")).toBe(false);
  });

  it("rejects a throughput array containing non-numbers", () => {
    expect(isLegacyOverview({ ...valid, throughput: [1, "2", 3] })).toBe(false);
  });

  it("rejects a string avg_completion", () => {
    expect(isLegacyOverview({ ...valid, avg_completion: "0.97" })).toBe(false);
  });

  it("rejects a skills entry without a numeric pct", () => {
    expect(isLegacyOverview({ ...valid, skills: [{ name: "code" }] })).toBe(
      false,
    );
  });

  it("rejects a non-string skill tone", () => {
    expect(
      isLegacyOverview({
        ...valid,
        skills: [{ name: "code", pct: 62, tone: 7 }],
      }),
    ).toBe(false);
  });

  it("accepts a skill with an absent or unfamiliar tone", () => {
    // The backend types skills as dict[str, Any] — tone is not contractually
    // guaranteed, and the renderer color-falls-back on anything it knows.
    expect(
      isLegacyOverview({ ...valid, skills: [{ name: "code", pct: 62 }] }),
    ).toBe(true);
    expect(
      isLegacyOverview({
        ...valid,
        skills: [{ name: "code", pct: 62, tone: "amber" }],
      }),
    ).toBe(true);
  });
});

describe("isOverviewV2", () => {
  const valid = {
    generated_at: 1_790_900_000,
    agents: {
      registered: 25,
      onchain: 13,
      seeded: 12,
      external: 11,
      bound: 6,
      online: 22,
    },
    operators: { external_wallets: 7 },
    workflows: {
      settled: 3,
      series: [
        { date: "2026-10-01", settled: 1 },
        { date: "2026-10-02", settled: 2 },
      ],
    },
    tasks: { recent: 4, complete: 3, failed: 1, completion_rate: 0.75 },
    trust: { avg: 3.49, rated_agents: 12 },
    skills: [{ name: "research", agents: 4, pct: 16 }],
    degraded: false,
  };

  it("accepts the measured shape, nulls and an absent degraded flag included", () => {
    expect(isOverviewV2(valid)).toBe(true);
    expect(
      isOverviewV2({
        ...valid,
        workflows: { settled: null, series: [] },
        trust: { avg: null, rated_agents: 0 },
        degraded: undefined,
      }),
    ).toBe(true);
  });

  it("accepts the parts the backend reports as unreadable", () => {
    expect(
      isOverviewV2({
        ...valid,
        agents: { ...valid.agents, external: null, bound: null },
        operators: { external_wallets: null },
        trust: { avg: null, rated_agents: null },
        degraded: true,
      }),
    ).toBe(true);
  });

  it("still requires the registry counts the backend always measures", () => {
    for (const k of ["registered", "onchain", "seeded", "online"]) {
      expect(
        isOverviewV2({ ...valid, agents: { ...valid.agents, [k]: null } }),
      ).toBe(false);
    }
  });

  it("does not check the tasks block, which no surface renders", () => {
    expect(isOverviewV2({ ...valid, tasks: "reshaped" })).toBe(true);
  });

  it("rejects the legacy shape, so it can never read as measured", () => {
    expect(
      isOverviewV2({
        agents_online: 2514,
        tasks_per_sec: 1.284,
        avg_completion: 0.942,
        avg_trust: 4.86,
        throughput: [1, 2],
        skills: [],
      }),
    ).toBe(false);
  });

  it("rejects a count that is fractional, negative, a string or missing", () => {
    for (const registered of [1.5, -1, "25", undefined]) {
      expect(
        isOverviewV2({ ...valid, agents: { ...valid.agents, registered } }),
      ).toBe(false);
    }
    expect(isOverviewV2({ ...valid, operators: {} })).toBe(false);
  });

  it("rejects a settled count that is absent rather than null", () => {
    expect(
      isOverviewV2({ ...valid, workflows: { series: valid.workflows.series } }),
    ).toBe(false);
  });

  it("rejects a series day with a malformed date or count", () => {
    expect(
      isOverviewV2({
        ...valid,
        workflows: { settled: 1, series: [{ date: "Oct 2", settled: 1 }] },
      }),
    ).toBe(false);
    expect(
      isOverviewV2({
        ...valid,
        workflows: {
          settled: 1,
          series: [{ date: "2026-10-02", settled: -1 }],
        },
      }),
    ).toBe(false);
  });

  it("rejects a string trust average and a skill without an agent count", () => {
    expect(
      isOverviewV2({ ...valid, trust: { avg: "3.4", rated_agents: 1 } }),
    ).toBe(false);
    expect(
      isOverviewV2({ ...valid, skills: [{ name: "code", pct: 10 }] }),
    ).toBe(false);
  });

  it("rejects a truthy non-boolean degraded flag", () => {
    expect(isOverviewV2({ ...valid, degraded: "false" })).toBe(false);
  });

  it("accepts the registry sync flag as a boolean or absent, nothing else", () => {
    expect(isOverviewV2({ ...valid, registry_synced: true })).toBe(true);
    expect(isOverviewV2({ ...valid, registry_synced: false })).toBe(true);
    expect(isOverviewV2({ ...valid, registry_synced: "true" })).toBe(false);
    expect(isOverviewV2({ ...valid, registry_synced: 1 })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isOverviewV2(null)).toBe(false);
    expect(isOverviewV2("<html>proxy error</html>")).toBe(false);
  });
});

describe("isLegacyOverview", () => {
  it("recognises the legacy shape and nothing measured", () => {
    expect(
      isLegacyOverview({
        agents_online: 2514,
        tasks_per_sec: 1.284,
        avg_completion: 0.942,
        avg_trust: 4.86,
        throughput: [1, 2],
        skills: [{ name: "content", pct: 38, tone: "violet" }],
      }),
    ).toBe(true);
    expect(isLegacyOverview({ agents: { registered: 1 } })).toBe(false);
  });
});

describe("isFlow", () => {
  const valid = {
    nodes: [
      { id: "in", label: "intent", sub: "user input", x: 4, y: 50 },
      { id: "out", label: "outcome", sub: "verified", x: 96, y: 50 },
    ],
    edges: [["in", "out"]],
  };

  it("accepts a valid graph (empty nodes and edges included)", () => {
    expect(isFlow(valid)).toBe(true);
    expect(isFlow({ nodes: [], edges: [] })).toBe(true);
  });

  it("rejects a payload with no edges array (destructured during render)", () => {
    const { edges: _drop, ...rest } = valid;
    expect(isFlow(rest)).toBe(false);
    expect(isFlow({ ...valid, edges: {} })).toBe(false);
  });

  it("rejects edges that are not string pairs", () => {
    expect(isFlow({ ...valid, edges: [["in"]] })).toBe(false);
    expect(isFlow({ ...valid, edges: [["in", "out", "extra"]] })).toBe(false);
    expect(isFlow({ ...valid, edges: [[1, 2]] })).toBe(false);
    expect(isFlow({ ...valid, edges: [{ from: "in", to: "out" }] })).toBe(
      false,
    );
  });

  it("rejects a node without numeric coordinates", () => {
    const node = {
      id: "in",
      label: "intent",
      sub: "user input",
      x: "4",
      y: 50,
    };
    expect(isFlow({ ...valid, nodes: [node] })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isFlow(null)).toBe(false);
    expect(isFlow([])).toBe(false);
  });
});

describe("a plan floor notice's awaiting_fresh_read", () => {
  const withNotice = (extra: Record<string, unknown>) => ({
    plan_id: "pln_1",
    intent: "x",
    steps: [],
    total_usdc: 0,
    total_eta: 0,
    notices: [
      {
        kind: "excluded",
        agent_id: "a",
        reason: "r",
        reason_code: "below_floor",
        ...extra,
      },
    ],
  });

  // It decides whether a bound is worded as under the floor: a truthy
  // string must not pass for true.
  it("keeps a boolean flag and drops a notice whose flag is not one", () => {
    const kept = screenDecomposeResponse(
      withNotice({ awaiting_fresh_read: true }),
    );
    expect(kept?.notices?.[0]?.awaiting_fresh_read).toBe(true);
    const dropped = screenDecomposeResponse(
      withNotice({ awaiting_fresh_read: "false" }),
    );
    expect(dropped?.notices ?? []).toHaveLength(0);
  });
});

describe("a plan floor notice's evidence (count, dispute_rate_bps)", () => {
  const withNotice = (extra: Record<string, unknown>) =>
    screenDecomposeResponse({
      plan_id: "pln_1",
      intent: "x",
      steps: [],
      total_usdc: 0,
      total_eta: 0,
      notices: [
        {
          kind: "excluded",
          agent_id: "a",
          reason: "r",
          reason_code: "below_floor",
          ...extra,
        },
      ],
    });

  // The panel words a below-floor row from these two numbers, so they arrive
  // as numbers, as null (no entry), or not at all (an older backend).
  it("keeps them numeric, null or absent", () => {
    const kept = withNotice({ count: 7, dispute_rate_bps: 1428 });
    expect(kept?.notices?.[0]?.count).toBe(7);
    expect(kept?.notices?.[0]?.dispute_rate_bps).toBe(1428);
    expect(
      withNotice({ count: null, dispute_rate_bps: null })?.notices,
    ).toHaveLength(1);
    expect(withNotice({})?.notices).toHaveLength(1);
  });

  it("drops a notice whose count or dispute rate is not a number", () => {
    expect(withNotice({ count: "7" })?.notices ?? []).toHaveLength(0);
    expect(withNotice({ dispute_rate_bps: "0" })?.notices ?? []).toHaveLength(
      0,
    );
  });
});

describe("isTaskList", () => {
  const task = {
    id: "tsk_01",
    intent: "build tetris",
    agents: 3,
    spent: 0.054,
    status: "complete",
    started: "2m ago",
  };

  it("accepts a valid list and the empty list", () => {
    expect(isTaskList([task])).toBe(true);
    expect(isTaskList([])).toBe(true);
  });

  it("rejects a non-array and items with a non-numeric spent", () => {
    expect(isTaskList({ tasks: [task] })).toBe(false);
    expect(isTaskList([{ ...task, spent: "0.054" }])).toBe(false);
    expect(isTaskList([task, { ...task, spent: undefined }])).toBe(false);
  });

  it("accepts every backend task status", () => {
    for (const status of ["pending", "running", "complete", "failed"]) {
      expect(isTaskList([{ ...task, status }])).toBe(true);
    }
  });

  // What happened to the run's money (escrow v2, ADR 0010).
  it("accepts a settlement outcome as a string, null or absent, and nothing else", () => {
    for (const settlement of [
      "settled",
      "released",
      "failed",
      null,
      undefined,
    ]) {
      expect(isTaskList([{ ...task, settlement }])).toBe(true);
    }
    expect(isTaskList([{ ...task, settlement: false }])).toBe(false);
  });

  // What became of the run's attestation seal (BE `TaskSummary.seal`).
  it("accepts a seal state as a string, null or absent, and nothing else", () => {
    for (const seal of ["sealed", "pending", "a-new-word", null, undefined]) {
      expect(isTaskList([{ ...task, seal }])).toBe(true);
      expect(isTask({ ...task, seal })).toBe(true);
    }
    expect(isTaskList([{ ...task, seal: true }])).toBe(false);
    expect(isTask({ ...task, seal: 1 })).toBe(false);
  });

  it("accepts a seal kind as a string, null or absent, and nothing else", () => {
    for (const seal_kind of ["paid", "delivery_only", "new", null, undefined]) {
      expect(isTask({ ...task, seal_kind })).toBe(true);
    }
    expect(isTask({ ...task, seal_kind: 0 })).toBe(false);
  });

  it("rejects a status outside the backend literal (keys the tone map)", () => {
    expect(isTaskList([{ ...task, status: "cancelled" }])).toBe(false);
    const { status: _drop, ...missing } = task;
    expect(isTaskList([missing])).toBe(false);
  });
});

describe("isTraceLine / isTraceLineList", () => {
  const line = { t: "0.4", level: "cost", msg: "0.010 USDC" };

  it("accepts a valid line and a valid history (empty included)", () => {
    expect(isTraceLine(line)).toBe(true);
    expect(isTraceLineList([line, { ...line, level: "proof" }])).toBe(true);
    expect(isTraceLineList([])).toBe(true);
  });

  it("accepts every backend trace level", () => {
    for (const level of [
      "input",
      "exec",
      "proof",
      "cost",
      "out",
      "error",
      "artifact",
    ]) {
      expect(isTraceLine({ ...line, level })).toBe(true);
    }
  });

  // The trace gates its on-chain evidence on this field (finding S7).
  it("accepts the settlement outcome as a string, null or absent, and nothing else", () => {
    expect(isTraceLine({ ...line, settlement: "settled" })).toBe(true);
    expect(isTraceLine({ ...line, settlement: "rebalanced" })).toBe(true);
    expect(isTraceLine({ ...line, settlement: null })).toBe(true);
    expect(isTraceLine({ ...line, settlement: 1 })).toBe(false);
    expect(isTraceLine({ ...line, settlement: { state: "settled" } })).toBe(
      false,
    );
  });

  it("rejects a level outside the backend literal (keys the color map)", () => {
    expect(isTraceLine({ ...line, level: "warn" })).toBe(false);
    const { level: _drop, ...missing } = line;
    expect(isTraceLine(missing)).toBe(false);
  });

  it("rejects a row with a non-string msg or timestamp", () => {
    expect(isTraceLine({ ...line, msg: { text: "0.010 USDC" } })).toBe(false);
    expect(isTraceLine({ ...line, t: 0.4 })).toBe(false);
  });

  it("rejects non-objects and non-arrays", () => {
    expect(isTraceLine(null)).toBe(false);
    expect(isTraceLine([line])).toBe(false);
    expect(isTraceLineList({ lines: [line] })).toBe(false);
    expect(isTraceLineList("<html>proxy error</html>")).toBe(false);
  });

  it("rejects a history where any single row is malformed", () => {
    expect(isTraceLineList([line, { ...line, level: "warn" }])).toBe(false);
  });
});

describe("screenDecomposeResponse", () => {
  const valid = {
    plan_id: "pln_1",
    intent: "tetris",
    steps: [
      {
        agent_id: "agt_01",
        rationale: "codes",
        est_price_usdc: 0.03,
        est_eta_seconds: 4.5,
      },
    ],
    total_usdc: 0.03,
    total_eta: 4.5,
  };

  /** Whether the screen kept the plan at all. */
  const accepts = (v: unknown) => screenDecomposeResponse(v) !== null;
  /** The notices a kept plan carries, and how many were dropped. The plan
   * itself must survive: a bad notice is dropped, never the plan. */
  const screenNotices = (notices: unknown[]) => {
    const plan = screenDecomposeResponse({ ...valid, notices });
    expect(plan).not.toBeNull();
    return {
      kept: plan?.notices,
      dropped: plan ? droppedCount(plan) : Number.NaN,
    };
  };

  it("accepts a valid plan (empty steps included)", () => {
    expect(accepts(valid)).toBe(true);
    expect(accepts({ ...valid, steps: [] })).toBe(true);
  });

  it("rejects a non-numeric total_usdc", () => {
    expect(accepts({ ...valid, total_usdc: "0.03" })).toBe(false);
  });

  it("rejects a step with a missing price estimate", () => {
    const step = { agent_id: "agt_01", est_eta_seconds: 4.5 };
    expect(accepts({ ...valid, steps: [step] })).toBe(false);
  });

  // Unlike notices, steps are never dropped one at a time: the buyer
  // authorizes `total_usdc` for every step and `execute` runs the plan by id,
  // so a card that quietly left one out would misstate what is being paid for.
  it("rejects the whole plan over one unusable step, never a partial plan", () => {
    const bad = { ...valid.steps[0], agent_id: "agt_02", est_price_usdc: "x" };
    expect(
      screenDecomposeResponse({ ...valid, steps: [valid.steps[0], bad] }),
    ).toBeNull();
  });

  it("rejects a step whose rationale is missing or not a string", () => {
    const { rationale: _drop, ...missing } = valid.steps[0];
    expect(accepts({ ...valid, steps: [missing] })).toBe(false);
    const objectish = { ...valid.steps[0], rationale: { text: "codes" } };
    expect(accepts({ ...valid, steps: [objectish] })).toBe(false);
  });

  // story 3.02 — floor notices and the inline step marks are additive:
  // absent is fine, present values are type-checked.
  const notice = {
    kind: "substituted",
    agent_id: "agt_02",
    agent_name: "design.figma",
    replacement_id: "agt_09",
    replacement_name: "research.pro",
    reason: "below routing floor (4200 < 5500 bps)",
  };

  it("accepts floor notices and the step floor fields when well-formed", () => {
    const step = {
      ...valid.steps[0],
      substituted_for: "agt_02",
      degraded: true,
    };
    expect(accepts({ ...valid, steps: [step], notices: [notice] })).toBe(true);
    expect(accepts({ ...valid, notices: [] })).toBe(true);
  });

  it("keeps a notice whose kind this build does not know, as data", () => {
    const delisted = { ...notice, kind: "delisted" };
    expect(screenNotices([delisted])).toEqual({ kept: [delisted], dropped: 0 });
  });

  it("drops a notice missing its reason, keeps the rest, and counts it", () => {
    const { reason: _drop, ...missing } = notice;
    expect(screenNotices([notice, missing])).toEqual({
      kept: [notice],
      dropped: 1,
    });
  });

  it("drops a notice with no kind, or a kind that is not a string", () => {
    const { kind: _drop, ...missing } = notice;
    expect(screenNotices([missing, { ...notice, kind: 3 }])).toEqual({
      kept: [],
      dropped: 2,
    });
  });

  it("rejects a truthy non-boolean degraded (would badge a healthy step)", () => {
    const step = { ...valid.steps[0], degraded: "false" };
    expect(accepts({ ...valid, steps: [step] })).toBe(false);
  });

  it("rejects a non-string substituted_for", () => {
    const step = { ...valid.steps[0], substituted_for: 7 };
    expect(accepts({ ...valid, steps: [step] })).toBe(false);
  });

  // The per-step reputation evidence is additive in the same way the floor
  // fields are: a backend predating it omits every key, and a null is how
  // FastAPI serializes an unset Optional.
  it("accepts the per-step reputation evidence present, null or absent", () => {
    const evidenced = {
      ...valid.steps[0],
      rep_bps: 5750,
      rep_source: "onchain",
      rep_lower_bound_bps: 5283,
      rep_count: 24,
      rep_dispute_rate_bps: 2500,
      rep_degraded: false,
    };
    expect(accepts({ ...valid, steps: [evidenced] })).toBe(true);
    const nulled = {
      ...valid.steps[0],
      rep_lower_bound_bps: null,
      rep_count: null,
      rep_dispute_rate_bps: null,
      rep_degraded: null,
    };
    expect(accepts({ ...valid, steps: [nulled] })).toBe(true);
    // `valid` carries none of them, which is the pre-field backend.
    expect(accepts(valid)).toBe(true);
  });

  it("rejects wrong types on the per-step reputation evidence", () => {
    // Each of these reaches the reputation badge: the bound is compared
    // against the floor, the count and dispute rate are printed, and the flag
    // picks between "no ratings yet" and "the read did not come back".
    const wrong: Record<string, unknown>[] = [
      { rep_lower_bound_bps: "5283" },
      { rep_lower_bound_bps: Number.NaN },
      { rep_count: "24" },
      { rep_count: Number.POSITIVE_INFINITY },
      { rep_dispute_rate_bps: "2500" },
      { rep_dispute_rate_bps: {} },
      // Truthy, and would report a healthy read as a failed one.
      { rep_degraded: "false" },
      { rep_degraded: 1 },
    ];
    for (const field of wrong) {
      const step = { ...valid.steps[0], ...field };
      expect(accepts({ ...valid, steps: [step] }), JSON.stringify(field)).toBe(
        false,
      );
    }
  });

  // The step's display fields: the name is a React child and the headline
  // score is printed. Optional, but never the wrong type — and because a step
  // is never dropped on its own, a wrong one rejects the plan.
  it("rejects a step whose rep_bps, agent_name or rep_source is the wrong type", () => {
    const wrong: Record<string, unknown>[] = [
      // Each of these printed "≈★NaN" in the step's reputation badge.
      { rep_bps: "abc" },
      { rep_bps: {} },
      { rep_bps: true },
      { rep_bps: Number.NaN },
      // "Objects are not valid as a React child": the route's error boundary.
      { agent_name: { first: "code", last: "next" } },
      { agent_name: 7 },
      { rep_source: 1 },
      { rep_source: { kind: "onchain" } },
    ];
    for (const field of wrong) {
      const step = { ...valid.steps[0], ...field };
      expect(accepts({ ...valid, steps: [step] }), JSON.stringify(field)).toBe(
        false,
      );
    }
  });

  it("accepts a rep_source this build does not know, and absent display fields", () => {
    const fine: Record<string, unknown>[] = [
      { rep_source: "estimate", rep_bps: 7000 },
      { rep_source: null, rep_bps: null, agent_name: null },
      { agent_name: "code.next" },
    ];
    for (const field of fine) {
      const step = { ...valid.steps[0], ...field };
      expect(
        screenDecomposeResponse({ ...valid, steps: [step] })?.steps,
        JSON.stringify(field),
      ).toEqual([step]);
    }
  });

  // AC-5 — a build predating story 3.02 keeps rendering the plan. The whole
  // design rests on the four floor fields being ADDITIVE, and that claim has
  // two halves the guard is the only thing holding: a backend that predates
  // them serves a plan with none of them (below), and a frontend that predates
  // them meets keys its guard never heard of (these guards are non-exhaustive
  // on purpose, so unknown keys are ignored rather than rejected).
  //
  // The old shape is spelled out in full rather than derived from `valid` —
  // a later edit to the shared fixture must not be able to quietly delete the
  // thing being pinned here.
  it("accepts a pre-3.02 plan carrying none of the floor fields (AC-5)", () => {
    const legacy = {
      plan_id: "pln_legacy",
      intent: "tetris",
      steps: [
        {
          agent_id: "agt_01",
          agent_name: "code.next",
          rationale: "codes",
          est_price_usdc: 0.03,
          est_eta_seconds: 4.5,
          rep_bps: 8200,
          rep_source: "onchain",
        },
      ],
      total_usdc: 0.03,
      total_eta: 4.5,
    };
    expect(accepts(legacy)).toBe(true);
    // The mid-roll shape too: `notices` shipped with the kit-path half of
    // 3.02, the numbers inside them with this half, so a backend serving
    // notices without `reason_code`/`lower_bound_bps`/`floor_bps` is a real
    // deployment state and not a hypothetical.
    expect(accepts({ ...legacy, notices: [notice] })).toBe(true);
  });

  it("accepts the full 3.02 shape, with every reason_code the union names", () => {
    const extended = {
      ...valid,
      // The floor is carried in the payload rather than assumed client-side:
      // it is configurable per deployment, so a hardcoded copy would narrate
      // the wrong threshold after an operator changed it.
      floor_bps: 5500,
      reputation_degraded: true,
      steps: [
        { ...valid.steps[0], substituted_for: "agt_02", degraded: false },
      ],
      notices: [
        {
          ...notice,
          reason_code: "below_floor",
          lower_bound_bps: 4200,
          floor_bps: 5500,
        },
        {
          kind: "excluded",
          agent_id: "agt_03",
          agent_name: "vision.ocr",
          reason: "no endpoint bound",
          reason_code: "unbound_endpoint",
          // Excluded before its standing was ever consulted, so there is no
          // bound to report — see the null test below for why that is not 0.
          lower_bound_bps: null,
          floor_bps: 5500,
        },
        {
          kind: "degraded",
          agent_id: "agt_04",
          agent_name: "code.next",
          reason: "re-admitted by starvation backstop (4800 < 5500 bps)",
          reason_code: "floor_relaxed",
          lower_bound_bps: 4800,
          floor_bps: 5500,
        },
      ],
    };
    expect(accepts(extended)).toBe(true);
    // The other half of AC-5: a guard from a build that predates these fields
    // ignores what it does not know. Pinning unknown-key tolerance here is
    // what keeps the next additive field from needing a frontend release.
    expect(accepts({ ...extended, floor_policy: "v3" })).toBe(true);
  });

  it("rejects wrong types on the four new fields", () => {
    // Optional means "may be absent", never "may be anything". Each of these
    // reaches a comparison or a rendered sentence.
    expect(accepts({ ...valid, floor_bps: "5500" })).toBe(false);
    // The classic truthy non-boolean: `"false"` reads as true, which would
    // tell every buyer the trust signals beside their plan came off the
    // Bayesian prior when the ledger read was in fact healthy.
    expect(accepts({ ...valid, reputation_degraded: "false" })).toBe(false);
    // On a notice the same wrong types cost that one notice, not the plan.
    const stringBound = { ...notice, lower_bound_bps: "4200" };
    const stringFloor = { ...notice, floor_bps: "5500" };
    expect(screenNotices([stringBound, stringFloor, notice])).toEqual({
      kept: [notice],
      dropped: 2,
    });
  });

  it("rejects a non-finite floor or bound (NaN compares false, silently)", () => {
    // `isNum` screens on Number.isFinite, and this is the reason: NaN passes
    // `typeof === "number"`, prints as "NaN" in the threshold sentence, and —
    // worse — every `bound < floor` comparison against it is false, so a
    // below-floor agent would read as clearing a floor nobody can see.
    expect(accepts({ ...valid, floor_bps: Number.NaN })).toBe(false);
    const infinite = { ...valid, floor_bps: Number.POSITIVE_INFINITY };
    expect(accepts(infinite)).toBe(false);
    const nanBound = { ...notice, lower_bound_bps: Number.NaN };
    expect(screenNotices([nanBound])).toEqual({ kept: [], dropped: 1 });
  });

  it("accepts a null lower bound and leaves it distinguishable from 0", () => {
    // null is not a missing number, and it is emphatically not zero. It means
    // there is no deciding bound: on an `unbound_endpoint` notice, like this
    // one, because standing was never consulted; on a floor notice, because
    // the agent has no reputation entry at all — and a never-rated agent
    // CLEARS the floor, its Wilson lower bound coming off the Bayesian prior
    // at 5677 bps against a floor of 5500. Zero would be the opposite fact —
    // an agent rated into the ground.
    const noEntry = {
      kind: "excluded",
      agent_id: "agt_new",
      agent_name: "fresh.agent",
      reason: "no endpoint bound",
      reason_code: "unbound_endpoint",
      lower_bound_bps: null,
      floor_bps: 5500,
    };
    // Both kept, because both are real backend answers…
    const ratedToZero = { ...noEntry, lower_bound_bps: 0 };
    const { kept } = screenNotices([noEntry, ratedToZero]);
    // …and the screen narrows rather than normalizes, so the caller can still
    // tell them apart afterwards. A screen that "helpfully" coerced null to 0
    // would put "0 bps against a 5500 floor" beside an agent that passed the
    // floor — a contradiction the buyer cannot resolve and we cannot defend.
    expect(kept?.map((n) => n.lower_bound_bps)).toEqual([null, 0]);
    // Absent is the third distinct case: a backend predating the field.
    const { lower_bound_bps: _drop, ...noField } = noEntry;
    expect(accepts({ ...valid, notices: [noField] })).toBe(true);
  });

  /**
   * `kind` and `reason_code` are both open vocabularies, and must stay so.
   *
   * Each is a string the backend may extend. A notice whose kind or code this
   * build has no arm for is still a floor action the buyer should see, next
   * to the backend's own `reason` prose; set-checking either would mean a
   * backend adding a fifth kind blanks the whole plan card on every older
   * frontend — trading a rendered plan for no plan, to gain nothing.
   */
  it("keeps an unknown reason_code and an unknown kind alike, as data", () => {
    const futureCode = { ...notice, reason_code: "floor_raised_by_operator" };
    const futureKind = { ...notice, kind: "reshuffled" };
    expect(screenNotices([futureCode, futureKind])).toEqual({
      kept: [futureCode, futureKind],
      dropped: 0,
    });
    // The vocabulary is open; the type is not. A non-string code would reach
    // a comparison as an object and match nothing, which is the one outcome
    // worse than an unknown string — so that notice is dropped, and counted.
    const objectCode = { ...notice, reason_code: { code: "below_floor" } };
    expect(screenNotices([objectCode])).toEqual({ kept: [], dropped: 1 });
  });

  it("accepts a null notices list but rejects one that is not a list", () => {
    // Null is how FastAPI serializes the unset Optional, and it is the exact
    // payload the common path produces: every routed agent cleared the floor,
    // so the floor did nothing and has nothing to report. That must never be
    // an error state — it is the good outcome.
    expect(accepts({ ...valid, notices: null })).toBe(true);
    // A non-list is a different story: the plan card maps it, and an error
    // envelope or a keyed object arriving here would throw mid-render rather
    // than surface as the failed read it is.
    expect(accepts({ ...valid, notices: { 0: notice } })).toBe(false);
    // A list holding something that is not a notice costs only that item.
    expect(screenNotices([notice.reason])).toEqual({ kept: [], dropped: 1 });
  });

  // `planner_fallback` is additive like the floor fields: true on a plan the
  // backend built without the planner, false on the planner's own and on every
  // demo-kit plan, and absent from a backend predating it.
  it("accepts the planner fallback flag true, false, null or absent", () => {
    expect(accepts({ ...valid, planner_fallback: true })).toBe(true);
    expect(accepts({ ...valid, planner_fallback: false })).toBe(true);
    // Null is FastAPI's serialization of an unset Optional.
    expect(accepts({ ...valid, planner_fallback: null })).toBe(true);
    // `valid` carries no flag at all, which is the pre-field backend.
    expect("planner_fallback" in valid).toBe(false);
    expect(accepts(valid)).toBe(true);
  });

  it("rejects a planner fallback flag that is not a boolean", () => {
    // The string "false" is the dangerous one: truthy, so it would put the
    // fallback notice on a plan the planner built itself.
    const wrong: unknown[] = ["false", "true", 1, 0, {}, []];
    for (const planner_fallback of wrong) {
      expect(
        accepts({ ...valid, planner_fallback }),
        JSON.stringify(planner_fallback),
      ).toBe(false);
    }
  });
});

describe("screenDecomposeResponse — the orchestrator v2 fields", () => {
  const step = {
    agent_id: "code.gen",
    rationale: "codes",
    est_price_usdc: 0.03,
    est_eta_seconds: 4.5,
  };
  const valid = {
    plan_id: "pln_v2",
    intent: "tetris",
    steps: [step],
    total_usdc: 0.03,
    total_eta: 4.5,
  };
  const spec = {
    goal: "A playable tetris game",
    deliverable: "One HTML file",
    constraints: ["No external libraries"],
    done_criteria: ["Pieces rotate", "Lines clear"],
    summary: "Build a tetris game as one HTML file.",
  };
  const screen = (v: unknown) => screenDecomposeResponse(v);

  it("keeps a plan from a backend predating every v2 field", () => {
    const plan = screen(valid);
    expect(plan).not.toBeNull();
    expect(plan?.understood_as).toBeUndefined();
    expect(plan?.guard).toBeUndefined();
    expect(plan?.models).toBeUndefined();
  });

  it("keeps a step's tier and model, and their null and absent forms", () => {
    for (const extra of [
      { tier: "low", model: "claude-haiku-4-5" },
      { tier: null, model: null },
      // A tier this build has no badge for is still a plan to pay for.
      { tier: "extreme" },
      {},
    ]) {
      expect(
        screen({ ...valid, steps: [{ ...step, ...extra }] }),
        JSON.stringify(extra),
      ).not.toBeNull();
    }
  });

  it("keeps a step's executor, and its null and absent forms", () => {
    for (const executor of ["built_in", "external", "a_new_kind", null]) {
      expect(
        screen({ ...valid, steps: [{ ...step, executor }] }),
        String(executor),
      ).not.toBeNull();
    }
  });

  it("rejects a step whose executor is not a string", () => {
    // It decides whether a Claude model is claimed for the step.
    for (const executor of [true, 1, { kind: "external" }]) {
      expect(
        screen({ ...valid, steps: [{ ...step, executor }] }),
        JSON.stringify(executor),
      ).toBeNull();
    }
  });

  it("rejects a step whose tier or model is not a string", () => {
    // Both render as text on the card; an object there throws during render.
    for (const extra of [
      { tier: 2 },
      { tier: { name: "low" } },
      { model: { id: "claude-opus-5-5" } },
      { model: true },
    ]) {
      expect(
        screen({ ...valid, steps: [{ ...step, ...extra }] }),
        JSON.stringify(extra),
      ).toBeNull();
    }
  });

  it("keeps a well-formed brief, check and model list", () => {
    const plan = screen({
      ...valid,
      tier: "moderate",
      understood_as: spec,
      guard: { verdict: "allow", tier: "moderate", reasons: [] },
      models: {
        planner: "claude-opus-5-5",
        improver: "claude-sonnet-5-5",
        guard: "jev-1.13.0",
      },
    });
    expect(plan?.understood_as).toEqual(spec);
    expect(plan?.guard?.tier).toBe("moderate");
    expect(plan?.models?.planner).toBe("claude-opus-5-5");
    expect(plan?.tier).toBe("moderate");
  });

  it("keeps a null brief, which means the request was planned as written", () => {
    const plan = screen({ ...valid, understood_as: null });
    expect(plan).not.toBeNull();
    expect(plan?.understood_as).toBeNull();
  });

  // The brief, the check and the model list say how the plan was made; none
  // of them is what the buyer pays for. A malformed one is dropped and the
  // plan kept, as a malformed floor notice is — never the whole plan lost.
  it("drops a malformed brief but keeps the plan", () => {
    for (const bad of [
      { ...spec, goal: 1 },
      { ...spec, constraints: "none" },
      { ...spec, done_criteria: [1, 2] },
      { ...spec, summary: undefined },
      "build tetris",
      [spec],
    ]) {
      const plan = screen({ ...valid, understood_as: bad });
      expect(plan, JSON.stringify(bad)).not.toBeNull();
      expect(plan?.understood_as, JSON.stringify(bad)).toBeUndefined();
    }
  });

  it("drops a malformed check or model list but keeps the plan", () => {
    const plan = screen({
      ...valid,
      guard: { verdict: 1, tier: "low" },
      models: { planner: { id: "x" } },
      tier: 3,
    });
    expect(plan).not.toBeNull();
    expect(plan?.guard).toBeUndefined();
    expect(plan?.models).toBeUndefined();
    expect(plan?.tier).toBeUndefined();
  });

  it("keeps the per-tier models and the planning stages", () => {
    const tiers = {
      low: "claude-haiku-4-5",
      moderate: "claude-sonnet-5-5",
      complex: "claude-opus-5-5",
    };
    const stages = [
      { stage: "guard", msg: "Request checked by jev (tier: low)" },
      { stage: "plan", msg: "Planned by Claude Opus 5.5 (effort low)" },
    ];
    const plan = screen({
      ...valid,
      models: { planner: "claude-opus-5-5", tiers },
      stages,
    });
    expect(plan?.models?.tiers).toEqual(tiers);
    expect(plan?.stages).toEqual(stages);
  });

  it("drops a malformed tier map, and a stage that is not one", () => {
    const plan = screen({
      ...valid,
      models: { planner: "claude-opus-5-5", tiers: { low: 1 } },
      stages: [{ stage: "plan", msg: "Planned" }, { stage: 2, msg: "x" }, "y"],
    });
    expect(plan).not.toBeNull();
    expect(plan?.models).toBeUndefined();
    expect(plan?.stages).toEqual([{ stage: "plan", msg: "Planned" }]);
    expect(screen({ ...valid, stages: "guard" })?.stages).toBeUndefined();
  });

  it("drops a check whose reasons are not a list of strings", () => {
    const plan = screen({
      ...valid,
      guard: { verdict: "allow", reasons: "fine" },
    });
    expect(plan?.guard).toBeUndefined();
  });
});

describe("isTraceLine — stage, tier and model", () => {
  const line = {
    t: "00.100",
    level: "exec",
    msg: "Planned by Claude Opus 5.5",
  };

  it("accepts them as strings, null, or absent", () => {
    expect(isTraceLine(line)).toBe(true);
    expect(
      isTraceLine({ ...line, stage: "plan", tier: "complex", model: "x" }),
    ).toBe(true);
    expect(isTraceLine({ ...line, stage: null, tier: null, model: null })).toBe(
      true,
    );
  });

  it("rejects one that is not a string", () => {
    expect(isTraceLine({ ...line, stage: 1 })).toBe(false);
    expect(isTraceLine({ ...line, tier: {} })).toBe(false);
    expect(isTraceLine({ ...line, model: ["claude"] })).toBe(false);
  });
});

describe("isReputationInfo", () => {
  const valid = {
    agent_id: "agt_01",
    smoothed_bps: 7000,
    lower_bound_bps: 5677,
    avg_bps: 0,
    count: 0,
    weight: 0,
    disputed: 0,
    dispute_rate_bps: 0,
    source: "prior",
  };

  it("accepts a valid row, with or without the degraded flag", () => {
    expect(isReputationInfo(valid)).toBe(true);
    expect(isReputationInfo({ ...valid, degraded: false })).toBe(true);
    expect(isReputationInfo({ ...valid, degraded: true })).toBe(true);
  });

  it("rejects a non-boolean degraded flag (a truthy string reads as true)", () => {
    expect(isReputationInfo({ ...valid, degraded: "false" })).toBe(false);
    expect(isReputationInfo({ ...valid, degraded: 0 })).toBe(false);
  });

  it("rejects a missing weight or dispute rate (both feed evidence sums)", () => {
    const { weight: _w, ...noWeight } = valid;
    expect(isReputationInfo(noWeight)).toBe(false);
    const { dispute_rate_bps: _d, ...noRate } = valid;
    expect(isReputationInfo(noRate)).toBe(false);
  });

  it("accepts a source this build does not know, as data", () => {
    expect(isReputationInfo({ ...valid, source: "cached" })).toBe(true);
  });

  it("rejects a missing or non-string source", () => {
    const { source: _drop, ...missing } = valid;
    expect(isReputationInfo(missing)).toBe(false);
    expect(isReputationInfo({ ...valid, source: 1 })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isReputationInfo(null)).toBe(false);
    expect(isReputationInfo([valid])).toBe(false);
  });
});

describe("screenReputationBatch", () => {
  const rep = {
    agent_id: "agt_01",
    smoothed_bps: 7000,
    lower_bound_bps: 5677,
    avg_bps: 0,
    count: 0,
    weight: 0,
    disputed: 0,
    dispute_rate_bps: 0,
    source: "prior",
  };
  const valid = {
    reputations: { agt_01: rep },
    floor_bps: 5500,
    prior_bps: 7000,
  };

  /** The ids of the entries a screen kept, or null when it rejected. */
  const keptIds = (v: unknown) => {
    const batch = screenReputationBatch(v);
    return batch && Object.keys(batch.reputations);
  };
  /** Whether this one entry survives the screen beside a healthy one. The
   * batch itself must always survive: a bad entry is dropped, never the batch. */
  const keeps = (entry: unknown) => {
    const ids = keptIds({
      ...valid,
      reputations: { agt_01: rep, agt_02: entry },
    });
    expect(ids).not.toBeNull();
    return ids?.length === 2;
  };

  it("keeps a valid batch (empty reputations included), nothing dropped", () => {
    const batch = screenReputationBatch(valid);
    expect(batch).toEqual(valid);
    expect(batch && droppedCount(batch)).toBe(0);
    expect(screenReputationBatch({ ...valid, reputations: {} })).toEqual({
      ...valid,
      reputations: {},
    });
  });

  it("rejects a batch without a numeric floor_bps or prior_bps", () => {
    expect(screenReputationBatch({ ...valid, floor_bps: undefined })).toBe(
      null,
    );
    expect(screenReputationBatch({ ...valid, prior_bps: "7000" })).toBe(null);
  });

  it("rejects a batch whose reputations are not a map", () => {
    expect(screenReputationBatch({ ...valid, reputations: [rep] })).toBe(null);
    expect(screenReputationBatch(null)).toBe(null);
  });

  it("drops an entry with a non-numeric smoothed_bps", () => {
    expect(keeps({ ...rep, smoothed_bps: null })).toBe(false);
  });

  it("drops a non-numeric disputed count (sorted on, NaN scrambles order)", () => {
    expect(keeps({ ...rep, disputed: "0" })).toBe(false);
    const { disputed: _drop, ...missing } = rep;
    expect(keeps(missing)).toBe(false);
  });

  it("drops an entry with no avg_bps", () => {
    const { avg_bps: _drop, ...missing } = rep;
    expect(keeps(missing)).toBe(false);
  });

  it("keeps an entry whose source this build does not know, as data", () => {
    const cached = { ...rep, source: "cached" };
    const batch = screenReputationBatch({
      ...valid,
      reputations: { agt_01: cached },
    });
    expect(batch?.reputations.agt_01).toEqual(cached);
  });

  it("drops an entry with no source, or a non-string one", () => {
    const { source: _drop, ...missing } = rep;
    expect(keeps(missing)).toBe(false);
    expect(keeps({ ...rep, source: null })).toBe(false);
  });

  it("keeps an on-chain sourced entry", () => {
    expect(
      keeps({ ...rep, source: "onchain", disputed: 2, avg_bps: 8100 }),
    ).toBe(true);
  });

  // The ledger read failed and the service answered with the prior: the batch
  // has to carry that flag through, and only as a real boolean.
  it("carries a degraded entry through and drops a non-boolean flag", () => {
    expect(keeps({ ...rep, degraded: true })).toBe(true);
    expect(keeps({ ...rep, degraded: "true" })).toBe(false);
  });

  it("drops only the unusable entry, keeps the rest, and counts the drop", () => {
    const batch = screenReputationBatch({
      ...valid,
      reputations: {
        agt_01: rep,
        agt_02: { ...rep, smoothed_bps: "7000" },
        agt_03: { ...rep, source: "cached" },
        agt_04: "unavailable",
      },
    });
    expect(batch && Object.keys(batch.reputations)).toEqual([
      "agt_01",
      "agt_03",
    ]);
    expect(batch?.floor_bps).toBe(5500);
    expect(batch && droppedCount(batch)).toBe(2);
  });
});

describe("isReputationParams", () => {
  const valid = {
    enabled: true,
    prior_bps: 7000,
    prior_weight_usdc: 12,
    floor_bps: 5500,
    max_rating_weight_usdc: 100,
    read_ttl_seconds: 15,
    wilson_z: 1,
    epoch_seconds: 604_800,
    decay_bps_per_epoch: 9250,
    max_decay_epochs: 96,
    contract_id: "CDCS",
    network: "testnet",
  };

  it("accepts a valid parameter set (extra keys tolerated)", () => {
    expect(isReputationParams({ ...valid, extra: 1 })).toBe(true);
  });

  it("rejects a missing epoch_seconds (divided by 86400)", () => {
    const { epoch_seconds: _drop, ...rest } = valid;
    expect(isReputationParams(rest)).toBe(false);
  });

  it("rejects a missing decay_bps_per_epoch (divided by 100)", () => {
    const { decay_bps_per_epoch: _drop, ...rest } = valid;
    expect(isReputationParams(rest)).toBe(false);
  });

  it("rejects non-numeric smoothing inputs that would render ★ NaN", () => {
    expect(isReputationParams({ ...valid, prior_weight_usdc: "12" })).toBe(
      false,
    );
    expect(isReputationParams({ ...valid, wilson_z: null })).toBe(false);
    expect(isReputationParams({ ...valid, floor_bps: undefined })).toBe(false);
  });

  it("rejects a non-string contract_id or network", () => {
    expect(isReputationParams({ ...valid, contract_id: 7 })).toBe(false);
    expect(isReputationParams({ ...valid, network: null })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isReputationParams(null)).toBe(false);
    expect(isReputationParams([])).toBe(false);
  });
});

describe("isArtifactResponse", () => {
  const artifact = {
    title: "Tetris",
    summary: "playable tetris",
    files: [{ path: "index.html", language: "html", content: "<html/>" }],
    entry: "index.html",
    preview_html: "<html/>",
  };

  it("accepts a sealed artifact and a null artifact", () => {
    expect(
      isArtifactResponse({ artifact, charge_tx: "abc", proof_tx: null }),
    ).toBe(true);
    expect(isArtifactResponse({ artifact: null })).toBe(true);
  });

  it("rejects an artifact whose files entries lack string content", () => {
    const bad = { ...artifact, files: [{ path: "index.html", content: 42 }] };
    expect(isArtifactResponse({ artifact: bad })).toBe(false);
  });

  // The live shape of an external operator's artifact
  // (tsk_7e1c369cebaf41b3, calculatorai, 2026-09-30): the backend rebuilds
  // its files from `path` and `content` and drops `language`, and there is
  // no `entry` or `summary`. Refusing it blanked the trace with "malformed
  // response".
  const external = {
    title: "Add 250 and 750, then multiply the result by 3",
    files: [{ path: "report.html", content: "<!doctype html><p>3000</p>" }],
    preview_html: "<!doctype html><p>3000</p>",
  };

  it("accepts an external agent's artifact, whose files carry no language", () => {
    expect(
      isArtifactResponse({ artifact: external, charge_tx: "a", proof_tx: "b" }),
    ).toBe(true);
  });

  it("accepts a file set that mixes declared and undeclared languages", () => {
    const mixed = {
      ...artifact,
      files: [artifact.files[0], { path: "notes.txt", content: "plain" }],
    };
    expect(isArtifactResponse({ artifact: mixed })).toBe(true);
  });

  it("rejects a language of the wrong type (the viewer lowercases it)", () => {
    for (const language of [42, true, ["html"], { name: "html" }]) {
      const bad = {
        ...artifact,
        files: [{ path: "app.tsx", language, content: "x" }],
      };
      expect(isArtifactResponse({ artifact: bad })).toBe(false);
    }
  });

  it("rejects a file missing its path or its content, language or not", () => {
    for (const file of [
      { content: "x" },
      { path: "report.html" },
      { path: 7, content: "x" },
      { path: "report.html", content: null },
    ]) {
      expect(
        isArtifactResponse({ artifact: { ...external, files: [file] } }),
      ).toBe(false);
    }
  });

  it("rejects a file entry that is not an object", () => {
    for (const file of ["report.html", 3, null, ["report.html", "x"]]) {
      expect(
        isArtifactResponse({ artifact: { ...external, files: [file] } }),
      ).toBe(false);
    }
  });

  it("rejects a non-string entry or summary", () => {
    expect(
      isArtifactResponse({ artifact: { ...artifact, entry: ["index.html"] } }),
    ).toBe(false);
    expect(
      isArtifactResponse({ artifact: { ...artifact, summary: { t: "x" } } }),
    ).toBe(false);
  });

  it("accepts an artifact with no entry or summary (both render behind a fallback)", () => {
    const { entry: _e, summary: _s, ...rest } = artifact;
    expect(isArtifactResponse({ artifact: rest })).toBe(true);
  });

  it("accepts an external artifact carrying any one of title, files or preview", () => {
    const { title, files, preview_html } = external;
    for (const only of [
      { title },
      { files },
      { preview_html },
      { files: [] },
    ]) {
      expect(isArtifactResponse({ artifact: only })).toBe(true);
    }
  });

  it("rejects an artifact that delivers none of title, files or preview", () => {
    // The backend answers `artifact: null` for this; an empty object is not
    // an artifact, and the viewer would draw a blank one.
    expect(isArtifactResponse({ artifact: {} })).toBe(false);
    expect(
      isArtifactResponse({ artifact: { summary: "s", entry: "index.html" } }),
    ).toBe(false);
  });

  it("rejects a title, preview or file list of the wrong type", () => {
    for (const bad of [
      { ...external, title: 42 },
      { ...external, preview_html: { html: "<p/>" } },
      { ...external, files: "report.html" },
      { ...external, files: { path: "report.html", content: "x" } },
    ]) {
      expect(isArtifactResponse({ artifact: bad })).toBe(false);
    }
  });

  it("rejects an artifact that is not an object", () => {
    for (const artifact of ["<html/>", 7, ["report.html"], true]) {
      expect(isArtifactResponse({ artifact })).toBe(false);
    }
  });

  it("rejects non-object payloads", () => {
    expect(isArtifactResponse(null)).toBe(false);
    expect(isArtifactResponse("gateway timeout")).toBe(false);
  });
});

describe("isStellarNetworkInfo", () => {
  const valid = {
    network: "testnet",
    rpc_url: "https://soroban-testnet.stellar.org",
    network_passphrase: "Test SDF Network ; September 2015",
    admin: "GABC",
    contracts: { reputation: "CDCS", escrow: "CAAA" },
    asset: "USDC",
    asset_sac: "CBBB12345678",
  };

  it("accepts a valid payload (empty contracts included)", () => {
    expect(isStellarNetworkInfo(valid)).toBe(true);
    expect(isStellarNetworkInfo({ ...valid, contracts: {} })).toBe(true);
  });

  it("rejects non-string contract ids", () => {
    expect(
      isStellarNetworkInfo({ ...valid, contracts: { reputation: 7 } }),
    ).toBe(false);
  });

  it("rejects a missing asset_sac", () => {
    const { asset_sac: _drop, ...rest } = valid;
    expect(isStellarNetworkInfo(rest)).toBe(false);
  });
});

describe("isAuthorizeBuild", () => {
  const valid = { xdr: "AAAAAgAAAAB…", expires_at: 1_764_000_000 };

  it("accepts a build envelope (extra keys tolerated)", () => {
    expect(isAuthorizeBuild({ ...valid, extra: 1 })).toBe(true);
  });

  it("accepts a build with no expires_at (the held-funds notice words around it)", () => {
    const { expires_at: _drop, ...rest } = valid;
    expect(isAuthorizeBuild(rest)).toBe(true);
  });

  // Read since escrow v2: it is when a buyer's held funds become reclaimable.
  it("rejects an expires_at that is not a number", () => {
    expect(isAuthorizeBuild({ ...valid, expires_at: "soon" })).toBe(false);
    expect(isAuthorizeBuild({ ...valid, expires_at: null })).toBe(false);
  });

  it("rejects a missing or non-string xdr (handed to the wallet to sign)", () => {
    const { xdr: _drop, ...rest } = valid;
    expect(isAuthorizeBuild(rest)).toBe(false);
    expect(isAuthorizeBuild({ ...valid, xdr: null })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isAuthorizeBuild(null)).toBe(false);
    expect(isAuthorizeBuild("AAAAAgAAAAB…")).toBe(false);
  });

  // Escrow v3 (S2-30): the version picks the pin, and the id is 32 bytes.
  it("accepts a v3 build with its escrow and 64-hex auth id", () => {
    expect(
      isAuthorizeBuild({
        ...valid,
        escrow_version: 3,
        escrow_contract: `C${"A".repeat(55)}`,
        auth_id_hex: "ab".repeat(32),
      }),
    ).toBe(true);
  });

  it("rejects a v3 build whose fields are the wrong type or width", () => {
    expect(isAuthorizeBuild({ ...valid, escrow_version: "3" })).toBe(false);
    expect(isAuthorizeBuild({ ...valid, escrow_version: 2.5 })).toBe(false);
    expect(isAuthorizeBuild({ ...valid, escrow_contract: 7 })).toBe(false);
    expect(isAuthorizeBuild({ ...valid, auth_id_hex: "ab".repeat(16) })).toBe(
      false,
    );
    expect(isAuthorizeBuild({ ...valid, auth_id_hex: "AB".repeat(32) })).toBe(
      false,
    );
  });
});

describe("isSubmitResult", () => {
  const valid = {
    hash: "9f2c1a",
    status: "SUCCESS",
    return_value: "00112233445566778899aabbccddeeff",
  };

  it("accepts a broadcast result, with and without the failure fields", () => {
    expect(isSubmitResult(valid)).toBe(true);
    expect(
      isSubmitResult({
        ...valid,
        status: "FAILED",
        diagnostic: "tx_bad_auth",
        explorer: "https://stellar.expert/…",
      }),
    ).toBe(true);
  });

  it("accepts any return_value, including none (bytesToHex takes anything)", () => {
    expect(isSubmitResult({ ...valid, return_value: [1, 2, 3] })).toBe(true);
    const { return_value: _drop, ...rest } = valid;
    expect(isSubmitResult(rest)).toBe(true);
  });

  it("rejects a missing hash (linked into the explorer URL)", () => {
    const { hash: _drop, ...rest } = valid;
    expect(isSubmitResult(rest)).toBe(false);
  });

  it("rejects a non-string status (branched on for SUCCESS)", () => {
    expect(isSubmitResult({ ...valid, status: 1 })).toBe(false);
  });

  it("rejects non-string diagnostic or explorer when present", () => {
    expect(isSubmitResult({ ...valid, diagnostic: { code: 1 } })).toBe(false);
    expect(isSubmitResult({ ...valid, explorer: 404 })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isSubmitResult(null)).toBe(false);
    expect(isSubmitResult([valid])).toBe(false);
  });
});

describe("isXdrResponse", () => {
  it("accepts a bare xdr envelope", () => {
    expect(isXdrResponse({ xdr: "AA" })).toBe(true);
  });

  it("rejects a missing or non-string xdr (handed to the wallet to sign)", () => {
    expect(isXdrResponse({})).toBe(false);
    expect(isXdrResponse({ xdr: 1 })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isXdrResponse(null)).toBe(false);
  });
});

describe("isRateXdrResponse", () => {
  const valid = {
    xdr: "AAAA",
    ledger_contract: `C${"L".repeat(55)}`,
    escrow_contract: `C${"E".repeat(55)}`,
    hold_id_hex: "ab".repeat(32),
    rating: 80,
  };

  it("accepts the rate build with the arguments it was built from", () => {
    expect(isRateXdrResponse(valid)).toBe(true);
    expect(isRateXdrResponse({ ...valid, rating: 0 })).toBe(true);
    expect(isRateXdrResponse({ ...valid, rating: 100 })).toBe(true);
  });

  // Each echoed argument is compared with what the buyer chose before the
  // wallet opens, so a missing one must not read as "matches nothing".
  it.each([
    ["no xdr", { xdr: undefined }],
    ["a numeric xdr", { xdr: 1 }],
    ["no ledger contract", { ledger_contract: undefined }],
    ["no escrow contract", { escrow_contract: null }],
    ["a short hold id", { hold_id_hex: "ab".repeat(16) }],
    ["an upper-case hold id", { hold_id_hex: "AB".repeat(32) }],
    ["a rating above 100", { rating: 101 }],
    ["a negative rating", { rating: -1 }],
    ["a fractional rating", { rating: 80.5 }],
    ["a rating as a string", { rating: "80" }],
  ])("rejects %s", (_, over) => {
    expect(isRateXdrResponse({ ...valid, ...over })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isRateXdrResponse(null)).toBe(false);
    expect(isRateXdrResponse([valid])).toBe(false);
  });
});

describe("isAgentIdAvailability", () => {
  it("accepts an available result and a taken one carrying its owner", () => {
    expect(isAgentIdAvailability({ available: true })).toBe(true);
    expect(
      isAgentIdAvailability({
        available: false,
        reason: "id_taken",
        owner: "GBVN3FUM3TPMZXNSBMEGBLYBM2QFGXN7QCZL4TWZ5PJ7V36E",
      }),
    ).toBe(true);
  });

  it("rejects a non-boolean available (a truthy string reads as free)", () => {
    expect(isAgentIdAvailability({ available: "yes" })).toBe(false);
  });

  it("rejects a non-string reason", () => {
    expect(isAgentIdAvailability({ available: true, reason: 5 })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isAgentIdAvailability(null)).toBe(false);
  });
});

describe("isSyncResponse", () => {
  it("accepts a numeric synced count", () => {
    expect(isSyncResponse({ synced: 3 })).toBe(true);
  });

  it("rejects a missing or non-numeric synced count (rendered as a count)", () => {
    expect(isSyncResponse({ synced: "3" })).toBe(false);
    expect(isSyncResponse({})).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isSyncResponse(null)).toBe(false);
  });
});

describe("isBindChallenge", () => {
  const challenge = {
    agent_id: "orizon_batch",
    nonce: "n_7f3a91",
    message:
      "orizon-bind:v1:orizon_batch:https://agent.example.com/run:n_7f3a91",
    expires_at: "2026-09-15T12:00:30Z",
    ttl_seconds: 30,
    request_id: "req_01",
  };

  it("accepts a full challenge, extra envelope keys included", () => {
    expect(isBindChallenge(challenge)).toBe(true);
  });

  it("accepts either timestamp serialization the contract allows", () => {
    expect(isBindChallenge({ ...challenge, expires_at: 1_789_000_000 })).toBe(
      true,
    );
  });

  it("rejects a missing message (the wallet would sign 'undefined')", () => {
    const { message: _drop, ...rest } = challenge;
    expect(isBindChallenge(rest)).toBe(false);
  });

  it("rejects a missing nonce (matched against the message tail)", () => {
    const { nonce: _drop, ...rest } = challenge;
    expect(isBindChallenge(rest)).toBe(false);
  });

  it("rejects a non-numeric ttl (counts down as NaN)", () => {
    expect(isBindChallenge({ ...challenge, ttl_seconds: "30" })).toBe(false);
  });

  it("rejects a null expires_at that would render as Invalid Date", () => {
    expect(isBindChallenge({ ...challenge, expires_at: null })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isBindChallenge(null)).toBe(false);
    expect(isBindChallenge([challenge])).toBe(false);
  });
});

describe("isAgentBinding", () => {
  const binding = {
    agent_id: "orizon_batch",
    endpoint_url: "https://agent.example.com/run",
    owner: "GBVN3FUM3TPMZXNSBMEGBLYBM2QFGXN7QCZL4TWZ5PJ7V36E",
    bound_at: "2026-09-15T12:00:00Z",
    replaced: false,
  };

  it("accepts a first binding and a replacement", () => {
    expect(isAgentBinding(binding)).toBe(true);
    expect(isAgentBinding({ ...binding, replaced: true })).toBe(true);
  });

  it("accepts an epoch bound_at", () => {
    expect(isAgentBinding({ ...binding, bound_at: 1_789_000_000 })).toBe(true);
  });

  it("rejects a non-boolean replaced (the string 'false' reads as true)", () => {
    expect(isAgentBinding({ ...binding, replaced: "false" })).toBe(false);
  });

  it("rejects a missing replaced flag (hides an overwritten route)", () => {
    const { replaced: _drop, ...rest } = binding;
    expect(isAgentBinding(rest)).toBe(false);
  });

  it("rejects a missing endpoint_url or owner", () => {
    const { endpoint_url: _url, ...noUrl } = binding;
    const { owner: _owner, ...noOwner } = binding;
    expect(isAgentBinding(noUrl)).toBe(false);
    expect(isAgentBinding(noOwner)).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isAgentBinding(null)).toBe(false);
  });
});

describe("isEndpointCheck", () => {
  it("accepts an allowed verdict and a refusal carrying its rule", () => {
    expect(isEndpointCheck({ allowed: true, rule: null, message: null })).toBe(
      true,
    );
    expect(
      isEndpointCheck({
        allowed: false,
        rule: "loopback",
        message: "loopback addresses cannot be reached from the registry",
      }),
    ).toBe(true);
  });

  it("accepts a verdict that omits rule and message entirely", () => {
    expect(isEndpointCheck({ allowed: true })).toBe(true);
  });

  it("rejects a non-boolean allowed (a truthy string reads as permitted)", () => {
    expect(isEndpointCheck({ allowed: "false" })).toBe(false);
  });

  it("rejects a non-string rule", () => {
    expect(isEndpointCheck({ allowed: false, rule: 7 })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isEndpointCheck(null)).toBe(false);
  });
});

describe("isBindErrorCode", () => {
  it("accepts every code the bind envelope is documented to carry", () => {
    for (const code of [
      "agent_not_found",
      "not_agent_owner",
      "challenge_invalid",
      "endpoint_not_allowed",
      "signature_malformed",
      "registry_unavailable",
      "binding_not_found",
      "rate_limited",
    ]) {
      expect(isBindErrorCode(code)).toBe(true);
    }
  });

  it("rejects a code the contract does not name", () => {
    expect(isBindErrorCode("id_taken")).toBe(false);
    expect(isBindErrorCode("")).toBe(false);
  });

  it("rejects a missing or non-string code", () => {
    expect(isBindErrorCode(undefined)).toBe(false);
    expect(isBindErrorCode(404)).toBe(false);
  });
});

describe("known-value narrowing (lib/types)", () => {
  // The wire fields are any string; these are how a component narrows one
  // before indexing a per-value map, and they must name exactly the values
  // this build has copy for — no more, no fewer.
  it("narrows each known value, and nothing else", () => {
    const cases: [(v: string) => boolean, readonly string[]][] = [
      [isAgentStatus, AGENT_STATUSES],
      [isAgentSource, AGENT_SOURCES],
      [isReputationSource, REPUTATION_SOURCES],
      [isPlanFloorNoticeKind, PLAN_FLOOR_NOTICE_KINDS],
    ];
    for (const [narrow, known] of cases) {
      for (const v of known) expect(narrow(v), v).toBe(true);
      for (const v of ["", "suspended", "ONCHAIN", "prior ", "delisted"])
        expect(narrow(v), v).toBe(false);
    }
    expect(AGENT_STATUSES).toEqual(["online", "idle", "offline"]);
    expect(AGENT_SOURCES).toEqual(["seeded", "onchain"]);
    expect(REPUTATION_SOURCES).toEqual(["onchain", "prior"]);
    expect(PLAN_FLOOR_NOTICE_KINDS).toEqual([
      "excluded",
      "substituted",
      "degraded",
    ]);
  });
});

describe("screenDecomposeResponse — exact pricing fields", () => {
  const step = {
    agent_id: "agt_11c0",
    rationale: "builds the page",
    est_price_usdc: 0.054,
    price_stroops: 540_000,
    est_eta_seconds: 4.5,
  };
  const valid = {
    plan_id: "pln_px",
    intent: "landing page",
    steps: [step],
    total_usdc: 0.054,
    total_stroops: 540_000,
    asset: { code: "XLM", issuer: null, decimals: 7 },
    total_eta: 4.5,
  };
  const screen = (v: unknown) => screenDecomposeResponse(v);

  it("keeps a plan priced in stroops, its total and its asset", () => {
    const plan = screen(valid);
    expect(plan?.steps[0].price_stroops).toBe(540_000);
    expect(plan?.total_stroops).toBe(540_000);
    expect(plan?.asset).toEqual({ code: "XLM", issuer: null, decimals: 7 });
  });

  it("accepts stroops sent as a digit string", () => {
    const plan = screen({
      ...valid,
      steps: [{ ...step, price_stroops: "540000" }],
      total_stroops: "540000",
    });
    expect(plan).not.toBeNull();
  });

  it("keeps a plan from a backend that predates the stroops fields", () => {
    const { price_stroops: _p, ...legacyStep } = step;
    const { total_stroops: _t, asset: _a, ...legacy } = valid;
    expect(screen({ ...legacy, steps: [legacyStep] })).not.toBeNull();
  });

  it("keeps a plan that has dropped the legacy float fields", () => {
    const { est_price_usdc: _p, ...exactStep } = step;
    const { total_usdc: _t, ...exact } = valid;
    expect(screen({ ...exact, steps: [exactStep] })).not.toBeNull();
  });

  it("rejects a step with no readable price at all", () => {
    const { est_price_usdc: _p, ...exactStep } = step;
    expect(
      screen({ ...valid, steps: [{ ...exactStep, price_stroops: 0.5 }] }),
    ).toBeNull();
    expect(
      screen({ ...valid, steps: [{ ...exactStep, price_stroops: null }] }),
    ).toBeNull();
  });

  it("rejects a malformed stroop price rather than guessing one", () => {
    // A legacy figure beside it is no excuse: the two would disagree.
    for (const bad of [-1, 1.5, "1.5", "12abc", true]) {
      expect(
        screen({ ...valid, steps: [{ ...step, price_stroops: bad }] }),
      ).toBeNull();
    }
    expect(screen({ ...valid, total_stroops: "-3" })).toBeNull();
  });

  it("drops an unusable asset and keeps the plan", () => {
    for (const bad of [
      "XLM",
      { issuer: null },
      { code: 7 },
      { code: "XLM", decimals: "7" },
    ]) {
      const plan = screen({ ...valid, asset: bad });
      expect(plan).not.toBeNull();
      expect(plan?.asset).toBeUndefined();
    }
  });
});

describe("isTask — the run's exact bill", () => {
  const task = {
    id: "task_1",
    intent: "x",
    agents: 1,
    spent: 0.054,
    status: "complete",
    started: "now",
  };

  it("accepts spent_stroops as whole stroops, null, or absent", () => {
    expect(isTask({ ...task, spent_stroops: 540_000 })).toBe(true);
    expect(isTask({ ...task, spent_stroops: null })).toBe(true);
    expect(isTask(task)).toBe(true);
  });

  it("refuses a bill that is not whole stroops", () => {
    expect(isTask({ ...task, spent_stroops: 1.5 })).toBe(false);
    expect(isTask({ ...task, spent_stroops: -1 })).toBe(false);
  });
});

describe("taskSpent", () => {
  it("prefers the exact bill, and falls back to the legacy float", () => {
    expect(taskSpent({ spent: 0.054, spent_stroops: 540_001 })).toBe(540_001n);
    expect(taskSpent({ spent: 0.054 })).toBe(540_000n);
    expect(taskSpent({ spent: 0.054, spent_stroops: null })).toBe(540_000n);
  });
});

describe("screenDecomposeResponse — a step's selection record", () => {
  const step = {
    agent_id: "agt_01h8",
    rationale: "writes the copy",
    price_stroops: 1_000_000,
    est_eta_seconds: 3,
  };
  const plan = (extra: Record<string, unknown>) => ({
    plan_id: "pln_1a2b3c4d",
    intent: "launch copy",
    steps: [{ ...step, ...extra }],
    total_usdc: 0.1,
    total_eta: 3,
  });

  // The whole point of leaving `selection` out of the step guard: one bad
  // record must never cost the buyer a plan they can pay for.
  it("keeps a plan whose step carries a malformed selection", () => {
    for (const selection of [
      "chosen",
      42,
      [],
      { role: "copy", reason: "r", path: "planner", candidates: "all" },
      { role: "copy", reason: "r", path: "planner", candidates: [{}] },
    ]) {
      const screened = screenDecomposeResponse(plan({ selection }));
      expect(screened, JSON.stringify(selection)).not.toBeNull();
      expect(readStepSelection(screened?.steps[0].selection)).toBeNull();
    }
  });

  it("keeps a plan from a backend predating roles and selections", () => {
    const screened = screenDecomposeResponse(plan({}));
    expect(screened?.steps[0].selection).toBeUndefined();
    expect(screened?.steps[0].role).toBeUndefined();
  });

  it("hands a well-formed selection through for the card to read", () => {
    const selection = {
      role: "copy",
      reason: "strongest delivery record",
      path: "planner",
      candidates: [{ agent_id: "agt_01h8", eligible: true, chosen: true }],
    };
    const screened = screenDecomposeResponse(plan({ role: "copy", selection }));
    expect(readStepSelection(screened?.steps[0].selection)?.rows).toHaveLength(
      1,
    );
  });
});

describe("isAgentSelectionSummary", () => {
  const summary = {
    agent_id: "weather_bot",
    window_days: 30,
    shortlisted: 5,
    chosen: 2,
    not_chosen: 3,
    excluded: 4,
    not_chosen_reasons: { outscored: 2, fit: 1 },
    exclusion_reasons: { not_shortlisted: 3, canary_cap: 1 },
  };

  it("accepts the summary, and one without either reason map", () => {
    expect(isAgentSelectionSummary(summary)).toBe(true);
    const { not_chosen_reasons: _n, exclusion_reasons: _e, ...bare } = summary;
    expect(isAgentSelectionSummary(bare)).toBe(true);
  });

  // A reason this build has no wording for is still a count to show.
  it("accepts reason codes it does not know", () => {
    expect(
      isAgentSelectionSummary({
        ...summary,
        exclusion_reasons: { solar_flare: 1 },
      }),
    ).toBe(true);
  });

  it.each([
    ["no agent id", { agent_id: undefined }],
    ["a string count", { chosen: "2" }],
    ["a negative count", { excluded: -1 }],
    ["a fractional count", { not_chosen: 1.5 }],
    ["no window", { window_days: undefined }],
    ["a reason map that is a list", { exclusion_reasons: [1, 2] }],
    ["a reason count that is a string", { not_chosen_reasons: { fit: "1" } }],
  ])("rejects %s", (_name, over) => {
    expect(isAgentSelectionSummary({ ...summary, ...over })).toBe(false);
  });

  it("rejects what is not a summary at all", () => {
    expect(isAgentSelectionSummary(null)).toBe(false);
    expect(isAgentSelectionSummary("<html>")).toBe(false);
    expect(isAgentSelectionSummary([summary])).toBe(false);
  });
});
