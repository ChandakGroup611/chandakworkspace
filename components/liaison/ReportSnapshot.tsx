"use client";

import React from "react";
import { Clock, Eye } from "lucide-react";
import type { ReportSnapshot } from "@/lib/liaison/report-schedules";
import type { CaseTimelineData } from "@/lib/actions/liaison";
import { TimelineExplorer } from "./CaseTimeline";
import { fmtDate } from "./bits";

/** Read-only copy of a report's timeline, opened from the email without a login. */
export function LiaisonReportSnapshot({ snapshot }: { snapshot: ReportSnapshot | null }) {
  if (!snapshot) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
        <Clock className="h-10 w-10 text-muted" />
        <h1 className="text-[18px] font-semibold text-heading">This link has expired</h1>
        <p className="text-[13.5px] text-muted">Report links work for 30 days. The next report email has a fresh link, or ask the sender to send it again.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto w-full max-w-[1400px] space-y-4 px-3 py-5 sm:px-6 sm:py-8">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-primary">Liaison Tracker · Chandak Workspace</p>
          <h1 className="mt-0.5 text-[22px] font-semibold leading-tight text-heading">{snapshot.name}</h1>
          <p className="mt-1 text-[13px] text-muted">Timeline as of {fmtDate(snapshot.as_of)} · {snapshot.timelines.length} milestone{snapshot.timelines.length === 1 ? "" : "s"}</p>
        </div>
        <p className="inline-flex items-center gap-1.5 self-start rounded-md border border-border bg-surface px-2.5 py-1 text-[12px] text-subtle sm:self-auto">
          <Eye className="h-3.5 w-3.5" /> Read only · link works until {fmtDate(snapshot.expires_at.slice(0, 10))}
        </p>
      </header>
      <TimelineExplorer timelines={snapshot.timelines as CaseTimelineData[]} calendar={snapshot.calendar} readOnly />
    </main>
  );
}
