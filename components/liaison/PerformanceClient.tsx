"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { BarChart3, CalendarDays, ChevronRight, FileSpreadsheet, HelpCircle, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback/States";
import type { LiaisonPerformanceTimelineLog, UserPerformanceRow, WorkloadBand } from "@/lib/liaison/constants";
import { fieldClass, fmtDate } from "./bits";
import { MultiPick, joinIds, pass, splitIds } from "@/components/ui/MultiPick";
import { PerformanceTimelineTab } from "./PerformanceTimelineTab";

function workloadVariant(band: WorkloadBand): "danger" | "warning" | "success" {
  if (band === "Overloaded") return "danger";
  if (band === "Loaded") return "warning";
  return "success";
}

export type PerfRange = "week" | "month" | "quarter" | "this_month" | "custom";
const WORKLOADS: WorkloadBand[] = ["Overloaded", "Loaded", "Available"];
const RATINGS: Band[] = ["Exceeds", "On track", "Needs attention", "No data"];

type SortKey = "overdue" | "workload" | "on_time" | "closed" | "logged" | "name";
type Band = UserPerformanceRow["band"];

const RANGES: { id: PerfRange; label: string }[] = [
  { id: "week", label: "7 days" },
  { id: "month", label: "30 days" },
  { id: "quarter", label: "90 days" },
  { id: "this_month", label: "This month" },
  { id: "custom", label: "Pick dates" },
];
const SORTS: { id: SortKey; label: string }[] = [
  { id: "overdue", label: "Most overdue first" },
  { id: "workload", label: "Most open tasks first" },
  { id: "on_time", label: "Lowest on time first" },
  { id: "closed", label: "Most tasks closed first" },
  { id: "logged", label: "Fewest days logged first" },
  { id: "name", label: "Name (A to Z)" },
];
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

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
  from = "",
  to = "",
  projectId,
  userId,
  initialOpen,
  initialTab = "scorecard",
  initialTimelineView = "list",
  returnTo,
  initialView = {},
  canExport = false,
}: {
  data: {
    today: string;
    fromDate: string;
    toDate: string;
    workingDays: number;
    capacity: number;
    projects: { id: string; name: string }[];
    people: { id: string; name: string }[];
    rows: UserPerformanceRow[];
  };
  timeline?: {
    range?: "7d" | "30d" | "90d" | "this_month" | "custom";
    month: string;
    fromDate: string;
    toDate: string;
    days: string[];
    logs: LiaisonPerformanceTimelineLog[];
  } | null;
  range: PerfRange;
  from?: string;
  to?: string;
  projectId: string;
  userId: string;
  initialOpen?: "workload" | "breakdown";
  initialTab?: "scorecard" | "timeline";
  initialTimelineView?: "list" | "date" | "task";
  returnTo?: string;
  /** Filters that run in the browser, read from the address. */
  initialView?: { q?: string; role?: string; workload?: string; rating?: string; overdue?: string; sort?: string };
  canExport?: boolean;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"scorecard" | "timeline">(initialTab);
  const oneUser = splitIds(userId).length === 1 ? userId : "";
  const targetRow = oneUser ? data.rows.find((r) => r.user_id === oneUser) || null : data.rows.length === 1 ? data.rows[0] : null;
  const [workloadUser, setWorkloadUser] = useState<UserPerformanceRow | null>(initialOpen === "workload" ? targetRow : null);
  const [breakdownUser, setBreakdownUser] = useState<UserPerformanceRow | null>(initialOpen === "breakdown" ? targetRow : null);
  const [showHelp, setShowHelp] = useState(false);
  const [customFrom, setCustomFrom] = useState(from || data.fromDate);
  const [customTo, setCustomTo] = useState(to || data.toDate);

  const [q, setQ] = useState(initialView.q || "");
  // role, workload and rating take several values (comma list in the URL)
  const [role, setRole] = useState<string[]>(splitIds(initialView.role));
  const [workload, setWorkload] = useState<string[]>(splitIds(initialView.workload).filter((w) => WORKLOADS.includes(w as WorkloadBand)));
  const [rating, setRating] = useState<string[]>(splitIds(initialView.rating).filter((b) => RATINGS.includes(b as Band)));
  const [overdueOnly, setOverdueOnly] = useState(initialView.overdue === "1");
  const [sort, setSort] = useState<SortKey>((SORTS.some((x) => x.id === initialView.sort) ? initialView.sort : "overdue") as SortKey);

  /** Address for the page: server filters (period, project, person) plus the browser ones. */
  function buildQuery(next: { range?: PerfRange; from?: string; to?: string; projectId?: string; userId?: string; tab?: "scorecard" | "timeline"; month?: string; tlRange?: "7d" | "30d" | "90d" | "this_month" | "custom"; tlFrom?: string; tlTo?: string } = {}) {
    const p = new URLSearchParams();
    const r = next.range ?? range;
    const pid = next.projectId ?? projectId;
    const uid = next.userId ?? userId;
    const t = next.tab ?? activeTab;
    const m = next.month ?? timeline?.month;
    const tr = next.tlRange ?? timeline?.range;
    if (t === "timeline") p.set("tab", "timeline");
    if (t === "timeline" && initialTimelineView !== "list") p.set("view", initialTimelineView);
    if (t === "timeline" && tr && tr !== "7d") p.set("tlRange", tr);
    if (t === "timeline" && tr === "custom") {
      const tf = next.tlFrom ?? timeline?.fromDate;
      const tt = next.tlTo ?? timeline?.toDate;
      if (tf) p.set("tlFrom", tf);
      if (tt) p.set("tlTo", tt);
    }
    if (m && t === "timeline" && tr === "this_month") p.set("month", m);
    if (returnTo) p.set("returnTo", returnTo);
    if (r && r !== "month") p.set("range", r);
    if (r === "custom") {
      p.set("from", next.from ?? customFrom);
      p.set("to", next.to ?? customTo);
    }
    if (pid) p.set("projectId", pid);
    if (uid) p.set("userId", uid);
    if (q.trim()) p.set("q", q.trim());
    if (role.length) p.set("role", joinIds(role));
    if (workload.length) p.set("workload", joinIds(workload));
    if (rating.length) p.set("rating", joinIds(rating));
    if (overdueOnly) p.set("overdue", "1");
    if (sort !== "overdue") p.set("sort", sort);
    const qs = p.toString();
    return qs ? `/liaison/performance?${qs}` : "/liaison/performance";
  }

  function pushFilter(next: Parameters<typeof buildQuery>[0]) {
    router.push(buildQuery(next));
  }

  // Browser-side filters change only the address, without reloading the data.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = setTimeout(() => window.history.replaceState(null, "", buildQuery()), 300);
    return () => clearTimeout(t);
  }, [q, role, workload, rating, overdueOnly, sort]);

  const roles = useMemo(() => Array.from(new Set(data.rows.map((r) => r.role_name))).sort(), [data.rows]);

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    const list = data.rows.filter(
      (r) =>
        (!query || `${r.user_name} ${r.role_name} ${r.projects_label}`.toLowerCase().includes(query)) &&
        pass(role, r.role_name) &&
        pass(workload, r.workload) &&
        pass(rating, r.band) &&
        (!overdueOnly || r.overdue_count > 0)
    );
    const onTime = (r: UserPerformanceRow) => (r.completed ? r.orig_on_time / r.completed : 2);
    const by: Record<SortKey, (a: UserPerformanceRow, b: UserPerformanceRow) => number> = {
      overdue: (a, b) => b.overdue_count - a.overdue_count || b.active_count - a.active_count,
      workload: (a, b) => b.active_count - a.active_count || b.overdue_count - a.overdue_count,
      on_time: (a, b) => onTime(a) - onTime(b) || b.completed - a.completed,
      closed: (a, b) => b.completed - a.completed,
      logged: (a, b) => a.logged_days - b.logged_days,
      name: (a, b) => a.user_name.localeCompare(b.user_name),
    };
    return [...list].sort(by[sort]);
  }, [data.rows, q, role, workload, rating, overdueOnly, sort]);

  // Team figures weighted by work done: a person with 50 closed tasks counts 50 times, not once.
  const team = useMemo(() => {
    const t = rows.reduce(
      (acc, r) => ({
        closed: acc.closed + r.completed,
        orig: acc.orig + r.orig_on_time,
        appr: acc.appr + r.appr_on_time,
        tat: acc.tat + r.sum_tat,
        sla: acc.sla + r.sum_sla,
        ext: acc.ext + r.ext_count,
        extDays: acc.extDays + r.ext_days,
        rej: acc.rej + r.rejected_count,
        active: acc.active + r.active_count,
        overdue: acc.overdue + r.overdue_count,
        logged: acc.logged + r.logged_days,
        overloaded: acc.overloaded + (r.workload === "Overloaded" ? 1 : 0),
      }),
      { closed: 0, orig: 0, appr: 0, tat: 0, sla: 0, ext: 0, extDays: 0, rej: 0, active: 0, overdue: 0, logged: 0, overloaded: 0 }
    );
    return {
      ...t,
      origPct: pct(t.orig, t.closed),
      apprPct: pct(t.appr, t.closed),
      firstPassPct: pct(t.closed, t.closed + t.rej),
      avgTat: t.closed ? Number((t.tat / t.closed).toFixed(1)) : null,
      avgSla: t.closed ? Number((t.sla / t.closed).toFixed(1)) : null,
      logPct: rows.length ? Math.min(100, Math.round((t.logged / (rows.length * data.workingDays)) * 100)) : null,
    };
  }, [rows, data.workingDays]);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const browserFilters = [q.trim(), role.length, workload.length, rating.length, overdueOnly ? "1" : ""].filter(Boolean).length;
  const serverFilters = [projectId, userId, range !== "month" ? range : ""].filter(Boolean).length;
  function resetAll() {
    setQ("");
    setRole([]);
    setWorkload([]);
    setRating([]);
    setOverdueOnly(false);
    setSort("overdue");
    router.push(activeTab === "timeline" ? "/liaison/performance?tab=timeline" : "/liaison/performance");
  }

  async function exportExcel() {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Performance");
    ws.columns = [
      { header: "Person", key: "name", width: 24 },
      { header: "Role", key: "role", width: 18 },
      { header: "Open tasks", key: "active", width: 11 },
      { header: "Overdue", key: "overdue", width: 10 },
      { header: "Workload", key: "workload", width: 12 },
      { header: "Closed", key: "closed", width: 9 },
      { header: "On time, first plan (%)", key: "orig", width: 20 },
      { header: "On time, with extensions (%)", key: "appr", width: 24 },
      { header: "Average days taken", key: "tat", width: 18 },
      { header: "Average days planned", key: "sla", width: 19 },
      { header: "Extensions", key: "ext", width: 11 },
      { header: "Approved first time (%)", key: "fp", width: 21 },
      { header: `Days logged (of ${data.workingDays})`, key: "logged", width: 18 },
      { header: "Rating", key: "band", width: 16 },
    ];
    for (const r of rows) {
      ws.addRow({
        name: r.user_name,
        role: r.role_name,
        active: r.active_count,
        overdue: r.overdue_count,
        workload: r.workload,
        closed: r.completed,
        orig: r.completed ? r.orig_sla_pct : "",
        appr: r.completed ? r.approved_sla_pct : "",
        tat: r.completed ? r.avg_tat : "",
        sla: r.completed ? r.avg_sla : "",
        ext: r.ext_count,
        fp: r.completed ? r.first_pass_pct : "",
        logged: r.logged_days,
        band: r.band,
      });
    }
    ws.getRow(1).font = { bold: true };
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf]), `liaison-performance-${data.fromDate}-to-${data.toDate}.xlsx`);
  }

  const periodLabel = `${fmtDate(data.fromDate)} to ${fmtDate(data.toDate)} · ${data.workingDays} working day${data.workingDays === 1 ? "" : "s"}`;

  return (
    <div className="space-y-4">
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
            Scorecard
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
            Daily timeline
          </button>
        </div>
        {activeTab === "scorecard" && (
          <AppButton size="sm" variant="ghost" onClick={() => setShowHelp((v) => !v)} leftIcon={<HelpCircle className="h-3.5 w-3.5" />} aria-expanded={showHelp}>
            How to read this
          </AppButton>
        )}
      </div>

      {activeTab === "timeline" && timeline ? (
        <PerformanceTimelineTab
          timeline={timeline}
          projects={data.projects}
          people={data.people}
          projectId={projectId}
          userId={userId}
          initialMode={initialTimelineView}
          initialQuery={initialView.q || ""}
          canExport={canExport}
          onFilterChange={(next) => pushFilter({ tab: "timeline", ...next })}
        />
      ) : (
        <>
          {showHelp && (
            <div className="space-y-1.5 rounded-xl border border-info-border bg-info-soft p-3.5 text-[13px] text-info-text">
              <p><strong>On time, first plan:</strong> closed tasks finished by the due date they started with.</p>
              <p><strong>On time, with extensions:</strong> closed tasks finished by their approved (extended) due date.</p>
              <p><strong>Days taken / planned:</strong> average days from start to done, against the days planned.</p>
              <p><strong>Approved first time:</strong> share of closed work that was not sent back by an approver.</p>
              <p><strong>Days logged:</strong> working days this person wrote a daily log, out of {data.workingDays} in the period (weekly offs and holidays from Settings left out).</p>
              <p><strong>Workload:</strong> Overloaded when open tasks are more than the capacity of {data.capacity}, or 2 or more are overdue. Loaded when over half the capacity. Otherwise available.</p>
              <p><strong>Rating:</strong> Exceeds at 90% or more on time with extensions and 80% or more on the first plan. On track at 70% or more with extensions. Needs attention below that. No data when nothing closed in the period.</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile label="People" value={String(rows.length)} hint={`${team.active} open tasks · ${team.overdue} overdue`} tone={team.overdue ? "text-danger-text" : "text-heading"} onClick={() => setOverdueOnly((v) => !v)} active={overdueOnly} title="Show only people with overdue work" />
            <Tile label="On time, first plan" value={team.origPct === null ? "—" : `${team.origPct}%`} hint={`${team.orig} of ${team.closed} closed tasks`} tone="text-heading" />
            <Tile label="On time, with extensions" value={team.apprPct === null ? "—" : `${team.apprPct}%`} hint={team.ext ? `${team.ext} extensions, +${team.extDays} days` : "No extensions"} tone="text-success-text" />
            <Tile label="Days taken / planned" value={team.avgTat === null ? "—" : `${team.avgTat} / ${team.avgSla}`} hint="Average per closed task" tone="text-heading" />
            <Tile label="Overloaded" value={String(team.overloaded)} hint={`Capacity ${data.capacity} open tasks each`} tone={team.overloaded ? "text-danger-text" : "text-heading"} onClick={() => setWorkload(workload.length === 1 && workload[0] === "Overloaded" ? [] : ["Overloaded"])} active={workload.length === 1 && workload[0] === "Overloaded"} title="Show only overloaded people" />
          </div>

          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <div role="tablist" aria-label="Period" className="inline-flex flex-wrap rounded-lg border border-border bg-sunken p-0.5">
                {RANGES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={range === opt.id}
                    onClick={() => (opt.id === "custom" ? pushFilter({ range: "custom" }) : pushFilter({ range: opt.id }))}
                    className={`min-h-9 rounded-md px-3 text-[13px] font-medium ${range === opt.id ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {range === "custom" && (
                <div className="flex flex-wrap items-center gap-2">
                  <input type="date" aria-label="From" value={customFrom} max={customTo || data.today} onChange={(e) => setCustomFrom(e.target.value)} className={`${fieldClass} sm:w-40`} />
                  <span className="text-[13px] text-muted">to</span>
                  <input type="date" aria-label="To" value={customTo} min={customFrom} max={data.today} onChange={(e) => setCustomTo(e.target.value)} className={`${fieldClass} sm:w-40`} />
                  <AppButton size="sm" variant="secondary" onClick={() => pushFilter({ range: "custom", from: customFrom, to: customTo })}>Show</AppButton>
                </div>
              )}
              <span className="text-[12.5px] text-muted">{periodLabel}</span>
            </div>

            <div className={`grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7 ${filtersOpen ? "" : "max-sm:[&>*:not(:first-child)]:hidden"}`}>
              <label className="relative col-span-2 block sm:col-span-3 lg:col-span-4 2xl:col-span-1">
                <span className="sr-only">Search people</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search person or project" className={`${fieldClass} pl-8`} />
              </label>
              <MultiPick ariaLabel="Project" allLabel="All projects" noun="projects" value={splitIds(projectId)} onChange={(v) => pushFilter({ projectId: joinIds(v) })} options={data.projects.map((p) => ({ id: p.id, label: p.name }))} />
              <MultiPick ariaLabel="Person" allLabel="Everyone" noun="people" value={splitIds(userId)} onChange={(v) => pushFilter({ userId: joinIds(v) })} options={data.people.map((u) => ({ id: u.id, label: u.name }))} />
              <MultiPick ariaLabel="Role" allLabel="Any role" noun="roles" value={role} onChange={setRole} options={roles.map((x) => ({ id: x, label: x }))} />
              <MultiPick ariaLabel="Workload" allLabel="Any workload" noun="workloads" value={workload} onChange={setWorkload} options={WORKLOADS.map((x) => ({ id: x, label: x }))} />
              <MultiPick ariaLabel="Rating" allLabel="Any rating" noun="ratings" value={rating} onChange={setRating} options={RATINGS.map((x) => ({ id: x, label: x }))} />
              <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort" className={fieldClass}>
                {SORTS.map((x) => (
                  <option key={x.id} value={x.id}>{x.label}</option>
                ))}
              </select>
            </div>
            <AppButton size="sm" variant="outline" className="w-full sm:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)} leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}>
              {filtersOpen ? "Hide filters" : `Filters${browserFilters + serverFilters ? ` · ${browserFilters + serverFilters}` : ""}`}
            </AppButton>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
              <label className="inline-flex items-center gap-2 text-foreground">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
                Only people with overdue work
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {rows.length} of {data.rows.length} {data.rows.length === 1 ? "person" : "people"}
                </span>
                {browserFilters + serverFilters > 0 && (
                  <AppButton size="sm" variant="ghost" onClick={resetAll} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>Reset filters</AppButton>
                )}
                {canExport && rows.length > 0 && (
                  <AppButton size="sm" variant="outline" onClick={exportExcel} leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}>Export</AppButton>
                )}
                <Link href="/liaison/settings" className="font-medium text-primary hover:underline">Change capacity ({data.capacity})</Link>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface shadow-sm">
            {rows.length === 0 ? (
              <EmptyState
                compact
                title={data.rows.length ? "No one matches these filters" : "No performance records for this period"}
                action={browserFilters + serverFilters > 0 ? <AppButton size="sm" variant="secondary" onClick={resetAll}>Reset filters</AppButton> : undefined}
              />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead className="border-b border-border bg-sunken text-left text-xs font-medium text-muted">
                      <tr>
                        <th className="whitespace-nowrap px-3 py-2.5">Person</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5" title="Open tasks against capacity">Workload</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title="Open tasks past their due date">Overdue</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title="Tasks closed in the period">Closed</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title="Closed by the first due date">On time (1st)</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title="Closed by the approved, extended due date">On time (ext)</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title="Average days from start to done / days planned">Days / plan</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title="Due date extensions on closed tasks">Ext.</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title="Closed work not sent back by an approver">1st approval</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5 text-right" title={`Working days with a daily log, of ${data.workingDays}`}>Days logged</th>
                        <th className="whitespace-nowrap px-2.5 py-2.5">Rating</th>
                        <th className="whitespace-nowrap px-3 py-2.5 text-right">By project</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((r) => (
                        <tr key={r.user_id} className="hover:bg-surface-hover">
                          <td className="max-w-[220px] px-3 py-2.5">
                            <Link href={`/liaison/tasks?owner=${r.user_id}&status=open`} className="block truncate font-semibold text-heading hover:text-primary hover:underline" title={`Open tasks of ${r.user_name}`}>
                              {r.user_name}
                            </Link>
                            <div className="truncate text-[11.5px] text-muted">{r.role_name} · {r.projects_label}</div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5">
                            <button
                              type="button"
                              onClick={() => setWorkloadUser(r)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-transparent p-0.5 text-left transition-colors hover:border-border hover:bg-sunken"
                              title="See the open tasks behind this"
                            >
                              <AppBadge variant={workloadVariant(r.workload)} withDot>
                                {r.workload}
                              </AppBadge>
                              <span className="text-[12px] font-medium tabular-nums text-subtle">
                                {r.active_count} of {r.capacity}
                              </span>
                            </button>
                          </td>
                          <td className={`px-2.5 py-2.5 text-right tabular-nums ${r.overdue_count ? "font-semibold text-danger-text" : "text-subtle"}`}>
                            {r.overdue_count ? <Link href={`/liaison/tasks?owner=${r.user_id}&status=open&due=overdue`} className="hover:underline">{r.overdue_count}</Link> : "0"}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-medium tabular-nums text-foreground">{r.completed}</td>
                          <td className="px-2.5 py-2.5 text-right font-medium tabular-nums text-foreground">{r.completed > 0 ? `${r.orig_sla_pct}%` : "—"}</td>
                          <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-heading">{r.completed > 0 ? `${r.approved_sla_pct}%` : "—"}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-foreground">{r.completed > 0 ? `${r.avg_tat} / ${r.avg_sla}` : "—"}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-subtle">{r.ext_count > 0 ? `${r.ext_count} (+${r.ext_days} days)` : "—"}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground">{r.completed > 0 ? `${r.first_pass_pct}%` : "—"}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground" title={`${r.daily_log_pct}%`}>{r.logged_days} of {data.workingDays}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5">
                            <AppBadge variant={perfBandVariant(r.band)}>{r.band}</AppBadge>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <AppButton size="sm" variant="ghost" onClick={() => setBreakdownUser(r)} leftIcon={<BarChart3 className="h-3.5 w-3.5" />} aria-label={`Projects of ${r.user_name}`}>
                              {r.breakdown.length}
                            </AppButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {rows.length > 1 && (
                      <tfoot className="border-t-2 border-border bg-sunken/60 text-[12.5px] font-semibold text-heading">
                        <tr>
                          <td className="px-3 py-2.5">Team ({rows.length})</td>
                          <td className="px-2.5 py-2.5 tabular-nums">{team.active} open</td>
                          <td className={`px-2.5 py-2.5 text-right tabular-nums ${team.overdue ? "text-danger-text" : ""}`}>{team.overdue}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{team.closed}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{team.origPct === null ? "—" : `${team.origPct}%`}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{team.apprPct === null ? "—" : `${team.apprPct}%`}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{team.avgTat === null ? "—" : `${team.avgTat} / ${team.avgSla}`}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{team.ext || "—"}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{team.firstPassPct === null ? "—" : `${team.firstPassPct}%`}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{team.logPct === null ? "—" : `${team.logPct}%`}</td>
                          <td className="px-2.5 py-2.5" colSpan={2} />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                <ul className="divide-y divide-border md:hidden">
                  {rows.map((r) => (
                    <li key={r.user_id} className="space-y-2.5 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link href={`/liaison/tasks?owner=${r.user_id}&status=open`} className="text-[14.5px] font-semibold text-heading hover:underline">{r.user_name}</Link>
                          <p className="text-[12px] text-muted">{r.role_name}</p>
                        </div>
                        <AppBadge variant={perfBandVariant(r.band)}>{r.band}</AppBadge>
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-sunken/40 p-2.5 text-[12px]">
                        <div>
                          <span className="block text-muted">On time</span>
                          <span className="font-semibold tabular-nums text-foreground">{r.completed > 0 ? `${r.orig_sla_pct}%` : "—"}</span>
                        </div>
                        <div>
                          <span className="block text-muted">With extensions</span>
                          <span className="font-semibold tabular-nums text-heading">{r.completed > 0 ? `${r.approved_sla_pct}%` : "—"}</span>
                        </div>
                        <div>
                          <span className="block text-muted">Days taken / planned</span>
                          <span className="font-semibold tabular-nums text-foreground">{r.completed > 0 ? `${r.avg_tat} / ${r.avg_sla}` : "—"}</span>
                        </div>
                        <div>
                          <span className="block text-muted">Overdue</span>
                          <span className={`font-semibold tabular-nums ${r.overdue_count ? "text-danger-text" : "text-foreground"}`}>{r.overdue_count}</span>
                        </div>
                        <div>
                          <span className="block text-muted">Closed</span>
                          <span className="font-semibold tabular-nums text-foreground">{r.completed}</span>
                        </div>
                        <div>
                          <span className="block text-muted">Days logged</span>
                          <span className="font-semibold tabular-nums text-foreground">{r.logged_days} of {data.workingDays}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <AppButton size="sm" variant="outline" className="min-h-10 flex-1" onClick={() => setWorkloadUser(r)}>
                          {r.workload}: {r.active_count} of {r.capacity} open
                        </AppButton>
                        <AppButton size="sm" variant="ghost" className="min-h-10" onClick={() => setBreakdownUser(r)} rightIcon={<ChevronRight className="h-3.5 w-3.5" />}>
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
                  <p className="text-[11.5px] text-muted">Open tasks of capacity</p>
                  <p className="mt-0.5 text-[17px] font-bold tabular-nums text-heading">
                    {workloadUser.active_count} of {workloadUser.capacity}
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
                    ? `Overloaded because ${workloadUser.overdue_count} open tasks are past their due date (2 or more counts as overloaded).`
                    : `Overloaded because ${workloadUser.active_count} open tasks are more than the capacity of ${workloadUser.capacity}.`
                  : workloadUser.workload === "Loaded"
                    ? `Loaded because ${workloadUser.active_count} open tasks are more than half the capacity of ${workloadUser.capacity}.`
                    : `Available because ${workloadUser.active_count} open tasks are within half the capacity of ${workloadUser.capacity}.`}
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
            <DialogTitle>{breakdownUser?.user_name} · By project</DialogTitle>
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
                      <th className="px-3 py-2 text-right">Late</th>
                      <th className="px-3 py-2 text-right">Days taken / planned</th>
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
                        <td className="px-3 py-2 text-right tabular-nums">{b.avg_tat} / {b.avg_sla}</td>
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

function Tile({ label, value, hint, tone, onClick, active, title }: { label: string; value: string; hint: string; tone: string; onClick?: () => void; active?: boolean; title?: string }) {
  const cls = `rounded-xl border p-3.5 text-left shadow-sm ${active ? "border-primary bg-primary/[0.04] ring-1 ring-primary/30" : "border-border bg-surface"} ${onClick ? "hover:border-border-active hover:bg-surface-hover" : ""}`;
  const inner = (
    <>
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <p className={`mt-1 text-[22px] font-bold tabular-nums ${tone}`}>{value}</p>
      <p className="text-[11.5px] leading-snug text-muted">{hint}</p>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} title={title} className={cls}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}
