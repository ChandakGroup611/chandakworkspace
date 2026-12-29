"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, ShieldCheck } from "lucide-react";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { fmtShortDate } from "@/lib/liaison/schedule-batch";
import { ExportMenu } from "./export/ExportMenu";
import { dashboardDoc } from "./export/dashboard-doc";
import type { CommandCenterData } from "@/lib/actions/liaison-command-center";

const TONE_BAR: Record<string, string> = {
  info: "bg-info",
  warning: "bg-warning",
  primary: "bg-primary",
  danger: "bg-danger",
  success: "bg-success",
};

export function CommandCenterClient({ data }: { data: CommandCenterData }) {
  const router = useRouter();
  const { user, scope, kpis, appliedFilters, filterOptions } = data;

  const updateFilter = (key: "project" | "owner" | "authority" | "days", val: string) => {
    const sp = new URLSearchParams();
    const next = {
      project: key === "project" ? val : appliedFilters.project,
      owner: key === "owner" ? val : appliedFilters.owner,
      authority: key === "authority" ? val : appliedFilters.authority,
      days: key === "days" ? val : String(appliedFilters.days),
    };
    if (next.project) sp.set("project", next.project);
    if (next.owner) sp.set("owner", next.owner);
    if (next.authority) sp.set("authority", next.authority);
    if (next.days && next.days !== "30") sp.set("days", next.days);
    const qs = sp.toString();
    router.push(qs ? `/liaison?${qs}` : "/liaison");
  };

  const maxLog = Math.max(1, ...data.complianceTrend.map((x) => x.count));
  const maxDrift = Math.max(1, ...data.driftTrend.map((x) => x.days));
  const maxAuth = Math.max(1, ...data.authorityAging.map((x) => x.openCount));

  return (
    <div className="space-y-4 pb-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[13px] text-muted">
            Hello {user.firstName} · <span className="font-medium text-foreground">{user.roleName}</span>
          </p>
          <h1 className="text-[22px] font-bold text-heading sm:text-[24px]">
            Liaison command center
          </h1>
          <p className={`mt-0.5 text-[13px] ${kpis.behindPlan > 0 ? "font-medium text-danger-text" : "text-subtle"}`}>
            {kpis.behindPlan > 0
              ? `${kpis.behindPlan} milestone${kpis.behindPlan === 1 ? "" : "s"} behind plan`
              : "All active milestones on plan"}
            {kpis.pendingApprovals > 0 ? ` · ${kpis.pendingApprovals} waiting approval` : ""}
            {kpis.escalationsCount > 0 ? ` · ${kpis.escalationsCount} L1 → L2 escalation${kpis.escalationsCount === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user.canViewReports && (
            <Link href={`/liaison/reports/weekly-monthly${appliedFilters.project ? `?project=${appliedFilters.project}` : ""}`}>
              <AppButton size="sm" variant="outline">
                Weekly and monthly report
              </AppButton>
            </Link>
          )}
          {user.canViewReports && (
            <Link href="/liaison/reports">
              <AppButton size="sm" variant="outline">
                Activity Report
              </AppButton>
            </Link>
          )}
          {user.canExport && <ExportMenu build={() => dashboardDoc(data)} />}
          {user.canCreateMilestone && (
            <Link href="/liaison/milestones/new">
              <AppButton size="sm" variant="primary" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Create milestone
              </AppButton>
            </Link>
          )}
        </div>
      </div>

      {/* Global Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-xs">
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <select
            id="cc-filter-project"
            name="project"
            aria-label="Filter by project"
            value={appliedFilters.project}
            onChange={(e) => updateFilter("project", e.target.value)}
            className="h-[var(--control-h,36px)] rounded-[var(--radius-input)] border border-border bg-surface px-2.5 text-[13px] text-foreground"
          >
            <option value="">All active projects ({filterOptions.projects.length})</option>
            {filterOptions.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            id="cc-filter-owner"
            name="owner"
            aria-label="Filter by owner"
            value={appliedFilters.owner}
            onChange={(e) => updateFilter("owner", e.target.value)}
            className="h-[var(--control-h,36px)] rounded-[var(--radius-input)] border border-border bg-surface px-2.5 text-[13px] text-foreground"
          >
            <option value="">All owners</option>
            {filterOptions.owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>

          <select
            id="cc-filter-authority"
            name="authority"
            aria-label="Filter by authority"
            value={appliedFilters.authority}
            onChange={(e) => updateFilter("authority", e.target.value)}
            className="h-[var(--control-h,36px)] rounded-[var(--radius-input)] border border-border bg-surface px-2.5 text-[13px] text-foreground"
          >
            <option value="">All authorities</option>
            {filterOptions.authorities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            id="cc-filter-days"
            name="days"
            aria-label="Timeframe"
            value={String(appliedFilters.days)}
            onChange={(e) => updateFilter("days", e.target.value)}
            className="h-[var(--control-h,36px)] rounded-[var(--radius-input)] border border-border bg-surface px-2.5 text-[13px] text-foreground"
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="365">Last 12 months</option>
          </select>
        </div>
        {(appliedFilters.project || appliedFilters.owner || appliedFilters.authority) && (
          <AppButton size="sm" variant="ghost" onClick={() => router.push("/liaison")}>
            Reset filters
          </AppButton>
        )}
      </div>

      {/* My Scope, Authority & Escalation Chain Strip */}
      <section className="grid grid-cols-1 gap-3 rounded-xl border border-border border-l-4 border-l-primary bg-surface p-3.5 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">My role</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-heading">
            <span>{user.roleName}</span>
            {user.isFullEdit && (
              <AppBadge variant="info">
                <ShieldCheck className="h-3 w-3" /> Full edit
              </AppBadge>
            )}
          </div>
        </div>
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">Project scope</div>
          <div className="mt-0.5 text-[13px] font-semibold text-foreground">{scope.projectScopeLabel}</div>
        </div>
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">Approval thresholds</div>
          <div className="mt-0.5 text-[12.5px] font-semibold tabular-nums text-foreground">
            Self ≤ {scope.selfMaxDays}d · L1 ≤ {scope.managerMaxDays}d · L1 then L2 &gt; {scope.managerMaxDays}d
          </div>
        </div>
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">My escalation chain</div>
          <div className="mt-0.5 truncate text-[12.5px] font-semibold text-foreground">
            L1: {scope.l1Name || "Liaison Manager"} → L2: {scope.l2Name || "Management"}
          </div>
        </div>
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">Pending on me</div>
          <Link
            href="/liaison/approvals"
            className={`mt-0.5 inline-block text-[13px] font-bold hover:underline ${
              scope.pendingOnMeCount > 0 ? "text-warning-text" : "text-success-text"
            }`}
          >
            {scope.pendingOnMeCount} item{scope.pendingOnMeCount === 1 ? "" : "s"} in queue →
          </Link>
        </div>
      </section>

      {/* 8 Executive KPI Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href="/liaison/milestones?status=open" className="rounded-xl border border-border bg-surface p-3.5 shadow-xs transition-colors hover:border-border-active hover:bg-surface-hover">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-subtle">Active milestones</span>
            <AppBadge variant="info">Live</AppBadge>
          </div>
          <div className="mt-1 text-[26px] font-bold leading-tight tabular-nums text-heading">{kpis.activeMilestones}</div>
          <div className="mt-0.5 text-[11.5px] text-muted">
            {kpis.parentMilestones} parent · {kpis.subMilestones} sub · {kpis.totalStages} stages
          </div>
        </Link>

        <Link href="/liaison/milestones?behind=1" className={`rounded-xl border p-3.5 shadow-xs transition-colors ${kpis.behindPlan > 0 ? "border-danger-border bg-danger-soft/60" : "border-border bg-surface hover:bg-surface-hover"}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[12px] font-medium ${kpis.behindPlan > 0 ? "text-danger-text" : "text-subtle"}`}>Behind plan</span>
            <AppBadge variant={kpis.behindPlan > 0 ? "danger" : "success"}>SLA</AppBadge>
          </div>
          <div className={`mt-1 text-[26px] font-bold leading-tight tabular-nums ${kpis.behindPlan > 0 ? "text-danger-text" : "text-heading"}`}>{kpis.behindPlan}</div>
          <div className="mt-0.5 text-[11.5px] text-muted">
            {kpis.behindCritical} critical (&gt;7d) · {kpis.behindMinor} minor
          </div>
        </Link>

        <Link href="/liaison/approvals" className={`rounded-xl border p-3.5 shadow-xs transition-colors ${kpis.pendingApprovals > 0 ? "border-warning-border bg-warning-soft/60" : "border-border bg-surface hover:bg-surface-hover"}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[12px] font-medium ${kpis.pendingApprovals > 0 ? "text-warning-text" : "text-subtle"}`}>Pending approvals</span>
            <AppBadge variant={kpis.pendingApprovals > 0 ? "warning" : "success"}>Queue</AppBadge>
          </div>
          <div className={`mt-1 text-[26px] font-bold leading-tight tabular-nums ${kpis.pendingApprovals > 0 ? "text-warning-text" : "text-heading"}`}>{kpis.pendingApprovals}</div>
          <div className="mt-0.5 text-[11.5px] text-muted">
            {kpis.pendingBatchCount} batch · {kpis.pendingMilestoneCount} new · {kpis.pendingWorkflowCount} workflow
          </div>
        </Link>

        <Link href="/liaison/approvals" className="rounded-xl border border-border bg-surface p-3.5 shadow-xs transition-colors hover:border-border-active hover:bg-surface-hover">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-subtle">Escalations (L1 → L2)</span>
            <AppBadge variant={kpis.escalationsCount > 0 ? "danger" : "neutral"}>Tier</AppBadge>
          </div>
          <div className="mt-1 text-[26px] font-bold leading-tight tabular-nums text-primary">{kpis.escalationsCount}</div>
          <div className="mt-0.5 text-[11.5px] text-muted">Approved at L1, waiting for L2</div>
        </Link>

        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-subtle">Avg approval turnaround</span>
            <AppBadge variant="success">SLA</AppBadge>
          </div>
          <div className="mt-1 text-[26px] font-bold leading-tight tabular-nums text-heading">
            {kpis.avgTurnaroundDays !== null ? `${kpis.avgTurnaroundDays}d` : "—"}
          </div>
          <div className="mt-0.5 text-[11.5px] text-muted">Target: ≤ 2 working days</div>
        </div>

        <Link href="/liaison/timeline" className="rounded-xl border border-border bg-surface p-3.5 shadow-xs transition-colors hover:border-border-active hover:bg-surface-hover">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-subtle">Version drift (v1 → cur)</span>
            <AppBadge variant={kpis.maxDriftDays > 0 ? "warning" : "success"}>Ext</AppBadge>
          </div>
          <div className={`mt-1 text-[26px] font-bold leading-tight tabular-nums ${kpis.maxDriftDays > 0 ? "text-warning-text" : "text-heading"}`}>
            {kpis.maxDriftDays > 0 ? `+${kpis.maxDriftDays}d` : "0d"}
          </div>
          <div className="mt-0.5 text-[11.5px] text-muted">Max schedule shift across chain</div>
        </Link>

        <Link href="/liaison/milestones?status=authority" className="rounded-xl border border-border bg-surface p-3.5 shadow-xs transition-colors hover:border-border-active hover:bg-surface-hover">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-subtle">With an authority</span>
            <AppBadge variant="info">Wait</AppBadge>
          </div>
          <div className="mt-1 text-[26px] font-bold leading-tight tabular-nums text-heading">{kpis.withAuthorityCount}</div>
          <div className="mt-0.5 text-[11.5px] text-muted">Open stages &amp; letters awaiting reply</div>
        </Link>

        <Link href="/liaison/daily-tracker" className={`rounded-xl border p-3.5 shadow-xs transition-colors ${kpis.dailyCompliancePct >= 80 ? "border-success/40 bg-success/10" : "border-border bg-surface hover:bg-surface-hover"}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-subtle">Today log compliance</span>
            <AppBadge variant={kpis.dailyCompliancePct >= 80 ? "success" : "warning"}>Daily</AppBadge>
          </div>
          <div className={`mt-1 text-[26px] font-bold leading-tight tabular-nums ${kpis.dailyCompliancePct >= 80 ? "text-success-text" : "text-heading"}`}>
            {kpis.dailyCompliancePct}%
          </div>
          <div className="mt-0.5 text-[11.5px] text-muted">
            {kpis.activeUsersLoggedToday} of {kpis.activeUsersTotal} active logged
          </div>
        </Link>
      </section>

      {/* 4 Visual Analytics Charts (2x2) */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Milestone status distribution</h2>
            <AppBadge variant="info">Live</AppBadge>
          </div>
          <div className="space-y-3 p-4">
            {data.statusBreakdown.map((s) => (
              <div key={s.label}>
                <div className="mb-1 flex items-center justify-between text-[12px]">
                  <span className="font-medium text-foreground">{s.label}</span>
                  <span className="tabular-nums text-muted">
                    {s.count} ({s.pct}%)
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-sunken">
                  <div
                    className={`h-full rounded-full ${TONE_BAR[s.tone] || "bg-primary"}`}
                    style={{ width: `${s.count > 0 ? Math.max(4, s.pct) : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Authority bottleneck aging</h2>
            <AppBadge variant="neutral">Avg wait days</AppBadge>
          </div>
          <div className="space-y-2.5 p-4">
            {data.authorityAging.length === 0 ? (
              <p className="text-[13px] text-muted">No authorities configured yet.</p>
            ) : (
              data.authorityAging.map((a) => (
                <div key={a.id}>
                  <div className="mb-1 flex items-center justify-between text-[12px]">
                    <span className="truncate font-medium text-foreground">{a.name}</span>
                    <span className="shrink-0 tabular-nums text-muted">
                      {a.openCount} open · avg {a.avgWaitDays}d
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-sunken">
                    <div
                      className={`h-full rounded-full ${a.overdueCount > 0 ? "bg-danger" : "bg-primary"}`}
                      style={{ width: `${a.openCount > 0 ? Math.max(6, Math.round((a.openCount / maxAuth) * 100)) : 0}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Version drift trend (6 weeks)</h2>
            <AppBadge variant="warning">Max +days</AppBadge>
          </div>
          <div className="flex h-36 items-end gap-3 px-4 pt-5 pb-3">
            {data.driftTrend.map((b) => (
              <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-[10.5px] font-semibold tabular-nums text-muted">
                  {b.days > 0 ? `+${b.days}d` : "0d"}
                </span>
                <div
                  className={`w-full max-w-[38px] rounded-t-md ${b.isCurrent && b.days > 0 ? "bg-warning" : "bg-sunken"}`}
                  style={{ height: `${b.days > 0 ? Math.max(12, Math.round((b.days / maxDrift) * 85)) : 8}%` }}
                />
                <span className="text-[10.5px] font-medium text-muted">{b.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Daily activity trend (last 7 days)</h2>
            <AppBadge variant="success">Logged entries</AppBadge>
          </div>
          <div className="flex h-36 items-end gap-2 px-4 pt-5 pb-3">
            {data.complianceTrend.map((b) => (
              <div key={b.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-[10.5px] font-semibold tabular-nums text-muted">{b.count}</span>
                <div
                  className={`w-full max-w-[36px] rounded-t-md ${b.count > 0 ? (b.isToday ? "bg-primary" : "bg-success") : "bg-sunken"}`}
                  style={{ height: `${b.count > 0 ? Math.max(14, Math.round((b.count / maxLog) * 85)) : 8}%` }}
                />
                <span className="text-[10px] font-medium text-muted">{b.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Action Center */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Escalations &amp; approval queue</h2>
            <Link href="/liaison/approvals" className="text-[12.5px] font-medium text-primary hover:underline">
              Open queue →
            </Link>
          </div>
          {data.approvalQueue.length === 0 ? (
            <p className="p-4 text-[13px] text-muted">No pending approvals or escalations right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                    <th className="px-4 py-2">Ref</th>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2">Routing</th>
                    <th className="px-4 py-2 text-right">Impact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.approvalQueue.slice(0, 6).map((q) => (
                    <tr key={q.id} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-primary">
                        <Link href={q.href} className="hover:underline">
                          {q.ref}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-heading">{q.title}</div>
                        <div className="text-[11px] text-muted">{q.subtitle}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <AppBadge variant={q.tone === "primary" ? "accent" : q.tone}>{q.routing}</AppBadge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <AppBadge variant="warning">{q.impactLabel}</AppBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Upcoming deadlines &amp; holiday risks</h2>
            <Link href="/liaison/timeline" className="text-[12.5px] font-medium text-primary hover:underline">
              Timeline →
            </Link>
          </div>
          {data.upcomingDeadlines.length === 0 ? (
            <p className="p-4 text-[13px] text-muted">No upcoming deadlines or holidays in the next 14 days.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                    <th className="px-4 py-2">Date</th>
                    <th className="px-3 py-2">Milestone / Holiday</th>
                    <th className="px-4 py-2 text-right">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.upcomingDeadlines.slice(0, 6).map((u) => (
                    <tr key={u.id} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-2.5 font-semibold tabular-nums text-foreground">
                        {fmtShortDate(u.date)}
                      </td>
                      <td className="px-3 py-2.5">
                        {u.href ? (
                          <Link href={u.href} className="font-medium text-heading hover:text-primary hover:underline">
                            {u.label}
                          </Link>
                        ) : (
                          <span className="font-medium text-heading">{u.label}</span>
                        )}
                        <div className="text-[11px] text-muted">{u.sublabel}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <AppBadge variant={u.tone}>{u.riskLabel}</AppBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Active-Only Project Health & Team Workload */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Project health &amp; version drift</h2>
            <AppBadge variant="success">Active projects only</AppBadge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                  <th className="px-4 py-2">Project</th>
                  <th className="px-3 py-2">Milestones</th>
                  <th className="px-3 py-2">Progress</th>
                  <th className="px-3 py-2">Pending</th>
                  <th className="px-4 py-2 text-right">Drift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.projectHealth.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-2.5 font-semibold text-heading">
                      <Link href={`/liaison/projects/${p.id}`} className="hover:text-primary hover:underline">
                        {p.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-subtle">
                      {p.openMilestones}{p.subMilestones > 0 ? ` (${p.subMilestones} sub)` : ""}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-20 overflow-hidden rounded-full bg-sunken">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${p.progressPct}%` }} />
                        </div>
                        <span className="text-[11px] tabular-nums text-muted">{p.progressPct}%</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <AppBadge variant={p.pendingApprovals > 0 ? "warning" : "neutral"}>{p.pendingApprovals}</AppBadge>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <AppBadge variant={p.maxDriftDays > 0 ? "warning" : "success"}>
                        v{p.currentVersionNo}{p.maxDriftDays > 0 ? ` (+${p.maxDriftDays}d)` : ""}
                      </AppBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-2.5">
            <h2 className="text-[14px] font-semibold text-heading">Team workload &amp; compliance</h2>
            <AppBadge variant="neutral">Last 7 days</AppBadge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-border bg-sunken/50 text-[11px] font-semibold text-muted">
                  <th className="px-4 py-2">User</th>
                  <th className="px-3 py-2">Milestones</th>
                  <th className="px-3 py-2">On approver</th>
                  <th className="px-3 py-2">7d logs</th>
                  <th className="px-4 py-2 text-right">Today</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.teamWorkload.slice(0, 8).map((u) => (
                  <tr key={u.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-heading">{u.name}</div>
                      <div className="text-[11px] text-muted">L1: {u.l1ManagerName}</div>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-foreground">{u.milestonesOwned}</td>
                    <td className="px-3 py-2.5 tabular-nums text-foreground">{u.pendingOnApprover}</td>
                    <td className="px-3 py-2.5 tabular-nums text-foreground">{u.logsLast7d}</td>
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
        </div>
      </section>
    </div>
  );
}
