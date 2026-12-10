"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowLeft, Pencil, Trash2, CheckCircle2, XCircle } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import {
  addLiaisonTaskComment,
  decideLiaisonTaskApproval,
  deleteLiaisonTask,
  setLiaisonTaskStatus,
  toggleLiaisonChecklistItem,
  type TaskDetail,
} from "@/lib/actions/liaison";
import { TASK_STATUSES } from "@/lib/liaison/constants";
import { Card, DueChip, StatusBadge, fieldClass, fmtDate, fmtDateTime } from "./bits";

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
  const [tab, setTab] = useState<"updates" | "checklist" | "audit">("updates");
  const [comment, setComment] = useState("");
  const [pending, start] = useTransition();
  const done = task.status === "Done";
  const checklistDone = task.checklist.filter((c) => c.done).length;
  const next = NEXT_STEP[task.status];
  const approvalBlocks = task.needs_approval && task.approval_status !== "Approved";

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const res = await fn();
      if (!res.success) toast.error(res.error || "That did not work. Try again.");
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
      return run(() => setLiaisonTaskStatus(task.id, status), "Task marked done");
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

  const facts: [string, React.ReactNode][] = [
    ["Owner", display.owner_id],
    ["Priority", task.priority],
    ["Due", <DueChip key="due" due={task.due_date} done={done} />],
    ["Project", display.project_id],
    ["Authority", display.authority_id],
  ];

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
      <div className="relative overflow-hidden rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary to-accent" aria-hidden />
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <Link href="/liaison/tasks" className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to tasks
          </Link>
          <span>·</span>
          <span className="tabular-nums">T-{task.task_no}</span>
          <span>·</span>
          <span>{task.task_type}</span>
        </div>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold leading-tight text-heading sm:text-[24px]">{task.title}</h1>
            <div className="mt-2 flex flex-wrap gap-2">
              <StatusBadge status={task.status} />
              {task.needs_approval && (
                <AppBadge variant={task.approval_status === "Approved" ? "success" : task.approval_status === "Rejected" ? "danger" : "warning"}>
                  {task.approval_status === "Approved" ? "Approved" : task.approval_status === "Rejected" ? "Approval rejected" : "Waiting for approval"}
                </AppBadge>
              )}
            </div>
          </div>
          <div className="hidden shrink-0 flex-wrap items-center gap-2 lg:flex">
            {detail.can_edit && (
              <Link href={`/liaison/tasks/${task.id}/edit`} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-active bg-surface px-3 text-[13.5px] font-semibold hover:bg-surface-hover">
                <Pencil className="h-4 w-4" /> Edit
              </Link>
            )}
            {detail.can_delete && (
              <AppButton variant="ghost" onClick={remove} disabled={pending} leftIcon={<Trash2 className="h-4 w-4" />}>
                Delete
              </AppButton>
            )}
            {detail.can_edit && next && (
              <AppButton onClick={() => changeStatus(next.status)} isLoading={pending}>
                {next.label}
              </AppButton>
            )}
            {detail.can_edit && done && (
              <AppButton variant="secondary" onClick={() => changeStatus("In progress")} disabled={pending}>
                Reopen
              </AppButton>
            )}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-5">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[12px] text-muted">{k}</dt>
              <dd className="mt-0.5 truncate text-[13.5px] font-medium text-foreground">{v}</dd>
            </div>
          ))}
        </dl>
        {detail.can_edit && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-muted">Status</span>
            <div className="flex gap-1.5 overflow-x-auto">
              {TASK_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={pending || s === task.status}
                  onClick={() => changeStatus(s)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-[12.5px] ${s === task.status ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {detail.can_approve && task.needs_approval && task.approval_status === "Pending" && (
            <div className="flex flex-col gap-3 rounded-xl border border-warning-border bg-warning-soft p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13.5px] text-warning-text">This task needs your internal approval before it can be done.</p>
              <div className="flex gap-2">
                <AppButton variant="secondary" onClick={() => decide("Rejected")} leftIcon={<XCircle className="h-4 w-4" />} disabled={pending}>
                  Reject
                </AppButton>
                <AppButton onClick={() => decide("Approved")} leftIcon={<CheckCircle2 className="h-4 w-4" />} disabled={pending}>
                  Approve
                </AppButton>
              </div>
            </div>
          )}

          <form onSubmit={postComment} className="rounded-xl border border-border bg-surface p-4 shadow-sm">
            <label htmlFor="liaison-update" className="text-[15px] font-semibold text-heading">
              Post an update
            </label>
            <textarea
              id="liaison-update"
              className={`${fieldClass} mt-2 h-20 py-2`}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Met the AGM (Estates). File is with the competent authority; asked to come back Monday."
            />
            <div className="mt-2 flex justify-end">
              <AppButton type="submit" disabled={pending || !comment.trim()}>
                Post update
              </AppButton>
            </div>
          </form>

          <div className="rounded-xl border border-border bg-surface shadow-sm">
            <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border px-2">
              {(
                [
                  ["updates", `Updates (${detail.comments.length})`],
                  ["checklist", `Checklist (${checklistDone}/${task.checklist.length})`],
                  ["audit", `Audit log (${detail.audit.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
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
              {tab === "updates" &&
                (detail.comments.length ? (
                  <ol className="space-y-3">
                    {[...detail.comments].reverse().map((c) => (
                      <li key={c.id} className="rounded-lg bg-sunken px-3 py-2.5">
                        <p className="text-[12.5px] text-muted">
                          <span className="font-semibold text-foreground">{c.author_name}</span> · {fmtDateTime(c.created_at)}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-[14px] text-foreground">{c.body}</p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <EmptyState compact title="No updates yet" description="Post what happened at each visit or call, so anyone can pick this up." />
                ))}

              {tab === "checklist" &&
                (task.checklist.length ? (
                  <ul className="space-y-1.5">
                    {task.checklist.map((c, i) => (
                      <li key={i}>
                        <label className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5 text-[14px]">
                          <input type="checkbox" className="h-4 w-4" checked={c.done} disabled={!detail.can_edit || pending} onChange={() => run(() => toggleLiaisonChecklistItem(task.id, i), c.done ? "Item unticked" : "Item ticked")} />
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

        <aside className="space-y-4">
          <Card title="People">
            <Facts rows={[["Owner", display.owner_id], ["Co-owners", display.co_owner_ids], ["Reviewer", display.reviewer_id], ["Watchers", display.watcher_ids]]} />
          </Card>
          <Card title="Schedule">
            <Facts
              rows={[
                ["Start", fmtDate(task.start_date)],
                ["Due", `${fmtDate(task.due_date)}${task.due_time ? `, ${task.due_time}` : ""}`],
                ["Reminder", task.reminder],
                ["Repeat", task.repeat_rule],
                ["Estimated hours", task.estimated_hours != null ? String(task.estimated_hours) : "—"],
                ["Depends on", display.depends_on_task_id],
                ["Completed", task.completed_at ? fmtDateTime(task.completed_at) : "—"],
              ]}
            />
          </Card>
          <Card title="Liaison details">
            <Facts
              rows={[
                ["Sub-project", display.sub_project_id],
                ["Case", display.case_id],
                ["Stage", display.stage_id],
                ["Contact", display.contact_id],
                ["Location", display.location],
                ["Expected cost", display.expected_cost],
                ["Expected outcome", display.expected_outcome],
                ["Tags", display.tags],
                ["Documents", display.linked_documents],
                ["Created", fmtDateTime(task.created_at)],
              ]}
            />
            {task.case_id && (
              <Link href={`/liaison/cases/${task.case_id}`} className="mt-3 inline-block text-[13px] font-medium text-accent-soft-text hover:underline">
                Open case
              </Link>
            )}
          </Card>
          {task.description && (
            <Card title="Description">
              <p className="whitespace-pre-wrap text-[13.5px] text-foreground">{task.description}</p>
            </Card>
          )}
        </aside>
      </div>

      {(detail.can_edit || detail.can_delete) && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-border bg-surface p-3 lg:hidden">
          {detail.can_edit && (
            <Link href={`/liaison/tasks/${task.id}/edit`} className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-border-active text-[14px] font-semibold">
              <Pencil className="h-4 w-4" /> Edit
            </Link>
          )}
          {detail.can_edit && next && (
            <AppButton className="h-11 flex-1" onClick={() => changeStatus(next.status)} isLoading={pending}>
              {next.label}
            </AppButton>
          )}
          {detail.can_edit && done && (
            <AppButton className="h-11 flex-1" variant="secondary" onClick={() => changeStatus("In progress")} disabled={pending}>
              Reopen
            </AppButton>
          )}
          {!detail.can_edit && detail.can_delete && (
            <AppButton className="h-11 flex-1" variant="secondary" onClick={remove} disabled={pending}>
              Delete
            </AppButton>
          )}
        </div>
      )}
    </div>
  );
}

function Facts({ rows }: { rows: [string, string | undefined][] }) {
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
          <thead className="text-[12px] text-muted">
            <tr className="border-b border-border">
              <th className="py-2 pr-3 font-medium">When</th>
              <th className="py-2 pr-3 font-medium">Who</th>
              <th className="py-2 pr-3 font-medium">What</th>
              <th className="py-2 pr-3 font-medium">From</th>
              <th className="py-2 pr-3 font-medium">To</th>
              <th className="py-2 font-medium">Reason</th>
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
