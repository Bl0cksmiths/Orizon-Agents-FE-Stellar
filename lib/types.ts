import type { PlanAsset } from "./money";
import type { Reconciliation } from "./reconcile";

/** The registry statuses this build has a tone for. A backend may add more,
 * so `Agent.status` is typed as any string: narrow with `isAgentStatus`
 * before indexing a per-status map, and render anything else neutrally. */
export const AGENT_STATUSES = ["online", "idle", "offline"] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];
export const isAgentStatus = (v: string): v is AgentStatus =>
  AGENT_STATUSES.some((k) => k === v);

export type Agent = {
  id: string;
  name: string;
  skills: string[];
  price: number;
  rep: number;
  /** One of `AGENT_STATUSES` today, but any string on the wire: one agent
   *  with a status this build does not know is still a listed agent. */
  status: string;
  runs: number;
  /**
   * Whether this agent is backed by a real Agno worker rather than a mock.
   *
   * An INTERNAL detail of the first-party catalog, and emphatically not a
   * provenance signal: `registry_sync` sets it false for every on-chain agent,
   * and the seeded catalog is a mix. Use `source` to tell an externally
   * registered agent from a seeded one.
   */
  real?: boolean;
  /** Registering wallet's G-address; on-chain indexed agents only, null for seeded. */
  owner?: string | null;
  /** Where the agent came from (`AgentSource` in the backend's app/schemas.py).
   *  The provenance signal of record. Absent on responses predating it. One of
   *  `AGENT_SOURCES` today, but any string on the wire: narrow with
   *  `isAgentSource` rather than assuming the two known values. */
  source?: string | null;
  /**
   * Whether an endpoint is bound. Tri-state: `null`/absent means the question
   * does not apply — a seeded agent runs on a worker inside the backend and
   * has no endpoint to bind, so `false` there would report a defect that is
   * not one. Only an on-chain agent can be meaningfully unbound.
   */
  bound?: boolean | null;
};

/** Where an agent came from: the first-party seeded catalog, or an on-chain
 *  registration by anyone (`AgentSource` in the backend's app/schemas.py). */
export const AGENT_SOURCES = ["seeded", "onchain"] as const;
export type AgentSource = (typeof AGENT_SOURCES)[number];
export const isAgentSource = (v: string): v is AgentSource =>
  AGENT_SOURCES.some((k) => k === v);

export type TaskStatus = "pending" | "running" | "complete" | "failed";

export type Task = {
  id: string;
  intent: string;
  agents: number;
  /** DEPRECATED — `spent_stroops` as a float of the asset. */
  spent: number;
  /** The run's bill in stroops: what a paid run's settle moved, or what a
   *  simulated run's delivered steps are priced at. Null while running and
   *  on a task written before it existed; read through `taskSpent`. */
  spent_stroops?: number | string | null;
  status: TaskStatus;
  started: string;
  /**
   * What happened to a paid run's money (`TaskSummary.settlement`); null on
   * a simulated run and absent on a backend that predates it. A run whose
   * settlement failed still finalizes `complete` when it delivered, so
   * `status` alone never says the money moved. Read through
   * `readSettlementState`, which reads a word it does not know as
   * `unconfirmed`.
   */
  settlement?: string | null;
  /**
   * What became of a paid run's attestation seal (`TaskSummary.seal`): null
   * when none was submitted (a simulated run, or one that paid nobody), and
   * absent on a backend that predates it. Any string on the wire; read
   * through `readSealState` (lib/seal-state.ts), which reads a word it does
   * not know as `unconfirmed`. See `SEAL_STATES`.
   */
  seal?: string | null;
  /** What the seal attests (`TaskSummary.seal_kind`), set together with
   * `seal`; any string on the wire, read through `readSealKind`. */
  seal_kind?: string | null;
};

export type PlanStep = {
  agent_id: string;
  agent_name?: string;
  rationale: string;
  /** DEPRECATED legacy price in whole units, kept by the backend for older
   *  clients. Read only through `planPricing`, which prefers
   *  `price_stroops` and converts this one the way the backend does. */
  est_price_usdc?: number;
  /** The step's price in integer stroops, fixed at plan time — exactly what
   *  a delivered step settles and an undelivered one returns. A JSON integer
   *  or a digit string. Absent from backends predating it. */
  price_stroops?: number | string | null;
  est_eta_seconds: number;
  rep_bps?: number | null;
  /** One of `REPUTATION_SOURCES` today, but any string on the wire. Absent
   *  or unknown reads as an estimate, never as on-chain evidence. */
  rep_source?: string | null;
  /** The reputation lower bound behind `rep_bps` — the number the routing
   * floor gates on, never the smoothed headline score. Null when the agent has
   * no reputation entry; absent from backends predating it, in which case the
   * step cannot be judged against the floor client-side. */
  rep_lower_bound_bps?: number | null;
  /** How many rated jobs back the score. Null or absent when unknown — never
   * read as zero, which would claim the agent has no rating history. */
  rep_count?: number | null;
  /** Share of this agent's rated jobs that were disputed, in bps. Null or
   * absent when unknown. */
  rep_dispute_rate_bps?: number | null;
  /** This step's own on-chain reputation read FAILED and the Bayesian prior
   * was served in its place. Not `degraded` below, which means re-admitted
   * under the floor by the starvation backstop; the per-step form of the
   * plan's `reputation_degraded`. Absent from backends predating it. */
  rep_degraded?: boolean;
  /** The designated kit agent this step replaced when the reputation floor
   * forced a substitution; absent/null on the normal path (story 3.02). */
  substituted_for?: string | null;
  /** True when the starvation backstop re-admitted this step below the
   * routing floor — kept workable, flagged as a degraded choice. */
  degraded?: boolean;
  /** How demanding the planner judged this step (`PlanStep.tier`): a built-in
   *  worker runs it on that tier's model. One of `TIERS` today, but any string
   *  on the wire; read through `readTier`, which shows no tier rather than a
   *  wrong one. Absent from backends predating it. */
  tier?: string | null;
  /** Who runs this step: one of the backend's built-in workers, or an
   *  external agent on its operator's own stack. Any string on the wire;
   *  read through `stepRunner`. Absent from backends predating it, and then
   *  no model is claimed for the step — only its tier is shown. */
  executor?: string | null;
  /** The model a built-in step runs on, by exact id. Null for an external
   *  agent, and when the backend does not name one. */
  model?: string | null;
  /** The earlier steps (1-based) whose outputs this step uses, as the
   *  planner states them. Null for a step that builds on nothing; absent
   *  from backends predating it. Read through `planInputs`. */
  inputs_from?: number[] | null;
  /** The role this step fills (`roles.py`'s vocabulary, such as `copy` or
   *  `build_web`). Null only on a plan stored before roles existed; absent
   *  from backends predating it. The card names the role from `selection`,
   *  which is where the record that chose the agent keeps it. */
  role?: string | null;
  /** Who was considered for this step, their numbers, who was chosen and
   *  why. NOT checked by the plan guard, so that one malformed record can
   *  never reject a plan the buyer can pay for: read it only through
   *  `readStepSelection` (lib/selection.ts), which sanitises it and returns
   *  null for anything it cannot trust. Absent from backends predating it. */
  selection?: StepSelection | null;
};

/**
 * The measured record behind one candidate's score (`Metrics` in the
 * backend's app/services/selection.py): the raw counts over its 30-day
 * window, then each score term in bps. Every field is optional on the wire
 * and read through `readStepSelection`.
 */
export type SelectionMetrics = {
  dispatches?: number;
  delivered?: number;
  counted_failures?: number;
  /** Delivered over counted dispatches, in bps; null with none counted. */
  delivered_bps?: number | null;
  p90_ms?: number | null;
  upheld_disputes?: number;
  settled_jobs?: number;
  /** Integer stroops as a decimal string: it can pass 2^53. */
  settled_stroops?: string;
  /** The upper bound on the dispute rate the score used, in bps. */
  dispute_ub_bps?: number;
  quality_lb_bps?: number | null;
  reliability_lb_bps?: number;
  speed_bps?: number;
  value_bps?: number;
  /** Where the quality term came from: `fresh`, `stale`, `cached`, `prior`,
   *  `superseded` or `unavailable` today, but any string on the wire. */
  verdict?: string;
};

/**
 * One agent considered for a step's role: S2-13's `Candidate.to_record()`
 * without `owner`, plus what the plan card needs to tell the shortlist from
 * the rest and the chosen agent from the shortlist.
 *
 * `eligible` is NOT "shortlisted": an agent that passed every gate but ranked
 * past the cut is eligible and carries `exclusion: "not_shortlisted"`. The
 * card splits on `shortlisted`.
 */
export type SelectionCandidate = {
  agent_id: string;
  agent_name?: string | null;
  role?: string;
  /** `built_in`, an admission state (`canary`, `admitted`, …), `off` or
   *  `unknown`; any string on the wire. */
  admission?: string;
  /** Composite score in bps (0..10_000); null when no quality verdict was
   *  usable, which the card reads as "new". */
  score?: number | null;
  lower_bound?: number | null;
  metrics?: SelectionMetrics;
  eligible: boolean;
  /** Why it is not on the shortlist: one of S2-13's codes today, but any
   *  string on the wire. Null for a shortlisted agent. */
  exclusion?: string | null;
  /** It filled the role's newcomer (exploration) slot. */
  exploration?: boolean;
  /** Its place among the role's gate-passing candidates, 1-based. */
  rank?: number | null;
  shortlisted?: boolean;
  chosen?: boolean;
  /** `built_in` or `external`; any string on the wire. */
  executor?: string | null;
};

/** How one plan step's agent was selected (`StepSelection` in the backend's
 *  app/schemas.py). */
export type StepSelection = {
  role: string;
  /** The planner's own reason, or the fixed sentence of a kit, fallback or
   *  legacy step. */
  reason: string;
  /** `planner`, `kit`, `fallback` or `legacy` today; any string on the wire. */
  path: string;
  /** The chosen agent filled the newcomer (exploration) slot. */
  exploration?: boolean;
  /** Shortlisted first, then the rest, capped by the backend. */
  candidates: SelectionCandidate[];
  /** Agents left off the shortlist beyond the ones listed in `candidates`. */
  excluded_more?: number;
};

/**
 * How the planner treated one agent over a window (`GET
 * /api/agents/{id}/selection`). Counts and codes only: no reason text and no
 * plan ids ever reach the operator route.
 *
 * Every plan step that considered the agent counts once, in exactly one of
 * `chosen`, `not_chosen` (shortlisted, another agent picked) or `excluded`
 * (considered, left off the shortlist), so `shortlisted` is
 * `chosen + not_chosen`.
 */
export type AgentSelectionSummary = {
  agent_id: string;
  window_days: number;
  shortlisted: number;
  chosen: number;
  not_chosen: number;
  excluded: number;
  /** Why it was shortlisted but not chosen, by code (`outscored`, `fit`,
   *  `exploration` today; any string on the wire). */
  not_chosen_reasons?: Record<string, number> | null;
  /** Why it was left off the shortlist, by S2-13 exclusion code. */
  exclusion_reasons?: Record<string, number> | null;
};

/** The notice kinds this build has copy and a mark for. A backend may add
 * more, so `PlanFloorNotice.kind` is typed as any string: narrow with
 * `isPlanFloorNoticeKind` before indexing a per-kind map, and give anything
 * else a neutral fallback rather than a missing one. */
export const PLAN_FLOOR_NOTICE_KINDS = [
  "excluded",
  "substituted",
  "degraded",
] as const;
export type PlanFloorNoticeKind = (typeof PLAN_FLOOR_NOTICE_KINDS)[number];
export const isPlanFloorNoticeKind = (v: string): v is PlanFloorNoticeKind =>
  PLAN_FLOOR_NOTICE_KINDS.some((k) => k === v);

/**
 * Why the floor acted on an agent (`ExclusionReason` in the backend's
 * app/schemas.py). A closed set, because each value renders as its own
 * sentence — an unrecognised one has no copy to show.
 *
 * `kind` and `reason_code` are orthogonal: `kind` is what happened to the
 * plan, this is why. An agent excluded for having no endpoint and one excluded
 * for failing the floor both arrive as `kind: "excluded"`.
 */
export type ExclusionReason =
  | "below_floor"
  | "unbound_endpoint"
  | "floor_relaxed"
  /** A bound agent whose endpoint failed its latest health check, left out
   *  while that failure is fresh (D-084). Not a reputation verdict: its
   *  `lower_bound_bps` is null on purpose. */
  | "unreachable_endpoint"
  /** A built-in agent whose worker would only simulate its step: left out
   *  so a buyer is never charged for simulated output. Routing policy, not
   *  a verdict about the agent. */
  | "simulated_worker"
  /** An operator's own agent, left out while plans use only the platform's
   *  built-in agents (`ROUTING_MODE=off`). Routing policy too. */
  | "external_not_routed"
  /** A vision step the planner proposed for a request with no image to
   *  read, dropped before the buyer authorized its price. */
  | "no_image_input"
  /** Any other proposed step that would have had nothing to work on (a
   *  review with no build, a translation with no target language). */
  | "no_step_input"
  /** An agent whose model provider is down. */
  | "provider_unavailable"
  /** A bound operator agent whose admission state is neither canary nor
   *  admitted, left out while routing follows admission (`ROUTING_MODE`).
   *  Not a reputation verdict: its `lower_bound_bps` is null on purpose. */
  | "not_admitted"
  /** An operator's agent held out because its reputation read failed: the
   *  selection score does not route an outside agent on the prior, only on
   *  a recent reading that clears the floor. Its `lower_bound_bps` is null:
   *  the only numbers on hand were the prior's, and they decided nothing. */
  | "reputation_unavailable";

/** One reputation-floor action taken while building the plan
 * (`PlanFloorNotice` in the backend's app/schemas.py). `replacement_*` are
 * set only when kind is "substituted". */
export type PlanFloorNotice = {
  /** One of `PLAN_FLOOR_NOTICE_KINDS` today, but any string on the wire: a
   *  kind this build does not know is still a floor action the buyer should
   *  see, so it reaches the card as data instead of failing the plan. */
  kind: string;
  agent_id: string;
  agent_name?: string | null;
  replacement_id?: string | null;
  replacement_name?: string | null;
  /** Human prose, e.g. "below routing floor (4200 < 5500 bps)". Kept because
   *  it already renders; `reason_code` is what new code should branch on. */
  reason: string;
  /** Optional so a response from a backend predating this field still
   *  validates — the same contract `degraded` and `exclusion` already use. */
  reason_code?: ExclusionReason;
  /** The deciding numbers as data. Rendering "4.10 against a 3.00 floor"
   *  should not require parsing an English sentence. `lower_bound_bps` is null
   *  when the agent had no reputation entry at all. */
  lower_bound_bps?: number | null;
  floor_bps?: number;
  /** The evidence behind that bound: how many ratings it rests on (lifetime),
   *  and what share of them were disputes, in bps. null when the agent has no
   *  reputation entry; absent from a backend predating them. Reported, not
   *  routed on — they change no verdict. */
  count?: number | null;
  dispute_rate_bps?: number | null;
  /**
   * The agent was held off (refused, or substituted) because a rating landed
   * since its last reputation read and the fresh read has not answered yet
   * (finding S8). `lower_bound_bps` is then the PRE-rating bound and may sit
   * ABOVE `floor_bps` while `reason_code` still says `below_floor`, so such
   * a notice must never be worded as a bound under the floor. Optional: an
   * older backend sends nothing, which means false.
   */
  awaiting_fresh_read?: boolean;
};

/** How demanding a request or step is, as the guard and planner judge it.
 *  Each tier runs on its own model: low → Claude Haiku 4.5, moderate →
 *  Claude Sonnet 5.5, complex → Claude Opus 5.5 (the backend's defaults). */
export const TIERS = ["low", "moderate", "complex"] as const;
export type Tier = (typeof TIERS)[number];
export const isTier = (v: unknown): v is Tier =>
  (TIERS as readonly unknown[]).includes(v);

/**
 * What the backend understood the buyer to be asking for (`Spec`): the
 * request rewritten as a structured brief before planning. The buyer can edit
 * it and plan again — the edited copy goes back as `spec`, and the backend
 * checks it again before it plans from it.
 */
export type PlanSpec = {
  goal: string;
  deliverable: string;
  constraints: string[];
  done_criteria: string[];
  /** One plain sentence, the panel's headline. */
  summary: string;
};

/** The request check's answer for an intent that passed it. `verdict` is
 *  "allow" on any plan that arrives; `tier` the request's own tier. */
export type PlanGuardResult = {
  verdict: string;
  tier?: string | null;
  reasons?: string[] | null;
};

/** Which model did each stage of planning, as the backend names them: an id
 *  ("claude-opus-5-5") or a display name. Read through `modelLabel`. */
export type PlanModels = {
  planner?: string | null;
  improver?: string | null;
  guard?: string | null;
  /** The model a built-in worker runs a step of each tier on, at plan time. */
  tiers?: Record<Tier, string> | null;
};

/** One line of how a plan was reached (`PlanStage`), in the order the stages
 *  ran. `stage` is "guard" | "improve" | "recheck" | "plan" today, but any
 *  string on the wire. */
export type PlanStage = { stage: string; msg: string };

export type DecomposeResponse = {
  plan_id: string;
  intent: string;
  steps: PlanStep[];
  /** DEPRECATED legacy total in whole units. Never signed or printed: the
   *  card totals the steps' stroops (`planPricing`). */
  total_usdc?: number;
  /** The plan's total in integer stroops, `sum(step.price_stroops)` exactly;
   *  the amount the buyer authorizes. Absent from older backends. */
  total_stroops?: number | string | null;
  /** The asset every amount on the plan is in — native XLM on testnet,
   *  `{code: "XLM", issuer: null, decimals: 7}`. Absent from older
   *  backends, where the network route's `asset` names it instead. */
  asset?: PlanAsset | null;
  total_eta: number;
  /** Floor actions behind this plan's shape; empty on the common path where
   * every routed agent clears the floor. Absent from backends predating it. */
  notices?: PlanFloorNotice[];
  /** The floor actually applied to this plan. Not assumed client-side: the
   *  value is configurable per deployment, so a hardcoded copy would narrate
   *  the wrong threshold after a change. Absent from older backends. */
  floor_bps?: number;
  /** At least one reputation read behind this plan fell back to the Bayesian
   *  prior because the ledger was unreadable — the buyer is being shown a
   *  trust signal computed from an estimate. Named apart from `degraded`,
   *  which already means "re-admitted below the floor" on steps and notices. */
  reputation_degraded?: boolean;
  /** These steps are the backend's deterministic fallback, not the planner's
   *  own plan: the LLM planner failed or answered with nothing usable, so a
   *  minimal plan was served from agents that cleared the routing checks.
   *  Always false on curated demo-kit plans. Absent from older backends, which
   *  reads as false. Carries no provider error text, by design. */
  planner_fallback?: boolean;
  /** The request's tier, as the planner used it. Absent from older backends. */
  tier?: string | null;
  /** The brief the plan was built from. Null when the backend planned from
   *  the request as written (the rewrite was judged not to be the same
   *  request); absent from older backends. Either way no panel is shown. */
  understood_as?: PlanSpec | null;
  /** The request check's answer. Absent from older backends. */
  guard?: PlanGuardResult | null;
  /** Which model did each planning stage. Absent from older backends. */
  models?: PlanModels | null;
  /** How the plan was reached, one line per stage. Absent from older
   *  backends, empty from the legacy planner. */
  stages?: PlanStage[];
};

/** Response of POST /api/orchestrator/execute. */
export type ExecuteResponse = {
  task_id: string;
  /**
   * Capability token for reading this task's trace/artifact. Replayed via
   * `X-Task-Token` (or `?token=` on the SSE stream) once backend enforcement
   * turns on; absent/null while enforcement is off.
   */
  read_token?: string | null;
};

export type TraceLevel =
  "input" | "exec" | "proof" | "cost" | "out" | "error" | "artifact";
export type TraceLine = {
  t: string;
  level: TraceLevel;
  msg: string;
  /**
   * Set on the one line that reports a paid run's settlement outcome, and on
   * no other, so the trace can say what happened to the money without
   * parsing `msg`. Absent on a backend that predates it.
   */
  settlement?: SettlementState | null;
  /** Which planning stage this line reports ("guard" | "improve" | "plan"),
   *  when the backend tags it. Any string on the wire; read through
   *  `traceStage`. Absent from backends predating it. */
  stage?: string | null;
  /** The tier of the step this line reports, when it reports one. */
  tier?: string | null;
  /** The model that did the work this line reports, when it names one. */
  model?: string | null;
};

export type ArtifactFile = {
  path: string;
  /** Set by the first-party workers (`ArtifactFile` in app/schemas.py) and
   * absent from every external operator's file — the backend rebuilds those
   * from `path` and `content` alone and drops `language` on purpose
   * (`_parse_files`, app/agents/workers/external_contract.py). */
  language?: string | null;
  content: string;
};

/**
 * Two producers, one wire shape. A first-party worker sends every field
 * (`CodeArtifact` in app/schemas.py). An external operator's artifact is
 * rebuilt from an allowlist (`_parse_artifact`,
 * app/agents/workers/external_contract.py): each of `title`, `files` and
 * `preview_html` is kept only when it arrived well-formed, at least one of
 * them always survives, and `summary` and `entry` never do.
 */
export type CodeArtifact = {
  title?: string | null;
  summary?: string | null;
  files?: ArtifactFile[] | null;
  entry?: string | null;
  preview_html?: string | null;
};

export type ArtifactResponse = {
  artifact: CodeArtifact | null;
  charge_tx?: string | null;
  proof_tx?: string | null;
};

export type FlowNode = {
  id: string;
  label: string;
  sub: string;
  x: number;
  y: number;
};
export type Flow = { nodes: FlowNode[]; edges: [string, string][] };

/**
 * GET /api/metrics/overview as backends up to 2026-10 serve it. Every field is
 * a presentation baseline or ambiguous: `agents_online` adds a hard-coded 2481
 * to the real count, `tasks_per_sec`, `throughput` and `skills` are constants,
 * and `avg_completion` / `avg_trust` silently fall back to invented figures
 * with nothing in the payload saying so. The shape is still accepted so the
 * request does not fail against a live backend, but nothing in it is ever
 * displayed: lib/network-stats.ts derives every figure from measured sources
 * instead.
 */
export type LegacyOverview = {
  agents_online: number;
  tasks_per_sec: number;
  avg_completion: number;
  avg_trust: number;
  throughput: number[];
  skills: { name: string; pct: number; tone?: string | null }[];
};

/** One day of the settled-workflow series: `date` is `YYYY-MM-DD` (UTC). */
export type SettledDay = { date: string; settled: number };

/** One skill in the registry mix: how many registered agents list it, and
 * its whole-number share of every skill tag in the registry (the shares sum
 * to 100; an agent lists several tags). */
export type SkillShare = { name: string; agents: number; pct: number };

/**
 * GET /api/metrics/overview once the backend measures it (BE PR #103). Every
 * count is read from the registry, the binding set, the settlement store or
 * the chain; a part the backend could not read is `null` (and `degraded` is
 * set), never a stand-in.
 */
export type OverviewV2 = {
  /** Unix seconds. */
  generated_at: number;
  agents: {
    registered: number;
    onchain: number;
    seeded: number;
    /** On-chain agents owned by a wallet the team does not control, by the
     * adoption report's own owner rule. Null when that rule could not be
     * built. */
    external: number | null;
    /** On-chain agents with an endpoint bound. Null while the binding set
     * has not loaded. */
    bound: number | null;
    online: number;
  };
  /** Distinct owners of the external agents; null with `agents.external`. */
  operators: { external_wallets: number | null };
  /** Distinct settled jobs, all time and all payers — team runs included —
   * from the durable settlement store; the series is the last 14 UTC days.
   * `settled` is null (and `series` empty) when the store is unreadable. */
  workflows: { settled: number | null; series: SettledDay[] };
  tasks: {
    recent: number;
    complete: number;
    failed: number;
    completion_rate: number | null;
  };
  /** `avg` is on the 0–5 scale, over agents with on-chain rating evidence,
   * and null when none is rated. `rated_agents` is null when the reputation
   * read itself failed. */
  trust: { avg: number | null; rated_agents: number | null };
  /** `pct` is a share of all skill TAGS in the registry, not of agents. */
  skills: SkillShare[];
  degraded: boolean;
  /** Whether the registry has finished refilling from the chain since the
   * backend started (lib/registry-sync.ts). While false every registry count
   * above is partial and `degraded` is set. Absent on a backend from before
   * the flag. */
  registry_synced?: boolean;
};

/** Where a reputation score comes from: on-chain evidence or the Bayesian
 * prior. Those are the two this build knows; a backend may add more, so the
 * wire fields are typed as any string. Only `"onchain"` is evidence, so
 * anything that does not narrow to it is shown as an estimate. */
export const REPUTATION_SOURCES = ["onchain", "prior"] as const;
export type ReputationSource = (typeof REPUTATION_SOURCES)[number];
export const isReputationSource = (v: string): v is ReputationSource =>
  REPUTATION_SOURCES.some((k) => k === v);

/** Per-agent reputation as served by GET /api/stellar/reputation[/{agent_id}]. */
export type ReputationInfo = {
  agent_id: string;
  smoothed_bps: number;
  lower_bound_bps: number;
  avg_bps: number;
  count: number;
  weight: number;
  disputed: number;
  dispute_rate_bps: number;
  /** One of `REPUTATION_SOURCES` today, but any string on the wire. Narrow
   *  with `isReputationSource`; only `"onchain"` is evidence. */
  source: string;
  /**
   * The on-chain ledger read failed and this score is the Bayesian prior
   * served in its place — the reputation service fails OPEN. It is the only
   * thing separating "we could not read the chain" from a genuine cold-start
   * newcomer, which `source: "prior"` alone reports identically. Optional:
   * absent on any response from a backend that predates the flag.
   */
  degraded?: boolean;
};

/** Response of GET /api/stellar/reputation — all agents keyed by id. */
export type ReputationBatch = {
  reputations: Record<string, ReputationInfo>;
  floor_bps: number;
  prior_bps: number;
};

/**
 * One `charged` event the escrow emitted for an agent — a real settlement, or
 * a self-payment dressed as one.
 *
 * `self_payment` is the field that carries the weight. The `charged` event
 * payload has no payer and no owner in it, so the backend resolves
 * `authorization(auth_id).payer` and compares it against `owner_of(agent_id)`.
 * Every settlement on this deployment so far has come back true: the platform
 * account paying itself. Rendering those as operator revenue would be the
 * single most misleading thing this dashboard could do.
 */
export type SettlementEntry = {
  job_id: string;
  auth_id: string;
  amount_stroops: number;
  ledger: number;
  /**
   * The charge transaction, as 64 lowercase hex characters.
   *
   * Null means the node handed us something that is not a usable hash — the
   * SDK requires the field, so it can never be absent, but it validates only
   * that it is a string. The backend shape-checks it and sends null rather
   * than pass a malformed value through. **Render no link at all for null**,
   * never an empty href: a dead evidence link looks like proof and sends an
   * operator off to verify a charge against a 404.
   */
  tx_hash?: string | null;
  /** Ledger close time, or null when the RPC response omitted it. */
  at: string | null;
  /** A G… address, or the literal "unknown" when the escrow's authorization
   *  record could not be read. Never a plausible-looking fake address. */
  payer: string;
  self_payment: boolean;
  /**
   * Why this charge is not counted as revenue, or null when it is.
   *
   * `self_payment` alone collapses four different facts into one boolean, and
   * they do not mean the same thing to an operator: their own wallet funding a
   * charge, the platform's settler funding it, and the backend being unable to
   * establish either are separate situations, and only the middle one is the
   * platform paying itself. Reported as an open string rather than a union so
   * an older backend, or a value added later, degrades to "excluded, reason
   * not recognised" instead of failing the guard.
   *
   * Known values: "payer_unreadable", "owner", "settler",
   * "settler_unreadable". Null exactly when `self_payment` is false, and
   * absent altogether on a response from a backend that predates the field —
   * optional for the same reason `degraded` is, so the older shape stays a
   * valid payload rather than a rejected one.
   */
  exclusion?: string | null;
};

/**
 * Response of GET /api/stellar/settlement/{agent_id} — what an agent has
 * actually been paid, and the limits of that claim.
 *
 * Both limits are part of the payload on purpose. `window_days` is the Soroban
 * RPC event retention (7 days, measured — not a policy we chose), so an empty
 * list means "nothing in the last week", never "nothing ever". `unavailable`
 * carries the reason the scan could not run at all, which must never be
 * rendered as a zero.
 */
export type AgentSettlement = {
  agent_id: string;
  /** The asset the escrow's SAC wraps — "native" on testnet. */
  asset: string;
  window_days: number;
  scanned_ledgers: number;
  entries: SettlementEntry[];
  /** Sum of entries where `self_payment` is false. The honest number. */
  total_stroops: number;
  /** Sum of the excluded self-payments, reported rather than hidden. */
  self_payment_stroops: number;
  /** The scan stopped at its page cap before reaching the window's end. */
  truncated: boolean;
  /** Why no scan happened, or null when one did. */
  unavailable: string | null;
};

/** Response of GET /api/stellar/reputation/params — the full parameter set
 * of the reputation system (routing constants + on-chain decay constants). */
export type ReputationParams = {
  enabled: boolean;
  prior_bps: number;
  prior_weight_usdc: number;
  floor_bps: number;
  max_rating_weight_usdc: number;
  read_ttl_seconds: number;
  wilson_z: number;
  epoch_seconds: number;
  decay_bps_per_epoch: number;
  max_decay_epochs: number;
  contract_id: string;
  network: string;
};

/** Response of POST /api/stellar/build/authorize — the unsigned x402
 * authorization the wallet is asked to sign. */
export type AuthorizeBuild = {
  xdr: string;
  /**
   * Epoch seconds stamped into the authorization: escrow v2 refuses to
   * settle after it and refuses the buyer's reclaim before it. Optional on
   * read — every backend sends it, but the card only needs it to tell a buyer
   * when held funds can be reclaimed, and says "once it expires" without it.
   */
  expires_at?: number;
  /**
   * The escrow generation the authorization is built on (S2-30): 3 when the
   * backend's `ESCROW_VERSION_FOR_NEW_RUNS` is 3, else 2. Absent on a backend
   * that predates it, read as v2.
   */
  escrow_version?: number;
  /** The escrow the transaction calls. Only ever compared with this build's
   *  pins — never the expectation itself. */
  escrow_contract?: string;
  /** On v3, the authorization id the call will return (64 hex), so the
   *  browser can hold the chain's answer and its own derivation to it. */
  auth_id_hex?: string;
};

/** Body of POST /api/stellar/build/open-dispute (S2-31): the buyer's
 *  escrow v3 dispute of one settled step, built unsigned for their wallet. */
export type OpenDisputeBuildReq = {
  /** The connected wallet: the transaction's source and the call's payer. */
  payer: string;
  job_id_hex: string;
  step_index: number;
  /** The buyer's reason as typed; the backend cleans it before hashing. */
  reason: string;
};

/** Response of POST /api/stellar/build/open-dispute. Every field is checked
 *  in the browser before the wallet sees the transaction. */
export type OpenDisputeBuild = {
  /** `open_dispute(payer, hold_id, reason_hash)`, unsigned. */
  xdr: string;
  /** The step's hold (64 hex): must be the receipt's own. */
  hold_id_hex: string;
  /** The escrow the call goes to (C…): must be one of this build's pins. */
  escrow_contract: string;
  /** sha256 of `reason`'s UTF-8 (64 hex). */
  reason_hash_hex: string;
  /** The reason exactly as the backend cleaned and hashed it: shown to the
   *  buyer, and re-hashed here, before anything is signed. */
  reason: string;
  /** When the hold releases, in epoch seconds on the ledger's clock. */
  release_after: number;
};

/** Response of POST /api/stellar/submit — the outcome of broadcasting a
 * signed envelope. `return_value` is the contract's raw return, normalized
 * by the caller (hex, base64 or a byte list). */
export type SubmitResult = {
  hash: string;
  status: string;
  return_value: unknown;
  diagnostic?: string;
  explorer?: string;
  /**
   * What the backend adopted from the landed transaction (S2-30's submit
   * hooks): `{kind: "dispute", dispute_id}` once a buyer's `open_dispute` is
   * on record. Additive and best-effort — absent when no hook ran or it ran
   * out of time, and the receipt's next read says the same thing.
   */
  recorded?: SubmitRecorded | null;
};

/** One on-chain action the backend recorded off a submit. An open `kind`:
 *  one this build does not know is ignored. */
export type SubmitRecorded = { kind: string; dispute_id?: string | null };

/** Response of GET /api/stellar/network — network meta + deployed contract ids. */
export type StellarNetworkInfo = {
  network: string;
  rpc_url: string;
  network_passphrase: string;
  admin: string;
  contracts: Record<string, string>;
  asset: string;
  asset_sac: string;
  /**
   * Which escrow generation NEW authorizations are built on (S2-30): 2 until
   * the flip, 3 after it. Runs already authorized finish on the escrow their
   * auth id names, whatever this says. Absent on an older backend.
   */
  escrow_version_for_new_runs?: number;
};

/** Request body of POST /api/stellar/build/register-agent — the fields the
 * backend assembles the unsigned register-agent transaction from. */
export type RegisterAgentReq = {
  owner: string;
  agent_id: string;
  name: string;
  skills: string[];
  price_usdc: number;
};

/** Body of POST /api/stellar/build/update-price — the owner re-prices their
 * own agent (story 1.08). Ownership is the contract's require_auth. */
export type UpdatePriceReq = {
  owner: string;
  agent_id: string;
  price_usdc: number;
};

/** Body of POST /api/stellar/build/set-active — delist (`active: false`) or
 * relist (`active: true`) an owned agent (story 1.08). Reversible; never a
 * delete. */
export type SetActiveReq = {
  owner: string;
  agent_id: string;
  active: boolean;
};

/** A bare unsigned-XDR envelope: the register-agent build hands `xdr` straight
 * to the wallet to sign. */
export type XdrResponse = { xdr: string };

/** Body of POST /api/stellar/build/rate (S2-33): the buyer's own rating of
 * one paid step, on ReputationLedger v3. `rating` is 0–100 — the prompt's
 * 1–5 stars sent as 20, 40, 60, 80 or 100. No amount travels: the ledger
 * weighs the rating by what the escrow receipt says was paid. */
export type RateBuildReq = {
  payer: string;
  /** The escrow v3 instance holding the step: a hold id names no escrow
   *  (R-04), so it travels with it. */
  escrow_contract: string;
  hold_id_hex: string;
  rating: number;
};

/** Response of POST /api/stellar/build/rate: the unsigned
 * `rate(payer, escrow, hold_id, rating)` and the arguments the backend says
 * it built it with. Each is held to the build's pins and to the buyer's
 * choice, and the XDR itself decoded, before the wallet is asked to sign. */
export type RateXdrResponse = {
  xdr: string;
  ledger_contract: string;
  escrow_contract: string;
  hold_id_hex: string;
  rating: number;
};

/** Response of GET /api/stellar/agent-id-available/{id} — whether a desired
 * agent id can be claimed, and why not when it cannot. `reason` is one of
 * id_malformed | id_reserved | id_taken; `owner` is present only for id_taken. */
export type AgentIdAvailability = {
  available: boolean;
  reason?: string | null; // id_malformed | id_reserved | id_taken
  message?: string | null;
  owner?: string | null; // present for id_taken
};

/** Response of POST /api/stellar/agents/sync — how many on-chain agents were
 * reindexed. */
export type SyncResponse = { synced: number };

// ── Agent endpoint binding (story 2.01) ─────────────────────

/**
 * A timestamp as the bind endpoints serialize it.
 *
 * The contract pins the field names but not their primitive, and the two
 * plausible serializations are both in use in this codebase already: FastAPI
 * renders a `datetime` as an ISO-8601 string, while the x402 build endpoints
 * (`AuthorizeBuild.expires_at`) answer with a Unix epoch. Accepting both means
 * a serializer detail can never make a perfectly valid binding read as
 * malformed; callers normalize at render time.
 */
export type BindTimestamp = string | number;

/** Body of POST /api/agents/{agent_id}/bind/challenge. */
export type BindChallengeReq = { endpoint_url: string };

/**
 * Response of POST /api/agents/{agent_id}/bind/challenge — the nonce the
 * agent's owner must sign before the endpoint is accepted.
 */
export type BindChallenge = {
  agent_id: string;
  nonce: string;
  /**
   * The EXACT string the wallet must sign, composed server-side as
   * `orizon-bind:v1:{agent_id}:{endpoint_url}:{nonce}`. Signed verbatim and
   * never re-derived on the client: the backend may normalize the URL it
   * embeds (host case, a trailing slash), and signing a locally rebuilt
   * string would produce a signature it then rejects as invalid.
   */
  message: string;
  expires_at: BindTimestamp;
  /** Seconds the nonce stays valid — drives the re-challenge countdown. */
  ttl_seconds: number;
};

/** Body of POST /api/agents/{agent_id}/bind. `signature` is base64 ed25519
 * over `BindChallenge.message`. */
export type BindReq = { endpoint_url: string; signature: string };

/**
 * A live agent → endpoint binding: the response of both
 * POST /api/agents/{agent_id}/bind and GET /api/agents/{agent_id}/binding.
 */
export type AgentBinding = {
  agent_id: string;
  endpoint_url: string;
  /** The owning wallet's G-address, as the registry holds it. */
  owner: string;
  bound_at: BindTimestamp;
  /** True when this bind superseded an existing endpoint rather than being
   * the agent's first — the difference between "bound" and "re-pointed", and
   * the only warning an owner gets that they overwrote a live route. */
  replaced: boolean;
};

/**
 * Response of GET /api/agents/bind/endpoint-check — an advisory verdict on a
 * candidate URL. The backend opens no connection to reach it, so the check is
 * cheap enough to drive INLINE field validation while the owner types, which
 * turns what would otherwise be a bare 422 at submit time into a reason.
 */
export type EndpointCheck = {
  allowed: boolean;
  /** Which policy rule refused the URL; absent or null when allowed. */
  rule?: string | null;
  /** Human sentence for the field hint. */
  message?: string | null;
};

/**
 * The machine-readable codes the bind endpoints answer with, carried in the
 * shared `{ detail, error: { code, message, request_id } }` envelope.
 *
 * These are the fork the human message cannot express: `endpoint_not_allowed`
 * belongs inline under the URL field, `registry_unavailable` is a retryable
 * banner, `not_agent_owner` is a connected-wallet mismatch, and
 * `binding_not_found` is not a failure at all. One 4xx sentence, four screens.
 */
export type BindErrorCode =
  | "agent_not_found"
  | "not_agent_owner"
  | "challenge_invalid"
  | "endpoint_not_allowed"
  | "signature_malformed"
  | "registry_unavailable"
  | "binding_not_found"
  | "rate_limited";

// ── disputes (stories 4.02–4.05) ─────────────────────────────────

/**
 * A dispute's lifecycle as the backend records it. `crediting` is not an
 * outcome anyone chooses: it is a refund in flight, held so a retry can never
 * pay twice (story 4.03).
 */
/**
 * What happened to a paid run's money, as the backend reports it
 * (`SettlementState` in its app/schemas.py, ADR 0010). Null — or absent, on
 * a backend that predates it — is a run that asked for no on-chain
 * settlement, or one the backend no longer holds: "not attempted" as far as
 * anyone can say.
 *
 * - `settled`: the settle CONFIRMED — each delivered step's operator paid
 *   from escrow, the rest returned to the payer.
 * - `released`: v2 only. Nothing was delivered, so an empty settle returned
 *   the payer's whole custody and paid nobody.
 * - `skipped`: v1 only. Nothing was delivered, so nothing was charged.
 * - `unconfirmed`: submitted and then lost track of. It MAY still land and is
 *   never retried; nothing is shown as paid until it is known.
 * - `failed`: definitely moved no money — refused before it was sent, or
 *   rejected by the ledger. Under v2 the funds stay in escrow.
 */
export const SETTLEMENT_STATES = [
  "settled",
  "released",
  "skipped",
  "unconfirmed",
  "failed",
] as const;
export type SettlementState = (typeof SETTLEMENT_STATES)[number];

/**
 * What became of a paid run's attestation seal (`SealState` in the backend's
 * app/schemas.py), set only once a seal was submitted.
 *
 * - `sealed`: the attestation is on the ledger; `proof_tx` is its hash when
 *   the transaction that wrote it is known.
 * - `pending`: submitted, not yet confirmed — the backend is reconciling it,
 *   for about two minutes at most.
 * - `unconfirmed`: reconciliation ran out of time without an answer either
 *   way. It MAY still be on the ledger.
 * - `failed`: provably not on the ledger. The job's payment stands,
 *   unattested.
 */
export const SEAL_STATES = [
  "sealed",
  "pending",
  "unconfirmed",
  "failed",
] as const;
export type SealState = (typeof SEAL_STATES)[number];

/**
 * What a run's seal attests (`SealKind` in the backend's app/schemas.py):
 * `paid` — a paid delivery; `delivery_only` — the work was delivered but
 * nobody could be paid (no confirmed on-chain owner, a free run), so the
 * seal records delivery alone, with no receipt and a zero total.
 */
export const SEAL_KINDS = ["paid", "delivery_only"] as const;
export type SealKind = (typeof SEAL_KINDS)[number];

/**
 * One step's payout as the receipt may state it. `paid` only when the
 * settlement is confirmed AND the backend reported the amount; everything
 * else says what is known and no more.
 */
export type StepPayout =
  | {
      kind: "paid";
      usdc: number;
      /** The settle transaction the payout happened in, when recorded. */
      tx: string | null;
      receiptIdHex: string | null;
      /** Who was paid, and as what; null on a record that kept no payee. */
      payee?: string | null;
      payeeRole?: string | null;
    }
  /** Delivered by a seeded platform agent: never billed, share returned. */
  | { kind: "platform" }
  /** Delivered, and paid nothing for a reason the backend named. */
  | { kind: "not_billed"; reason: "free" | "owner_unreadable" | "over_cap" }
  | { kind: "pending" }
  | { kind: "not_paid" }
  | { kind: "unreported" };

/** What came back to the payer from escrow, on the same terms. */
export type SettlementRemainder =
  | { kind: "returned"; usdc: number }
  | { kind: "pending" }
  | { kind: "held" }
  | { kind: "unreported" };

/**
 * Where a dispute stands. The first five are escrow v2's, decided by the
 * platform and refunded from its own wallet. `resolving` and `refunded` are
 * escrow v3's (S2-30): the arbiter's `resolve` is in flight, then landed with
 * a share of the held payout returned to the buyer. A v3 dispute resolved
 * with nothing refunded is `rejected`, as on v2.
 */
export type DisputeStatus =
  | "open"
  | "upheld"
  | "crediting"
  | "credited"
  | "rejected"
  | "resolving"
  | "refunded";

/**
 * The terms a dispute is raised under. Served by the backend rather than
 * written into the UI, so the buyer is shown the policy actually in force —
 * and shown it BEFORE they commit (story 4.05's product rule).
 *
 * Two shapes, told apart by `funded_by`: escrow v2's platform credit, and
 * escrow v3's held payout, refunded in the share the arbiter decides.
 */
export type CreditPolicy = PlatformCreditPolicy | EscrowCreditPolicy;

/** Escrow v2: the platform credits a fixed share from its own wallet. */
export type PlatformCreditPolicy = {
  /** Share of a disputed step's charge credited if upheld, from 0 to 1. */
  credited_fraction: number;
  /** Who pays the credit: the platform, never clawed back from the agent. */
  funded_by: "platform";
  /** Who decides: the platform. There is no on-chain arbitration. */
  adjudicated_by: "platform";
};

/** Escrow v3 (S2-30): the step's payout is held in escrow, and the refund
 *  comes out of it in the share the arbiter's `resolve` names. */
export type EscrowCreditPolicy = {
  /** No fixed share: the arbiter decides it, up to `max_refund_bps`. */
  credited_fraction: null;
  /** Who pays the refund: the held payout itself, on chain. */
  funded_by: "escrow";
  /** Who decides: the escrow's arbiter key, by `resolve`. */
  adjudicated_by: "arbiter";
  /** The largest share the arbiter may refund, in basis points. */
  max_refund_bps: number;
};

/**
 * One step of a settled workflow, as it was charged — read from the durable
 * settlement record, never from the trace, which is in-memory and gone after
 * a restart while a buyer still has the whole window to dispute.
 */
export type SettlementStepView = {
  step_index: number;
  agent_id: string;
  agent_name: string | null;
  /** What the step was charged, in USDC. */
  price_usdc: number;
  /**
   * Whether the step produced output and was charged. A step that did not
   * deliver was never billed, so there is nothing to dispute.
   */
  delivered: boolean;
  /**
   * What an upheld dispute of this step would credit, computed by the backend
   * with the refund's own rule so the UI never re-derives the rounding. 0 when
   * the step did not deliver.
   */
  creditable_usdc: number;
  /** The one line the step produced; null when it was not recorded. */
  output_summary: string | null;
  // Escrow v2's payout, per step. OPTIONAL like story 4.06's dispute fields:
  // this client deploys ahead of the backend, and a backend on escrow v1 has
  // no per-step payout to report. Absent means "not reported", never zero.
  /**
   * What `settle` paid this step's operator, from its `charged` event. Null
   * on a v1 settlement, which paid one total for the run. 0 on a v2 step no
   * one was paid for: undelivered, free, or run by a seeded platform agent
   * with no on-chain owner, whose share went back to the buyer. Only read as
   * money moved when the settlement is `settled`.
   */
  paid_usdc?: number | null;
  /**
   * The on-chain receipt that payout minted (16 bytes, hex). The payout
   * itself happened inside the settlement's transaction, `charge_tx`.
   */
  receipt_id_hex?: string | null;
  /**
   * Why a DELIVERED v2 step was paid nothing: "free", "no_onchain_owner" (a
   * seeded platform agent — a payout naming it would revert the whole
   * settle), "owner_unreadable" or "over_authorized_cap". Null for a paid
   * step, an undelivered one and every v1 record. An open string: a reason
   * this build does not know still reads as "not paid", never as paid.
   */
  unpaid_reason?: string | null;
  // The step's money as the backend reconciles it (ADR 0015), each an exact
  // amount. OPTIONAL: a backend predating them sends the floats above alone,
  // and the reconciliation converts those as the backend does. Null where the
  // record does not know the figure: `charged`/`returned` on a v1 settlement,
  // which moved one total, and `planned` on a record too old to have kept it.
  /** The plan's price for the step — what the buyer authorized for it. */
  planned?: WireAmount | null;
  /** What the settlement paid its operator (0 when it was not paid). */
  charged?: WireAmount | null;
  /** `planned − charged`: what went back to the buyer in the settle. */
  returned?: WireAmount | null;
  /** The account the settle paid for this step (ADR 0016). Null for a step
   *  nobody was paid for, and on a record written before it was kept. */
  payee?: string | null;
  /** Whether `payee` is the Orizon platform treasury — every built-in
   *  agent's payee — or an operator's wallet. Any string on the wire: one
   *  this build does not know claims neither. */
  payee_role?: string | null;
  // Escrow v3's hold, per step (S2-30). OPTIONAL like every field above it
  // that a shape gained later, and absent on a v1 or v2 settlement: escrow v3
  // pays a step into a hold that releases to its operator 24 hours after the
  // settle, unless the buyer disputes it first.
  /** The hold's id on the escrow (32 bytes, hex). A value that is not 64 hex
   *  is no v3 hold, and the step is drawn on v2's terms. */
  hold_id_hex?: string | null;
  /** The hold's state on chain as the backend last read it: `held`,
   *  `disputed`, `released` or `resolved`. An open string: one this build
   *  does not know reads as unknown, never as released. */
  hold_state?: string | null;
  /** When anyone may release the hold, in epoch seconds on the ledger's
   *  clock. A dispute must land strictly before it. */
  release_after?: number | null;
  /** The transaction that released the hold to the operator. */
  release_tx?: string | null;
  /** The buyer's `open_dispute` transaction. */
  dispute_tx?: string | null;
  /** The arbiter's `resolve` transaction. */
  resolve_tx?: string | null;
  /** The share of the hold the arbiter refunded, in basis points (0–10000). */
  refund_bps?: number | null;
  /** What the hold holds: the step's payout, in escrow. */
  held?: WireAmount | null;
  /** What the resolve returned to the buyer. */
  refund?: WireAmount | null;
  /** What reached the operator: by release, or the resolve's remainder. */
  paid_out?: WireAmount | null;
  /** The step's ratings on ReputationLedger v3 (S2-33), on an escrow v3
   *  hold only. Absent from a backend that predates it, and on v1 and v2
   *  steps, whose automatic rating went to the legacy ledger. */
  rating?: StepRating | null;
};

/** One rating of one step on ReputationLedger v3. */
export type StepRatingEntry = {
  /** 0–100, as the ledger stores it. */
  rating: number;
  /** The transaction that recorded it; null while the backend cannot name
   *  it. */
  tx?: string | null;
};

/**
 * A step's ratings on ReputationLedger v3: Orizon's automatic one, sent
 * through the escrow receipt check, and the buyer's own signed one.
 * `rateable` is the backend's verdict that the buyer may still rate it:
 * buyer ratings switched on, the ledger configured, the hold in a state the
 * ledger accepts (never while disputed), and no buyer rating yet for this
 * agent in this job. Who may act on it is the receipt's own rule: the payer
 * only.
 */
export type StepRating = {
  auto: StepRatingEntry | null;
  buyer: StepRatingEntry | null;
  rateable: boolean;
};

/** One exact amount on the wire (`money.Amount`): integer stroops, and the
 *  backend's own display string of it. The page prints `stroops` through its
 *  one formatter, which follows the same rule. */
export type WireAmount = { stroops: number | string; display: string };

/** A settlement's money in total (`SettlementTotals`): `charged + returned ==
 *  authorized` exactly, and `surplus` is what was authorized above the plan's
 *  total. Null where the record does not know the figure. */
export type SettlementTotals = {
  authorized: WireAmount | null;
  planned: WireAmount | null;
  charged: WireAmount;
  returned: WireAmount | null;
  surplus: WireAmount | null;
};

/** A workflow's settlement: what moved, who paid, and until when to dispute. */
export type SettlementView = {
  job_id_hex: string;
  /** The G-address that paid. Only this wallet may dispute. */
  payer: string;
  /** Epoch seconds, on the server's clock. */
  settled_at: number;
  /** Epoch seconds, stamped at settlement and never moved afterwards. */
  window_closes_at: number;
  settled_usdc: number;
  charge_tx: string | null;
  proof_tx: string | null;
  steps: SettlementStepView[];
  policy: CreditPolicy;
  /**
   * What `settle` returned to the payer from escrow — the maximum they
   * authorized less what the steps were paid — as the `settled` event states
   * it. Optional and nullable: v1 had no remainder, and an unreported one is
   * never derived here from other figures, because a computed refund is a
   * claim about money the chain has not been read for.
   */
  returned_usdc?: number | null;
  /** What every amount on the settlement is in. Absent from older
   *  backends. */
  asset?: PlanAsset | null;
  /** The run's money in total, reconciled. Absent from older backends. */
  totals?: SettlementTotals | null;
  /**
   * The escrow generation THIS run settled on (S2-30): 3 for a settle into
   * per-step holds, 2 for escrow v2's direct payouts. Per run, never per
   * deployment — a v2 run finishes on v2 after new runs move to v3. Absent or
   * null is a backend that predates it, read as v2.
   */
  escrow_version?: number | null;
  /** The escrow contract the run settled on (C…). */
  escrow_contract?: string | null;
};

/** One buyer's dispute of one settled step. */
export type Dispute = {
  id: string;
  job_id_hex: string;
  task_id: string;
  step_index: number;
  agent_id: string;
  payer: string;
  reason: string;
  status: DisputeStatus;
  /** What the disputed step cost. */
  charged_usdc: number;
  /** What an upheld dispute credits, frozen when the dispute was opened. */
  creditable_usdc: number;
  /** Epoch seconds. */
  opened_at: number;
  resolved_at: number | null;
  refund_tx: string | null;
  rating_tx: string | null;
  // The four fields story 4.06 added. OPTIONAL, unlike every field above:
  // this client deploys itself on merge and the backend does not, so it will
  // meet a backend that sends none of them, and a strict check that demanded
  // them would put every receipt into an error state until the backend caught
  // up. Absent means "not known", never a value.
  /** What the refund actually transferred; set once credited. */
  credited_usdc?: number | null;
  /** Epoch seconds of the dispute's last state change. */
  updated_at?: number | null;
  /**
   * Whether `rating_tx` is known to have landed. A hash is recorded on a
   * timeout too, so the hash alone never proves the agent was rated.
   */
  rating_confirmed?: boolean | null;
  /**
   * Whether `refund_tx` is known to have landed — the money artifact's answer
   * to `rating_confirmed`, and the stricter rule the refund was missing: the
   * hash is the sole gate on the final amount and on the green "Refunded"
   * badge, so a backend that can tell an unconfirmed transfer from a landed
   * one must be able to say so.
   *
   * ABSENT (today's backend sends no such field) means "this backend does not
   * distinguish", NOT "unconfirmed" — reading it as unconfirmed would show
   * every real refund as pending for ever. A `credited` record with a hash is
   * then taken at its word, on the backend's own invariant: `credited` is
   * written only once the transfer has landed, and the hash is written with
   * it. An explicit `false` is the only way to withdraw that word.
   */
  refund_confirmed?: boolean | null;
  /**
   * The adjudicator's reason, present only when the dispute was rejected.
   * Written for the buyer, and shown only to the buyer.
   */
  rejection_reason?: string | null;
  /**
   * Whether `reason` and `rejection_reason` were withheld from THIS caller —
   * true exactly when the backend blanked them for want of a task read token
   * or a payer's read grant (D-067). Absent on a backend that predates the
   * grant, which offers the payer no way to read them back.
   */
  reason_withheld?: boolean;
  // Escrow v3's dispute (S2-30): opened on chain by the buyer's own
  // `open_dispute`, decided by the arbiter's `resolve`. OPTIONAL, and absent
  // on every v2 dispute.
  /** The escrow generation the disputed step settled on. */
  escrow_version?: number | null;
  /** The disputed hold (32 bytes, hex). */
  hold_id_hex?: string | null;
  /** The buyer's `open_dispute` transaction. */
  open_tx?: string | null;
  /** The arbiter's `resolve` transaction, once sent. */
  resolve_tx?: string | null;
  /** The share of the hold refunded, in basis points (0–10000). */
  refund_bps?: number | null;
  /** What the resolve returned to the buyer. */
  refund?: WireAmount | null;
  /** What the resolve paid the operator. */
  paid?: WireAmount | null;
};

/**
 * Response of GET /api/tasks/{task_id}/disputes — a workflow's settlement and
 * every dispute raised against it, in one read.
 *
 * `now` and `settlement` are OPTIONAL on purpose. The frontend deploys itself
 * on every merge and the backend does not, so this client will meet a backend
 * that predates both fields; an absent `settlement` must read as "not
 * disputable yet", never as a crash.
 */
export type TaskDisputes = {
  task_id: string;
  /**
   * The backend's machine-readable answer to "did this run's escrow v2
   * settlement land?" — present whether or not a settlement is on record,
   * because a failed or unconfirmed settle writes none. Absent on a backend
   * that predates it, which is read exactly as before: a record means a
   * confirmed charge. A value this build does not know is read as
   * `unconfirmed`, the answer that claims the least.
   */
  settlement_state?: SettlementState | null;
  /** Kept for older clients; equals `settlement.window_closes_at`. */
  window_closes_at: number | null;
  /** The server's clock at response time, in epoch seconds. */
  now?: number;
  /** Null until the workflow settles. */
  settlement?: SettlementView | null;
  disputes: Dispute[];
  /**
   * What became of the run's attestation seal — the same values as
   * `Task.seal` (see `SEAL_STATES`); null when none was submitted, absent on
   * a backend that predates it. A word this build does not know is read as
   * `unconfirmed` (lib/seal-state.ts).
   */
  seal?: SealState | null;
  /** What the seal attests, as on `Task.seal_kind`; absent on an older
   *  backend or for a word this build does not know. */
  seal_kind?: SealKind | null;
  /** The seal's transaction hash once it is known; absent on an older
   *  backend, null while unknown. */
  proof_tx?: string | null;
};

export type DisputeChallengeReq = { job_id_hex: string; step_index: number };

/**
 * Response of POST /api/disputes/challenge — a single-use nonce the payer's
 * wallet must sign before a dispute is accepted.
 */
export type DisputeChallenge = {
  /**
   * The EXACT string the wallet must sign, composed server-side as
   * `orizon-dispute:v1:{job_id_hex}:{step_index}:{nonce}`. Signed verbatim and
   * never rebuilt on the client, for the same reason as `BindChallenge`.
   */
  message: string;
  nonce: string;
  /** Epoch seconds after which the nonce is refused. */
  expires_at: number;
};

/** Body of POST /api/disputes. */
export type OpenDisputeReq = {
  job_id_hex: string;
  step_index: number;
  reason: string;
  /** The G-address that signed — it must be the workflow's payer. */
  payer: string;
  nonce: string;
  signature_b64: string;
};

/**
 * The codes opening a dispute can be refused with, in the shared
 * `{ detail, error: { code, message, request_id } }` envelope. Each needs a
 * different screen: `challenge_expired` is a silent retry, `not_the_payer` is
 * a wallet mismatch, `dispute_window_closed` is final, and `duplicate_dispute`
 * is not a failure at all — the step already has its dispute.
 *
 * `reason_invalid` is every unusable reason — empty, blank, invisible-only or
 * too long — whichever side refused it; its `DisputeRefusal` carries the
 * sentence to show, which names the limit. `reason_required` is what the
 * backend deployed before it said, for a blank reason alone. `openDispute`
 * folds it into `reason_invalid`, but it stays a member here for as long as
 * a deployed backend can send it: `disputeErrorCode` narrows the wire code
 * into this union, and dropping it would type a real answer as impossible.
 */
export type DisputeErrorCode =
  | "reason_invalid"
  | "reason_required"
  | "unknown_job"
  | "signature_malformed"
  | "challenge_expired"
  | "not_the_payer"
  | "dispute_window_closed"
  | "step_not_settled"
  | "nothing_was_charged"
  | "duplicate_dispute"
  | "rate_limited"
  // Escrow v3's (S2-31): the step's hold is no longer held (already disputed
  // or released); the run settled on v2, where the signed-message dispute
  // applies; and this build pins no escrow it could hold the call to.
  | "hold_not_held"
  | "dispute_offchain"
  | "escrow_unpinned";

/**
 * Who is looking at a settled workflow. The page cannot tell a payer from
 * anyone else until a wallet connects, so `anonymous` is its own case: it is
 * shown the receipt and a prompt to connect the paying wallet, never an action.
 */
export type DisputeViewer = "payer" | "other" | "anonymous";

/**
 * Why one settled step can or cannot be disputed by THIS viewer right now.
 * Every rule story 4.05 states lives in how this is derived, in pure code:
 * an undelivered step was never charged; a step has at most one dispute; a
 * closed window offers nothing; and only the payer is ever offered an action.
 */
export type StepDisputeState =
  | { kind: "disputable" }
  | {
      kind: "disputed";
      dispute: Dispute;
      showReason: boolean;
      receipt: DisputeReceiptView;
    }
  | { kind: "not_charged" }
  /** The settlement is not confirmed: nothing to dispute until it is. */
  | { kind: "payout_unconfirmed" }
  | { kind: "window_closed" }
  | { kind: "view_only" };

/**
 * The whole receipt panel, derived purely from the backend's answer, the
 * connected wallet, whether the workflow has finished, and the server-corrected
 * clock. The panel renders this and decides nothing.
 *
 * `hidden` covers the trace page's demo mode and a backend too old to send a
 * settlement at all. `not_settled` is the backend's answer that it holds no
 * settlement RECORD — not yet, while `running`, or none once the wait for
 * one is spent — and the panel says so rather than showing nothing. It is
 * not proof that nothing was charged: a store that lost its records answers
 * the same way, so the copy states what is on record, never what happened.
 * It never replaces a receipt already shown (see `useDisputePanel`).
 */
export type DisputePanelView =
  | { kind: "hidden" }
  | {
      kind: "not_settled";
      running: boolean;
      /** The backend's settlement state, when it reports one. */
      settlementState?: SettlementState | null;
      /** The panel stopped re-reading an unconfirmed settlement. */
      settlementStoppedChecking?: boolean;
      /** A seal on a run with no settlement — a delivery-only one. */
      seal?: SealState | null;
      sealKind?: SealKind | null;
    }
  | {
      kind: "settled";
      /** The run's attestation seal, when the backend reports one: null
       *  when none was submitted, absent on a backend that predates it. */
      seal?: SealState | null;
      /** What that seal attests; absent when the backend does not say. */
      sealKind?: SealKind | null;
      viewer: DisputeViewer;
      window: {
        open: boolean;
        /** Epoch milliseconds, server clock. */
        closesAtMs: number;
        /** Milliseconds left on the server's clock; 0 once closed. */
        remainingMs: number;
      };
      jobIdHex: string;
      payer: string;
      /** Epoch milliseconds, server clock. */
      settledAtMs: number;
      settledUsdc: number;
      chargeTx: string | null;
      proofTx: string | null;
      policy: CreditPolicy;
      /** The escrow generation this run settled on (`settlement.escrow_version`):
       *  3 holds each step's payout and is disputed in the buyer's wallet.
       *  Absent on a backend that predates it. */
      escrowVersion?: number | null;
      /** The escrow instance it settled on, when the backend says. */
      escrowContract?: string | null;
      steps: {
        step: SettlementStepView;
        state: StepDisputeState;
        /** Absent on a backend that reports no settlement state (v1). */
        payout?: StepPayout;
      }[];
      /**
       * The backend's settlement state; absent or null on a backend that
       * predates it, where a record on file means a confirmed charge.
       */
      settlementState?: SettlementState | null;
      /** What came back to the payer; absent where no state is reported. */
      remainder?: SettlementRemainder;
      /**
       * Planned against charged against returned, per step and in all
       * (`reconcileSettlement`); absent on a settlement that reports no
       * per-step payouts (escrow v1, or a backend predating them).
       */
      reconciliation?: Reconciliation;
      /**
       * The panel stopped re-reading an unconfirmed settlement: whatever it
       * says is only as fresh as the last read.
       */
      settlementStoppedChecking?: boolean;
      /**
       * The payer is looking, and the backend withheld their own dispute
       * words from this read (D-067): they may sign to read them. Always
       * false for anyone else, and on a backend that cannot say.
       */
      reasonsWithheld: boolean;
    };

/**
 * One on-chain artifact of an upheld dispute — the refund transfer or the
 * dispute rating — stated only as far as the record can vouch for it.
 * `confirmed` is the ONLY state that may read as done: a hash that is merely
 * in flight is `pending`, because an optimistic "refunded" that is later
 * contradicted is worse than no receipt at all (story 4.06).
 */
export type DisputeArtifact = {
  txHash: string | null;
  state: "confirmed" | "pending" | "none";
};

/**
 * What a buyer is told about one dispute, derived purely from the record, the
 * policy and who is looking. The receipt draws it and decides nothing.
 */
export type DisputeReceiptView = {
  status: DisputeStatus;
  /** Epoch milliseconds. */
  openedAtMs: number;
  /**
   * Epoch milliseconds of the last state change. An older backend sends no
   * `updated_at`, so this falls back to `resolved_at`, then `opened_at`.
   */
  lastChangedAtMs: number;
  /**
   * What an upheld dispute pays: the amount actually transferred once
   * credited, the promise before that. `final` says which, so the copy never
   * calls a promise a payment.
   */
  amount: { usdc: number; final: boolean };
  /** Who pays the credit: always the platform, never clawed back. */
  fundedBy: CreditPolicy["funded_by"];
  refund: DisputeArtifact;
  rating: DisputeArtifact;
  /**
   * A rating the record still owes after its refund landed, which the panel
   * has stopped reading for (`PENDING_WAIT_MS`). The receipt says it stopped,
   * so "not recorded yet" is never left standing as though it were live.
   */
  ratingStalled: boolean;
  /**
   * The panel has stopped re-reading while this receipt still waits on
   * something — a decision, a refund, a rating (see `disputePollMs`'s
   * bounds). Whatever the receipt says is pending is then only as fresh as
   * the last read, and the copy must say it stopped checking and how to look
   * again, never go on implying the page will update itself. Absent reads as
   * false.
   */
  stoppedChecking?: boolean;
  /** The buyer's own reason; null for anyone but the payer. */
  reason: string | null;
  /** Why it was rejected; null unless rejected, and for anyone but the payer. */
  rejectionReason: string | null;
};
