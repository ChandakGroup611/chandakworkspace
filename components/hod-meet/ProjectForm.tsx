"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Field, fieldClass } from "@/components/hod-meet/bits";
import { saveHodProject, type HodProjectInput } from "@/lib/actions/hod-meet";
import { MILESTONE_CLOSE_RULES, PROGRESS_METHODS, PROJECT_STATUSES, type HodGroup, type HodPerson } from "@/lib/hod-meet/constants";

export function ProjectForm({ id, initial, groups, people, stages = [] }: { id: string | null; initial: HodProjectInput; groups: HodGroup[]; people: HodPerson[]; stages?: string[] }) {
  const router = useRouter();
  const [v, setV] = useState<HodProjectInput>(initial);
  const [pending, start] = useTransition();
  const set = <K extends keyof HodProjectInput>(k: K, val: HodProjectInput[K]) => setV((x) => ({ ...x, [k]: val }));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.name.trim()) return toast.error("Write the project name.");
    start(async () => {
      const r = await saveHodProject(id, v);
      if (!r.success) return showActionError(r.error);
      toast.success(id ? "Project saved" : "Project added");
      router.push(`/leadership-action-meeting/projects/${r.data.id}`);
      router.refresh();
    });
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <section className="rounded-lg border border-border bg-surface p-4 sm:p-5">
        <h2 className="mb-3 border-b border-border pb-2 text-[14px] font-semibold text-heading">Basic information</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Project name" required className="md:col-span-2">
            <input value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={200} className={fieldClass} />
          </Field>
          {!id && (
            <Field label="Project code" hint="Leave empty for the next CG- number.">
              <input value={v.code || ""} onChange={(e) => set("code", e.target.value)} maxLength={20} className={fieldClass} />
            </Field>
          )}
          <Field label="Group">
            <select value={v.group_id || ""} onChange={(e) => set("group_id", e.target.value || null)} className={fieldClass}>
              <option value="">Not in a group</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select value={v.status || "Active"} onChange={(e) => set("status", e.target.value)} className={fieldClass}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Owner" hint="Gets the escalation when tasks stay overdue.">
            <select value={v.owner_id || ""} onChange={(e) => set("owner_id", e.target.value || null)} className={fieldClass}>
              <option value="">No owner</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
              {v.owner_id && !people.some((p) => p.id === v.owner_id) && <option value={v.owner_id}>Current owner</option>}
            </select>
          </Field>
          <Field label="Start date">
            <input type="date" value={v.start_date || ""} onChange={(e) => set("start_date", e.target.value || null)} className={fieldClass} />
          </Field>
          <Field label="End date">
            <input type="date" value={v.end_date || ""} min={v.start_date || undefined} onChange={(e) => set("end_date", e.target.value || null)} className={fieldClass} />
          </Field>
          <Field label="Stage" hint="Where the project is, kept apart from its group.">
            <select value={v.stage || ""} onChange={(e) => set("stage", e.target.value || null)} className={fieldClass}>
              <option value="">No stage</option>
              {[...stages, ...(v.stage && !stages.includes(v.stage) ? [v.stage] : [])].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Progress counts">
            <select value={v.progress_method || "count"} onChange={(e) => set("progress_method", e.target.value)} className={fieldClass}>
              {PROGRESS_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Closing a milestone with open tasks">
            <select value={v.milestone_close_rule || "warn"} onChange={(e) => set("milestone_close_rule", e.target.value)} className={fieldClass}>
              {MILESTONE_CLOSE_RULES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Description" className="md:col-span-2">
            <textarea value={v.description || ""} onChange={(e) => set("description", e.target.value)} rows={3} className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] sm:text-[13.5px] focus:outline-none focus:ring-2 focus:ring-primary/30" />
          </Field>
        </div>
      </section>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => router.back()} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-4 text-[14px] font-medium hover:bg-surface-hover sm:h-9">Cancel</button>
        <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-5 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60 sm:h-9">{id ? "Save" : "Add project"}</button>
      </div>
    </form>
  );
}
