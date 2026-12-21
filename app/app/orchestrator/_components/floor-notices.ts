/**
 * How the plan card reads a floor notice, in one place so the two sections
 * that count notices — the floor summary above the steps and the exclusions
 * panel below them — can never disagree about the same array.
 */

import { droppedCount } from "@/lib/guards";
import {
  isPlanFloorNoticeKind,
  type DecomposeResponse,
  type PlanFloorNotice,
  type PlanFloorNoticeKind,
} from "@/lib/types";

/** An agent left out for having no endpoint bound. It rides in the same list
 *  as the floor's actions and arrives as `kind: "excluded"`, but the floor
 *  never saw it: it was not a candidate to begin with. */
export const isUnbound = (n: PlanFloorNotice): boolean =>
  n.reason_code === "unbound_endpoint";

/** An agent left out because its bound endpoint failed its latest health
 *  check (D-084). Like an unbound one it arrives as `kind: "excluded"` with a
 *  null bound, and like it the floor never judged it: its reputation was not
 *  the question. It is offered again once a check passes. */
export const isUnreachable = (n: PlanFloorNotice): boolean =>
  n.reason_code === "unreachable_endpoint";

/** A bound operator agent left out because admission has not let it through
 *  yet (its state is neither canary nor admitted). Like an unbound one it
 *  arrives as `kind: "excluded"` with a null bound, and the floor never
 *  judged it: it was not offered to the planner at all. */
export const isNotAdmitted = (n: PlanFloorNotice): boolean =>
  n.reason_code === "not_admitted";

/** An operator's agent held out because its reputation could not be read:
 *  selection routes an outside agent only on a recent reading that clears
 *  the floor, never on the prior. It arrives with a null bound because the
 *  only numbers on hand were the prior's, which the floor would have passed.
 *  The floor did not act on it, so it never reads as a floor action. */
export const isReputationUnavailable = (n: PlanFloorNotice): boolean =>
  n.reason_code === "reputation_unavailable";

/** An operator's own agent, left out while plans use only the platform's
 *  built-in agents. Its reputation and endpoint were never the question. */
export const isExternalNotRouted = (n: PlanFloorNotice): boolean =>
  n.reason_code === "external_not_routed";

/** A built-in agent left out because its worker would only simulate the
 *  step — a buyer is never charged for simulated output. */
export const isSimulatedWorker = (n: PlanFloorNotice): boolean =>
  n.reason_code === "simulated_worker";

/** Left out by how plans are built, not by anything about the agent: the
 *  floor never judged it, and no bound was read for it. */
export const isRoutingPolicy = (n: PlanFloorNotice): boolean =>
  isExternalNotRouted(n) || isSimulatedWorker(n);

/** A step the planner proposed and the backend dropped before the buyer
 *  authorized its price, because it would have had nothing to work on: an
 *  image to read that the request does not carry, a build to review that no
 *  step makes, a target language nobody named. */
export const isMissingInput = (n: PlanFloorNotice): boolean =>
  n.reason_code === "no_image_input" || n.reason_code === "no_step_input";

/** An agent left out because the model provider behind it is down. */
export const isProviderUnavailable = (n: PlanFloorNotice): boolean =>
  n.reason_code === "provider_unavailable";

/**
 * A notice about how the plan was SHAPED rather than a verdict of the floor:
 * routing policy, a step with no input, a provider that is down. None of them
 * says anything about the agent's reputation, so none reads a bound and none
 * is counted as the floor acting.
 */
export const isPlanShaping = (n: PlanFloorNotice): boolean =>
  isRoutingPolicy(n) || isMissingInput(n) || isProviderUnavailable(n);

/** An aggregate notice that names no single agent (the in-platform-only
 *  notice can stand for every operator agent at once). */
export const namesNoAgent = (n: PlanFloorNotice): boolean =>
  !n.agent_id.trim() && !n.agent_name?.trim();

/**
 * Whether a notice records the floor acting on an agent: every notice except
 * an unbound, unreachable or not-admitted one. The ONE definition both the floor summary and the exclusions
 * panel count with — they used to keep one each, and on a `reason_code` this
 * build did not know the summary said "the floor acted on no agents" directly
 * above a panel saying "1 change". An open set, deliberately: a reason code
 * the backend adds is still the floor acting, and a notice with no code comes
 * from a backend that only ever reported floor actions. Only
 * `unbound_endpoint`, `unreachable_endpoint`, `not_admitted` and
 * `reputation_unavailable` are known NOT to be one: an unbound or
 * not-admitted agent was never a candidate for the floor to decide about, an
 * unreachable one was left out on its endpoint's health, not its standing,
 * and one whose reputation could not be read was held out by selection while
 * the floor, judging the prior, would have passed it.
 */
export const isFloorAction = (n: PlanFloorNotice): boolean =>
  !isUnbound(n) &&
  !isUnreachable(n) &&
  !isNotAdmitted(n) &&
  !isReputationUnavailable(n) &&
  !isPlanShaping(n);

/**
 * An agent held off because it was rated since its last reputation read and
 * the fresh read has not answered (finding S8). Its bound is from BEFORE that
 * rating and may clear the floor, so nothing may call it below the floor.
 */
export const isAwaitingFreshRead = (n: PlanFloorNotice): boolean =>
  n.awaiting_fresh_read === true;

/**
 * The notice's kind when this build has a mark and copy for it, otherwise
 * null. `kind` is any string on the wire so that a backend adding one (say
 * `"delisted"`) cannot blank the plan; a null here is the cue to render the
 * notice neutrally, beside the backend's own `reason` prose, rather than to
 * drop it or index a per-kind map with a key it does not have.
 */
export const knownKind = (n: PlanFloorNotice): PlanFloorNoticeKind | null =>
  isPlanFloorNoticeKind(n.kind) ? n.kind : null;

/**
 * How many of this plan's notices the guard dropped as unusable (a required
 * field missing or mistyped), and so could not be shown. Read off the exact
 * object `decompose` resolved with; a copy, or a plan that never went through
 * the guard, reads as 0. Both sections say this number rather than let a
 * floor action vanish without a word.
 */
export const hiddenNotices = (plan: DecomposeResponse): number =>
  droppedCount(plan);

/** The clause both sections use for it, so they say it the same way. */
export const hiddenNoticesText = (n: number): string =>
  n === 1
    ? "1 floor notice could not be shown"
    : `${n} floor notices could not be shown`;
