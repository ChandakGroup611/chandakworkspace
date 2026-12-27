/**
 * AMC & subscription lines: one vendor agreement, many purchases, each with its own dates,
 * renewal period, auto-renew choice and owner. Lines are stored in software_amc.solution_line_items
 * (JSON). Older lines used purchaseDate / expiryDate; new ones also write startDate / endDate,
 * and both pairs are kept in step so older screens and the renewal job read the same dates.
 */

export type LineType = "AMC / support" | "Licence" | "Subscription" | "Add-on" | "Service" | "Hardware";
export const LINE_TYPES: LineType[] = ["AMC / support", "Licence", "Subscription", "Add-on", "Service", "Hardware"];

/** Value saved, label shown. Values match calculate_next_expiry() in the database. */
export const RENEWAL_PERIODS: { value: string; label: string; months: number }[] = [
  { value: "Monthly", label: "Monthly", months: 1 },
  { value: "Quarterly", label: "Quarterly", months: 3 },
  { value: "Half-Yearly", label: "Half-yearly", months: 6 },
  { value: "Yearly", label: "Yearly", months: 12 },
  { value: "2 Years", label: "2 years", months: 24 },
  { value: "3 Years", label: "3 years", months: 36 },
  { value: "One time", label: "One time (no renewal)", months: 0 },
];

export const REMINDER_DAY_OPTIONS = [90, 60, 30, 15, 7, 1];

export interface AmcLine {
  id: string;
  resolutionName: string;
  remark: string;
  lineType?: LineType | string;
  qty: number;
  rate: number;
  discount: number;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  netAmount: number;
  startDate?: string;
  endDate?: string;
  /** Older names for the same two dates. */
  purchaseDate?: string;
  expiryDate?: string;
  putToUseDate?: string;
  customRenewalDate?: string;
  renewalPeriodType?: string;
  autoRenew?: boolean;
  ownerId?: string;
  departmentId?: string;
  licenseKey?: string;
  lineStatus?: "Active" | "Cancelled";
  isLineItemWise?: boolean;
  [key: string]: unknown;
}

export interface RenewalRules {
  reminder_days?: number[];
  notice_days?: number;
  price_uplift_pct?: number;
  needs_approval?: boolean;
  approver_id?: string;
}

export const DEFAULT_RULES: Required<Pick<RenewalRules, "reminder_days" | "notice_days" | "price_uplift_pct" | "needs_approval">> = {
  reminder_days: [30, 7],
  notice_days: 30,
  price_uplift_pct: 0,
  needs_approval: false,
};

export const lineId = () => Math.random().toString(36).slice(2, 11);

const d10 = (v: unknown) => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
};

export const lineStart = (l: Partial<AmcLine>) => d10(l.startDate) || d10(l.purchaseDate);
export const lineEnd = (l: Partial<AmcLine>) => d10(l.endDate) || d10(l.expiryDate) || d10(l.customRenewalDate);

/** Recalculate GST and net from qty, rate, discount and the GST percentages. */
export function priceLine<T extends Partial<AmcLine>>(l: T): T {
  const qty = Number(l.qty) || 0;
  const rate = Number(l.rate) || 0;
  const taxable = Math.max(0, qty * rate - (Number(l.discount) || 0));
  const cg = +(taxable * ((Number(l.cgstPercent) || 0) / 100)).toFixed(2);
  const sg = +(taxable * ((Number(l.sgstPercent) || 0) / 100)).toFixed(2);
  const ig = +(taxable * ((Number(l.igstPercent) || 0) / 100)).toFixed(2);
  return { ...l, cgstAmount: cg, sgstAmount: sg, igstAmount: ig, netAmount: +(taxable + cg + sg + ig).toFixed(2) };
}

export const lineTaxable = (l: Partial<AmcLine>) => Math.max(0, (Number(l.qty) || 0) * (Number(l.rate) || 0) - (Number(l.discount) || 0));
export const lineGst = (l: Partial<AmcLine>) => (Number(l.cgstAmount) || 0) + (Number(l.sgstAmount) || 0) + (Number(l.igstAmount) || 0);

/** Read lines from a record, filling in every field so the editor never sees undefined. */
export function normaliseLines(raw: unknown): AmcLine[] {
  let arr: any[] = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === "string") {
    try { const p = JSON.parse(raw); if (Array.isArray(p)) arr = p; } catch { /* not JSON */ }
  }
  return arr.map((it: any, idx: number) => ({
    ...it,
    id: String(it?.id || `line-${idx}-${lineId()}`),
    resolutionName: String(it?.resolutionName || ""),
    remark: String(it?.remark || ""),
    lineType: it?.lineType || "",
    qty: Number(it?.qty ?? 1),
    rate: Number(it?.rate ?? 0),
    discount: Number(it?.discount ?? 0),
    cgstPercent: Number(it?.cgstPercent ?? 0),
    cgstAmount: Number(it?.cgstAmount ?? 0),
    sgstPercent: Number(it?.sgstPercent ?? 0),
    sgstAmount: Number(it?.sgstAmount ?? 0),
    igstPercent: Number(it?.igstPercent ?? 0),
    igstAmount: Number(it?.igstAmount ?? 0),
    netAmount: Number(it?.netAmount ?? 0),
    startDate: lineStart(it),
    endDate: lineEnd(it),
    renewalPeriodType: it?.renewalPeriodType || "",
    autoRenew: Boolean(it?.autoRenew),
    ownerId: it?.ownerId || "",
    departmentId: it?.departmentId || "",
    licenseKey: it?.licenseKey || "",
    lineStatus: it?.lineStatus === "Cancelled" ? "Cancelled" : "Active",
  }));
}

/** Lines ready to save: both date pairs written, prices recalculated. */
export function linesForSave(lines: AmcLine[], isLineItemWise: boolean): AmcLine[] {
  return lines.map((l) => {
    const p = priceLine(l);
    const start = lineStart(l);
    const end = lineEnd(l);
    return {
      ...p,
      startDate: start,
      endDate: end,
      purchaseDate: start,
      expiryDate: end,
      customRenewalDate: end,
      isLineItemWise,
    };
  });
}

export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return "";
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const periodMonths = (period?: string | null) => RENEWAL_PERIODS.find((p) => p.value === period)?.months ?? 12;

/** Next end date after a renewal, same rule as the database job. */
export function nextEnd(end: string, period?: string | null): string {
  if (!end) return "";
  const m = periodMonths(period || "Yearly");
  return addMonths(end, m || 12);
}

/** End date from a start date and period: start + period − 1 day. */
export function endFromStart(start: string, period?: string | null): string {
  const m = periodMonths(period || "Yearly");
  if (!start || !m) return "";
  return addDays(addMonths(start, m), -1);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso + "T00:00:00Z");
  const b = Date.parse(toIso + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

/** Money with ₹ and Indian grouping: ₹6,96,377 (paise only when present). */
export function inr(n: number | null | undefined, currency = "INR"): string {
  const v = Number(n) || 0;
  const sym = currency === "USD" ? "$" : currency === "EUR" ? "€" : "₹";
  const hasPaise = Math.round(v * 100) % 100 !== 0;
  return `${v < 0 ? "−" : ""}${sym}${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: hasPaise ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** 07 Dec 2026 */
export function dmy(iso?: string | null): string {
  const s = d10(iso);
  if (!s) return "—";
  const [y, m, d] = s.split("-").map(Number);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return `${String(d).padStart(2, "0")} ${mon} ${y}`;
}

export type LedgerKind = "ADVANCE" | "INVOICE" | "PAYMENT" | "CREDIT_NOTE";
export const LEDGER_LABEL: Record<LedgerKind, string> = {
  ADVANCE: "Advance",
  INVOICE: "Invoice",
  PAYMENT: "Payment",
  CREDIT_NOTE: "Credit note",
};
export const PAYMENT_METHODS = ["NEFT / RTGS", "Cheque", "UPI", "Card", "Cash", "Advance adjusted"];
