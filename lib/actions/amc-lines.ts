"use server";

/**
 * AMC & subscriptions: per-line renewals and the payments and advances ledger.
 * Renewals go to amc_renewals (the database trigger raises the renewal invoice).
 * Ledger rows live in amc_invoices with entry_kind ADVANCE / INVOICE / CREDIT_NOTE.
 */
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { hasPermission } from "@/lib/permissions";
import { can } from "@/lib/permissions/module-access";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { linesForSave, normaliseLines, nextEnd, lineEnd } from "@/lib/amc/lines";

type Result<T = undefined> = { success: true; data?: T } | { success: false; error: string };

async function editor(): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const supabase = createClient(await cookies());
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };
  // Same check as saving a contract through /api/amc
  const ok =
    (await hasPermission(user.id, "SUPER_ADMIN")) ||
    (await can(user.id, "AMC", "AMC_UPDATE")) ||
    (await can(user.id, "AMC", "AMC_MANAGE")) ||
    (await hasPermission(user.id, "AMC_UPDATE")) ||
    (await hasPermission(user.id, "AMC_EDIT")) ||
    (await hasPermission(user.id, "AMC_MANAGE"));
  if (!ok) return { ok: false, error: "You don't have permission to change this contract." };
  return { ok: true, userId: user.id };
}

async function readContract(amcId: string) {
  const { data, error } = await supabaseAdmin
    .from("software_amc")
    .select("id, software_name, contract_type, expiry_date, cost, renewal_period_type, solution_line_items, renewal_rules, co_term, total_licenses, is_line_item_wise")
    .eq("id", amcId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (error || !data) return null;
  return data as any;
}

function touch(contract: { id: string; contract_type?: string | null }) {
  const base = contract.contract_type === "Subscription" ? "/amc/subscriptions" : "/amc/contracts";
  revalidatePath(`${base}/${contract.id}`);
  revalidatePath(base);
}

export async function fetchAmcRenewalHistory(amcId: string): Promise<Result<any[]>> {
  const supabase = createClient(await cookies());
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Please sign in again." };
  const { data, error } = await supabase
    .from("amc_renewals")
    .select("id, line_item_id, line_item_name, seats, decision, is_auto, renewal_cost, previous_expiry, new_expiry, renewal_date, po_number, notes, created_at, created_by")
    .eq("amc_id", amcId)
    .order("renewal_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) return { success: false, error: error.message };
  return { success: true, data: data || [] };
}

/**
 * Renew one or more lines (lineIds), or the whole contract when it has no lines (lineIds = []).
 * Each line gets its own renewal row; the trigger raises one invoice per row.
 */
export async function renewAmcLines(input: {
  amcId: string;
  lineIds: string[];
  /** Per line: new end date and cost. Missing values use the line's period and net amount. */
  overrides?: Record<string, { newEnd?: string; cost?: number; seats?: number }>;
  poNumber?: string;
  notes?: string;
  renewalDate: string;
}): Promise<Result<{ renewed: number }>> {
  const who = await editor();
  if (!who.ok) return { success: false, error: who.error };
  const c = await readContract(input.amcId);
  if (!c) return { success: false, error: "Contract not found." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.renewalDate)) return { success: false, error: "Pick the renewal date." };

  const uplift = Number(c.renewal_rules?.price_uplift_pct) || 0;
  const lines = normaliseLines(c.solution_line_items);
  const rows: any[] = [];

  if (input.lineIds.length === 0) {
    const prevEnd = String(c.expiry_date || "").slice(0, 10);
    const o = input.overrides?.contract || {};
    const newEnd = o.newEnd || nextEnd(prevEnd, c.renewal_period_type);
    if (!newEnd) return { success: false, error: "This contract has no end date to renew from." };
    rows.push({
      amc_id: c.id, decision: "RENEW", is_auto: false, previous_expiry: prevEnd || null, new_expiry: newEnd,
      renewal_cost: o.cost ?? Math.round((Number(c.cost) || 0) * (1 + uplift / 100) * 100) / 100,
      renewal_date: input.renewalDate, po_number: input.poNumber || null, notes: input.notes || null, created_by: who.userId,
      seats: o.seats ?? c.total_licenses ?? null,
    });
  } else {
    for (const id of input.lineIds) {
      const l = lines.find((x) => x.id === id);
      if (!l) return { success: false, error: "One of the lines was not found. Refresh and try again." };
      if (l.lineStatus === "Cancelled") return { success: false, error: `${l.resolutionName || "A line"} is cancelled.` };
      const prevEnd = lineEnd(l);
      const o = input.overrides?.[id] || {};
      const newEnd = o.newEnd || nextEnd(prevEnd, l.renewalPeriodType || c.renewal_period_type);
      if (!newEnd) return { success: false, error: `${l.resolutionName || "A line"} has no end date to renew from.` };
      if (prevEnd && newEnd <= prevEnd) return { success: false, error: `The new end date of ${l.resolutionName || "a line"} must be after ${prevEnd}.` };
      const cost = o.cost ?? Math.round((Number(l.netAmount) || 0) * (1 + uplift / 100) * 100) / 100;
      rows.push({
        amc_id: c.id, line_item_id: l.id, line_item_name: l.resolutionName || "Line", seats: o.seats ?? (Number(l.qty) || null),
        decision: "RENEW", is_auto: false, previous_expiry: prevEnd || null, new_expiry: newEnd, renewal_cost: cost,
        renewal_date: input.renewalDate, po_number: input.poNumber || null, notes: input.notes || null, created_by: who.userId,
        line_items_snapshot: [l],
      });
      l.startDate = prevEnd ? addOneDay(prevEnd) : l.startDate;
      l.endDate = newEnd;
      l.expiryDate = newEnd;
      if (o.seats) l.qty = o.seats;
    }
  }

  const { error } = await supabaseAdmin.from("amc_renewals").insert(rows);
  if (error) return { success: false, error: error.message };

  if (input.lineIds.length > 0) {
    const { error: upErr } = await supabaseAdmin
      .from("software_amc")
      .update({ solution_line_items: linesForSave(lines, Boolean(c.is_line_item_wise)), updated_at: new Date().toISOString() })
      .eq("id", c.id);
    if (upErr) return { success: false, error: `Renewal saved, but the line dates were not updated: ${upErr.message}` };
  }
  touch(c);
  return { success: true, data: { renewed: rows.length } };
}

function addOneDay(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Stop a line from renewing: recorded as a cancel decision, the line is marked Cancelled. */
export async function cancelAmcLine(input: { amcId: string; lineId: string; notes?: string; decisionDate: string }): Promise<Result> {
  const who = await editor();
  if (!who.ok) return { success: false, error: who.error };
  const c = await readContract(input.amcId);
  if (!c) return { success: false, error: "Contract not found." };
  const lines = normaliseLines(c.solution_line_items);
  const l = lines.find((x) => x.id === input.lineId);
  if (!l) return { success: false, error: "Line not found." };
  const end = lineEnd(l) || input.decisionDate;
  const { error } = await supabaseAdmin.from("amc_renewals").insert({
    amc_id: c.id, line_item_id: l.id, line_item_name: l.resolutionName || "Line", seats: Number(l.qty) || null,
    decision: "CANCEL", is_auto: false, previous_expiry: end, new_expiry: end, renewal_cost: 0,
    renewal_date: input.decisionDate, notes: input.notes || "Not renewed", created_by: who.userId,
  });
  if (error) return { success: false, error: error.message };
  l.lineStatus = "Cancelled";
  l.autoRenew = false;
  const { error: upErr } = await supabaseAdmin
    .from("software_amc")
    .update({ solution_line_items: linesForSave(lines, Boolean(c.is_line_item_wise)), updated_at: new Date().toISOString() })
    .eq("id", c.id);
  if (upErr) return { success: false, error: upErr.message };
  touch(c);
  return { success: true };
}

/* ------------------------------------------------------------------ ledger */

export async function fetchAmcLedger(amcId: string): Promise<Result<any[]>> {
  const supabase = createClient(await cookies());
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Please sign in again." };
  const { data, error } = await supabase
    .from("amc_invoices")
    .select("id, entry_kind, line_item_id, invoice_number, description, amount, due_date, entry_date, status, payment_date, payment_type, payment_method, reference, paid_by, adjusts_entry_id, renewal_id, transaction_id, notes, created_at")
    .eq("amc_id", amcId)
    .order("created_at", { ascending: true });
  if (error) return { success: false, error: error.message };
  return { success: true, data: data || [] };
}

/** Add an advance, an invoice or a credit note. */
export async function addAmcLedgerEntry(input: {
  amcId: string;
  kind: "ADVANCE" | "INVOICE" | "CREDIT_NOTE";
  amount: number;
  date: string;
  dueDate?: string;
  lineId?: string;
  invoiceNumber?: string;
  description?: string;
  paidBy?: string;
  method?: string;
  reference?: string;
  againstInvoiceId?: string;
  notes?: string;
}): Promise<Result<{ id: string }>> {
  const who = await editor();
  if (!who.ok) return { success: false, error: who.error };
  const c = await readContract(input.amcId);
  if (!c) return { success: false, error: "Contract not found." };
  const amount = Math.round((Number(input.amount) || 0) * 100) / 100;
  if (amount <= 0) return { success: false, error: "Enter an amount above zero." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { success: false, error: "Pick a date." };
  if (input.kind === "CREDIT_NOTE" && !input.againstInvoiceId) return { success: false, error: "Pick the invoice this credit note is for." };
  if (input.againstInvoiceId) {
    const { data: inv } = await supabaseAdmin.from("amc_invoices").select("id, amc_id, entry_kind").eq("id", input.againstInvoiceId).maybeSingle();
    if (!inv || inv.amc_id !== c.id || (inv.entry_kind || "INVOICE") !== "INVOICE") return { success: false, error: "That invoice is not on this contract." };
  }
  const label = input.kind === "ADVANCE" ? "Advance" : input.kind === "CREDIT_NOTE" ? "Credit note" : "Invoice";
  const row: any = {
    amc_id: c.id,
    entry_kind: input.kind,
    amount,
    entry_date: input.date,
    due_date: input.kind === "INVOICE" ? input.dueDate || input.date : input.date,
    line_item_id: input.lineId || null,
    invoice_number: input.invoiceNumber || null,
    description: input.description || label,
    paid_by: input.paidBy || null,
    payment_method: input.method || null,
    reference: input.reference || null,
    adjusts_entry_id: input.againstInvoiceId || null,
    notes: input.notes || null,
    // Only INVOICE rows use Pending / Paid, so lists that count pending invoices stay right.
    status: input.kind === "INVOICE" ? "Pending" : input.kind === "ADVANCE" ? "Open" : "Recorded",
    payment_date: input.kind === "ADVANCE" ? input.date : null,
    created_by: who.userId,
  };
  const { data, error } = await supabaseAdmin.from("amc_invoices").insert(row).select("id").single();
  if (error) return { success: false, error: error.message };
  if (input.againstInvoiceId) await settleIfCovered(input.againstInvoiceId);
  touch(c);
  return { success: true, data: { id: data.id } };
}

/** Mark an invoice paid in full. */
export async function payAmcInvoice(input: { invoiceId: string; date: string; method?: string; reference?: string; paidBy?: string }): Promise<Result> {
  const who = await editor();
  if (!who.ok) return { success: false, error: who.error };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { success: false, error: "Pick the payment date." };
  const { data: inv } = await supabaseAdmin.from("amc_invoices").select("id, amc_id, entry_kind, status").eq("id", input.invoiceId).maybeSingle();
  if (!inv || (inv.entry_kind || "INVOICE") !== "INVOICE") return { success: false, error: "Invoice not found." };
  if (inv.status === "Paid") return { success: false, error: "This invoice is already paid." };
  const { error } = await supabaseAdmin
    .from("amc_invoices")
    .update({ status: "Paid", payment_date: input.date, payment_method: input.method || null, reference: input.reference || null, paid_by: input.paidBy || who.userId })
    .eq("id", inv.id);
  if (error) return { success: false, error: error.message };
  const c = await readContract(inv.amc_id);
  if (c) touch(c);
  return { success: true };
}

/** Use an open advance against an invoice. The invoice is marked paid once advances and credit notes cover it. */
export async function adjustAmcAdvance(input: { advanceId: string; invoiceId: string }): Promise<Result> {
  const who = await editor();
  if (!who.ok) return { success: false, error: who.error };
  const { data: rows } = await supabaseAdmin.from("amc_invoices").select("*").in("id", [input.advanceId, input.invoiceId]);
  const adv = rows?.find((r) => r.id === input.advanceId);
  const inv = rows?.find((r) => r.id === input.invoiceId);
  if (!adv || adv.entry_kind !== "ADVANCE") return { success: false, error: "Advance not found." };
  if (!inv || (inv.entry_kind || "INVOICE") !== "INVOICE" || inv.amc_id !== adv.amc_id) return { success: false, error: "Pick an invoice of this contract." };
  if (adv.status !== "Open") return { success: false, error: "This advance is already adjusted." };
  if (inv.status === "Paid") return { success: false, error: "That invoice is already paid." };
  // Use only what the invoice still needs; the rest stays as an open advance.
  const { data: against } = await supabaseAdmin.from("amc_invoices").select("amount").eq("adjusts_entry_id", inv.id);
  const balance = Math.round(((Number(inv.amount) || 0) - (against || []).reduce((s, r: any) => s + (Number(r.amount) || 0), 0)) * 100) / 100;
  if (balance <= 0) return { success: false, error: "That invoice is already covered." };
  const advAmount = Number(adv.amount) || 0;
  const used = Math.min(advAmount, balance);
  const { error } = await supabaseAdmin.from("amc_invoices").update({ status: "Adjusted", adjusts_entry_id: inv.id, amount: used }).eq("id", adv.id);
  if (error) return { success: false, error: error.message };
  if (advAmount - used > 0.004) {
    const { id: _id, created_at: _c, adjusts_entry_id: _a, status: _s, amount: _m, ...rest } = adv as any;
    const { error: splitErr } = await supabaseAdmin.from("amc_invoices").insert({ ...rest, amount: Math.round((advAmount - used) * 100) / 100, status: "Open", description: `${adv.description || "Advance"} (balance)` });
    if (splitErr) return { success: false, error: `Adjusted, but the unused balance was not kept: ${splitErr.message}` };
  }
  await settleIfCovered(inv.id);
  const c = await readContract(adv.amc_id);
  if (c) touch(c);
  return { success: true };
}

export async function deleteAmcLedgerEntry(id: string): Promise<Result> {
  const who = await editor();
  if (!who.ok) return { success: false, error: who.error };
  const { data: row } = await supabaseAdmin.from("amc_invoices").select("id, amc_id, entry_kind, status, renewal_id, transaction_id").eq("id", id).maybeSingle();
  if (!row) return { success: false, error: "Entry not found." };
  if ((row.entry_kind || "INVOICE") === "INVOICE" && row.status === "Paid") return { success: false, error: "A paid invoice can't be deleted." };
  if (row.renewal_id || row.transaction_id) return { success: false, error: "This invoice came from a renewal or add-on. Change that instead." };
  const { count } = await supabaseAdmin.from("amc_invoices").select("id", { count: "exact", head: true }).eq("adjusts_entry_id", id);
  if ((count || 0) > 0) return { success: false, error: "An advance or credit note is linked to this invoice." };
  const { error } = await supabaseAdmin.from("amc_invoices").delete().eq("id", id);
  if (error) return { success: false, error: error.message };
  const c = await readContract(row.amc_id);
  if (c) touch(c);
  return { success: true };
}

async function settleIfCovered(invoiceId: string) {
  const { data: inv } = await supabaseAdmin.from("amc_invoices").select("id, amount, status").eq("id", invoiceId).maybeSingle();
  if (!inv || inv.status === "Paid") return;
  const { data: against } = await supabaseAdmin.from("amc_invoices").select("amount, entry_kind, entry_date").eq("adjusts_entry_id", invoiceId);
  const covered = (against || []).reduce((s, r: any) => s + (Number(r.amount) || 0), 0);
  if (covered + 0.005 >= (Number(inv.amount) || 0)) {
    const last = (against || []).map((r: any) => r.entry_date).filter(Boolean).sort().pop() || null;
    await supabaseAdmin.from("amc_invoices").update({ status: "Paid", payment_date: last, payment_method: "Advance adjusted" }).eq("id", inv.id);
  }
}

