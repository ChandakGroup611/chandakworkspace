"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Download, Eye, ExternalLink, FileText, Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState, InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { deleteCaseRegisterEntry, deleteLiaisonFile, saveCaseRegisterEntry, uploadLiaisonFile, type CaseRegisters as Registers, type LiaisonFileRow, type RegisterKind } from "@/lib/actions/liaison";
import { RISK_LEVELS, RISK_STATUSES } from "@/lib/liaison/constants";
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
  const stage: FieldDef = { key: "stage_id", label: "Stage", type: "select", options: lk.stages.map((s) => ({ id: s.id, label: `${s.seq}. ${s.name}` })), empty: "Whole milestone" };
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
        { key: "amount", label: "Amount before tax (₹)", type: "money", required: true, placeholder: "150000" },
        { key: "gst_rate", label: "GST %", type: "money", placeholder: "18" },
        { key: "tds_rate", label: "TDS %", type: "money", placeholder: "10" },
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
    case "risks":
      return [
        { key: "risk", label: "Risk", type: "textarea", required: true, wide: true, placeholder: "MTNL insists on a tender" },
        { key: "impact", label: "Impact", type: "select", options: plain([...RISK_LEVELS]) },
        { key: "likelihood", label: "Likelihood", type: "select", options: plain([...RISK_LEVELS]) },
        { key: "mitigation", label: "What we do about it", type: "textarea", wide: true },
        { key: "owner_id", label: "Owner", type: "select", options: lk.people, empty: "Not assigned" },
        { key: "status", label: "Status", type: "select", options: plain([...RISK_STATUSES]) },
        stage,
      ];
  }
}

/** Amounts on a payment: base, GST added, TDS deducted, and what goes out. */
function payMath(p: Row) {
  const base = Number(p.amount || 0);
  const gst = (base * Number(p.gst_rate || 0)) / 100;
  const tds = (base * Number(p.tds_rate || 0)) / 100;
  return { base, gst, tds, net: base + gst - tds };
}

const MAX_BYTES = 25 * 1024 * 1024;
const sizeText = (n: number | null) => (n === null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const typeText = (name: string, mime: string | null) => {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (ext === "pdf" || mime === "application/pdf") return "PDF";
  if (/^(png|jpe?g|webp|heic|gif)$/.test(ext) || mime?.startsWith("image/")) return "Image";
  if (/^(xlsx?|csv)$/.test(ext)) return "Spreadsheet";
  if (/^docx?$/.test(ext)) return "Document";
  if (ext === "zip") return "Archive";
  return ext ? ext.toUpperCase() : "File";
};

/** Saved files: type, size, View and Download. */
function FileList({ files, canRemove, onRemove }: { files: LiaisonFileRow[]; canRemove: (f: LiaisonFileRow) => boolean; onRemove: (f: LiaisonFileRow) => void }) {
  if (!files.length) return null;
  return (
    <ul className="mt-1.5 space-y-1">
      {files.map((f) => (
        <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
            <FileText className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
            <span className="truncate">{f.file_name}</span>
            <span className="text-muted">· {typeText(f.file_name, f.mime_type)}{f.size_bytes !== null ? ` · ${sizeText(f.size_bytes)}` : ""}</span>
          </span>
          <a href={`/api/liaison/files/${f.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 font-medium text-primary hover:underline sm:min-h-8">
            <Eye className="h-3.5 w-3.5" /> View
          </a>
          <a href={`/api/liaison/files/${f.id}?download=1`} className="inline-flex min-h-10 items-center gap-1 font-medium text-primary hover:underline sm:min-h-8">
            <Download className="h-3.5 w-3.5" /> Download
          </a>
          {canRemove(f) && (
            <button type="button" onClick={() => onRemove(f)} className="inline-flex min-h-10 items-center gap-1 text-muted hover:text-danger-text sm:min-h-8" aria-label={`Remove ${f.file_name}`}>
              <X className="h-3.5 w-3.5" /> Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const DEFAULTS: Record<RegisterKind, Row> = {
  letters: { direction: "Outward", letter_date: "", mode: "By hand", status: "Open" },
  documents: { status: "Needed" },
  payments: { status: "Planned" },
  followups: { kind: "Visit", held_on: "" },
  risks: { impact: "Medium", likelihood: "Medium", status: "Open" },
};

const TITLES: Record<RegisterKind, string> = { letters: "Letters", documents: "Documents", payments: "Payments", followups: "Visits and calls", risks: "Risks" };
const SINGULAR: Record<RegisterKind, string> = { letters: "letter", documents: "document", payments: "payment", followups: "visit", risks: "risk" };
const ADD: Record<RegisterKind, string> = { letters: "Add letter", documents: "Add document", payments: "Add payment", followups: "Log a visit or call", risks: "Add risk" };

function EntryDialog({ kind, caseId, lk, row, files, canUpload, onClose }: { kind: RegisterKind; caseId: string; lk: RegisterLookups; row: Row | null; files: LiaisonFileRow[]; canUpload: boolean; onClose: () => void }) {
  const router = useRouter();
  const today = todayIST();
  const base = { ...DEFAULTS[kind] };
  if ("letter_date" in base) base.letter_date = today;
  if ("held_on" in base) base.held_on = today;
  const [f, setF] = useState<Row>(row ? { ...row } : base);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [staged, setStaged] = useState<{ file: File; url: string }[]>([]);
  const fields = defs(kind, lk);
  const takesFiles = canUpload && (kind === "letters" || kind === "documents");

  function stage(list: FileList | null) {
    if (!list) return;
    const next: { file: File; url: string }[] = [];
    for (const file of Array.from(list)) {
      if (file.size > MAX_BYTES) {
        toast.error(`${file.name} is over 25 MB.`);
        continue;
      }
      next.push({ file, url: URL.createObjectURL(file) });
    }
    setStaged((p) => [...p, ...next]);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload: Row = {};
    for (const d of fields) payload[d.key] = f[d.key] ?? "";
    start(async () => {
      const res = await saveCaseRegisterEntry(kind, caseId, payload, row ? String(row.id) : undefined);
      if (!res.success) return setError(res.error);
      let failed = 0;
      for (const s of staged) {
        const fd = new FormData();
        fd.set("case_id", caseId);
        fd.set("entity_type", kind);
        fd.set("entity_id", res.data.id);
        fd.set("file", s.file);
        const up = await uploadLiaisonFile(fd);
        if (!up.success) {
          failed += 1;
          toast.error(`${s.file.name}: ${up.error}`);
        }
      }
      staged.forEach((s) => URL.revokeObjectURL(s.url));
      toast.success(row ? "Saved" : `${SINGULAR[kind][0].toUpperCase()}${SINGULAR[kind].slice(1)} added`);
      if (failed) setError(`${failed} file${failed > 1 ? "s" : ""} did not upload. Open the entry again to retry.`);
      else onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{row ? `Edit ${SINGULAR[kind]}` : ADD[kind]}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3" noValidate>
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
          {kind === "payments" && Number(f.amount || 0) > 0 && (
            <p className="rounded-md bg-sunken px-3 py-2 text-[12.5px] text-subtle tabular-nums">
              {(() => {
                const m = payMath(f);
                return `${inr.format(m.base)} + GST ${inr.format(m.gst)} − TDS ${inr.format(m.tds)} = ${inr.format(m.net)} to pay`;
              })()}
            </p>
          )}
          {takesFiles && (
            <div>
              <p className="mb-1 text-[12px] font-medium text-subtle">Files</p>
              <FileList files={files} canRemove={() => false} onRemove={() => undefined} />
              {staged.length > 0 && (
                <ul className="mt-1.5 space-y-1">
                  {staged.map((s, i) => (
                    <li key={s.url} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-muted" aria-hidden />
                        <span className="truncate">{s.file.name}</span>
                        <span className="text-muted">· {typeText(s.file.name, s.file.type)} · {sizeText(s.file.size)} · not saved yet</span>
                      </span>
                      <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 font-medium text-primary hover:underline sm:min-h-8"><Eye className="h-3.5 w-3.5" /> View</a>
                      <a href={s.url} download={s.file.name} className="inline-flex min-h-10 items-center gap-1 font-medium text-primary hover:underline sm:min-h-8"><Download className="h-3.5 w-3.5" /> Download</a>
                      <button type="button" className="inline-flex min-h-10 items-center gap-1 text-muted hover:text-danger-text sm:min-h-8" onClick={() => { URL.revokeObjectURL(s.url); setStaged((p) => p.filter((_, j) => j !== i)); }}>
                        <X className="h-3.5 w-3.5" /> Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <label className="mt-2 inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
                <Paperclip className="h-4 w-4" /> Attach files
                <input type="file" multiple className="sr-only" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip,.msg,.eml" onChange={(e) => { stage(e.target.files); e.target.value = ""; }} />
              </label>
              <p className="mt-1 text-[11.5px] text-muted">PDF, images, Word, Excel or email files, up to 25 MB each.</p>
            </div>
          )}
          {/* Next to the buttons: the form scrolls, so an error at the top was out of sight */}
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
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

export function CaseRegisters({ caseId, data, lk, me }: { caseId: string; data: Registers; lk: RegisterLookups; me: string }) {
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

  const paid = data.payments.filter((p) => p.status === "Paid").reduce((n, p) => n + payMath(p).net, 0);
  const planned = data.payments.filter((p) => p.status === "Planned").reduce((n, p) => n + payMath(p).net, 0);
  const openRisks = data.risks.filter((r) => r.status !== "Closed");
  const filesOf = (id: unknown) => data.files[String(id)] || [];
  // Ask before starting the transition: a confirm opened inside it is held back until the
  // transition ends, so the dialog never showed and the Remove button stayed disabled.
  const removeFile = async (f: LiaisonFileRow) => {
    if (!(await confirmAction({ title: `Remove ${f.file_name}?`, description: "It leaves this entry. The stored copy is kept for audit.", confirmLabel: "Remove", tone: "danger" }))) return;
    start(async () => {
      const res = await deleteLiaisonFile(f.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("File removed");
      router.refresh();
    });
  };
  const docsDone = data.documents.filter((d) => d.status === "Accepted" || d.status === "Submitted").length;
  const repliesDue = data.letters.filter((l) => l.status === "Open" && l.reply_due && String(l.reply_due) < today).length;

  async function remove(kind: RegisterKind, row: Row) {
    if (!(await confirmAction({ title: "Remove this entry?", description: "It is hidden from the milestone. Managers can still trace it.", confirmLabel: "Remove", tone: "danger" }))) return;
    start(async () => {
      const res = await deleteCaseRegisterEntry(kind, caseId, String(row.id));
      if (!res.success) return void toast.error(res.error);
      toast.success("Removed");
      router.refresh();
    });
  }

  const rowActions = (kind: RegisterKind, row: Row) => (
    <span className="flex flex-wrap items-center gap-1 sm:shrink-0">
      {data.can[kind].edit && (
        <AppButton size="icon" variant="ghost" aria-label="Edit" onClick={() => setEditing({ kind, row })}>
          <Pencil className="h-4 w-4" />
        </AppButton>
      )}
      {(data.can[kind].delete || (data.can[kind].create && row.created_by === me)) && (
        <AppButton size="icon" variant="ghost" aria-label="Remove" disabled={pending} onClick={() => remove(kind, row)}>
          <Trash2 className="h-4 w-4" />
        </AppButton>
      )}
    </span>
  );

  const counts: Record<RegisterKind, number> = { letters: data.letters.length, documents: data.documents.length, payments: data.payments.length, followups: data.followups.length, risks: data.risks.length };

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-5">
        {[
          ["Letters", `${data.letters.length}`, repliesDue ? `${repliesDue} reply overdue` : "in and out"],
          ["Documents", `${docsDone} of ${data.documents.length}`, "submitted or accepted"],
          ["Paid", inr.format(paid), planned ? `${inr.format(planned)} planned` : "so far"],
          ["Visits and calls", `${data.followups.length}`, data.followups[0] ? `last ${fmtDate(String(data.followups[0].held_on))}` : "none yet"],
          ["Open risks", `${openRisks.length}`, `${openRisks.filter((r) => r.impact === "High").length} high impact`],
        ].map(([k, v, h], i) => (
          <div key={k} className={`bg-surface px-4 py-3 ${i === 4 ? "col-span-2 sm:col-span-1" : ""}`}>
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
        {data.can[tab].create && data.ready && (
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
            {data.can[tab].create && (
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
                          <FileList files={filesOf(l.id)} canRemove={(f) => data.can_delete_file.letters || (data.can_upload.letters && f.uploaded_by === me)} onRemove={removeFile} />
                        </div>
                        {rowActions("letters", l)}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState compact title="No letters yet" description="Log each inward or outward letter so anyone can trace it." />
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
                          <FileList files={filesOf(d.id)} canRemove={(f) => data.can_delete_file.documents || (data.can_upload.documents && f.uploaded_by === me)} onRemove={removeFile} />
                        </div>
                        {rowActions("documents", d)}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState compact title="No documents listed" description="Add what the authority needs, then tick them off as they are collected and submitted." />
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
                        <span className="pt-0.5 text-right">
                          <span className="block text-[14px] font-semibold tabular-nums text-heading">{inr.format(payMath(p).net)}</span>
                          {(Number(p.gst_rate || 0) > 0 || Number(p.tds_rate || 0) > 0) && (
                            <span className="block text-[11.5px] tabular-nums text-muted">
                              {inr.format(payMath(p).base)}{Number(p.gst_rate || 0) > 0 ? ` + GST ${Number(p.gst_rate)}%` : ""}{Number(p.tds_rate || 0) > 0 ? ` − TDS ${Number(p.tds_rate)}%` : ""}
                            </span>
                          )}
                        </span>
                        {rowActions("payments", p)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact title="No payments yet" description="Record deposits, fees and stamp duty here with their UTR or receipt numbers." />
              ))}

            {tab === "followups" &&
              (data.followups.length ? (
                <ol className="divide-y divide-border">
                  {data.followups.map((v) => {
                    const due = v.next_date && String(v.next_date) < today;
                    return (
                      <li key={String(v.id)} className="flex items-start justify-between gap-3 py-3">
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
                <EmptyState compact title="No visits or calls logged" description="Log each one with what happened and the next step." />
              ))}
            {tab === "risks" &&
              (data.risks.length ? (
                <ul className="divide-y divide-border">
                  {data.risks.map((r) => (
                    <li key={String(r.id)} className="flex items-start justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-medium text-foreground">{String(r.risk)}</span>
                          <StatusBadge status={String(r.status)} />
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-subtle">
                          {[`${r.impact} impact`, `${r.likelihood} likelihood`, r.owner_name ? `Owner ${r.owner_name}` : null, stageName(r.stage_id)].filter(Boolean).join(" · ")}
                        </p>
                        {r.mitigation ? <p className="mt-1 text-[12.5px] text-muted">{String(r.mitigation)}</p> : null}
                      </div>
                      {rowActions("risks", r)}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact title="No risks logged" description="Add what could stall this milestone and what you will do about it." />
              ))}
          </>
        )}
      </div>

      {editing && (
        <EntryDialog
          kind={editing.kind}
          caseId={caseId}
          lk={lk}
          row={editing.row}
          files={editing.row ? filesOf(editing.row.id) : []}
          canUpload={editing.kind === "letters" ? data.can_upload.letters : data.can_upload.documents}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

/** Downloads the whole case as one Excel file: stages, tasks and every register. */
export function ExportCaseButton({
  caseNo,
  stages,
  tasks,
  data,
  lk,
}: {
  caseNo: string;
  stages: { seq: number; name: string; responsible_party: string | null; planned_start: string | null; planned_end: string | null; actual_start: string | null; actual_end: string | null; status: string; remarks: string | null }[];
  tasks: { task_no: number; title: string; owner_name: string; status: string; due_date: string; completed_at: string | null; stage_id: string | null }[];
  data: Registers;
  lk: RegisterLookups;
}) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const { downloadWorkbook } = await import("./excel");
      const stageName = new Map(lk.stages.map((s) => [s.id, `${s.seq}. ${s.name}`]));
      const registerSheet = (kind: RegisterKind) => {
        const fs = defs(kind, lk);
        const label = (f: FieldDef, v: unknown) => {
          if (v === null || v === undefined || v === "") return "";
          if (f.type === "date") return fmtDate(String(v));
          if (f.options) return f.options.find((o) => o.id === v)?.label ?? String(v);
          return typeof v === "number" ? v : String(v);
        };
        const extra = kind === "payments" ? [{ header: "Net payable (₹)", key: "__net", width: 16 }] : [];
        return {
          name: TITLES[kind],
          columns: [...fs.map((f) => ({ header: f.label, key: f.key, width: f.wide ? 40 : 18 })), ...extra],
          rows: data[kind].map((r) => {
            const out: Record<string, string | number> = {};
            for (const f of fs) out[f.key] = label(f, r[f.key]);
            if (kind === "payments") out.__net = Math.round(payMath(r).net);
            return out;
          }),
        };
      };
      await downloadWorkbook(`${caseNo}-${todayIST()}.xlsx`, [
        {
          name: "Stages",
          columns: [
            { header: "No", key: "seq", width: 6 },
            { header: "Stage", key: "name", width: 44 },
            { header: "Responsibility", key: "party", width: 22 },
            { header: "Plan start", key: "ps", width: 13 },
            { header: "Plan end", key: "pe", width: 13 },
            { header: "Actual start", key: "as", width: 13 },
            { header: "Actual end", key: "ae", width: 13 },
            { header: "Status", key: "status", width: 14 },
            { header: "Remarks", key: "remarks", width: 40 },
          ],
          rows: stages.map((s) => ({ seq: s.seq, name: s.name, party: s.responsible_party || "", ps: fmtDate(s.planned_start), pe: fmtDate(s.planned_end), as: fmtDate(s.actual_start), ae: fmtDate(s.actual_end), status: s.status, remarks: s.remarks || "" })),
        },
        {
          name: "Tasks",
          columns: [
            { header: "Task no", key: "no", width: 10 },
            { header: "Title", key: "title", width: 44 },
            { header: "Stage", key: "stage", width: 30 },
            { header: "Owner", key: "owner", width: 20 },
            { header: "Status", key: "status", width: 18 },
            { header: "Due", key: "due", width: 13 },
            { header: "Completed", key: "done", width: 13 },
          ],
          rows: tasks.map((t) => ({ no: `T-${t.task_no}`, title: t.title, stage: t.stage_id ? stageName.get(t.stage_id) || "" : "", owner: t.owner_name, status: t.status, due: fmtDate(t.due_date), done: t.completed_at ? fmtDate(t.completed_at) : "" })),
        },
        registerSheet("letters"),
        registerSheet("documents"),
        registerSheet("payments"),
        registerSheet("followups"),
        registerSheet("risks"),
      ]);
    } catch {
      toast.error("Couldn't build the Excel file. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppButton variant="outline" onClick={run} isLoading={busy} leftIcon={<Download className="h-4 w-4" />}>
      Export milestone
    </AppButton>
  );
}
