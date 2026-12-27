"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AppBadge } from "@/components/ui/AppBadge";
import { fmtShortDate } from "@/lib/liaison/schedule-batch";
import type { CommandCenterData } from "@/lib/actions/liaison-command-center";

type TabId = "none" | "escalations" | "drift" | "authority" | "compliance" | "holidays";

export function ExecutiveReportsTabs({ data }: { data: CommandCenterData }) {
  const [tab, setTab] = useState<TabId>("none");

  const tabs: { id: TabId; label: string; count: number }[] = [
    { id: "escalations", label: "Escalations & approvals", count: data.approvalQueue.length },
    { id: "drift", label: "Version drift & extensions", count: data.versionDriftRows.length },
    { id: "authority", label: "Authority aging", count: data.authorityAging.length },
    { id: "compliance", label: "Team compliance", count: data.teamWorkload.length },
    { id: "holidays", label: "Holiday & SLA risk", count: data.holidayRisks.length },
  ];

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
        <span className="text-[12.5px] font-semibold text-heading">Executive analytics views</span>
        <div role="tablist" aria-label="Executive report views" className="flex flex-wrap gap-1.5">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(active ? "none" : t.id)}
                className={`inline-flex h-[var(--control-h,36px)] shrink-0 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface text-subtle hover:bg-surface-hover"
                }`}
              >
                {t.label} ({t.count})
              </button>
            );
          })}
        </div>
      </div>

      {tab === "escalations" && (
        <div className="overflow-x-auto">
          {data.approvalQueue.length === 0 ? (
            <p className="p-4 text-[13px] text-muted">No pending escalations or approvals.</p>
          ) : (
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                  <th className="px-4 py-2">Ref</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Item</th>
                  <th className="px-3 py-2">Requester</th>
                  <th className="px-3 py-2">Current approver</th>
                  <th className="px-3 py-2">Routing</th>
                  <th className="px-3 py-2">Age</th>
                  <th className="px-4 py-2 text-right">Impact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.approvalQueue.map((q) => (
                  <tr key={q.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-2.5 font-mono font-semibold text-primary">
                      <Link href={q.href} className="hover:underline">
                        {q.ref}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5"><AppBadge variant="neutral">{q.typeLabel}</AppBadge></td>
                    <td className="px-3 py-2.5 font-medium text-heading">{q.title}</td>
                    <td className="px-3 py-2.5 text-subtle">{q.requesterName}</td>
                    <td className="px-3 py-2.5 text-subtle">{q.approverName}</td>
                    <td className="px-3 py-2.5"><AppBadge variant={q.tone === "primary" ? "accent" : q.tone}>{q.routing}</AppBadge></td>
                    <td className="px-3 py-2.5 tabular-nums text-subtle">{q.ageDays}d</td>
                    <td className="px-4 py-2.5 text-right"><AppBadge variant="warning">{q.impactLabel}</AppBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "drift" && (
        <div className="overflow-x-auto">
          {data.versionDriftRows.length === 0 ? (
            <p className="p-4 text-[13px] text-muted">No active milestones to analyze.</p>
          ) : (
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                  <th className="px-4 py-2">Milestone</th>
                  <th className="px-3 py-2">Project</th>
                  <th className="px-3 py-2">Baseline</th>
                  <th className="px-3 py-2">Current due</th>
                  <th className="px-3 py-2">Drift</th>
                  <th className="px-4 py-2 text-right">Version</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.versionDriftRows.map((v) => (
                  <tr key={v.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-2.5 font-semibold text-heading">
                      <Link href={`/liaison/cases/${v.id}`} className="hover:text-primary hover:underline">
                        {v.caseNo} · {v.title}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-subtle">{v.projectName}</td>
                    <td className="px-3 py-2.5 tabular-nums text-subtle">
                      {fmtShortDate(v.baseStart)} → {fmtShortDate(v.baseEnd)}
                    </td>
                    <td className="px-3 py-2.5 font-medium tabular-nums text-foreground">
                      {fmtShortDate(v.currentEnd)}
                    </td>
                    <td className="px-3 py-2.5">
                      <AppBadge variant={v.driftDays > 0 ? "warning" : "success"}>
                        {v.driftDays > 0 ? `+${v.driftDays}d` : "On baseline"}
                      </AppBadge>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <AppBadge variant="info">v{v.versionNo}</AppBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "authority" && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                <th className="px-4 py-2">Authority</th>
                <th className="px-3 py-2">Open stages</th>
                <th className="px-3 py-2">Overdue</th>
                <th className="px-4 py-2 text-right">Avg wait days</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.authorityAging.map((a) => (
                <tr key={a.id} className="hover:bg-surface-hover/50">
                  <td className="px-4 py-2.5 font-semibold text-heading">{a.name}</td>
                  <td className="px-3 py-2.5 tabular-nums">{a.openCount}</td>
                  <td className="px-3 py-2.5">
                    <AppBadge variant={a.overdueCount > 0 ? "danger" : "neutral"}>{a.overdueCount}</AppBadge>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-subtle">{a.avgWaitDays}d</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "compliance" && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                <th className="px-4 py-2">User</th>
                <th className="px-3 py-2">L1 manager</th>
                <th className="px-3 py-2">Milestones owned</th>
                <th className="px-3 py-2">7d logs</th>
                <th className="px-3 py-2">Last activity</th>
                <th className="px-4 py-2 text-right">Today</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.teamWorkload.map((u) => (
                <tr key={u.id} className="hover:bg-surface-hover/50">
                  <td className="px-4 py-2.5 font-semibold text-heading">{u.name}</td>
                  <td className="px-3 py-2.5 text-subtle">{u.l1ManagerName}</td>
                  <td className="px-3 py-2.5 tabular-nums">{u.milestonesOwned}</td>
                  <td className="px-3 py-2.5 tabular-nums">{u.logsLast7d}</td>
                  <td className="px-3 py-2.5 tabular-nums text-subtle">{u.lastLogDate ? fmtShortDate(u.lastLogDate) : "—"}</td>
                  <td className="px-4 py-2.5 text-right">
                    <AppBadge variant={u.compliantToday ? "success" : "warning"}>
                      {u.compliantToday ? "Logged" : "Pending"}
                    </AppBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "holidays" && (
        <div className="overflow-x-auto">
          {data.holidayRisks.length === 0 ? (
            <p className="p-4 text-[13px] text-muted">No active milestones currently collide with Settings holidays or weekly offs.</p>
          ) : (
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                  <th className="px-4 py-2">Date</th>
                  <th className="px-3 py-2">Milestone</th>
                  <th className="px-3 py-2">Holiday / Off</th>
                  <th className="px-4 py-2 text-right">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.holidayRisks.map((h) => (
                  <tr key={h.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-2.5 font-semibold tabular-nums">{fmtShortDate(h.date)}</td>
                    <td className="px-3 py-2.5 font-medium text-heading">
                      <Link href={`/liaison/cases/${h.id}`} className="hover:text-primary hover:underline">
                        {h.caseNo} · {h.title}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-subtle">{h.name}</td>
                    <td className="px-4 py-2.5 text-right"><AppBadge variant="warning">Collision</AppBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
