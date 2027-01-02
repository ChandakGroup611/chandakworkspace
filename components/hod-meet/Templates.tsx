"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { Card, fieldClass, fmtDate } from "@/components/hod-meet/bits";
import { applyHodTemplate, deleteHodTemplate, getHodTemplateBody, saveHodProjectAsTemplate, type HodTemplate, type TplBody } from "@/lib/actions/hod-meet";
import { TemplateBuilder } from "@/components/hod-meet/TemplateBuilder";
import { Plus } from "lucide-react";
import type { HodGroup, HodPerson } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";

function UseForm({ t, projects, groups, people, onDone }: { t: HodTemplate; projects: { id: string; name: string }[]; groups: HodGroup[]; people: HodPerson[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<"new" | "existing">("new");
  const [name, setName] = useState("");
  const [group, setGroup] = useState("");
  const [project, setProject] = useState("");
  const [from, setFrom] = useState(todayIST());
  const [owner, setOwner] = useState("");
  return (
    <form
      className="mt-3 grid gap-2 border-t border-border pt-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await applyHodTemplate(t.id, {
            projectId: target === "existing" ? project : null,
            project: target === "new" ? { name, group_id: group || null, owner_id: owner, start_date: from } : undefined,
            start_date: from,
            owner_id: owner,
          });
          if (!r.success) return showActionError(r.error);
          toast.success(`${r.data.tasks} tasks added`);
          onDone();
          router.push(`/leadership-action-meeting/projects/${r.data.projectId}`);
        });
      }}
    >
      <div className="flex gap-3 text-[13.5px] sm:col-span-2" role="radiogroup" aria-label="Where the tasks go">
        <label className="inline-flex items-center gap-1.5"><input type="radio" checked={target === "new"} onChange={() => setTarget("new")} /> New project</label>
        <label className="inline-flex items-center gap-1.5"><input type="radio" checked={target === "existing"} onChange={() => setTarget("existing")} /> Add to a project</label>
      </div>
      {target === "new" ? (
        <>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="New project name" aria-label="New project name" className={fieldClass} />
          <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group" className={fieldClass}>
            <option value="">No group</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </>
      ) : (
        <select required value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project" className={`${fieldClass} sm:col-span-2`}>
          <option value="">Pick a project</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <label className="text-[12.5px] text-muted">
        Dates count from
        <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} className={`${fieldClass} mt-1`} />
      </label>
      <label className="text-[12.5px] text-muted">
        Owner of every task (hand them on later)
        <select required value={owner} onChange={(e) => setOwner(e.target.value)} className={`${fieldClass} mt-1`}>
          <option value="">Pick a person</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">{pending ? "Setting up…" : "Use template"}</button>
        <button type="button" onClick={onDone} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
      </div>
    </form>
  );
}

export function TemplateList({ templates, canEdit, projects, groups, people }: { templates: HodTemplate[]; canEdit: boolean; projects: { id: string; name: string }[]; groups: HodGroup[]; people: HodPerson[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // "new" = build one from scratch; a template id = change that one
  const [building, setBuilding] = useState<string | null>(null);
  const [initial, setInitial] = useState<{ name: string; description: string | null; body: TplBody } | undefined>(undefined);
  const edit = (id: string) =>
    start(async () => {
      const r = await getHodTemplateBody(id);
      if (!r.success) return showActionError(r.error);
      setInitial(r.data);
      setBuilding(id);
    });
  return (
    <div className="space-y-3">
      {canEdit && !building && (
        <button type="button" onClick={() => { setInitial(undefined); setBuilding("new"); }} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
          <Plus className="h-4 w-4" /> New template
        </button>
      )}
      {building && <TemplateBuilder key={building} id={building === "new" ? null : building} initial={building === "new" ? undefined : initial} onDone={() => setBuilding(null)} />}
      {templates.length === 0 && !building && <p className="text-[13.5px] text-muted">No templates yet. Build one with New template, or open a project and choose Save as template.</p>}
    <div className="grid gap-3 lg:grid-cols-2">
      {templates.map((t) => (
        <Card key={t.id} title={t.name}>
          {t.description && <p className="text-[13.5px] text-subtle">{t.description}</p>}
          <p className="mt-1 text-[12.5px] text-muted">{t.lists} task list{t.lists === 1 ? "" : "s"} · {t.task_count} task{t.task_count === 1 ? "" : "s"} · saved by {t.created_by_name || "—"} on {fmtDate(t.created_at.slice(0, 10))}</p>
          {canEdit && open !== t.id && (
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => setOpen(t.id)} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground sm:h-9">Use</button>
              <button type="button" disabled={pending} onClick={() => edit(t.id)} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Edit</button>
              <button
                type="button"
                disabled={pending}
                onClick={async () => {
                  if (!(await confirmAction(`Remove the template "${t.name}"? Projects made from it stay.`))) return;
                  start(async () => {
                    const r = await deleteHodTemplate(t.id);
                    if (!r.success) return showActionError(r.error);
                    router.refresh();
                  });
                }}
                className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9"
              >
                Remove
              </button>
            </div>
          )}
          {open === t.id && <UseForm t={t} projects={projects} groups={groups} people={people} onDone={() => setOpen(null)} />}
        </Card>
      ))}
    </div>
    </div>
  );
}

/** "Save as template" on a project page. */
export function SaveAsTemplateButton({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        const name = await promptAction({ title: "Save as template", label: "Template name", defaultValue: projectName, confirmLabel: "Save" });
        if (!name?.trim()) return;
        start(async () => {
          const r = await saveHodProjectAsTemplate(projectId, name, "");
          if (!r.success) return showActionError(r.error);
          toast.success("Template saved. Find it under Templates.");
        });
      }}
      className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9"
    >
      Save as template
    </button>
  );
}
