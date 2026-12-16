"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireAudit } from "@/lib/permissions/modules/audit";
import { writeAuditTrail } from "@/lib/audit/trail";
import {
  callAuditEngine,
  STARTER_RULES_FALLBACK,
  type AuditEngineStatus,
  type AuditRuleDescriptor,
} from "@/lib/audit/engine";
import {
  analyzeSopForAutomativeAuditAI,
  extractSopClausesAndParamsAI,
  suggestControlRuleAI,
} from "@/lib/audit/ai";
import { executeApprovedControlTest } from "@/lib/audit/auto-runner";

export async function extractSopClausesAction(input: { title: string; text: string }) {
  await requireAudit("AUDIT_SOP_MANAGE");
  return extractSopClausesAndParamsAI(input);
}

export async function confirmSopClauseParametersAction(
  clauseId: string,
  parameters: Record<string, unknown>
) {
  const { data: clause } = await supabaseAdmin
    .from("audit_sop_clauses")
    .select("id, sop_id, clause_number, title, metadata, audit_sop_documents(department_id, version, title)")
    .eq("id", clauseId)
    .maybeSingle();
  if (!clause) return { success: false, error: "SOP clause not found." };

  const sopDoc = Array.isArray(clause.audit_sop_documents)
    ? clause.audit_sop_documents[0]
    : clause.audit_sop_documents;

  const auth = await requireAudit("AUDIT_SOP_MANAGE", {
    department_id: sopDoc?.department_id || null,
  });

  const nextMeta = {
    ...(clause.metadata || {}),
    parameters,
    confirmed: true,
    confirmedBy: auth.fullName,
    confirmedAt: new Date().toISOString(),
    sopVersion: sopDoc?.version || "v1.0",
  };

  const { error } = await supabaseAdmin
    .from("audit_sop_clauses")
    .update({ metadata: nextMeta })
    .eq("id", clauseId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "APPROVE",
    entityType: "SOP",
    entityId: clauseId,
    entityTitle: `Confirmed SOP parameters: ${clause.clause_number} (${sopDoc?.version || "v1.0"})`,
    newValue: JSON.stringify(parameters),
  });

  return { success: true, metadata: nextMeta };
}

export async function fetchAuditRuleCatalogAction(): Promise<{
  ok: boolean;
  items: AuditRuleDescriptor[];
  fromEngine: boolean;
}> {
  const auth = await requireAudit("AUDIT_VIEW");
  const res = await callAuditEngine<{ items: AuditRuleDescriptor[] }>("/api/rules", auth);
  if (res.ok && Array.isArray(res.data?.items) && res.data.items.length > 0) {
    return { ok: true, items: res.data.items, fromEngine: true };
  }
  return { ok: true, items: STARTER_RULES_FALLBACK, fromEngine: false };
}

export async function suggestControlAutomationAction(controlId: string) {
  const { data: control } = await supabaseAdmin
    .from("audit_controls")
    .select("*")
    .eq("id", controlId)
    .maybeSingle();
  if (!control) return { success: false, error: "Control not found." };

  const auth = await requireAudit("AUDIT_PLAN_MANAGE", { department_id: control.department_id });
  const catRes = await fetchAuditRuleCatalogAction();
  const clauseIds = Array.isArray(control.linked_sop_clause_ids) ? control.linked_sop_clause_ids : [];
  let sopText = "";
  if (clauseIds.length > 0) {
    const { data: cls } = await supabaseAdmin
      .from("audit_sop_clauses")
      .select("clause_number, content")
      .in("id", clauseIds);
    sopText = (cls || []).map((c: any) => `${c.clause_number}: ${c.content}`).join("\n");
  }

  const suggestion = await suggestControlRuleAI({
    controlTitle: control.title,
    controlObjective: control.objective || control.description || "",
    testProcedure: control.test_procedure || "",
    sopClausesText: sopText,
    availableRules: catRes.items.map((r) => ({ rule_key: r.rule_key, title: r.title, description: r.description })),
  });
  void auth;
  return { success: true, suggestion };
}

export async function createControlTestAction(input: {
  controlId: string;
  ruleKey: string;
  source: "IN4" | "SFDC" | "IN4+SFDC";
  params: Record<string, unknown>;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY";
  lookback: string;
  sopClauseId?: string;
  toleranceCount?: number;
  materialityInr?: number;
  aiSuggested?: boolean;
}) {
  const { data: control } = await supabaseAdmin
    .from("audit_controls")
    .select("id, department_id, title")
    .eq("id", input.controlId)
    .maybeSingle();
  if (!control) return { success: false, error: "Control not found." };

  const auth = await requireAudit("AUDIT_PLAN_MANAGE", { department_id: control.department_id });

  let sopVersion: string | null = null;
  if (input.sopClauseId) {
    const { data: cls } = await supabaseAdmin
      .from("audit_sop_clauses")
      .select("audit_sop_documents(version)")
      .eq("id", input.sopClauseId)
      .maybeSingle();
    const doc = Array.isArray(cls?.audit_sop_documents) ? cls?.audit_sop_documents[0] : cls?.audit_sop_documents;
    sopVersion = doc?.version || null;
  }

  const { data, error } = await supabaseAdmin
    .from("audit_control_tests")
    .insert({
      control_id: control.id,
      department_id: control.department_id || null,
      rule_key: input.ruleKey,
      params: input.params || {},
      source: input.source || "IN4",
      frequency: input.frequency || "DAILY",
      lookback: input.lookback || "FY_TO_DATE",
      status: "DRAFT",
      sop_clause_id: input.sopClauseId || null,
      sop_version: sopVersion,
      tolerance_count: Number(input.toleranceCount || 0),
      materiality_inr: Number(input.materialityInr || 0),
      ai_suggested: Boolean(input.aiSuggested),
      created_by: auth.userId,
    })
    .select()
    .single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "CREATE",
    entityType: "CONTROL",
    entityId: data.id,
    entityTitle: `Drafted automated test ${input.ruleKey} for ${control.title}`,
  });

  return { success: true, data };
}

export async function approveControlTestAction(testId: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_control_tests")
    .select("id, control_id, department_id, project_id, rule_key, status")
    .eq("id", testId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Automated test not found." };

  const auth = await requireAudit("AUDIT_PLAN_MANAGE", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const nowIso = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("audit_control_tests")
    .update({
      status: "APPROVED",
      approved_by: auth.userId,
      approved_by_name: auth.fullName,
      approved_at: nowIso,
      next_run_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", testId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "APPROVE",
    entityType: "CONTROL",
    entityId: testId,
    entityTitle: `Approved automated test ${existing.rule_key}`,
    previousValue: existing.status,
    newValue: "APPROVED",
  });

  return { success: true };
}

export async function togglePauseControlTestAction(testId: string, pause: boolean) {
  const { data: existing } = await supabaseAdmin
    .from("audit_control_tests")
    .select("id, department_id, project_id, rule_key, status")
    .eq("id", testId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Automated test not found." };

  const auth = await requireAudit("AUDIT_PLAN_MANAGE", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const nextStatus = pause ? "PAUSED" : "APPROVED";
  const { error } = await supabaseAdmin
    .from("audit_control_tests")
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq("id", testId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "CONTROL",
    entityId: testId,
    entityTitle: `${pause ? "Paused" : "Resumed"} automated test ${existing.rule_key}`,
    previousValue: existing.status,
    newValue: nextStatus,
  });

  return { success: true, status: nextStatus };
}

export async function runControlTestNowAction(testId: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_control_tests")
    .select("id, department_id, project_id")
    .eq("id", testId)
    .maybeSingle();
  if (!existing) return { ok: false, error: "Automated test not found." };

  const auth = await requireAudit("AUDIT_FIELDWORK", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  return executeApprovedControlTest(testId, `USER:${auth.fullName}`, {
    id: auth.userId,
    email: auth.email || `${auth.userId}@chandakgroup.local`,
    name: auth.fullName,
  });
}

export async function decideAuditExceptionAction(
  exceptionId: string,
  decision: "CONFIRMED" | "DISMISSED"
) {
  const { data: exc } = await supabaseAdmin
    .from("audit_exceptions")
    .select("id, record_key, department_id, project_id, auditor_decision")
    .eq("id", exceptionId)
    .maybeSingle();
  if (!exc) return { success: false, error: "Exception record not found." };

  const auth = await requireAudit("AUDIT_FINDINGS_MANAGE", {
    department_id: exc.department_id,
    project_id: exc.project_id,
  });

  const nowIso = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("audit_exceptions")
    .update({
      auditor_decision: decision,
      decided_by: auth.userId,
      decided_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", exceptionId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: decision === "CONFIRMED" ? "APPROVE" : "REJECT",
    entityType: "FINDING",
    entityId: exceptionId,
    entityTitle: `Exception ${exc.record_key} marked ${decision}`,
    previousValue: exc.auditor_decision || "PENDING",
    newValue: decision,
  });

  return { success: true };
}

export async function releaseAuditFindingWithCapaAction(input: {
  findingId: string;
  actionOwnerName?: string;
  actionOwnerEmail?: string;
  targetDate?: string;
}) {
  const { data: f } = await supabaseAdmin
    .from("audit_findings")
    .select("*")
    .eq("id", input.findingId)
    .maybeSingle();
  if (!f) return { success: false, error: "Finding not found." };

  const auth = await requireAudit("AUDIT_FINDINGS_MANAGE", {
    department_id: f.department_id,
    project_id: f.project_id,
  });

  const nowIso = new Date().toISOString();
  const { error: upErr } = await supabaseAdmin
    .from("audit_findings")
    .update({
      finding_status: "MGMT_COMMUNICATED",
      reviewed_by_lead: auth.fullName,
      action_owner_name: input.actionOwnerName || f.action_owner_name || "Department Head",
      action_owner_email: input.actionOwnerEmail || f.action_owner_email || "",
      target_closure_date: input.targetDate || f.target_closure_date || null,
      updated_at: nowIso,
    })
    .eq("id", f.id);
  if (upErr) return { success: false, error: upErr.message };

  const { data: existingCapa } = await supabaseAdmin
    .from("audit_corrective_actions")
    .select("*")
    .eq("finding_id", f.id)
    .maybeSingle();

  let capa = existingCapa;
  if (!existingCapa) {
    const targetDt =
      input.targetDate ||
      f.target_closure_date ||
      new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
    const { data: createdCapa } = await supabaseAdmin
      .from("audit_corrective_actions")
      .insert({
        action_code: `CAPA-2026-${Date.now().toString().slice(-4)}`,
        finding_id: f.id,
        audit_plan_id: f.audit_plan_id || null,
        finding_title: f.title,
        department_id: f.department_id || null,
        project_id: f.project_id || null,
        description: f.corrective_action || `Remediate ${f.title}`,
        assigned_owner: input.actionOwnerName || f.action_owner_name || "Process Owner",
        assigned_owner_email: input.actionOwnerEmail || f.action_owner_email || "",
        auditor_reviewer: auth.fullName,
        priority: f.risk_rating || "HIGH",
        target_date: targetDt,
        status: "OPEN",
        created_by: auth.userId,
      })
      .select()
      .single();
    capa = createdCapa;
  }

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "APPROVE",
    entityType: "FINDING",
    entityId: f.id,
    entityTitle: `Released finding ${f.finding_code} to management`,
    previousValue: f.finding_status,
    newValue: "MGMT_COMMUNICATED",
  });

  return { success: true, capa: capa || null };
}

function maskBankLabel(name: string): string {
  return name.replace(/(\d{4,})(\d{4})\b/g, "****$2").trim();
}

export async function seedAuditReraAccountsAction() {
  const auth = await requireAudit("AUDIT_REAL_ESTATE");
  const res = await callAuditEngine<{ rows?: Array<Record<string, unknown>> }>("/api/query", auth, {
    method: "POST",
    body: { query_key: "in4.rera_accounts", params: { limit: 200 } },
    timeoutMs: 30_000,
  });

  const rows = res.ok && Array.isArray(res.data?.rows) ? res.data.rows : [];
  if (!res.ok) {
    return { success: false, error: res.error || "Failed to query IN4 RERA accounts." };
  }

  for (const r of rows) {
    const bankAccountId = Number(r.bank_account_id);
    if (!Number.isFinite(bankAccountId) || bankAccountId <= 0) continue;
    const rawName = String(r.bank_account_name || "");
    const maskedName = maskBankLabel(rawName);
    const role: "TRANSACTION" | "SEPARATE" = rawName.toUpperCase().includes("SEPARATE")
      ? "SEPARATE"
      : "TRANSACTION";

    const { data: existing } = await supabaseAdmin
      .from("audit_rera_accounts")
      .select("id")
      .eq("bank_account_id", bankAccountId)
      .maybeSingle();

    if (!existing) {
      await supabaseAdmin.from("audit_rera_accounts").insert({
        bank_account_id: bankAccountId,
        bank_account_name: maskedName,
        account_role: role,
        allowed_vendor_types: [1, 2, 3, 4],
        is_active: true,
      });
    }
  }

  const { data: allRows } = await supabaseAdmin
    .from("audit_rera_accounts")
    .select("*")
    .order("bank_account_name");

  return {
    success: true,
    count: rows.length,
    accounts: (allRows || []).map((a: any) => ({
      id: a.id,
      bankAccountId: Number(a.bank_account_id),
      bankAccountName: a.bank_account_name || "",
      projectId: a.project_id || undefined,
      projectName: a.project_name || undefined,
      accountRole: (a.account_role === "SEPARATE" ? "SEPARATE" : "TRANSACTION") as "TRANSACTION" | "SEPARATE",
      allowedVendorTypes: Array.isArray(a.allowed_vendor_types) ? a.allowed_vendor_types.map(Number) : [1, 2, 3, 4],
      confirmedBy: a.confirmed_by || undefined,
      confirmedAt: a.confirmed_at || undefined,
      isActive: a.is_active !== false,
    })),
  };
}

export async function confirmAuditReraAccountAction(input: {
  id: string;
  projectId?: string;
  projectName?: string;
  accountRole: "TRANSACTION" | "SEPARATE";
  allowedVendorTypes: number[];
}) {
  const { data: existing } = await supabaseAdmin
    .from("audit_rera_accounts")
    .select("*")
    .eq("id", input.id)
    .maybeSingle();
  if (!existing) return { success: false, error: "RERA account not found." };

  const auth = await requireAudit("AUDIT_REAL_ESTATE", {
    project_id: input.projectId || existing.project_id || null,
  });

  const nowIso = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("audit_rera_accounts")
    .update({
      project_id: input.projectId || null,
      project_name: (input.projectName || "").trim(),
      account_role: input.accountRole === "SEPARATE" ? "SEPARATE" : "TRANSACTION",
      allowed_vendor_types: input.allowedVendorTypes.length > 0 ? input.allowedVendorTypes : [1, 2, 3, 4],
      confirmed_by: auth.userId,
      confirmed_at: nowIso,
      is_active: true,
      updated_at: nowIso,
    })
    .eq("id", input.id)
    .select()
    .single();

  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "APPROVE",
    entityType: "RERA",
    entityId: input.id,
    entityTitle: `Confirmed RERA bank account #${existing.bank_account_id} (${data.account_role})`,
    newValue: data.project_name || "",
  });

  return {
    success: true,
    account: {
      id: data.id,
      bankAccountId: Number(data.bank_account_id),
      bankAccountName: data.bank_account_name || "",
      projectId: data.project_id || undefined,
      projectName: data.project_name || undefined,
      accountRole: (data.account_role === "SEPARATE" ? "SEPARATE" : "TRANSACTION") as "TRANSACTION" | "SEPARATE",
      allowedVendorTypes: Array.isArray(data.allowed_vendor_types) ? data.allowed_vendor_types.map(Number) : [1, 2, 3, 4],
      confirmedBy: data.confirmed_by || undefined,
      confirmedAt: data.confirmed_at || undefined,
      isActive: data.is_active !== false,
    },
  };
}

export async function sampleManualControlFromEngineAction(input: {
  queryKey: string;
  controlId?: string;
  planId?: string;
  sampleSize: number;
  mode: "random" | "risk_weighted";
  projectFilter?: string;
}) {
  const auth = await requireAudit("AUDIT_FIELDWORK");
  const popRes = await callAuditEngine<{
    query_key: string;
    source: string;
    mode: string;
    population_count: number;
    sample_count: number;
    sha256_hash: string;
    samples: Array<{
      record_key: string;
      amount_inr: number;
      txn_date: string | null;
      party_name: string;
      project: string;
      company: string;
      record: Record<string, unknown>;
    }>;
  }>(`/api/population/${encodeURIComponent(input.queryKey)}`, auth, {
    method: "POST",
    body: {
      sample_size: Math.min(100, Math.max(1, Number(input.sampleSize || 25))),
      mode: input.mode,
      project: input.projectFilter || "ALL",
    },
    timeoutMs: 45_000,
  });

  if (!popRes.ok) {
    return { success: false, error: popRes.error || "Engine population sampling failed." };
  }

  let targetPlanId = input.planId || "";
  let controlRow: any = null;
  if (input.controlId) {
    const { data: c } = await supabaseAdmin
      .from("audit_controls")
      .select("id, code, title, objective, department_id, inherent_risk")
      .eq("id", input.controlId)
      .maybeSingle();
    controlRow = c;
  }
  if (!targetPlanId) {
    const { data: planRow } = await supabaseAdmin
      .from("audit_plans")
      .select("id, department_id")
      .neq("current_stage", "CLOSED")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    targetPlanId = planRow?.id || "";
  }
  if (!targetPlanId) {
    return { success: false, error: "Create an active Audit Engagement first before pushing sample items." };
  }

  const samples = Array.isArray(popRes.data.samples) ? popRes.data.samples : [];
  if (samples.length === 0) {
    return { success: false, error: `Engine returned 0 records for ${input.queryKey}.` };
  }

  const nowIso = new Date().toISOString();
  const rowsToInsert = samples.map((s, idx) => ({
    audit_plan_id: targetPlanId,
    control_id: controlRow?.id || null,
    department_id: controlRow?.department_id || null,
    unique_ref_number: `${s.record_key}-${Date.now().toString().slice(-4)}-${idx + 1}`,
    sop_reference: controlRow?.code || input.queryKey,
    transaction_date: s.txn_date || nowIso.slice(0, 10),
    party_name: s.party_name || s.company || "Counterparty",
    amount_inr: Number(s.amount_inr || 0),
    audit_objective: controlRow?.objective || `Manual sampling on ${input.queryKey}`,
    audit_question: controlRow?.title || `Verify ${s.record_key} supporting documentation`,
    risk_level: controlRow?.inherent_risk || "MEDIUM",
    testing_procedure: `Drawn via ${input.mode === "risk_weighted" ? "Monetary-Unit Risk-Weighted" : "Simple Random"} sampling from ${input.queryKey} (${popRes.data.sha256_hash})`,
    expected_result: "Valid authorization, supporting tax invoice & bank clearance verified",
    actual_result: "",
    sample_size: samples.length,
    sampling_method: input.mode === "risk_weighted" ? "STATISTICAL_MUS" : "RANDOM",
    execution_result: "PENDING",
    tested_sample_ids: [s.record_key],
    tested_by_name: auth.fullName,
    tested_at: nowIso,
  }));

  const { data: inserted, error } = await supabaseAdmin
    .from("audit_checklist_items")
    .insert(rowsToInsert)
    .select("*");
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "CREATE",
    entityType: "ENGAGEMENT",
    entityId: targetPlanId,
    entityTitle: `Sampled ${inserted?.length || 0} items from ${input.queryKey} (${input.mode})`,
    newValue: popRes.data.sha256_hash,
  });

  return {
    success: true,
    populationCount: popRes.data.population_count,
    sampleCount: inserted?.length || 0,
    sha256Hash: popRes.data.sha256_hash,
    items: (inserted || []).map((i: any) => ({
      id: i.id,
      sampleBatchId: i.audit_plan_id,
      engagementId: i.audit_plan_id,
      controlId: i.control_id || "",
      referenceNumber: i.unique_ref_number,
      transactionDate: i.transaction_date || "",
      partyName: i.party_name || "",
      amountINR: Number(i.amount_inr || 0),
      testProcedurePerformed: i.testing_procedure || "",
      expectedResult: i.expected_result || "",
      actualResult: i.actual_result || "",
      testStatus: "INSUFFICIENT_EVIDENCE" as const,
      testedBy: i.tested_by_name || "",
      testedAt: String(i.tested_at || "").slice(0, 10),
    })),
  };
}

export async function computeAiPlannerRiskScoresAction() {
  const auth = await requireAudit("AUDIT_PLAN_MANAGE");
  void auth;

  const [deptRes, ctrlRes, runsRes, excRes, fndRes] = await Promise.all([
    supabaseAdmin.from("departments").select("id, code, name").eq("is_deleted", false),
    supabaseAdmin.from("audit_controls").select("id, department_id, inherent_risk, historical_effectiveness, is_automated_rule"),
    supabaseAdmin.from("audit_test_runs").select("department_id, population_count, exception_count, exception_amount_inr, started_at").eq("status", "DONE").order("started_at", { ascending: false }).limit(200),
    supabaseAdmin.from("audit_exceptions").select("department_id, amount_inr, state").eq("state", "OPEN"),
    supabaseAdmin.from("audit_findings").select("department_id, risk_rating, finding_status, financial_exposure_inr").neq("finding_status", "FINALIZED"),
  ]);

  const depts = deptRes.data || [];
  const ctrls = ctrlRes.data || [];
  const runs = runsRes.data || [];
  const excs = excRes.data || [];
  const fnds = fndRes.data || [];

  const riskWeight: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

  const scores = depts.map((d: any) => {
    const dCtrls = ctrls.filter((c: any) => String(c.department_id) === String(d.id));
    const dRuns = runs.filter((r: any) => String(r.department_id) === String(d.id));
    const dExcs = excs.filter((e: any) => String(e.department_id) === String(d.id));
    const dFnds = fnds.filter((f: any) => String(f.department_id) === String(d.id));

    const avgInherent = dCtrls.length > 0
      ? dCtrls.reduce((s: number, c: any) => s + (riskWeight[String(c.inherent_risk || "MEDIUM")] || 2), 0) / dCtrls.length
      : 2;
    const ineffectiveCount = dCtrls.filter((c: any) => c.historical_effectiveness === "INEFFECTIVE").length;
    const totalPop = dRuns.reduce((s: number, r: any) => s + Number(r.population_count || 0), 0);
    const totalRunExc = dRuns.reduce((s: number, r: any) => s + Number(r.exception_count || 0), 0);
    const excRatePct = totalPop > 0 ? Math.min(100, (totalRunExc / totalPop) * 100) : 0;
    const openExposureInr =
      dExcs.reduce((s: number, e: any) => s + Number(e.amount_inr || 0), 0) +
      dFnds.reduce((s: number, f: any) => s + Number(f.financial_exposure_inr || 0), 0);
    const exposureCr = openExposureInr / 1e7;

    // Composite deterministic score 0-100: inherent (0-30) + ineffective/findings (0-25) + exception rate (0-20) + exposure (0-25)
    const compositeScore = Math.min(
      100,
      Math.round(
        avgInherent * 7.5 +
          Math.min(25, ineffectiveCount * 8 + dFnds.length * 5) +
          Math.min(20, excRatePct * 1.5) +
          Math.min(25, exposureCr * 4)
      )
    );

    const recommendedRating: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" =
      compositeScore >= 75 ? "CRITICAL" : compositeScore >= 50 ? "HIGH" : compositeScore >= 25 ? "MEDIUM" : "LOW";

    return {
      departmentId: String(d.id),
      departmentCode: String(d.code || ""),
      departmentName: String(d.name || ""),
      controlsCount: dCtrls.length,
      automatedCount: dCtrls.filter((c: any) => Boolean(c.is_automated_rule)).length,
      ineffectiveControls: ineffectiveCount,
      openExceptions: dExcs.length,
      openFindings: dFnds.length,
      exceptionRatePct: Number(excRatePct.toFixed(2)),
      exposureInr: Math.round(openExposureInr),
      compositeScore,
      recommendedRating,
      rationale: `${dCtrls.length} controls (${ineffectiveCount} ineffective), ${dExcs.length} open automated exceptions, ${dFnds.length} open findings, ₹${Math.round(openExposureInr).toLocaleString("en-IN")} exposure.`,
    };
  });

  scores.sort((a: any, b: any) => b.compositeScore - a.compositeScore);
  return { success: true, scores };
}

export interface AutomativeRuleRunSummary {
  ruleKey: string;
  ruleTitle: string;
  source: string;
  clauseNumber: string;
  clauseTitle: string;
  rationale: string;
  controlId: string;
  controlCode: string;
  testId: string;
  runId: string;
  status: "PASS" | "FAIL" | "ERROR";
  populationCount: number;
  exceptionCount: number;
  exceptionAmountInr: number;
  error?: string;
}

export async function runAutomativeSopAnalysisAction(sopId: string): Promise<{
  success: boolean;
  error?: string;
  sopId?: string;
  sopCode?: string;
  sopTitle?: string;
  sopPeriod?: string;
  aiProvider?: "ai" | "deterministic";
  totalRulesExecuted?: number;
  totalPopulation?: number;
  totalExceptions?: number;
  totalExposureInr?: number;
  results?: AutomativeRuleRunSummary[];
}> {
  const { data: sop } = await supabaseAdmin
    .from("audit_sop_documents")
    .select("*")
    .eq("id", sopId)
    .maybeSingle();
  if (!sop) return { success: false, error: "SOP document not found." };

  const auth = await requireAudit("AUDIT_SOP_MANAGE", {
    department_id: sop.department_id || null,
  });

  const [{ data: clauseRows }, statusRes, catRes] = await Promise.all([
    supabaseAdmin.from("audit_sop_clauses").select("*").eq("sop_id", sop.id).order("clause_number"),
    callAuditEngine<AuditEngineStatus>("/api/status", auth),
    fetchAuditRuleCatalogAction(),
  ]);

  if (!statusRes.ok) {
    return { success: false, error: statusRes.error };
  }

  const in4Ready = Boolean(statusRes.data.in4_ready);
  const sfdcReady = Boolean(statusRes.data.sfdc_ready);
  const readyRules = catRes.items.filter((r) => {
    if (r.source === "IN4") return in4Ready;
    if (r.source === "SFDC") return sfdcReady;
    return in4Ready && sfdcReady;
  });

  if (readyRules.length === 0) {
    return { success: false, error: "No live ERP/CRM data sources are ready on the Audit Engine yet." };
  }

  const clauses = (clauseRows || []).map((c: any) => ({
    id: String(c.id),
    clauseNumber: String(c.clause_number || "Clause 1.0"),
    title: String(c.title || "SOP Clause"),
    content: String(c.content || ""),
    delegationOfAuthority: c.delegation_of_authority || undefined,
    metadata: (c.metadata && typeof c.metadata === "object") ? c.metadata : {},
  }));

  const analysis = await analyzeSopForAutomativeAuditAI({
    sopCode: String(sop.code || "SOP"),
    sopTitle: String(sop.title || ""),
    sopSummary: String(sop.summary || ""),
    clauses,
    availableRules: readyRules.map((r) => ({
      rule_key: r.rule_key,
      source: r.source,
      title: r.title,
      description: r.description,
    })),
  });

  if (analysis.mappings.length === 0) {
    return { success: false, error: "AI could not map any live rules to this SOP." };
  }

  const nowIso = new Date().toISOString();
  const ruleCatalogMap = new Map(readyRules.map((r) => [r.rule_key, r]));
  const results: AutomativeRuleRunSummary[] = [];

  for (const mapping of analysis.mappings) {
    const ruleMeta = ruleCatalogMap.get(mapping.rule_key);
    if (!ruleMeta) continue;

    // Auto-confirm mapped SOP clause metadata (zero manual parameter confirmation required)
    if (mapping.clauseId) {
      const targetClause = clauses.find((c) => c.id === mapping.clauseId);
      if (targetClause) {
        const nextMeta = {
          ...(targetClause.metadata || {}),
          parameters: { ...(targetClause.metadata?.parameters || {}), ...mapping.params },
          autoAnalyzed: true,
          confirmed: true,
          confirmedBy: `${auth.fullName} (Automative AI)`,
          confirmedAt: nowIso,
          sopVersion: sop.version || "1.0",
        };
        await supabaseAdmin.from("audit_sop_clauses").update({ metadata: nextMeta }).eq("id", targetClause.id);
      }
    }

    // Reuse or provision AI-managed Control
    const ctrlCode = `AI-${String(sop.code || "SOP").replace(/[^A-Z0-9-]/gi, "").slice(0, 10)}-${mapping.rule_key.slice(0, 12)}`.toUpperCase();
    let { data: controlRow } = await supabaseAdmin
      .from("audit_controls")
      .select("id, code, title")
      .eq("code", ctrlCode)
      .maybeSingle();

    if (!controlRow) {
      const { data: createdCtrl, error: ctrlErr } = await supabaseAdmin
        .from("audit_controls")
        .insert({
          code: ctrlCode,
          title: mapping.controlTitle,
          department_id: sop.department_id || null,
          process_id: String(sop.title || "SOP Process").slice(0, 120),
          sub_process_name: mapping.clauseTitle.slice(0, 120),
          objective: mapping.controlObjective,
          description: `${mapping.rationale} (Auto-derived from ${sop.code} ${mapping.clauseNumber})`,
          control_type: "DETECTIVE",
          control_nature: "AUTOMATED",
          frequency: "DAILY",
          is_key_control: true,
          control_owner: sop.owner_name || auth.fullName,
          required_evidence_text: "",
          linked_sop_clause_ids: mapping.clauseId ? [mapping.clauseId] : [],
          inherent_risk: "HIGH",
          residual_risk: "HIGH",
          test_procedure: `Autonomous AI rule ${mapping.rule_key} derived directly from ${sop.code} (${mapping.clauseNumber}) without manual parameters.`,
          created_by: auth.userId,
        })
        .select("id, code, title")
        .single();
      if (ctrlErr || !createdCtrl) {
        results.push({
          ruleKey: mapping.rule_key,
          ruleTitle: ruleMeta.title,
          source: ruleMeta.source,
          clauseNumber: mapping.clauseNumber,
          clauseTitle: mapping.clauseTitle,
          rationale: mapping.rationale,
          controlId: "",
          controlCode: ctrlCode,
          testId: "",
          runId: "",
          status: "ERROR",
          populationCount: 0,
          exceptionCount: 0,
          exceptionAmountInr: 0,
          error: ctrlErr?.message || "Failed creating automated control.",
        });
        continue;
      }
      controlRow = createdCtrl;
    }

    // Reuse or provision APPROVED Automated Test
    let { data: testRow } = await supabaseAdmin
      .from("audit_control_tests")
      .select("id, status")
      .eq("control_id", controlRow.id)
      .eq("rule_key", mapping.rule_key)
      .maybeSingle();

    if (!testRow) {
      const { data: createdTest, error: testErr } = await supabaseAdmin
        .from("audit_control_tests")
        .insert({
          control_id: controlRow.id,
          department_id: sop.department_id || null,
          rule_key: mapping.rule_key,
          params: mapping.params,
          source: ruleMeta.source,
          frequency: "DAILY",
          lookback: "FY_TO_DATE",
          status: "APPROVED",
          approved_by: auth.userId,
          approved_by_name: `${auth.fullName} (Automative AI)`,
          approved_at: nowIso,
          next_run_at: nowIso,
          sop_clause_id: mapping.clauseId || null,
          sop_version: sop.version || "1.0",
          ai_suggested: true,
          created_by: auth.userId,
        })
        .select("id, status")
        .single();
      if (testErr || !createdTest) {
        results.push({
          ruleKey: mapping.rule_key,
          ruleTitle: ruleMeta.title,
          source: ruleMeta.source,
          clauseNumber: mapping.clauseNumber,
          clauseTitle: mapping.clauseTitle,
          rationale: mapping.rationale,
          controlId: controlRow.id,
          controlCode: controlRow.code,
          testId: "",
          runId: "",
          status: "ERROR",
          populationCount: 0,
          exceptionCount: 0,
          exceptionAmountInr: 0,
          error: testErr?.message || "Failed creating automated test.",
        });
        continue;
      }
      testRow = createdTest;
    } else if (testRow.status !== "APPROVED") {
      await supabaseAdmin
        .from("audit_control_tests")
        .update({ status: "APPROVED", approved_at: nowIso, updated_at: nowIso })
        .eq("id", testRow.id);
    }

    // Execute immediately against live Audit Engine (8087)
    const exec = await executeApprovedControlTest(testRow.id, "AUTOMATIVE_AI_ANALYSIS", {
      id: auth.userId,
      email: auth.email ?? "",
      name: auth.fullName ?? "",
    });

    if (!exec.ok) {
      results.push({
        ruleKey: mapping.rule_key,
        ruleTitle: ruleMeta.title,
        source: ruleMeta.source,
        clauseNumber: mapping.clauseNumber,
        clauseTitle: mapping.clauseTitle,
        rationale: mapping.rationale,
        controlId: controlRow.id,
        controlCode: controlRow.code,
        testId: testRow.id,
        runId: exec.runId || "",
        status: "ERROR",
        populationCount: 0,
        exceptionCount: 0,
        exceptionAmountInr: 0,
        error: exec.error || "Execution failed.",
      });
      continue;
    }

    results.push({
      ruleKey: mapping.rule_key,
      ruleTitle: ruleMeta.title,
      source: ruleMeta.source,
      clauseNumber: mapping.clauseNumber,
      clauseTitle: mapping.clauseTitle,
      rationale: mapping.rationale,
      controlId: controlRow.id,
      controlCode: controlRow.code,
      testId: testRow.id,
      runId: exec.runId || "",
      status: Number(exec.exceptionCount || 0) > 0 ? "FAIL" : "PASS",
      populationCount: Number(exec.populationCount || 0),
      exceptionCount: Number(exec.exceptionCount || 0),
      exceptionAmountInr: Number(exec.exceptionAmountInr || 0),
    });
  }

  const totalPopulation = results.reduce((s, r) => s + r.populationCount, 0);
  const totalExceptions = results.reduce((s, r) => s + r.exceptionCount, 0);
  const totalExposureInr = results.reduce((s, r) => s + r.exceptionAmountInr, 0);
  const sopPeriod = `${sop.effective_date || "—"} → ${sop.expiry_date || "—"}`;

  const executedCount = results.filter((r) => r.status !== "ERROR").length;

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "RUN",
    entityType: "SOP",
    entityId: sop.id,
    entityTitle: `Automative AI Analysis: ${sop.code} (${executedCount}/${results.length} rules, ${totalExceptions} exceptions, ₹${totalExposureInr.toLocaleString("en-IN")})`,
  });

  if (executedCount === 0) {
    return {
      success: false,
      error: results.find((r) => r.error)?.error || "All AI-mapped rules failed to execute.",
      sopId: sop.id,
      sopCode: String(sop.code),
      sopTitle: String(sop.title),
      sopPeriod,
      aiProvider: analysis.provider,
      totalRulesExecuted: 0,
      totalPopulation,
      totalExceptions,
      totalExposureInr,
      results,
    };
  }

  return {
    success: true,
    sopId: sop.id,
    sopCode: String(sop.code),
    sopTitle: String(sop.title),
    sopPeriod,
    aiProvider: analysis.provider,
    totalRulesExecuted: executedCount,
    totalPopulation,
    totalExceptions,
    totalExposureInr,
    results,
  };
}

export interface AuditAutomationHealth {
  lastRunAt: string | null;
  lastTriggeredBy: string | null;
  lastExecutedCount: number;
  lastFailedCount: number;
  approvedTestsCount: number;
  dueTestsCount: number;
  totalRunsCount: number;
  failedRunsCount: number;
  openExceptionsCount: number;
  aiProvider: "gemini" | "openai" | "none";
  aiModel: string;
}

export async function getAuditAutomationHealthAction(): Promise<AuditAutomationHealth> {
  await requireAudit("AUDIT_VIEW");
  const nowIso = new Date().toISOString();

  const [cronMetaRes, approvedRes, dueRes, runsRes, failedRunsRes, openExcRes] = await Promise.all([
    supabaseAdmin
      .from("core_module_settings")
      .select("value_json, updated_at")
      .eq("module_key", "audit_lens")
      .eq("key", "cron_health")
      .maybeSingle(),
    supabaseAdmin
      .from("audit_control_tests")
      .select("id", { count: "exact", head: true })
      .eq("status", "APPROVED"),
    supabaseAdmin
      .from("audit_control_tests")
      .select("id", { count: "exact", head: true })
      .eq("status", "APPROVED")
      .or(`next_run_at.is.null,next_run_at.lte.${nowIso}`),
    supabaseAdmin.from("audit_test_runs").select("id", { count: "exact", head: true }),
    supabaseAdmin
      .from("audit_test_runs")
      .select("id", { count: "exact", head: true })
      .eq("status", "FAILED"),
    supabaseAdmin
      .from("audit_exceptions")
      .select("id", { count: "exact", head: true })
      .eq("state", "OPEN"),
  ]);

  const cronVal = (cronMetaRes.data?.value_json || {}) as {
    last_run_at?: string;
    triggered_by?: string;
    executed_count?: number;
    failed_count?: number;
  };
  const aiProvider: AuditAutomationHealth["aiProvider"] = process.env.GEMINI_API_KEY
    ? "gemini"
    : process.env.OPENAI_API_KEY
      ? "openai"
      : "none";
  const aiModel =
    aiProvider === "gemini"
      ? process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
      : aiProvider === "openai"
        ? process.env.OPENAI_MODEL || "gpt-4o-mini"
        : "none";

  return {
    lastRunAt: cronVal.last_run_at || cronMetaRes.data?.updated_at || null,
    lastTriggeredBy: cronVal.triggered_by || null,
    lastExecutedCount: Number(cronVal.executed_count || 0),
    lastFailedCount: Number(cronVal.failed_count || 0),
    approvedTestsCount: Number(approvedRes.count || 0),
    dueTestsCount: Number(dueRes.count || 0),
    totalRunsCount: Number(runsRes.count || 0),
    failedRunsCount: Number(failedRunsRes.count || 0),
    openExceptionsCount: Number(openExcRes.count || 0),
    aiProvider,
    aiModel,
  };
}

export async function triggerAuditDueTestsAction(): Promise<{
  success: boolean;
  executedCount: number;
  failedCount: number;
  error?: string;
}> {
  const auth = await requireAudit("AUDIT_SETTINGS");
  const nowIso = new Date().toISOString();
  const { data: dueTests, error } = await supabaseAdmin
    .from("audit_control_tests")
    .select("id, rule_key")
    .eq("status", "APPROVED")
    .or(`next_run_at.is.null,next_run_at.lte.${nowIso}`)
    .order("next_run_at", { ascending: true, nullsFirst: true })
    .limit(100);

  if (error) {
    return { success: false, executedCount: 0, failedCount: 0, error: error.message };
  }

  let executed = 0;
  let failed = 0;
  for (const t of dueTests || []) {
    const res = await executeApprovedControlTest(t.id, "MANUAL_HEALTH", {
      id: auth.userId,
      email: auth.email || `${auth.userId}@chandakgroup.local`,
      name: auth.fullName,
    });
    executed += 1;
    if (!res.ok) failed += 1;
  }

  const finishIso = new Date().toISOString();
  await supabaseAdmin
    .from("core_module_settings")
    .upsert(
      {
        module_key: "audit_lens",
        key: "cron_health",
        value_json: {
          last_run_at: finishIso,
          triggered_by: "MANUAL_HEALTH",
          executed_count: executed,
          failed_count: failed,
          ai_provider: process.env.GEMINI_API_KEY
            ? "gemini"
            : process.env.OPENAI_API_KEY
              ? "openai"
              : "none",
        },
        updated_at: finishIso,
      },
      { onConflict: "module_key,key" }
    )
    .then(() => undefined, () => undefined);

  return { success: true, executedCount: executed, failedCount: failed };
}
