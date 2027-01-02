"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { Card, Field, fieldClass } from "@/components/hod-meet/bits";
import { deleteHodTeam, saveHodTeam, type HodTeam } from "@/lib/actions/hod-meet";
import type { HodPerson } from "@/lib/hod-meet/constants";

type Draft = { id?: string; name: string; lead_id: string; member_ids: string[]; project_ids: string[] };

function TeamForm({ initial, people, projects, onDone }: { initial: Draft; people: HodPerson[]; projects: { id: string; name: string }[]; onDone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const toggle = (k: "member_ids" | "project_ids", id: string) => setV((x) => ({ ...x, [k]: x[k].includes(id) ? x[k].filter((y) => y !== id) : [...x[k], id] }));
  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveHodTeam(v.id || null, { name: v.name, lead_id: v.lead_id || null, member_ids: v.member_ids, project_ids: v.project_ids });
          if (!r.success) return showActionError(r.error);
          toast.success("Team saved");
          onDone();
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Team name" required>
          <input required maxLength={80} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className={fieldClass} />
        </Field>
        <Field label="Team lead">
          <select value={v.lead_id} onChange={(e) => setV({ ...v, lead_id: e.target.value })} className={fieldClass}>
            <option value="">No lead</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1 text-[12.5px] font-medium text-subtle">Members ({v.member_ids.length})</legend>
        <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-border p-2 sm:grid-cols-2 lg:grid-cols-3">
          {people.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-[13.5px]">
              <input type="checkbox" checked={v.member_ids.includes(p.id)} onChange={() => toggle("member_ids", p.id)} /> {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-[12.5px] font-medium text-subtle">Projects the team works on ({v.project_ids.length})</legend>
        <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border border-border p-2 sm:grid-cols-2">
          {projects.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-[13.5px]">
              <input type="checkbox" checked={v.project_ids.includes(p.id)} onChange={() => toggle("project_ids", p.id)} /> {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Save team</button>
        <button type="button" onClick={onDone} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
      </div>
    </form>
  );
}

export function TeamsList({ teams, canEdit, people, projects }: { teams: HodTeam[]; canEdit: boolean; people: HodPerson[]; projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [pending, start] = useTransition();
  const pname = new Map(projects.map((p) => [p.id, p.name]));
  return (
    <div className="space-y-3">
      {canEdit && !edit && <button type="button" onClick={() => setEdit({ name: "", lead_id: "", member_ids: [], project_ids: [] })} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground sm:h-9">Add team</button>}
      {edit && <TeamForm key={edit.id || "new"} initial={edit} people={people} projects={projects} onDone={() => setEdit(null)} />}
      {teams.length === 0 && !edit ? (
        <p className="text-[13px] text-muted">No teams yet. A team groups people, such as the liaison team, so you can filter tasks and workload by it.</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {teams.map((t) => (
            <Card key={t.id} title={t.name}>
              <p className="text-[13px] text-subtle">Lead: {t.lead_name || "—"} · {t.member_ids.length} member{t.member_ids.length === 1 ? "" : "s"}</p>
              {t.member_names.length > 0 && <p className="mt-1 text-[13px]">{t.member_names.join(", ")}</p>}
              {t.project_ids.length > 0 && <p className="mt-1 text-[12.5px] text-muted">Projects: {t.project_ids.map((x) => pname.get(x)).filter(Boolean).join(", ")}</p>}
              <p className="mt-2 text-[13px]">
                <Link href={`/leadership-action-meeting/tasks?team=${t.id}`} className="text-primary hover:underline">{t.open} open task{t.open === 1 ? "" : "s"}</Link>
                {t.overdue > 0 && <span className="text-danger-text"> · {t.overdue} overdue</span>}
              </p>
              {canEdit && (
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setEdit({ id: t.id, name: t.name, lead_id: t.lead_id || "", member_ids: t.member_ids, project_ids: t.project_ids })} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Edit</button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={async () => {
                      if (!(await confirmAction(`Remove the team "${t.name}"? Its people and tasks stay.`))) return;
                      start(async () => {
                        const r = await deleteHodTeam(t.id);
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
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
