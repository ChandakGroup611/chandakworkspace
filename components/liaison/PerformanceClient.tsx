"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, CalendarDays, ChevronRight } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback/States";
import type { LiaisonPerformanceTimelineLog, UserPerformanceRow, WorkloadBand } from "@/lib/liaison/constants";
import { fieldClass, fmtDate } from "./bits";
import { PerformanceTimelineTab } from "./PerformanceTimelineTab";

function workloadVariant(band: WorkloadBand): "danger" | "warning" | "success" {
  if (band === "Overloaded") return "danger";
  if (band === "Loaded") return "warning";
  return "success";
}

function perfBandVariant(band: UserPerformanceRow["band"]): "success" | "info" | "warning" | "neutral" {
  if (band === "Exceeds") return "success";
  if (band === "On track") return "info";
  if (band === "No data") return "neutral";
  return "warning";
}

export function PerformanceClient({
  data,
  timeline,
  range,
  projectId,
  userId,
  initialOpen,
  initialTab = "scorecard",
}: {
  data: {
    today: string;
    capacity: number;
    projects: { id: string; name: string }[];
    people: { id: string; name: string }[];
    rows: UserPerformanceRow[];
  };
  timeline?: {
    month: string;
    fromDate: string;
    toDate: string;
    days: string[];
    logs: LiaisonPerformanceTimelineLog[];
  } | null;
  range: "month" | "quarter";
  projectId: string;
  userId: string;
  initialOpen?: "workload" | "breakdown";
  initialTab?: "scorecard" | "timeline";
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"scorecard" | "timeline">(initialTab);
  const targetRow = userId ? data.rows.find((r) => r.user_id === userId) || null : data.rows.length === 1 ? data.rows[0] : null;
  const [workloadUser, setWorkloadUser] = useState<UserPerformanceRow | null>(initialOpen === "workload" ? targetRow : null);
  const [breakdownUser, setBreakdownUser] = useState<UserPerformanceRow | null>(initialOpen === "breakdown" ? targetRow : null);

  function pushFilter(next: { range?: "month" | "quarter"; projectId?: string; userId?: string; tab?: "scorecard" | "timeline"; month?: string }) {
    const p = new URLSearchParams();
    const r = next.range ?? range;
    const pid = next.projectId ?? projectId;
    const uid = next.userId ?? userId;
    const t = next.tab ?? activeTab;
    const m = next.month ?? timeline?.month;
    if (t === "timeline") p.set("tab", "timeline");
    if (m && t === "timeline") p.set("month", m);
    if (r && r !== "month") p.set("range", r);
    if (pid) p.set("projectId", pid);
    if (uid) p.set("userId", uid);
    const qs = p.toString();
    router.push(qs ? `/liaison/performance?${qs}` : "/liaison/performance");
  }

  const summary = useMemo(() => {
    const rows = data.rows;
    const closedRows = rows.filter((r) => r.completed > 0);
    if (!rows.length) return { avgOrig: null as number | null, avgApproved: null as number | null, avgTat: 0, avgSla: 0, overloaded: 0 };
    const cn = closedRows.length;
    return {
      avgOrig: cn ? Math.round(closedRows.reduce((s, r) => s + r.orig_sla_pct, 0) / cn) : null,
      avgApproved: cn ? Math.round(closedRows.reduce((s, r) => s + r.approved_sla_pct, 0) / cn) : null,
      avgTat: cn ? Number((closedRows.reduce((s, r) => s + r.avg_tat, 0) / cn).toFixed(1)) : 0,
      avgSla: cn ? Number((closedRows.reduce((s, r) => s + r.avg_sla, 0) / cn).toFixed(1)) : 0,
      overloaded: rows.filter((r) => r.workload === "Overloaded").length,
    };
  }, [data.rows]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Original SLA compliance</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-heading">{summary.avgOrig !== null ? `${summary.avgOrig}%` : "—"}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Approved SLA compliance</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-success-text">{summary.avgApproved !== null ? `${summary.avgApproved}%` : "—"}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Avg TAT / Planned SLA</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-heading">
            {summary.avgOrig !== null ? (
              <>
                {summary.avgTat}d <span className="text-[14px] font-normal text-muted">/ {summary.avgSla}d</span>
              </>
            ) : (
              "—"
            )}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Overloaded officers (cap {data.capacity})</p>
          <p className={`mt-1 text-[22px] font-bold tabular-nums ${summary.overloaded > 0 ? "text-danger-text" : "text-heading"}`}>
            {summary.overloaded} <span className="text-[14px] font-normal text-muted">/ {data.rows.length}</span>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Performance view" className="inline-flex rounded-lg border border-border bg-sunken p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "scorecard"}
            onClick={() => {
              setActiveTab("scorecard");
              pushFilter({ tab: "scorecard" });
            }}
            className={`min-h-9 inline-flex items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ${
              activeTab === "scorecard" ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden />
            SLA & workload scorecard
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "timeline"}
            onClick={() => {
              setActiveTab("timeline");
              pushFilter({ tab: "timeline" });
            }}
            className={`min-h-9 inline-flex items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ${
              activeTab === "timeline" ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden />
            Daily timeline (1st / 2nd half)
          </button>
        </div>
      </div>

      {activeTab === "timeline" && timeline ? (
        <PerformanceTimelineTab
          timeline={timeline}
          projects={data.projects}
          people={data.people}
          projectId={projectId}
          userId={userId}
          onFilterChange={(next) => pushFilter({ tab: "timeline", ...next })}
        />
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Time window" className="inline-flex rounded-lg border border-border bg-sunken p-0.5">
            {(
              [
                { id: "month", label: "30 days" },
                { id: "quarter", label: "Quarter (90d)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={range === opt.id}
                onClick={() => pushFilter({ range: opt.id })}
                className={`min-h-9 rounded-md px-3 text-[13px] font-medium ${
                  range === opt.id ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={projectId}
            onChange={(e) => pushFilter({ projectId: e.target.value })}
            aria-label="Filter by project"
            className={`${fieldClass} sm:w-52`}
          >
            <option value="">All projects</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            value={userId}
            onChange={(e) => pushFilter({ userId: e.target.value })}
            aria-label="Filter by officer"
            className={`${fieldClass} sm:w-48`}
          >
            <option value="">All Liaison users</option>
            {data.people.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </div>

        <Link href="/liaison/settings">
          <AppButton size="sm" variant="outline">
            Capacity rule: {data.capacity} active
          </AppButton>
        </Link>
      </div>

      <div className="rounded-xl border border-border bg-surface shadow-sm">
        {data.rows.length === 0 ? (
          <EmptyState compact title="No performance records for this filter" />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-[13px]">
                <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                  <tr>
                    <th className="px-3 py-2.5">Officer</th>
                    <th className="px-2.5 py-2.5">Workload</th>
                    <th className="px-2.5 py-2.5 text-right">Closed</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">Orig SLA</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">Appr SLA</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">TAT / SLA</th>
                    <th className="px-2.5 py-2.5 text-right">Ext.</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">1st-pass</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">Logs</th>
                    <th className="px-2.5 py-2.5">Rating</th>
                    <th className="px-3 py-2.5 text-right">Projects</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.rows.map((r) => (
                    <tr key={r.user_id} className="hover:bg-surface-hover">
                      <td className="max-w-[200px] px-3 py-2.5">
                        <div className="truncate font-semibold text-heading">{r.user_name}</div>
                        <div className="truncate text-[11.5px] text-muted">{r.role_name} · {r.projects_label}</div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => setWorkloadUser(r)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-transparent p-0.5 text-left transition-colors hover:border-border hover:bg-sunken"
                          title="Click to view workload justification"
                        >
                          <AppBadge variant={workloadVariant(r.workload)} withDot>
                            {r.workload}
                          </AppBadge>
                          <span className="text-[12px] font-medium tabular-nums text-subtle">
                            {r.active_count}/{r.capacity}
                          </span>
                        </button>
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-medium tabular-nums text-foreground">{r.completed}</td>
                      <td className="px-2.5 py-2.5 text-right font-medium tabular-nums text-foreground">{r.completed > 0 ? `${r.orig_sla_pct}%` : "—"}</td>
                      <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-heading">{r.completed > 0 ? `${r.approved_sla_pct}%` : "—"}</td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-foreground">
                        {r.completed > 0 ? `${r.avg_tat}d / ${r.avg_sla}d` : "—"}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-subtle">
                        {r.ext_count > 0 ? `${r.ext_count}x (+${r.ext_days}d)` : "—"}
                      </td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground">{r.completed > 0 ? `${r.first_pass_pct}%` : "—"}</td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground">{r.daily_log_pct}%</td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <AppBadge variant={perfBandVariant(r.band)}>{r.band}</AppBadge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <AppButton
                          size="sm"
                          variant="ghost"
                          onClick={() => setBreakdownUser(r)}
                          leftIcon={<BarChart3 className="h-3.5 w-3.5" />}
                        >
                          {r.breakdown.length}
                        </AppButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {data.rows.map((r) => (
                <li key={r.user_id} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-semibold text-heading">{r.user_name}</p>
                      <p className="text-[12px] text-muted">{r.role_name}</p>
                    </div>
                    <AppBadge variant={perfBandVariant(r.band)}>{r.band}</AppBadge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-sunken/40 p-2.5 text-[12px]">
                    <div>
                      <span className="block text-muted">Orig SLA</span>
                      <span className="font-semibold tabular-nums text-foreground">{r.completed > 0 ? `${r.orig_sla_pct}%` : "—"}</span>
                    </div>
                    <div>
                      <span className="block text-muted">Appr SLA</span>
                      <span className="font-semibold tabular-nums text-heading">{r.completed > 0 ? `${r.approved_sla_pct}%` : "—"}</span>
                    </div>
                    <div>
                      <span className="block text-muted">Avg TAT</span>
                      <span className="font-semibold tabular-nums text-foreground">{r.completed > 0 ? `${r.avg_tat}d / ${r.avg_sla}d` : "—"}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <AppButton
                      size="sm"
                      variant="outline"
                      className="min-h-10 flex-1"
                      onClick={() => setWorkloadUser(r)}
                    >
                      Workload: {r.workload} ({r.active_count}/{r.capacity})
                    </AppButton>
                    <AppButton
                      size="sm"
                      variant="ghost"
                      className="min-h-10"
                      onClick={() => setBreakdownUser(r)}
                      rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                    >
                      Projects ({r.breakdown.length})
                    </AppButton>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
        </>
      )}

      <Dialog open={workloadUser !== null} onOpenChange={(o) => !o && setWorkloadUser(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span>{workloadUser?.user_name}</span>
              {workloadUser && (
                <AppBadge variant={workloadVariant(workloadUser.workload)} withDot>
                  {workloadUser.workload}
                </AppBadge>
              )}
            </DialogTitle>
          </DialogHeader>
          {workloadUser && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-border bg-sunken/50 p-2.5">
                  <p className="text-[11.5px] text-muted">Active vs capacity</p>
                  <p className="mt-0.5 text-[17px] font-bold tabular-nums text-heading">
                    {workloadUser.active_count} / {workloadUser.capacity}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-sunken/50 p-2.5">
                  <p className="text-[11.5px] text-muted">High priority</p>
                  <p className="mt-0.5 text-[17px] font-bold tabular-nums text-warning-text">{workloadUser.high_count}</p>
                </div>
                <div className="rounded-lg border border-border bg-sunken/50 p-2.5">
                  <p className="text-[11.5px] text-muted">Overdue now</p>
                  <p className="mt-0.5 text-[17px] font-bold tabular-nums text-danger-text">{workloadUser.overdue_count}</p>
                </div>
                <div className="rounded-lg border border-border bg-sunken/50 p-2.5">
                  <p className="text-[11.5px] text-muted">Due next 7 days</p>
                  <p className="mt-0.5 text-[17px] font-bold tabular-nums text-heading">{workloadUser.due_week_count}</p>
                </div>
              </div>

              <p className="rounded-lg border border-border bg-sunken/40 px-3 py-2 text-[12.5px] text-subtle">
                {workloadUser.workload === "Overloaded"
                  ? workloadUser.overdue_count >= 2
                    ? `Marked Overloaded because ${workloadUser.overdue_count} active tasks are past due date (threshold ≥ 2).`
                    : `Marked Overloaded because ${workloadUser.active_count} active tasks exceed capacity of ${workloadUser.capacity}.`
                  : workloadUser.workload === "Loaded"
                    ? `Marked Loaded because ${workloadUser.active_count} active tasks exceed 50% of capacity (${workloadUser.capacity}).`
                    : `Marked Available because ${workloadUser.active_count} active tasks are within 50% of capacity (${workloadUser.capacity}).`}
              </p>

              {workloadUser.active_tasks.length === 0 ? (
                <p className="py-2 text-[13px] text-muted">No open tasks assigned currently.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-[12.5px]">
                    <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                      <tr>
                        <th className="px-3 py-2">Task</th>
                        <th className="px-3 py-2">Project</th>
                        <th className="px-3 py-2">Priority</th>
                        <th className="px-3 py-2">Due</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {workloadUser.active_tasks.map((at) => (
                        <tr key={at.id} className="hover:bg-surface-hover">
                          <td className="px-3 py-2">
                            <Link href={`/liaison/tasks/${at.id}`} className="font-mono font-semibold text-primary hover:underline">
                              {at.code}
                            </Link>{" "}
                            <span className="text-foreground">{at.title}</span>
                          </td>
                          <td className="px-3 py-2 text-subtle">
                            {at.project_name}
                            {at.sub_project_name ? ` / ${at.sub_project_name}` : ""}
                          </td>
                          <td className="px-3 py-2">{at.priority}</td>
                          <td className={`whitespace-nowrap px-3 py-2 tabular-nums ${at.due_date < data.today ? "font-semibold text-danger-text" : "text-foreground"}`}>
                            {fmtDate(at.due_date)}
                          </td>
                          <td className="px-3 py-2">{at.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <AppButton type="button" variant="secondary" onClick={() => setWorkloadUser(null)}>Close</AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={breakdownUser !== null} onOpenChange={(o) => !o && setBreakdownUser(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{breakdownUser?.user_name} · Project breakdown</DialogTitle>
          </DialogHeader>
          {breakdownUser && (
            breakdownUser.breakdown.length === 0 ? (
              <p className="py-4 text-[13px] text-muted">No completed tasks in the selected period.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-[13px]">
                  <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                    <tr>
                      <th className="px-3 py-2">Project</th>
                      <th className="px-3 py-2 text-right">Closed</th>
                      <th className="px-3 py-2 text-right">On time</th>
                      <th className="px-3 py-2 text-right">Extended</th>
                      <th className="px-3 py-2 text-right">Breached</th>
                      <th className="px-3 py-2 text-right">Avg TAT / SLA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {breakdownUser.breakdown.map((b) => (
                      <tr key={b.project_id}>
                        <td className="px-3 py-2 font-medium text-heading">{b.project_name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{b.closed}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-success-text">{b.orig_on_time}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-warning-text">{b.extended}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-danger-text">{b.breached}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{b.avg_tat}d / {b.avg_sla}d</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
          <DialogFooter>
            <AppButton type="button" variant="secondary" onClick={() => setBreakdownUser(null)}>Close</AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
