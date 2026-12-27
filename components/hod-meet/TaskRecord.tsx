"use client";

import { useHodLists, withCurrent } from "@/components/hod-meet/ListsContext";
import React, { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "react-toastify";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { CheckInCard } from "@/components/hod-meet/CheckIn";
import { Card, DueBadge, HodStatus, fieldClass, fmtDate, fmtDateTime, ownerLabel } from "@/components/hod-meet/bits";
import { addHodComment, changeHodTaskDue, deleteHodTask, editHodComment, getHodFileLink, previewHodShift, restoreHodTask, setHodTaskStatus, uploadHodFile, type HodShiftRow, type HodTaskDetail } from "@/lib/actions/hod-meet";
import { daysLate, durationDays, isDone } from "@/lib/hod-meet/constants";
import { MoveTask } from "@/components/hod-meet/MoveTask";
import { TaskStepper } from "@/components/hod-meet/TaskStepper";
import { todayIST } from "@/lib/utils/date-utils";
import { undoToast } from "@/components/hod-meet/undo";

function Section({ id, title, count, children }: { id: string; title: string; count?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <h2 className="text-[15px] font-semibold text-heading">{title}</h2>
        {count && <span className="text-[12.5px] font-semibold text-muted">{count}</span>}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function TaskRecord({ data, followers, files, checklist, repeat, deps, photos, more, reminders }: { data: HodTaskDetail; reminders?: React.ReactNode; photos?: React.ReactNode; more?: React.ReactNode; followers?: React.ReactNode; files?: React.ReactNode; checklist?: React.ReactNode; repeat?: React.ReactNode; deps?: React.ReactNode }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES, reasonStatuses: REASON_STATUSES = [] } = useHodLists();
  const router = useRouter();
  const { task: t, can } = data;
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [nextStatus, setNextStatus] = useState(t.status);
  const done = isDone(t.status);
  const [attach, setAttach] = useState<File | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const late = daysLate(t.due_date, todayIST(), done);
  const duration = t.work_duration ?? durationDays(t.start_date, t.due_date);

  const feed = useMemo(() => {
    const items = [
      ...data.comments.map((c) => ({ key: `c-${c.id}`, at: c.created_at, who: c.author_name, kind: "update" as const, text: c.body, comment: c })),
      ...data.activity
        .filter((a) => a.action !== "created" || true)
        .map((a) => ({
          key: `a-${a.id}`,
          at: a.created_at,
          who: a.actor_name || "—",
          kind: "change" as const,
          text:
            a.action === "created"
              ? "Created the task"
              : a.action === "imported"
                ? "Brought over from Zoho Projects"
                : a.action === "deleted"
                ? `Deleted the task: ${a.new_value || ""}`
                : `${a.field}: ${a.field?.includes("date") ? fmtDate(a.old_value) : a.old_value || "—"} → ${a.field?.includes("date") ? fmtDate(a.new_value) : a.new_value || "—"}`,
        })),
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
  const [dueType, setDueType] = useState("");
  const [shift, setShift] = useState<{ rows: HodShiftRow[]; days: number } | null>(null);
  const [moveWaiting, setMoveWaiting] = useState(true);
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
    if (!dueType) return toast.error("Pick the reason type.");
    if (!dueReason.trim()) return toast.error("Write the reason for the new date.");
    start(async () => {
      const r = await changeHodTaskDue(t.id, newDue, dueReason, dueType, moveWaiting && !!shift?.rows.length);
      if (!r.success) return showActionError(r.error);
      toast.success(r.data.moved ? `Due date changed, and ${r.data.moved} waiting task${r.data.moved === 1 ? "" : "s"} moved` : "Due date changed");
      if (r.data.skipped.length) toast.info(`Not moved (you can't edit them): ${r.data.skipped.join(", ")}`);
      setDueOpen(false);
      setDueReason("");
      setDueType("");
      router.refresh();
    });
  };

  const remove = async () => {
    const reason = await promptAction({ title: `Delete ${t.code}?`, description: "The task and its sub-tasks leave every list. Its history is kept.", label: "Reason", confirmLabel: "Delete task", tone: "danger" });
    if (!reason) return;
    start(async () => {
      const r = await deleteHodTask(t.id, reason);
      if (!r.success) return showActionError(r.error);
      undoToast(`${t.code} deleted`, () => restoreHodTask(t.id), () => router.push(`/hod-meet/tasks/${t.id}`));
      router.push(`/hod-meet/projects/${r.data.project_id}`);
    });
  };

  // every section shows on the page (owner, 27 Dec 2026: "only able to see updates, not aware of other sections"); these jump to each one
  const jump = (id: string, label: string, n?: number) => (
    <a href={`#${id}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-3 text-[13px] font-medium text-subtle hover:bg-surface-hover hover:text-foreground">
      {label}
      {n !== undefined && <span className="text-muted">{n}</span>}
    </a>
  );

  return (
    <div className="w-full space-y-4 pb-24 md:pb-6">
      <section className="rounded-xl border border-border bg-surface px-4 py-4 shadow-sm sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <Link href={`/hod-meet/projects/${t.project_id}`} className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
            <ChevronLeft className="h-3.5 w-3.5" /> Back to {t.project_name}
          </Link>
          <span>· {t.code}</span>
          {data.parent && (
            <span>
              · Sub-task of <Link href={`/hod-meet/tasks/${data.parent.id}`} className="hover:underline">{data.parent.code}</Link>
            </span>
          )}
          <TaskStepper id={t.id} />
        </div>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <h1 className="min-w-0 basis-full text-[22px] font-semibold leading-tight text-heading sm:basis-auto sm:flex-1 sm:text-[24px]">{t.title}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {can.due && !done && (
              <button type="button" onClick={() => setDueOpen((v) => !v)} disabled={pending} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
                Change due date
              </button>
            )}
            {can.edit && !data.parent && <MoveTask taskId={t.id} code={t.code} projectId={t.project_id} />}
            {can.edit && (
              <Link href={`/hod-meet/tasks/${t.id}/edit`} className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Link>
            )}
            {can.delete && (
              <button type="button" onClick={remove} disabled={pending} aria-label="Delete task" className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border text-danger-text hover:bg-danger-soft sm:h-9 sm:w-9">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {dueOpen && (
          <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-border bg-surface-hover/40 p-3 sm:grid-cols-[170px_170px_minmax(0,1fr)_auto] sm:items-end">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-subtle">New due date</span>
              <input type="date" value={newDue} min={t.start_date || undefined} onChange={(e) => setNewDue(e.target.value)} className={fieldClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-subtle">Reason type</span>
              <select value={dueType} onChange={(e) => setDueType(e.target.value)} className={fieldClass}>
                <option value="">Pick one</option>
                {data.reasonTypes.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-subtle">Details</span>
              <input value={dueReason} onChange={(e) => setDueReason(e.target.value)} placeholder="Why is the date changing?" className={fieldClass} />
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDueOpen(false)} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
              <button type="button" onClick={saveDue} disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">Save</button>
            </div>
            {shift && shift.rows.length > 0 && (
              <div className="basis-full rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[13px]">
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
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <HodStatus status={t.status} />
          <DueBadge due={t.due_date} workDays={t.work_days} done={done} />
          {late > 0 && t.work_days == null && <span className="text-[12.5px] font-semibold text-danger-text">{late} day{late === 1 ? "" : "s"} overdue</span>}
          {t.team_name && <span className="text-[12.5px] text-subtle">Team: {t.team_name}</span>}
          {t.follow_up && <span className="rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 text-[12px] text-warning-text">Follow-up required</span>}
          {(t.tags || []).map((g) => <Link key={g} href={`/hod-meet/tasks?tag=${encodeURIComponent(g)}&status=all`} className="rounded-full bg-surface-hover px-2 py-0.5 text-[12px] text-subtle hover:text-foreground">{g}</Link>)}
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-[13px] sm:grid-cols-4 lg:grid-cols-7">
          <div><dt className="text-[12px] text-muted">Owners</dt><dd className="font-medium">{[ownerLabel(t), ...t.helper_names].join(", ")}</dd></div>
          {t.original_due_date && t.original_due_date !== t.due_date ? (
            <>
              <div><dt className="text-[12px] text-muted">Due date</dt><dd className="tabular-nums">{fmtDate(t.original_due_date)}</dd></div>
              <div><dt className="text-[12px] text-muted">Updated due date</dt><dd className="tabular-nums">{fmtDate(t.due_date)}{t.last_due_change_reason && <span className="block text-[12px] text-warning-text">{t.last_due_change_reason}</span>}</dd></div>
            </>
          ) : (
            <div><dt className="text-[12px] text-muted">Due date</dt><dd className="tabular-nums">{fmtDate(t.due_date)}</dd></div>
          )}
          <div><dt className="text-[12px] text-muted">Task list</dt><dd>{t.tasklist_name || "—"}</dd></div>
          <div><dt className="text-[12px] text-muted">Priority</dt><dd>{t.priority === "None" ? "—" : t.priority}</dd></div>
          <div><dt className="text-[12px] text-muted">Start</dt><dd className="tabular-nums">{fmtDate(t.start_date)}</dd></div>
          <div><dt className="text-[12px] text-muted">Duration</dt><dd className="tabular-nums">{duration ? `${duration} ${t.work_duration != null ? "working " : ""}day${duration === 1 ? "" : "s"}` : "—"}</dd></div>
          <div><dt className="text-[12px] text-muted">Completion</dt><dd className="tabular-nums">{t.completion_pct !== null && t.completion_pct !== undefined ? `${t.completion_pct}%` : done ? "100%" : "—"}</dd></div>
        </dl>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <nav aria-label="Sections of this task" className="sticky top-0 z-10 flex overflow-x-auto rounded-xl border border-border bg-surface p-1 shadow-sm">
            {!data.parent && jump("sec-subtasks", "Sub-tasks", data.subtasks.length)}
            {(checklist || deps || photos || files || more) && jump("sec-checklist", "Checklist and files")}
            {jump("sec-updates", "Updates", feed.length)}
            {jump("sec-dates", "Due date changes", data.dueChanges.length)}
            {jump("sec-history", "History")}
          </nav>
          {t.description && (
            <Card title="Description">
              <p className="whitespace-pre-line text-[13.5px] text-subtle">{t.description}</p>
            </Card>
          )}
          {!data.parent && (
            <Section id="sec-subtasks" title="Sub-tasks" count={data.subtasks.length ? `${data.subtasks.filter((x) => isDone(x.status)).length} of ${data.subtasks.length} closed` : undefined}>
              <div className="space-y-2">
                  {data.subtasks.length === 0 ? (
                    <p className="text-[13px] text-muted">No sub-tasks.</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {data.subtasks.map((s) => (
                        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13.5px]">
                          <Link href={`/hod-meet/tasks/${s.id}`} className="font-medium hover:underline">{s.title}</Link>
                          <span className="flex items-center gap-2 text-[12.5px] text-subtle">{ownerLabel(s)} <HodStatus status={s.status} /></span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {can.addSubtask && (
                    <Link href={`/hod-meet/tasks/new?project=${t.project_id}&parent=${t.id}`} className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
                      <Plus className="h-3.5 w-3.5" /> Add sub-task
                    </Link>
                  )}
                </div>
            </Section>
          )}
          {(checklist || deps || photos || files || more) && (
            <div id="sec-checklist" className="grid scroll-mt-20 grid-cols-1 items-start gap-4 md:grid-cols-2">
              {checklist}
              {deps}
              {files}
              {photos}
              {more}
            </div>
          )}
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="text-[14.5px] font-semibold text-heading">Post an update</h2>
              {can.status && (
                <select aria-label="Status" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className={`${fieldClass} w-auto`}>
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
              <button type="button" onClick={post} disabled={pending || (!body.trim() && nextStatus === t.status && !attach)} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 sm:h-9">
                {nextStatus !== t.status ? "Change status" : "Post update"}
              </button>
            </div>
          </section>


          <Section id="sec-updates" title="Updates" count={String(feed.length)}>
            {(feed.length === 0 ? (
                  <p className="text-[13px] text-muted">No updates yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {feed.map((f) => (
                      <li key={f.key} className="text-[13.5px]">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-medium">{f.who}</span>
                          <span className="text-[12px] text-muted">{fmtDateTime(f.at)}</span>
                        </div>
                        {"comment" in f && f.comment && editing?.id === f.comment.id ? (
                          <div className="mt-1 space-y-2">
                            <textarea value={editing.text} onChange={(e) => setEditing({ id: editing.id, text: e.target.value })} rows={3} aria-label="Edit update" className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] sm:text-[13.5px]" />
                            <div className="flex gap-2">
                              <button type="button" onClick={() => setEditing(null)} className="inline-flex h-9 items-center rounded-md border border-border px-3 text-[13px]">Cancel</button>
                              <button type="button" disabled={pending} onClick={() => run(() => editHodComment(editing.id, editing.text), "Update saved", () => setEditing(null))} className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground">Save</button>
                            </div>
                          </div>
                        ) : (
                          <p className={`mt-0.5 whitespace-pre-line ${f.kind === "change" ? "text-subtle" : "text-foreground"}`}>{f.text}</p>
                        )}
                        {"comment" in f && f.comment && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[12px] text-muted">
                            {f.comment.file && (
                              <button type="button" onClick={async () => { const r = await getHodFileLink(f.comment!.file!.id); if (!r.success) return showActionError(r.error); window.open(r.data.url, "_blank", "noopener"); }} className="inline-flex items-center gap-1 text-primary hover:underline">
                                <Paperclip className="h-3 w-3" /> {f.comment.file.name}
                              </button>
                            )}
                            {f.comment.edited_at && <span>Edited</span>}
                            {f.comment.canChange && editing?.id !== f.comment.id && (
                              <>
                                <button type="button" onClick={() => setEditing({ id: f.comment!.id, text: f.comment!.body })} className="hover:text-foreground hover:underline">Edit</button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!(await confirmAction({ title: "Delete this update?", description: "It leaves the activity list. The change is kept in the task's history.", confirmLabel: "Delete", tone: "danger" }))) return;
                                    run(() => editHodComment(f.comment!.id, null), "Update deleted");
                                  }}
                                  className="hover:text-danger-text hover:underline"
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                ))}
          </Section>
          <Section id="sec-dates" title="Due date changes" count={String(data.dueChanges.length)}>
            {(data.dueChanges.length === 0 ? (
                  <p className="text-[13px] text-muted">{t.last_due_change_reason ? `Moved before this module, reason: ${t.last_due_change_reason}` : "The due date has not changed."}</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {data.dueChanges.map((d) => (
                      <li key={d.id} className="py-2 text-[13.5px]">
                        <span className="font-medium tabular-nums">{fmtDate(d.old_date)} → {fmtDate(d.new_date)}</span>
                        <span className="block text-subtle">{d.reason}</span>
                        <span className="block text-[12px] text-muted">{d.changed_by_name || "—"} · {fmtDateTime(d.changed_at)}</span>
                      </li>
                    ))}
                  </ul>
                ))}
          </Section>
          <Section id="sec-history" title="History">
            <StatusTimeline task={t} activity={data.activity} />
          </Section>
        </div>

        <div className="space-y-4">
          <Card title="People">
            <dl className="space-y-2 text-[13.5px]">
              <div><dt className="text-[12px] text-muted">Owners</dt><dd>{[ownerLabel(t), ...t.helper_names].join(", ")}</dd></div>
              {t.legacy_owner_names.length > 1 || (t.owner_name && t.legacy_owner_names.length > 0) ? (
                <div><dt className="text-[12px] text-muted">Also owned in Zoho (no account here)</dt><dd className="text-subtle">{t.legacy_owner_names.join(", ")}</dd></div>
              ) : null}
            </dl>
          </Card>
          {data.checkInReady && <CheckInCard taskId={t.id} health={t.health} note={t.health_note} at={t.health_at} canCheckIn={can.status && !done} />}
          {reminders}
          {repeat}
          {followers}
          <Card title="Record">
            <dl className="space-y-2 text-[13.5px]">
              <div><dt className="text-[12px] text-muted">Created</dt><dd>{fmtDateTime(t.created_at)}{t.created_by_name ? ` by ${t.created_by_name}` : ""}</dd></div>
              {t.milestone_name && <div><dt className="text-[12px] text-muted">Milestone</dt><dd>{t.milestone_name}</dd></div>}
              {t.completed_on && <div><dt className="text-[12px] text-muted">Done on</dt><dd>{fmtDate(t.completed_on)}</dd></div>}
              <div><dt className="text-[12px] text-muted">Times the due date moved</dt><dd className="tabular-nums">{t.due_change_count}</dd></div>
            </dl>
          </Card>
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
    <div className="space-y-2">
      <p className="text-[12.5px] text-muted">Counted from when the task was added here{changes.length ? "" : "; the status has not changed since"}. Calendar days.</p>
      <ol className="divide-y divide-border">
        {spans.map((sp, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13.5px]">
            <HodStatus status={sp.status} />
            <span className="tabular-nums font-medium">{days(sp.from, sp.to)} day{days(sp.from, sp.to) === 1 ? "" : "s"}</span>
            <span className="text-subtle">{fmtDateTime(sp.from)} to {sp.to ? fmtDateTime(sp.to) : "now"}</span>
            {sp.by && <span className="text-[12px] text-muted">set by {sp.by}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
