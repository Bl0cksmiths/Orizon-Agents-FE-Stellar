"use client";
/**
 * "Why this agent": one plan step's selection record, on the plan card
 * (SOW §4.1 D3, "each selection will be recorded and displayed on the buyer
 * plan card").
 *
 * Collapsed by default under the step it explains. A buyer weighing the plan
 * reads the steps and their prices first; the record is there for the one who
 * asks why an agent is in it, and it says three things: the reason the step
 * gives (the planner's own, or the fixed sentence of a demo kit or fallback),
 * the shortlist the agent was chosen from with each candidate's measured
 * record, and how many others were considered and why they missed the list.
 *
 * Renders nothing until the backend sends `selection`, and nothing for a
 * record `readStepSelection` cannot trust: an older backend keeps the card
 * exactly as it was.
 *
 * The panel stays in the DOM while closed (`hidden`), so the button's
 * `aria-controls` always names an element that exists.
 */

import { useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  readStepSelection,
  type SelectionRow,
  type StepSelectionView,
} from "@/lib/selection";
import type { PlanStep } from "@/lib/types";
import { focusRing } from "@/lib/ui";

// Tighter on a phone, where six columns have to share about 300px.
const cell = "whitespace-nowrap py-1 pr-2 text-right align-top sm:pr-3";
const head = "py-1 pr-2 text-right align-bottom font-normal sm:pr-3";

/** The line under an agent's name: who runs it, and what its score rests
 *  on when that was not a fresh reading. Set here rather than in the score
 *  column because this one wraps, so the figures stay narrow on a phone. */
function subLine(row: SelectionRow): string | null {
  const runBy =
    row.runBy === null
      ? null
      : row.runBy === "operator"
        ? "operator agent"
        : "platform agent";
  const parts = [runBy, row.scoreNote].filter((p) => p !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}

function CandidateRow({ row }: Readonly<{ row: SelectionRow }>) {
  const sub = subLine(row);
  return (
    <tr
      aria-current={row.chosen ? "true" : undefined}
      className={row.chosen ? "text-text" : "text-muted"}
    >
      {/* overflow-wrap: anywhere, as the step's own name chip: a name may be
          one unbroken token of up to 100 characters. */}
      <th
        scope="row"
        className="py-1 pr-2 text-left align-top font-normal [overflow-wrap:anywhere] sm:pr-3"
      >
        {row.chosen && (
          <span aria-hidden="true" className="text-cyan">
            ✓{" "}
          </span>
        )}
        {row.name}
        {row.chosen && <span className="sr-only"> (chosen)</span>}
        {sub !== null && (
          <span className="block text-[10px] text-muted">{sub}</span>
        )}
      </th>
      <td className={cell}>{row.score}</td>
      <td className={cell}>{row.delivered}</td>
      <td className={cell}>{row.p90}</td>
      <td className={cell}>{row.disputes}</td>
      <td className={cell}>{row.jobs}</td>
    </tr>
  );
}

/** The sentence about everyone the shortlist left out. Never "not eligible":
 *  an agent past the cut passed every gate. */
function excludedText(view: StepSelectionView, role: string): string | null {
  if (view.excludedTotal === 0) {
    return view.rows.length === 1
      ? `It was the only agent considered for the ${role} role.`
      : null;
  }
  const n = view.excludedTotal;
  const lead = `${n} other agent${n === 1 ? "" : "s"} considered for the ${role} role did not make the shortlist`;
  const parts = view.excludedBy.map((g) => `${g.count} ${g.label}`);
  if (parts.length === 0) return `${lead}.`;
  const more =
    view.unitemised > 0 ? `, and ${view.unitemised} more not itemised` : "";
  return `${lead}: ${parts.join(", ")}${more}.`;
}

export function WhyThisAgent({
  step,
  index,
}: Readonly<{ step: PlanStep; index: number }>): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const view = readStepSelection(step.selection);
  if (view === null) return null;

  // Roles are snake_case tokens (`build_web`); the card says them as words.
  const role = view.role.replace(/_/g, " ");
  const excluded = excludedText(view, role);

  return (
    // min-w-0: a flex item's automatic minimum is its content's, so without
    // it the table would widen the step row past the card instead of
    // scrolling inside its own region.
    <div className="min-w-0 basis-full sm:pl-12">
      {/* The accessible name does not change when open: `aria-expanded`
          carries that, and the caret is decoration. The step number tells
          one plan's several disclosures apart for a screen reader. */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={`font-mono text-[11px] text-cyan underline decoration-cyan/40 underline-offset-2 hover:decoration-cyan ${focusRing}`}
      >
        <span aria-hidden="true">{open ? "▾ " : "▸ "}</span>
        Why this agent
        <span className="sr-only"> for step {index + 1}</span>
      </button>
      <div id={panelId} hidden={!open} className="mt-2 space-y-2 text-xs">
        <p className="leading-relaxed [overflow-wrap:anywhere]">
          <span className="text-muted">{view.lead}</span> “{view.reason}”
          {view.exploration && (
            <Badge tone="violet" className="ml-2">
              newcomer slot
            </Badge>
          )}
        </p>
        {view.rows.length > 0 && (
          // A region the keyboard can reach, because on a phone the table
          // can be wider than the step and scrolls sideways inside it.
          <div
            role="region"
            aria-label={`Shortlist for step ${index + 1}`}
            tabIndex={0}
            className={`overflow-x-auto ${focusRing}`}
          >
            <table className="w-full font-mono text-[10px] sm:text-[11px]">
              <caption className="sr-only">
                Agents shortlisted for the {role} role, with their measured
                record: score out of 100, share of work delivered, 90th
                percentile time, the bound on their dispute rate, and settled
                jobs
              </caption>
              <thead>
                <tr className="text-muted">
                  <th scope="col" className={`${head} text-left`}>
                    Agent
                  </th>
                  <th scope="col" className={head}>
                    Score /100
                  </th>
                  <th scope="col" className={head}>
                    Delivered
                  </th>
                  <th scope="col" className={head}>
                    p90 time
                  </th>
                  <th scope="col" className={head}>
                    Disputes
                  </th>
                  <th scope="col" className={head}>
                    Jobs
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((row) => (
                  <CandidateRow key={row.agentId} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {excluded !== null && (
          <p className="leading-relaxed text-muted">{excluded}</p>
        )}
      </div>
    </div>
  );
}
