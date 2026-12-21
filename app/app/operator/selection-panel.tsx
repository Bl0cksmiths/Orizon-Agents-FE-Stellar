"use client";
/**
 * How the planner treated this agent: how often it was shortlisted, chosen,
 * passed over or left off the list, and why (SOW §4.1 D3, "operators will be
 * able to view the principal reasons their agent was selected or not").
 *
 * Counts and reason codes only (OD-C8). The plan card shows a buyer the
 * planner's reason in words, and that reason can echo the buyer's request, so
 * none of it reaches the operator route; neither do plan ids.
 *
 * Four results are kept apart, because each says something different to the
 * operator who reads it: a lookup that FAILED (no figure, a retry), a backend
 * that does not keep the record yet (a 404, said calmly), an agent no plan
 * has considered (a zero that is not a verdict, pointed at the onboarding
 * checklist that says whether it is routable at all — an agent that is not is
 * never a candidate, OD-3), and the counts themselves.
 */

import { useId, type ReactNode } from "react";

import { ErrorNote } from "@/components/ui/error-note";
import { LoadingStatus, Skeleton } from "@/components/ui/skeleton";
import { StatTile } from "@/components/ui/stat-tile";
import { getAgentSelection } from "@/lib/api";
import {
  exclusionDetail,
  notChosenDetail,
  reasonCounts,
  type ReasonCount,
} from "@/lib/selection";
import type { AgentSelectionSummary } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";

const body = "font-mono text-[11px] leading-relaxed text-muted";

function PanelShell({
  headingId,
  agentId,
  children,
}: Readonly<{ headingId: string; agentId: string; children: ReactNode }>) {
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div>
        <h2 id={headingId} className="text-sm font-semibold tracking-tight">
          Selection record
        </h2>
        <p className={`mt-1 ${body}`}>
          How often the planner shortlisted and chose{" "}
          <span className="break-all text-text">{agentId}</span>, and why it did
          not when it did not.
        </p>
      </div>
      {children}
    </section>
  );
}

/** One reason list. A code this build cannot word is shown as the code, in
 *  neutral words, rather than dropped: it is still a count the operator is
 *  owed. */
function ReasonList({
  title,
  reasons,
}: Readonly<{ title: string; reasons: ReasonCount[] }>) {
  const titleId = useId();
  if (reasons.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-border/60 pt-4">
      <h3
        id={titleId}
        className="font-mono text-[11px] uppercase tracking-widest text-cyan"
      >
        {title}
      </h3>
      <ul aria-labelledby={titleId} className="space-y-1.5">
        {reasons.map((r) => (
          <li
            key={r.code}
            className="flex gap-3 text-xs leading-relaxed text-muted"
          >
            <span className="w-8 shrink-0 text-right font-mono text-text">
              {r.count}×
            </span>
            <span className="min-w-0 break-words">
              {r.detail ?? (
                <>
                  Left out for a reason this dashboard has no wording for yet:{" "}
                  <code className="break-all text-text">{r.code}</code>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Counts({ data }: Readonly<{ data: AgentSelectionSummary }>) {
  return (
    <>
      <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
        <StatTile
          label="shortlisted"
          value={String(data.shortlisted)}
          hint="on a role's shortlist"
        />
        <StatTile
          label="chosen"
          value={String(data.chosen)}
          hint="picked for the step"
        />
        <StatTile
          label="not chosen"
          value={String(data.not_chosen)}
          hint="shortlisted, another picked"
        />
        <StatTile
          label="left off the shortlist"
          value={String(data.excluded)}
          hint="considered, not listed"
        />
      </div>
      <p className={body}>
        Each plan step that considered this agent counts once, in the last{" "}
        {data.window_days} days. Counts and reason codes only: the requests
        behind them stay with the buyers who made them.
      </p>
      <ReasonList
        title="Why it was not chosen"
        reasons={reasonCounts(data.not_chosen_reasons, notChosenDetail)}
      />
      <ReasonList
        title="Why it was left off the shortlist"
        reasons={reasonCounts(data.exclusion_reasons, exclusionDetail)}
      />
    </>
  );
}

export function SelectionPanel({
  agentId,
}: Readonly<{ agentId: string }>): JSX.Element {
  const { data, error, loading, retrying, lastSuccessAt, reload } = useFetch(
    (signal) => getAgentSelection(agentId, signal),
    [agentId],
  );
  const headingId = useId();

  // Before `loading`, so an automatic retry keeps the failure on screen
  // rather than flashing back to skeletons.
  if (error && lastSuccessAt === null) {
    return (
      <PanelShell headingId={headingId} agentId={agentId}>
        <ErrorNote
          className="clip-cyber-sm"
          onRetry={reload}
          retrying={retrying || loading}
        >
          Selection history could not be loaded for {agentId}. This is a failed
          lookup, not a zero: no figure is shown because none was read. {error}
        </ErrorNote>
      </PanelShell>
    );
  }

  if (lastSuccessAt === null) {
    return (
      <PanelShell headingId={headingId} agentId={agentId}>
        <LoadingStatus label={`Reading selection history for ${agentId}…`} />
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          {["shortlisted", "chosen", "not-chosen", "left-off"].map((k) => (
            <div key={k}>
              <Skeleton className="mb-3 h-3 w-20" />
              <Skeleton className="h-8 w-12" />
            </div>
          ))}
        </div>
      </PanelShell>
    );
  }

  if (data === null) {
    return (
      <PanelShell headingId={headingId} agentId={agentId}>
        <p className={body}>
          Selection history is not available for {agentId} from this backend
          yet. Counts appear here once the backend records the plans that
          consider it.
        </p>
      </PanelShell>
    );
  }

  if (data.shortlisted + data.excluded === 0) {
    return (
      <PanelShell headingId={headingId} agentId={agentId}>
        <p className="text-xs leading-relaxed text-muted">
          No plan in the last {data.window_days} days considered {agentId} for
          any of its roles. Either no buyer&apos;s request has needed one of its
          roles yet, or it was not ready to be routed when one did. The
          onboarding checklist at the top of this card shows whether it is
          ready, and which step is still open.
        </p>
      </PanelShell>
    );
  }

  return (
    <PanelShell headingId={headingId} agentId={agentId}>
      <Counts data={data} />
    </PanelShell>
  );
}
