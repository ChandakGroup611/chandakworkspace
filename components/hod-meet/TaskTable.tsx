"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Columns3, Plus } from "lucide-react";
import { HealthBadge } from "@/components/hod-meet/CheckIn";
import Link from "next/link";
import { RowLink } from "@/components/hod-meet/shared/RowLink";
import { Avatar, DueBadge, HodStatus, LateBadge, PriorityPill, ScheduleBar, fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { InlineField, InlineSelect } from "@/components/hod-meet/InlineTaskCells";
import { TaskRowMenu } from "@/components/hod-meet/TaskRowMenu";
import { daysLate, durationDays, isDone, rollUp, type HodTaskRow } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { AppButton } from "@/components/ui/AppButton";

/** Tasks as a table on laptops and one card per task on phones. */
/** Sub-task and checklist progress, e.g. "2 of 5 done · 40%". */
function RollUp({ t }: { t: HodTaskRow }) {
  const pct = rollUp(t);
  if (pct === null) return null;
  const parts = [t.sub_total ? `${t.sub_done}/${t.sub_total} sub-tasks` : "", t.check_total ? `${t.check_done}/${t.check_total} checklist` : ""].filter(Boolean);
  return (
    <span className="mt-1 flex items-center gap-2 text-[12px] text-muted" title={parts.join(", ")}>
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-hover"><span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></span>
      {pct}% · {parts.join(" · ")}
    </span>
  );
}

/** Columns a person can show or hide; the choice is kept in this browser. */
const COLUMNS = [
  { id: "code", label: "ID" },
  { id: "project", label: "Project" },
  { id: "status", label: "Status" },
  { id: "priority", label: "Priority" },
  { id: "owner", label: "Owner" },
  { id: "start", label: "Start Date" },
  { id: "first_due", label: "Due Date" },
  { id: "due", label: "Updated Due Date" },
  { id: "reason", label: "Reason of Extended Date" },
  { id: "duration", label: "Duration" },
  { id: "schedule", label: "Schedule" },
  { id: "late", label: "Working days" },
  { id: "done", label: "% done" },
  { id: "tags", label: "Tags" },
  { id: "team", label: "Team" },
  { id: "completed", label: "Completed on" },
] as const;
type ColId = (typeof COLUMNS)[number]["id"];
const PAGE = 100;
const DEFAULT_COLS: ColId[] = ["code", "project", "status", "priority", "owner", "start", "first_due", "due", "reason", "duration", "late"];
const COLS_KEY = "hod-task-cols-v3";
const DENSITY_KEY = "hod-task-density-v1";
const PRI_RANK: Record<string, number> = { High: 0, Medium: 1, Low: 2, None: 3 };
const pctOf = (t: HodTaskRow) => (t.completion_pct ?? rollUp(t) ?? (isDone(t.status) ? 100 : null));

export type TaskGroupBy = "none" | "tasklist" | "project";

export function TaskTable({ rows, showProject = true, inlineEdit = false, canAdd = false, groupBy = "none", people = [], columnsSlotId }: { rows: HodTaskRow[]; showProject?: boolean; inlineEdit?: boolean; canAdd?: boolean; groupBy?: TaskGroupBy; people?: { id: string; name: string }[]; columnsSlotId?: string }) {
  const today = todayIST();
  const [cols, setCols] = useState<ColId[]>(DEFAULT_COLS);
  const [density, setDensity] = useState<"compact" | "comfortable">("comfortable");
  const [picker, setPicker] = useState(false);
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState<{ by: string; dir: 1 | -1 } | null>(null);
  useEffect(() => {
    if (!columnsSlotId) {
      setSlotEl(null);
      return;
    }
    setSlotEl(document.getElementById(columnsSlotId));
  }, [columnsSlotId]);
  useEffect(() => {
    if (!picker) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === "Escape") setPicker(false);
      } else if (!pickerRef.current?.contains(e.target as Node)) {
        setPicker(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [picker]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLS_KEY) || "null");
      if (Array.isArray(saved)) setCols(saved.filter((c) => COLUMNS.some((x) => x.id === c)));
      const savedDensity = localStorage.getItem(DENSITY_KEY);
      if (savedDensity === "compact" || savedDensity === "comfortable") setDensity(savedDensity);
    } catch {
      // keep defaults
    }
  }, []);
  const setRowDensity = (d: "compact" | "comfortable") => {
    setDensity(d);
    try {
      localStorage.setItem(DENSITY_KEY, d);
    } catch {
      // private mode
    }
  };
  const toggleCol = (id: ColId) => {
    const next = cols.includes(id) ? cols.filter((c) => c !== id) : COLUMNS.map((c) => c.id).filter((c) => c === id || cols.includes(c));
    setCols(next);
    try {
      localStorage.setItem(COLS_KEY, JSON.stringify(next));
    } catch {
      // private mode
    }
  };
  const show = (id: ColId) => cols.includes(id) && (id !== "project" || showProject);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const key = (t: HodTaskRow): string | number => {
      switch (sort.by) {
        case "code": return (t.code || "").toLowerCase();
        case "task": return t.title.toLowerCase();
        case "project": return t.project_name.toLowerCase();
        case "owner": return (t.owner_name || t.legacy_owner_names[0] || "~").toLowerCase();
        case "status": return t.status;
        case "priority": return PRI_RANK[t.priority] ?? 9;
        case "start": return t.start_date || "9999";
        case "schedule": return t.due_date || "9999";
        case "due": return t.due_date || "9999";
        case "late": return daysLate(t.due_date, today, isDone(t.status));
        case "duration": return t.work_duration ?? durationDays(t.start_date, t.due_date) ?? 99999;
        case "done": return pctOf(t) ?? -1;
        case "tags": return (t.tags || []).join(",").toLowerCase() || "~";
        case "team": return (t.team_name || "~").toLowerCase();
        case "first_due": return t.original_due_date || "9999";
        case "completed": return t.completed_on || "9999";
        case "reason": return (t.last_due_change_reason || "~").toLowerCase();
        default: return 0;
      }
    };
    return [...rows].sort((a, b) => {
      const x = key(a), y = key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, sort, today]);
  const groups = useMemo(() => {
    if (groupBy === "none") return [{ key: "all", label: "", projectId: "", listId: "", rows: sorted }];
    const m = new Map<string, { key: string; label: string; projectId: string; listId: string; rows: HodTaskRow[] }>();
    for (const t of sorted) {
      const key = groupBy === "project" ? t.project_id : `${t.project_id}:${t.tasklist_id || ""}`;
      const label = groupBy === "project" ? t.project_name : `${t.tasklist_name || "No task list"} · ${t.project_name}`;
      if (!m.has(key)) m.set(key, { key, label, projectId: t.project_id, listId: groupBy === "tasklist" ? t.tasklist_id || "" : "", rows: [] });
      m.get(key)!.rows.push(t);
    }
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [sorted, groupBy]);
  // the page drew every task twice (table and phone list), over 2 MB for 270 tasks: show 100 at a time
  const [limit, setLimit] = useState(PAGE);
  const total = sorted.length;
  const shown = useMemo(() => {
    let left = limit;
    const out: typeof groups = [];
    for (const g of groups) {
      if (left <= 0) break;
      out.push(g.rows.length <= left ? g : { ...g, rows: g.rows.slice(0, left) });
      left -= g.rows.length;
    }
    return out;
  }, [groups, limit]);
  useEffect(() => {
    // lets the task page step to the next or previous task in this list
    try {
      sessionStorage.setItem("hod-task-nav", JSON.stringify(groups.flatMap((g) => g.rows.map((t) => t.id)).slice(0, 2000)));
    } catch {
      // private mode
    }
  }, [groups]);
  const lateOf = (all: HodTaskRow[]) => `${all.filter((t) => !isDone(t.status) && daysLate(t.due_date, today, false) > 0).length} of ${all.length} late`;
  const colCount = 2 + COLUMNS.filter((c) => show(c.id)).length;
  const Th = ({ id, label, className = "" }: { id: string; label: string; className?: string }) => (
    <th className={`whitespace-nowrap px-3 py-2.5 font-medium ${className}`} aria-sort={sort?.by === id ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <button type="button" onClick={() => setSort(sort?.by === id ? (sort.dir === 1 ? { by: id, dir: -1 } : null) : { by: id, dir: 1 })} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        {sort?.by === id && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </th>
  );
  const columnsControl = (
    <div ref={pickerRef} className="relative z-20 inline-flex items-center">
      <button type="button" onClick={() => setPicker(!picker)} aria-expanded={picker} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[12.5px] font-medium text-subtle hover:bg-surface-hover hover:text-foreground">
        <Columns3 className="h-3.5 w-3.5" /> Columns
      </button>
      {picker && (
        <div className={`absolute ${slotEl ? "left-0" : "right-0"} top-10 z-[var(--z-popover,70)] w-56 rounded-lg border border-border bg-surface p-2 shadow-lg`}>
          <div className="mb-2 border-b border-border pb-2">
            <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-subtle">Row height</div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setRowDensity("compact")}
                className={`h-7 rounded border text-[12px] font-medium ${density === "compact" ? "border-primary bg-primary/10 text-primary" : "border-border text-subtle hover:bg-surface-hover"}`}
              >
                Compact
              </button>
              <button
                type="button"
                onClick={() => setRowDensity("comfortable")}
                className={`h-7 rounded border text-[12px] font-medium ${density === "comfortable" ? "border-primary bg-primary/10 text-primary" : "border-border text-subtle hover:bg-surface-hover"}`}
              >
                Comfortable
              </button>
            </div>
          </div>
          {COLUMNS.filter((c) => c.id !== "project" || showProject).map((c) => (
            <label key={c.id} className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1 text-[13px] hover:bg-surface-hover">
              <input type="checkbox" checked={cols.includes(c.id)} onChange={() => toggleCol(c.id)} className="accent-primary" /> {c.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
  return (
    <>
      <div className="hidden md:block">
        {slotEl ? createPortal(columnsControl, slotEl) : <div className="-mt-1 mb-1 flex items-center justify-end">{columnsControl}</div>}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className={`w-full min-w-[1040px] border-collapse ${density === "compact" ? "text-[12.5px] [&_td]:!py-1 [&_th]:!py-1.5" : "text-[13px]"}`}>
          <thead className="border-b border-border bg-surface-hover/60 text-left text-[12px] font-semibold text-subtle">
            <tr>
              {show("code") && <Th id="code" label="ID" className="pl-4" />}
              <Th id="task" label="Task Name" className={show("code") ? "" : "pl-4"} />
              {show("project") && <Th id="project" label="Project" />}
              {show("status") && <Th id="status" label="Status" />}
              {show("priority") && <Th id="priority" label="Priority" />}
              {show("owner") && <Th id="owner" label="Owner" />}
              {show("start") && <Th id="start" label="Start Date" />}
              {show("first_due") && <Th id="first_due" label="Due Date" />}
              {show("due") && <Th id="due" label="Updated Due Date" className="min-w-[165px]" />}
              {show("reason") && <Th id="reason" label="Reason of Extended Date" />}
              {show("duration") && <Th id="duration" label="Duration" className="text-right" />}
              {show("schedule") && <Th id="schedule" label="Schedule" />}
              {show("late") && <Th id="late" label="Working days" className="text-right" />}
              {show("done") && <Th id="done" label="% done" className="text-right" />}
              {show("tags") && <Th id="tags" label="Tags" />}
              {show("team") && <Th id="team" label="Team" />}
              {show("completed") && <Th id="completed" label="Completed on" />}
              <th className="w-10 px-1 py-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          {shown.map((g, gi) => (
          <tbody key={g.key} className="divide-y divide-border border-b-2 border-b-border">
            {groupBy !== "none" && (
              <tr className={`bg-primary/5 ${gi > 0 ? "border-t-2 border-t-primary/40" : ""}`}>
                <td colSpan={colCount} className="py-2 pl-4 pr-3 shadow-[inset_3px_0_0_var(--color-primary)]">
                  <span className="flex flex-wrap items-center gap-2.5">
                    <span className="text-[13.5px] font-bold text-heading">{g.label}</span>
                    <span className="rounded-full bg-surface px-2 py-0.5 text-[11.5px] font-semibold text-primary border border-primary/20">{g.rows.length} task{g.rows.length === 1 ? "" : "s"}</span>
                    <span className="text-[12.5px] text-muted">{lateOf(groups.find((x) => x.key === g.key)?.rows ?? g.rows)}</span>
                    {canAdd && <Link href={`/leadership-action-meeting/tasks/new?project=${g.projectId}${g.listId ? `&list=${g.listId}` : ""}`} className="ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] font-semibold text-primary hover:bg-surface-hover"><Plus className="h-3.5 w-3.5" /> Add task</Link>}
                  </span>
                </td>
              </tr>
            )}
            {g.rows.map((t) => {
              const done = isDone(t.status);
              // same count as the due badge: working days when the calendar is on
              const late = !done && t.work_days !== null && t.work_days !== undefined ? Math.max(0, -t.work_days) : daysLate(t.due_date, today, done);
              const dur = t.work_duration ?? durationDays(t.start_date, t.due_date);
              const pct = pctOf(t);
              return (
                <RowLink key={t.id} href={`/leadership-action-meeting/tasks/${t.id}`}>
                  {show("code") && <td className="whitespace-nowrap py-2 pl-4 pr-3 tabular-nums text-[13px] font-semibold text-primary">{t.code}</td>}
                  <td className={`min-w-[220px] max-w-[380px] py-2.5 pr-3 ${show("code") ? "px-3" : "pl-4"}`}>
                    {inlineEdit ? (
                      <InlineField taskId={t.id} kind="title" value={t.title} label={<Link href={`/leadership-action-meeting/tasks/${t.id}`} className="font-medium text-foreground hover:underline">{t.parent_task_id ? "↳ " : ""}{t.title}</Link>} />
                    ) : (
                      <Link href={`/leadership-action-meeting/tasks/${t.id}`} className="line-clamp-2 font-semibold leading-snug text-foreground hover:underline">
                        {t.parent_task_id ? "↳ " : ""}
                        {t.title}
                      </Link>
                    )}
                  </td>
                  {show("project") && <td className="px-3 py-2 text-subtle">{t.project_name}</td>}
                  {show("status") && (
                    <td className="px-3 py-2">
                      {inlineEdit ? <InlineSelect taskId={t.id} kind="status" value={t.status} /> : <HodStatus status={t.status} />}
                      {t.health && <span className="mt-1 block" title={t.health_note || undefined}><HealthBadge health={t.health} /></span>}
                    </td>
                  )}
                  {show("priority") && <td className="px-3 py-2">{inlineEdit ? <InlineSelect taskId={t.id} kind="priority" value={t.priority} /> : <PriorityPill priority={t.priority} />}</td>}
                  {show("owner") && (
                    <td className="min-w-[170px] px-3 py-2.5">
                      <span className="flex items-center gap-2">
                        <Avatar name={ownerLabel(t)} size={28} />
                        <span className="min-w-0">
                          <span className="block font-semibold">{inlineEdit ? <InlineField taskId={t.id} kind="owner" value={t.owner_id} people={people} label={<span>{ownerLabel(t)}</span>} /> : ownerLabel(t)}</span>
                          {t.helper_names.length > 0 && <span className="block text-[12px] text-muted">with {t.helper_names.map((n) => n.split(" ")[0]).join(", ")}</span>}
                        </span>
                      </span>
                    </td>
                  )}
                  {show("start") && <td className="whitespace-nowrap px-3 py-2 tabular-nums text-subtle">{inlineEdit ? <InlineField taskId={t.id} kind="start" value={t.start_date} label={<span>{fmtDate(t.start_date)}</span>} /> : fmtDate(t.start_date)}</td>}
                  {show("first_due") && <td className="whitespace-nowrap px-3 py-2 tabular-nums text-subtle">{fmtDate(t.original_due_date || t.due_date)}</td>}
                  {show("due") && (
                    <td className="min-w-[165px] whitespace-nowrap px-3 py-2">
                      {inlineEdit ? <span className="block"><InlineField taskId={t.id} kind="due" value={t.due_date} label={<span className="tabular-nums">{fmtDate(t.due_date)}</span>} /></span> : <span className="block tabular-nums">{fmtDate(t.due_date)}</span>}
                      <DueBadge due={t.due_date} workDays={t.work_days} done={done} />
                      {t.due_change_count > 0 && <span className="block text-[11.5px] text-warning-text">Moved {t.due_change_count === 1 ? "once" : `${t.due_change_count} times`}</span>}
                    </td>
                  )}
                  {show("reason") && <td className="max-w-[240px] px-3 py-2 text-[12px] text-subtle">{t.last_due_change_reason || "—"}</td>}
                  {show("duration") && <td className="px-3 py-2 text-right tabular-nums text-subtle">{dur ? `${dur} d` : "—"}</td>}
                  {show("schedule") && <td className="min-w-[170px] px-3 py-2.5"><ScheduleBar start={t.start_date} due={t.due_date} done={done} /></td>}
                  {show("late") && (
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      {done ? <span className="text-[12.5px] text-muted">Closed</span> : <LateBadge due={t.due_date} workDays={t.work_days} done={done} />}
                      {!done && !t.due_date && <span className="text-[12.5px] text-muted">No due date</span>}
                      {t.due_change_count > 0 && <span className="mt-1 block text-[11.5px] text-muted">Moved {t.due_change_count === 1 ? "once" : `${t.due_change_count} times`}</span>}
                    </td>
                  )}
                  {show("done") && <td className="px-3 py-2 text-right tabular-nums text-subtle">{pct === null ? "—" : `${pct}%`}</td>}
                  {show("tags") && (
                    <td className="px-3 py-2">
                      <span className="flex flex-wrap gap-1">
                        {(t.tags || []).map((g) => <Link key={g} href={`/leadership-action-meeting/tasks?tag=${encodeURIComponent(g)}&status=all`} className="rounded-full bg-surface-hover px-2 py-0.5 text-[11.5px] text-subtle hover:text-foreground">{g}</Link>)}
                      </span>
                    </td>
                  )}
                  {show("team") && <td className="px-3 py-2 text-subtle">{t.team_name || "—"}</td>}
                  {show("completed") && <td className="whitespace-nowrap px-3 py-2 tabular-nums text-subtle">{fmtDate(t.completed_on)}</td>}
                  <td className="px-1 py-2 align-top"><TaskRowMenu id={t.id} code={t.code} projectId={t.project_id} tasklistId={t.tasklist_id} isSub={!!t.parent_task_id} canAdd={canAdd} /></td>
                </RowLink>
              );
            })}
            {groupBy !== "none" && (
              <tr className="bg-sunken/40 text-[11.5px] text-muted">
                <td colSpan={colCount} className="py-1.5 pl-4 pr-3 shadow-[inset_4px_0_0_color-mix(in_srgb,var(--color-primary)_35%,transparent)]">
                  End of <span className="font-medium text-subtle">{g.label}</span> · {g.rows.length} task{g.rows.length === 1 ? "" : "s"}
                </td>
              </tr>
            )}
          </tbody>
          ))}
        </table>
      </div>
      </div>
      <ul className="space-y-2 md:hidden">
        {shown.flatMap((g) => [
          ...(groupBy !== "none" ? [<li key={`h-${g.key}`} className="px-1 pt-2 text-[12.5px] font-semibold text-subtle">{g.label} <span className="font-normal text-muted">({g.rows.length})</span></li>] : []),
          ...g.rows.map((t) => (
          <li key={t.id}>
            <Link href={`/leadership-action-meeting/tasks/${t.id}`} className="block rounded-lg border border-border bg-surface p-3">
              {showProject && <span className="block text-[12px] text-muted">{t.project_name}</span>}
              <span className="mt-0.5 block text-[14px] font-medium text-foreground">{t.title}</span>
              <RollUp t={t} />
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <HodStatus status={t.status} />
                <LateBadge due={t.due_date} workDays={t.work_days} done={isDone(t.status)} />
                <HealthBadge health={t.health} />
                {t.priority !== "None" && <PriorityPill priority={t.priority} />}
                {(t.tags || []).map((g) => <span key={g} className="rounded-full bg-surface-hover px-2 py-0.5 text-[11.5px] text-subtle">{g}</span>)}
              </span>
              <span className="mt-2 flex flex-wrap justify-between gap-2 text-[12.5px] text-subtle">
                <span>{ownerLabel(t)}</span>
                <span className="tabular-nums">Due {fmtDate(t.due_date)}</span>
              </span>
            </Link>
          </li>
        )),
        ])}
      </ul>
      {total > limit && (
        <div className="flex flex-wrap items-center justify-center gap-3 py-3 text-[13px] text-subtle">
          <span>Showing {limit.toLocaleString("en-IN")} of {total.toLocaleString("en-IN")} tasks</span>
          <AppButton variant="secondary" size="sm" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, total - limit)} more</AppButton>
          <AppButton variant="ghost" size="sm" onClick={() => setLimit(total)}>Show all</AppButton>
        </div>
      )}
    </>
  );
}
