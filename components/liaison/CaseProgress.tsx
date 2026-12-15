import React from "react";
import Link from "next/link";
import { AppBadge } from "@/components/ui/AppBadge";
import { EmptyState } from "@/components/ui/feedback/States";
import type { CaseTimelineData } from "@/lib/actions/liaison";
import { todayIST } from "@/lib/utils/date-utils";
import { fmtDate } from "./bits";

function Row({ href, children }: { href: string | null; children: React.ReactNode }) {
  const cls = "flex flex-col gap-2 py-3";
  return href ? <Link href={href} className={`${cls} hover:bg-surface-hover`}>{children}</Link> : <div className={cls}>{children}</div>;
}

/** Dashboard card: each milestone with a stage strip and where it is now. linkable false = read-only copy. */
export function CaseProgress({ cases, linkable = true }: { cases: CaseTimelineData[]; linkable?: boolean }) {
  if (!cases.length) return <EmptyState compact title="No milestones in progress" />;
  const today = todayIST();
  return (
    <ul className="divide-y divide-border">
      {cases.map((c) => {
        const closed = (st: string) => st === "Done" || st === "Skipped";
        const done = c.stages.filter((s) => closed(s.status)).length;
        const cur = c.stages.find((s) => !closed(s.status));
        const late = c.stages.some((s) => !closed(s.status) && s.planned_end && s.planned_end < today);
        return (
          <li key={c.id}>
            <Row href={linkable ? `/liaison/cases/${c.id}` : null}>
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-medium text-foreground">{c.title}</span>
                  <span className="block truncate text-[12px] text-muted">{c.case_no} · {c.project_name}{c.route ? ` · ${c.route}` : ""}</span>
                </span>
                {cur ? <AppBadge variant={late ? "danger" : "info"}>{late ? "Behind plan" : "On plan"}</AppBadge> : <AppBadge variant="success">Stages done</AppBadge>}
              </span>
              <span className="flex gap-[3px]" aria-label={`${done} of ${c.stages.length} stages done`}>
                {c.stages.map((s) => (
                  <span
                    key={s.id}
                    title={`${s.seq}. ${s.name} · ${s.status}`}
                    className={`h-2 flex-1 rounded-sm ${closed(s.status) ? "bg-primary" : s === cur ? (late ? "bg-surface ring-2 ring-inset ring-danger" : "bg-surface ring-2 ring-inset ring-primary") : "bg-sunken"}`}
                  />
                ))}
              </span>
              <span className="text-[12px] text-subtle">
                {cur ? `Stage ${cur.seq} of ${c.stages.length}: ${cur.name}${cur.responsible_party ? ` · with ${cur.responsible_party}` : ""}${cur.planned_end ? ` · planned end ${fmtDate(cur.planned_end)}` : ""}` : `All ${c.stages.length} stages done`}
              </span>
            </Row>
          </li>
        );
      })}
    </ul>
  );
}
