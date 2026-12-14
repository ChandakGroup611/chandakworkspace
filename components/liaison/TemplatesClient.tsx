"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState, InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { archiveLiaisonTemplate, saveLiaisonTemplate, type TemplateDetail } from "@/lib/actions/liaison";
import { RISK_LEVELS } from "@/lib/liaison/constants";
import { Field, fieldClass } from "./bits";

type Opt = { id: string; name: string };
/** key stays with a stage when it is moved, so "depends on" follows the stage, not its position. */
type StageDraft = { key: string; name: string; responsible_party: string; authority_id: string; default_days: string; start_offset_days: string; unscheduled: boolean; is_milestone: boolean; needs_approval: boolean; default_owner_id: string; depends_on: string[] };
type DocDraft = { name: string; party: string; stage_seq: string };
type RiskDraft = { risk: string; mitigation: string; impact: string };
type Draft = { name: string; description: string; liaison_type_id: string; is_active: boolean; stages: StageDraft[]; documents: DocDraft[]; risks: RiskDraft[] };

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
let keySeed = 0;
const newKey = () => `n${Date.now().toString(36)}${(keySeed++).toString(36)}`;
const blankStage = (): StageDraft => ({ key: newKey(), name: "", responsible_party: "", authority_id: "", default_days: "1", start_offset_days: "", unscheduled: false, is_milestone: false, needs_approval: false, default_owner_id: "", depends_on: [] });

function toDraft(t: TemplateDetail | null): Draft {
  if (!t) return { name: "", description: "", liaison_type_id: "", is_active: true, stages: [blankStage()], documents: [], risks: [] };
  return {
    name: t.name,
    description: s(t.description),
    liaison_type_id: s(t.liaison_type_id),
    is_active: t.is_active,
    stages: t.stages.map((x) => ({
      key: `s${x.seq}`,
      name: x.name,
      responsible_party: s(x.responsible_party),
      authority_id: s(x.authority_id),
      default_days: s(x.default_days),
      start_offset_days: s(x.start_offset_days),
      unscheduled: Boolean(x.unscheduled),
      is_milestone: Boolean(x.is_milestone),
      needs_approval: Boolean(x.needs_approval),
      default_owner_id: s(x.default_owner_id),
      depends_on: (x.depends_on_seqs || []).map((d) => `s${d}`),
    })),
    documents: t.documents.map((x) => ({ name: x.name, party: s(x.party), stage_seq: s(x.stage_seq) })),
    risks: t.risks.map((x) => ({ risk: x.risk, mitigation: s(x.mitigation), impact: s(x.impact) || "Medium" })),
  };
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

function TemplateEditor({ template, types, authorities, people, onClose }: { template: TemplateDetail | null; types: Opt[]; authorities: Opt[]; people: Opt[]; onClose: () => void }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(() => toDraft(template));
  const [tab, setTab] = useState<"stages" | "documents" | "risks">("stages");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const setStage = (i: number, patch: Partial<StageDraft>) => setD((p) => ({ ...p, stages: p.stages.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));
  const setDoc = (i: number, patch: Partial<DocDraft>) => setD((p) => ({ ...p, documents: p.documents.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));
  const setRisk = (i: number, patch: Partial<RiskDraft>) => setD((p) => ({ ...p, risks: p.risks.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));

  function save() {
    setError(null);
    start(async () => {
      const res = await saveLiaisonTemplate(
        {
          name: d.name,
          description: d.description,
          liaison_type_id: d.liaison_type_id || null,
          is_active: d.is_active,
          stages: d.stages.map(({ key: _key, depends_on, ...x }, i) => ({
            ...x,
            authority_id: x.authority_id || null,
            default_owner_id: x.default_owner_id || null,
            default_days: Number(x.default_days),
            start_offset_days: x.start_offset_days === "" ? null : Number(x.start_offset_days),
            // Positions from 1; a stage that was moved below this one no longer counts.
            depends_on_seqs: depends_on.map((k) => d.stages.findIndex((y) => y.key === k) + 1).filter((n) => n > 0 && n < i + 1),
          })),
          documents: d.documents.map((x) => ({ ...x, stage_seq: x.stage_seq ? Number(x.stage_seq) : null })),
          risks: d.risks,
        },
        template?.id
      );
      if (!res.success) return setError(res.error);
      toast.success(template ? "Template saved" : "Template added");
      onClose();
      router.refresh();
    });
  }

  const tabs = [
    ["stages", `Stages (${d.stages.length})`],
    ["documents", `Documents (${d.documents.length})`],
    ["risks", `Risks (${d.risks.length})`],
  ] as const;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{template ? "Edit template" : "New template"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
          {template && template.cases_using > 0 && (
            <p className="text-[12.5px] text-muted">{template.cases_using} case{template.cases_using > 1 ? "s use" : " uses"} this template. Changes apply to new cases only.</p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required>
              <input className={fieldClass} value={d.name} onChange={(e) => setD((p) => ({ ...p, name: e.target.value }))} placeholder="MTNL premises on leave and licence" />
            </Field>
            <Field label="Liaison type">
              <select className={fieldClass} value={d.liaison_type_id} onChange={(e) => setD((p) => ({ ...p, liaison_type_id: e.target.value }))}>
                <option value="">Any type</option>
                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Description" className="sm:col-span-2">
              <input className={fieldClass} value={d.description} onChange={(e) => setD((p) => ({ ...p, description: e.target.value }))} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13.5px]">
            <input type="checkbox" className="h-4 w-4" checked={d.is_active} onChange={(e) => setD((p) => ({ ...p, is_active: e.target.checked }))} /> Offer this template on new cases
          </label>

          <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border">
            {tabs.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-[44px] shrink-0 border-b-2 px-3 text-[13.5px] ${tab === k ? "border-primary font-semibold text-foreground" : "border-transparent text-muted hover:text-foreground"}`}>
                {label}
              </button>
            ))}
          </div>

          {tab === "stages" && (
            <div className="space-y-2">
              <p className="text-[12.5px] text-muted">
                Start day counts calendar days from the case start, so stages can run in parallel. Leave it empty to start after the previous stage, or after the stages it depends on. Days are working days. Unscheduled stages get no dates.
              </p>
              {d.stages.map((x, i) => (
                <div key={x.key} className="rounded-lg border border-border p-3">
                  <div className="flex items-start gap-2">
                    <span className="mt-2 w-6 shrink-0 text-[13px] font-semibold tabular-nums text-muted">{i + 1}</span>
                    <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-6">
                      <input aria-label={`Stage ${i + 1} name`} className={`${fieldClass} sm:col-span-3`} value={x.name} onChange={(e) => setStage(i, { name: e.target.value })} placeholder="Stage name" />
                      <input aria-label={`Stage ${i + 1} responsibility`} className={`${fieldClass} sm:col-span-2`} value={x.responsible_party} onChange={(e) => setStage(i, { responsible_party: e.target.value })} placeholder="Responsibility" />
                      <select aria-label={`Stage ${i + 1} authority`} className={fieldClass} value={x.authority_id} onChange={(e) => setStage(i, { authority_id: e.target.value })}>
                        <option value="">No authority</option>
                        {authorities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                      <label className="flex items-center gap-2 text-[12.5px] text-muted sm:col-span-2">
                        Days
                        <input type="number" min={1} max={365} inputMode="numeric" className={`${fieldClass} w-20`} value={x.default_days} onChange={(e) => setStage(i, { default_days: e.target.value })} />
                      </label>
                      <label className="flex items-center gap-2 text-[12.5px] text-muted sm:col-span-2">
                        Start day
                        <input type="number" min={0} inputMode="numeric" className={`${fieldClass} w-20`} value={x.start_offset_days} disabled={x.unscheduled} onChange={(e) => setStage(i, { start_offset_days: e.target.value })} placeholder="After" />
                      </label>
                      <select aria-label={`Stage ${i + 1} owner`} className={`${fieldClass} sm:col-span-2`} value={x.default_owner_id} onChange={(e) => setStage(i, { default_owner_id: e.target.value })}>
                        <option value="">No default owner</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      {i > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted sm:col-span-4">
                          <span>Depends on</span>
                          {d.stages.slice(0, i).map((o, k) => (
                            <label key={o.key} className="flex items-center gap-1.5 text-foreground" title={o.name}>
                              <input
                                type="checkbox"
                                className="h-4 w-4"
                                checked={x.depends_on.includes(o.key)}
                                onChange={(e) => setStage(i, { depends_on: e.target.checked ? [...x.depends_on, o.key] : x.depends_on.filter((y) => y !== o.key) })}
                              />
                              {k + 1}
                            </label>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-3 text-[12.5px] sm:col-span-2">
                        <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={x.unscheduled} onChange={(e) => setStage(i, { unscheduled: e.target.checked })} /> Unscheduled</label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={x.is_milestone} onChange={(e) => setStage(i, { is_milestone: e.target.checked })} /> Milestone</label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={x.needs_approval} onChange={(e) => setStage(i, { needs_approval: e.target.checked })} /> Approval</label>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col">
                      <AppButton size="icon" variant="ghost" aria-label={`Move stage ${i + 1} up`} disabled={i === 0} onClick={() => setD((p) => ({ ...p, stages: move(p.stages, i, -1) }))}><ArrowUp className="h-4 w-4" /></AppButton>
                      <AppButton size="icon" variant="ghost" aria-label={`Move stage ${i + 1} down`} disabled={i === d.stages.length - 1} onClick={() => setD((p) => ({ ...p, stages: move(p.stages, i, 1) }))}><ArrowDown className="h-4 w-4" /></AppButton>
                      <AppButton size="icon" variant="ghost" aria-label={`Remove stage ${i + 1}`} disabled={d.stages.length === 1} onClick={() => setD((p) => ({ ...p, stages: p.stages.filter((_, k) => k !== i) }))}><Trash2 className="h-4 w-4" /></AppButton>
                    </div>
                  </div>
                </div>
              ))}
              <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setD((p) => ({ ...p, stages: [...p.stages, blankStage()] }))}>Add stage</AppButton>
            </div>
          )}

          {tab === "documents" && (
            <div className="space-y-2">
              <p className="text-[12.5px] text-muted">Copied to each new case as its documents checklist, needed by the start of the stage you pick.</p>
              {d.documents.map((x, i) => (
                <div key={i} className="flex items-start gap-2 rounded-lg border border-border p-2">
                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-6">
                    <input aria-label={`Document ${i + 1}`} className={`${fieldClass} sm:col-span-3`} value={x.name} onChange={(e) => setDoc(i, { name: e.target.value })} placeholder="Society NOC" />
                    <input aria-label={`Document ${i + 1} from`} className={`${fieldClass} sm:col-span-1`} value={x.party} onChange={(e) => setDoc(i, { party: e.target.value })} placeholder="From" />
                    <select aria-label={`Document ${i + 1} stage`} className={`${fieldClass} sm:col-span-2`} value={x.stage_seq} onChange={(e) => setDoc(i, { stage_seq: e.target.value })}>
                      <option value="">Whole case</option>
                      {d.stages.map((st, k) => <option key={k} value={k + 1}>{k + 1}. {st.name || "Unnamed stage"}</option>)}
                    </select>
                  </div>
                  <AppButton size="icon" variant="ghost" aria-label={`Remove document ${i + 1}`} onClick={() => setD((p) => ({ ...p, documents: p.documents.filter((_, k) => k !== i) }))}><Trash2 className="h-4 w-4" /></AppButton>
                </div>
              ))}
              <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setD((p) => ({ ...p, documents: [...p.documents, { name: "", party: "", stage_seq: "" }] }))}>Add document</AppButton>
            </div>
          )}

          {tab === "risks" && (
            <div className="space-y-2">
              <p className="text-[12.5px] text-muted">Copied to each new case as its risk log.</p>
              {d.risks.map((x, i) => (
                <div key={i} className="flex items-start gap-2 rounded-lg border border-border p-2">
                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-6">
                    <input aria-label={`Risk ${i + 1}`} className={`${fieldClass} sm:col-span-3`} value={x.risk} onChange={(e) => setRisk(i, { risk: e.target.value })} placeholder="MTNL insists on a tender" />
                    <select aria-label={`Risk ${i + 1} impact`} className={fieldClass} value={x.impact} onChange={(e) => setRisk(i, { impact: e.target.value })}>
                      {RISK_LEVELS.map((r) => <option key={r}>{r}</option>)}
                    </select>
                    <input aria-label={`Risk ${i + 1} mitigation`} className={`${fieldClass} sm:col-span-2`} value={x.mitigation} onChange={(e) => setRisk(i, { mitigation: e.target.value })} placeholder="What we do about it" />
                  </div>
                  <AppButton size="icon" variant="ghost" aria-label={`Remove risk ${i + 1}`} onClick={() => setD((p) => ({ ...p, risks: p.risks.filter((_, k) => k !== i) }))}><Trash2 className="h-4 w-4" /></AppButton>
                </div>
              ))}
              <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setD((p) => ({ ...p, risks: [...p.risks, { risk: "", mitigation: "", impact: "Medium" }] }))}>Add risk</AppButton>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <AppButton variant="secondary" onClick={onClose}>Cancel</AppButton>
          <AppButton onClick={save} isLoading={pending}>{template ? "Save" : "Add template"}</AppButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TemplatesClient({ templates, canEdit, canArchive, types, authorities, people = [] }: { templates: TemplateDetail[]; canEdit: boolean; canArchive: boolean; types: Opt[]; authorities: Opt[]; people?: Opt[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<TemplateDetail | "new" | null>(null);
  const [pending, start] = useTransition();
  const typeName = new Map(types.map((t) => [t.id, t.name]));

  async function archive(t: TemplateDetail) {
    const ok = await confirmAction({ title: `Archive "${t.name}"?`, description: t.cases_using ? `It is no longer offered on new cases. The ${t.cases_using} case${t.cases_using > 1 ? "s" : ""} using it keep their stages.` : "It is no longer offered on new cases.", tone: "danger", confirmLabel: "Archive" });
    if (!ok) return;
    start(async () => {
      const res = await archiveLiaisonTemplate(t.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Template archived");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="flex justify-end">
          <AppButton leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>New template</AppButton>
        </div>
      )}
      {!templates.length ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No templates yet" description={canEdit ? "Add the stages an approval usually goes through, so new cases are planned for you." : "Ask your liaison admin to add one."} />
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {templates.map((t) => {
            const days = t.stages.reduce((n, x) => n + (x.unscheduled ? 0 : Number(x.default_days) || 0), 0);
            return (
              <li key={t.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-heading">{t.name}</p>
                    <p className="text-[12.5px] text-muted">
                      {[t.liaison_type_id ? typeName.get(t.liaison_type_id) : "Any type", t.is_active ? null : "Not offered"].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {canEdit && <AppButton size="icon" variant="ghost" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}><Pencil className="h-4 w-4" /></AppButton>}
                    {canArchive && <AppButton size="icon" variant="ghost" aria-label={`Archive ${t.name}`} disabled={pending} onClick={() => archive(t)}><Trash2 className="h-4 w-4" /></AppButton>}
                  </div>
                </div>
                {t.description ? <p className="text-[13px] text-subtle">{t.description}</p> : null}
                <p className="text-[13px] text-foreground">
                  {t.stages.length} {t.stages.length === 1 ? "stage" : "stages"} · {t.documents.length} {t.documents.length === 1 ? "document" : "documents"} · {t.risks.length} {t.risks.length === 1 ? "risk" : "risks"} · about {days} working days of stage work
                </p>
                <ol className="list-decimal space-y-0.5 pl-5 text-[12.5px] text-subtle">
                  {t.stages.slice(0, 5).map((x) => <li key={x.seq}>{x.name}</li>)}
                  {t.stages.length > 5 && <li className="list-none text-muted">and {t.stages.length - 5} more</li>}
                </ol>
                <p className="text-[12px] text-muted">{t.cases_using ? `Used by ${t.cases_using} case${t.cases_using > 1 ? "s" : ""}` : "Not used yet"}</p>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <TemplateEditor template={editing === "new" ? null : editing} types={types} authorities={authorities} people={people} onClose={() => setEditing(null)} />}
    </div>
  );
}
