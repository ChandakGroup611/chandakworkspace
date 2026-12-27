"use client";

/**
 * Record → Renewals. Each line renews on its own date. Shows what is coming up (with the last day
 * to tell the vendor), lets the owner renew one or more lines at once or mark a line as not renewing,
 * and lists every renewal and cancel decision. A contract without lines renews as one.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RotateCcw, Ban } from "lucide-react";
import { toast } from "react-toastify";
import { AppButton } from "@/components/ui/AppButton";
import { AppTable, AppTableBody, AppTableCell, AppTableHead, AppTableHeader, AppTableRow } from "@/components/ui/AppTable";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppInput } from "@/components/ui/AppInput";
import { MetricStrip } from "@/components/ui/MetricStrip";
import { FormField, AppTextarea } from "@/components/ui/form/Form";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { promptAction } from "@/components/ui/feedback/confirm";
import { todayIST } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import { DEFAULT_RULES, RENEWAL_PERIODS, addDays, daysBetween, dmy, inr, lineEnd, nextEnd, normaliseLines, type AmcLine } from "@/lib/amc/lines";
import { cancelAmcLine, fetchAmcRenewalHistory, renewAmcLines } from "@/lib/actions/amc-lines";

interface Row {
  id: string; // line id, or "contract"
  name: string;
  ownerId?: string;
  end: string;
  period: string;
  autoRenew: boolean;
  cancelled: boolean;
  seats: number;
  cost: number;
  nextCost: number;
}

const periodLabel = (p?: string) => RENEWAL_PERIODS.find((x) => x.value === p)?.label || p || "—";

export function AMCLineRenewalsTab({ record, users, onRefresh, canEdit }: { record: any; users: any[]; onRefresh: () => void; canEdit: boolean }) {
  const today = todayIST();
  const currency = record.currency || "INR";
  const rules = { ...DEFAULT_RULES, ...(record.renewal_rules || {}) };
  const uplift = Number(rules.price_uplift_pct) || 0;
  const notice = Number(rules.notice_days) || 0;
  const lines: AmcLine[] = useMemo(() => normaliseLines(record.solution_line_items), [record.solution_line_items]);
  const userName = useCallback((id?: string) => {
    const u = users.find((x) => x.id === (id || record.assigned_to));
    return u ? u.full_name || u.email : "—";
  }, [users, record.assigned_to]);

  const rows: Row[] = useMemo(() => {
    if (lines.length === 0) {
      const cost = Number(record.cost) || 0;
      return [{
        id: "contract", name: record.software_name || "Contract", ownerId: record.assigned_to, end: String(record.expiry_date || "").slice(0, 10),
        period: record.renewal_period_type || record.billing_frequency || "Yearly", autoRenew: Boolean(record.auto_renewal), cancelled: false,
        seats: Number(record.total_licenses) || 0, cost, nextCost: Math.round(cost * (1 + uplift / 100) * 100) / 100,
      }];
    }
    return lines.map((l) => ({
      id: l.id, name: l.resolutionName || "Line", ownerId: l.ownerId || record.assigned_to, end: lineEnd(l), period: l.renewalPeriodType || record.renewal_period_type || "Yearly",
      autoRenew: Boolean(l.autoRenew), cancelled: l.lineStatus === "Cancelled", seats: Number(l.qty) || 0,
      cost: Number(l.netAmount) || 0, nextCost: Math.round((Number(l.netAmount) || 0) * (1 + uplift / 100) * 100) / 100,
    })).sort((a, b) => (a.end || "9999").localeCompare(b.end || "9999"));
  }, [lines, record, uplift]);

  const [history, setHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    const res = await fetchAmcRenewalHistory(record.id);
    setHistory(res.success ? res.data || [] : []);
    setLoadingHistory(false);
  }, [record.id]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  const [picked, setPicked] = useState<string[]>([]);
  const [renewOpen, setRenewOpen] = useState(false);

  const active = rows.filter((r) => !r.cancelled && r.end && r.period !== "One time");
  const next = active.find((r) => r.end >= today) || active[0];
  const in90 = active.filter((r) => { const d = daysBetween(today, r.end); return d >= 0 && d <= 90; });
  const next12 = active.filter((r) => { const d = daysBetween(today, r.end); return d >= 0 && d <= 365; }).reduce((s, r) => s + r.nextCost, 0);
  const overdue = active.filter((r) => r.end < today);

  const markNotRenewing = async (r: Row) => {
    const reason = await promptAction({ title: `Stop renewing ${r.name}?`, description: "It stays active until its end date, then it is not renewed. The decision is kept in the history.", label: "Reason", placeholder: "e.g. Moved to another tool", confirmLabel: "Not renewing", tone: "warning" });
    if (reason === null) return;
    const res = await cancelAmcLine({ amcId: record.id, lineId: r.id, notes: reason || undefined, decisionDate: today });
    if (!res.success) { toast.error(res.error); return; }
    toast.success(`${r.name} won't be renewed`);
    onRefresh(); loadHistory();
  };

  const status = (r: Row) => {
    if (r.cancelled) return <AppBadge variant="neutral">Not renewing</AppBadge>;
    if (r.period === "One time") return <AppBadge variant="neutral">One time</AppBadge>;
    if (!r.end) return <AppBadge variant="warning">No end date</AppBadge>;
    const d = daysBetween(today, r.end);
    if (d < 0) return <AppBadge variant="danger">Ended {Math.abs(d)} days ago</AppBadge>;
    if (d <= 30) return <AppBadge variant="warning">{d === 0 ? "Ends today" : `${d} days left`}</AppBadge>;
    return <AppBadge variant="success">{d} days left</AppBadge>;
  };

  const renewable = (r: Row) => !r.cancelled && r.period !== "One time" && Boolean(r.end);
  const allIds = rows.filter(renewable).map((r) => r.id);

  return (
    <div className="space-y-5">
      <MetricStrip
        columns={4}
        items={[
          { id: "next", label: "Next renewal", value: next ? dmy(next.end) : "—", sublabel: next ? next.name : "Nothing to renew", tone: next && daysBetween(today, next.end) <= 30 ? "warning" : "neutral" },
          { id: "due", label: "Due in 90 days", value: String(in90.length), sublabel: in90.length ? inr(in90.reduce((s, r) => s + r.nextCost, 0), currency) : "None", tone: in90.length ? "info" : "neutral" },
          { id: "year", label: "Renewal cost, next 12 months", value: inr(next12, currency), sublabel: uplift ? `With ${uplift}% price change` : "At current prices" },
          { id: "over", label: "Ended, not renewed", value: String(overdue.length), sublabel: overdue.length ? "Renew or mark not renewing" : "All in date", tone: overdue.length ? "danger" : "success" },
        ]}
      />

      <section className="theme-card-structural overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-[15px] font-semibold text-heading">{lines.length ? "Lines and their renewal" : "Renewal"}</h2>
            <p className="text-[13px] text-muted">
              Reminders {(rules.reminder_days || []).length ? (rules.reminder_days as number[]).slice().sort((a, b) => b - a).map((d) => `${d}`).join(", ") + " days before" : "off"}
              {notice ? ` · tell the vendor ${notice} days before` : ""}
            </p>
          </div>
          {canEdit && (
            <AppButton type="button" variant="primary" size="sm" disabled={picked.length === 0 && lines.length > 0} onClick={() => { if (lines.length === 0) setPicked(["contract"]); setRenewOpen(true); }} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>
              {lines.length === 0 ? "Renew" : picked.length ? `Renew ${picked.length} selected` : "Select lines to renew"}
            </AppButton>
          )}
        </header>
        <div className="overflow-x-auto">
          <AppTable className="w-full min-w-[860px] text-[13px]">
            <AppTableHeader>
              <AppTableRow>
                {canEdit && lines.length > 0 && (
                  <AppTableHead className="w-10 px-4 py-2.5">
                    <input type="checkbox" aria-label="Select all lines" className="h-4 w-4" checked={allIds.length > 0 && picked.length === allIds.length} onChange={(e) => setPicked(e.target.checked ? allIds : [])} />
                  </AppTableHead>
                )}
                <AppTableHead className="px-4 py-2.5 font-medium">{lines.length ? "Line" : "Contract"}</AppTableHead>
                <AppTableHead className="px-3 py-2.5 font-medium">Owner</AppTableHead>
                <AppTableHead className="px-3 py-2.5 font-medium">Ends on</AppTableHead>
                <AppTableHead className="px-3 py-2.5 font-medium">Last day to cancel</AppTableHead>
                <AppTableHead className="px-3 py-2.5 font-medium">Renews every</AppTableHead>
                <AppTableHead className="px-3 py-2.5 text-right font-medium">Next cost</AppTableHead>
                <AppTableHead className="px-3 py-2.5 font-medium">Status</AppTableHead>
                {canEdit && lines.length > 0 && <AppTableHead className="px-4 py-2.5" />}
              </AppTableRow>
            </AppTableHeader>
            <AppTableBody>
              {rows.map((r) => {
                const lastCancel = r.end && notice ? addDays(r.end, -notice) : "";
                const late = lastCancel && lastCancel < today && r.end >= today;
                return (
                  <AppTableRow key={r.id} className={cn("border-t border-border", r.cancelled && "text-muted")}>
                    {canEdit && lines.length > 0 && (
                      <AppTableCell className="px-4 py-2.5">
                        <input type="checkbox" aria-label={`Select ${r.name}`} className="h-4 w-4" disabled={!renewable(r)} checked={picked.includes(r.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} />
                      </AppTableCell>
                    )}
                    <AppTableCell className="px-4 py-2.5">
                      <div className="font-medium text-foreground">{r.name}</div>
                      <div className="text-[12px] text-muted">{r.seats ? `${r.seats} ${r.seats === 1 ? "seat" : "seats"} · ` : ""}{r.autoRenew ? "Auto-renews" : "Renewed by hand"}</div>
                    </AppTableCell>
                    <AppTableCell className="px-3 py-2.5">{userName(r.ownerId)}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5 tabular">{dmy(r.end)}</AppTableCell>
                    <AppTableCell className={cn("px-3 py-2.5 tabular", late && "font-medium text-danger-text")}>{lastCancel ? dmy(lastCancel) : "—"}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5">{periodLabel(r.period)}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5 text-right tabular font-medium">{r.cancelled ? "—" : inr(r.nextCost, currency)}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5">{status(r)}</AppTableCell>
                    {canEdit && lines.length > 0 && (
                      <AppTableCell className="px-4 py-2.5 text-right">
                        {!r.cancelled && <AppButton type="button" variant="ghost" size="sm" onClick={() => markNotRenewing(r)} leftIcon={<Ban className="h-3.5 w-3.5" />}>Not renewing</AppButton>}
                      </AppTableCell>
                    )}
                  </AppTableRow>
                );
              })}
            </AppTableBody>
          </AppTable>
        </div>
      </section>

      <section className="theme-card-structural overflow-hidden">
        <header className="border-b border-border px-4 py-3">
          <h2 className="text-[15px] font-semibold text-heading">Renewal history</h2>
        </header>
        {loadingHistory ? (
          <p className="px-4 py-6 text-[13px] text-muted">Loading…</p>
        ) : history.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted">No renewals yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <AppTable className="w-full min-w-[760px] text-[13px]">
              <AppTableHeader>
                <AppTableRow>
                  <AppTableHead className="px-4 py-2.5 font-medium">Date</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">Line</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">Decision</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">Term</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 text-right font-medium">Cost</AppTableHead>
                  <AppTableHead className="px-3 py-2.5 font-medium">PO number</AppTableHead>
                  <AppTableHead className="px-4 py-2.5 font-medium">Notes</AppTableHead>
                </AppTableRow>
              </AppTableHeader>
              <AppTableBody>
                {history.map((h) => (
                  <AppTableRow key={h.id} className="border-t border-border">
                    <AppTableCell className="px-4 py-2.5 tabular">{dmy(h.renewal_date)}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5">{h.line_item_name || "Whole contract"}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5">
                      {h.decision === "CANCEL" ? <AppBadge variant="neutral">Not renewed</AppBadge> : <AppBadge variant="success">{h.is_auto ? "Auto-renewed" : "Renewed"}</AppBadge>}
                    </AppTableCell>
                    <AppTableCell className="px-3 py-2.5 tabular">{h.decision === "CANCEL" ? `Ends ${dmy(h.new_expiry)}` : `${dmy(h.previous_expiry)} → ${dmy(h.new_expiry)}`}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5 text-right tabular">{h.decision === "CANCEL" ? "—" : inr(h.renewal_cost, currency)}</AppTableCell>
                    <AppTableCell className="px-3 py-2.5">{h.po_number || "—"}</AppTableCell>
                    <AppTableCell className="px-4 py-2.5 text-muted">{h.notes || "—"}</AppTableCell>
                  </AppTableRow>
                ))}
              </AppTableBody>
            </AppTable>
          </div>
        )}
      </section>

      {renewOpen && (
        <RenewDialog
          rows={rows.filter((r) => picked.includes(r.id))}
          currency={currency}
          onClose={() => { setRenewOpen(false); if (lines.length === 0) setPicked([]); }}
          onSubmit={async (v) => {
            const res = await renewAmcLines({ amcId: record.id, lineIds: lines.length ? picked : [], overrides: v.overrides, poNumber: v.po, notes: v.notes, renewalDate: v.date });
            if (!res.success) { toast.error(res.error); return false; }
            toast.success(res.data?.renewed === 1 ? "Renewed" : `${res.data?.renewed} lines renewed`);
            setPicked([]); setRenewOpen(false); onRefresh(); loadHistory();
            return true;
          }}
        />
      )}
    </div>
  );
}

function RenewDialog({ rows, currency, onClose, onSubmit }: {
  rows: Row[];
  currency: string;
  onClose: () => void;
  onSubmit: (v: { date: string; po?: string; notes?: string; overrides: Record<string, { newEnd?: string; cost?: number; seats?: number }> }) => Promise<boolean>;
}) {
  const [date, setDate] = useState(todayIST());
  const [po, setPo] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [vals, setVals] = useState<Record<string, { newEnd: string; cost: string; seats: string }>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, { newEnd: nextEnd(r.end, r.period), cost: String(r.nextCost), seats: r.seats ? String(r.seats) : "" }]))
  );
  const total = rows.reduce((s, r) => s + (parseFloat(vals[r.id]?.cost) || 0), 0);

  const submit = async () => {
    for (const r of rows) {
      const v = vals[r.id];
      if (!v?.newEnd || v.newEnd <= r.end) { toast.error(`${r.name}: the new end date must be after ${dmy(r.end)}.`); return; }
    }
    setBusy(true);
    const overrides = Object.fromEntries(rows.map((r) => [r.id, { newEnd: vals[r.id].newEnd, cost: parseFloat(vals[r.id].cost) || 0, seats: parseInt(vals[r.id].seats) || undefined }]));
    await onSubmit({ date, po: po || undefined, notes: notes || undefined, overrides });
    setBusy(false);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Renew {rows.length === 1 ? rows[0].name : `${rows.length} lines`}</DialogTitle>
          <DialogDescription>Each line gets its own renewal and invoice.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] space-y-2 overflow-y-auto">
          {rows.map((r) => (
            <div key={r.id} className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3 md:grid-cols-[1fr_150px_90px_140px]">
              <div className="col-span-2 md:col-span-1">
                <div className="text-[13px] font-medium text-foreground">{r.name}</div>
                <div className="text-[12px] text-muted">Now ends {dmy(r.end)} · {periodLabel(r.period)}</div>
              </div>
              <FormField label="New end date"><AppInput type="date" value={vals[r.id].newEnd} min={r.end ? addDays(r.end, 1) : undefined} onChange={(e) => setVals((p) => ({ ...p, [r.id]: { ...p[r.id], newEnd: e.target.value } }))} /></FormField>
              <FormField label="Seats"><AppInput type="number" min="0" value={vals[r.id].seats} onChange={(e) => setVals((p) => ({ ...p, [r.id]: { ...p[r.id], seats: e.target.value } }))} /></FormField>
              <FormField label="Cost"><AppInput type="number" min="0" step="0.01" value={vals[r.id].cost} onChange={(e) => setVals((p) => ({ ...p, [r.id]: { ...p[r.id], cost: e.target.value } }))} className="text-right tabular" /></FormField>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <FormField label="Renewal date" required><AppInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
          <FormField label="PO number"><AppInput value={po} onChange={(e) => setPo(e.target.value)} /></FormField>
          <FormField label="Notes" full><AppTextarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        </div>
        <DialogFooter className="items-center">
          <span className="mr-auto text-[13px] text-muted">Total {inr(total, currency)}</span>
          <AppButton type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</AppButton>
          <AppButton type="button" variant="primary" onClick={submit} disabled={busy} leftIcon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}>Renew</AppButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
