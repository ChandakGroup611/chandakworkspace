"use client";

import { useHodLists, withCurrent } from "@/components/hod-meet/ListsContext";
import React, { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Briefcase, Calendar, CheckSquare, ChevronDown, ChevronLeft, ChevronUp, Copy, Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "react-toastify";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { CheckInCard } from "@/components/hod-meet/CheckIn";
import { Avatar, DueBadge, HodStatus, PriorityPill, StatusIcon, dueState, fieldClass, fmtDate, fmtDateTime, ownerLabel } from "@/components/hod-meet/bits";
import { addHodComment, changeHodTaskDue, deleteHodTask, editHodComment, getHodFileLink, previewHodShift, restoreHodTask, setHodTaskStatus, uploadHodFile, type HodShiftRow, type HodTaskDetail } from "@/lib/actions/hod-meet";
import { daysLate, durationDays, hodStatusStyle, isDone } from "@/lib/hod-meet/constants";
import { MoveTask } from "@/components/hod-meet/MoveTask";
import { TaskStepper } from "@/components/hod-meet/TaskStepper";
import { todayIST } from "@/lib/utils/date-utils";
import { undoToast } from "@/components/hod-meet/undo";

export interface HodTaskSibling {
  id: string;
  code: string;
  title: string;
  status: string;
  priority: string;
  owner_name: string | null;
  legacy_owner_names: string[];
  due_date: string | null;
  work_days?: number | null;
  tasklist_name?: string | null;
}

type BottomTab = "comments" | "subtasks" | "documents" | "dependency" | "timeline" | "activity" | "checklist";

function CollapsibleCard({
  title,
  defaultOpen = true,
  action,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className={`flex items-center justify-between gap-2 bg-surface-hover/50 px-4 py-2 ${open ? "border-b border-border" : ""}`}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex min-h-8 items-center gap-2 text-left text-[13.5px] font-semibold tracking-[-0.01em] text-heading hover:text-primary"
        >
          <ChevronDown className={`h-4 w-4 text-primary transition-transform ${open ? "" : "-rotate-90"}`} />
          {title}
        </button>
        {action}
      </div>
      {open && <div className="px-4 py-3.5">{children}</div>}
    </section>
  );
}

function UnderlineRow({
  label,
  required,
  full,
  children,
}: {
  label: string;
  required?: boolean;
  full?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`grid grid-cols-1 gap-1 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-3 ${full ? "sm:col-span-2 sm:items-start" : "sm:items-center"}`}>
      <dt className="text-[12.5px] font-medium text-subtle">
        {label}
        {required && <span className="ml-0.5 text-danger-text">*</span>}
      </dt>
      <dd className={full ? "min-w-0" : "flex min-h-8 min-w-0 items-center justify-between gap-2 border-b border-border pb-1 text-[13.5px] font-medium text-heading"}>
        {children}
      </dd>
    </div>
  );
}

export function TaskRecord({
  data,
  siblings = [],
  followers,
  files,
  checklist,
  repeat,
  deps,
  photos,
  more,
  reminders,
}: {
  data: HodTaskDetail;
  siblings?: HodTaskSibling[];
  reminders?: React.ReactNode;
  photos?: React.ReactNode;
  more?: React.ReactNode;
  followers?: React.ReactNode;
  files?: React.ReactNode;
  checklist?: React.ReactNode;
  repeat?: React.ReactNode;
  deps?: React.ReactNode;
}) {
  const { statuses: TASK_STATUSES, reasonStatuses: REASON_STATUSES = [] } = useHodLists();
  const router = useRouter();
  const { task: t, can } = data;
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [nextStatus, setNextStatus] = useState(t.status);
  const done = isDone(t.status);
  const [attach, setAttach] = useState<File | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<BottomTab>("comments");
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = React.useRef<HTMLDivElement>(null);
  const late = daysLate(t.due_date, todayIST(), done);
  const duration = t.work_duration ?? durationDays(t.start_date, t.due_date);
  const hasSlip = !!t.original_due_date && t.original_due_date !== t.due_date;

  // Sync local nextStatus when navigating between tasks or refreshing
  useEffect(() => {
    setNextStatus(t.status);
    setStatusMenuOpen(false);
  }, [t.id, t.status]);

  // Close inline status menu on outside click or Escape
  useEffect(() => {
    if (!statusMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStatusMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [statusMenuOpen]);

  // Sibling navigation (left rail + Prev/Next)
  const siblingIndex = useMemo(() => siblings.findIndex((s) => s.id === t.id), [siblings, t.id]);
  const prevSibling = siblingIndex > 0 ? siblings[siblingIndex - 1] : null;
  const nextSibling = siblingIndex >= 0 && siblingIndex < siblings.length - 1 ? siblings[siblingIndex + 1] : null;

  // Keyboard shortcuts (j = next, k = prev) when siblings are present
  useEffect(() => {
    if (!prevSibling && !nextSibling) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "j" && nextSibling) router.push(`/leadership-action-meeting/tasks/${nextSibling.id}`);
      if (e.key === "k" && prevSibling) router.push(`/leadership-action-meeting/tasks/${prevSibling.id}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prevSibling, nextSibling, router]);

  const feed = useMemo(() => {
    const items = [
      ...data.comments.map((c) => ({ key: `c-${c.id}`, at: c.created_at, who: c.author_name, kind: "update" as const, text: c.body, comment: c })),
      ...data.activity.map((a) => {
        const oldVal = a.field?.includes("date") ? fmtDate(a.old_value) : a.old_value || "—";
        const newVal = a.field?.includes("date") ? fmtDate(a.new_value) : a.new_value || "—";
        return {
          key: `a-${a.id}`,
          at: a.created_at,
          who: a.actor_name || "—",
          kind: "change" as const,
          action: a.action,
          field: a.field,
          oldVal,
          newVal,
          text:
            a.action === "created"
              ? "Created the task"
              : a.action === "imported"
                ? "Brought over from Zoho Projects"
                : a.action === "deleted"
                  ? `Deleted the task: ${a.new_value || ""}`
                  : `updated ${a.field || "field"}`,
        };
      }),
    ];
    return items.sort((a, b) => b.at.localeCompare(a.at));
  }, [data.comments, data.activity]);

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, msg: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.success) return showActionError(r.error);
      toast.success(msg);
      after?.();
      router.refresh();
    });

  // Inline quick status change from sticky status bar
  const quickStatusChange = async (value: string) => {
    if (!can.status || value === t.status) return;
    if (REASON_STATUSES.includes(value)) {
      const reason = await promptAction({
        title: `Move to ${value}?`,
        description: `Write the reason for changing ${t.code} to ${value.toLowerCase()}.`,
        label: "Reason",
        confirmLabel: `Set ${value}`,
      });
      if (!reason) return;
      start(async () => {
        const r = await setHodTaskStatus(t.id, value, reason);
        if (!r.success) return showActionError(r.error);
        const prev = t.status;
        undoToast(`Status changed to ${value}`, () => setHodTaskStatus(t.id, prev, REASON_STATUSES.includes(prev) ? "Undo of a status change" : undefined), () => router.refresh());
        router.refresh();
      });
      return;
    }
    if (isDone(value)) {
      const okToClose = await confirmAction({
        title: `Mark as ${value.toLowerCase()}?`,
        description: `${t.code} will count as done in the project's progress.`,
        confirmLabel: `Mark ${value.toLowerCase()}`,
      });
      if (!okToClose) return;
    }
    start(async () => {
      const r = await setHodTaskStatus(t.id, value);
      if (!r.success) return showActionError(r.error);
      const prev = t.status;
      undoToast(`Status changed to ${value}`, () => setHodTaskStatus(t.id, prev, REASON_STATUSES.includes(prev) ? "Undo of a status change" : undefined), () => router.refresh());
      router.refresh();
    });
  };

  const post = async () => {
    const text = body.trim();
    const statusChanged = nextStatus !== t.status;
    if (!text && !statusChanged && !attach) return;
    if (statusChanged && REASON_STATUSES.includes(nextStatus) && !text) {
      toast.error(`Write the reason for ${nextStatus.toLowerCase()} in the update.`);
      return;
    }
    if (statusChanged && isDone(nextStatus)) {
      const okToClose = await confirmAction({ title: `Mark as ${nextStatus.toLowerCase()}?`, description: `${t.code} will count as done in the project's progress.`, confirmLabel: `Mark ${nextStatus.toLowerCase()}` });
      if (!okToClose) return;
    }
    start(async () => {
      if (statusChanged) {
        const r = await setHodTaskStatus(t.id, nextStatus, REASON_STATUSES.includes(nextStatus) ? text : undefined);
        if (!r.success) return showActionError(r.error);
      }
      let fileId: string | null = null;
      if (attach) {
        const fd = new FormData();
        fd.set("taskId", t.id);
        fd.set("file", attach);
        const up = await uploadHodFile(fd);
        if (!up.success) return showActionError(up.error);
        fileId = up.data.id;
      }
      if ((text || fileId) && !(statusChanged && REASON_STATUSES.includes(nextStatus))) {
        const r = await addHodComment(t.id, text || `Added a file: ${attach?.name}`, { fileId });
        if (!r.success) return showActionError(r.error);
      }
      setAttach(null);
      if (statusChanged) {
        const prev = t.status;
        undoToast(`Status changed to ${nextStatus}`, () => setHodTaskStatus(t.id, prev, REASON_STATUSES.includes(prev) ? "Undo of a status change" : undefined), () => router.refresh());
      } else toast.success("Update posted");
      setBody("");
      router.refresh();
    });
  };

  const [dueOpen, setDueOpen] = useState(false);
  const [newDue, setNewDue] = useState(t.due_date || "");
  const [dueReason, setDueReason] = useState("");
  const [shift, setShift] = useState<{ rows: HodShiftRow[]; days: number } | null>(null);
  const [moveWaiting, setMoveWaiting] = useState(true);
  useEffect(() => {
    setNewDue(t.due_date || "");
    setDueOpen(false);
    setDueReason("");
  }, [t.id, t.due_date]);
  useEffect(() => {
    if (!dueOpen || !newDue || newDue === t.due_date) {
      setShift(null);
      return;
    }
    let live = true;
    previewHodShift(t.id, newDue).then((r) => live && setShift(r.success ? r.data : null));
    return () => {
      live = false;
    };
  }, [dueOpen, newDue, t.id, t.due_date]);
  const saveDue = () => {
    if (!newDue) return toast.error("Pick the new due date.");
    if (!dueReason.trim()) return toast.error("Write the reason for extending the due date.");
    start(async () => {
      const r = await changeHodTaskDue(t.id, newDue, dueReason, undefined, moveWaiting && !!shift?.rows.length);
      if (!r.success) return showActionError(r.error);
      toast.success(r.data.moved ? `Due date changed, and ${r.data.moved} waiting task${r.data.moved === 1 ? "" : "s"} moved` : "Due date changed");
      if (r.data.skipped.length) toast.info(`Not moved (you can't edit them): ${r.data.skipped.join(", ")}`);
      setDueOpen(false);
      setDueReason("");
      router.refresh();
    });
  };

  const remove = async () => {
    const reason = await promptAction({ title: `Delete ${t.code}?`, description: "The task and its sub-tasks leave every list. Its history is kept.", label: "Reason", confirmLabel: "Delete task", tone: "danger" });
    if (!reason) return;
    start(async () => {
      const r = await deleteHodTask(t.id, reason);
      if (!r.success) return showActionError(r.error);
      undoToast(`${t.code} deleted`, () => restoreHodTask(t.id), () => router.push(`/leadership-action-meeting/tasks/${t.id}`));
      router.push(`/leadership-action-meeting/projects/${r.data.project_id}`);
    });
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(t.code);
      toast.success(`Copied ${t.code}`);
    } catch {
      toast.info(t.code);
    }
  };

  const tabBtn = (id: BottomTab, label: string, count?: number) => (
    <button
      key={id}
      type="button"
      onClick={() => setActiveTab(id)}
      role="tab"
      aria-selected={activeTab === id}
      className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-3 text-[13px] font-semibold whitespace-nowrap transition-colors ${
        activeTab === id ? "border-primary text-primary" : "border-transparent text-muted hover:text-foreground"
      }`}
    >
      {label}
      {count !== undefined && <span className="text-[12px] font-normal text-muted">({count})</span>}
    </button>
  );

  const hasExtraCards = !!(reminders || repeat || followers || more);
  const allOwners = [ownerLabel(t), ...t.helper_names].join(", ");

  return (
    <div className={`w-full pb-24 md:pb-6 ${siblings.length > 0 ? "grid grid-cols-1 gap-0 lg:grid-cols-[272px_minmax(0,1fr)]" : ""}`}>
      {/* Zone 1: Left Task List Rail (matches real Zoho Projects) */}
      {siblings.length > 0 && (
        <aside className="hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:max-h-[calc(100vh-4rem)] lg:border-r lg:border-border lg:bg-surface-hover/40">
          <div className="flex items-center gap-2.5 border-b border-border bg-surface px-3 py-2.5">
            <Link
              href={`/leadership-action-meeting/projects/${t.project_id}`}
              aria-label={`Back to ${t.project_name}`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-bold text-heading">{t.project_name}</div>
              <div className="text-[11.5px] text-subtle tabular-nums">
                {siblings.length} task{siblings.length === 1 ? "" : "s"} in this project
              </div>
            </div>
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
            {siblings.map((s) => {
              const active = s.id === t.id;
              const sDone = isDone(s.status);
              const ds = dueState(s.due_date, sDone, s.work_days);
              return (
                <Link
                  key={s.id}
                  href={`/leadership-action-meeting/tasks/${s.id}`}
                  className={`block rounded-md border px-2.5 py-2 transition-colors ${
                    active ? "border-primary border-l-[3px] bg-surface" : "border-border bg-surface hover:border-primary/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-subtle tabular-nums">{s.code}</span>
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                      style={hodStatusStyle(s.status)}
                    >
                      <StatusIcon status={s.status} className="h-2.5 w-2.5" />
                      {s.status}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-[12.5px] font-semibold leading-snug text-heading">{s.title}</div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-subtle">
                    <span className="truncate">{ownerLabel(s)}</span>
                    {ds.tone === "danger" ? (
                      <span className="shrink-0 rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-semibold text-danger-text">Overdue</span>
                    ) : s.due_date ? (
                      <span className="shrink-0 tabular-nums">{fmtDate(s.due_date)}</span>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>
        </aside>
      )}

      {/* Zone 2: Center Main Detail Pane */}
      <div className="min-w-0 flex flex-col">
        {/* Sticky Header + Sticky Status Bar */}
        <div className="sticky top-0 z-20 border-b border-border bg-surface">
          <div className="px-4 py-3 sm:px-5">
            {/* Micro-row: Task badge + copyable ID pill + mobile back link */}
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/leadership-action-meeting/projects/${t.project_id}`} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-foreground hover:underline lg:hidden">
                <ChevronLeft className="h-3.5 w-3.5" /> {t.project_name}
              </Link>
              <span className="inline-flex items-center gap-1 rounded bg-info px-2 py-0.5 text-[11px] font-semibold text-white">
                <CheckSquare className="h-3 w-3" /> Task
              </span>
              <button
                type="button"
                onClick={copyCode}
                title="Click to copy task ID"
                className="inline-flex items-center gap-1 rounded bg-surface-hover px-2 py-0.5 text-[11.5px] font-semibold text-foreground tabular-nums hover:bg-border/60"
              >
                {t.code}
                <Copy className="h-3 w-3 text-muted" />
              </button>
              {data.parent && (
                <span className="text-[12px] text-muted">
                  Sub-task of <Link href={`/leadership-action-meeting/tasks/${data.parent.id}`} className="font-medium text-primary hover:underline">{data.parent.code}</Link>
                </span>
              )}
            </div>

            {/* Title row + Actions */}
            <div className="mt-1.5 flex flex-wrap items-start justify-between gap-3">
              <h1 className="min-w-0 flex-1 text-[19px] font-bold leading-snug text-heading sm:text-[22px]">{t.title}</h1>
              <div className="flex flex-wrap items-center gap-1.5">
                {can.due && !done && (
                  <button
                    type="button"
                    onClick={() => setDueOpen((v) => !v)}
                    disabled={pending}
                    className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-3 text-[13px] font-medium hover:bg-surface-hover"
                  >
                    Change due date
                  </button>
                )}
                {can.edit && !data.parent && <MoveTask taskId={t.id} code={t.code} projectId={t.project_id} />}
                {can.edit && (
                  <Link
                    href={`/leadership-action-meeting/tasks/${t.id}/edit`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13px] font-medium hover:bg-surface-hover"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Link>
                )}
                {can.delete && (
                  <button
                    type="button"
                    onClick={remove}
                    disabled={pending}
                    aria-label="Delete task"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border text-danger-text hover:bg-danger-soft"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Metadata row + Prev/Next */}
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {t.created_by_name && <span>By {t.created_by_name}</span>}
                {t.created_by_name && <span className="text-border">|</span>}
                <Link href={`/leadership-action-meeting/projects/${t.project_id}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                  <Briefcase className="h-3.5 w-3.5" /> {t.project_name}
                </Link>
                {t.team_name && (
                  <>
                    <span className="text-border">|</span>
                    <span>Team: {t.team_name}</span>
                  </>
                )}
                {t.follow_up && (
                  <span className="rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-text">Follow-up required</span>
                )}
              </div>
              {siblings.length > 0 ? (
                <div className="inline-flex items-center gap-1">
                  <span className="mr-1 tabular-nums">{siblingIndex >= 0 ? `${siblingIndex + 1} of ${siblings.length}` : ""}</span>
                  {prevSibling ? (
                    <Link href={`/leadership-action-meeting/tasks/${prevSibling.id}`} aria-label="Previous task (k)" className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[12px] text-foreground hover:bg-surface-hover">
                      <ChevronUp className="h-3.5 w-3.5" /> Prev
                    </Link>
                  ) : (
                    <span className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[12px] opacity-40" aria-hidden>
                      <ChevronUp className="h-3.5 w-3.5" /> Prev
                    </span>
                  )}
                  {nextSibling ? (
                    <Link href={`/leadership-action-meeting/tasks/${nextSibling.id}`} aria-label="Next task (j)" className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[12px] text-foreground hover:bg-surface-hover">
                      Next <ChevronDown className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <span className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[12px] opacity-40" aria-hidden>
                      Next <ChevronDown className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
              ) : (
                <TaskStepper id={t.id} />
              )}
            </div>
          </div>

          {/* Sticky Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-t border-border bg-surface-hover/30 px-4 py-2.5 sm:px-5">
            <div ref={statusMenuRef} className="relative flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-subtle">Status</span>
              {can.status ? (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setStatusMenuOpen((v) => !v)}
                    aria-haspopup="listbox"
                    aria-expanded={statusMenuOpen}
                    className="inline-flex h-8 items-center gap-2 rounded-md border px-2.5 text-[13px] font-semibold transition-colors hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60"
                    style={hodStatusStyle(t.status)}
                  >
                    <StatusIcon status={t.status} className="h-3.5 w-3.5" />
                    <span>{t.status}</span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                  </button>
                  {statusMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Change task status"
                      className="absolute left-0 top-full z-30 mt-1 min-w-[190px] overflow-hidden rounded-lg border border-border bg-surface py-1"
                    >
                      {withCurrent(TASK_STATUSES, t.status).map((s) => {
                        const isCur = s === t.status;
                        return (
                          <button
                            key={s}
                            type="button"
                            role="option"
                            aria-selected={isCur}
                            onClick={() => {
                              setStatusMenuOpen(false);
                              quickStatusChange(s);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] font-medium transition-colors hover:bg-surface-hover ${isCur ? "bg-surface-hover/70" : ""}`}
                          >
                            <span className="inline-flex items-center gap-2 rounded-full px-2 py-0.5 text-[12px] font-semibold" style={hodStatusStyle(s)}>
                              <StatusIcon status={s} className="h-3 w-3" />
                              {s}
                            </span>
                            {isCur && <span className="text-[11px] font-semibold text-subtle">Now</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div><HodStatus status={t.status} /></div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px]">
              <div className="flex flex-col gap-0.5 sm:border-l sm:border-border sm:pl-5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-subtle">Owner</span>
                <span className="font-semibold text-heading">{ownerLabel(t)}</span>
              </div>
              <div className="flex flex-col gap-0.5 sm:border-l sm:border-border sm:pl-5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-subtle">{hasSlip ? "Original due" : "Due date"}</span>
                <span className="font-semibold text-heading tabular-nums">{fmtDate(hasSlip ? t.original_due_date : t.due_date)}</span>
              </div>
              {hasSlip && (
                <div className="flex flex-col gap-0.5 sm:border-l sm:border-border sm:pl-5">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-subtle">Updated due</span>
                  <span className="font-semibold text-heading tabular-nums">{fmtDate(t.due_date)}</span>
                </div>
              )}
              <div className="flex items-center gap-2 sm:border-l sm:border-border sm:pl-5">
                <DueBadge due={t.due_date} workDays={t.work_days} done={done} />
                {late > 0 && t.work_days == null && <span className="text-[12px] font-semibold text-danger-text">{late} day{late === 1 ? "" : "s"} overdue</span>}
              </div>
            </div>
          </div>

          {/* Inline Change Due Date Drawer (Reason for Extend Due Date, NO Reason type) */}
          {dueOpen && (
            <div className="border-t border-border bg-surface-hover/60 px-4 py-3 sm:px-5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-end">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-subtle">New due date</span>
                  <input type="date" value={newDue} min={t.start_date || undefined} onChange={(e) => setNewDue(e.target.value)} className={fieldClass} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-subtle">Reason for Extend Due Date</span>
                  <input value={dueReason} onChange={(e) => setDueReason(e.target.value)} placeholder="Why is the due date extending?" className={fieldClass} />
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setDueOpen(false)} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] sm:h-9">Cancel</button>
                  <button type="button" onClick={saveDue} disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">Save</button>
                </div>
              </div>
              {shift && shift.rows.length > 0 && (
                <div className="mt-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[13px]">
                  <label className="flex items-center gap-2 font-medium text-warning-text">
                    <input type="checkbox" checked={moveWaiting} onChange={(e) => setMoveWaiting(e.target.checked)} />
                    Also move {shift.rows.length} waiting task{shift.rows.length === 1 ? "" : "s"} by {Math.abs(shift.days)} day{Math.abs(shift.days) === 1 ? "" : "s"} {shift.days > 0 ? "later" : "earlier"}
                  </label>
                  <ul className="mt-1 space-y-0.5 text-[12.5px] text-subtle">
                    {shift.rows.slice(0, 12).map((r) => (
                      <li key={r.id}>
                        {r.code} {r.title.slice(0, 60)}: {fmtDate(r.due_date)} → {fmtDate(r.new_due)}
                        {!r.canEdit && <span className="text-danger-text"> (you can&apos;t edit it, so it stays)</span>}
                      </li>
                    ))}
                    {shift.rows.length > 12 && <li>and {shift.rows.length - 12} more</li>}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Vertical Stack of Collapsible 2-Col Field Cards (Real Zoho order) */}
        <div className="w-full space-y-3 px-4 py-4 sm:px-5">
          {/* 1. Description */}
          <CollapsibleCard
            title="Description"
            action={
              can.edit ? (
                <Link href={`/leadership-action-meeting/tasks/${t.id}/edit`} className="text-[12px] font-semibold text-primary hover:underline">
                  Edit
                </Link>
              ) : null
            }
          >
            {t.description ? (
              <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-foreground">{t.description}</p>
            ) : (
              <p className="text-[12px] uppercase tracking-wide text-muted">No description available</p>
            )}
          </CollapsibleCard>

          {/* 2. Task information */}
          <CollapsibleCard title="Task information">
            <dl className="grid grid-cols-1 gap-x-9 gap-y-3 sm:grid-cols-2">
              <UnderlineRow label="Project" required>
                <Link href={`/leadership-action-meeting/projects/${t.project_id}`} className="truncate font-medium text-primary hover:underline">
                  {t.project_name}
                </Link>
              </UnderlineRow>
              <UnderlineRow label="Task list">
                <span className="truncate">{t.tasklist_name || "—"}</span>
              </UnderlineRow>
              <UnderlineRow label="Owner" required>
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Avatar name={ownerLabel(t)} size={22} />
                  <span className="truncate font-medium">{allOwners}</span>
                </span>
              </UnderlineRow>
              <UnderlineRow label="Associated team">
                <span className="truncate">{t.team_name || "—"}</span>
              </UnderlineRow>
              {t.milestone_name && (
                <UnderlineRow label="Milestone">
                  <span className="truncate">{t.milestone_name}</span>
                </UnderlineRow>
              )}
              {t.legacy_owner_names.length > 1 || (t.owner_name && t.legacy_owner_names.length > 0) ? (
                <UnderlineRow label="Also owned in Zoho" full>
                  <span className="text-[13px] text-subtle">{t.legacy_owner_names.join(", ")}</span>
                </UnderlineRow>
              ) : null}
            </dl>
          </CollapsibleCard>

          {/* 3. Task current status */}
          <CollapsibleCard title="Task current status">
            <dl className="grid grid-cols-1 gap-x-9 gap-y-3 sm:grid-cols-2">
              <UnderlineRow label="Status">
                <HodStatus status={t.status} />
              </UnderlineRow>
              <UnderlineRow label="Completion %">
                <span className="tabular-nums font-medium">
                  {t.completion_pct !== null && t.completion_pct !== undefined ? `${t.completion_pct}%` : done ? "100%" : "—"}
                </span>
              </UnderlineRow>
              <UnderlineRow label="Follow-up required">
                <span>{t.follow_up ? "Yes" : "No"}</span>
              </UnderlineRow>
              <UnderlineRow label="Times due date moved">
                <span className="tabular-nums">{t.due_change_count}</span>
              </UnderlineRow>
            </dl>
            {data.checkInReady && (
              <div className="mt-4 border-t border-border pt-3">
                <CheckInCard taskId={t.id} health={t.health} note={t.health_note} at={t.health_at} canCheckIn={can.status && !done} />
              </div>
            )}
          </CollapsibleCard>

          {/* 4. Dates (Reason for Extend Due Date, NO Reason type) */}
          <CollapsibleCard
            title="Dates"
            action={
              can.due && !done ? (
                <button type="button" onClick={() => setDueOpen(true)} className="text-[12px] font-semibold text-primary hover:underline">
                  Extend due date
                </button>
              ) : null
            }
          >
            <dl className="grid grid-cols-1 gap-x-9 gap-y-3 sm:grid-cols-2">
              <UnderlineRow label="Start date">
                <span className="inline-flex w-full items-center justify-between gap-2 tabular-nums">
                  <span>{fmtDate(t.start_date)}</span>
                  <Calendar className="h-3.5 w-3.5 text-muted" />
                </span>
              </UnderlineRow>
              <UnderlineRow label="Due date">
                <span className="inline-flex w-full items-center justify-between gap-2 tabular-nums">
                  <span>{fmtDate(hasSlip ? t.original_due_date : t.due_date)}</span>
                  <Calendar className="h-3.5 w-3.5 text-muted" />
                </span>
              </UnderlineRow>
              <UnderlineRow label="Duration">
                <span className="tabular-nums">
                  {duration ? `${duration} ${t.work_duration != null ? "working " : ""}day${duration === 1 ? "" : "s"}` : "—"}
                </span>
              </UnderlineRow>
              <UnderlineRow label="Updated due date">
                <span className="inline-flex w-full items-center justify-between gap-2 tabular-nums">
                  <span className={hasSlip ? "font-semibold text-foreground" : "text-muted"}>{hasSlip ? fmtDate(t.due_date) : "—"}</span>
                  <Calendar className={`h-3.5 w-3.5 ${hasSlip ? "text-primary" : "text-muted"}`} />
                </span>
              </UnderlineRow>
              <UnderlineRow label="Reason for Extend Due Date" full>
                <div className="min-h-[44px] rounded-md border border-border bg-surface-hover/30 px-3 py-2 text-[13px] text-foreground">
                  {t.last_due_change_reason || <span className="text-muted">No due date extension reason recorded.</span>}
                </div>
                {data.dueChanges.length > 0 && (
                  <ul className="mt-2 space-y-1.5 text-[12px]">
                    {data.dueChanges.map((d) => (
                      <li key={d.id} className="rounded border border-border bg-surface px-2.5 py-1.5">
                        <span className="font-semibold tabular-nums">{fmtDate(d.old_date)} → {fmtDate(d.new_date)}</span>
                        <span className="mx-1.5 text-muted">·</span>
                        <span className="text-subtle">{d.reason}</span>
                        <span className="block text-[11px] text-muted">{d.changed_by_name || "—"} · {fmtDateTime(d.changed_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </UnderlineRow>
            </dl>
          </CollapsibleCard>

          {/* 5. Important fields */}
          <CollapsibleCard title="Important fields">
            <dl className="grid grid-cols-1 gap-x-9 gap-y-3 sm:grid-cols-2">
              <UnderlineRow label="Priority">
                {t.priority && t.priority !== "None" ? <PriorityPill priority={t.priority} /> : <span className="text-muted">None</span>}
              </UnderlineRow>
              <UnderlineRow label="Tags">
                {(t.tags || []).length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {(t.tags || []).map((g) => (
                      <Link key={g} href={`/leadership-action-meeting/tasks?tag=${encodeURIComponent(g)}&status=all`} className="rounded-full bg-surface-hover px-2 py-0.5 text-[11.5px] font-medium text-subtle hover:text-foreground">
                        {g}
                      </Link>
                    ))}
                  </span>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </UnderlineRow>
              <UnderlineRow label="Created">
                <span className="text-[12.5px] tabular-nums">{fmtDateTime(t.created_at)}{t.created_by_name ? ` by ${t.created_by_name}` : ""}</span>
              </UnderlineRow>
              {t.completed_on && (
                <UnderlineRow label="Done on">
                  <span className="text-[12.5px] tabular-nums">{fmtDate(t.completed_on)}</span>
                </UnderlineRow>
              )}
            </dl>
          </CollapsibleCard>

          {/* 6. Follow-up & Additional settings (preserves Reminders, Repeat, Followers, CustomFields) */}
          {hasExtraCards && (
            <CollapsibleCard title="Follow-up & record settings" defaultOpen={false}>
              <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
                {reminders}
                {repeat}
                {followers}
                {more}
              </div>
            </CollapsibleCard>
          )}

          {/* Bottom Horizontal Tabs Card (Exact Real Zoho order) */}
          <section className="overflow-hidden rounded-lg border border-border bg-surface">
            <div role="tablist" aria-label="Task sections" className="flex overflow-x-auto border-b border-border bg-surface-hover/40 px-2">
              {tabBtn("comments", "Comments", data.comments.length)}
              {!data.parent && tabBtn("subtasks", "Subtasks", data.subtasks.length)}
              {tabBtn("documents", "Documents")}
              {tabBtn("dependency", "Dependency")}
              {tabBtn("timeline", "Status timeline")}
              {tabBtn("activity", "Activity stream", feed.length)}
              {tabBtn("checklist", "Checklist")}
            </div>

            <div className="p-4">
              {activeTab === "comments" && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-border bg-surface-hover/30 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-heading">Add comment / update</span>
                      {can.status && (
                        <select aria-label="Status" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className={`${fieldClass} h-8 w-auto text-[12.5px]`}>
                          {withCurrent(TASK_STATUSES, t.status).map((s) => (
                            <option key={s} value={s}>{s === t.status ? `${s} (now)` : s}</option>
                          ))}
                        </select>
                      )}
                    </div>
                    <textarea
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      rows={3}
                      placeholder={REASON_STATUSES.includes(nextStatus) && nextStatus !== t.status ? `Reason for ${nextStatus.toLowerCase()}` : "Write an update. Type @ and a name to alert someone."}
                      className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] sm:text-[13.5px] focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      {attach ? (
                        <span className="inline-flex items-center gap-1 text-[12.5px] text-subtle">
                          <Paperclip className="h-3.5 w-3.5" /> {attach.name}
                          <button type="button" aria-label="Remove file" onClick={() => setAttach(null)} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-danger-text"><X className="h-4 w-4" /></button>
                        </span>
                      ) : (
                        <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[13px] text-muted hover:bg-surface-hover hover:text-foreground">
                          <Paperclip className="h-3.5 w-3.5" /> Attach a file
                          <input type="file" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f && f.size > 20 * 1024 * 1024) { toast.error("Files can be up to 20 MB."); return; } setAttach(f || null); e.target.value = ""; }} />
                        </label>
                      )}
                      <button type="button" onClick={post} disabled={pending || (!body.trim() && nextStatus === t.status && !attach)} className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50">
                        {nextStatus !== t.status ? "Change status" : "Post comment"}
                      </button>
                    </div>
                  </div>

                  {data.comments.length === 0 ? (
                    <p className="text-[13px] text-muted">No comments yet.</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {data.comments.map((c) => (
                        <li key={c.id} className="py-3 text-[13.5px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <Avatar name={c.author_name} size={24} />
                            <span className="font-semibold text-heading">{c.author_name}</span>
                            <span className="text-[12px] text-muted">{fmtDateTime(c.created_at)}</span>
                            {c.edited_at && <span className="text-[11.5px] text-muted">(edited)</span>}
                          </div>
                          {editing?.id === c.id ? (
                            <div className="mt-2 space-y-2">
                              <textarea value={editing.text} onChange={(e) => setEditing({ id: editing.id, text: e.target.value })} rows={3} aria-label="Edit update" className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] sm:text-[13.5px]" />
                              <div className="flex gap-2">
                                <button type="button" onClick={() => setEditing(null)} className="inline-flex h-8 items-center rounded-md border border-border px-3 text-[12.5px]">Cancel</button>
                                <button type="button" disabled={pending} onClick={() => run(() => editHodComment(editing.id, editing.text), "Update saved", () => setEditing(null))} className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground">Save</button>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-1 whitespace-pre-line pl-8 text-foreground">{c.body}</p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-3 pl-8 text-[12px] text-muted">
                            {c.file && (
                              <button type="button" onClick={async () => { const r = await getHodFileLink(c.file!.id); if (!r.success) return showActionError(r.error); window.open(r.data.url, "_blank", "noopener"); }} className="inline-flex items-center gap-1 text-primary hover:underline">
                                <Paperclip className="h-3 w-3" /> {c.file.name}
                              </button>
                            )}
                            {c.canChange && editing?.id !== c.id && (
                              <>
                                <button type="button" onClick={() => setEditing({ id: c.id, text: c.body })} className="hover:text-foreground hover:underline">Edit</button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!(await confirmAction({ title: "Delete this update?", description: "It leaves the activity list. The change is kept in the task's history.", confirmLabel: "Delete", tone: "danger" }))) return;
                                    run(() => editHodComment(c.id, null), "Update deleted");
                                  }}
                                  className="hover:text-danger-text hover:underline"
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {activeTab === "subtasks" && !data.parent && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] text-muted">
                      {data.subtasks.length ? `${data.subtasks.filter((x) => isDone(x.status)).length} of ${data.subtasks.length} closed` : "No sub-tasks yet."}
                    </span>
                    {can.addSubtask && (
                      <Link href={`/leadership-action-meeting/tasks/new?project=${t.project_id}&parent=${t.id}`} className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground hover:bg-primary-hover">
                        <Plus className="h-3.5 w-3.5" /> Add sub-task
                      </Link>
                    )}
                  </div>
                  {data.subtasks.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <table className="w-full text-left text-[13px]">
                        <thead className="border-b border-border bg-surface-hover/50 text-[12px] text-muted">
                          <tr>
                            <th className="px-3 py-2 font-semibold">ID</th>
                            <th className="px-3 py-2 font-semibold">Task Name</th>
                            <th className="px-3 py-2 font-semibold">Status</th>
                            <th className="px-3 py-2 font-semibold">Owner</th>
                            <th className="px-3 py-2 font-semibold">Due Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {data.subtasks.map((s) => (
                            <tr key={s.id} className="hover:bg-surface-hover/30">
                              <td className="px-3 py-2 font-medium text-muted tabular-nums">{s.code}</td>
                              <td className="px-3 py-2">
                                <Link href={`/leadership-action-meeting/tasks/${s.id}`} className="font-medium text-heading hover:text-primary hover:underline">{s.title}</Link>
                              </td>
                              <td className="px-3 py-2"><HodStatus status={s.status} /></td>
                              <td className="px-3 py-2 text-subtle">{ownerLabel(s)}</td>
                              <td className="px-3 py-2 tabular-nums text-subtle">{fmtDate(s.due_date)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "documents" && (
                <div className="space-y-4">
                  {files || <p className="text-[13px] text-muted">No documents attached.</p>}
                  {photos}
                </div>
              )}

              {activeTab === "dependency" && (
                deps || <p className="text-[13px] text-muted">No dependencies configured for this task.</p>
              )}

              {activeTab === "timeline" && (
                <StatusTimeline task={t} activity={data.activity} />
              )}

              {activeTab === "activity" && (
                feed.length === 0 ? (
                  <p className="text-[13px] text-muted">No activity yet.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {feed.map((f) => (
                      <li key={f.key} className="flex flex-wrap items-start gap-2.5 py-2.5 text-[13px]">
                        <span className="shrink-0 rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-muted tabular-nums">
                          {fmtDateTime(f.at)}
                        </span>
                        <Avatar name={f.who} size={22} />
                        <div className="min-w-0 flex-1">
                          <div>
                            <span className="font-semibold text-heading">{f.who}</span>{" "}
                            <span className={f.kind === "change" ? "text-subtle" : "text-foreground"}>{f.text}</span>
                          </div>
                          {"field" in f && f.field && f.action !== "created" && f.action !== "imported" && f.action !== "deleted" && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-subtle">
                              <span>from</span>
                              <span className="rounded border border-border bg-surface-hover/70 px-1.5 py-0.5 font-medium text-heading">{f.oldVal}</span>
                              <span className="text-muted">to</span>
                              <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 font-medium text-warning-text">{f.newVal}</span>
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {activeTab === "checklist" && (
                checklist || <p className="text-[13px] text-muted">No checklist items for this task.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Time spent in each status, worked out from the status changes in the history. */
function StatusTimeline({ task, activity }: { task: HodTaskDetail["task"]; activity: HodTaskDetail["activity"] }) {
  const changes = activity.filter((a) => a.field === "Status").slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
  const spans: { status: string; from: string; to: string | null; by: string | null }[] = [];
  let status = changes.length ? changes[0].old_value || task.status : task.status;
  let from = task.created_at;
  let by: string | null = task.created_by_name;
  for (const c of changes) {
    spans.push({ status, from, to: c.created_at, by });
    status = c.new_value || status;
    from = c.created_at;
    by = c.actor_name;
  }
  spans.push({ status, from, to: null, by });
  const days = (a: string, b: string | null) => Math.max(0, Math.round(((b ? Date.parse(b) : Date.now()) - Date.parse(a)) / 86400000));
  return (
    <div className="space-y-3">
      <p className="text-[12.5px] text-muted">Counted from when the task was added here{changes.length ? "" : "; the status has not changed since"}. Calendar days.</p>
      <div className="flex flex-wrap items-center gap-2 py-2">
        {spans.map((sp, i) => (
          <React.Fragment key={i}>
            <div className="flex flex-col items-start gap-1 rounded-lg border border-border bg-surface-hover/40 px-3 py-2">
              <HodStatus status={sp.status} />
              <span className="text-[12px] font-semibold tabular-nums">{days(sp.from, sp.to)} day{days(sp.from, sp.to) === 1 ? "" : "s"}</span>
              <span className="text-[11px] text-muted">{fmtDateTime(sp.from)}</span>
            </div>
            {i < spans.length - 1 && <span className="text-muted">→</span>}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
