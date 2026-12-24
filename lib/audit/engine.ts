import { signPortalEngineToken } from "@/lib/dashboards/access";
import type { AuditAuthContext } from "@/lib/permissions/modules/audit";

const DEFAULT_AUDIT_ENGINE_URL = "https://v9tbp89l-8087.inc1.devtunnels.ms";

export interface AuditCatalogItem {
  query_key: string;
  source: "IN4" | "SFDC";
  title: string;
  description: string;
  requires_hr: boolean;
}

export interface AuditEngineStatus {
  version: number;
  data_ready: boolean;
  sfdc_ready: boolean;
  in4_ready: boolean;
  sfdc_refreshed_at: string | null;
  in4_refreshed_at: string | null;
  sfdc_error: string | null;
  in4_error: string | null;
  in4_query_errors?: Record<string, string>;
  sfdc_warnings?: Record<string, string>;
  sfdc_counts: Record<string, number>;
  in4_counts: Record<string, number>;
}

export interface AuditQueryResult {
  query_key: string;
  source: "IN4" | "SFDC";
  columns: string[];
  rows: Record<string, unknown>[];
  total_rows: number;
  returned_rows: number;
  summary: Record<string, unknown>;
  fetched_at: string;
  sha256_hash: string;
}

export interface AuditRuleParamSchema {
  name: string;
  type: string;
  default: unknown;
  label: string;
}

export interface AuditRuleDescriptor {
  rule_key: string;
  version: string;
  source: "IN4" | "SFDC" | "IN4+SFDC";
  title: string;
  description: string;
  params_schema: AuditRuleParamSchema[];
}

export interface AuditRuleExceptionItem {
  record_key: string;
  amount_inr: number;
  party_name: string;
  project: string;
  company: string;
  txn_date: string | null;
  record: Record<string, unknown>;
}

export interface AuditRuleRunResult {
  rule_key: string;
  rule_version: string;
  source: "IN4" | "SFDC" | "IN4+SFDC";
  period_from: string;
  period_to: string;
  population_count: number;
  exception_count: number;
  exception_amount_inr: number;
  exceptions: AuditRuleExceptionItem[];
  query_hash: string;
  engine_build?: string;
}

export const STARTER_RULES_FALLBACK: AuditRuleDescriptor[] = [
  {
    rule_key: "PAY_NO_BANK_CLEARANCE",
    version: "1.0",
    source: "IN4",
    title: "Paid Bills Without Cleared Bank Payment",
    description: "Paid expense bills with zero cleared Finance_Part_Payment_Details rows (status 85).",
    params_schema: [
      { name: "it_only", type: "boolean", default: true, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "DUP_VENDOR_INVOICE",
    version: "1.0",
    source: "IN4",
    title: "Duplicate Vendor Invoice Numbers",
    description: "Same vendor + normalized invoice number + FY appearing on multiple valid expense bills.",
    params_schema: [
      { name: "it_only", type: "boolean", default: true, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "DUE_BEFORE_INVOICE",
    version: "1.0",
    source: "IN4",
    title: "Payment Due Date Missing or Before Invoice Date",
    description: "Valid expense bills where payment_due_date is blank or earlier than invoice_date.",
    params_schema: [
      { name: "it_only", type: "boolean", default: true, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "BILLED_ABOVE_WO",
    version: "1.0",
    source: "IN4",
    title: "Billed Gross Exceeds Work Order Gross",
    description: "Approved work orders where cumulative valid billed gross exceeds WO gross beyond tolerance.",
    params_schema: [
      { name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" },
      { name: "it_only", type: "boolean", default: true, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "BILLED_WITHOUT_BUDGET",
    version: "1.0",
    source: "IN4",
    title: "Expense Billed Without Approved Budget",
    description: "Company × expense sub type heads with approved bills in period but zero approved budget.",
    params_schema: [
      { name: "it_only", type: "boolean", default: true, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "OVER_BUDGET_HEAD",
    version: "1.0",
    source: "IN4",
    title: "Expense Head Billed Over Approved Budget",
    description: "Company × expense sub type heads where billed gross exceeds approved budget + tolerance.",
    params_schema: [
      { name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" },
      { name: "it_only", type: "boolean", default: true, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  // Rules 7-13: IN4 Governance, Tax, Payables & Access/SoD
  {
    rule_key: "TDS_NOT_DEDUCTED",
    version: "1.0",
    source: "IN4",
    title: "TDS Not Deducted Above Threshold",
    description: "Approved non-bank-charge vendor bills >= threshold (₹30,000) with zero TDS tax line.",
    params_schema: [
      { name: "min_bill_inr", type: "number", default: 30000.0, label: "Minimum bill gross (INR)" },
      { name: "it_only", type: "boolean", default: false, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "ADVANCE_OVER_ADJUSTED",
    version: "1.0",
    source: "IN4",
    title: "Advance Recovery Exceeds Advance Paid",
    description: "Vendor advances where cumulative recovery exceeds payable advance.",
    params_schema: [
      { name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "STALE_APPROVED_UNPAID",
    version: "1.0",
    source: "IN4",
    title: "Stale Approved Unpaid Expense Bills",
    description: "Approved bills with open outstanding balance aged past threshold days.",
    params_schema: [
      { name: "stale_days", type: "number", default: 30, label: "Aging threshold (days)" },
      { name: "tolerance_inr", type: "number", default: 1.0, label: "Minimum outstanding (INR)" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "DOA_APPROVAL_LIMIT",
    version: "1.0",
    source: "IN4",
    title: "Approver Exceeded DoA Value Slab",
    description: "Expense bills approved above the approver's Staffing.ENTITY_WORK_FLOW limit or without a role.",
    params_schema: [
      { name: "include_unmapped", type: "boolean", default: true, label: "Flag missing workflow DoA role" },
      { name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "SOD_CREATE_AND_APPROVE",
    version: "1.0",
    source: "IN4",
    title: "Segregation of Duties: Creator Same as Approver",
    description: "Valid expense bills where EXPENSE_APPROVAL_AUDIT ACTED_BY equals the bill creator.",
    params_schema: [
      { name: "it_only", type: "boolean", default: false, label: "Restrict to IT expense types" },
      { name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" },
    ],
  },
  {
    rule_key: "INACTIVE_WITH_ACCESS",
    version: "1.0",
    source: "IN4",
    title: "Inactive / Locked Users Retaining ERP Roles",
    description: "Inactive or locked HR.TBLEMPLOYEEPROFILE users still flagged as ApplicationUser or holding roles.",
    params_schema: [{ name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" }],
  },
  {
    rule_key: "DORMANT_PRIVILEGED",
    version: "1.0",
    source: "IN4",
    title: "Dormant Privileged ERP Accounts",
    description: "Active privileged/multi-role users who have had no login for >= dormant_days.",
    params_schema: [
      { name: "dormant_days", type: "number", default: 90, label: "Dormancy threshold (days)" },
      { name: "many_roles_threshold", type: "number", default: 4, label: "Excessive roles count" },
    ],
  },
  // Rules 14-18: Salesforce & SFDC+IN4
  {
    rule_key: "SF_CANCEL_NO_REFUND",
    version: "1.0",
    source: "SFDC",
    title: "Cancelled Bookings With Unrefunded Collections",
    description: "Cancelled bookings with collections > ₹1,000 not marked refunded beyond pending_days.",
    params_schema: [
      { name: "pending_days", type: "number", default: 15, label: "Pending refund days" },
      { name: "tolerance_inr", type: "number", default: 1000.0, label: "Minimum collection (INR)" },
      { name: "project", type: "string", default: "ALL", label: "Project filter" },
    ],
  },
  {
    rule_key: "SF_IN4_VALUE_MISMATCH",
    version: "1.0",
    source: "IN4+SFDC",
    title: "Salesforce vs IN4 Customer Collection Variance",
    description: "Bookings where SFDC Total_Overall_Collection__c differs from IN4 received beyond tolerance.",
    params_schema: [
      { name: "tolerance_inr", type: "number", default: 1000.0, label: "Variance tolerance (INR)" },
      { name: "project", type: "string", default: "ALL", label: "Project filter" },
    ],
  },
  {
    rule_key: "SF_DISHONOURED_REPEAT",
    version: "1.0",
    source: "SFDC",
    title: "Repeat / High-Value Dishonored Customer Receipts",
    description: "Bookings with repeat dishonored receipts or a single bounced cheque >= threshold.",
    params_schema: [
      { name: "min_bounces", type: "number", default: 2, label: "Minimum bounces" },
      { name: "single_bounce_inr", type: "number", default: 500000.0, label: "Single bounce alert (INR)" },
    ],
  },
  {
    rule_key: "SF_CP_TAG_MISMATCH",
    version: "1.0",
    source: "SFDC",
    title: "Channel Partner Missing or Changed From Enquiry",
    description: "Active bookings missing Channel_Partner1__c when Opportunity had a partner or switched CP.",
    params_schema: [{ name: "project", type: "string", default: "ALL", label: "Project filter" }],
  },
  {
    rule_key: "SF_BOOKED_NOT_REGISTERED",
    version: "1.0",
    source: "SFDC",
    title: "Collected >=10% Without Agreement Registration",
    description: "Active bookings >=10% collected aged past max_days_to_register without Registration_Date__c.",
    params_schema: [
      { name: "max_days_to_register", type: "number", default: 90, label: "Days since booking" },
      { name: "min_collection_pct", type: "number", default: 0.1, label: "Min collection ratio" },
    ],
  },
  // Rules P1-P12: RERA Escrow, Engineering CTC, Leasing & Disbursements
  {
    rule_key: "RERA_PAYEE_NOT_ALLOWED",
    version: "1.0",
    source: "IN4",
    title: "RERA 70% Escrow Payee Type Violation",
    description: "Cleared payments from RERA 70% accounts to disallowed vendor categories.",
    params_schema: [
      { name: "allowed_vendor_types", type: "number[]", default: [1, 2, 3, 4], label: "Allowed VendorTypes" },
      { name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" },
    ],
  },
  {
    rule_key: "RERA_OTHER_PROJECT",
    version: "1.0",
    source: "IN4",
    title: "Cross-Project RERA Escrow Diversion",
    description: "Cleared RERA disbursements whose header Project differs from the RERA bank account project.",
    params_schema: [{ name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" }],
  },
  {
    rule_key: "RERA_ACCOUNT_LARGE_OR_ROUND",
    version: "1.0",
    source: "IN4",
    title: "RERA Large or Round-Sum Disbursements",
    description: "Cleared RERA bank account withdrawals >= ₹25L or exact ₹1L multiples.",
    params_schema: [
      { name: "large_inr", type: "number", default: 2500000.0, label: "Large withdrawal (INR)" },
      { name: "round_min_inr", type: "number", default: 100000.0, label: "Minimum round lakh (INR)" },
    ],
  },
  {
    rule_key: "CTC_PAID_ABOVE_CERTIFIED",
    version: "1.0",
    source: "IN4",
    title: "Contractor RA Payments Above Certified Net",
    description: "Engineering RA certificates where cleared bank payments exceed certified payable.",
    params_schema: [{ name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" }],
  },
  {
    rule_key: "CTC_PAID_ABOVE_WO",
    version: "1.0",
    source: "IN4",
    title: "Engineering WO Cumulative Payments Above WO Value",
    description: "Engineering Work Orders where cumulative cleared payments exceed WO gross value.",
    params_schema: [{ name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" }],
  },
  {
    rule_key: "CTC_PAYMENT_NO_CERT",
    version: "1.0",
    source: "IN4",
    title: "Engineering Payment Without Valid Certificate",
    description: "Cleared Engg RA or Advance payments missing CertificateId or linked to cancelled cert.",
    params_schema: [{ name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" }],
  },
  {
    rule_key: "LEASE_PAYMENT_CHECKS",
    version: "1.0",
    source: "IN4",
    title: "Commercial Leasing Owner & Brokerage Payout Checks",
    description: "BI Rental payouts with missing TDS >= ₹50k, net > payable, or cancelled payout.",
    params_schema: [{ name: "min_tds_inr", type: "number", default: 50000.0, label: "Minimum lease TDS threshold (INR)" }],
  },
  {
    rule_key: "PAID_BEFORE_BILL",
    version: "1.0",
    source: "IN4",
    title: "Bank Payment Cleared Before Bill Date",
    description: "Non-advance cleared bank payments whose payment date precedes BillDate.",
    params_schema: [{ name: "min_early_days", type: "number", default: 1, label: "Minimum days earlier" }],
  },
  {
    rule_key: "PAID_ABOVE_PAYABLE",
    version: "1.0",
    source: "IN4",
    title: "Bank Payment Input Exceeds Line Payable Amount",
    description: "Cleared Finance_Part_Payment_Details rows where InputAmount exceeds PayableAmount.",
    params_schema: [{ name: "tolerance_inr", type: "number", default: 1.0, label: "Tolerance (INR)" }],
  },
  {
    rule_key: "DUPLICATE_PAYMENT",
    version: "1.0",
    source: "IN4",
    title: "Duplicate Cleared Bank Disbursements",
    description: "Multiple cleared payments for the same company + vendor + bill number + rounded amount.",
    params_schema: [{ name: "company_ids", type: "number[]", default: [], label: "IN4 Company IDs" }],
  },
  {
    rule_key: "CHEQUE_NOT_SIGNED_OFF",
    version: "1.0",
    source: "IN4",
    title: "High-Value Payment Missing Cheque Sign-Off",
    description: "Cleared/processed payments >= ₹50k with IsChequeSignoff = 0.",
    params_schema: [{ name: "min_amount_inr", type: "number", default: 50000.0, label: "Minimum amount (INR)" }],
  },
  {
    rule_key: "PAYMENT_STATUS_REVERSAL",
    version: "1.0",
    source: "IN4",
    title: "Un-Cleared / Reversed / Dishonored Bank Payments",
    description: "Non-cancelled payment lines remaining un-cleared past pending_days or reversed.",
    params_schema: [{ name: "pending_days", type: "number", default: 15, label: "Aging threshold (days)" }],
  },
  {
    rule_key: "OUTLIER_VENDOR_PAYMENT",
    version: "1.0",
    source: "IN4",
    title: "Statistical Outlier Payment Per Vendor",
    description: "Cleared/processed bank payments exceeding a vendor's leave-one-out historical mean by >= 2.5 standard deviations.",
    params_schema: [
      { name: "z_threshold", type: "number", default: 2.5, label: "Minimum Z-score" },
      { name: "min_history", type: "number", default: 4, label: "Minimum vendor payments" },
      { name: "min_amount_inr", type: "number", default: 25000.0, label: "Minimum amount (INR)" },
    ],
  },
  {
    rule_key: "NEW_VENDOR_LARGE_FIRST_PAY",
    version: "1.0",
    source: "IN4",
    title: "New Vendor With Large First Payment",
    description: "Vendors with zero prior history in trailing lookback receiving a first-day disbursement >= threshold.",
    params_schema: [
      { name: "large_first_inr", type: "number", default: 200000.0, label: "Large first-payment threshold (INR)" },
      { name: "history_days", type: "number", default: 730, label: "Vendor history lookback (days)" },
    ],
  },
  {
    rule_key: "WEEKEND_HOLIDAY_POSTING",
    version: "1.0",
    source: "IN4",
    title: "Weekend or Holiday Bank Payment Posting",
    description: "Processed/cleared bank payments recorded on Saturday, Sunday, or gazetted holidays above minimum amount.",
    params_schema: [{ name: "min_amount_inr", type: "number", default: 10000.0, label: "Minimum amount (INR)" }],
  },
];

export function auditEngineUrl(): string {
  const raw = (process.env.DASHBOARD_ENGINE_URL_AUDIT || DEFAULT_AUDIT_ENGINE_URL)
    .trim()
    .replace(/\/+$/, "");
  if (!raw.startsWith("https://") && !raw.startsWith("http://")) {
    return DEFAULT_AUDIT_ENGINE_URL;
  }
  return raw;
}

function mapAuditPermsForEngine(auth: AuditAuthContext): string[] {
  const p = new Set(auth.permissions);
  const out = new Set<string>(["view"]);
  if (auth.isSuperAdmin || auth.isAuditAdmin || p.has("AUDIT_DATA_ACCESS")) {
    out.add("details");
    out.add("export");
  }
  if (auth.isSuperAdmin || auth.isAuditAdmin || p.has("AUDIT_HR_DATA_ACCESS")) {
    out.add("hr");
  }
  if (auth.isSuperAdmin || auth.isAuditAdmin || p.has("AUDIT_SETTINGS")) {
    out.add("admin");
  }
  return Array.from(out);
}

/**
 * Server-side client for the Audit Lens Data Engine (port 8087 via Dev Tunnel).
 * Signs a short-lived HS256 JWT (aud = "audit") using DASHBOARD_PROXY_SECRET.
 * Never expose the engine URL or token to browser components.
 */
async function sendAuditEngineRequest<T>(
  path: string,
  user: { id: string; email: string; name: string },
  perms: string[],
  options: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {}
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const base = auditEngineUrl();
  const safePath = path.startsWith("/") ? path : `/${path}`;
  let token: string;
  try {
    token = signPortalEngineToken("audit", user, { perms, companies: null });
  } catch (err: unknown) {
    return {
      ok: false,
      status: 503,
      error: err instanceof Error ? err.message : "DASHBOARD_PROXY_SECRET is not configured.",
    };
  }

  const headers: Record<string, string> = {
    "X-Portal-Auth": token,
    "x-tunnel-skip-antiphishing-page": "true",
    Accept: "application/json",
  };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  try {
    const res = await fetch(`${base}${safePath}`, {
      method: options.method || (body ? "POST" : "GET"),
      headers,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: parsed?.message || parsed?.error || `Audit engine returned HTTP ${res.status}`,
      };
    }
    return { ok: true, data: parsed as T };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : "connection failed";
    return {
      ok: false,
      status: 502,
      error: `Audit Lens Data Engine is unreachable (${detail}). Confirm the engine task and Dev Tunnel (port 8087) are running.`,
    };
  }
}

export async function callAuditEngine<T>(
  path: string,
  auth: AuditAuthContext,
  options: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {}
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  return sendAuditEngineRequest<T>(
    path,
    {
      id: auth.userId,
      email: (auth.email || `${auth.userId}@chandakgroup.local`).toLowerCase(),
      name: auth.fullName,
    },
    mapAuditPermsForEngine(auth),
    options
  );
}

/**
 * Trusted server/cron caller for executing approved automated rules (requires engine `admin` perm).
 * Only invoke from CRON_SECRET-authenticated routes or RBAC-gated rule execution actions.
 */
export async function callAuditEngineService<T>(
  path: string,
  actor: { id: string; email: string; name: string },
  options: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {}
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  return sendAuditEngineRequest<T>(
    path,
    actor,
    ["view", "details", "export", "admin"],
    options
  );
}
