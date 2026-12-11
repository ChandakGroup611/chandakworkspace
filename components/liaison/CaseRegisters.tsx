"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { deleteCaseRegisterEntry, saveCaseRegisterEntry, type CaseRegisters as Registers, type RegisterKind } from "@/lib/actions/liaison";
import { todayIST } from "@/lib/utils/date-utils";
import { Field, StatusBadge, fieldClass, fmtDate } from "./bits";

type Opt = { id: string; label: string };
type FieldDef = { key: string; label: string; type: "text" | "date" | "select" | "textarea" | "money" | "url"; options?: Opt[]; required?: boolean; placeholder?: string; wide?: boolean; empty?: string };
type Row = Record<string, unknown>;

const plain = (xs: string[]): Opt[] => xs.map((x) => ({ id: x, label: x }));
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export interface RegisterLookups {
  stages: { id: string; seq: number; name: string }[];
  authorities: Opt[];
  contacts: Opt[];
  people: Opt[];
  tasks: Opt[];
}

function defs(kind: RegisterKind, lk: RegisterLookups): FieldDef[] {
  const stage: FieldDef = { key: "stage_id", label: "Stage", type: "select", options: lk.stages.map((s) => ({ id: s.id, label: `${s.seq}. ${s.name}` })), empty: "Whole case" };
  switch (kind) {
    case "letters":
      return [
        { key: "direction", label: "In or out", type: "select", options: plain(["Inward", "Outward"]), required: true },
        { key: "letter_date", label: "Letter date", type: "date", required: true },
        { key: "subject", label: "Subject", type: "text", required: true, wide: true, placeholder: "Request for allotment of premises at SVP Nagar on leave and licence" },
        { key: "ref_no", label: "Inward / outward no.", type: "text", placeholder: "MHADA/MB/2026/1184" },
        { key: "authority_id", label: "Authority", type: "select", options: lk.authorities, empty: "None" },
        { key: "party", label: "From / to", type: "text", placeholder: "Chief Officer, MHADA Mumbai Board" },
        { key: "mode", label: "Sent or received by", type: "select", options: plain(["By hand", "Post", "Courier", "Email", "Portal"]) },
        { key: "reply_due", label: "Reply due", type: "date" },
        { key: "status", label: "Status", type: "select", options: plain(["Open", "Replied", "Closed"]) },
        stage,
        { key: "file_link", label: "Link to scan", type: "url", placeholder: "https://… (Drive, SharePoint or DMS link)", wide: true },
        { key: "remarks", label: "Remarks", type: "textarea", wide: true },
      ];
    case "documents":
      return [
        { key: "name", label: "Document", type: "text", required: true, wide: true, placeholder: "Society NOC for site office use" },
        { key: "status", label: "Status", type: "select", options: plain(["Needed", "Collected", "Submitted", "Accepted", "Returned"]) },
        { key: "needed_by", label: "Needed by", type: "date" },
        { key: "owner_id", label: "Who is getting it", type: "select", options: lk.people, empty: "Not assigned" },
        stage,
        { key: "file_link", label: "Link to file", type: "url", placeholder: "https://…", wide: true },
        { key: "remarks", label: "Remarks", type: "textarea", wide: true },
      ];
    case "payments":
      return [
        { key: "purpose", label: "For", type: "text", required: true, placeholder: "Security deposit (3 months)" },
        { key: "amount", label: "Amount (₹)", type: "money", required: true, placeholder: "150000" },
        { key: "payee", label: "Paid to", type: "text", placeholder: "MTNL Mumbai" },
        { key: "status", label: "Status", type: "select", options: plain(["Planned", "Paid", "Refunded"]) },
        { key: "due_date", label: "Due", type: "date" },
        { key: "paid_on", label: "Paid on", type: "date" },
        { key: "mode", label: "Mode", type: "select", options: plain(["NEFT/RTGS", "Cheque", "Demand draft", "UPI", "Online portal", "Cash"]), empty: "—" },
        { key: "reference_no", label: "UTR / cheque no.", type: "text" },
        { key: "receipt_no", label: "Receipt no.", type: "text" },
        stage,
        { key: "remarks", label: "Remarks", type: "textarea", wide: true },
      ];
    case "followups":
      return [
        { key: "kind", label: "Type", type: "select", options: plain(["Visit", "Call", "Meeting", "Email"]) },
        { key: "held_on", label: "Date", type: "date", required: true },
        { key: "met_with", label: "Met / spoke with", type: "text", placeholder: "AGM (Estates), MTNL" },
        { key: "contact_id", label: "Contact", type: "select", options: lk.contacts, empty: "Not in masters" },
        { key: "outcome", label: "What happened", type: "textarea", required: true, wide: true, placeholder: "File is with the competent authority. Asked to come back Monday with the society NOC." },
        { key: "next_action", label: "Next step", type: "text", wide: true },
        { key: "next_date", label: "Next step by", type: "date" },
        { key: "task_id", label: "Linked task", type: "select", options: lk.tasks, empty: "None" },
        stage,
      ];
  }
}

const DEFAULTS: Record<RegisterKind, Row> = {
  letters: { direction: "Outward", letter_date: "", mode: "By hand", status: "Open" },
  documents: { status: "Needed" },
  payments: { status: "Planned" },
  followups: { kind: "Visit", held_on: "" },
};

const TITLES: Record<RegisterKind, string> = { letters: "Letters", documents: "Documents", payments: "Payments", followups: "Visits and calls" };
const ADD: Record<RegisterKind, string> = { letters: "Add letter", documents: "Add document", payments: "Add payment", followups: "Log a visit or call" };

function EntryDialog({ kind, caseId, lk, row, onClose }: { kind: RegisterKind; caseId: string; lk: RegisterLookups; row: Row | null; onClose: () => void }) {
  const router = useRouter();
  const today = todayIST();
  const base = { ...DEFAULTS[kind] };
  if ("letter_date" in base) base.letter_date = today;
  if ("held_on" in base) base.held_on = today;
  const [f, setF] = useState<Row>(row ? { ...row } : base);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fields = defs(kind, lk);

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload: Row = {};
    for (const d of fields) payload[d.key] = f[d.key] ?? "";
    start(async () => {
      const res = await saveCaseRegisterEntry(kind, caseId, payload, row ? String(row.id) : undefined);
      if (!res.success) return setError(res.error);
      toast.success(row ? "Saved" : `${TITLES[kind].replace(/s$/, "")} added`);
      onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{row ? `Edit ${TITLES[kind].toLowerCase().replace(/s$/, "")}` : ADD[kind]}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3" noValidate>
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((d) => (
              <Field key={d.key} label={d.label} required={d.required} className={d.wide ? "sm:col-span-2" : ""}>
                {d.type === "select" ? (
                  <select className={fieldClass} value={str(f[d.key])} onChange={(e) => setF((p) => ({ ...p, [d.key]: e.target.value }))}>
                    {d.empty !== undefined && <option value="">{d.empty}</option>}
                    {d.options?.map((o) => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                ) : d.type === "textarea" ? (
                  <textarea className={`${fieldClass} h-20 resize-none py-2`} value={str(f[d.key])} placeholder={d.placeholder} onChange={(e) => setF((p) => ({ ...p, [d.key]: e.target.value }))} />
                ) : (
                  <input
                    className={fieldClass}
                    type={d.type === "date" ? "date" : d.type === "url" ? "url" : "text"}
                    inputMode={d.type === "money" ? "decimal" : undefined}
                    value={str(f[d.key])}
                    placeholder={d.placeholder}
                    onChange={(e) => setF((p) => ({ ...p, [d.key]: e.target.value }))}
                  />
                )}
              </Field>
            ))}
          </div>
          <DialogFooter className="gap-2">
            <AppButton type="button" variant="secondary" onClick={onClose}>Cancel</AppButton>
            <AppButton type="submit" isLoading={pending}>{row ? "Save" : "Add"}</AppButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FileLink({ href }: { href: unknown }) {
  if (!href) return null;
  return (
    <a href={String(href)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:underline">
      <ExternalLink className="h-3.5 w-3.5" /> Open file
    </a>
  );
}

export function CaseRegisters({ caseId, data, lk }: { caseId: string; data: Registers; lk: RegisterLookups }) {
  const router = useRouter();
  const [tab, setTab] = useState<RegisterKind>("letters");
  const [editing, setEditing] = useState<{ kind: RegisterKind; row: Row | null } | null>(null);
  const [pending, start] = useTransition();
  const today = todayIST();
  const stageName = (id: unknown) => {
    const s = lk.stages.find((x) => x.id === id);
    return s ? `Stage ${s.seq}: ${s.name}` : null;
  };
  const authName = (id: unknown) => lk.authorities.find((x) => x.id === id)?.label || null;

  const paid = data.payments.filter((p) => p.status === "Paid").reduce((n, p) => n + Number(p.amount || 0), 0);
  const planned = data.payments.filter((p) => p.status === "Planned").reduce((n, p) => n + Number(p.amount || 0), 0);
  const docsDone = data.documents.filter((d) => d.status === "Accepted" || d.status === "Submitted").length;
  const repliesDue = data.letters.filter((l) => l.status === "Open" && l.reply_due && String(l.reply_due) < today).length;

  function remove(kind: RegisterKind, row: Row) {
    start(async () => {
      if (!(await confirmAction({ title: "Remove this entry?", description: "It is hidden from the case. Managers can still trace it.", confirmLabel: "Remove", tone: "danger" }))) return;
      const res = await deleteCaseRegisterEntry(kind, caseId, String(row.id));
      if (!res.success) return void toast.error(res.error);
      toast.success("Removed");
      router.refresh();
    });
  }

  const rowActions = (kind: RegisterKind, row: Row) => (
    <span className="flex shrink-0 items-center gap-1">
      {data.can[kind] && (
        <AppButton size="icon" variant="ghost" aria-label="Edit" onClick={() => setEditing({ kind, row })}>
          <Pencil className="h-4 w-4" />
        </AppButton>
      )}
      {(data.can_delete || data.can[kind]) && (
        <AppButton size="icon" variant="ghost" aria-label="Remove" disabled={pending} onClick={() => remove(kind, row)}>
          <Trash2 className="h-4 w-4" />
        </AppButton>
      )}
    </span>
  );

  const counts: Record<RegisterKind, number> = { letters: data.letters.length, documents: data.documents.length, payments: data.payments.length, followups: data.followups.length };

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-4">
        {[
          ["Letters", `${data.letters.length}`, repliesDue ? `${repliesDue} reply overdue` : "in and out"],
          ["Documents", `${docsDone} of ${data.documents.length}`, "submitted or accepted"],
          ["Paid", inr.format(paid), planned ? `${inr.format(planned)} planned` : "so far"],
          ["Visits and calls", `${data.followups.length}`, data.followups[0] ? `last ${fmtDate(String(data.followups[0].held_on))}` : "none yet"],
        ].map(([k, v, h], i) => (
          <div key={k} className="bg-surface px-4 py-3">
            <p className="text-[12px] text-muted">{k}</p>
            <p className="text-[18px] font-bold tabular-nums text-heading">{v}</p>
            <p className={`text-[12px] ${i === 0 && repliesDue ? "text-danger-text" : "text-muted"}`}>{h}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-border pr-3">
        <div role="tablist" className="flex gap-1 overflow-x-auto px-2">
          {(Object.keys(TITLES) as RegisterKind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`shrink-0 border-b-2 px-3 py-3 text-[13.5px] font-medium ${tab === k ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
            >
              {TITLES[k]} ({counts[k]})
            </button>
          ))}
        </div>
        {data.can[tab] && data.ready && (
          <AppButton size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ kind: tab, row: null })} className="hidden shrink-0 sm:inline-flex">
            {ADD[tab]}
          </AppButton>
        )}
      </div>

      <div className="p-4">
        {!data.ready ? (
          <InlineAlert tone="warning">Registers need a one-time database update before they can be used. Ask your admin to run the registers script.</InlineAlert>
        ) : (
          <>
            {data.can[tab] && (
              <AppButton className="mb-3 w-full sm:hidden" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ kind: tab, row: null })}>
                {ADD[tab]}
              </AppButton>
            )}

            {tab === "letters" &&
              (data.letters.length ? (
                <ul className="divide-y divide-border">
                  {data.letters.map((l) => {
                    const late = l.status === "Open" && l.reply_due && String(l.reply_due) < today;
                    return (
                      <li key={String(l.id)} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                            <span className={`rounded px-1.5 py-0.5 font-semibold ${l.direction === "Inward" ? "bg-info-soft text-info-text" : "bg-accent-soft text-accent-soft-text"}`}>{String(l.direction)}</span>
                            {fmtDate(String(l.letter_date))}
                            {l.ref_no ? <span className="font-mono">{String(l.ref_no)}</span> : null}
                            <StatusBadge status={String(l.status)} />
                          </p>
                          <p className="mt-1 text-[14px] font-medium text-foreground">{String(l.subject)}</p>
                          <p className="mt-0.5 text-[12.5px] text-subtle">
                            {[l.party ? String(l.party) : null, authName(l.authority_id), String(l.mode), stageName(l.stage_id)].filter(Boolean).join(" · ")}
                            {l.reply_due ? <span className={late ? " text-danger-text" : ""}> · Reply due {fmtDate(String(l.reply_due))}</span> : null}
                          </p>
                          {l.remarks ? <p className="mt-1 text-[12.5px] text-muted">{String(l.remarks)}</p> : null}
                          <FileLink href={l.file_link} />
                        </div>
                        {rowActions("letters", l)}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="py-6 text-center text-[13px] text-muted">No letters yet. Log each one with its inward or outward number so anyone can trace it.</p>
              ))}

            {tab === "documents" &&
              (data.documents.length ? (
                <ul className="divide-y divide-border">
                  {data.documents.map((d) => {
                    const late = d.needed_by && String(d.needed_by) < today && (d.status === "Needed" || d.status === "Collected");
                    return (
                      <li key={String(d.id)} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-medium text-foreground">{String(d.name)}</span>
                            <StatusBadge status={String(d.status)} />
                          </p>
                          <p className="mt-0.5 text-[12.5px] text-subtle">
                            {[d.owner_name ? String(d.owner_name) : null, stageName(d.stage_id)].filter(Boolean).join(" · ")}
                            {d.needed_by ? <span className={late ? " text-danger-text" : ""}>{d.owner_name || d.stage_id ? " · " : ""}Needed by {fmtDate(String(d.needed_by))}</span> : null}
                          </p>
                          {d.remarks ? <p className="mt-1 text-[12.5px] text-muted">{String(d.remarks)}</p> : null}
                          <FileLink href={d.file_link} />
                        </div>
                        {rowActions("documents", d)}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="py-6 text-center text-[13px] text-muted">No documents listed. Add what the authority needs, then tick them off as they are collected and submitted.</p>
              ))}

            {tab === "payments" &&
              (data.payments.length ? (
                <ul className="divide-y divide-border">
                  {data.payments.map((p) => (
                    <li key={String(p.id)} className="flex items-start justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-medium text-foreground">{String(p.purpose)}</span>
                          <StatusBadge status={String(p.status)} />
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-subtle">
                          {[p.payee ? `To ${p.payee}` : null, p.mode ? String(p.mode) : null, p.reference_no ? `Ref ${p.reference_no}` : null, p.receipt_no ? `Receipt ${p.receipt_no}` : null, stageName(p.stage_id)].filter(Boolean).join(" · ")}
                        </p>
                        <p className="mt-0.5 text-[12px] text-muted">{p.paid_on ? `Paid ${fmtDate(String(p.paid_on))}` : p.due_date ? `Due ${fmtDate(String(p.due_date))}` : ""}</p>
                      </div>
                      <span className="flex items-start gap-2">
                        <span className="pt-0.5 text-[14px] font-semibold tabular-nums text-heading">{inr.format(Number(p.amount || 0))}</span>
                        {rowActions("payments", p)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-6 text-center text-[13px] text-muted">No payments yet. Record deposits, fees and stamp duty here with their UTR or receipt numbers.</p>
              ))}

            {tab === "followups" &&
              (data.followups.length ? (
                <ol className="space-y-3">
                  {data.followups.map((v) => {
                    const due = v.next_date && String(v.next_date) < today;
                    return (
                      <li key={String(v.id)} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
                        <div className="min-w-0">
                          <p className="text-[12px] text-muted">
                            <span className="font-semibold text-foreground">{String(v.kind)}</span> · {fmtDate(String(v.held_on))}
                            {v.met_with ? ` · ${v.met_with}` : ""}
                            {v.creator_name ? ` · by ${v.creator_name}` : ""}
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-[14px] text-foreground">{String(v.outcome)}</p>
                          {v.next_action ? (
                            <p className={`mt-1 text-[12.5px] ${due ? "text-danger-text" : "text-subtle"}`}>
                              Next: {String(v.next_action)}
                              {v.next_date ? ` by ${fmtDate(String(v.next_date))}` : ""}
                            </p>
                          ) : null}
                        </div>
                        {rowActions("followups", v)}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="py-6 text-center text-[13px] text-muted">No visits or calls logged. Log each one with what happened and the next step.</p>
              ))}
          </>
        )}
      </div>

      {editing && <EntryDialog kind={editing.kind} caseId={caseId} lk={lk} row={editing.row} onClose={() => setEditing(null)} />}
    </section>
  );
}
