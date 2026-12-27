"use client";

import { showActionError } from "./actionError";
import React, { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ChevronLeft, ChevronRight, Download, List, Columns3, CalendarDays, GanttChart, Pencil, Trash2 } from "lucide-react";
import { DndContext, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { deleteLiaisonTask, restoreLiaisonTask, setLiaisonTaskStatus, type DeletedTaskRow, type TaskListRow } from "@/lib/actions/liaison";
import { TASK_STATUSES } from "@/lib/liaison/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { DueChip, PriorityBadge, fmtDate } from "./bits";

/* ------------------------------------------------------------------ */
/* View switch                                                         */
/* ------------------------------------------------------------------ */

export function TaskRowActions({ taskId, taskNo, title, canEdit, canDelete }: { taskId: string; taskNo: number; title: string; canEdit: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function remove() {
    start(async () => {
      const why = await promptAction({
        title: `Delete T-${taskNo}?`,
        description: `"${title}" leaves every list. Its audit log is kept and it stays recoverable in Recycle bin.`,
        label: "Reason",
        tone: "danger",
        confirmLabel: "Delete",
      });
      if (!why) return;
      const res = await deleteLiaisonTask(taskId, why);
      if (!res.success) return void showActionError(res.error);
      toast.success(`T-${taskNo} deleted`);
      router.refresh();
    });
  }

  if (!canEdit && !canDelete) return null;

  return (
    <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {canEdit && (
        <Link
          href={`/liaison/tasks/${taskId}/edit`}
          aria-label={`Edit T-${taskNo}`}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-subtle hover:bg-surface-hover hover:text-foreground"
        >
          <Pencil className="h-4 w-4" aria-hidden />
        </Link>
      )}
      {canDelete && (
        <AppButton
          size="icon"
          variant="ghost"
          className="text-danger-text hover:bg-danger/10"
          aria-label={`Delete T-${taskNo}`}
          disabled={pending}
          onClick={remove}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </AppButton>
      )}
    </div>
  );
}

export function ViewSwitch({ current, query }: { current: string; query: string }) {
  const href = (v: string) => {
    const q = new URLSearchParams(query);
    q.set("view", v);
    if (v !== "calendar") q.delete("month");
    return `/liaison/tasks?${q.toString()}`;
  };
  const items: [string, string, React.ReactNode][] = [
    ["list", "List", <List key="l" className="h-4 w-4" />],
    ["board", "Board", <Columns3 key="b" className="h-4 w-4" />],
    ["calendar", "Calendar", <CalendarDays key="c" className="h-4 w-4" />],
  ];
  const tab = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium";
  return (
    <div role="tablist" aria-label="View" className="inline-flex max-w-full overflow-x-auto rounded-lg border border-border bg-surface p-0.5">
      {items.map(([v, label, icon]) => (
        <Link
          key={v}
          role="tab"
          aria-selected={current === v}
          href={href(v)}
          className={`${tab} ${current === v ? "bg-primary text-primary-foreground" : "text-subtle hover:bg-surface-hover"}`}
        >
          {icon}
          {label}
        </Link>
      ))}
      <Link href="/liaison/timeline" className={`${tab} text-subtle hover:bg-surface-hover`}>
        <GanttChart className="h-4 w-4" aria-hidden />
        Timeline
      </Link>
    </div>
  );
}

/**
 * One-tap filters above the task list: each sets the URL like the Filters panel does, so Back
 * and shared links keep working. The active one is highlighted; tapping it again clears it.
 */
export function QuickFilters({
  query,
  items,
  path = "/liaison/tasks",
}: {
  query: string;
  items: {
    label: string;
    set: Record<string, string>;
    count?: number;
    tone?: "neutral" | "info" | "warning" | "danger" | "success";
  }[];
  path?: string;
}) {
  const cur = new URLSearchParams(query);
  const toneClass = (tone: "neutral" | "info" | "warning" | "danger" | "success", on: boolean, hasCount: boolean) => {
    if (on) {
      if (tone === "danger") return "border-danger bg-danger-soft font-semibold text-danger-text ring-1 ring-danger/25";
      if (tone === "warning") return "border-warning bg-warning-soft font-semibold text-warning-text ring-1 ring-warning/25";
      if (tone === "success") return "border-success bg-success-soft font-semibold text-success-text ring-1 ring-success/25";
      if (tone === "info") return "border-info bg-info-soft font-semibold text-info-text ring-1 ring-info/25";
      return "border-primary bg-primary/10 font-semibold text-primary";
    }
    if (hasCount) {
      if (tone === "danger") return "border-danger-border bg-danger-soft/70 font-medium text-danger-text hover:bg-danger-soft";
      if (tone === "warning") return "border-warning-border bg-warning-soft/70 font-medium text-warning-text hover:bg-warning-soft";
      if (tone === "success") return "border-success-border bg-success-soft/70 font-medium text-success-text hover:bg-success-soft";
      if (tone === "info") return "border-info-border bg-info-soft/70 font-medium text-info-text hover:bg-info-soft";
    }
    return "border-border bg-surface text-subtle hover:bg-surface-hover";
  };
  return (
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5" aria-label="Quick filters">
      {items.map((it) => {
        const on = Object.entries(it.set).every(([k, v]) => cur.get(k) === v);
        const q = new URLSearchParams(query);
        for (const [k, v] of Object.entries(it.set)) {
          if (on) q.delete(k);
          else q.set(k, v);
        }
        const tone = it.tone || "neutral";
        const hasCount = typeof it.count === "number" ? it.count > 0 : false;
        return (
          <Link
            key={it.label}
            href={`${path}?${q.toString()}`}
            aria-pressed={on}
            className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border px-3 text-[13px] transition-colors sm:h-9 ${toneClass(tone, on, hasCount)}`}
          >
            {it.label}
            {typeof it.count === "number" && (
              <span className={`tabular-nums font-semibold ${on || (hasCount && tone !== "neutral") ? "opacity-90" : "text-muted"}`}>
                {it.count}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Excel export                                                        */
/* ------------------------------------------------------------------ */

export function ExportButton({ rows }: { rows: TaskListRow[] }) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Liaison tasks");
      ws.columns = [
        { header: "Task no", key: "no", width: 10 },
        { header: "Title", key: "title", width: 48 },
        { header: "Type", key: "type", width: 16 },
        { header: "Project", key: "project", width: 24 },
        { header: "Milestone", key: "case", width: 12 },
        { header: "Authority", key: "authority", width: 22 },
        { header: "Owner", key: "owner", width: 20 },
        { header: "Priority", key: "priority", width: 10 },
        { header: "Status", key: "status", width: 20 },
        { header: "Start", key: "start", width: 13 },
        { header: "Due", key: "due", width: 13 },
        { header: "Checklist", key: "checklist", width: 11 },
        { header: "Completed", key: "completed", width: 13 },
      ];
      const today = todayIST();
      for (const t of rows) {
        const ext = extractDateExtension(t);
        const dueLabel = ext?.isExtended && ext.originalEndDate
          ? `${fmtDate(t.due_date)} (Extended +${ext.extendedDays}d from ${fmtDate(ext.originalEndDate)})`
          : fmtDate(t.due_date);
        const r = ws.addRow({
          no: `T-${t.task_no}`,
          title: t.title,
          type: t.task_type,
          project: t.project_name,
          case: t.case_no || "",
          authority: t.authority_name || "",
          owner: t.owner_name,
          priority: t.priority,
          status: t.status,
          start: fmtDate(t.start_date),
          due: dueLabel,
          checklist: t.checklist.length ? `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : "",
          completed: t.completed_at ? fmtDate(t.completed_at) : "",
        });
        if (t.status !== "Done" && t.due_date < today) r.getCell("due").font = { color: { argb: "FFB91C1C" }, bold: true };
      }
      ws.getRow(1).font = { bold: true };
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.autoFilter = { from: "A1", to: "M1" };
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `liaison-tasks-${today}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Couldn't build the Excel file. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppButton variant="secondary" onClick={run} isLoading={busy} disabled={!rows.length} leftIcon={<Download className="h-4 w-4" />}>
      Export to Excel
    </AppButton>
  );
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

function BoardCard({ t, draggable }: { t: TaskListRow; draggable: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: t.id, disabled: !draggable });
  return (
    <div
      ref={setNodeRef}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={`rounded-lg border border-border bg-surface p-3 shadow-xs ${isDragging ? "z-10 opacity-80 shadow-md" : ""} ${draggable ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
      {...attributes}
      {...listeners}
    >
      <Link href={`/liaison/tasks/${t.id}`} className="block text-[13.5px] font-medium text-foreground hover:underline" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        {t.title}
      </Link>
      <p className="mt-0.5 truncate text-[12px] text-muted">
        T-{t.task_no} · {t.project_name}
        {t.authority_name ? ` · ${t.authority_name}` : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {t.priority === "High" && <PriorityBadge priority={t.priority} />}
        <DueChip due={t.due_date} done={t.status === "Done"} extension={extractDateExtension(t)} />
        <span className="ml-auto text-[12px] text-subtle">{t.owner_name}</span>
      </div>
    </div>
  );
}

function Column({ status, rows, children }: { status: string; rows: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section ref={setNodeRef} className={`flex w-[280px] shrink-0 flex-col rounded-xl border bg-sunken/60 ${isOver ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
      <header className="flex items-center justify-between px-3 py-2.5">
        <h3 className="text-[13.5px] font-semibold text-heading">{status}</h3>
        <span className="rounded-full bg-surface px-2 text-[12px] tabular-nums text-subtle">{rows}</span>
      </header>
      <div className="flex min-h-[120px] flex-1 flex-col gap-2 px-2 pb-2">{children}</div>
    </section>
  );
}

export function TaskBoard({ rows }: { rows: TaskListRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [local, setLocal] = useState(rows);
  useEffect(() => {
    setLocal(rows);
  }, [rows]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }));

  const columns = useMemo(
    () =>
      TASK_STATUSES.map((s) => {
        let list = local.filter((t) => t.status === s);
        if (s === "Done") list = list.sort((a, b) => ((b.completed_at || "") > (a.completed_at || "") ? 1 : -1)).slice(0, 20);
        return { status: s, list };
      }),
    [local]
  );

  async function onDragEnd(e: DragEndEvent) {
    const id = String(e.active.id);
    const to = e.over ? String(e.over.id) : null;
    const task = local.find((t) => t.id === id);
    if (!task || !to || to === task.status) return;
    if (!task.can_edit) return void toast.info("You can only move tasks you own or co-own.");
    if (to === "Done" && task.approval_required && task.approval_status !== "Approved") {
      return void toast.info(task.approval_status === "Rejected" ? `T-${task.task_no} was rejected. Open it to send it for approval again.` : `T-${task.task_no} needs approval before it can be done.`);
    }
    let reason: string | undefined;
    if (task.status === "Done") {
      const r = await promptAction({ title: "Reopen this task?", label: "Why is it being reopened?", confirmLabel: "Reopen" });
      if (!r) return;
      reason = r;
    }
    const before = local;
    setLocal((rs) => rs.map((t) => (t.id === id ? { ...t, status: to as TaskListRow["status"] } : t)));
    start(async () => {
      const res = await setLiaisonTaskStatus(id, to, reason);
      if (!res.success) {
        setLocal(before);
        return void showActionError(res.error);
      }
      toast.success(`T-${task.task_no} moved to ${to.toLowerCase()}`);
      router.refresh();
    });
  }

  return (
    <div className={pending ? "opacity-90" : undefined}>
      <p className="mb-2 text-[12.5px] text-muted">Drag a card to another column to change its status. Done shows the 20 most recent.</p>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
          {columns.map((c) => (
            <Column key={c.status} status={c.status} rows={c.list.length}>
              {c.list.map((t) => (
                <BoardCard key={t.id} t={t} draggable={t.can_edit} />
              ))}
              {!c.list.length && <p className="px-1 py-4 text-center text-[12.5px] text-muted">Nothing here</p>}
            </Column>
          ))}
        </div>
      </DndContext>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function TaskCalendar({ rows, month, query }: { rows: TaskListRow[]; month: string; query: string }) {
  const today = todayIST();
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const byDay = new Map<string, TaskListRow[]>();
  for (const t of rows) {
    if (!t.due_date?.startsWith(month)) continue;
    byDay.set(t.due_date, [...(byDay.get(t.due_date) || []), t]);
  }
  const monthHref = (ym: string) => {
    const q = new URLSearchParams(query);
    q.set("view", "calendar");
    q.set("month", ym);
    return `/liaison/tasks?${q.toString()}`;
  };
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return monthHref(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const inMonth = Array.from(byDay.values()).flat();

  return (
    <section className="rounded-xl border border-border bg-surface shadow-sm">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-[15px] font-semibold text-heading">{MONTHS[m - 1]} {y}</h2>
        <div className="flex items-center gap-1">
          <Link href={shift(-1)} aria-label="Previous month" className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border hover:bg-surface-hover sm:h-8 sm:w-8"><ChevronLeft className="h-4 w-4" /></Link>
          <Link href={monthHref(today.slice(0, 7))} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13px] hover:bg-surface-hover sm:h-8">Today</Link>
          <Link href={shift(1)} aria-label="Next month" className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border hover:bg-surface-hover sm:h-8 sm:w-8"><ChevronRight className="h-4 w-4" /></Link>
        </div>
      </header>

      <div className="hidden md:block">
        <div className="grid grid-cols-7 border-b border-border text-[12px] text-muted">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="px-2 py-1.5">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((d, i) => {
            const list = d ? byDay.get(d) || [] : [];
            return (
              <div key={i} className={`min-h-[108px] border-b border-r border-border p-1.5 ${i % 7 === 6 ? "border-r-0 bg-sunken/50" : ""} ${!d ? "bg-sunken/30" : ""}`}>
                {d && (
                  <>
                    <p className={`mb-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] tabular-nums ${d === today ? "bg-primary font-semibold text-primary-foreground" : "text-subtle"}`}>{+d.slice(8)}</p>
                    <ul className="space-y-1">
                      {list.slice(0, 3).map((t) => {
                        const late = t.status !== "Done" && t.due_date < today;
                        return (
                          <li key={t.id}>
                            <Link
                              href={`/liaison/tasks/${t.id}`}
                              title={`${t.title} · ${t.owner_name} · ${t.status}`}
                              className={`block truncate rounded px-1.5 py-0.5 text-[12px] ${t.status === "Done" ? "bg-success-soft text-success-text line-through" : late ? "bg-danger-soft text-danger-text" : "bg-primary/10 text-primary"}`}
                            >
                              {t.title}
                            </Link>
                          </li>
                        );
                      })}
                      {list.length > 3 && <li className="px-1.5 text-[11.5px] text-muted">+{list.length - 3} more</li>}
                    </ul>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <ul className="divide-y divide-border md:hidden">
        {inMonth.length ? (
          inMonth
            .sort((a, b) => (a.due_date < b.due_date ? -1 : 1))
            .map((t) => (
              <li key={t.id}>
                <Link href={`/liaison/tasks/${t.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium text-foreground">{t.title}</span>
                    <span className="text-[12px] text-muted">{t.owner_name}</span>
                  </span>
                  <DueChip due={t.due_date} done={t.status === "Done"} extension={extractDateExtension(t)} />
                </Link>
              </li>
            ))
        ) : (
          <li className="px-4 py-8 text-center text-[13px] text-muted">Nothing due this month.</li>
        )}
      </ul>
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-[12px] text-subtle">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary/10 ring-1 ring-border" /> Open</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-danger-soft ring-1 ring-border" /> Overdue</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-success-soft ring-1 ring-border" /> Done</span>
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Deleted tasks                                                       */
/* ------------------------------------------------------------------ */

export function DeletedTasks({ rows }: { rows: DeletedTaskRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!rows.length) {
    return (
      <div className="rounded-xl border border-border bg-surface">
        <EmptyState compact title="No deleted tasks" description="Tasks moved to the recycle bin appear here." />
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm">
      {rows.map((t) => (
        <li key={t.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[12px] text-muted">T-{t.task_no} · {t.project_name}</p>
            <p className="truncate text-[14px] font-medium text-foreground">{t.title}</p>
            <p className="text-[12.5px] text-subtle">
              Deleted{t.deleted_at ? ` ${fmtDate(t.deleted_at)}` : ""}{t.deleted_by_name ? ` by ${t.deleted_by_name}` : ""}{t.delete_reason ? ` · ${t.delete_reason}` : ""}
            </p>
          </div>
          <AppButton
            variant="secondary"
            disabled={pending}
            onClick={async () => {
              if (!(await confirmAction({ title: `Restore T-${t.task_no}?`, description: "It goes back into every list with its history.", confirmLabel: "Restore" }))) return;
              start(async () => {
                const res = await restoreLiaisonTask(t.id);
                if (!res.success) return void toast.error(res.error);
                toast.success(`T-${t.task_no} restored`);
                router.refresh();
              });
            }}
          >
            Restore
          </AppButton>
        </li>
      ))}
    </ul>
  );
}
