import React from "react";
import Link from "next/link";
import { Diamond, Flag } from "lucide-react";
import { AppBadge } from "@/components/ui/AppBadge";
import type { TaskMilestoneCard } from "@/lib/actions/liaison";
import { StatusBadge, fmtDate } from "./bits";

const HEALTH_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { "On track": "success", "At risk": "warning", Late: "danger", Done: "success" };

/** On a task made from a milestone stage: which milestone and stage, where it stands, and what it waits for. */
export function MilestoneCard({ m }: { m: TaskMilestoneCard }) {
  const pct = m.stages_total ? Math.round((m.stages_done / m.stages_total) * 100) : 0;
  const st = m.stage;
  const moved = st?.original_end && st.planned_end && st.original_end !== st.planned_end;
  return (
    <section className="rounded-xl border border-border bg-surface shadow-xs" aria-label="Milestone">
      <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <span className="flex items-center gap-1.5 text-[12px] text-muted">
            <Flag className="h-3.5 w-3.5" aria-hidden /> Milestone {m.case_no}
          </span>
          <Link href={`/liaison/cases/${m.case_id}`} className="block truncate text-[14.5px] font-semibold text-foreground hover:text-primary">
            {m.title}
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-36">
            <div className="flex justify-between text-[11.5px] text-muted">
              <span>
                {m.stages_done} of {m.stages_total} stages done
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Stages done">
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <AppBadge variant={HEALTH_TONE[m.health] || "neutral"} withDot>
            {m.health}
          </AppBadge>
        </div>
      </div>
      {st ? (
        <dl className="grid gap-x-4 gap-y-2 px-4 py-2.5 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-[11.5px] text-muted">This task is stage</dt>
            <dd className="font-medium text-foreground">
              {st.seq}. {st.name}
              {st.is_milestone && <Diamond className="ml-1 inline h-3.5 w-3.5 text-accent-soft-text" aria-label="Key milestone" />}
            </dd>
          </div>
          <div>
            <dt className="text-[11.5px] text-muted">Milestone target</dt>
            <dd className="font-medium tabular-nums text-foreground">
              {fmtDate(m.target_date)}
              {m.original_target && m.original_target !== m.target_date && <span className="block text-[11.5px] font-normal text-muted">First planned {fmtDate(m.original_target)}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-[11.5px] text-muted">Stage status</dt>
            <dd className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={st.status} />
              {moved && <span className="text-[11.5px] text-muted">First planned {fmtDate(st.original_end)}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-[11.5px] text-muted">Where it stands</dt>
            <dd className="text-foreground">{m.health_reason}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[11.5px] text-muted">Starts after</dt>
            <dd className="text-foreground">
              {m.waits_on.length
                ? m.waits_on.map((w) => `${w.seq}. ${w.name} (${w.status.toLowerCase()})`).join(" · ")
                : "Nothing"}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[11.5px] text-muted">Next stage</dt>
            <dd className="text-foreground">{m.next ? `${m.next.seq}. ${m.next.name}` : "This is the last stage"}</dd>
          </div>
          {m.documents.length > 0 && (
            <div className="sm:col-span-2">
              <dt className="text-[12px] text-muted">Documents for this stage</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {m.documents.map((d, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-[12.5px]">
                    {d.name} <span className="text-muted">· {d.status.toLowerCase()}</span>
                  </span>
                ))}
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="px-4 py-3 text-[13px] text-muted">{m.health_reason}</p>
      )}
    </section>
  );
}
