"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronUp, Copy, Diamond, Plus, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { saveLiaisonTemplate, type TemplateDetail } from "@/lib/actions/liaison";
import { RISK_LEVELS } from "@/lib/liaison/constants";
import { Field, fieldClass } from "./bits";

type Opt = { id: string; name: string };

/** key stays with a row when it is moved, so "depends on" and document stages follow the stage, not its position. */
type StageDraft = {
  key: string;
  name: string;
  responsible_party: string;
  authority_id: string;
  default_days: string;
  start_offset_days: string;
  unscheduled: boolean;
  is_milestone: boolean;
  needs_approval: boolean;
  default_owner_id: string;
  default_approver_id: string;
  depends_on: string[];
};
type DocDraft = { key: string; name: string; party: string; stage_key: string };
type RiskDraft = { key: string; risk: string; mitigation: string; impact: string };
type Draft = { name: string; description: string; liaison_type_id: string; is_active: boolean; stages: StageDraft[]; documents: DocDraft[]; risks: RiskDraft[] };

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
let keySeed = 0;
const newKey = () => `n${Date.now().toString(36)}${(keySeed++).toString(36)}`;
const blankStage = (): StageDraft => ({ key: newKey(), name: "", responsible_party: "", authority_id: "", default_days: "1", start_offset_days: "", unscheduled: false, is_milestone: false, needs_approval: false, default_owner_id: "", default_approver_id: "", depends_on: [] });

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
      default_approver_id: s(x.default_approver_id),
      depends_on: (x.depends_on_seqs || []).map((d) => `s${d}`),
    })),
    documents: t.documents.map((x) => ({ key: newKey(), name: x.name, party: s(x.party), stage_key: x.stage_seq ? `s${x.stage_seq}` : "" })),
    risks: t.risks.map((x) => ({ key: newKey(), risk: x.risk, mitigation: s(x.mitigation), impact: s(x.impact) || "Medium" })),
  };
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

const SECTIONS = [
  { id: "details", label: "Details" },
  { id: "stages", label: "Stages" },
  { id: "documents", label: "Documents" },
  { id: "risks", label: "Risks" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${checked ? "border-primary/40 bg-primary/[0.04]" : "border-border"}`}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-foreground">{label}</span>
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** The process template form, as a full page: details, stages, documents and risks, with a summary alongside. */
export function TemplateEditorPage({ template, types, authorities, people }: { template: TemplateDetail | null; types: Opt[]; authorities: Opt[]; people: Opt[] }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(() => toDraft(template));
  const [section, setSection] = useState<SectionId>(template ? "stages" : "details");
  const [open, setOpen] = useState<string | null>(() => (template ? null : d.stages[0]?.key ?? null));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Empty required fields turn red once Save has been tried.
  const [tried, setTried] = useState(false);
  const bad = (empty: boolean) => (tried && empty ? `${fieldClass.replace("border-border", "border-danger")} ring-1 ring-danger/30` : fieldClass);
  const badDays = (v: string) => {
    const n = Number(v);
    return !Number.isInteger(n) || n < 1 || n > 365;
  };

  const setStage = (key: string, patch: Partial<StageDraft>) => setD((p) => ({ ...p, stages: p.stages.map((x) => (x.key === key ? { ...x, ...patch } : x)) }));
  const setDoc = (key: string, patch: Partial<DocDraft>) => setD((p) => ({ ...p, documents: p.documents.map((x) => (x.key === key ? { ...x, ...patch } : x)) }));
  const setRisk = (key: string, patch: Partial<RiskDraft>) => setD((p) => ({ ...p, risks: p.risks.map((x) => (x.key === key ? { ...x, ...patch } : x)) }));
  const posOf = (key: string) => d.stages.findIndex((x) => x.key === key) + 1;
  const personName = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const authorityName = useMemo(() => new Map(authorities.map((a) => [a.id, a.name])), [authorities]);

  const summary = useMemo(() => {
    const scheduled = d.stages.filter((x) => !x.unscheduled);
    return {
      stages: d.stages.length,
      days: scheduled.reduce((n, x) => n + (Number(x.default_days) || 0), 0),
      milestones: d.stages.filter((x) => x.is_milestone).length,
      approvals: d.stages.filter((x) => x.needs_approval).length,
      owners: d.stages.filter((x) => x.default_owner_id).length,
      linked: d.stages.filter((x) => x.depends_on.length).length,
    };
  }, [d.stages]);

  function problems(): { section: SectionId; message: string; key?: string }[] {
    const out: { section: SectionId; message: string; key?: string }[] = [];
    if (!d.name.trim()) out.push({ section: "details", message: "Add a name for the route." });
    if (!d.stages.some((x) => x.name.trim())) out.push({ section: "stages", message: "Add at least one stage." });
    d.stages.forEach((x, i) => {
      const n = Number(x.default_days);
      if (!x.name.trim()) out.push({ section: "stages", key: x.key, message: `Stage ${i + 1}: add a stage name, or remove the stage.` });
      else if (!Number.isInteger(n) || n < 1 || n > 365) out.push({ section: "stages", key: x.key, message: `Stage ${i + 1}: days must be a whole number from 1 to 365.` });
    });
    d.documents.forEach((x, i) => {
      if (!x.name.trim()) out.push({ section: "documents", message: `Document ${i + 1}: add a name, or remove the row.` });
    });
    d.risks.forEach((x, i) => {
      if (!x.risk.trim()) out.push({ section: "risks", message: `Risk ${i + 1}: describe the risk, or remove the row.` });
    });
    return out;
  }
  const problemSections = new Set(problems().map((p) => p.section));

  async function save() {
    setError(null);
    setTried(true);
    const first = problems()[0];
    if (first) {
      setSection(first.section);
      if (first.key) setOpen(first.key);
      return setError(first.message);
    }
    setSaving(true);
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
          default_approver_id: x.needs_approval ? x.default_approver_id || null : null,
          default_days: Number(x.default_days),
          start_offset_days: x.start_offset_days === "" ? null : Number(x.start_offset_days),
          // Positions from 1; a stage that was moved below this one no longer counts.
          depends_on_seqs: depends_on.map((k) => posOf(k)).filter((n) => n > 0 && n < i + 1),
        })),
        documents: d.documents.map((x) => ({ name: x.name, party: x.party, stage_seq: x.stage_key ? posOf(x.stage_key) || null : null })),
        risks: d.risks.map((x) => ({ risk: x.risk, mitigation: x.mitigation, impact: x.impact })),
      },
      template?.id
    );
    setSaving(false);
    if (!res.success) return setError(res.error);
    toast.success(template ? "Saved route updated" : "Saved route added");
    router.push("/liaison/masters/templates");
    router.refresh();
  }

  function addStage() {
    const st = blankStage();
    setD((p) => ({ ...p, stages: [...p.stages, st] }));
    setOpen(st.key);
  }
  function copyStage(key: string) {
    const src = d.stages.find((x) => x.key === key);
    if (!src) return;
    const st = { ...src, key: newKey(), name: `${src.name} (copy)` };
    setD((p) => {
      const i = p.stages.findIndex((x) => x.key === key);
      const out = [...p.stages];
      out.splice(i + 1, 0, st);
      return { ...p, stages: out };
    });
    setOpen(st.key);
  }
  function removeStage(key: string) {
    setD((p) => ({
      ...p,
      stages: p.stages.filter((x) => x.key !== key).map((x) => ({ ...x, depends_on: x.depends_on.filter((k) => k !== key) })),
      documents: p.documents.map((x) => (x.stage_key === key ? { ...x, stage_key: "" } : x)),
    }));
  }

  const counts: Record<SectionId, number | null> = { details: null, stages: d.stages.length, documents: d.documents.length, risks: d.risks.length };

  return (
    <div className="pb-24 lg:pb-0">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <div role="tablist" aria-label="Saved route sections" className="flex gap-1 overflow-x-auto border-b border-border px-2 sm:px-3">
            {SECTIONS.map((sec, i) => {
              const active = sec.id === section;
              const bad = problemSections.has(sec.id) && error;
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSection(sec.id)}
                  className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-[13.5px] font-medium ${active ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
                >
                  <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] tabular-nums ${active ? "bg-primary text-primary-foreground" : bad ? "bg-danger-soft text-danger-text" : "bg-sunken text-subtle"}`}>{i + 1}</span>
                  {sec.label}
                  {counts[sec.id] !== null && <span className="text-[12px] tabular-nums text-muted">({counts[sec.id]})</span>}
                </button>
              );
            })}
          </div>

          <div className="space-y-4 p-4 sm:p-5">
            {error && <InlineAlert tone="danger">{error}</InlineAlert>}
            <p className="text-[12px] text-muted">
              Fields marked <span className="text-danger-text">*</span> are required.
            </p>
            {template && template.cases_using > 0 && (
              <p className="text-[12.5px] text-muted">
                {template.cases_using} case{template.cases_using > 1 ? "s use" : " uses"} this template. Changes apply to new cases only.
              </p>
            )}

            {section === "details" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Route name" required className="sm:col-span-2">
                  <input className={bad(!d.name.trim())} aria-invalid={tried && !d.name.trim()} value={d.name} onChange={(e) => setD((p) => ({ ...p, name: e.target.value }))} placeholder="NOC documents" />
                </Field>
                <Field label="Liaison type" hint="New milestones of this type are offered this route.">
                  <select className={fieldClass} value={d.liaison_type_id} onChange={(e) => setD((p) => ({ ...p, liaison_type_id: e.target.value }))}>
                    <option value="">Any type</option>
                    {types.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-subtle">Availability</span>
                  <Toggle checked={d.is_active} onChange={(v) => setD((p) => ({ ...p, is_active: v }))} label="Offer on new milestones" hint="Untick to stop offering it without archiving it." />
                </div>
                <Field label="Description" className="sm:col-span-2">
                  <textarea className={`${fieldClass} h-24 resize-none py-2`} value={d.description} onChange={(e) => setD((p) => ({ ...p, description: e.target.value }))} placeholder="What this approval covers and the route it takes" />
                </Field>
              </div>
            )}

            {section === "stages" && (
              <div className="space-y-2.5">
                <p className="text-[12.5px] text-muted">Select a stage to edit it. Days are working days.</p>
                <ol className="space-y-2.5">
                  {d.stages.map((x, i) => {
                    const isOpen = open === x.key;
                    const owner = x.default_owner_id ? personName.get(x.default_owner_id) : null;
                    const deps = x.depends_on.map((k) => posOf(k)).filter((n) => n > 0 && n < i + 1).sort((a, b) => a - b);
                    const when = x.unscheduled ? "No fixed date" : x.start_offset_days !== "" ? `Starts day ${x.start_offset_days}` : deps.length ? `After stage ${deps.join(", ")}` : i === 0 ? "Starts with the milestone" : "After the previous stage";
                    return (
                      <li key={x.key} className={`rounded-xl border ${tried && (!x.name.trim() || badDays(x.default_days)) ? "border-danger" : isOpen ? "border-primary/40 shadow-sm" : "border-border"} bg-surface`}>
                        <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
                          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${x.is_milestone ? "bg-accent-soft text-accent-soft-text" : "bg-sunken text-subtle"}`}>{i + 1}</span>
                          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(isOpen ? null : x.key)} aria-expanded={isOpen}>
                            <span className="block truncate text-[14px] font-semibold text-foreground">{x.name || <span className="font-normal text-muted">Unnamed stage</span>}</span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] text-muted">
                              <span className="inline-flex items-center gap-1">
                                <UserRound className="h-3.5 w-3.5" aria-hidden />
                                {owner || "No owner"}
                              </span>
                              <span>{x.unscheduled ? "Unscheduled" : `${x.default_days || "—"} ${x.default_days === "1" ? "day" : "days"}`}</span>
                              <span>{when}</span>
                              {x.is_milestone && (
                                <span className="inline-flex items-center gap-1 text-accent-soft-text">
                                  <Diamond className="h-3.5 w-3.5" aria-hidden /> Milestone
                                </span>
                              )}
                              {x.needs_approval && (
                                <span className="inline-flex items-center gap-1 text-warning-text">
                                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {x.default_approver_id ? personName.get(x.default_approver_id) || "Approval" : "Approval"}
                                </span>
                              )}
                            </span>
                          </button>
                          <span className="flex shrink-0 items-center gap-0.5">
                            <AppButton size="icon" variant="ghost" aria-label={`Move stage ${i + 1} up`} disabled={i === 0} onClick={() => setD((p) => ({ ...p, stages: move(p.stages, i, -1) }))}>
                              <ArrowUp className="h-4 w-4" />
                            </AppButton>
                            <AppButton size="icon" variant="ghost" aria-label={`Move stage ${i + 1} down`} disabled={i === d.stages.length - 1} onClick={() => setD((p) => ({ ...p, stages: move(p.stages, i, 1) }))}>
                              <ArrowDown className="h-4 w-4" />
                            </AppButton>
                            <AppButton size="icon" variant="ghost" aria-label={isOpen ? `Close stage ${i + 1}` : `Edit stage ${i + 1}`} onClick={() => setOpen(isOpen ? null : x.key)}>
                              {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </AppButton>
                          </span>
                        </div>

                        {isOpen && (
                          <div className="space-y-4 border-t border-border px-3 py-4 sm:px-4">
                            <div className="grid gap-4 sm:grid-cols-2">
                              <Field label="Stage name" required className="sm:col-span-2">
                                <input className={bad(!x.name.trim())} aria-invalid={tried && !x.name.trim()} value={x.name} onChange={(e) => setStage(x.key, { name: e.target.value })} placeholder="BMC approval" autoFocus={!x.name} />
                              </Field>
                              <Field label="Default owner" hint="The person who usually handles this stage.">
                                <select className={fieldClass} value={x.default_owner_id} onChange={(e) => setStage(x.key, { default_owner_id: e.target.value })}>
                                  <option value="">No default owner</option>
                                  {people.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                              <Field label="Responsibility" hint="The party who acts, for example Applicant or MHADA.">
                                <input className={fieldClass} value={x.responsible_party} onChange={(e) => setStage(x.key, { responsible_party: e.target.value })} placeholder="Applicant" />
                              </Field>
                              <Field label="Authority">
                                <select className={fieldClass} value={x.authority_id} onChange={(e) => setStage(x.key, { authority_id: e.target.value })}>
                                  <option value="">No authority</option>
                                  {authorities.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.name}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                              <div className="grid grid-cols-2 gap-4">
                                <Field label="Days" required>
                                  <input type="number" min={1} max={365} inputMode="numeric" className={bad(badDays(x.default_days))} aria-invalid={tried && badDays(x.default_days)} value={x.default_days} onChange={(e) => setStage(x.key, { default_days: e.target.value })} />
                                </Field>
                                <Field label="Start day" hint="Optional">
                                  <input type="number" min={0} inputMode="numeric" className={fieldClass} value={x.start_offset_days} disabled={x.unscheduled} onChange={(e) => setStage(x.key, { start_offset_days: e.target.value })} placeholder="Auto" />
                                </Field>
                              </div>
                            </div>

                            {i > 0 && (
                              <fieldset className="space-y-2">
                                <legend className="text-[12px] font-medium text-subtle">Depends on</legend>
                                <p className="text-[12px] text-muted">This stage starts after the ticked stages finish.</p>
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {d.stages.slice(0, i).map((o, k) => (
                                    <label key={o.key} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[13.5px] ${x.depends_on.includes(o.key) ? "border-primary/40 bg-primary/[0.04]" : "border-border"}`}>
                                      <input
                                        type="checkbox"
                                        className="h-4 w-4 accent-primary"
                                        checked={x.depends_on.includes(o.key)}
                                        onChange={(e) => setStage(x.key, { depends_on: e.target.checked ? [...x.depends_on, o.key] : x.depends_on.filter((y) => y !== o.key) })}
                                      />
                                      <span className="min-w-0 truncate">
                                        <span className="tabular-nums text-muted">{k + 1}.</span> {o.name || "Unnamed stage"}
                                      </span>
                                    </label>
                                  ))}
                                </div>
                              </fieldset>
                            )}

                            <div className="grid gap-2 sm:grid-cols-3">
                              <Toggle checked={x.is_milestone} onChange={(v) => setStage(x.key, { is_milestone: v })} label="Milestone" hint="A key moment management follows." />
                              <Toggle checked={x.needs_approval} onChange={(v) => setStage(x.key, { needs_approval: v })} label="Needs approval" hint="The approver approves before the task is made, and signs it off." />
                              <Toggle checked={x.unscheduled} onChange={(v) => setStage(x.key, { unscheduled: v })} label="Unscheduled" hint="No fixed date, for example renewal." />
                            </div>
                            {x.needs_approval && (
                              <Field label="Default approver" hint="Filled in on Create milestone; it can be changed there. Their role needs “Approve milestone stages”.">
                                <select className={fieldClass} value={x.default_approver_id} onChange={(e) => setStage(x.key, { default_approver_id: e.target.value })}>
                                  <option value="">Choose on each milestone</option>
                                  {people.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                              <span className="text-[12px] text-muted">{x.authority_id ? authorityName.get(x.authority_id) : ""}</span>
                              <span className="flex gap-2">
                                <AppButton size="sm" variant="ghost" leftIcon={<Copy className="h-4 w-4" />} onClick={() => copyStage(x.key)}>
                                  Copy stage
                                </AppButton>
                                <AppButton size="sm" variant="ghost" leftIcon={<Trash2 className="h-4 w-4" />} disabled={d.stages.length === 1} onClick={() => removeStage(x.key)}>
                                  Remove stage
                                </AppButton>
                                <AppButton size="sm" variant="secondary" leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setOpen(null)}>
                                  Done
                                </AppButton>
                              </span>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={addStage}>
                  Add stage
                </AppButton>
              </div>
            )}

            {section === "documents" && (
              <div className="space-y-2.5">
                <p className="text-[12.5px] text-muted">Each new milestone gets this checklist, needed by the start of the stage you pick.</p>
                {!d.documents.length && <p className="rounded-lg bg-sunken px-4 py-6 text-center text-[13.5px] text-muted">No documents yet.</p>}
                {d.documents.map((x, i) => (
                  <div key={x.key} className="rounded-xl border border-border p-3 sm:p-4">
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto] sm:items-end">
                      <Field label={`Document ${i + 1}`} required>
                        <input className={bad(!x.name.trim())} aria-invalid={tried && !x.name.trim()} value={x.name} onChange={(e) => setDoc(x.key, { name: e.target.value })} placeholder="Society NOC" />
                      </Field>
                      <Field label="From">
                        <input className={fieldClass} value={x.party} onChange={(e) => setDoc(x.key, { party: e.target.value })} placeholder="Society" />
                      </Field>
                      <Field label="Needed for">
                        <select className={fieldClass} value={x.stage_key} onChange={(e) => setDoc(x.key, { stage_key: e.target.value })}>
                          <option value="">Whole milestone</option>
                          {d.stages.map((st, k) => (
                            <option key={st.key} value={st.key}>
                              {k + 1}. {st.name || "Unnamed stage"}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <AppButton size="icon" variant="ghost" aria-label={`Remove document ${i + 1}`} onClick={() => setD((p) => ({ ...p, documents: p.documents.filter((y) => y.key !== x.key) }))}>
                        <Trash2 className="h-4 w-4" />
                      </AppButton>
                    </div>
                  </div>
                ))}
                <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setD((p) => ({ ...p, documents: [...p.documents, { key: newKey(), name: "", party: "", stage_key: "" }] }))}>
                  Add document
                </AppButton>
              </div>
            )}

            {section === "risks" && (
              <div className="space-y-2.5">
                <p className="text-[12.5px] text-muted">Each new milestone starts its risk log with these.</p>
                {!d.risks.length && <p className="rounded-lg bg-sunken px-4 py-6 text-center text-[13.5px] text-muted">No risks yet.</p>}
                {d.risks.map((x, i) => (
                  <div key={x.key} className="rounded-xl border border-border p-3 sm:p-4">
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_140px_auto] sm:items-end">
                      <Field label={`Risk ${i + 1}`} required>
                        <input className={bad(!x.risk.trim())} aria-invalid={tried && !x.risk.trim()} value={x.risk} onChange={(e) => setRisk(x.key, { risk: e.target.value })} placeholder="MTNL insists on a tender" />
                      </Field>
                      <Field label="Impact">
                        <select className={fieldClass} value={x.impact} onChange={(e) => setRisk(x.key, { impact: e.target.value })}>
                          {RISK_LEVELS.map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                      </Field>
                      <AppButton size="icon" variant="ghost" aria-label={`Remove risk ${i + 1}`} onClick={() => setD((p) => ({ ...p, risks: p.risks.filter((y) => y.key !== x.key) }))}>
                        <Trash2 className="h-4 w-4" />
                      </AppButton>
                      <Field label="What we do about it" className="sm:col-span-3">
                        <input className={fieldClass} value={x.mitigation} onChange={(e) => setRisk(x.key, { mitigation: e.target.value })} placeholder="Get the competent authority's note on a non-tender basis early" />
                      </Field>
                    </div>
                  </div>
                ))}
                <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setD((p) => ({ ...p, risks: [...p.risks, { key: newKey(), risk: "", mitigation: "", impact: "Medium" }] }))}>
                  Add risk
                </AppButton>
              </div>
            )}
          </div>
        </div>

        <aside className="space-y-3">
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm lg:sticky lg:top-4">
            <h2 className="text-[15px] font-semibold text-heading">Summary</h2>
            <p className="truncate text-[13.5px] font-medium text-foreground">{d.name || <span className="text-muted">No name yet</span>}</p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[13px]">
              {(
                [
                  ["Stages", summary.stages],
                  ["Working days", summary.days],
                  ["Milestones", summary.milestones],
                  ["Need approval", summary.approvals],
                  ["With an owner", `${summary.owners} of ${summary.stages}`],
                  ["With depends on", summary.linked],
                  ["Documents", d.documents.length],
                  ["Risks", d.risks.length],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[12px] text-muted">{k}</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-[12px] text-muted">Working days add up every dated stage, so stages that run side by side are counted twice.</p>
            <div className="hidden gap-2 lg:flex">
              <AppButton variant="secondary" className="flex-1" onClick={() => router.push("/liaison/masters/templates")}>
                Cancel
              </AppButton>
              <AppButton className="flex-1" onClick={save} isLoading={saving}>
                {template ? "Save" : "Add saved route"}
              </AppButton>
            </div>
          </div>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}>
        <AppButton variant="secondary" className="flex-1" onClick={() => router.push("/liaison/masters/templates")}>
          Cancel
        </AppButton>
        <AppButton className="flex-1" onClick={save} isLoading={saving}>
          {template ? "Save" : "Add saved route"}
        </AppButton>
      </div>
    </div>
  );
}
