"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, Field, HodStatus, fieldClass, fmtDate, fmtDateTime } from "@/components/hod-meet/bits";
import {
  addHodProjectUpdate,
  deleteHodMilestone,
  deleteHodProjectUpdate,
  deleteHodTaskList,
  moveHodProjectToGroup,
  setHodProjectCompany,
  saveHodMilestone,
  setHodProjectArchived,
  updateHodTaskList,
} from "@/lib/actions/hod-meet";
import type { HodGroup, HodPerson } from "@/lib/hod-meet/constants";

const btn = "inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9";
const iconBtn = "inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground disabled:opacity-40";

/* Milestones ----------------------------------------------------------- */

export interface MilestoneRow {
  id: string;
  name: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  owner_id?: string | null;
  owner_name: string | null;
  lists: number;
  open: number;
  done: number;
}

export function MilestonesPanel({ projectId, milestones, people, canEdit }: { projectId: string; milestones: MilestoneRow[]; people: HodPerson[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<MilestoneRow | "new" | null>(null);
  const [form, setForm] = useState({ name: "", owner_id: "", start_date: "", end_date: "", status: "Active" as "Active" | "Completed" });

  const open = (m: MilestoneRow | "new") => {
    setEditing(m);
    setForm(
      m === "new"
        ? { name: "", owner_id: "", start_date: "", end_date: "", status: "Active" }
        : { name: m.name, owner_id: m.owner_id || "", start_date: m.start_date || "", end_date: m.end_date || "", status: m.status === "Completed" ? "Completed" : "Active" },
    );
  };
  const save = () =>
    start(async () => {
      let r = await saveHodMilestone(projectId, editing === "new" || !editing ? null : editing.id, form);
      if (!r.success) return showActionError(r.error);
      if (r.data.openTasks) {
        if (!(await confirmAction({ title: "Close with open tasks?", description: `${r.data.openTasks} task${r.data.openTasks === 1 ? " is" : "s are"} still open under this milestone.`, confirmLabel: "Close anyway" }))) return;
        r = await saveHodMilestone(projectId, editing === "new" || !editing ? null : editing.id, { ...form, confirm_open: true });
        if (!r.success) return showActionError(r.error);
      }
      toast.success(editing === "new" ? "Milestone added" : "Milestone saved");
      setEditing(null);
      router.refresh();
    });
  const toggle = (m: MilestoneRow) =>
    start(async () => {
      const input = { name: m.name, owner_id: m.owner_id, start_date: m.start_date, end_date: m.end_date, status: (m.status === "Completed" ? "Active" : "Completed") as "Active" | "Completed" };
      let r = await saveHodMilestone(projectId, m.id, input);
      if (!r.success) return showActionError(r.error);
      if (r.data.openTasks) {
        if (!(await confirmAction({ title: "Close with open tasks?", description: `${r.data.openTasks} task${r.data.openTasks === 1 ? " is" : "s are"} still open under "${m.name}".`, confirmLabel: "Close anyway" }))) return;
        r = await saveHodMilestone(projectId, m.id, { ...input, confirm_open: true });
        if (!r.success) return showActionError(r.error);
      }
      toast.success(m.status === "Completed" ? "Milestone reopened" : "Milestone completed");
      router.refresh();
    });
  const remove = async (m: MilestoneRow) => {
    if (!(await confirmAction({ title: "Delete milestone?", description: `"${m.name}" is removed. Its task lists and tasks stay in the project.`, confirmLabel: "Delete", tone: "danger" }))) return;
    start(async () => {
      const r = await deleteHodMilestone(projectId, m.id);
      if (!r.success) return showActionError(r.error);
      toast.success("Milestone deleted");
      router.refresh();
    });
  };

  return (
    <div className="space-y-3">
      {canEdit && !editing && (
        <button type="button" onClick={() => open("new")} className={btn}>Add milestone</button>
      )}
      {editing && (
        <Card title={editing === "new" ? "New milestone" : "Edit milestone"}>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Name" required className="md:col-span-2">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={fieldClass} placeholder="For example: Approvals" />
            </Field>
            <Field label="Owner">
              <select value={form.owner_id} onChange={(e) => setForm({ ...form, owner_id: e.target.value })} className={fieldClass}>
                <option value="">No owner</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Status">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "Active" | "Completed" })} className={fieldClass}>
                <option value="Active">Active</option>
                <option value="Completed">Completed</option>
              </select>
            </Field>
            <Field label="Start date"><input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className={fieldClass} /></Field>
            <Field label="End date"><input type="date" value={form.end_date} min={form.start_date || undefined} onChange={(e) => setForm({ ...form, end_date: e.target.value })} className={fieldClass} /></Field>
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className={btn}>Cancel</button>
            <button type="button" onClick={save} disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60 sm:h-9">
              {pending ? "Saving…" : "Save milestone"}
            </button>
          </div>
        </Card>
      )}
      {milestones.length === 0 ? (
        <p className="text-[13.5px] text-muted">No milestones yet. Use milestones for big stages such as Approvals, Design, Execution and Handover, then link task lists to them.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {milestones.map((m) => {
            const total = m.open + m.done;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="text-[14px] font-medium">{m.name}</p>
                  <p className="text-[12.5px] text-muted">
                    {m.owner_name || "No owner"} · {fmtDate(m.start_date)} to {fmtDate(m.end_date)} · {m.lists} task list{m.lists === 1 ? "" : "s"}
                  </p>
                </div>
                <span className="text-[12.5px] tabular-nums text-subtle">{total ? `${m.done} of ${total} tasks done` : "No tasks"}</span>
                <HodStatus status={m.status} />
                {canEdit && (
                  <span className="flex items-center gap-1">
                    <button type="button" disabled={pending} onClick={() => toggle(m)} className="h-9 rounded-md px-2 text-[12.5px] font-medium text-primary hover:bg-surface-hover">
                      {m.status === "Completed" ? "Reopen" : "Mark complete"}
                    </button>
                    <button type="button" aria-label={`Edit ${m.name}`} onClick={() => open(m)} className={iconBtn}><Pencil className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Delete ${m.name}`} disabled={pending} onClick={() => remove(m)} className={iconBtn}><Trash2 className="h-4 w-4" /></button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* Task list controls ----------------------------------------------------- */

export function TaskListControls({
  projectId,
  list,
  milestones,
  first,
  last,
  canDelete,
}: {
  projectId: string;
  list: { id: string; name: string; milestone_id: string | null };
  milestones: { id: string; name: string }[];
  first: boolean;
  last: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (patch: Parameters<typeof updateHodTaskList>[2], msg: string) =>
    start(async () => {
      const r = await updateHodTaskList(projectId, list.id, patch);
      if (!r.success) return showActionError(r.error);
      toast.success(msg);
      router.refresh();
    });
  return (
    <span className="flex flex-wrap items-center gap-1">
      {milestones.length > 0 && (
        <select
          aria-label={`Milestone for ${list.name}`}
          value={list.milestone_id || ""}
          disabled={pending}
          onChange={(e) => run({ milestone_id: e.target.value || null }, "Milestone linked")}
          className="h-9 max-w-[180px] rounded-md border border-border bg-surface px-2 text-[12.5px]"
        >
          <option value="">No milestone</option>
          {milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      )}
      <button type="button" aria-label={`Move ${list.name} up`} disabled={pending || first} onClick={() => run({ move: "up" }, "Moved up")} className={iconBtn}><ArrowUp className="h-4 w-4" /></button>
      <button type="button" aria-label={`Move ${list.name} down`} disabled={pending || last} onClick={() => run({ move: "down" }, "Moved down")} className={iconBtn}><ArrowDown className="h-4 w-4" /></button>
      <button
        type="button"
        aria-label={`Rename ${list.name}`}
        disabled={pending}
        onClick={async () => {
          const v = await promptAction({ title: "Rename task list", label: "Task list name", defaultValue: list.name, confirmLabel: "Save" });
          if (v) run({ name: v }, "Task list renamed");
        }}
        className={iconBtn}
      >
        <Pencil className="h-4 w-4" />
      </button>
      {canDelete && (
        <button
          type="button"
          aria-label={`Delete ${list.name}`}
          disabled={pending}
          onClick={async () => {
            if (!(await confirmAction({ title: "Delete task list?", description: `"${list.name}" is removed. Its tasks stay in the project with no task list.`, confirmLabel: "Delete", tone: "danger" }))) return;
            start(async () => {
              const r = await deleteHodTaskList(projectId, list.id);
              if (!r.success) return showActionError(r.error);
              toast.success("Task list deleted");
              router.refresh();
            });
          }}
          className={iconBtn}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </span>
  );
}

/* Feed ---------------------------------------------------------------------- */

export function FeedPanel({ projectId, feed, ready, canDeleteAny }: { projectId: string; feed: { id: string; author_name: string; body: string; created_at: string; mine: boolean }[]; ready: boolean; canDeleteAny: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  if (!ready) return <p className="text-[13.5px] text-muted">The project feed switches on with the next database update.</p>;
  return (
    <div className="space-y-3">
      <Card title="Post a project update">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder="Share progress, a decision or a blocker. Type @ and a name to alert someone."
          className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] sm:text-[13.5px] focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            disabled={pending || !text.trim()}
            onClick={() =>
              start(async () => {
                const r = await addHodProjectUpdate(projectId, text);
                if (!r.success) return showActionError(r.error);
                setText("");
                toast.success("Update posted");
                router.refresh();
              })
            }
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 sm:h-9"
          >
            {pending ? "Posting…" : "Post update"}
          </button>
        </div>
      </Card>
      {feed.length === 0 ? (
        <p className="text-[13.5px] text-muted">No project updates yet.</p>
      ) : (
        <ul className="space-y-2">
          {feed.map((f) => (
            <li key={f.id} className="rounded-xl border border-border bg-surface px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px]"><span className="font-semibold">{f.author_name}</span> <span className="text-muted">{fmtDateTime(f.created_at)}</span></p>
                {(f.mine || canDeleteAny) && (
                  <button
                    type="button"
                    aria-label="Delete update"
                    disabled={pending}
                    onClick={async () => {
                      if (!(await confirmAction({ title: "Delete this update?", confirmLabel: "Delete", tone: "danger" }))) return;
                      start(async () => {
                        const r = await deleteHodProjectUpdate(projectId, f.id);
                        if (!r.success) return showActionError(r.error);
                        router.refresh();
                      });
                    }}
                    className={iconBtn}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mt-1 whitespace-pre-line text-[13.5px]">{f.body}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* Archive and group ----------------------------------------------------------- */

export function ProjectMoreActions({ projectId, archived, groupId, groups, company }: { projectId: string; archived: boolean; groupId: string | null; groups: HodGroup[]; company?: { companyId: string | null; companies: { id: string; name: string }[] } | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <>
      <select
        aria-label="Move to group"
        value={groupId || ""}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            const r = await moveHodProjectToGroup(projectId, e.target.value || null);
            if (!r.success) return showActionError(r.error);
            toast.success("Project moved");
            router.refresh();
          })
        }
        className="h-10 max-w-[220px] rounded-md border border-border bg-surface px-2 text-[13.5px] sm:h-9"
      >
        <option value="">Not in a group</option>
        {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
      {company && (
        <select
          aria-label="Company (decides holidays)"
          title="The company's holidays decide this project's working days"
          value={company.companyId || ""}
          disabled={pending}
          onChange={(e) =>
            start(async () => {
              const r = await setHodProjectCompany(projectId, e.target.value || null);
              if (!r.success) return showActionError(r.error);
              toast.success("Company saved");
              router.refresh();
            })
          }
          className="h-10 max-w-[220px] rounded-md border border-border bg-surface px-2 text-[13.5px] sm:h-9"
        >
          <option value="">No company (no holidays)</option>
          {company.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          if (!archived && !(await confirmAction({ title: "Archive this project?", description: "It is marked Completed and leaves the home page and the project list. You can unarchive it later.", confirmLabel: "Archive" }))) return;
          start(async () => {
            const r = await setHodProjectArchived(projectId, !archived);
            if (!r.success) return showActionError(r.error);
            toast.success(archived ? "Project unarchived" : "Project archived");
            router.refresh();
          });
        }}
        className={btn}
      >
        {archived ? "Unarchive" : "Archive"}
      </button>
    </>
  );
}
