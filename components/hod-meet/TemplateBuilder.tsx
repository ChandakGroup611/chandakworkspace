"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Plus, Trash2 } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { useHodLists } from "@/components/hod-meet/ListsContext";
import { Field, fieldClass } from "@/components/hod-meet/bits";
import { saveHodTemplate, type TplBody, type TplTask } from "@/lib/actions/hod-meet";

const blankTask = (): TplTask => ({ title: "", description: null, priority: "None", start: 0, due: 7, checklist: [], subtasks: [] });
const small = "h-10 rounded-md border border-border bg-surface px-2 text-[16px] sm:h-9 sm:text-[13.5px]";

/**
 * Build a template from scratch, or change one. Dates are day numbers from the project start (day 0),
 * so the same template works for any start date. Sub-tasks saved from a project are kept as they are.
 */
export function TemplateBuilder({ id, initial, onDone }: { id: string | null; initial?: { name: string; description: string | null; body: TplBody }; onDone: () => void }) {
  const router = useRouter();
  const { priorities } = useHodLists();
  const [pending, start] = useTransition();
  const [name, setName] = useState(initial?.name || "");
  const [description, setDescription] = useState(initial?.description || "");
  const [lists, setLists] = useState<TplBody["lists"]>(initial?.body.lists?.length ? initial.body.lists : [{ name: "General", tasks: [blankTask()] }]);
  const [milestones, setMilestones] = useState<TplBody["milestones"]>(initial?.body.milestones || []);

  const setList = (i: number, next: TplBody["lists"][number]) => setLists(lists.map((l, k) => (k === i ? next : l)));
  const setTask = (li: number, ti: number, patch: Partial<TplTask>) => setList(li, { ...lists[li], tasks: lists[li].tasks.map((t, k) => (k === ti ? { ...t, ...patch } : t)) });
  const total = lists.reduce((n, l) => n + l.tasks.filter((t) => t.title.trim()).length, 0);

  const save = () =>
    start(async () => {
      const r = await saveHodTemplate(id, { name, description, body: { lists, milestones } });
      if (!r.success) return showActionError(r.error);
      toast.success(id ? "Template saved" : "Template created");
      onDone();
      router.refresh();
    });

  return (
    <section className="space-y-4 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-heading">{id ? "Edit template" : "New template"}</h2>
        <span className="text-[13px] text-muted">{total} task{total === 1 ? "" : "s"}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Field label="Template name" required>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Residential SRA approvals" className={fieldClass} />
        </Field>
        <Field label="What it is for">
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="Optional" className={fieldClass} />
        </Field>
      </div>
      <p className="text-[12.5px] text-muted">Days count from the project start. Day 0 is the start date, day 30 is a month later.</p>

      {lists.map((l, li) => (
        <div key={li} className="rounded-lg border border-border">
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-hover/40 px-3 py-2">
            <input value={l.name} onChange={(e) => setList(li, { ...l, name: e.target.value })} aria-label="Task list name" placeholder="Task list name" className={`${small} min-w-[200px] flex-1 font-semibold`} />
            <button type="button" onClick={() => setLists(lists.filter((_, k) => k !== li))} aria-label={`Remove task list ${l.name || li + 1}`} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-danger-text">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <div className="hidden grid-cols-[minmax(0,1fr)_130px_90px_90px_36px] gap-2 px-3 pt-2 text-[12px] text-muted md:grid">
            <span>Task</span><span>Priority</span><span>Starts day</span><span>Due day</span><span />
          </div>
          <ul className="space-y-2 p-3">
            {l.tasks.map((t, ti) => (
              <li key={ti} className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_130px_90px_90px_36px]">
                <input value={t.title} onChange={(e) => setTask(li, ti, { title: e.target.value })} aria-label="Task title" placeholder="Task title" maxLength={300} className={`${small} col-span-2 md:col-span-1`} />
                <select value={t.priority} onChange={(e) => setTask(li, ti, { priority: e.target.value })} aria-label="Priority" className={small}>
                  {(priorities.includes(t.priority) ? priorities : [t.priority, ...priorities]).map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <input type="number" value={t.start ?? ""} onChange={(e) => setTask(li, ti, { start: e.target.value === "" ? null : Number(e.target.value) })} aria-label="Starts on day" className={small} />
                <input type="number" value={t.due} onChange={(e) => setTask(li, ti, { due: Number(e.target.value) || 0 })} aria-label="Due on day" className={small} />
                <button type="button" onClick={() => setList(li, { ...l, tasks: l.tasks.filter((_, k) => k !== ti) })} aria-label={`Remove ${t.title || "task"}`} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-danger-text">
                  <Trash2 className="h-4 w-4" />
                </button>
                {t.subtasks.length > 0 && <span className="col-span-2 text-[12px] text-muted md:col-span-5">{t.subtasks.length} sub-task{t.subtasks.length === 1 ? "" : "s"} kept from the project</span>}
              </li>
            ))}
          </ul>
          <div className="px-3 pb-3">
            <button type="button" onClick={() => setList(li, { ...l, tasks: [...l.tasks, blankTask()] })} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-primary hover:bg-surface-hover">
              <Plus className="h-4 w-4" /> Add task
            </button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => setLists([...lists, { name: "", tasks: [blankTask()] }])} className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
        <Plus className="h-4 w-4" /> Add task list
      </button>

      <div className="rounded-lg border border-border">
        <div className="border-b border-border bg-surface-hover/40 px-3 py-2 text-[13.5px] font-semibold">Milestones</div>
        <ul className="space-y-2 p-3">
          {milestones.length === 0 && <li className="text-[13px] text-muted">No milestones.</li>}
          {milestones.map((m, mi) => (
            <li key={mi} className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_90px_90px_36px]">
              <input value={m.name} onChange={(e) => setMilestones(milestones.map((x, k) => (k === mi ? { ...x, name: e.target.value } : x)))} aria-label="Milestone name" placeholder="Milestone name" className={`${small} col-span-2 md:col-span-1`} />
              <input type="number" value={m.start ?? ""} onChange={(e) => setMilestones(milestones.map((x, k) => (k === mi ? { ...x, start: e.target.value === "" ? null : Number(e.target.value) } : x)))} aria-label="Starts on day" placeholder="Start" className={small} />
              <input type="number" value={m.end ?? ""} onChange={(e) => setMilestones(milestones.map((x, k) => (k === mi ? { ...x, end: e.target.value === "" ? null : Number(e.target.value) } : x)))} aria-label="Ends on day" placeholder="End" className={small} />
              <button type="button" onClick={() => setMilestones(milestones.filter((_, k) => k !== mi))} aria-label={`Remove ${m.name || "milestone"}`} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-danger-text">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="px-3 pb-3">
          <button type="button" onClick={() => setMilestones([...milestones, { name: "", start: null, end: 30 }])} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-primary hover:bg-surface-hover">
            <Plus className="h-4 w-4" /> Add milestone
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={pending || !name.trim() || total === 0} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 sm:h-9">
          {pending ? "Saving…" : id ? "Save template" : "Create template"}
        </button>
        <button type="button" onClick={onDone} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
      </div>
    </section>
  );
}
