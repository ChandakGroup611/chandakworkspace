"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { CalendarDays, FileSpreadsheet, GitBranch, Search } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { EmptyState } from "@/components/ui/feedback/States";
import type { LiaisonPerformanceTimelineLog } from "@/lib/liaison/constants";
import { fieldClass, fmtDate } from "./bits";

interface PerformanceTimelineTabProps {
  timeline: {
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
  onFilterChange: (next: { month?: string; projectId?: string; userId?: string }) => void;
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
  onFilterChange,
}: PerformanceTimelineTabProps) {
  const [mode, setMode] = useState<"date" | "task">("date");
  const [query, setQuery] = useState("");
  const [loggedOnly, setLoggedOnly] = useState(false);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return timeline.logs.filter((l) => {
      if (!q) return true;
      const hay = [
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
  }, [timeline.logs, query]);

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
      { header: "Officer", key: "user", width: 22 },
      { header: "Project", key: "project", width: 20 },
      { header: "Milestone / Stage", key: "milestone", width: 24 },
      { header: "Task #", key: "taskNo", width: 10 },
      { header: "Activity / Task", key: "title", width: 32 },
      { header: "1st Half", key: "firstHalf", width: 36 },
      { header: "2nd Half", key: "secondHalf", width: 36 },
      { header: "Status", key: "status", width: 14 },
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
      });
    }
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf]), `liaison-timeline-${timeline.month}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Timeline view mode" className="inline-flex rounded-lg border border-border bg-sunken p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "date"}
              onClick={() => setMode("date")}
              className={`min-h-9 inline-flex items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ${
                mode === "date" ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" aria-hidden />
              By Date ({timeline.days[0]?.slice(-2)} → {timeline.days[timeline.days.length - 1]?.slice(-2)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "task"}
              onClick={() => setMode("task")}
              className={`min-h-9 inline-flex items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ${
                mode === "task" ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" aria-hidden />
              By Activity / Task
            </button>
          </div>

          <input
            type="month"
            value={timeline.month}
            onChange={(e) => e.target.value && onFilterChange({ month: e.target.value })}
            aria-label="Select timeline month"
            className={`${fieldClass} sm:w-40`}
          />

          <select
            value={projectId}
            onChange={(e) => onFilterChange({ projectId: e.target.value })}
            aria-label="Filter timeline by project"
            className={`${fieldClass} sm:w-48`}
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={userId}
            onChange={(e) => onFilterChange({ userId: e.target.value })}
            aria-label="Filter timeline by officer"
            className={`${fieldClass} sm:w-44`}
          >
            <option value="">All officers</option>
            {people.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search task or half-day note…"
              className={`${fieldClass} pl-8 sm:w-52`}
            />
          </div>
          {mode === "date" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-subtle">
              <input
                type="checkbox"
                checked={loggedOnly}
                onChange={(e) => setLoggedOnly(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Logged days only
            </label>
          )}
          <AppButton
            type="button"
            size="sm"
            variant="outline"
            disabled={filteredLogs.length === 0}
            onClick={exportExcel}
            leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}
          >
            Export Excel
          </AppButton>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-muted px-1">
        <span>
          Showing <strong className="text-foreground">{filteredLogs.length}</strong> entries across{" "}
          <strong className="text-foreground">{activeDayCount}</strong> of {timeline.days.length} days
        </span>
        <span>·</span>
        <span>
          <strong className="text-foreground">{halfSessionsCount}</strong> half-day sessions recorded
        </span>
      </div>

      {mode === "date" ? (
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
                          </div>
                          <AppBadge variant={statusVariant(e.status)}>{e.status}</AppBadge>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="rounded-md border border-border bg-surface px-3 py-2 text-[12.5px]">
                            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">1st Half</div>
                            <div className="mt-0.5 text-foreground whitespace-pre-wrap">
                              {e.first_half_log || <span className="italic text-muted">Not recorded</span>}
                            </div>
                          </div>
                          <div className="rounded-md border border-border bg-surface px-3 py-2 text-[12.5px]">
                            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">2nd Half</div>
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
                    {group.case_no ? ` · ${group.case_no}` : ""}
                  </p>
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
                        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">1st Half</div>
                        <div className="mt-0.5 text-foreground whitespace-pre-wrap">
                          {e.first_half_log || <span className="italic text-muted">Not recorded</span>}
                        </div>
                      </div>
                      <div className="rounded-md border border-border bg-sunken/40 px-3 py-2 text-[12.5px]">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">2nd Half</div>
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
