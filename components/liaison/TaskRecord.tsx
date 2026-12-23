"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Pencil, Trash2, CheckCircle2, XCircle, RotateCcw } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import {
  addLiaisonTaskComment,
  decideLiaisonTaskApproval,
  deleteLiaisonTask,
  extendLiaisonTaskDueDate,
  resubmitLiaisonTaskApproval,
  setLiaisonTaskStatus,
  updateLiaisonStage,
  toggleLiaisonChecklistItem,
  type TaskDetail,
} from "@/lib/actions/liaison";
import { TASK_STATUSES } from "@/lib/liaison/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { addDaysCalendar, diffDaysCalendar, extractDateExtension } from "@/lib/utils/date-extension";
import { DueDateCell } from "@/components/ui/data";
import { DueChip, PriorityBadge, StatusBadge, fieldClass, fmtDate, fmtDateTime } from "./bits";
import { Avatar, RecordHero, StageDots } from "./RecordHero";
import { MoreMenu } from "./MoreMenu";
import { MilestoneCard } from "./MilestoneCard";
import { showActionError } from "./actionError";

const NEXT_STEP: Record<string, { label: string; status: string } | null> = {
  Open: { label: "Start work", status: "In progress" },
  "In progress": { label: "Mark done", status: "Done" },
  "Waiting on authority": { label: "Mark done", status: "Done" },
  "On hold": { label: "Resume", status: "In progress" },
  Done: null,
};

export function TaskRecord({ detail }: { detail: TaskDetail }) {
  const router = useRouter();
  const { task, display } = detail;
  const [tab, setTab] = useState<"activity" | "checklist" | "audit">("activity");
  const [comment, setComment] = useState("");
  const [pending, start] = useTransition();
  const [extending, setExtending] = useState(false);
  const [extDate, setExtDate] = useState("");
  const [extReason, setExtReason] = useState("");
  const [extBusy, setExtBusy] = useState(false);
  const done = task.status === "Done";
  const extInfo = extractDateExtension(task);
  const isAlreadyExtended = Boolean(extInfo?.isExtended);
  const todayStr = todayIST();
  const minExtDue = task.due_date && task.due_date >= todayStr ? addDaysCalendar(task.due_date, 1) : todayStr;
  const origCompare = extInfo?.originalEndDate || task.due_date || todayStr;
  const previewAddedDays = extDate ? Math.max(0, diffDaysCalendar(origCompare, extDate)) : null;
  const checklistDone = task.checklist.filter((c) => c.done).length;
  const next = NEXT_STEP[task.status];
  const approvalRequired = detail.approval_required;
  const approvalBlocks = approvalRequired && task.approval_status !== "Approved";

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const res = await fn();
      if (!res.success) showActionError(res.error);
      else {
        toast.success(msg);
        router.refresh();
      }
    });

  async function changeStatus(status: string) {
    if (status === "Done") {
      if (approvalBlocks) return toast.error("This task needs internal approval before it can be marked done.");
      const open = task.checklist.length - checklistDone;
      const ok = await confirmAction({
        title: "Mark this task done?",
        description: open ? `${open} checklist item${open > 1 ? "s are" : " is"} not ticked yet.` : "The owner, co-owners and watchers will see it as done.",
        confirmLabel: "Mark done",
      });
      if (!ok) return;
      return start(async () => {
        const res = await setLiaisonTaskStatus(task.id, status);
        if (!res.success) return void showActionError(res.error);
        toast.success("Task marked done");
        if (res.data.next_task) toast.info(`Next repeat T-${res.data.next_task.task_no} is due ${fmtDate(res.data.next_task.due_date)}`);
        if (res.data.stage_moved) toast.success(`Stage ${res.data.stage_moved.seq} "${res.data.stage_moved.name}" is now ${res.data.stage_moved.status.toLowerCase()}`);
        const sr = res.data.stage_ready;
        if (sr && (await confirmAction({ title: `Mark stage ${sr.seq} done too?`, description: `Every task on "${sr.name}" is now done.`, confirmLabel: "Mark stage done" }))) {
          const st = await updateLiaisonStage(sr.id, { status: "Done" });
          if (!st.success) showActionError(st.error);
          else toast.success(`Stage ${sr.seq} marked done`);
        }
        router.refresh();
      });
    }
    if (done) {
      const why = await promptAction({ title: "Reopen this task?", label: "Reason", placeholder: "The authority returned the file", confirmLabel: "Reopen" });
      if (!why) return;
      return run(() => setLiaisonTaskStatus(task.id, status, why), "Task reopened");
    }
    run(() => setLiaisonTaskStatus(task.id, status), `Status set to ${status.toLowerCase()}`);
  }

  async function remove() {
    const why = await promptAction({ title: `Delete T-${task.task_no}?`, description: "It leaves every list. Its audit log is kept.", label: "Reason", tone: "danger", confirmLabel: "Delete" });
    if (!why) return;
    start(async () => {
      const res = await deleteLiaisonTask(task.id, why);
      if (!res.success) return void toast.error(res.error);
      toast.success("Task deleted");
      router.push("/liaison/tasks");
      router.refresh();
    });
  }

  async function decide(decision: "Approved" | "Rejected") {
    let reason: string | null = "";
    if (decision === "Rejected") {
      reason = await promptAction({ title: "Reject this task?", label: "Reason", tone: "danger", confirmLabel: "Reject" });
      if (!reason) return;
    } else if (!(await confirmAction({ title: "Approve this task?", description: "The owner can then mark it done.", confirmLabel: "Approve" }))) return;
    run(() => decideLiaisonTaskApproval(task.id, decision, reason || undefined), decision === "Approved" ? "Task approved" : "Task rejected");
  }

  async function resubmit() {
    const note = await promptAction({ title: "Send for approval again?", description: "The reviewer is asked to look at this task again.", label: "What changed", placeholder: "Attached the revised society NOC", confirmLabel: "Send again" });
    if (note === null) return;
    run(() => resubmitLiaisonTaskApproval(task.id, note || undefined), "Sent for approval again");
  }

  function postComment(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    start(async () => {
      const res = await addLiaisonTaskComment(task.id, comment);
      if (!res.success) return void toast.error(res.error);
      setComment("");
      toast.success("Update posted");
      router.refresh();
    });
  }

  const crumbs = [
    { label: "Liaison", href: "/liaison" },
    { label: display.project_id || "Project", href: `/liaison/projects/${task.project_id}` },
    ...(detail.case_summary ? [{ label: detail.case_summary.case_no, href: `/liaison/cases/${detail.case_summary.id}` }] : [{ label: "Tasks", href: "/liaison/tasks" }]),
    { label: `T-${task.task_no}` },
  ];

  // One timeline: updates people wrote, plus what changed, newest first.
  type Entry = { id: string; at: string; who: string; kind: "comment" | "change"; text: string; sub?: string };
  const timeline: Entry[] = [
    ...detail.comments.map((c) => ({ id: `c-${c.id}`, at: c.created_at, who: c.author_name, kind: "comment" as const, text: c.body })),
    ...detail.audit
      .filter((a) => a.action !== "Comment added")
      .map((a) => ({
        id: `a-${a.id}`,
        at: a.created_at,
        who: a.actor_name || "Someone",
        kind: "change" as const,
        text: a.action === "Created" ? "created this task" : `${a.action.toLowerCase()}${a.field_label && a.field_label !== "Task" && !a.action.toLowerCase().includes(a.field_label.toLowerCase()) ? ` · ${a.field_label.toLowerCase()}` : ""}`,
        sub: a.action === "Created" ? undefined : [a.old_display && a.old_display !== "—" ? `${a.old_display} → ${a.new_display || "—"}` : a.new_display, a.reason ? `Reason: ${a.reason}` : null].filter(Boolean).join(" · ") || undefined,
      })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  const details: [string, string | undefined][] = (
    [
      ["Type", task.task_type],
      ["Sub-project", display.sub_project_id],
      ["Stage", display.stage_id],
      ["Authority", display.authority_id],
      ["Contact", display.contact_id],
      ["Location", display.location],
      ["Expected cost", display.expected_cost],
      ["Expected outcome", display.expected_outcome],
      ["Depends on", display.depends_on_task_id],
      ["Documents", display.linked_documents],
    ] as [string, string | undefined][]
  ).filter(([, v]) => v && v !== "—");

  const primary = detail.can_edit && next ? (
    <AppButton onClick={() => changeStatus(next.status)} isLoading={pending}>{next.label}</AppButton>
  ) : detail.can_edit && done ? (
    <AppButton variant="secondary" onClick={() => changeStatus("In progress")} disabled={pending}>Reopen</AppButton>
  ) : null;

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
      <RecordHero
        crumbs={crumbs}
        title={task.title}
        chips={
          <>
            <StatusBadge status={task.status} />
            {approvalRequired ? (
              <AppBadge variant={task.approval_status === "Approved" ? "success" : task.approval_status === "Rejected" ? "danger" : "warning"}>
                {task.approval_status === "Approved" ? "Approved" : task.approval_status === "Rejected" ? "Approval rejected" : "Waiting for approval"}
              </AppBadge>
            ) : (
              <DueChip due={task.due_date} done={done} />
            )}
          </>
        }
        actions={
          <div className="hidden items-center gap-2 lg:flex">
            {(detail.can_edit || detail.can_delete) && (
              <MoreMenu label="More">
                {detail.can_edit && (
                  <Link href={`/liaison/tasks/${task.id}/edit`} className="inline-flex h-9 items-center gap-2 rounded-md px-2.5 text-[13.5px] font-medium text-foreground hover:bg-surface-hover">
                    <Pencil className="h-4 w-4" /> Edit
                  </Link>
                )}
                {detail.can_delete && (
                  <button type="button" onClick={remove} disabled={pending} className="inline-flex h-9 items-center gap-2 rounded-md px-2.5 text-[13.5px] font-medium text-danger-text hover:bg-danger-soft/40">
                    <Trash2 className="h-4 w-4" /> Delete
                  </button>
                )}
              </MoreMenu>
            )}
            {primary}
          </div>
        }
        facts={[
          ["Owner", <span key="o" className="inline-flex items-center gap-1.5"><Avatar name={display.owner_id || "?"} size={20} />{display.owner_id}</span>],
          ["Priority", <PriorityBadge key="pr" priority={task.priority} />],
          ["Due", <DueDateCell key="due" value={task.due_date} done={done} extension={extInfo} />],
          ["Project", <Link key="p" href={`/liaison/projects/${task.project_id}`} className="hover:underline">{display.project_id}</Link>],
          ["Checklist", task.checklist.length ? `${checklistDone} of ${task.checklist.length} done` : "—"],
        ]}
      >
        {detail.can_edit && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <span className="shrink-0 text-[12px] text-muted">Status</span>
            {TASK_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                disabled={pending || s === task.status}
                onClick={() => changeStatus(s)}
                className={`rounded-full border px-3 py-1 text-[12.5px] sm:shrink-0 ${s === task.status ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </RecordHero>

      {detail.milestone?.stage && <MilestoneCard m={detail.milestone} />}
      {detail.case_summary && !detail.milestone?.stage && (
        <Link href={`/liaison/cases/${detail.case_summary.id}`} className="flex flex-col gap-2 rounded-xl border border-border bg-surface px-4 py-3 shadow-xs hover:border-border-active sm:flex-row sm:items-center sm:justify-between">
          <span className="min-w-0">
            <span className="block text-[12px] text-muted">Part of milestone {detail.case_summary.case_no}</span>
            <span className="block truncate text-[14px] font-semibold text-foreground">{detail.case_summary.title}</span>
          </span>
          <span className="flex items-center gap-3">
            <StageDots stages={detail.case_summary.stages} />
            <span className="whitespace-nowrap text-[12.5px] text-subtle">
              {(() => {
                const cur = detail.case_summary!.stages.find((x) => x.is_current);
                return cur ? `Now: stage ${cur.seq}` : "All stages done";
              })()}
            </span>
          </span>
        </Link>
      )}

      <div>
        <div className="min-w-0 space-y-4">
          {detail.blocked_by && !done && (
            <div className="rounded-xl border border-border bg-surface px-4 py-3 text-[13.5px] text-subtle">
              Waiting on{" "}
              <Link href={`/liaison/tasks/${detail.blocked_by.id}`} className="font-medium text-primary hover:underline">
                T-{detail.blocked_by.task_no} {detail.blocked_by.title}
              </Link>
              . This task can be marked done once that one is done.
            </div>
          )}
          {detail.next_task && (
            <div className="rounded-xl border border-border bg-surface px-4 py-3 text-[13.5px] text-subtle">
              This task repeats. Next one:{" "}
              <Link href={`/liaison/tasks/${detail.next_task.id}`} className="font-medium text-primary hover:underline">T-{detail.next_task.task_no}</Link>
            </div>
          )}
          {approvalRequired && task.approval_status === "Rejected" && detail.can_edit && !done && (
            <div className="flex flex-col gap-3 rounded-xl border border-danger-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13.5px] text-danger-text">
                The reviewer rejected this task. Fix what they asked for, then send it again.
                {(() => {
                  const last = detail.audit.find((a) => a.action === "Rejected" && a.reason);
                  return last ? <span className="mt-1 block font-medium">Reason: {last.reason}</span> : null;
                })()}
              </p>
              <AppButton variant="secondary" onClick={resubmit} leftIcon={<RotateCcw className="h-4 w-4" />} disabled={pending}>Send for approval again</AppButton>
            </div>
          )}
          {!detail.can_approve && approvalRequired && task.approval_status === "Pending" && !done && (
            <div className="rounded-xl border border-warning-border bg-warning-soft p-4 text-[13.5px] text-warning-text">
              {task.reviewer_id
                ? `Waiting for approval from ${display.reviewer_id || "the reviewer"}. It can be marked done once approved.`
                : "This task needs approval before it can be done. Choose a reviewer in Edit."}
            </div>
          )}
          {detail.can_approve && approvalRequired && task.approval_status === "Pending" && !done && (
            <div className="flex flex-col gap-3 rounded-xl border border-warning-border bg-warning-soft p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13.5px] text-warning-text">This task needs your internal approval before it can be done.</p>
              <div className="flex gap-2">
                <AppButton variant="secondary" onClick={() => decide("Rejected")} leftIcon={<XCircle className="h-4 w-4" />} disabled={pending}>Reject</AppButton>
                <AppButton onClick={() => decide("Approved")} leftIcon={<CheckCircle2 className="h-4 w-4" />} disabled={pending}>Approve</AppButton>
              </div>
            </div>
          )}

        <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm" aria-label="Task facts">
          <div className={`grid divide-y divide-border md:divide-x md:divide-y-0 ${(details.length > 0 || task.tags.length > 0 || task.description) ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
          <FactCol title="People">
            <PeopleList
              rows={[
                ["Owner", display.owner_id],
                ["Co-owners", display.co_owner_ids],
                ["Reviewer", display.reviewer_id],
                ["Watchers", display.watcher_ids],
              ]}
            />
          </FactCol>
          <FactCol title="Schedule">
            <Facts
              rows={[
                [isAlreadyExtended ? "Original start" : "Start", fmtDate(isAlreadyExtended ? (extInfo?.originalStartDate || task.start_date) : task.start_date)],
                [isAlreadyExtended ? "Original due" : "Due", `${fmtDate(isAlreadyExtended ? (extInfo?.originalEndDate || task.due_date) : task.due_date)}${!isAlreadyExtended && task.due_time ? `, ${task.due_time}` : ""}`],
                ["Reminder", task.reminder],
                ["Repeat", task.repeat_rule],
                ["Estimated hours", task.estimated_hours != null ? String(task.estimated_hours) : "—"],
                ["Completed", task.completed_at ? fmtDateTime(task.completed_at) : "—"],
              ]}
            />
            {isAlreadyExtended && extInfo && (
              <div className="mt-3 rounded-lg border border-warning-border bg-warning-soft/35 p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-warning-text">Extended schedule</span>
                  <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning-text tabular-nums">
                    Extended by +{extInfo.extendedDays} {extInfo.extendedDays === 1 ? "day" : "days"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted">
                  <span>Extended start date</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {extInfo.extendedStartDate ? fmtDate(extInfo.extendedStartDate) : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted">
                  <span>Extended due date</span>
                  <span className="font-semibold text-warning-text tabular-nums">
                    {extInfo.extendedEndDate ? fmtDate(extInfo.extendedEndDate) : "—"}{task.due_time ? `, ${task.due_time}` : ""}
                  </span>
                </div>
                {extInfo.lastExtendedByName && (
                  <div className="text-[11px] text-muted text-right">By {extInfo.lastExtendedByName}</div>
                )}
                {(() => {
                  const revLog = detail.audit.find(
                    (a) => a.action === "Due date extended" && a.new_display?.includes("Revised by")
                  );
                  return revLog ? (
                    <div className="mt-1.5 rounded-md border border-info-border bg-info-soft/55 px-2.5 py-1.5 text-[11.5px] font-medium text-info-text">
                      {revLog.new_display}
                      {revLog.reason ? <span className="block text-[11px] text-muted">Note: “{revLog.reason}”</span> : null}
                    </div>
                  ) : null;
                })()}
              </div>
            )}
            {detail.can_edit && !done && (
              <div className="mt-3 border-t border-border pt-3 space-y-2.5">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[13px] font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={extending}
                    onChange={(e) => {
                      const chk = e.target.checked;
                      setExtending(chk);
                      if (chk) setExtDate(minExtDue);
                      else { setExtDate(""); setExtReason(""); }
                    }}
                    className="h-4 w-4 rounded border-border accent-primary shrink-0"
                  />
                  <span>Extend due date</span>
                </label>
                {extending && (
                  <div className="rounded-lg border border-warning-border bg-warning-soft/35 p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">New extended start date</span>
                      <span className="font-medium text-foreground tabular-nums">{fmtDate(todayStr)} (Today)</span>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11.5px] font-medium text-subtle">
                        Extended due date <span className="text-danger-text">*</span>
                      </label>
                      <input type="date" className={fieldClass} min={minExtDue} value={extDate} onChange={(e) => setExtDate(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11.5px] font-medium text-subtle">Reason (optional)</label>
                      <input type="text" className={fieldClass} value={extReason} onChange={(e) => setExtReason(e.target.value)} placeholder="Why is the due date extending?" />
                    </div>
                    {previewAddedDays !== null && (
                      <p className="text-[11.5px] font-medium text-warning-text tabular-nums">
                        Will extend by +{previewAddedDays} {previewAddedDays === 1 ? "day" : "days"} vs original ({origCompare ? fmtDate(origCompare) : "today"})
                      </p>
                    )}
                    <div className="flex justify-end gap-2">
                      <AppButton type="button" size="sm" variant="ghost" disabled={extBusy} onClick={() => { setExtending(false); setExtDate(""); setExtReason(""); }}>Cancel</AppButton>
                      <AppButton
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={!extDate || extBusy}
                        onClick={async () => {
                          setExtBusy(true);
                          try {
                            const res = await extendLiaisonTaskDueDate(task.id, extDate, extReason);
                            if (!res.success) return void toast.error(res.error);
                            toast.success("Due date extended");
                            setExtending(false);
                            setExtDate("");
                            setExtReason("");
                            router.refresh();
                          } finally {
                            setExtBusy(false);
                          }
                        }}
                      >
                        {extBusy ? "Saving…" : "Extend date"}
                      </AppButton>
                    </div>
                  </div>
                )}
              </div>
            )}
          </FactCol>
          {(details.length > 0 || task.tags.length > 0 || task.description) && (
            <FactCol title="Details">
              {task.description && <p className="mb-3 whitespace-pre-wrap text-[13.5px] text-foreground">{task.description}</p>}
              <Facts rows={details} />
              {task.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {task.tags.map((t) => (
                    <span key={t} className="rounded-full bg-sunken px-2.5 py-0.5 text-[12px] text-subtle">{t}</span>
                  ))}
                </div>
              )}
            </FactCol>
          )}
          </div>
          <p className="border-t border-border bg-sunken/40 px-4 py-2 text-[12px] text-muted">Created {fmtDateTime(task.created_at)} · Updated {fmtDateTime(task.updated_at)}</p>
        </section>
          <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
            <form onSubmit={postComment} className="border-b border-border p-4">
              <label htmlFor="liaison-update" className="text-[15px] font-semibold text-heading">Post an update</label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
                <textarea
                  id="liaison-update"
                  className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[72px] flex-1 resize-none py-2`}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Met the AGM (Estates). File is with the competent authority; asked to come back Monday."
                />
                <AppButton type="submit" disabled={pending || !comment.trim()} className="sm:h-10">Post</AppButton>
              </div>
            </form>

            <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border px-2">
              {(
                [
                  ["activity", `Activity (${timeline.length})`],
                  ["checklist", `Checklist (${checklistDone}/${task.checklist.length})`],
                  ["audit", `Changes (${detail.audit.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`shrink-0 border-b-2 px-3 py-3 text-[13.5px] font-medium ${tab === key ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="p-4">
              {tab === "activity" &&
                (timeline.length ? (
                  <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-border">
                    {timeline.map((e) => (
                      <li key={e.id} className="relative flex gap-3">
                        {e.kind === "comment" ? (
                          <span className="relative z-[1]"><Avatar name={e.who} size={28} /></span>
                        ) : (
                          <span className="relative z-[1] mt-1.5 flex h-[28px] w-[28px] shrink-0 items-start justify-center"><span className="mt-1 h-2.5 w-2.5 rounded-full border-2 border-surface bg-muted ring-1 ring-border" /></span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] text-subtle">
                            <span className="font-semibold text-foreground">{e.who}</span>
                            {e.kind === "change" ? ` ${e.text}` : " posted an update"}
                            <span className="text-muted"> · {fmtDateTime(e.at)}</span>
                          </p>
                          {e.kind === "comment" ? (
                            <p className="mt-1 whitespace-pre-wrap rounded-lg bg-sunken px-3 py-2 text-[14px] text-foreground">{e.text}</p>
                          ) : (
                            e.sub && <p className="mt-0.5 text-[12.5px] text-muted">{e.sub}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <EmptyState compact title="No activity yet" description="Post what happened at each visit or call, so anyone can pick this up." />
                ))}

              {tab === "checklist" &&
                (task.checklist.length ? (
                  <ul className="space-y-1.5">
                    {task.checklist.map((c, i) => (
                      <li key={i}>
                        <label className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5 text-[14px] hover:bg-surface-hover">
                          <input type="checkbox" className="h-4 w-4 accent-primary" checked={c.done} disabled={!detail.can_edit || pending} onChange={() => run(() => toggleLiaisonChecklistItem(task.id, i), c.done ? "Item unticked" : "Item ticked")} />
                          <span className={c.done ? "text-muted line-through" : ""}>{c.text}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState compact title="No checklist" description="Add items when you edit the task." />
                ))}

              {tab === "audit" && <AuditTable rows={detail.audit} />}
            </div>
          </div>
        </div>

      </div>

      {(detail.can_edit || detail.can_delete) && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-border bg-surface p-3 lg:hidden"
          style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}
        >
          {detail.can_edit && (
            <Link href={`/liaison/tasks/${task.id}/edit`} className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-border-active text-[14px] font-semibold">
              <Pencil className="h-4 w-4" /> Edit
            </Link>
          )}
          {detail.can_edit && next && (
            <AppButton className="h-11 flex-1" onClick={() => changeStatus(next.status)} isLoading={pending}>{next.label}</AppButton>
          )}
          {detail.can_edit && done && (
            <AppButton className="h-11 flex-1" variant="secondary" onClick={() => changeStatus("In progress")} disabled={pending}>Reopen</AppButton>
          )}
          {!detail.can_edit && detail.can_delete && (
            <AppButton className="h-11 flex-1" variant="secondary" onClick={remove} disabled={pending}>Delete</AppButton>
          )}
          {detail.can_edit && detail.can_delete && (
            <AppButton size="icon" variant="outline" className="h-11 w-11 shrink-0 text-danger-text" aria-label="Delete task" onClick={remove} disabled={pending}>
              <Trash2 className="h-4 w-4" />
            </AppButton>
          )}
        </div>
      )}
    </div>
  );
}

/** One column of the task facts panel: a small heading over its rows. */
function FactCol({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <h2 className="mb-2.5 text-[14px] font-semibold text-heading">{title}</h2>
      {children}
    </div>
  );
}

function PeopleList({ rows }: { rows: [string, string | undefined][] }) {
  return (
    <dl className="space-y-2">
      {rows.map(([role, names]) => {
        const list = names && names !== "—" ? names.split(", ") : [];
        return (
          <div key={role} className="flex items-start justify-between gap-3 text-[13px]">
            <dt className="shrink-0 pt-0.5 text-muted">{role}</dt>
            <dd className="flex min-w-0 flex-wrap justify-end gap-x-3 gap-y-1 text-right text-foreground">
              {list.length
                ? list.map((n) => (
                    <span key={n} className="inline-flex items-center gap-1.5">
                      <Avatar name={n} size={20} />
                      {n}
                    </span>
                  ))
                : <span className="text-muted">—</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="space-y-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 text-[13px]">
          <dt className="shrink-0 text-muted">{k}</dt>
          <dd className="min-w-0 text-right text-foreground">{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function AuditTable({ rows }: { rows: TaskDetail["audit"] }) {
  if (!rows.length) return <EmptyState compact title="No changes recorded" />;
  return (
    <>
      <p className="mb-3 text-[12.5px] text-muted">Every change to this task, newest first. Entries cannot be edited or removed.</p>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-border bg-sunken text-[12px] font-semibold text-subtle">
            <tr>
              <th className="px-3 py-2 font-semibold">When</th>
              <th className="px-3 py-2 font-semibold">Who</th>
              <th className="px-3 py-2 font-semibold">What</th>
              <th className="px-3 py-2 font-semibold">From</th>
              <th className="px-3 py-2 font-semibold">To</th>
              <th className="px-3 py-2 font-semibold">Reason</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border align-top last:border-0">
                <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-subtle">{fmtDateTime(r.created_at)}</td>
                <td className="py-2 pr-3">
                  <div className="font-medium text-foreground">{r.actor_name || "—"}</div>
                  <div className="text-[12px] text-muted">{[r.actor_role, r.actor_department_name].filter(Boolean).join(" · ")}</div>
                </td>
                <td className="py-2 pr-3">
                  <div className="text-foreground">{r.action}</div>
                  {r.field_label && r.field_label !== "Task" && <div className="text-[12px] text-muted">{r.field_label}</div>}
                </td>
                <td className="max-w-[180px] py-2 pr-3 text-subtle">{r.old_display || "—"}</td>
                <td className="max-w-[220px] py-2 pr-3 text-foreground">{r.new_display || "—"}</td>
                <td className="max-w-[200px] py-2 text-subtle">{r.reason || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ol className="space-y-2 md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="rounded-lg border border-border p-3 text-[13px]">
            <p className="font-medium text-foreground">
              {r.action}
              {r.field_label && r.field_label !== "Task" ? ` · ${r.field_label}` : ""}
            </p>
            {(r.old_display || r.new_display) && (
              <p className="mt-1 text-subtle">
                {r.old_display && r.old_display !== "—" ? `${r.old_display} → ` : ""}
                <span className="text-foreground">{r.new_display || "—"}</span>
              </p>
            )}
            {r.reason && <p className="mt-1 text-subtle">Reason: {r.reason}</p>}
            <p className="mt-1 text-[12px] text-muted">
              {r.actor_name || "—"} · {fmtDateTime(r.created_at)}
            </p>
          </li>
        ))}
      </ol>
    </>
  );
}
