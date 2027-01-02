"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { AppBadge } from "@/components/ui/AppBadge";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { Field, fieldClass, fmtDate } from "@/components/hod-meet/bits";
import { deleteHodApproval, saveHodApproval, type HodApproval, type HodApprovalInput } from "@/lib/actions/hod-meet";
import { APPROVAL_STAGES, APPROVAL_TYPES, type HodPerson } from "@/lib/hod-meet/constants";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";

const TONE: Record<string, "success" | "warning" | "danger" | "neutral" | "info"> = { Approved: "success", Applied: "info", "Query raised": "warning", Rejected: "danger", "Not applied": "neutral", "Not needed": "neutral" };

function flag(a: HodApproval) {
  const today = todayIST();
  if (a.valid_till && a.valid_till < today) return { text: `Expired ${fmtDate(a.valid_till)}`, tone: "danger" as const };
  if (a.valid_till && a.valid_till <= addDaysYYYYMMDD(today, 60)!) return { text: `Valid till ${fmtDate(a.valid_till)}`, tone: "warning" as const };
  if (!["Approved", "Not needed", "Rejected"].includes(a.stage) && a.expected_on && a.expected_on < today) return { text: `Expected ${fmtDate(a.expected_on)}`, tone: "danger" as const };
  return null;
}

function ApprovalForm({ initial, projects, people, onDone }: { initial: HodApprovalInput & { id?: string }; projects: { id: string; name: string }[]; people: HodPerson[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(initial);
  const set = (k: keyof HodApprovalInput, val: string) => setV((o) => ({ ...o, [k]: val }));
  return (
    <form
      className="grid gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const { id, ...rest } = v;
          const r = await saveHodApproval(id || null, rest);
          if (!r.success) return showActionError(r.error);
          toast.success("Approval saved");
          onDone();
          router.refresh();
        });
      }}
    >
      <Field label="Project">
        <select required value={v.project_id} onChange={(e) => set("project_id", e.target.value)} className={fieldClass}>
          <option value="">Pick a project</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Approval">
        <input required list="hod-approval-types" value={v.approval_type} onChange={(e) => set("approval_type", e.target.value)} maxLength={80} className={fieldClass} placeholder="Pick or type" />
        <datalist id="hod-approval-types">{APPROVAL_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
      </Field>
      <Field label="Authority">
        <input value={v.authority || ""} onChange={(e) => set("authority", e.target.value)} className={fieldClass} placeholder="e.g. TMC, MahaRERA" />
      </Field>
      <Field label="Stage">
        <select value={v.stage || "Not applied"} onChange={(e) => set("stage", e.target.value)} className={fieldClass}>
          {APPROVAL_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </Field>
      <Field label="Reference number">
        <input value={v.reference_no || ""} onChange={(e) => set("reference_no", e.target.value)} className={fieldClass} />
      </Field>
      <Field label="Owner">
        <select value={v.owner_id || ""} onChange={(e) => set("owner_id", e.target.value)} className={fieldClass}>
          <option value="">No owner</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Applied on"><input type="date" value={v.applied_on || ""} onChange={(e) => set("applied_on", e.target.value)} className={fieldClass} /></Field>
      <Field label="Expected by"><input type="date" value={v.expected_on || ""} onChange={(e) => set("expected_on", e.target.value)} className={fieldClass} /></Field>
      <Field label="Approved on"><input type="date" value={v.approved_on || ""} onChange={(e) => set("approved_on", e.target.value)} className={fieldClass} /></Field>
      <Field label="Valid till"><input type="date" value={v.valid_till || ""} onChange={(e) => set("valid_till", e.target.value)} className={fieldClass} /></Field>
      <Field label="Notes">
        <input value={v.notes || ""} onChange={(e) => set("notes", e.target.value)} className={fieldClass} />
      </Field>
      <div className="flex items-end gap-2">
        <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Save</button>
        <button type="button" onClick={onDone} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
      </div>
    </form>
  );
}

export function ApprovalsTable({ rows, canEdit, projects, people, defaultProject }: { rows: HodApproval[]; canEdit: boolean; projects: { id: string; name: string }[]; people: HodPerson[]; defaultProject?: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<(HodApprovalInput & { id?: string }) | null>(null);
  const [pending, start] = useTransition();
  const blank: HodApprovalInput = { project_id: defaultProject || "", approval_type: "", stage: "Not applied" };
  return (
    <div className="space-y-3">
      {canEdit && !editing && (
        <button type="button" onClick={() => setEditing(blank)} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground sm:h-9">Add approval</button>
      )}
      {editing && <ApprovalForm key={editing.id || "new"} initial={editing} projects={projects} people={people} onDone={() => setEditing(null)} />}
      {rows.length === 0 ? (
        <p className="text-[13px] text-muted">No approvals here yet.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm md:block">
            <table className="w-full text-[13.5px]">
              <thead className="border-b border-border text-left text-[12px] text-muted">
                <tr><th className="px-3 py-2">Approval</th><th className="px-3 py-2">Project</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2">Owner</th><th className="px-3 py-2">Applied</th><th className="px-3 py-2">Expected</th><th className="px-3 py-2">Approved</th><th className="px-3 py-2">Valid till</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((a) => {
                  const f = flag(a);
                  return (
                    <tr key={a.id} className="align-top">
                      <td className="px-3 py-2">
                        <span className="font-medium">{a.approval_type}</span>
                        <span className="block text-[12px] text-muted">{[a.authority, a.reference_no].filter(Boolean).join(" · ")}{a.task_id && <> · <Link href={`/leadership-action-meeting/tasks/${a.task_id}`} className="text-primary hover:underline">{a.task_code}</Link></>}</span>
                        {a.notes && <span className="block text-[12px] text-subtle">{a.notes}</span>}
                      </td>
                      <td className="px-3 py-2 text-subtle"><Link href={`/leadership-action-meeting/projects/${a.project_id}`} className="hover:underline">{a.project_name}</Link></td>
                      <td className="px-3 py-2"><AppBadge variant={TONE[a.stage] || "neutral"}>{a.stage}</AppBadge>{f && <span className={`mt-1 block text-[12px] ${f.tone === "danger" ? "text-danger-text" : "text-warning-text"}`}>{f.text}</span>}</td>
                      <td className="px-3 py-2">{a.owner_name || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDate(a.applied_on)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDate(a.expected_on)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDate(a.approved_on)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDate(a.valid_till)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {canEdit && (
                          <>
                            <button type="button" onClick={() => setEditing({ ...a })} className="text-[13px] text-primary hover:underline">Edit</button>
                            <button
                              type="button"
                              disabled={pending}
                              onClick={async () => {
                                if (!(await confirmAction(`Remove ${a.approval_type} from ${a.project_name}?`))) return;
                                start(async () => {
                                  const r = await deleteHodApproval(a.id);
                                  if (!r.success) return showActionError(r.error);
                                  router.refresh();
                                });
                              }}
                              className="ml-3 text-[13px] text-subtle hover:text-danger-text"
                            >
                              Remove
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((a) => {
              const f = flag(a);
              return (
                <li key={a.id} className="rounded-xl border border-border bg-surface p-3 text-[13.5px] shadow-sm">
                  <span className="block text-[12px] text-muted">{a.project_name}</span>
                  <span className="block font-medium">{a.approval_type}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2"><AppBadge variant={TONE[a.stage] || "neutral"}>{a.stage}</AppBadge>{f && <span className={`text-[12px] ${f.tone === "danger" ? "text-danger-text" : "text-warning-text"}`}>{f.text}</span>}</span>
                  <span className="mt-1 block text-[12.5px] text-subtle">{a.owner_name || "No owner"}{a.expected_on ? ` · expected ${fmtDate(a.expected_on)}` : ""}</span>
                  {canEdit && <button type="button" onClick={() => setEditing({ ...a })} className="mt-2 inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px]">Edit</button>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
