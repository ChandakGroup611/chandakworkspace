"use client";

/**
 * Record → Payments and advances. One ledger per contract: invoices (raised at creation, renewal
 * or add-on, or by hand), advances paid to the vendor, and credit notes. Shows the money position,
 * lets the owner mark an invoice paid, record an advance or credit note, and use an advance against
 * an invoice.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, Plus, Trash2, ArrowRightLeft } from "lucide-react";
import { toast } from "react-toastify";
import { AppButton } from "@/components/ui/AppButton";
import { AppTable, AppTableBody, AppTableCell, AppTableHead, AppTableHeader, AppTableRow } from "@/components/ui/AppTable";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppInput } from "@/components/ui/AppInput";
import { MetricStrip } from "@/components/ui/MetricStrip";
import { FormField, FormGrid, AppSelect, AppTextarea } from "@/components/ui/form/Form";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { todayIST } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import { LEDGER_LABEL, PAYMENT_METHODS, dmy, inr, normaliseLines, type LedgerKind } from "@/lib/amc/lines";
import { addAmcLedgerEntry, adjustAmcAdvance, deleteAmcLedgerEntry, fetchAmcLedger, payAmcInvoice } from "@/lib/actions/amc-lines";

const kindOf = (e: any): LedgerKind => (e.entry_kind || "INVOICE") as LedgerKind;

export function AMCLedgerTab({ record, users, canEdit, onRefresh }: { record: any; users: any[]; canEdit: boolean; onRefresh: () => void }) {
  const currency = record.currency || "INR";
  const lines = useMemo(() => normaliseLines(record.solution_line_items), [record.solution_line_items]);
  const lineName = (id?: string | null) => (id ? lines.find((l) => l.id === id)?.resolutionName || "Line" : "");
  const userName = (id?: string | null) => { const u = users.find((x) => x.id === id); return u ? u.full_name || u.email : ""; };

  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchAmcLedger(record.id);
    if (!res.success) toast.error(res.error);
    setRows(res.success ? res.data || [] : []);
    setLoading(false);
  }, [record.id]);
  useEffect(() => { load(); }, [load]);

  const invoices = rows.filter((r) => kindOf(r) === "INVOICE" && r.status !== "Cancelled");
  const coveredBy = (invId: string) => rows.filter((r) => r.adjusts_entry_id === invId && kindOf(r) !== "INVOICE").reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const balanceOf = (inv: any) => (inv.status === "Paid" ? 0 : Math.max(0, (Number(inv.amount) || 0) - coveredBy(inv.id)));
  const invoiced = invoices.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const due = invoices.reduce((s, r) => s + balanceOf(r), 0);
  const overdue = invoices.filter((r) => balanceOf(r) > 0 && String(r.due_date || "") < todayIST()).reduce((s, r) => s + balanceOf(r), 0);
  const advances = rows.filter((r) => kindOf(r) === "ADVANCE");
  const advanceOpen = advances.filter((r) => r.status === "Open").reduce((s, r) => s + (Number(r.amount) || 0), 0);
  // Cash paid: the part of each paid invoice not covered by an advance or credit note, plus every advance
  const paidCash = invoices.filter((r) => r.status === "Paid").reduce((s, r) => s + Math.max(0, (Number(r.amount) || 0) - coveredBy(r.id)), 0)
    + advances.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const pendingInvoices = invoices.filter((r) => balanceOf(r) > 0);

  const [addOpen, setAddOpen] = useState(false);
  const [payFor, setPayFor] = useState<any | null>(null);
  const [useAdvance, setUseAdvance] = useState<any | null>(null);

  const remove = async (e: any) => {
    const ok = await confirmAction({ title: `Delete this ${LEDGER_LABEL[kindOf(e)].toLowerCase()}?`, description: `${inr(e.amount, currency)} on ${dmy(e.entry_date || e.due_date)}. This can't be undone.`, confirmLabel: "Delete", tone: "danger" });
    if (!ok) return;
    const res = await deleteAmcLedgerEntry(e.id);
    if (!res.success) { toast.error(res.error); return; }
    toast.success("Deleted");
    load(); onRefresh();
  };

  const statusBadge = (e: any) => {
    const k = kindOf(e);
    if (k === "ADVANCE") return e.status === "Open" ? <AppBadge variant="info">Not used yet</AppBadge> : <AppBadge variant="neutral">Used</AppBadge>;
    if (k === "CREDIT_NOTE") return <AppBadge variant="neutral">Credit</AppBadge>;
    if (e.status === "Paid") return <AppBadge variant="success">Paid{e.payment_date ? ` ${dmy(e.payment_date)}` : ""}</AppBadge>;
    if (e.status === "Cancelled") return <AppBadge variant="neutral">Cancelled</AppBadge>;
    const b = balanceOf(e);
    if (b < (Number(e.amount) || 0)) return <AppBadge variant="warning">Part paid · {inr(b, currency)} left</AppBadge>;
    if (String(e.due_date || "") < todayIST()) return <AppBadge variant="danger">Overdue</AppBadge>;
    return <AppBadge variant="warning">Due {dmy(e.due_date)}</AppBadge>;
  };

  const sorted = [...rows].sort((a, b) => String(a.entry_date || a.due_date || a.created_at).localeCompare(String(b.entry_date || b.due_date || b.created_at)));

  return (
    <div className="space-y-5">
      <MetricStrip
        columns={4}
        items={[
          { id: "inv", label: "Invoiced", value: inr(invoiced, currency), sublabel: `Contract value ${inr(Number(record.cost) || 0, currency)}` },
          { id: "paid", label: "Paid to vendor", value: inr(paidCash, currency), sublabel: advances.length ? `Includes ${inr(advances.reduce((s, r) => s + (Number(r.amount) || 0), 0), currency)} advance` : "Invoices paid", tone: "success" },
          { id: "due", label: "Still to pay", value: inr(due, currency), sublabel: overdue > 0 ? `${inr(overdue, currency)} overdue` : `${pendingInvoices.length} invoice${pendingInvoices.length === 1 ? "" : "s"}`, tone: overdue > 0 ? "danger" : due > 0 ? "warning" : "neutral" },
          { id: "adv", label: "Advance not used", value: inr(advanceOpen, currency), sublabel: advanceOpen > 0 ? "Use it against an invoice" : "None", tone: advanceOpen > 0 ? "info" : "neutral" },
        ]}
      />

      <section className="theme-card-structural overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-[15px] font-semibold text-heading">Ledger</h2>
          {canEdit && <AppButton type="button" variant="primary" size="sm" onClick={() => setAddOpen(true)} leftIcon={<Plus className="h-3.5 w-3.5" />}>Add entry</AppButton>}
        </header>
        {loading ? (
          <p className="px-4 py-6 text-[13px] text-muted">Loading…</p>
        ) : sorted.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted">No invoices, payments or advances yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <AppTable className="w-full min-w-[900px] text-[13px]">
              <AppTableHeader>
                <AppTableRow>
                  <AppTableHead className="px-4 py-2.5 font-medium">Date</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">Entry</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">Details</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 text-right font-medium">Amount</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">Status</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">Paid by / reference</AppTableHead>
                  {canEdit && <AppTableHead className="px-4 py-2.5" />}
                </AppTableRow>
              </AppTableHeader>
              <AppTableBody>
                {sorted.map((e) => {
                  const k = kindOf(e);
                  const against = e.adjusts_entry_id ? rows.find((x) => x.id === e.adjusts_entry_id) : null;
                  const manual = !e.renewal_id && !e.transaction_id;
                  return (
                    <AppTableRow key={e.id} className="border-t border-border align-top">
                      <AppTableCell className="px-4 py-2.5 tabular">{dmy(e.entry_date || e.due_date)}</AppTableCell>
                      <AppTableCell className="px-3 py-2.5"><span className={cn("font-medium", k === "INVOICE" ? "text-foreground" : "text-subtle")}>{LEDGER_LABEL[k]}</span></AppTableCell>
                      <AppTableCell className="px-3 py-2.5">
                        <div>{e.invoice_number ? `${e.invoice_number} · ` : ""}{e.description || "—"}</div>
                        <div className="text-[12px] text-muted">
                          {[lineName(e.line_item_id), e.renewal_id ? "From renewal" : e.transaction_id ? "From add-on" : "", against ? `Against ${against.invoice_number || against.description || "invoice"}` : ""].filter(Boolean).join(" · ")}
                        </div>
                      </AppTableCell>
                      <AppTableCell className={cn("px-3 py-2.5 text-right tabular font-medium", k !== "INVOICE" && "text-success-text")}>{k === "INVOICE" ? "" : "−"}{inr(e.amount, currency)}</AppTableCell>
                      <AppTableCell className="px-3 py-2.5">{statusBadge(e)}</AppTableCell>
                      <AppTableCell className="px-3 py-2.5 text-[12.5px]">
                        <div>{userName(e.paid_by) || "—"}</div>
                        <div className="text-muted">{[e.payment_method, e.reference].filter(Boolean).join(" · ")}</div>
                      </AppTableCell>
                      {canEdit && (
                        <AppTableCell className="whitespace-nowrap px-4 py-2 text-right">
                          {k === "INVOICE" && balanceOf(e) > 0 && <AppButton type="button" variant="outline" size="sm" onClick={() => setPayFor(e)} leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}>Mark paid</AppButton>}
                          {k === "ADVANCE" && e.status === "Open" && pendingInvoices.length > 0 && <AppButton type="button" variant="outline" size="sm" onClick={() => setUseAdvance(e)} leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}>Use against invoice</AppButton>}
                          {manual && !(k === "INVOICE" && e.status === "Paid") && e.status !== "Adjusted" && (
                            <AppButton type="button" variant="ghost" size="icon-sm" aria-label="Delete entry" onClick={() => remove(e)}><Trash2 className="h-4 w-4 text-danger-text" /></AppButton>
                          )}
                        </AppTableCell>
                      )}
                    </AppTableRow>
                  );
                })}
              </AppTableBody>
            </AppTable>
          </div>
        )}
      </section>

      {addOpen && (
        <AddEntryDialog
          currency={currency} lines={lines.map((l) => ({ id: l.id, name: l.resolutionName || "Line" }))} users={users} defaultPayer={record.assigned_to}
          invoices={pendingInvoices.map((i) => ({ id: i.id, label: `${i.invoice_number || i.description || "Invoice"} · ${inr(balanceOf(i), currency)} left` }))}
          onClose={() => setAddOpen(false)}
          onSave={async (v) => {
            const res = await addAmcLedgerEntry({ amcId: record.id, ...v });
            if (!res.success) { toast.error(res.error); return; }
            toast.success(`${LEDGER_LABEL[v.kind]} added`);
            setAddOpen(false); load(); onRefresh();
          }}
        />
      )}
      {payFor && (
        <PayDialog
          invoice={payFor} currency={currency} users={users} defaultPayer={record.assigned_to}
          onClose={() => setPayFor(null)}
          onSave={async (v) => {
            const res = await payAmcInvoice({ invoiceId: payFor.id, ...v });
            if (!res.success) { toast.error(res.error); return; }
            toast.success("Marked paid");
            setPayFor(null); load(); onRefresh();
          }}
        />
      )}
      {useAdvance && (
        <UseAdvanceDialog
          advance={useAdvance} currency={currency}
          invoices={pendingInvoices.map((i) => ({ id: i.id, label: `${i.invoice_number || i.description || "Invoice"} · due ${dmy(i.due_date)} · ${inr(balanceOf(i), currency)} left` }))}
          onClose={() => setUseAdvance(null)}
          onSave={async (invoiceId) => {
            const res = await adjustAmcAdvance({ advanceId: useAdvance.id, invoiceId });
            if (!res.success) { toast.error(res.error); return; }
            toast.success("Advance used against the invoice");
            setUseAdvance(null); load(); onRefresh();
          }}
        />
      )}
    </div>
  );
}

function Shell({ title, description, busy, onClose, onSubmit, submitLabel, children }: { title: string; description?: string; busy: boolean; onClose: () => void; onSubmit: () => void; submitLabel: string; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        <DialogFooter>
          <AppButton type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</AppButton>
          <AppButton type="button" variant="primary" onClick={onSubmit} disabled={busy} leftIcon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}>{submitLabel}</AppButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddEntryDialog({ currency, lines, users, invoices, defaultPayer, onClose, onSave }: {
  currency: string; lines: { id: string; name: string }[]; users: any[]; invoices: { id: string; label: string }[]; defaultPayer?: string;
  onClose: () => void;
  onSave: (v: { kind: "ADVANCE" | "INVOICE" | "CREDIT_NOTE"; amount: number; date: string; dueDate?: string; lineId?: string; invoiceNumber?: string; description?: string; paidBy?: string; method?: string; reference?: string; againstInvoiceId?: string; notes?: string }) => Promise<void>;
}) {
  const today = todayIST();
  const [kind, setKind] = useState<"ADVANCE" | "INVOICE" | "CREDIT_NOTE">("ADVANCE");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [lineId, setLineId] = useState("");
  const [number, setNumber] = useState("");
  const [description, setDescription] = useState("");
  const [paidBy, setPaidBy] = useState(defaultPayer || "");
  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [reference, setReference] = useState("");
  const [against, setAgainst] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const sym = currency === "USD" ? "$" : currency === "EUR" ? "€" : "₹";

  const submit = async () => {
    if (!(parseFloat(amount) > 0)) { toast.error("Enter an amount above zero."); return; }
    if (kind === "CREDIT_NOTE" && !against) { toast.error("Pick the invoice this credit note is for."); return; }
    setBusy(true);
    await onSave({
      kind, amount: parseFloat(amount), date, dueDate: kind === "INVOICE" ? dueDate : undefined, lineId: lineId || undefined, invoiceNumber: number || undefined,
      description: description || undefined, paidBy: kind === "ADVANCE" ? paidBy || undefined : undefined, method: kind === "ADVANCE" ? method : undefined,
      reference: reference || undefined, againstInvoiceId: kind === "CREDIT_NOTE" ? against : undefined, notes: notes || undefined,
    });
    setBusy(false);
  };

  return (
    <Shell title="Add entry" busy={busy} onClose={onClose} onSubmit={submit} submitLabel={`Add ${LEDGER_LABEL[kind].toLowerCase()}`}>
      <div className="flex gap-1 rounded-lg border border-border bg-sunken p-0.5" role="radiogroup" aria-label="Entry type">
        {(["ADVANCE", "INVOICE", "CREDIT_NOTE"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn("h-8 flex-1 rounded-md text-[13px]", kind === k ? "bg-surface font-semibold text-foreground shadow-sm" : "text-muted hover:text-foreground")}>
            {LEDGER_LABEL[k]}
          </button>
        ))}
      </div>
      <FormGrid cols={2}>
        <FormField label={`Amount (${sym})`} required><AppInput type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></FormField>
        <FormField label={kind === "ADVANCE" ? "Paid on" : kind === "INVOICE" ? "Invoice date" : "Credit note date"} required><AppInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
        {kind === "INVOICE" && <FormField label="Due date"><AppInput type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} /></FormField>}
        {kind !== "ADVANCE" && <FormField label={kind === "INVOICE" ? "Invoice number" : "Credit note number"}><AppInput value={number} onChange={(e) => setNumber(e.target.value)} /></FormField>}
        {kind === "CREDIT_NOTE" && (
          <FormField label="Against invoice" required full>
            <AppSelect value={against} onChange={(e) => setAgainst(e.target.value)} placeholder={invoices.length ? "Choose an invoice" : "No unpaid invoices"}>
              {invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
            </AppSelect>
          </FormField>
        )}
        {kind === "ADVANCE" && (
          <>
            <FormField label="Paid by">
              <AppSelect value={paidBy} onChange={(e) => setPaidBy(e.target.value)} placeholder="Choose a person">
                {users.map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}
              </AppSelect>
            </FormField>
            <FormField label="Payment method">
              <AppSelect value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.filter((m) => m !== "Advance adjusted").map((m) => <option key={m} value={m}>{m}</option>)}</AppSelect>
            </FormField>
            <FormField label="UTR / cheque number"><AppInput value={reference} onChange={(e) => setReference(e.target.value)} /></FormField>
          </>
        )}
        {lines.length > 0 && (
          <FormField label="Line">
            <AppSelect value={lineId} onChange={(e) => setLineId(e.target.value)}>
              <option value="">Whole contract</option>
              {lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </AppSelect>
          </FormField>
        )}
        <FormField label="Description" full><AppInput value={description} onChange={(e) => setDescription(e.target.value)} placeholder={kind === "ADVANCE" ? "e.g. 30% advance against PO" : ""} /></FormField>
        <FormField label="Notes" full><AppTextarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
      </FormGrid>
    </Shell>
  );
}

function PayDialog({ invoice, currency, users, defaultPayer, onClose, onSave }: { invoice: any; currency: string; users: any[]; defaultPayer?: string; onClose: () => void; onSave: (v: { date: string; method?: string; reference?: string; paidBy?: string }) => Promise<void> }) {
  const [date, setDate] = useState(todayIST());
  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [reference, setReference] = useState("");
  const [paidBy, setPaidBy] = useState(defaultPayer || "");
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Mark invoice paid" description={`${invoice.invoice_number || invoice.description || "Invoice"} · ${inr(invoice.amount, currency)}`} busy={busy} onClose={onClose} submitLabel="Mark paid"
      onSubmit={async () => { setBusy(true); await onSave({ date, method, reference: reference || undefined, paidBy: paidBy || undefined }); setBusy(false); }}>
      <FormGrid cols={2}>
        <FormField label="Paid on" required><AppInput type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} /></FormField>
        <FormField label="Payment method"><AppSelect value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.filter((m) => m !== "Advance adjusted").map((m) => <option key={m} value={m}>{m}</option>)}</AppSelect></FormField>
        <FormField label="UTR / cheque number"><AppInput value={reference} onChange={(e) => setReference(e.target.value)} /></FormField>
        <FormField label="Paid by">
          <AppSelect value={paidBy} onChange={(e) => setPaidBy(e.target.value)} placeholder="Choose a person">{users.map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}</AppSelect>
        </FormField>
      </FormGrid>
    </Shell>
  );
}

function UseAdvanceDialog({ advance, currency, invoices, onClose, onSave }: { advance: any; currency: string; invoices: { id: string; label: string }[]; onClose: () => void; onSave: (invoiceId: string) => Promise<void> }) {
  const [inv, setInv] = useState(invoices[0]?.id || "");
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Use advance against an invoice" description={`Advance of ${inr(advance.amount, currency)} paid ${dmy(advance.entry_date)}. Any amount the invoice doesn't need stays as advance.`} busy={busy} onClose={onClose} submitLabel="Use advance"
      onSubmit={async () => { if (!inv) return; setBusy(true); await onSave(inv); setBusy(false); }}>
      <FormField label="Invoice" required>
        <AppSelect value={inv} onChange={(e) => setInv(e.target.value)}>{invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</AppSelect>
      </FormField>
    </Shell>
  );
}
