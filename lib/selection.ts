/**
 * How a plan step's agent was selected, read for the plan card and the
 * operator dashboard (`PlanStep.selection`, `GET /api/agents/{id}/selection`).
 *
 * The plan guard deliberately does not check `selection`: one malformed
 * record must never reject a plan the buyer can pay for. So everything here
 * reads the wire as `unknown` and hands the components only values that are
 * safe to render — strings and finite numbers — or null when the record as a
 * whole cannot be trusted, in which case the card shows nothing rather than
 * half a shortlist.
 *
 * Two words are kept apart throughout. An ELIGIBLE agent passed every gate;
 * a SHORTLISTED one also made the role's cut. An agent past the cut is
 * eligible and still not shortlisted (`not_shortlisted`), so "not eligible"
 * is never said of the rest as a group.
 *
 * Every lookup keyed by a wire string goes through `own`, never a bare index:
 * a code of `"constructor"` would otherwise find `Object.prototype`'s
 * function, and React throws on a function child.
 */

/** Where a step's agent came from. */
export const SELECTION_PATHS = [
  "planner",
  "kit",
  "fallback",
  "legacy",
] as const;
export type SelectionPath = (typeof SELECTION_PATHS)[number];

/**
 * Why a candidate is not on its role's shortlist (`SelectionExclusion` in the
 * backend's app/services/selection.py): the gates in the order they are
 * applied, then the two the shortlist itself decides. Not the plan notices'
 * `ExclusionReason`, which spells some of the same ideas differently
 * (`unreachable_endpoint` there, `unreachable` here).
 */
export const SELECTION_EXCLUSIONS = [
  "routing_off",
  "unpriced",
  "not_admitted",
  "demoted",
  "canary_cap",
  "unreachable",
  "evidence_unavailable",
  "below_floor",
  "owner_cap",
  "not_shortlisted",
] as const;
export type SelectionExclusion = (typeof SELECTION_EXCLUSIONS)[number];

/** Why a shortlisted agent was not the one chosen (operator route). */
export const NOT_CHOSEN_REASONS = ["outscored", "fit", "exploration"] as const;
export type NotChosenReason = (typeof NOT_CHOSEN_REASONS)[number];

/**
 * Counted dispatches below which a canary agent's score is still mostly its
 * prior, so the card says "new" instead of a number (OD-C14). The backend's
 * `admission.DEMOTE_MIN_DISPATCHES`: under it S2-11 does not judge the agent
 * yet either.
 */
export const NEW_AGENT_DISPATCHES = 4;

/** The value of `map[key]` when `key` is the map's own, never an inherited
 *  property. */
function own<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

/** What leads the step's reason, by path. The planner gives its own reason;
 *  the other paths give the backend's fixed sentence for the path. */
const PATH_LEAD: Readonly<Record<SelectionPath, string>> = {
  planner: "The planner's reason:",
  kit: "Curated demo plan:",
  fallback: "Fallback:",
  legacy: "Planner:",
};

/** The lead for a path, and a neutral one for a path this build does not
 *  know. */
export const pathLead = (path: string): string =>
  own(PATH_LEAD, path) ?? "Reason:";

/**
 * Each exclusion in two lengths: `label` completes "N … " on the plan card's
 * one-line summary, `detail` explains it to the agent's own operator.
 *
 * Nothing here says an agent failed work. An agent left off a shortlist was
 * never given any, and the gates are about standing, price and reachability,
 * not about output.
 */
const EXCLUSION_COPY: Readonly<
  Record<SelectionExclusion, { label: string; detail: string }>
> = {
  routing_off: {
    label: "operator agents not routed yet",
    detail:
      "Plans were using only the platform's own agents, so operator agents were scored but not offered. That says nothing about this agent.",
  },
  unpriced: {
    label: "no usable price",
    detail:
      "It had no price a plan could quote, so it could not be offered for a paid step.",
  },
  not_admitted: {
    label: "not admitted yet",
    detail:
      "Its admission state was neither canary nor admitted, so it was not routable yet. An agent becomes routable once it passes the admission probe.",
  },
  demoted: {
    label: "demoted by admission",
    detail:
      "Admission had demoted it, so it was held out of plans until it is admitted again.",
  },
  canary_cap: {
    label: "canary slots used up",
    detail:
      "It is still in its canary period, and the trial steps a canary agent may take had already been used.",
  },
  unreachable: {
    label: "endpoint unreachable",
    detail:
      "Its endpoint failed its latest health check, so it was left out rather than sent paid work it could not answer.",
  },
  evidence_unavailable: {
    label: "no current reputation evidence",
    detail:
      "Its reputation could not be read and no recent reading was on hand, so it was held out rather than scored on a guess.",
  },
  below_floor: {
    label: "below the reputation floor",
    detail:
      "Its reputation lower bound was under the routing floor when the plan was built.",
  },
  owner_cap: {
    label: "owner's share of the list taken",
    detail:
      "Its owner already held the most places one owner may take on this role's shortlist, and the owner's higher-ranked agents kept them.",
  },
  not_shortlisted: {
    label: "ranked below the shortlist cut",
    detail:
      "It passed every check but ranked below the agents that filled the shortlist.",
  },
};

/** The plan card's short phrase for an exclusion code. A code this build
 *  does not know reads neutrally, and null (no code sent) the same way. */
export function exclusionLabel(code: string | null): string {
  return (
    (code !== null && own(EXCLUSION_COPY, code)?.label) || "not shortlisted"
  );
}

/** The operator's sentence for an exclusion code, or null for a code this
 *  build has no wording for: the panel then shows the code itself. */
export function exclusionDetail(code: string): string | null {
  return own(EXCLUSION_COPY, code)?.detail ?? null;
}

const NOT_CHOSEN_COPY: Readonly<Record<NotChosenReason, string>> = {
  outscored: "Another shortlisted agent had a higher measured score.",
  fit: "The planner judged another shortlisted agent a closer fit for the request.",
  exploration:
    "The newcomer slot went to an agent without enough settled work to score yet.",
};

/** The operator's sentence for a not-chosen code, or null for a code this
 *  build has no wording for. */
export function notChosenDetail(code: string): string | null {
  return own(NOT_CHOSEN_COPY, code) ?? null;
}

/** What a score rests on when its quality term was not a fresh reading.
 *  Short words only: the card sets it under the agent's name, which wraps. */
const VERDICT_NOTE: Readonly<Record<string, string>> = {
  cached: "scored on its last known reading",
  prior: "scored on an estimate",
};

/** One candidate, as the card renders it. */
export type SelectionRow = {
  agentId: string;
  /** The agent's name, or its id when the record names none. */
  name: string;
  /** Who runs it, or null when the record does not say. */
  runBy: "platform" | "operator" | null;
  /** The score shown: "new", or the composite out of 100. */
  score: string;
  /** What the number rests on when its quality term was not a fresh
   *  reading. Null otherwise, and always beside "new". */
  scoreNote: string | null;
  delivered: string;
  p90: string;
  disputes: string;
  jobs: string;
  chosen: boolean;
};

/** One reason agents were left off the shortlist, with how many. */
export type ExclusionCount = { label: string; count: number };

/** A step's selection, sanitised for rendering. */
export type StepSelectionView = {
  role: string;
  reason: string;
  lead: string;
  /** The chosen agent filled the newcomer slot. */
  exploration: boolean;
  /** The shortlist in the backend's order, plus the chosen agent if it was
   *  not on it (a kit or fallback step can be). */
  rows: SelectionRow[];
  /** Agents considered and left off the shortlist, the chosen one aside. */
  excludedTotal: number;
  /** Their reasons, most common first, for the listed ones only. */
  excludedBy: ExclusionCount[];
  /** Left off beyond the ones listed, whose reasons were not stored. */
  unitemised: number;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const finite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const count = (v: unknown): number | null => {
  const n = finite(v);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
};

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v : null;

/** A rate in bps as a whole percent. */
const percent = (bps: number): string => `${Math.round(bps / 100)}%`;

/** The score cell: "new" for an agent without a usable score or with too
 *  little work behind it, otherwise the composite out of 100 and, when its
 *  quality term was not a fresh reading, a note saying what it was. */
function scoreOf(
  c: Record<string, unknown>,
  m: Record<string, unknown>,
): Pick<SelectionRow, "score" | "scoreNote"> {
  const score = finite(c.score);
  const counted = (count(m.delivered) ?? 0) + (count(m.counted_failures) ?? 0);
  const fresh =
    c.exploration === true ||
    (c.admission === "canary" && counted < NEW_AGENT_DISPATCHES);
  if (score === null || fresh) return { score: "new", scoreNote: null };
  const verdict = text(m.verdict);
  return {
    score: String(Math.round(score / 100)),
    scoreNote:
      (verdict === null ? undefined : own(VERDICT_NOTE, verdict)) ?? null,
  };
}

function runBy(c: Record<string, unknown>): SelectionRow["runBy"] {
  if (c.executor === "built_in" || c.admission === "built_in")
    return "platform";
  if (c.executor === "external") return "operator";
  return null;
}

function toRow(c: Record<string, unknown>, agentId: string): SelectionRow {
  const m = isRecord(c.metrics) ? c.metrics : {};
  const delivered = count(m.delivered_bps);
  const p90 = count(m.p90_ms);
  const disputes = count(m.dispute_ub_bps);
  const jobs = count(m.settled_jobs);
  return {
    agentId,
    name: text(c.agent_name) ?? agentId,
    runBy: runBy(c),
    ...scoreOf(c, m),
    delivered: delivered === null ? "—" : percent(delivered),
    p90: p90 === null ? "—" : `${(p90 / 1000).toFixed(1)}s`,
    // An upper bound, so it is rounded up: rounding down would print a bound
    // the measured rate can exceed.
    disputes: disputes === null ? "—" : `≤${Math.ceil(disputes / 100)}%`,
    jobs: jobs === null ? "—" : String(jobs),
    chosen: c.chosen === true,
  };
}

/**
 * Whether a candidate made the shortlist. `shortlisted` when the record says;
 * otherwise read off S2-13's own record, where a shortlisted agent is the one
 * that is eligible and carries no exclusion.
 */
function isShortlisted(c: Record<string, unknown>): boolean {
  if (typeof c.shortlisted === "boolean") return c.shortlisted;
  return (
    c.eligible === true && (c.exclusion === null || c.exclusion === undefined)
  );
}

/**
 * A step's selection, ready to render, or null when there is none to show:
 * a backend predating the field, or a record missing what the card states
 * (its role, its reason, its path, or a candidate's id).
 */
export function readStepSelection(raw: unknown): StepSelectionView | null {
  if (!isRecord(raw) || !Array.isArray(raw.candidates)) return null;
  const role = text(raw.role);
  const reason = text(raw.reason);
  const path = text(raw.path);
  if (role === null || reason === null || path === null) return null;

  const rows: SelectionRow[] = [];
  const excluded = new Map<string, number>();
  let excludedTotal = 0;
  for (const c of raw.candidates) {
    if (!isRecord(c)) return null;
    const agentId = text(c.agent_id);
    if (agentId === null) return null;
    if (isShortlisted(c) || c.chosen === true) {
      rows.push(toRow(c, agentId));
      continue;
    }
    excludedTotal += 1;
    const label = exclusionLabel(text(c.exclusion));
    excluded.set(label, (excluded.get(label) ?? 0) + 1);
  }
  const unitemised = count(raw.excluded_more) ?? 0;

  return {
    role,
    reason,
    lead: pathLead(path),
    exploration: raw.exploration === true,
    rows,
    excludedTotal: excludedTotal + unitemised,
    excludedBy: [...excluded]
      .map(([label, n]) => ({ label, count: n }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    unitemised,
  };
}

/** One reason and how many times it applied, as the operator panel lists it. */
export type ReasonCount = {
  code: string;
  /** The sentence for a known code; null for one this build cannot word, in
   *  which case the code itself is shown. */
  detail: string | null;
  count: number;
};

/** A reason-count map off the wire, most common first; zero and malformed
 *  entries dropped. */
export function reasonCounts(
  counts: Readonly<Record<string, number>> | null | undefined,
  detailOf: (code: string) => string | null,
): ReasonCount[] {
  if (counts === null || counts === undefined) return [];
  return Object.entries(counts)
    .filter(([, n]) => count(n) !== null && n > 0)
    .map(([code, n]) => ({ code, detail: detailOf(code), count: n }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}
