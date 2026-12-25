"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { CalendarDays, FileSpreadsheet, GitBranch, List, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { EmptyState } from "@/components/ui/feedback/States";
import type { LiaisonPerformanceTimelineLog } from "@/lib/liaison/constants";
import { fieldClass, fmtDate } from "./bits";
import { MultiPick, joinIds, pass, splitIds } from "@/components/ui/MultiPick";
import { WORK_ORIGIN_OPTIONS, WorkKindBadge, WorkLinkText } from "./WorkKind";
import { WORK_ORIGIN_LABEL, workLinkLabel, workLinkOf, type WorkLink, type WorkOrigin } from "@/lib/liaison/work-kind";

interface PerformanceTimelineTabProps {
  timeline: {
    range?: "7d" | "30d" | "90d" | "this_month" | "custom";
    month: string;
    fromDate: string;
    toDate: string;
    days: string[];
    logs: LiaisonPerformanceTimelineLog[];
  };
  projects: { id: string; name: string }[];
  people: { id: string; name: string }[];
  projectId: string;
  userId: string;
  initialMode?: "list" | "date" | "task";
  initialQuery?: string;
  canExport?: boolean;
  onFilterChange: (next: {
    tlRange?: "7d" | "30d" | "90d" | "this_month" | "custom";
    tlFrom?: string;
    tlTo?: string;
    month?: string;
    projectId?: string;
    userId?: string;
  }) => void;
}

function statusVariant(status: string): "success" | "info" | "warning" | "neutral" {
  const s = status.toLowerCase();
  if (s === "done" || s === "complete" || s === "completed" || s === "closed") return "success";
  if (s.includes("progress") || s.includes("check")) return "info";
  if (s === "hold") return "warning";
  return "neutral";
}

function fmtDayHeading(iso: string): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
    weekday: "short",
  });
}

export function PerformanceTimelineTab({
  timeline,
  projects,
  people,
  projectId,
  userId,
  initialMode = "list",
  initialQuery = "",
  canExport = false,
  onFilterChange,
}: PerformanceTimelineTabProps) {
  const [mode, setMode] = useState<"list" | "date" | "task">(initialMode);
  const [query, setQuery] = useState(initialQuery);
  const activeRange = timeline.range || "7d";
  const [customFrom, setCustomFrom] = useState(timeline.fromDate);
  const [customTo, setCustomTo] = useState(timeline.toDate);
  const [loggedOnly, setLoggedOnly] = useState(false);
  const [kind, setKind] = useState<string[]>([]);
  const [link, setLink] = useState<string[]>([]);
  const [halves, setHalves] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>([]);
  const statuses = useMemo(() => Array.from(new Set(timeline.logs.map((l) => l.status))).sort(), [timeline.logs]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const localFilters = [query.trim(), kind.length, link.length, halves.length, status.length].filter(Boolean).length;
  const resetLocal = () => {
    setQuery("");
    setKind([]);
    setLink([]);
    setHalves([]);
    setStatus([]);
  };

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return timeline.logs.filter((l) => {
      if (!pass(kind, l.origin)) return false;
      if (!pass(link, workLinkOf(l))) return false;
      if (!pass(status, l.status)) return false;
      if (halves.length > 0) {
        const hasBoth = Boolean(l.first_half_log && l.second_half_log);
        const matchesBoth = halves.includes("both") && hasBoth;
        const matchesMissing = halves.includes("missing") && !hasBoth;
        if (!matchesBoth && !matchesMissing) return false;
      }
      if (!q) return true;
      const hay = [
        WORK_ORIGIN_LABEL[l.origin],
        workLinkLabel(l),
        l.activity_title,
        l.task_no ? `T-${l.task_no}` : "",
        l.project_name,
        l.case_no || "",
        l.user_name,
        l.first_half_log || "",
        l.second_half_log || "",
        l.notes || "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [timeline.logs, query, kind, link, status, halves]);

  const logsByDate = useMemo(() => {
    const map = new Map<string, LiaisonPerformanceTimelineLog[]>();
    for (const l of filteredLogs) {
      const bucket = map.get(l.log_date) || [];
      bucket.push(l);
      map.set(l.log_date, bucket);
    }
    return map;
  }, [filteredLogs]);

  const groupedByActivity = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        task_id: string | null;
        task_no: number | null;
        title: string;
        project_name: string;
        case_id: string | null;
        case_no: string | null;
        user_name: string;
        entries: LiaisonPerformanceTimelineLog[];
      }
    >();
    for (const l of filteredLogs) {
      const key = l.task_id ? `task:${l.task_id}:${l.user_id}` : `act:${l.project_id}:${l.activity_title.toLowerCase()}:${l.user_id}`;
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          task_id: l.task_id,
          task_no: l.task_no,
          title: l.activity_title,
          project_name: l.project_name,
          case_id: l.case_id,
          case_no: l.case_no,
          user_name: l.user_name,
          entries: [],
        };
        map.set(key, group);
      }
      group.entries.push(l);
    }
    return Array.from(map.values());
  }, [filteredLogs]);

  const activeDayCount = logsByDate.size;
  const halfSessionsCount = useMemo(
    () =>
      filteredLogs.reduce(
        (sum, l) => sum + (l.first_half_log ? 1 : 0) + (l.second_half_log ? 1 : 0),
        0
      ),
    [filteredLogs]
  );

  const exportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Daily Timeline");
    ws.columns = [
      { header: "Date", key: "date", width: 14 },
      { header: "Person", key: "user", width: 22 },
      { header: "Project", key: "project", width: 20 },
      { header: "Milestone / Stage", key: "milestone", width: 24 },
      { header: "Task #", key: "taskNo", width: 10 },
      { header: "Activity / Task", key: "title", width: 32 },
      { header: "1st Half", key: "firstHalf", width: 36 },
      { header: "2nd Half", key: "secondHalf", width: 36 },
      { header: "Status", key: "status", width: 14 },
      { header: "Kind", key: "kind", width: 20 },
      { header: "Linked to", key: "link", width: 26 },
    ];
    for (const l of filteredLogs) {
      ws.addRow({
        date: fmtDate(l.log_date),
        user: l.user_name,
        project: l.sub_project_name ? `${l.project_name} / ${l.sub_project_name}` : l.project_name,
        milestone: l.case_no ? `${l.case_no}${l.stage_seq ? ` · Step ${l.stage_seq}` : ""}` : "Project general",
        taskNo: l.task_no ? `T-${l.task_no}` : "—",
        title: l.activity_title,
        firstHalf: l.first_half_log || "—",
        secondHalf: l.second_half_log || "—",
        status: l.status,
        kind: WORK_ORIGIN_LABEL[l.origin],
        link: workLinkLabel(l),
      });
    }
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf]), `liaison-timeline-${timeline.month}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Timeline view" className="inline-flex flex-wrap rounded-lg border border-border bg-sunken p-0.5">
            {(
              [
                { id: "list", label: "List", icon: List },
                { id: "date", label: "By date", icon: CalendarDays },
                { id: "task", label: "By activity", icon: GitBranch },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                onClick={() => setMode(m.id)}
                className={`min-h-9 inline-flex items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ${mode === m.id ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"}`}
              >
                <m.icon className="h-3.5 w-3.5" aria-hidden />
                {m.label}
              </button>
            ))}
          </div>
          {canExport && (
            <AppButton type="button" size="sm" variant="outline" disabled={filteredLogs.length === 0} onClick={exportExcel} leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}>
              Export
            </AppButton>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "7d", label: "7 days" },
              { id: "30d", label: "30 days" },
              { id: "90d", label: "90 days" },
              { id: "this_month", label: "This month" },
              { id: "custom", label: "Date range" },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                if (preset.id === "custom") {
                  onFilterChange({ tlRange: "custom", tlFrom: customFrom || timeline.fromDate, tlTo: customTo || timeline.toDate });
                } else if (preset.id === "this_month") {
                  onFilterChange({ tlRange: "this_month", month: timeline.month });
                } else {
                  onFilterChange({ tlRange: preset.id });
                }
              }}
              className={`h-8 rounded-md px-2.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                activeRange === preset.id
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "border border-primary/30 bg-surface text-accent-soft-text hover:bg-accent-soft/65"
              }`}
            >
              {preset.label}
            </button>
          ))}
          {activeRange === "this_month" && (
            <input
              type="month"
              value={timeline.month}
              onChange={(e) => e.target.value && onFilterChange({ tlRange: "this_month", month: e.target.value })}
              aria-label="Month"
              className={`${fieldClass} h-8 sm:w-40`}
            />
          )}
          {activeRange === "custom" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="date"
                aria-label="From date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className={`${fieldClass} h-8 sm:w-36`}
              />
              <span className="text-xs text-muted">to</span>
              <input
                type="date"
                aria-label="To date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className={`${fieldClass} h-8 sm:w-36`}
              />
              <AppButton
                size="sm"
                variant="primary"
                onClick={() => customFrom && customTo && onFilterChange({ tlRange: "custom", tlFrom: customFrom, tlTo: customTo })}
              >
                Apply
              </AppButton>
            </div>
          )}
        </div>

        <div className={`grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7 ${filtersOpen ? "" : "max-sm:[&>*:not(:first-child)]:hidden"}`}>
          <label className="relative col-span-2 block sm:col-span-3 lg:col-span-4 2xl:col-span-1">
            <span className="sr-only">Search</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search activity, T-no, person or note" className={`${fieldClass} pl-8`} />
          </label>
          <MultiPick ariaLabel="Project" allLabel="All projects" noun="projects" value={splitIds(projectId)} onChange={(v) => onFilterChange({ projectId: joinIds(v) })} options={projects.map((p) => ({ id: p.id, label: p.name }))} />
          <MultiPick ariaLabel="Person" allLabel="Everyone" noun="people" value={splitIds(userId)} onChange={(v) => onFilterChange({ userId: joinIds(v) })} options={people.map((u) => ({ id: u.id, label: u.name }))} />
          <MultiPick ariaLabel="Kind of work" allLabel="Any kind" noun="kinds" value={kind} onChange={setKind} options={WORK_ORIGIN_OPTIONS} />
          <MultiPick
            ariaLabel="Linked to"
            allLabel="Any link"
            noun="links"
            value={link}
            onChange={setLink}
            options={[
              { id: "milestone", label: "A milestone" },
              { id: "project", label: "Project only" },
            ]}
          />
          <MultiPick
            ariaLabel="Half-day notes"
            allLabel="Any notes"
            noun="note filters"
            value={halves}
            onChange={setHalves}
            options={[
              { id: "both", label: "Both halves written" },
              { id: "missing", label: "A half is missing" },
            ]}
          />
          <MultiPick ariaLabel="Status" allLabel="Any status" noun="statuses" value={status} onChange={setStatus} options={statuses.map((x) => ({ id: x, label: x }))} />
        </div>
        <AppButton size="sm" variant="outline" className="w-full sm:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)} leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}>
          {filtersOpen ? "Hide filters" : `Filters${localFilters ? ` · ${localFilters}` : ""}`}
        </AppButton>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
          <span>
            <strong className="text-foreground">{filteredLogs.length}</strong> {filteredLogs.length === 1 ? "entry" : "entries"} on{" "}
            <strong className="text-foreground">{activeDayCount}</strong> of {timeline.days.length} days ·{" "}
            <strong className="text-foreground">{halfSessionsCount}</strong> half-day notes written
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {mode === "date" && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-subtle">
                <input type="checkbox" checked={loggedOnly} onChange={(e) => setLoggedOnly(e.target.checked)} className="h-4 w-4 accent-primary" />
                Only days with logs
              </label>
            )}
            {localFilters > 0 && (
              <AppButton size="sm" variant="ghost" onClick={resetLocal} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>
                Reset filters
              </AppButton>
            )}
          </div>
        </div>
      </div>

      {mode === "list" ? (
        filteredLogs.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-6">
            <EmptyState compact title={localFilters ? "No entries match these filters" : "No daily logs for this month"} />
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-surface shadow-sm">
            <div className="hidden overflow-x-auto rounded-xl md:block">
              <table className="w-full text-[13px]">
                <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Person</th>
                    <th className="px-3 py-2.5">Activity</th>
                    <th className="px-3 py-2.5" title="Where the work came from, and what it is for">Kind and linked to</th>
                    <th className="px-3 py-2.5">1st half</th>
                    <th className="px-3 py-2.5">2nd half</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...filteredLogs].sort((a, b) => (a.log_date < b.log_date ? 1 : a.log_date > b.log_date ? -1 : 0)).map((e) => (
                    <tr key={e.id} className="align-top hover:bg-surface-hover">
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-foreground">{fmtDate(e.log_date)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-foreground">{e.user_name}</td>
                      <td className="max-w-[260px] px-3 py-2.5">
                        <div className="font-medium text-heading">
                          {e.task_no && e.task_id ? (
                            <Link href={`/liaison/tasks/${e.task_id}`} className="mr-1.5 font-mono text-[12px] text-primary hover:underline">T-{e.task_no}</Link>
                          ) : null}
                          {e.task_id ? <Link href={`/liaison/tasks/${e.task_id}`} className="hover:text-primary hover:underline">{e.activity_title}</Link> : e.activity_title}
                        </div>
                        <div className="text-[12px] text-muted">
                          {e.project_name}
                          {e.sub_project_name ? ` / ${e.sub_project_name}` : ""} · {e.activity_type}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <WorkKindBadge origin={e.origin} />
                        <div className="mt-1 text-[12px]"><WorkLinkText row={e} /></div>
                      </td>
                      <td className="max-w-[240px] whitespace-pre-wrap px-3 py-2.5 text-foreground">{e.first_half_log || <span className="italic text-muted">Not written</span>}</td>
                      <td className="max-w-[240px] whitespace-pre-wrap px-3 py-2.5 text-foreground">{e.second_half_log || <span className="italic text-muted">Not written</span>}</td>
                      <td className="whitespace-nowrap px-3 py-2.5"><AppBadge variant={statusVariant(e.status)}>{e.status}</AppBadge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-border md:hidden">
              {[...filteredLogs].sort((a, b) => (a.log_date < b.log_date ? 1 : a.log_date > b.log_date ? -1 : 0)).map((e) => (
                <li key={e.id} className="space-y-2 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[12px] text-muted">{fmtDate(e.log_date)} · {e.user_name}</p>
                      <p className="text-[14px] font-semibold text-heading">
                        {e.task_no ? <span className="mr-1.5 font-mono text-[12px] text-primary">T-{e.task_no}</span> : null}
                        {e.activity_title}
                      </p>
                    </div>
                    <AppBadge variant={statusVariant(e.status)}>{e.status}</AppBadge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                    <WorkKindBadge origin={e.origin} />
                    <WorkLinkText row={e} />
                  </div>
                  <dl className="grid gap-1.5 text-[12.5px]">
                    <div><dt className="font-medium text-subtle">1st half</dt><dd className="whitespace-pre-wrap text-foreground">{e.first_half_log || <span className="italic text-muted">Not written</span>}</dd></div>
                    <div><dt className="font-medium text-subtle">2nd half</dt><dd className="whitespace-pre-wrap text-foreground">{e.second_half_log || <span className="italic text-muted">Not written</span>}</dd></div>
                  </dl>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : mode === "date" ? (
        <div className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm">
          {timeline.days.map((dayIso) => {
            const entries = logsByDate.get(dayIso) || [];
            if (loggedOnly && entries.length === 0) return null;
            return (
              <div key={dayIso} className="p-3.5 sm:p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-heading">{fmtDayHeading(dayIso)}</span>
                  <span className="rounded-full bg-sunken px-2.5 py-0.5 text-[11.5px] font-medium text-muted">
                    {entries.length} {entries.length === 1 ? "activity" : "activities"}
                  </span>
                </div>
                {entries.length === 0 ? (
                  <p className="text-[12.5px] italic text-muted">No activity logged on this date.</p>
                ) : (
                  <div className="space-y-2">
                    {entries.map((e) => (
                      <div key={e.id} className="rounded-lg border border-border bg-sunken/30 p-3 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-semibold text-heading">
                              {e.task_no ? (
                                <Link href={`/liaison/tasks/${e.task_id}`} className="mr-1.5 font-mono text-[12px] text-primary hover:underline">
                                  T-{e.task_no}
                                </Link>
                              ) : null}
                              {e.activity_title}
                            </div>
                            <p className="mt-0.5 text-[12px] text-muted">
                              {e.user_name} · {e.project_name}
                              {e.sub_project_name ? ` / ${e.sub_project_name}` : ""}
                              {e.case_no ? ` · ${e.case_no}${e.stage_seq ? ` (Step ${e.stage_seq})` : ""}` : ""}
                              {` · ${e.activity_type}`}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
                              <WorkKindBadge origin={e.origin} />
                              <WorkLinkText row={e} />
                            </div>
                          </div>
                          <AppBadge variant={statusVariant(e.status)}>{e.status}</AppBadge>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="rounded-md border border-border bg-surface px-3 py-2 text-[12.5px]">
                            <div className="text-[11.5px] font-semibold text-muted">1st half</div>
                            <div className="mt-0.5 text-foreground whitespace-pre-wrap">
                              {e.first_half_log || <span className="italic text-muted">Not recorded</span>}
                            </div>
                          </div>
                          <div className="rounded-md border border-border bg-surface px-3 py-2 text-[12.5px]">
                            <div className="text-[11.5px] font-semibold text-muted">2nd half</div>
                            <div className="mt-0.5 text-foreground whitespace-pre-wrap">
                              {e.second_half_log || <span className="italic text-muted">Not recorded</span>}
                            </div>
                          </div>
                        </div>
                        {e.notes && !e.first_half_log && !e.second_half_log && (
                          <div className="text-[12px] text-muted">Note: {e.notes}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {loggedOnly && activeDayCount === 0 && (
            <EmptyState compact title="No daily logs found for this month and filter" />
          )}
        </div>
      ) : groupedByActivity.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-6">
          <EmptyState compact title="No activity timeline records match this filter" />
        </div>
      ) : (
        <div className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm">
          {groupedByActivity.map((group) => (
            <div key={group.key} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-[14.5px] font-semibold text-heading">
                    {group.task_no && group.task_id ? (
                      <Link href={`/liaison/tasks/${group.task_id}`} className="mr-1.5 font-mono text-[12.5px] text-primary hover:underline">
                        T-{group.task_no}
                      </Link>
                    ) : null}
                    {group.title}
                  </h3>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {group.user_name} · {group.project_name}
                  </p>
                  {group.entries[0] && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
                      <WorkKindBadge origin={group.entries[0].origin} />
                      <WorkLinkText row={group.entries[0]} />
                    </div>
                  )}
                </div>
                <AppBadge variant="info">{group.entries.length} {group.entries.length === 1 ? "day" : "days"} logged</AppBadge>
              </div>
              <div className="mt-3 ml-2 border-l-2 border-border pl-4 space-y-3">
                {group.entries.map((e) => (
                  <div key={e.id} className="relative space-y-1.5">
                    <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-surface" aria-hidden />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-foreground">{fmtDayHeading(e.log_date)}</span>
                      <AppBadge variant={statusVariant(e.status)}>{e.status}</AppBadge>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="rounded-md border border-border bg-sunken/40 px-3 py-2 text-[12.5px]">
                        <div className="text-[11.5px] font-semibold text-muted">1st half</div>
                        <div className="mt-0.5 text-foreground whitespace-pre-wrap">
                          {e.first_half_log || <span className="italic text-muted">Not recorded</span>}
                        </div>
                      </div>
                      <div className="rounded-md border border-border bg-sunken/40 px-3 py-2 text-[12.5px]">
                        <div className="text-[11.5px] font-semibold text-muted">2nd half</div>
                        <div className="mt-0.5 text-foreground whitespace-pre-wrap">
                          {e.second_half_log || <span className="italic text-muted">Not recorded</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
