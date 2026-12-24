"use server";

import crypto from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireAudit } from "@/lib/permissions/modules/audit";
import { invalidateModuleAccessCache, type ModuleScope } from "@/lib/permissions/module-access";

function sha256(input: string): string {
  return "sha256_" + crypto.createHash("sha256").update(input).digest("hex").slice(0, 32);
}

function isRecordInScope(
  scope: ModuleScope | undefined,
  record: { department_id?: string | null; project_id?: string | null },
  isAdmin: boolean
): boolean {
  if (isAdmin || !scope || scope.type === "all") return true;
  const deptIds = (scope.department_ids || []).map(String);
  const projIds = (scope.project_ids || []).map(String);

  if (scope.type === "departments") {
    if (deptIds.length === 0) return true;
    return Boolean(record.department_id && deptIds.includes(String(record.department_id)));
  }
  if (scope.type === "projects") {
    if (projIds.length === 0) return true;
    return Boolean(record.project_id && projIds.includes(String(record.project_id)));
  }
  if (scope.type === "departments_projects") {
    const deptOk = deptIds.length === 0 || (Boolean(record.department_id) && deptIds.includes(String(record.department_id)));
    const projOk = projIds.length === 0 || (Boolean(record.project_id) && projIds.includes(String(record.project_id)));
    return deptOk && projOk;
  }
  return true;
}

async function writeAuditTrail(params: {
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  entityTitle: string;
  previousValue?: string;
  newValue?: string;
}) {
  try {
    const sig = sha256(`${params.actorId}:${params.action}:${params.entityType}:${params.entityId}:${Date.now()}`);
    await supabaseAdmin.from("audit_trail_logs").insert({
      actor_id: params.actorId,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      entity_title: params.entityTitle,
      previous_value: params.previousValue || null,
      new_value: params.newValue || null,
      sha256_signature: sig,
    });
  } catch (err) {
    console.warn("[audit] writeAuditTrail warning:", err);
  }
}

export async function fetchAuditBootstrapAction() {
  const auth = await requireAudit("AUDIT_VIEW");
  const scope = auth.moduleRole?.scope;
  const bypassScope = auth.isAuditAdmin;

  const [
    deptRes,
    auditProjRes,
    designProjRes,
    auditScopedUsers,
    sopsRes,
    clausesRes,
    controlsRes,
    plansRes,
    checklistRes,
    findingsRes,
    capaRes,
    evidenceRes,
    reportsRes,
    logsRes,
    kraRes,
    policiesRes,
    umaRes,
    rolesRes,
    reraRes,
    form3Res,
    billsRes,
    reconRes,
    anomaliesRes,
    subledgerRes,
    scopeItemsRes,
    frameworkRes,
    controlTestsRes,
    testRunsRes,
    exceptionsRes,
    linkedExceptionsRes,
    reraAccountsRes,
  ] = await Promise.all([
    supabaseAdmin.from("departments").select("id, code, name, is_deleted").eq("is_deleted", false).order("name").limit(300),
    supabaseAdmin.from("audit_projects").select("*").eq("is_deleted", false).order("name").limit(300),
    supabaseAdmin.from("design_projects").select("id, code, name, location, rera_number, project_status").order("name").limit(300),
    import("@/lib/permissions/module-users").then((m) => m.getModuleScopedUsers("AUDIT_LENS", { limit: 500 })),
    supabaseAdmin.from("audit_sop_documents").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_sop_clauses").select("*").order("clause_number").limit(500),
    supabaseAdmin.from("audit_controls").select("*").order("code").limit(500),
    supabaseAdmin.from("audit_plans").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_checklist_items").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_findings").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_corrective_actions").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_evidence_vault").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_reports").select("*").order("created_at", { ascending: false }).limit(300),
    supabaseAdmin.from("audit_trail_logs").select("*").order("created_at", { ascending: false }).limit(200),
    supabaseAdmin.from("audit_kra_entries").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_rbac_policies").select("*").order("role_code").limit(100),
    supabaseAdmin.from("user_module_access").select("id, user_id, role_code, scope, granted_at").eq("module_code", "AUDIT_LENS").limit(500),
    supabaseAdmin.from("module_roles").select("role_code, name, description, permissions").eq("module_code", "AUDIT_LENS").limit(100),
    supabaseAdmin.from("audit_rera_records").select("*").order("updated_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_form3_simulations").select("*").order("updated_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_contractor_bills").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_material_reconciliations").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_anomalies").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_real_estate_subledgers").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_scope_items").select("*").order("item_number", { ascending: true }).limit(500),
    supabaseAdmin.from("audit_framework_records").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_control_tests").select("*").order("created_at", { ascending: false }).limit(500),
    supabaseAdmin.from("audit_test_runs").select("*").order("started_at", { ascending: false }).limit(100),
    supabaseAdmin.from("audit_exceptions").select("*").order("updated_at", { ascending: false }).limit(300),
    supabaseAdmin.from("audit_exceptions").select("id, run_id, test_id, record_key, amount_inr, party_name, project, company, txn_date, state, ai_triage, ai_reason, ai_citations, auditor_decision, finding_id, department_id, project_id, updated_at").not("finding_id", "is", null).order("updated_at", { ascending: false }).limit(3000),
    supabaseAdmin.from("audit_rera_accounts").select("*").order("bank_account_name").limit(300),
  ]);

  const departments = (deptRes.data || [])
    .filter((d: any) => isRecordInScope(scope, { department_id: d.id }, bypassScope))
    .map((d: any) => ({
      id: String(d.id),
      code: d.code || String(d.name || "DEPT").slice(0, 6).toUpperCase(),
      name: d.name,
      headName: "",
      headEmail: "",
      description: `${d.name} governance & audit universe`,
    }));

  // Merge audit_projects and design_projects (deduplicated by code/id)
  const seenProjCodes = new Set<string>();
  const projects: any[] = [];
  for (const p of auditProjRes.data || []) {
    if (!isRecordInScope(scope, { project_id: p.id }, bypassScope)) continue;
    seenProjCodes.add(String(p.code || p.id).toUpperCase());
    projects.push({
      id: p.id,
      code: p.code,
      name: p.name,
      location: p.location || "Mumbai MMR",
      entityName: p.entity_name || "Chandak Group",
      reraNumber: p.rera_number || "",
      projectValueCr: Number(p.project_value_cr || 0),
      status: p.status || "CONSTRUCTION",
      launchYear: Number(p.launch_year || 2026),
      riskRating: p.risk_rating || "MEDIUM",
      reraAccountStatus: p.rera_account_status || "COMPLIANT",
      form1Certified: Boolean(p.form1_certified),
      form2Certified: Boolean(p.form2_certified),
      form3Certified: Boolean(p.form3_certified),
      lastReraFilingQuarter: p.last_rera_filing_quarter || "",
      escrowDepositPercent: Number(p.escrow_deposit_percent ?? 70),
    });
  }
  for (const dp of designProjRes.data || []) {
    const codeKey = String(dp.code || dp.id).toUpperCase();
    if (seenProjCodes.has(codeKey)) continue;
    if (!isRecordInScope(scope, { project_id: dp.id }, bypassScope)) continue;
    projects.push({
      id: String(dp.id),
      code: dp.code || String(dp.id).slice(0, 8),
      name: dp.name,
      location: dp.location || "Mumbai MMR",
      entityName: "Chandak Group",
      reraNumber: dp.rera_number || "",
      projectValueCr: 0,
      status: "CONSTRUCTION",
      launchYear: 2026,
      riskRating: "MEDIUM",
      reraAccountStatus: "COMPLIANT",
      form1Certified: false,
      form2Certified: false,
      form3Certified: false,
      escrowDepositPercent: 70,
    });
  }

  const clausesBySop = new Map<string, any[]>();
  for (const c of clausesRes.data || []) {
    const list = clausesBySop.get(c.sop_id) || [];
    list.push({
      id: c.id,
      clauseNumber: c.clause_number,
      title: c.title,
      content: c.content,
      mandatoryRequirement: Boolean(c.mandatory_requirement),
      delegationOfAuthority: c.delegation_of_authority || undefined,
      metadata: c.metadata || {},
    });
    clausesBySop.set(c.sop_id, list);
  }

  const sops = (sopsRes.data || [])
    .filter((s: any) => isRecordInScope(scope, { department_id: s.department_id }, bypassScope))
    .map((s: any) => ({
      id: s.id,
      code: s.code,
      title: s.title,
      departmentId: s.department_id || "",
      version: s.version || "v1.0",
      status: s.status || "ACTIVE",
      effectiveDate: s.effective_date || "",
      expiryDate: s.expiry_date || "",
      ownerName: s.owner_name || "",
      approverName: s.approver_name || "",
      fileName: s.file_name || "",
      fileUrl: s.file_url || "",
      storagePath: s.storage_path || "",
      fileSizeBytes: Number(s.file_size_bytes || 0),
      ocrProcessed: Boolean(s.ocr_processed),
      confidenceScore: Number(s.confidence_score || 95),
      tags: Array.isArray(s.tags) ? s.tags : [],
      clauses: clausesBySop.get(s.id) || [],
      summary: s.summary || "",
      lastRevisedBy: s.last_revised_by || "",
    }));

  const engagements = (plansRes.data || [])
    .filter((p: any) => isRecordInScope(scope, { department_id: p.department_id, project_id: p.project_id }, bypassScope))
    .map((p: any) => ({
      id: p.id,
      engagementCode: p.engagement_code,
      title: p.title,
      departmentId: p.department_id || "",
      projectId: p.project_id || undefined,
      financialYear: p.financial_year || "FY2026-27",
      quarter: p.quarter || "Q3",
      currentStage: p.current_stage || "PLANNING",
      stageProgressPercent: Number(p.stage_progress_percent || 15),
      leadAuditor: p.lead_auditor,
      auditManager: p.audit_manager || p.lead_auditor,
      headApprover: p.head_approver || "Chief Audit Executive",
      plannedStartDate: p.planned_start_date || "",
      plannedEndDate: p.planned_end_date || "",
      actualEndDate: p.actual_end_date || undefined,
      objectives: Array.isArray(p.objectives) ? p.objectives : [],
      scope: Array.isArray(p.scope) ? p.scope : [],
      scopeExclusions: Array.isArray(p.scope_exclusions) ? p.scope_exclusions : [],
      materialityThresholdCr: Number(p.materiality_threshold_cr || 0.5),
      overallRiskRating: p.overall_risk_rating || "HIGH",
      aiSuggestedScope: Boolean(p.ai_suggested_scope),
      aiScopingRationale: p.ai_scoping_rationale || undefined,
    }));

  const checklistItems = (checklistRes.data || [])
    .filter((i: any) => isRecordInScope(scope, { department_id: i.department_id, project_id: i.project_id }, bypassScope))
    .map((i: any) => ({
      id: i.id,
      sampleBatchId: i.audit_plan_id,
      engagementId: i.audit_plan_id,
      controlId: i.control_id || "",
      referenceNumber: i.unique_ref_number,
      transactionDate: i.transaction_date || "",
      partyName: i.party_name || "",
      amountINR: Number(i.amount_inr || 0),
      testProcedurePerformed: i.testing_procedure || "",
      expectedResult: i.expected_result || i.audit_objective || "",
      actualResult: i.actual_result || i.auditor_observation || "",
      testStatus: (i.execution_result === "COMPLIANT"
        ? "PASS"
        : ["MINOR_NC", "MAJOR_NC", "CRITICAL_FINDING"].includes(i.execution_result)
        ? "FAIL_EXCEPTION"
        : "INSUFFICIENT_EVIDENCE") as "PASS" | "FAIL_EXCEPTION" | "INSUFFICIENT_EVIDENCE",
      testedBy: i.tested_by_name || "",
      testedAt: i.tested_at ? String(i.tested_at).slice(0, 10) : "",
      evidenceFileRef: i.evidence_file_ref || undefined,
      exceptionNotes: i.auditor_observation || undefined,
    }));

  const findings = (findingsRes.data || [])
    .filter((f: any) => isRecordInScope(scope, { department_id: f.department_id, project_id: f.project_id }, bypassScope))
    .map((f: any) => ({
      id: f.id,
      findingCode: f.finding_code,
      engagementId: f.audit_plan_id || "",
      departmentId: f.department_id || "",
      projectId: f.project_id || undefined,
      title: f.title,
      riskRating: f.risk_rating || "HIGH",
      criteria: f.criteria || "",
      condition: f.condition || "",
      cause: f.cause || "",
      consequence: f.consequence || "",
      correctiveAction: f.corrective_action || "",
      affectedPopulationText: f.affected_population_text || "",
      sampleExceptionsCount: Number(f.sample_exceptions_count || 1),
      financialExposureINR: Number(f.financial_exposure_inr || 0),
      exposureCategory: f.exposure_category || undefined,
      linkedSopClauseId: f.linked_sop_clause_id || undefined,
      linkedControlId: f.linked_control_id || undefined,
      managementResponse: f.management_response || undefined,
      managementResponseBy: f.management_response_by || undefined,
      managementResponseDate: f.management_response_date || undefined,
      actionOwnerName: f.action_owner_name || undefined,
      actionOwnerEmail: f.action_owner_email || undefined,
      targetClosureDate: f.target_closure_date || undefined,
      findingStatus: f.finding_status || "DRAFT",
      reviewedByLead: f.reviewed_by_lead || undefined,
      isAiGeneratedProposal: Boolean(f.is_ai_generated_proposal),
      aiSimilarityChecked: Boolean(f.ai_similarity_checked),
    }));

  const correctiveActions = (capaRes.data || [])
    .filter((a: any) => isRecordInScope(scope, { department_id: a.department_id, project_id: a.project_id }, bypassScope))
    .map((a: any) => ({
      id: a.id,
      actionCode: a.action_code,
      findingId: a.finding_id || "",
      findingTitle: a.finding_title || "",
      departmentId: a.department_id || "",
      projectId: a.project_id || undefined,
      description: a.description,
      assignedOwner: a.assigned_owner,
      assignedOwnerEmail: a.assigned_owner_email || "",
      auditorReviewer: a.auditor_reviewer || "",
      priority: a.priority || "MEDIUM",
      targetDate: a.target_date || "",
      status: a.status || "OPEN",
      progressPercent: Number(a.progress_percent || 0),
      remediationEvidenceFile: a.remediation_evidence_file || undefined,
      validationTestPerformed: a.validation_test_performed || undefined,
      validationConclusion: a.validation_conclusion || undefined,
      validatedBy: a.validated_by || undefined,
      validatedAt: a.validated_at || undefined,
      escalationLevel: a.escalation_level || "NONE",
    }));

  const evidenceRequests = (evidenceRes.data || [])
    .filter((e: any) => isRecordInScope(scope, { department_id: e.department_id, project_id: e.project_id }, bypassScope))
    .map((e: any) => ({
      id: e.id,
      requestCode: e.request_code,
      engagementId: e.audit_plan_id || "",
      departmentId: e.department_id || "",
      projectId: e.project_id || undefined,
      controlId: e.control_id || undefined,
      title: e.title,
      description: e.description || "",
      requestedBy: e.requested_by || "",
      assignedOwner: e.assigned_owner || "",
      assignedOwnerEmail: e.assigned_owner_email || "",
      dueDate: e.due_date || "",
      status: e.status || "REQUESTED",
      urgency: e.urgency || "NORMAL",
      submittedFileName: e.file_name || undefined,
      fileUrl: e.file_url || undefined,
      storagePath: e.storage_path || undefined,
      submittedAt: e.submitted_at ? String(e.submitted_at).replace("T", " ").slice(0, 16) : undefined,
      fileSizeBytes: e.file_size_bytes ? Number(e.file_size_bytes) : undefined,
      sha256Hash: e.sha256_hash || undefined,
      commentsCount: 0,
      auditReviewNotes: e.audit_review_notes || undefined,
    }));

  const reports = (reportsRes.data || [])
    .filter((r: any) => isRecordInScope(scope, { department_id: r.department_id, project_id: r.project_id }, bypassScope))
    .map((r: any) => ({
      id: r.id,
      engagementId: r.audit_plan_id || "",
      reportNumber: r.report_number,
      title: r.title,
      version: r.version_number || "v1.0-DRAFT",
      classification: r.classification || "STRICTLY_CONFIDENTIAL",
      overallOpinion: r.overall_opinion || "SATISFACTORY",
      executiveSummary: r.executive_summary || "",
      positiveObservations: Array.isArray(r.report_data?.positiveObservations) ? r.report_data.positiveObservations : [],
      keyRisksIdentified: Array.isArray(r.report_data?.keyRisksIdentified) ? r.report_data.keyRisksIdentified : [],
      totalFindingsSummary: r.report_data?.totalFindingsSummary || { critical: 0, high: 0, medium: 0, low: 0 },
      distributionList: Array.isArray(r.report_data?.distributionList) ? r.report_data.distributionList : ["Board Audit Committee", "Chief Audit Executive"],
      issuedDate: r.issued_date || "",
      signedByHead: r.signed_by_head || "",
      isLockedFinal: Boolean(r.is_locked_final),
    }));

  const controls = (controlsRes.data || [])
    .filter((c: any) => isRecordInScope(scope, { department_id: c.department_id }, bypassScope))
    .map((c: any) => ({
      id: c.id,
      code: c.code,
      title: c.title,
      departmentId: c.department_id || "",
      processId: c.process_id || "",
      subProcessName: c.sub_process_name || "",
      objective: c.objective || "",
      description: c.description || "",
      type: c.control_type || "PREVENTIVE",
      nature: c.control_nature || "MANUAL",
      frequency: c.frequency || "MONTHLY",
      isKeyControl: Boolean(c.is_key_control),
      controlOwner: c.control_owner || "",
      requiredEvidenceText: c.required_evidence_text || "",
      linkedSopClauseIds: Array.isArray(c.linked_sop_clause_ids) ? c.linked_sop_clause_ids : [],
      inherentRisk: c.inherent_risk || "HIGH",
      residualRisk: c.residual_risk || "MEDIUM",
      testProcedure: c.test_procedure || "",
      lastTestedDate: c.last_tested_date || undefined,
      historicalEffectiveness: c.historical_effectiveness || "NOT_TESTED",
    }));

  const auditLogs = (logsRes.data || []).map((l: any) => ({
    id: l.id,
    timestamp: String(l.created_at).replace("T", " ").slice(0, 19),
    actorUserId: l.actor_id,
    actorName: l.actor_name,
    actorRole: l.actor_role,
    action: l.action,
    resourceType: l.entity_type,
    resourceId: l.entity_id,
    resourceTitle: l.entity_title || l.entity_id,
    previousValue: l.previous_value || undefined,
    newValue: l.new_value || undefined,
    ipAddress: l.ip_address || "portal",
    sha256Signature: l.sha256_signature || "",
  }));

  const subledgers = (subledgerRes.data || []).filter((r: any) =>
    isRecordInScope(scope, { department_id: r.department_id, project_id: r.project_id }, bypassScope)
  );
  const subledgerByDomain = (domain: string) =>
    subledgers.filter((r: any) => r.domain_type === domain).map((r: any) => ({ ...(r.payload || {}), id: r.id }));

  const frameworkRows = (frameworkRes.data || []).filter((f: any) =>
    isRecordInScope(scope, { department_id: f.department_id, project_id: f.project_id }, bypassScope)
  );
  const frameworkByType = (t: string) =>
    frameworkRows.filter((f: any) => f.framework_type === t).map((f: any) => ({ ...(f.payload || {}), id: f.id }));

  return {
    auth,
    departments,
    projects,
    users: (auditScopedUsers || []).map((u) => ({
      id: u.id,
      name: u.full_name,
      email: u.email || "",
      departmentId: u.department_id,
      userCode: u.user_code,
    })),
    sops,
    controls,
    engagements,
    checklistItems,
    findings,
    correctiveActions,
    evidenceRequests,
    reports,
    auditLogs,
    kraEntries: (kraRes.data || []).filter((k: any) =>
      isRecordInScope(scope, { department_id: k.department_id }, bypassScope)
    ),
    rbacPolicies: policiesRes.data || [],
    moduleAccessRows: umaRes.data || [],
    moduleRoles: rolesRes.data || [],
    reraRecords: (reraRes.data || [])
      .filter((r: any) => isRecordInScope(scope, { project_id: r.project_id }, bypassScope))
      .map((r: any) => ({
        id: r.id,
        projectId: r.project_id,
        quarter: r.quarter,
        totalCollectionsCr: Number(r.total_collections_cr || 0),
        designatedAccountDepositCr: Number(r.designated_account_deposit_cr || 0),
        depositPercent: Number(r.deposit_percent || 0),
        architectCertDate: r.architect_cert_date || "",
        engineerCertDate: r.engineer_cert_date || "",
        caCertDate: r.ca_cert_date || "",
        status: r.status || "UNDER_AUDIT",
        remarks: r.remarks || "",
      })),
    form3Simulations: (form3Res.data || [])
      .filter((s: any) => isRecordInScope(scope, { project_id: s.project_id }, bypassScope))
      .map((s: any) => s.payload),
    contractorBills: (billsRes.data || [])
      .filter((b: any) => isRecordInScope(scope, { project_id: b.project_id }, bypassScope))
      .map((b: any) => ({ ...(b.payload || {}), id: b.id })),
    materialReconciliations: (reconRes.data || [])
      .filter((m: any) => isRecordInScope(scope, { project_id: m.project_id }, bypassScope))
      .map((m: any) => ({ ...(m.payload || {}), id: m.id })),
    anomalies: (anomaliesRes.data || [])
      .filter((a: any) => isRecordInScope(scope, { department_id: a.department_id, project_id: a.project_id }, bypassScope))
      .map((a: any) => ({ ...(a.payload || {}), id: a.id })),
    landJdaAudits: subledgerByDomain("LAND_JDA"),
    salesAudits: subledgerByDomain("SALES_INTEGRITY"),
    handoverAudits: subledgerByDomain("HANDOVER_CAM"),
    costToCompletes: subledgerByDomain("COST_TO_COMPLETE"),
    realEstateTaxes: subledgerByDomain("REAL_ESTATE_TAX"),
    laborAudits: subledgerByDomain("LABOR_HSE"),
    milestoneDemands: subledgerByDomain("MILESTONE_DEMAND"),
    commercialLeases: subledgerByDomain("COMMERCIAL_LEASE"),
    scopeItems: (scopeItemsRes.data || [])
      .filter((s: any) => isRecordInScope(scope, { department_id: s.department_id }, bypassScope))
      .map((s: any) => ({ ...(s.payload || {}), id: s.id })),
    rbapSchedules: frameworkByType("RBAP_SCHEDULE"),
    racmMatrix: frameworkByType("RACM_MATRIX"),
    auditCommitteeKams: frameworkByType("COMMITTEE_KAM"),
    rootCauseItems: frameworkByType("ROOT_CAUSE"),
    draftReport: frameworkByType("FY_DRAFT_REPORT")[0] || null,
    controlTests: (controlTestsRes.data || [])
      .filter((t: any) => isRecordInScope(scope, { department_id: t.department_id, project_id: t.project_id }, bypassScope))
      .map((t: any) => ({
        id: t.id,
        controlId: t.control_id,
        departmentId: t.department_id || undefined,
        projectId: t.project_id || undefined,
        ruleKey: t.rule_key,
        params: t.params || {},
        source: t.source || "IN4",
        frequency: t.frequency || "DAILY",
        lookback: t.lookback || "FY_TO_DATE",
        status: t.status || "DRAFT",
        version: Number(t.version || 1),
        sopClauseId: t.sop_clause_id || undefined,
        sopVersion: t.sop_version || undefined,
        toleranceCount: Number(t.tolerance_count || 0),
        materialityInr: Number(t.materiality_inr || 0),
        aiSuggested: Boolean(t.ai_suggested),
        approvedByName: t.approved_by_name || undefined,
        approvedAt: t.approved_at || undefined,
        nextRunAt: t.next_run_at || undefined,
        lastRunAt: t.last_run_at || undefined,
      })),
    testRuns: (testRunsRes.data || [])
      .filter((r: any) => isRecordInScope(scope, { department_id: r.department_id, project_id: r.project_id }, bypassScope))
      .map((r: any) => ({
        id: r.id,
        testId: r.test_id,
        ruleKey: r.rule_key,
        ruleVersion: r.rule_version,
        periodFrom: r.period_from,
        periodTo: r.period_to,
        populationCount: Number(r.population_count || 0),
        exceptionCount: Number(r.exception_count || 0),
        exceptionAmountInr: Number(r.exception_amount_inr || 0),
        status: r.status || "DONE",
        error: r.error || undefined,
        startedAt: r.started_at,
        finishedAt: r.finished_at || undefined,
        triggeredBy: r.triggered_by || "CRON",
      })),
    auditExceptions: (() => {
      const merged = new Map<string, any>();
      for (const e of [...(exceptionsRes.data || []), ...(linkedExceptionsRes.data || [])]) {
        if (e?.id && !merged.has(String(e.id))) merged.set(String(e.id), e);
      }
      return Array.from(merged.values())
        .filter((e: any) => isRecordInScope(scope, { department_id: e.department_id, project_id: e.project_id }, bypassScope))
        .map((e: any) => ({
          id: e.id,
          runId: e.run_id,
          testId: e.test_id,
          recordKey: e.record_key,
          record: e.record || {},
          amountInr: Number(e.amount_inr || 0),
          partyName: e.party_name || "",
          project: e.project || "",
          company: e.company || "",
          txnDate: e.txn_date || undefined,
          state: e.state || "OPEN",
          aiTriage: e.ai_triage || null,
          aiReason: e.ai_reason || undefined,
          aiCitations: Array.isArray(e.ai_citations) ? e.ai_citations : [],
          auditorDecision: e.auditor_decision || null,
          findingId: e.finding_id || undefined,
        }));
    })(),
    reraAccounts: (reraAccountsRes.data || [])
      .filter((a: any) => isRecordInScope(scope, { project_id: a.project_id }, bypassScope))
      .map((a: any) => ({
        id: a.id,
        bankAccountId: Number(a.bank_account_id),
        bankAccountName: a.bank_account_name || "",
        projectId: a.project_id || undefined,
        projectName: a.project_name || undefined,
        accountRole: (a.account_role === "SEPARATE" ? "SEPARATE" : "TRANSACTION") as "TRANSACTION" | "SEPARATE",
        allowedVendorTypes: Array.isArray(a.allowed_vendor_types) ? a.allowed_vendor_types.map(Number) : [1, 2, 3, 4, 10, 11, 13],
        confirmedBy: a.confirmed_by || undefined,
        confirmedAt: a.confirmed_at || undefined,
        isActive: a.is_active !== false,
      })),
  };
}

export async function saveAuditProjectAction(input: {
  name: string;
  code: string;
  location?: string;
  entityName?: string;
  reraNumber?: string;
  projectValueCr?: number;
  status?: string;
  launchYear?: number;
  riskRating?: string;
}) {
  const cleanCode = input.code.trim().toUpperCase();
  const { data: existingProj } = await supabaseAdmin
    .from("audit_projects")
    .select("id")
    .eq("code", cleanCode)
    .maybeSingle();
  const auth = await requireAudit(
    "AUDIT_PLAN_MANAGE",
    existingProj?.id ? { project_id: existingProj.id } : undefined
  );
  const { data, error } = await supabaseAdmin
    .from("audit_projects")
    .upsert(
      {
        code: cleanCode,
        name: input.name.trim(),
        location: input.location || "Mumbai MMR",
        entity_name: input.entityName || "Chandak Group",
        rera_number: input.reraNumber || "",
        project_value_cr: Number(input.projectValueCr || 0),
        status: input.status || "PLANNING",
        launch_year: Number(input.launchYear || 2026),
        risk_rating: input.riskRating || "MEDIUM",
        created_by: auth.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "code" }
    )
    .select()
    .single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "CREATE",
    entityType: "USER",
    entityId: data.id,
    entityTitle: `Audit Project: ${data.name}`,
  });

  return { success: true, data };
}

export async function saveAuditSopAction(input: {
  code: string;
  title: string;
  departmentId: string;
  version?: string;
  status?: string;
  effectiveDate?: string;
  expiryDate?: string;
  ownerName?: string;
  approverName?: string;
  fileName?: string;
  fileUrl?: string;
  storagePath?: string;
  fileSizeBytes?: number;
  summary?: string;
  tags?: string[];
  clauses?: Array<{ clauseNumber: string; title: string; content: string; mandatoryRequirement?: boolean; delegationOfAuthority?: string; metadata?: Record<string, unknown> }>;
}) {
  const auth = await requireAudit("AUDIT_SOP_MANAGE", { department_id: input.departmentId || null });
  const { data, error } = await supabaseAdmin
    .from("audit_sop_documents")
    .insert({
      code: input.code.trim().toUpperCase(),
      title: input.title.trim(),
      department_id: input.departmentId || null,
      version: input.version || "v1.0",
      status: input.status || "ACTIVE",
      effective_date: input.effectiveDate || null,
      expiry_date: input.expiryDate || null,
      owner_name: input.ownerName || auth.fullName,
      approver_name: input.approverName || "",
      file_name: input.fileName || "",
      file_url: input.fileUrl || "",
      storage_path: input.storagePath || "",
      file_size_bytes: Number(input.fileSizeBytes || 0),
      ocr_processed: true,
      confidence_score: 98,
      tags: input.tags || [],
      summary: input.summary || "",
      last_revised_by: auth.fullName,
      created_by: auth.userId,
    })
    .select()
    .single();
  if (error) return { success: false, error: error.message };

  let savedClauses: any[] = [];
  if (input.clauses && input.clauses.length > 0) {
    const { data: cData } = await supabaseAdmin
      .from("audit_sop_clauses")
      .insert(
        input.clauses.map((c) => ({
          sop_id: data.id,
          clause_number: c.clauseNumber,
          title: c.title,
          content: c.content,
          mandatory_requirement: Boolean(c.mandatoryRequirement),
          delegation_of_authority: c.delegationOfAuthority || null,
          metadata: c.metadata || {},
        }))
      )
      .select();
    savedClauses = cData || [];
  }

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "CREATE",
    entityType: "SOP",
    entityId: data.id,
    entityTitle: data.title,
  });

  return { success: true, data, clauses: savedClauses };
}

export async function createAuditEngagementAction(input: {
  engagementCode?: string;
  title: string;
  departmentId?: string;
  projectId?: string;
  quarter?: string;
  plannedStartDate?: string;
  plannedEndDate?: string;
  materialityThresholdCr?: number;
  overallRiskRating?: string;
  leadAuditor?: string;
  objectives?: string[];
  scope?: string[];
  aiSuggestedScope?: boolean;
  aiScopingRationale?: string;
}) {
  const auth = await requireAudit("AUDIT_ENGAGEMENTS_MANAGE", {
    department_id: input.departmentId || null,
    project_id: input.projectId || null,
  });
  const code = input.engagementCode || `AUD-2026-${Date.now().toString().slice(-4)}`;
  const { data, error } = await supabaseAdmin
    .from("audit_plans")
    .insert({
      engagement_code: code,
      title: input.title.trim(),
      department_id: input.departmentId || null,
      project_id: input.projectId || null,
      quarter: input.quarter || "Q3",
      current_stage: "PROPOSED",
      stage_progress_percent: 5,
      status: "PLANNED",
      overall_risk_rating: input.overallRiskRating || "HIGH",
      lead_auditor_id: auth.userId,
      lead_auditor: input.leadAuditor || auth.fullName,
      audit_manager: auth.fullName,
      head_approver: "Chief Audit Executive",
      planned_start_date: input.plannedStartDate || new Date().toISOString().slice(0, 10),
      planned_end_date: input.plannedEndDate || "2026-12-31",
      materiality_threshold_cr: Number(input.materialityThresholdCr || 0.5),
      objectives: input.objectives || ["Verify control effectiveness and compliance with approved SOPs."],
      scope: input.scope || ["Full period transactions and key controls."],
      ai_suggested_scope: Boolean(input.aiSuggestedScope),
      ai_scoping_rationale: input.aiScopingRationale || null,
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
    entityType: "ENGAGEMENT",
    entityId: data.id,
    entityTitle: data.title,
    newValue: "PROPOSED",
  });

  return { success: true, data };
}

export async function advanceAuditStageAction(engagementId: string, nextStage: string, progress: number) {
  const { data: existing } = await supabaseAdmin
    .from("audit_plans")
    .select("id, title, current_stage, department_id, project_id")
    .eq("id", engagementId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Engagement not found." };

  const auth = await requireAudit("AUDIT_ENGAGEMENTS_MANAGE", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const { error } = await supabaseAdmin
    .from("audit_plans")
    .update({
      current_stage: nextStage,
      stage_progress_percent: progress,
      updated_at: new Date().toISOString(),
    })
    .eq("id", engagementId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "STAGE_CHANGE",
    entityType: "ENGAGEMENT",
    entityId: engagementId,
    entityTitle: existing.title,
    previousValue: existing.current_stage,
    newValue: nextStage,
  });

  return { success: true };
}

export async function updateAuditTestResultAction(
  itemId: string,
  testStatus: "PASS" | "FAIL_EXCEPTION" | "INSUFFICIENT_EVIDENCE",
  notes?: string
) {
  const { data: existing } = await supabaseAdmin
    .from("audit_checklist_items")
    .select("id, unique_ref_number, execution_result, department_id, project_id")
    .eq("id", itemId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Checklist workpaper item not found." };

  const auth = await requireAudit("AUDIT_FIELDWORK", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const mappedResult =
    testStatus === "PASS" ? "COMPLIANT" : testStatus === "FAIL_EXCEPTION" ? "MAJOR_NC" : "NOT_TESTED";

  const { error } = await supabaseAdmin
    .from("audit_checklist_items")
    .update({
      execution_result: mappedResult,
      auditor_observation: notes || null,
      tested_by: auth.userId,
      tested_by_name: auth.fullName,
      tested_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", itemId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "ENGAGEMENT",
    entityId: itemId,
    entityTitle: existing.unique_ref_number,
    previousValue: existing.execution_result,
    newValue: mappedResult,
  });

  return { success: true };
}

export async function createAuditFindingAction(input: {
  engagementId?: string;
  departmentId?: string;
  projectId?: string;
  title: string;
  riskRating?: string;
  criteria?: string;
  condition?: string;
  cause?: string;
  consequence?: string;
  correctiveAction?: string;
  financialExposureINR?: number;
  exposureCategory?: string;
  actionOwnerName?: string;
  targetClosureDate?: string;
  isAiGeneratedProposal?: boolean;
}) {
  const auth = await requireAudit("AUDIT_FINDINGS_MANAGE", {
    department_id: input.departmentId || null,
    project_id: input.projectId || null,
  });

  const code = `FND-AUD-2026-${Date.now().toString().slice(-4)}`;
  const { data, error } = await supabaseAdmin
    .from("audit_findings")
    .insert({
      finding_code: code,
      audit_plan_id: input.engagementId || null,
      department_id: input.departmentId || null,
      project_id: input.projectId || null,
      title: input.title.trim(),
      risk_rating: input.riskRating || "HIGH",
      criteria: input.criteria || "",
      condition: input.condition || "",
      cause: input.cause || "",
      consequence: input.consequence || "",
      corrective_action: input.correctiveAction || "",
      financial_exposure_inr: Number(input.financialExposureINR || 0),
      exposure_category: input.exposureCategory || null,
      action_owner_name: input.actionOwnerName || "",
      target_closure_date: input.targetClosureDate || null,
      finding_status: "DRAFT",
      is_ai_generated_proposal: Boolean(input.isAiGeneratedProposal),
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
    entityType: "FINDING",
    entityId: data.id,
    entityTitle: data.title,
  });

  return { success: true, data };
}

export async function submitAuditManagementResponseAction(findingId: string, responseText: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_findings")
    .select("id, title, finding_status, department_id, project_id")
    .eq("id", findingId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Finding not found." };

  const auth = await requireAudit("AUDIT_CAPA_RESPOND", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const { error } = await supabaseAdmin
    .from("audit_findings")
    .update({
      management_response: responseText,
      management_response_by: auth.fullName,
      management_response_date: new Date().toISOString().slice(0, 10),
      finding_status: "AGREED",
      updated_at: new Date().toISOString(),
    })
    .eq("id", findingId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "FINDING",
    entityId: findingId,
    entityTitle: existing.title,
    previousValue: existing.finding_status,
    newValue: "AGREED",
  });

  return { success: true };
}

export async function updateAuditFindingStatusAction(findingId: string, status: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_findings")
    .select("id, title, finding_status, department_id, project_id")
    .eq("id", findingId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Finding not found." };

  const auth = await requireAudit("AUDIT_FINDINGS_MANAGE", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const { error } = await supabaseAdmin
    .from("audit_findings")
    .update({ finding_status: status, updated_at: new Date().toISOString() })
    .eq("id", findingId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "FINDING",
    entityId: findingId,
    entityTitle: existing.title,
    previousValue: existing.finding_status,
    newValue: status,
  });

  return { success: true };
}

export async function updateAuditCapaProgressAction(actionId: string, progress: number, status: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_corrective_actions")
    .select("id, action_code, status, department_id, project_id")
    .eq("id", actionId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Corrective action not found." };

  const auth = await requireAudit("AUDIT_CAPA_RESPOND", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const { error } = await supabaseAdmin
    .from("audit_corrective_actions")
    .update({ progress_percent: progress, status, updated_at: new Date().toISOString() })
    .eq("id", actionId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "ACTION",
    entityId: actionId,
    entityTitle: existing.action_code,
    previousValue: existing.status,
    newValue: status,
  });

  return { success: true };
}

export async function verifyAuditCapaClosureAction(actionId: string, conclusion: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_corrective_actions")
    .select("id, action_code, status, department_id, project_id")
    .eq("id", actionId)
    .maybeSingle();
  if (!existing) return { success: false, error: "Corrective action not found." };

  const auth = await requireAudit("AUDIT_CAPA_MANAGE", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const { error } = await supabaseAdmin
    .from("audit_corrective_actions")
    .update({
      status: "CLOSED",
      progress_percent: 100,
      validation_conclusion: conclusion,
      validated_by: auth.fullName,
      validated_at: new Date().toISOString().slice(0, 10),
      updated_at: new Date().toISOString(),
    })
    .eq("id", actionId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "APPROVE",
    entityType: "ACTION",
    entityId: actionId,
    entityTitle: existing.action_code,
    previousValue: existing.status,
    newValue: "CLOSED",
  });

  return { success: true };
}

export async function createEvidenceRequestAction(input: {
  engagementId?: string;
  departmentId?: string;
  projectId?: string;
  title: string;
  description?: string;
  assignedOwner?: string;
  assignedOwnerEmail?: string;
  dueDate?: string;
  urgency?: string;
}) {
  const auth = await requireAudit("AUDIT_EVIDENCE_UPLOAD", {
    department_id: input.departmentId || null,
    project_id: input.projectId || null,
  });

  const code = `EVR-2026-${Date.now().toString().slice(-4)}`;
  const { data, error } = await supabaseAdmin
    .from("audit_evidence_vault")
    .insert({
      request_code: code,
      audit_plan_id: input.engagementId || null,
      department_id: input.departmentId || null,
      project_id: input.projectId || null,
      title: input.title.trim(),
      description: input.description || "",
      requested_by: auth.fullName,
      assigned_owner: input.assignedOwner || "Process Owner",
      assigned_owner_email: input.assignedOwnerEmail || "",
      due_date: input.dueDate || new Date().toISOString().slice(0, 10),
      status: "REQUESTED",
      urgency: input.urgency || "NORMAL",
    })
    .select()
    .single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "CREATE",
    entityType: "EVIDENCE",
    entityId: data.id,
    entityTitle: data.title,
  });

  return { success: true, data };
}

export async function updateEvidenceStatusAction(id: string, status: string, notes?: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_evidence_vault")
    .select("id, title, status, department_id, project_id")
    .eq("id", id)
    .maybeSingle();
  if (!existing) return { success: false, error: "Evidence request not found." };

  const requiredPerm = status === "SUBMITTED" ? "AUDIT_EVIDENCE_UPLOAD" : "AUDIT_FIELDWORK";
  const auth = await requireAudit(requiredPerm, {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });

  const { error } = await supabaseAdmin
    .from("audit_evidence_vault")
    .update({
      status,
      audit_review_notes: notes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "EVIDENCE",
    entityId: id,
    entityTitle: existing.title,
    previousValue: existing.status,
    newValue: status,
  });

  return { success: true };
}

export async function saveAuditReportAction(input: {
  id?: string;
  engagementId?: string;
  title?: string;
  executiveSummary?: string;
  overallOpinion?: string;
  classification?: string;
  reportData?: any;
}) {
  let scopedProjectId: string | undefined;
  const planId = input.engagementId;
  if (planId) {
    const { data: planRow } = await supabaseAdmin.from("audit_plans").select("project_id").eq("id", planId).maybeSingle();
    if (planRow?.project_id) scopedProjectId = planRow.project_id;
  } else if (input.id) {
    const { data: repRow } = await supabaseAdmin.from("audit_reports").select("audit_plan_id").eq("id", input.id).maybeSingle();
    if (repRow?.audit_plan_id) {
      const { data: planRow } = await supabaseAdmin.from("audit_plans").select("project_id").eq("id", repRow.audit_plan_id).maybeSingle();
      if (planRow?.project_id) scopedProjectId = planRow.project_id;
    }
  }
  const auth = await requireAudit(
    "AUDIT_ENGAGEMENTS_MANAGE",
    scopedProjectId ? { project_id: scopedProjectId } : undefined
  );
  if (input.id) {
    const { error } = await supabaseAdmin
      .from("audit_reports")
      .update({
        title: input.title,
        executive_summary: input.executiveSummary,
        overall_opinion: input.overallOpinion,
        classification: input.classification,
        report_data: input.reportData || {},
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.id);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  const reportNumber = `CAL/IAD/${Date.now().toString().slice(-5)}`;
  const { data, error } = await supabaseAdmin
    .from("audit_reports")
    .insert({
      report_number: reportNumber,
      audit_plan_id: input.engagementId || null,
      title: input.title || "Internal Audit Report",
      executive_summary: input.executiveSummary || "",
      overall_opinion: input.overallOpinion || "SATISFACTORY",
      classification: input.classification || "STRICTLY_CONFIDENTIAL",
      report_data: input.reportData || {},
      created_by: auth.userId,
    })
    .select()
    .single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function lockFinalAuditReportAction(reportId: string) {
  let scopedProjectId: string | undefined;
  const { data: repRow } = await supabaseAdmin.from("audit_reports").select("audit_plan_id").eq("id", reportId).maybeSingle();
  if (repRow?.audit_plan_id) {
    const { data: planRow } = await supabaseAdmin.from("audit_plans").select("project_id").eq("id", repRow.audit_plan_id).maybeSingle();
    if (planRow?.project_id) scopedProjectId = planRow.project_id;
  }
  const auth = await requireAudit(
    "AUDIT_REPORT_APPROVE",
    scopedProjectId ? { project_id: scopedProjectId } : undefined
  );
  const { error } = await supabaseAdmin
    .from("audit_reports")
    .update({
      is_locked_final: true,
      report_status: "LOCKED_PUBLISHED",
      issued_date: new Date().toISOString().slice(0, 10),
      signed_by_head: `${auth.fullName} (${auth.roleName})`,
      updated_at: new Date().toISOString(),
    })
    .eq("id", reportId);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "APPROVE",
    entityType: "REPORT",
    entityId: reportId,
    entityTitle: reportId,
    previousValue: "DRAFT",
    newValue: "LOCKED_PUBLISHED",
  });

  return { success: true };
}

export async function saveAuditRbacPolicyAction(
  roleCode: string,
  updates: {
    mask_pan_aadhaar?: boolean;
    view_payroll?: boolean;
    approve_scope?: boolean;
    override_doa?: boolean;
    sign_final_report?: boolean;
    trigger_adhoc?: boolean;
    export_raw_workpapers?: boolean;
  }
) {
  const auth = await requireAudit("AUDIT_SETTINGS");
  const { error } = await supabaseAdmin
    .from("audit_rbac_policies")
    .update({
      ...updates,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    })
    .eq("role_code", roleCode);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "USER",
    entityId: roleCode,
    entityTitle: `Audit RBAC Policy: ${roleCode}`,
  });

  return { success: true };
}

export async function saveAuditUserAccessAction(input: {
  targetUserId: string;
  roleCode: string;
  scope: ModuleScope;
}) {
  const auth = await requireAudit("AUDIT_SETTINGS");

  const { data: existingAccess } = await supabaseAdmin
    .from("user_module_access")
    .select("id, scope")
    .eq("user_id", input.targetUserId)
    .eq("module_code", "AUDIT_LENS")
    .is("dashboard_key", null)
    .maybeSingle();

  const existingScopeType = String((existingAccess?.scope as any)?.type || "all").toLowerCase();
  if (!existingAccess?.id || existingScopeType === "none") {
    return {
      success: false,
      error:
        "User does not have Chandak Audit Lens module access. Grant module access first in User Master (/users) or Module User Master (/masters/module-users).",
    };
  }

  const { error } = await supabaseAdmin
    .from("user_module_access")
    .update({
      role_code: input.roleCode,
      scope: input.scope,
      granted_by: auth.userId,
      granted_at: new Date().toISOString(),
    })
    .eq("id", existingAccess.id);
  if (error) return { success: false, error: error.message };

  // Also sync user_modules legacy entry if present
  const { data: mod } = await supabaseAdmin.from("modules_master").select("id").eq("code", "AUDIT_LENS").maybeSingle();
  if (mod?.id) {
    const { data: existingLegacy } = await supabaseAdmin
      .from("user_modules")
      .select("id")
      .eq("user_id", input.targetUserId)
      .eq("module_id", mod.id)
      .maybeSingle();
    if (!existingLegacy) {
      await supabaseAdmin.from("user_modules").insert({
        user_id: input.targetUserId,
        module_id: mod.id,
        is_default: false,
      });
    }
  }

  invalidateModuleAccessCache(input.targetUserId);

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "USER",
    entityId: input.targetUserId,
    entityTitle: `Shared Chandak Audit Lens access (${input.roleCode}, ${input.scope.type})`,
  });

  return { success: true };
}

export async function removeAuditUserAccessAction(targetUserId: string) {
  const auth = await requireAudit("AUDIT_SETTINGS");

  const { error } = await supabaseAdmin
    .from("user_module_access")
    .delete()
    .eq("user_id", targetUserId)
    .eq("module_code", "AUDIT_LENS");
  if (error) return { success: false, error: error.message };

  const { data: mod } = await supabaseAdmin.from("modules_master").select("id").eq("code", "AUDIT_LENS").maybeSingle();
  if (mod?.id) {
    await supabaseAdmin
      .from("user_modules")
      .delete()
      .eq("user_id", targetUserId)
      .eq("module_id", mod.id);
  }

  invalidateModuleAccessCache(targetUserId);

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "DELETE",
    entityType: "USER",
    entityId: targetUserId,
    entityTitle: "Revoked Chandak Audit Lens access",
  });

  return { success: true };
}
