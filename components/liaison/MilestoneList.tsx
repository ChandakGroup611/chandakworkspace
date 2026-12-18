import React from "react";
import Link from "next/link";
import { Check, ChevronRight, Diamond } from "lucide-react";
import type { CaseRow } from "@/lib/liaison/case-rows";
import { PriorityBadge, StatusBadge, fmtDate } from "./bits";

function RowLink({ href, className, children }: { href: string | null; className: string; children: React.ReactNode }) {
  return href ? (
    <Link href={href} className={className}>{children}</Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

/** The Milestones list: journey, current step, whose move it is, finish forecast. linkable false = read-only copy. */
export function MilestoneRows({ rows, linkable = true }: { rows: CaseRow[]; linkable?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="hidden gap-4 border-b border-border bg-sunken px-4 py-2.5 text-[12px] font-semibold text-subtle lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_170px_150px_20px]">
        <span>Milestone</span>
        <span>Journey</span>
        <span>Now</span>
        <span>Ball is with</span>
        <span>Finish</span>
        <span />
      </div>
      <ul className="divide-y divide-border">
        {rows.map((c) => {
          const closed = c.status === "Closed" || c.status === "Dropped";
          const late = c.slip_days > 0 && !closed;
          return (
            <li key={c.id}>
              <RowLink href={linkable ? `/liaison/cases/${c.id}` : null} className={`group grid gap-x-4 gap-y-2 px-4 py-3.5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_170px_150px_20px] lg:items-center ${linkable ? "hover:bg-surface-hover" : ""}`}>
                <div className="min-w-0">
                  <p className="text-[12px] text-muted">{c.case_no} · {c.project_name}{c.type_name ? ` · ${c.type_name}` : ""}</p>
                  <p className="truncate text-[15px] font-semibold text-heading">{c.title}</p>
                  {(closed || c.priority === "High") && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {closed && <StatusBadge status={c.status} />}
                      {c.priority === "High" && <PriorityBadge priority={c.priority} />}
                    </div>
                  )}
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <MiniTrack track={c.track} />
                  {c.stages_total > 0 && <span className="shrink-0 text-[12px] tabular-nums text-muted">{c.stages_done}/{c.stages_total}</span>}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold text-foreground">{closed ? `Milestone ${c.status.toLowerCase()}` : c.current_stage ? `Step ${c.current_stage}` : c.stages_total ? "All steps closed" : "No stages yet"}</p>
                  <p className="text-[12px] text-muted">{c.owner_name || "No owner"} · {c.open_tasks} open task{c.open_tasks === 1 ? "" : "s"}</p>
                </div>
                <div className="min-w-0">
                  {c.ball && !closed ? (
                    <span className={`inline-flex h-6 max-w-full items-center truncate rounded-full px-2.5 text-[12px] font-semibold ${c.ball_is_authority && !c.also_with.length ? "bg-warning-soft text-warning-text" : "bg-primary/10 text-primary"}`}>{c.ball}</span>
                  ) : (
                    <span className="text-[12px] text-muted">{closed ? c.status : "—"}</span>
                  )}
                  {c.also_with.length > 0 && <p className="mt-1 truncate text-[12px] font-medium text-warning-text">Also with {c.also_with.join(", ")}</p>}
                </div>
                <div>
                  {c.forecast_end || c.target_date ? (
                    <>
                      <p className={`text-[13.5px] font-semibold tabular-nums ${late ? "text-danger-text" : "text-foreground"}`}>{fmtDate(c.forecast_end || c.target_date)}</p>
                      <p className="text-[12px] text-muted">{late ? `${c.slip_days} day${c.slip_days === 1 ? "" : "s"} behind plan` : closed ? "Target date" : "On plan"}</p>
                    </>
                  ) : (
                    <span className="text-[12px] text-muted">No dates</span>
                  )}
                </div>
                {linkable ? <ChevronRight className="hidden h-4 w-4 text-muted group-hover:text-foreground lg:block" aria-hidden /> : <span />}
              </RowLink>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Mini step tracker for a list row: a dot per step, filled up to where the milestone is, ◆ for key milestones. */
function MiniTrack({ track }: { track: CaseRow["track"] }) {
  if (!track.length) return <span className="text-[12px] text-muted">—</span>;
  // Long routes: show a window of 8 steps around the current one, with the hidden counts either side.
  const MAX = 8;
  const cur = Math.max(0, track.findIndex((t) => t.current));
  const start = track.length <= MAX ? 0 : Math.min(Math.max(0, cur - 3), track.length - MAX);
  const shown = track.slice(start, start + MAX);
  const after = track.length - start - shown.length;
  return (
    <ol className="flex min-w-0 items-center overflow-hidden" aria-label="Steps">
      {start > 0 && <li className="mr-1 text-[11px] tabular-nums text-muted">+{start}</li>}
      {shown.map((t, i) => {
        const closed = t.kind === "done" || t.kind === "skipped";
        const dot = closed
          ? t.kind === "done" ? "bg-[var(--status-closed)] text-white" : "bg-sunken"
          : t.current
            ? t.kind === "late" ? "bg-surface ring-[3px] ring-inset ring-[var(--status-behind)]" : t.kind === "waiting" || t.kind === "approval" ? "bg-surface ring-[3px] ring-inset ring-[var(--status-waiting)]" : "bg-surface ring-[3px] ring-inset ring-[var(--status-in-progress)]"
            : t.kind === "waiting" || t.kind === "approval"
              ? "bg-surface ring-2 ring-inset ring-[var(--status-waiting)]"
              : t.kind === "late"
                ? "bg-surface ring-2 ring-inset ring-[var(--status-behind)]"
                : "bg-surface ring-2 ring-inset ring-border";
        return (
          <li key={i} className="flex items-center" title={t.name}>
            {i > 0 && <span aria-hidden className={`h-[3px] w-4 ${closed || t.current ? "bg-[var(--status-closed)]" : "bg-border"}`} />}
            <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${dot}`}>
              {t.key && !closed && <Diamond className="h-2.5 w-2.5 fill-current text-warning-text" aria-hidden />}
              {closed && t.kind === "done" && <Check className="h-3 w-3" aria-hidden />}
            </span>
            <span className="sr-only">{t.name}</span>
          </li>
        );
      })}
      {after > 0 && <li className="ml-1 text-[11px] tabular-nums text-muted">+{after}</li>}
    </ol>
  );
}
