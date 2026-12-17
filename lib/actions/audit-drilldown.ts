"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireAudit, type AuditAuthContext } from "@/lib/permissions/modules/audit";
import { callAuditEngine } from "@/lib/audit/engine";
import { loadAuditProjectMatchers } from "@/lib/audit/trail";
import { isAuditExceptionInUserScope } from "@/lib/audit/live-summary";

export interface AuditDatasetMeta {
  key: string;
  label: string;
  source: "IN4" | "SFDC" | "IN4+SFDC";
  id_col: string;
  kind: string;
  amount_col: string | null;
  columns: string[];
  default: string[];
  quick: string[];
}

export interface AuditPresetMeta {
  key: string;
  dataset: string;
  label: string;
  description: string;
}

export interface AuditDatasetGroupRow {
  group: string;
  count: number;
  amount: number;
}

export interface AuditDatasetViewResult {
  ok: boolean;
  error?: string;
  dataset: string;
  label: string;
  source: string;
  id_col: string;
  kind: string;
  amount_col: string | null;
  columns: string[];
  default_columns: string[];
  selected_columns: string[] | null;
  quick_columns: string[];
  quick_options: Record<string, string[]>;
  total_rows: number;
  returned_rows: number;
  total_amount_inr: number;
  rows: Array<Record<string, unknown>>;
  grouped: AuditDatasetGroupRow[];
}

export interface AuditRecordLink {
  kind: string;
  id: string;
  title: string;
  subtitle?: string;
  date?: string | null;
  status?: string | null;
  amount?: number | null;
}

export interface AuditRecordFinding {
  rule_key: string;
  severity: string;
  amount_at_risk: number;
  reason: string;
  source?: "ENGINE" | "AI_TRIAGE";
  exception_id?: string;
  ai_risk_score?: number | null;
  feedback_status?: string | null;
}

export interface AuditRecordDetail {
  kind: string;
  id: string;
  kicker: string;
  title: string;
  metrics: Array<{ label: string; value: unknown; is_currency?: boolean }>;
  fields: Record<string, unknown>;
  history: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  parent: AuditRecordLink | null;
  related: AuditRecordLink[];
  audit_findings: AuditRecordFinding[];
}

export interface AuditChainStage {
  stage: string;
  kind: string;
  id: string;
  no: string;
  date?: string | null;
  status?: string;
  amount?: number;
}

export interface AuditChainTrackerStep {
  step: string;
  state: "done" | "current" | "todo" | string;
  date?: string | null;
}

export interface AuditChainDocument {
  kind: string;
  id: string;
  doc: string;
  no: string;
  date?: string | null;
  status?: string;
  amount?: number;
}

export interface AuditChainResult {
  root: { kind: string; id: string; title: string };
  stages: AuditChainStage[];
  tracker: AuditChainTrackerStep[];
  documents: AuditChainDocument[];
}

export interface AuditLookupMatch {
  kind: string;
  id: string;
  title: string;
  subtitle: string;
  amount: number;
}

export interface AuditLookupResult {
  ok: boolean;
  error?: string;
  mode: "empty" | "single" | "multi";
  root: { kind: string; id: string; title: string } | null;
  matches: AuditLookupMatch[];
  cards: AuditChainStage[];
}

async function resolveEngineScope(auth: AuditAuthContext): Promise<{
  allowed_companies?: string[];
  allowed_projects?: string[];
  isScoped: boolean;
}> {
  const scope = auth.moduleRole?.scope;
  if (auth.isAuditAdmin || !scope || scope.type === "all") {
    return { isScoped: false };
  }

  const extra = scope as unknown as {
    company_ids?: string[];
    project_ids?: string[];
  };
  const projIds = Array.isArray(extra.project_ids) ? extra.project_ids.map(String) : [];
  const companyIds = Array.isArray(extra.company_ids) ? extra.company_ids.map(String) : undefined;

  if (projIds.length === 0) {
    return {
      allowed_companies: companyIds && companyIds.length > 0 ? companyIds : undefined,
      isScoped: Boolean(companyIds && companyIds.length > 0),
    };
  }

  const matchers = await loadAuditProjectMatchers();
  const names = matchers
    .filter((m) => projIds.includes(String(m.id)))
    .flatMap((m) => [m.name, m.code])
    .filter((s) => Boolean(s && s.trim().length >= 2));

  return {
    allowed_companies: companyIds && companyIds.length > 0 ? companyIds : undefined,
    allowed_projects: Array.from(new Set(names)),
    isScoped: true,
  };
}

export async function fetchAuditDatasetPresetsAction(): Promise<{
  ok: boolean;
  error?: string;
  presets: AuditPresetMeta[];
  datasets: AuditDatasetMeta[];
}> {
  const auth = await requireAudit("AUDIT_DATA_ACCESS");
  const res = await callAuditEngine<{
    presets: AuditPresetMeta[];
    datasets: AuditDatasetMeta[];
  }>("/api/details/presets", auth, { method: "GET", timeoutMs: 12000 });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || "Unable to load Audit Lens dataset presets",
      presets: [],
      datasets: [],
    };
  }
  return {
    ok: true,
    presets: res.data?.presets || [],
    datasets: res.data?.datasets || [],
  };
}

export async function fetchAuditDatasetAction(params: {
  dataset: string;
  preset?: string | null;
  filters?: Record<string, string>;
  col_filters?: Record<string, string>;
  search?: string;
  sort?: { col: string; asc: boolean } | null;
  group_by?: string | null;
  columns?: string[] | null;
  limit?: number;
}): Promise<AuditDatasetViewResult> {
  const auth = await requireAudit("AUDIT_DATA_ACCESS");
  const scope = await resolveEngineScope(auth);

  const res = await callAuditEngine<AuditDatasetViewResult>("/api/details", auth, {
    method: "POST",
    timeoutMs: 20000,
    body: {
      dataset: params.dataset,
      preset: params.preset || undefined,
      filters: params.filters || {},
      col_filters: params.col_filters || {},
      search: params.search || "",
      sort: params.sort || undefined,
      group_by: params.group_by || undefined,
      columns: params.columns || undefined,
      limit: params.limit || 500,
      ...(scope.allowed_companies ? { allowed_companies: scope.allowed_companies } : {}),
      ...(scope.allowed_projects !== undefined ? { allowed_projects: scope.allowed_projects } : {}),
    },
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || "Audit Lens engine could not load dataset",
      dataset: params.dataset,
      label: params.dataset,
      source: "IN4",
      id_col: "id",
      kind: "bill",
      amount_col: null,
      columns: [],
      default_columns: [],
      selected_columns: null,
      quick_columns: [],
      quick_options: {},
      total_rows: 0,
      returned_rows: 0,
      total_amount_inr: 0,
      rows: [],
      grouped: [],
    };
  }
  return { ...res.data, ok: true };
}

export async function fetchAuditRecordAction(
  kind: string,
  id: string
): Promise<{ ok: boolean; error?: string; record?: AuditRecordDetail }> {
  const auth = await requireAudit("AUDIT_DATA_ACCESS");
  const scope = await resolveEngineScope(auth);

  const res = await callAuditEngine<AuditRecordDetail>("/api/record", auth, {
    method: "POST",
    timeoutMs: 15000,
    body: {
      kind,
      id,
      ...(scope.allowed_companies ? { allowed_companies: scope.allowed_companies } : {}),
      ...(scope.allowed_projects !== undefined ? { allowed_projects: scope.allowed_projects } : {}),
    },
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || `Record ${kind}:${id} not found or outside your scope`,
    };
  }

  const record = res.data;
  const fields = record.fields || {};
  const matchTokens = new Set<string>(
    [
      id,
      fields.expense_no,
      fields.wo_number,
      fields.invoice_no,
      fields.instrument_no,
      fields.booking_no,
      fields.receipt_no,
      fields.cert_no,
    ]
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
      .map((v) => String(v).trim().toLowerCase())
  );

  // Merge Supabase persisted audit_exceptions (AI triage scores & feedback) strictly within user scope
  try {
    const [excRes, matchers] = await Promise.all([
      supabaseAdmin
        .from("audit_exceptions")
        .select("id, rule_key, severity, amount_inr, record_key, department_id, project_id, project, ai_triage, auditor_feedback, state, metadata")
        .limit(350),
      loadAuditProjectMatchers(),
    ]);
    const userScope = auth.moduleRole?.scope;
    const isScoped = !auth.isAuditAdmin && Boolean(userScope && userScope.type !== "all");

    const dbFindings: AuditRecordFinding[] = [];
    for (const row of excRes.data || []) {
      if (isScoped && !isAuditExceptionInUserScope(row, userScope, matchers, auth.isAuditAdmin)) {
        continue;
      }
      const rk = String(row.record_key || "").trim().toLowerCase();
      const metaText = JSON.stringify(row.metadata || {}).toLowerCase();
      const hitsToken = Array.from(matchTokens).some(
        (tok) => tok.length >= 2 && (rk === tok || rk.endsWith(`-${tok}`) || metaText.includes(tok))
      );
      if (!hitsToken) continue;

      const triage = (row.ai_triage || {}) as Record<string, unknown>;
      dbFindings.push({
        rule_key: String(row.rule_key || "AUDIT_RULE"),
        severity: String(row.severity || "MEDIUM").toUpperCase(),
        amount_at_risk: Number(row.amount_inr || 0),
        reason: String(triage.likely_cause || triage.draft_summary || `Flagged in automated run (${row.record_key})`),
        source: "AI_TRIAGE",
        exception_id: String(row.id),
        ai_risk_score: typeof triage.risk_score === "number" ? triage.risk_score : null,
        feedback_status: row.auditor_feedback ? String(row.auditor_feedback) : null,
      });
    }

    if (dbFindings.length > 0) {
      const existing = new Set(
        (record.audit_findings || []).map((f) => `${f.rule_key}:${Math.round(f.amount_at_risk)}`)
      );
      record.audit_findings = [
        ...(record.audit_findings || []).map((f) => ({ ...f, source: "ENGINE" as const })),
        ...dbFindings.filter((d) => !existing.has(`${d.rule_key}:${Math.round(d.amount_at_risk)}`)),
      ];
    }
  } catch {
    // Non-blocking enrichment; return core engine record even if Supabase enrichment errs
  }

  return { ok: true, record };
}

export async function lookupAuditDocumentAction(q: string): Promise<AuditLookupResult> {
  const auth = await requireAudit("AUDIT_DATA_ACCESS");
  const scope = await resolveEngineScope(auth);

  const res = await callAuditEngine<{
    mode: "empty" | "single" | "multi";
    root: { kind: string; id: string; title: string } | null;
    matches: AuditLookupMatch[];
    cards: AuditChainStage[];
  }>("/api/flow/lookup", auth, {
    method: "POST",
    timeoutMs: 15000,
    body: {
      q: String(q || "").trim(),
      ...(scope.allowed_companies ? { allowed_companies: scope.allowed_companies } : {}),
      ...(scope.allowed_projects !== undefined ? { allowed_projects: scope.allowed_projects } : {}),
    },
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || "Document lookup failed",
      mode: "empty",
      root: null,
      matches: [],
      cards: [],
    };
  }
  return { ...res.data, ok: true };
}

export async function fetchAuditChainAction(
  kind: string,
  id: string
): Promise<{ ok: boolean; error?: string; chain?: AuditChainResult }> {
  const auth = await requireAudit("AUDIT_DATA_ACCESS");
  const scope = await resolveEngineScope(auth);

  const res = await callAuditEngine<AuditChainResult>("/api/chain", auth, {
    method: "POST",
    timeoutMs: 15000,
    body: {
      kind,
      id,
      ...(scope.allowed_companies ? { allowed_companies: scope.allowed_companies } : {}),
      ...(scope.allowed_projects !== undefined ? { allowed_projects: scope.allowed_projects } : {}),
    },
  });

  if (!res.ok) {
    return { ok: false, error: res.error || "Lifecycle chain not available" };
  }
  return { ok: true, chain: res.data };
}

/**
 * Resolves an exception record_key or AI citation token (e.g. EXP-9001, BK-1001, DUP-1001, a0B..., 9001)
 * to a concrete { kind, id } target for opening AuditRecordModal.
 */
export async function resolveAuditRecordTargetAction(params: {
  token: string;
  ruleKey?: string;
  rawRecord?: Record<string, unknown> | null;
}): Promise<{ ok: boolean; kind?: string; id?: string; error?: string }> {
  const auth = await requireAudit("AUDIT_DATA_ACCESS");
  const raw = params.rawRecord || {};

  // 1. Direct structured ID hints from exception payload
  const directPairs: Array<[string, string]> = [
    ["request_id", "bill"],
    ["source_id", "bill"],
    ["workorder_id", "wo"],
    ["payment_line_id", "payment"],
    ["payment_detail_id", "payment"],
    ["cert_id", "cert"],
    ["booking_id", "sfdc_booking"],
    ["receipt_id", "sfdc_receipt"],
    ["opp_id", "sfdc_opportunity"],
  ];
  for (const [col, kind] of directPairs) {
    const val = raw[col];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return { ok: true, kind, id: String(val).trim() };
    }
  }

  // 2. Fallback: look up clean document / ID token via /api/flow/lookup
  const cleanTok = String(params.token || "")
    .trim()
    .replace(/^(OUTLIER|WKHOL|DUP|TDS|SPLIT|DORMANT)-/i, "");

  if (!cleanTok) {
    return { ok: false, error: "No record identifier found to drill down." };
  }

  const scope = await resolveEngineScope(auth);
  const res = await callAuditEngine<{
    matches: AuditLookupMatch[];
  }>("/api/flow/lookup", auth, {
    method: "POST",
    timeoutMs: 12000,
    body: {
      q: cleanTok,
      ...(scope.allowed_companies ? { allowed_companies: scope.allowed_companies } : {}),
      ...(scope.allowed_projects !== undefined ? { allowed_projects: scope.allowed_projects } : {}),
    },
  });

  if (res.ok && res.data?.matches && res.data.matches.length > 0) {
    const first = res.data.matches[0];
    return { ok: true, kind: first.kind, id: first.id };
  }

  return { ok: false, error: `No cached source record found matching '${cleanTok}'.` };
}
