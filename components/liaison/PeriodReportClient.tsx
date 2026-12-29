"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PeriodReportPage } from "@/lib/actions/liaison-reports";
import { APP_THEME } from "@/lib/liaison/export/doc";
import { periodReportDoc } from "@/lib/liaison/export/period-doc";
import { periodRange, type Period } from "@/lib/liaison/timeline-view";
import { PeriodPicker, ProjectButtons } from "./CaseTimeline";
import { DocView } from "./export/DocView";
import { ExportMenu } from "./export/ExportMenu";

/** Project and week or month live in the address, so the report can be shared and reopened. */
export function PeriodReportClient({ data }: { data: PeriodReportPage }) {
  const router = useRouter();
  const [loading, start] = useTransition();
  const { report, projects, period, today } = data;
  const picked = report?.project_id || "";
  const [showClosed, setShowClosed] = useState(Boolean(projects.find((p) => p.id === picked)?.closed));

  const open = (project: string, p: Period) => {
    const qs = new URLSearchParams();
    if (project) qs.set("project", project);
    qs.set("period", p.kind === "week" ? `w${periodRange(p)!.from}` : p.day.slice(0, 7));
    start(() => router.push(`/liaison/reports/weekly-monthly?${qs}`, { scroll: false }));
  };

  const doc = useMemo(
    () => (report ? periodReportDoc(report, { theme: APP_THEME, asOf: today, statusColor: (s) => data.status_colors[s.trim().toLowerCase()] || null }) : null),
    [report, today, data.status_colors]
  );

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border border-border bg-surface p-3.5 shadow-xs">
        <ProjectButtons
          projects={projects}
          picked={picked}
          showClosed={showClosed}
          onPick={(id) => open(id, period)}
          onShowClosed={(on) => {
            setShowClosed(on);
            if (!on && projects.find((p) => p.id === picked)?.closed) open("", period);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PeriodPicker period={period} today={today} allDates={false} onChange={(p) => open(picked, p)} />
          {doc && data.can_export && <ExportMenu build={() => doc} disabled={loading} />}
        </div>
      </div>
      <div aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : undefined}>
        {doc ? (
          <DocView doc={doc} skin="app" />
        ) : (
          <p className="rounded-xl border border-border bg-surface p-6 text-center text-[14px] text-subtle">
            {projects.some((p) => showClosed || !p.closed) ? "Choose a project to see its report." : projects.length ? "Every project is closed. Turn on Show closed to see them." : "You have no projects yet."}
          </p>
        )}
      </div>
    </div>
  );
}
