"use client";

import { useHodLists, withCurrent } from "@/components/hod-meet/ListsContext";
import React, { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { Field, fieldClass } from "@/components/hod-meet/bits";
import { createHodTask, getHodLookups, listHodMainTasks, listHodTeams, updateHodTask, type HodLookups } from "@/lib/actions/hod-meet";
import { cleanTags, durationDays } from "@/lib/hod-meet/constants";
import { addDaysYYYYMMDD } from "@/lib/utils/date-utils";

export interface TaskFormValues {
  project_id: string;
  tasklist_id: string;
  parent_task_id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  owner_id: string;
  helper_ids: string[];
  start_date: string;
  due_date: string;
  /** The first due date, kept when the date was moved (Zoho's Due date beside its Updated due date). */
  original_due_date?: string | null;
  weight?: number;
  tags?: string[];
  completion_pct?: number | null;
  follow_up?: boolean;
  team_id?: string | null;
}

/** Full-page form for a new task or editing one (owner picker reads only people with Leadership Action Meeting access to the project). */
export function TaskForm({ mode, taskId, initial, projects, parentLabel, place }: { mode: "new" | "edit"; taskId?: string; initial: TaskFormValues; projects: HodLookups["projects"]; parentLabel?: string | null; place?: { near: string; where: "above" | "below" } | null }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES, reasonStatuses: REASON_STATUSES = [] } = useHodLists();
  const router = useRouter();
  const [v, setV] = useState<TaskFormValues>(initial);
  const [lookups, setLookups] = useState<Pick<HodLookups, "people" | "tasklists">>({ people: [], tasklists: [] });
  const [dueReason, setDueReason] = useState("");
  const [pending, start] = useTransition();
  // New task asks only for the essentials; the rest sits behind More options (owner, 31 Dec 2026)
  const [more, setMore] = useState(false);
  const short = mode === "new" && !more;
  const set = <K extends keyof TaskFormValues>(k: K, val: TaskFormValues[K]) => setV((x) => ({ ...x, [k]: val }));
  // a slip: a set date moved to another date (setting a first date or clearing it needs no reason)
  const dueChanged = mode === "edit" && !!initial.due_date && !!v.due_date && v.due_date !== initial.due_date;
  const firstDue = initial.original_due_date && initial.original_due_date !== initial.due_date ? initial.original_due_date : null;
  const dueLabel = firstDue || dueChanged ? "Updated due date" : "Due date";
  const [tagText, setTagText] = useState((initial.tags || []).join(", "));
  const [mains, setMains] = useState<{ id: string; code: string; title: string }[]>([]);
  const duration = durationDays(v.start_date, v.due_date);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    listHodTeams().then((r) => r.success && r.data.ready && setTeams(r.data.teams.map((t) => ({ id: t.id, name: t.name }))));
  }, []);
  useEffect(() => {
    if (mode !== "edit" || !v.project_id) return;
    let live = true;
    listHodMainTasks(v.project_id).then((r) => live && r.success && setMains(r.data.filter((m) => m.id !== taskId)));
    return () => {
      live = false;
    };
  }, [mode, v.project_id, taskId]);

  useEffect(() => {
    if (!v.project_id) return;
    let live = true;
    getHodLookups(v.project_id).then((r) => {
      if (live && r.success) setLookups({ people: r.data.people, tasklists: r.data.tasklists });
    });
    return () => {
      live = false;
    };
  }, [v.project_id]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const addMore = mode === "new" && (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "more";
    if (!v.project_id) return toast.error("Pick a project.");
    if (!v.title.trim()) return toast.error("Write the task title.");
    if (!v.owner_id) return toast.error("Pick an owner.");
    if (dueChanged && !dueReason.trim()) return toast.error("Write the reason for the new due date.");
    start(async () => {
      const input = {
        project_id: v.project_id,
        tasklist_id: v.tasklist_id || null,
        parent_task_id: v.parent_task_id || null,
        title: v.title,
        description: v.description,
        priority: v.priority,
        owner_id: v.owner_id,
        helper_ids: v.helper_ids,
        start_date: v.start_date || null,
        due_date: v.due_date || null,
        weight: v.weight ?? 1,
        tags: cleanTags(tagText),
        completion_pct: v.completion_pct ?? null,
        follow_up: !!v.follow_up,
        team_id: v.team_id || null,
      };
      if (mode === "new") {
        const r = await createHodTask({ ...input, status: v.status, place: place || null });
        if (!r.success) return showActionError(r.error);
        toast.success(`Task ${r.data.code} added`);
        if (addMore) {
          // Add more: keep the project, task list and main task, clear the rest for the next task
          setV({ ...initial, project_id: v.project_id, tasklist_id: v.tasklist_id, parent_task_id: v.parent_task_id });
          setTagText("");
          document.getElementById("hod-task-title")?.focus();
          return;
        }
        // Add: back to the list it was opened from
        if (window.history.length > 1) router.back();
        else router.push("/leadership-action-meeting/tasks");
        router.refresh();
      } else {
        const patch = { ...input, status: REASON_STATUSES.includes(v.status) ? undefined : v.status, due_reason: dueChanged ? dueReason : null };
        const base = { ...initial, tasklist_id: initial.tasklist_id || null, start_date: initial.start_date || null, due_date: initial.due_date || null };
        let r = await updateHodTask(taskId!, { ...patch, base });
        if (!r.success) return showActionError(r.error);
        if (r.data.conflicts.length) {
          const list = r.data.conflicts.map((c) => `${c.label}: they saved "${c.theirs}", you have "${c.yours}"`).join("\n");
          const keepMine = await confirmAction({ title: "Someone else changed this task", description: `While you were editing:\n${list}\n\nKeep your values, or reload to see theirs?`, confirmLabel: "Keep mine", cancelLabel: "Reload theirs" });
          if (!keepMine) {
            router.refresh();
            router.push(`/leadership-action-meeting/tasks/${taskId}`);
            return;
          }
          r = await updateHodTask(taskId!, { ...patch, base, force: true });
          if (!r.success) return showActionError(r.error);
        }
        toast.success("Task saved");
        router.push(`/leadership-action-meeting/tasks/${taskId}`);
        router.refresh();
      }
    });
  };

  const peopleOptions = lookups.people;
  return (
    <form onSubmit={save} className="space-y-4">
      <div className={short ? "rounded-lg border border-border bg-surface p-4 sm:p-5 space-y-4" : "space-y-4"}>
      <section className={short ? "" : "rounded-lg border border-border bg-surface p-4 sm:p-5"}>
        {!short && <h2 className="mb-3 border-b border-border pb-2 text-[14px] font-semibold tracking-[-0.01em] text-heading">Basic information</h2>}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Project" required>
            <select value={v.project_id} disabled={mode === "edit" || !!v.parent_task_id} onChange={(e) => setV((x) => ({ ...x, project_id: e.target.value, tasklist_id: "", owner_id: "", helper_ids: [] }))} className={fieldClass}>
              <option value="">Pick a project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
              ))}
            </select>
          </Field>
          {!short && <Field label="Task list">
            <select value={v.tasklist_id} onChange={(e) => set("tasklist_id", e.target.value)} className={fieldClass} disabled={!v.project_id}>
              <option value="">No task list</option>
              {lookups.tasklists.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </Field>}
          {mode === "edit" ? (
            <Field label="Sub-task of" className="md:col-span-2" hint="Pick a main task to make this a sub-task, or None to make it a main task.">
              <select value={v.parent_task_id} onChange={(e) => set("parent_task_id", e.target.value)} className={fieldClass}>
                <option value="">None (main task)</option>
                {v.parent_task_id && !mains.some((m) => m.id === v.parent_task_id) && <option value={v.parent_task_id}>{parentLabel || "Current main task"}</option>}
                {mains.map((m) => <option key={m.id} value={m.id}>{m.code} {m.title}</option>)}
              </select>
            </Field>
          ) : (
            parentLabel && (
              <Field label="Sub-task of" className="md:col-span-2">
                <input value={parentLabel} disabled className={fieldClass} />
              </Field>
            )
          )}
          <Field label="Title" required className="md:col-span-2">
            <input id="hod-task-title" value={v.title} onChange={(e) => set("title", e.target.value)} maxLength={300} className={fieldClass} autoFocus={mode === "new"} />
          </Field>
          {!short && <Field label="Tags" className="md:col-span-2" hint="Separate with commas, e.g. RERA, MOEF. Up to 10.">
            <input value={tagText} onChange={(e) => setTagText(e.target.value)} maxLength={330} className={fieldClass} placeholder="Add tags" />
          </Field>}
          <Field label="Description" className="md:col-span-2">
            <textarea value={v.description} onChange={(e) => set("description", e.target.value)} rows={4} className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] sm:text-[13.5px] focus:outline-none focus:ring-2 focus:ring-primary/30" />
          </Field>
        </div>
      </section>

      <section className={short ? "" : "rounded-lg border border-border bg-surface p-4 sm:p-5"}>
        {!short && <h2 className="mb-3 border-b border-border pb-2 text-[14px] font-semibold tracking-[-0.01em] text-heading">People</h2>}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Owner" required hint="The first owner. Shown first in lists.">
            <select value={v.owner_id} onChange={(e) => setV((x) => ({ ...x, owner_id: e.target.value, helper_ids: x.helper_ids.filter((h) => h !== e.target.value) }))} className={fieldClass} disabled={!v.project_id}>
              <option value="">Pick the owner</option>
              {peopleOptions.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
              {v.owner_id && !peopleOptions.some((p) => p.id === v.owner_id) && <option value={v.owner_id}>Current owner</option>}
            </select>
          </Field>
          {!short && <Field label="Other owners" hint="Owners too, as in Zoho: same rights and the same reminders.">
            <div className="max-h-44 overflow-y-auto rounded-md border border-border p-2">
              {peopleOptions.filter((p) => p.id !== v.owner_id).length === 0 ? (
                <span className="text-[12.5px] text-muted">{v.project_id ? "No one else has access to this project." : "Pick a project first."}</span>
              ) : (
                peopleOptions
                  .filter((p) => p.id !== v.owner_id)
                  .map((p) => (
                    <label key={p.id} className="flex min-h-9 items-center gap-2 text-[13.5px]">
                      <input
                        type="checkbox"
                        checked={v.helper_ids.includes(p.id)}
                        onChange={(e) => set("helper_ids", e.target.checked ? [...v.helper_ids, p.id] : v.helper_ids.filter((h) => h !== p.id))}
                      />
                      {p.name}
                    </label>
                  ))
              )}
            </div>
          </Field>}
          {!short && teams.length > 0 && (
            <Field label="Team" hint="The team this task belongs to. Shows in the team filter.">
              <select value={v.team_id || ""} onChange={(e) => set("team_id", e.target.value || null)} className={fieldClass}>
                <option value="">No team</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                {v.team_id && !teams.some((t) => t.id === v.team_id) && <option value={v.team_id}>Current team</option>}
              </select>
            </Field>
          )}
        </div>
      </section>

      <section className={short ? "" : "rounded-lg border border-border bg-surface p-4 sm:p-5"}>
        {!short && <h2 className="mb-3 border-b border-border pb-2 text-[14px] font-semibold tracking-[-0.01em] text-heading">Schedule and status</h2>}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          {!short && <Field label="Start date">
            <input type="date" value={v.start_date} onChange={(e) => set("start_date", e.target.value)} className={fieldClass} />
          </Field>}
          {firstDue && (
            <Field label="Due date" hint="The first date. It stays as it was when the date is moved.">
              <input type="date" value={firstDue} readOnly disabled className={fieldClass} />
            </Field>
          )}
          <Field label={dueLabel} hint={mode === "new" ? "Optional, as in Zoho." : undefined}>
            <input type="date" value={v.due_date} min={v.start_date || undefined} onChange={(e) => set("due_date", e.target.value)} className={fieldClass} />
          </Field>
          {!short && (
            <>
          <Field label="Duration (calendar days)" hint="Start to due, both days counted. Changing it moves the due date. The task page shows working days.">
            <input
              type="number"
              min={1}
              max={3650}
              disabled={!v.start_date}
              value={duration ?? ""}
              placeholder={v.start_date ? "" : "Set a start date"}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (v.start_date && n >= 1) set("due_date", addDaysYYYYMMDD(v.start_date, n - 1) || v.due_date);
              }}
              className={fieldClass}
            />
          </Field>
          <Field label="Completion %" hint="Optional. Leave empty to use the checklist and sub-tasks.">
            <input type="number" min={0} max={100} value={v.completion_pct ?? ""} onChange={(e) => set("completion_pct", e.target.value === "" ? null : Math.max(0, Math.min(100, Number(e.target.value))))} className={fieldClass} />
          </Field>
          <Field label="Weight" hint="Counts when the project measures progress by weight. 1 is normal.">
            <input type="number" min={0} max={100} value={v.weight ?? 1} onChange={(e) => set("weight", Number(e.target.value))} className={fieldClass} />
          </Field>
          <Field label="Priority">
            <select value={v.priority} onChange={(e) => set("priority", e.target.value)} className={fieldClass}>
              {withCurrent(PRIORITIES, initial.priority).map((p) => (
                <option key={p} value={p}>{p === "None" ? "No priority" : p}</option>
              ))}
            </select>
          </Field>
          <Field label="Status" hint={mode === "edit" ? "On hold and Cancelled are set from the task, with a reason." : undefined}>
            <select value={v.status} onChange={(e) => set("status", e.target.value)} className={fieldClass}>
              {withCurrent(TASK_STATUSES, initial.status).filter((s) => !REASON_STATUSES.includes(s) || s === initial.status).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </Field>
          <label className="flex min-h-10 items-center gap-2 self-end text-[13.5px]">
            <input type="checkbox" checked={!!v.follow_up} onChange={(e) => set("follow_up", e.target.checked)} /> Follow-up required
          </label>
            </>
          )}
          {dueChanged && (
            <Field label="Reason for Extend Due Date" required className="md:col-span-4">
              <input value={dueReason} onChange={(e) => setDueReason(e.target.value)} className={fieldClass} placeholder="Why is the due date extending?" />
            </Field>
          )}
        </div>
      </section>

      </div>

      {mode === "new" && (
        <button type="button" onClick={() => setMore((x) => !x)} aria-expanded={more} className="inline-flex min-h-10 items-center text-[14px] font-semibold text-primary hover:underline">
          {more ? "Fewer options" : "More options: task list, start date, priority, status, tags and more"}
        </button>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => router.back()} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-4 text-[14px] font-medium hover:bg-surface-hover sm:h-9">Cancel</button>
        {mode === "new" && (
          <button type="submit" name="next" value="more" disabled={pending} className="inline-flex h-10 items-center rounded-md border border-primary bg-surface px-4 text-[14px] font-semibold text-primary hover:bg-surface-hover disabled:opacity-60 sm:h-9">
            Add more
          </button>
        )}
        <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-5 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60 sm:h-9">
          {mode === "new" ? "Add" : "Save"}
        </button>
      </div>
    </form>
  );
}
