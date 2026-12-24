"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireAudit } from "@/lib/permissions/modules/audit";
import { auditSha256, writeAuditTrail } from "@/lib/audit/trail";

export type RealEstateSubledgerDomain =
  | "LAND_JDA"
  | "SALES_INTEGRITY"
  | "HANDOVER_CAM"
  | "COST_TO_COMPLETE"
  | "REAL_ESTATE_TAX"
  | "LABOR_HSE"
  | "MILESTONE_DEMAND"
  | "COMMERCIAL_LEASE";

export type FrameworkRecordType =
  | "RBAP_SCHEDULE"
  | "RACM_MATRIX"
  | "COMMITTEE_KAM"
  | "ROOT_CAUSE"
  | "FY_DRAFT_REPORT";

export async function saveAuditControlAction(input: {
  code: string;
  title: string;
  departmentId: string;
  processId?: string;
  subProcessName?: string;
  objective?: string;
  description?: string;
  type?: string;
  nature?: string;
  frequency?: string;
  isKeyControl?: boolean;
  controlOwner?: string;
  requiredEvidenceText?: string;
  linkedSopClauseIds?: string[];
  inherentRisk?: string;
  residualRisk?: string;
  testProcedure?: string;
}) {
  const auth = await requireAudit("AUDIT_PLAN_MANAGE", { department_id: input.departmentId || null });
  const { data, error } = await supabaseAdmin
    .from("audit_controls")
    .insert({
      code: input.code.trim().toUpperCase(),
      title: input.title.trim(),
      department_id: input.departmentId || null,
      process_id: input.processId || "",
      sub_process_name: input.subProcessName || "",
      objective: input.objective || "",
      description: input.description || "",
      control_type: input.type || "PREVENTIVE",
      control_nature: input.nature || "MANUAL",
      frequency: input.frequency || "MONTHLY",
      is_key_control: Boolean(input.isKeyControl),
      control_owner: input.controlOwner || auth.fullName,
      required_evidence_text: input.requiredEvidenceText || "",
      linked_sop_clause_ids: input.linkedSopClauseIds || [],
      inherent_risk: input.inherentRisk || "HIGH",
      residual_risk: input.residualRisk || "MEDIUM",
      test_procedure: input.testProcedure || "",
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
    entityTitle: data.title,
  });
  return { success: true, data };
}

export async function updateAuditControlAction(
  id: string,
  updates: { historicalEffectiveness?: string; residualRisk?: string; testProcedure?: string }
) {
  const { data: existing } = await supabaseAdmin
    .from("audit_controls")
    .select("id, title, department_id, historical_effectiveness")
    .eq("id", id)
    .maybeSingle();
  if (!existing) return { success: false, error: "Control not found." };

  const auth = await requireAudit("AUDIT_FIELDWORK", { department_id: existing.department_id });
  const { error } = await supabaseAdmin
    .from("audit_controls")
    .update({
      ...(updates.historicalEffectiveness ? { historical_effectiveness: updates.historicalEffectiveness, last_tested_date: new Date().toISOString().slice(0, 10) } : {}),
      ...(updates.residualRisk ? { residual_risk: updates.residualRisk } : {}),
      ...(updates.testProcedure !== undefined ? { test_procedure: updates.testProcedure } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "CONTROL",
    entityId: id,
    entityTitle: existing.title,
    previousValue: existing.historical_effectiveness,
    newValue: updates.historicalEffectiveness,
  });
  return { success: true };
}

export async function appendAuditSopClauseAction(
  sopId: string,
  clause: {
    clauseNumber: string;
    title: string;
    content: string;
    mandatoryRequirement?: boolean;
    delegationOfAuthority?: string;
  }
) {
  const { data: sop } = await supabaseAdmin
    .from("audit_sop_documents")
    .select("id, title, department_id")
    .eq("id", sopId)
    .maybeSingle();
  if (!sop) return { success: false, error: "SOP not found." };

  const auth = await requireAudit("AUDIT_SOP_MANAGE", { department_id: sop.department_id });
  const { data, error } = await supabaseAdmin
    .from("audit_sop_clauses")
    .insert({
      sop_id: sopId,
      clause_number: clause.clauseNumber,
      title: clause.title,
      content: clause.content,
      mandatory_requirement: Boolean(clause.mandatoryRequirement),
      delegation_of_authority: clause.delegationOfAuthority || null,
    })
    .select()
    .single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "SOP",
    entityId: sopId,
    entityTitle: `${sop.title} — ${clause.clauseNumber}`,
  });
  return { success: true, data };
}

export async function saveAuditKraRecordAction(input: {
  id?: string;
  userId?: string;
  userName: string;
  userRole: string;
  departmentId: string;
  financialYear: string;
  uploadedDocumentName?: string;
  ocrConfidenceScore?: number;
  kras: any[];
  finalizedScope?: string[];
  auditorAssigned?: string;
  status?: string;
}) {
  const auth = await requireAudit("AUDIT_KRA_MANAGE", { department_id: input.departmentId || null });
  const rowPayload = {
    department_id: input.departmentId || null,
    user_id: input.userId && /^[0-9a-f-]{36}$/i.test(input.userId) ? input.userId : auth.userId,
    user_name: input.userName,
    user_role: input.userRole,
    financial_year: input.financialYear || "FY2026-27",
    title: input.kras[0]?.title || `${input.userName} KRA Profile`,
    uploaded_document_name: input.uploadedDocumentName || null,
    ocr_confidence_score: input.ocrConfidenceScore ?? null,
    kras: input.kras || [],
    finalized_scope: input.finalizedScope || [],
    auditor_assigned: input.auditorAssigned || auth.fullName,
    status: input.status || "DRAFT_UPLOADED",
    updated_at: new Date().toISOString(),
  };

  const query = input.id
    ? supabaseAdmin.from("audit_kra_entries").update(rowPayload).eq("id", input.id).select().single()
    : supabaseAdmin.from("audit_kra_entries").insert({ ...rowPayload, created_by: auth.userId }).select().single();

  const { data, error } = await query;
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: input.id ? "UPDATE" : "CREATE",
    entityType: "USER",
    entityId: data.id,
    entityTitle: `KRA Scope: ${input.userName}`,
    newValue: rowPayload.status,
  });
  return { success: true, data };
}

export async function saveAuditReraRecordAction(input: {
  id?: string;
  projectId: string;
  quarter: string;
  totalCollectionsCr: number;
  designatedAccountDepositCr: number;
  depositPercent: number;
  architectCertDate?: string;
  engineerCertDate?: string;
  caCertDate?: string;
  status: string;
  remarks?: string;
}) {
  const auth = await requireAudit("AUDIT_REAL_ESTATE", { project_id: input.projectId || null });
  const row = {
    project_id: input.projectId,
    quarter: input.quarter,
    total_collections_cr: Number(input.totalCollectionsCr || 0),
    designated_account_deposit_cr: Number(input.designatedAccountDepositCr || 0),
    deposit_percent: Number(input.depositPercent || 0),
    architect_cert_date: input.architectCertDate || null,
    engineer_cert_date: input.engineerCertDate || null,
    ca_cert_date: input.caCertDate || null,
    status: input.status,
    remarks: input.remarks || "",
    updated_by: auth.userId,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = input.id
    ? await supabaseAdmin.from("audit_rera_records").update(row).eq("id", input.id).select().single()
    : await supabaseAdmin.from("audit_rera_records").insert(row).select().single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: input.id ? "UPDATE" : "CREATE",
    entityType: "REPORT",
    entityId: data.id,
    entityTitle: `RERA Compliance (${input.quarter})`,
    newValue: input.status,
  });
  return { success: true, data };
}

export async function saveAuditForm3SimulationAction(sim: any) {
  const auth = await requireAudit("AUDIT_REAL_ESTATE", { project_id: sim.projectId || null });
  const { data, error } = await supabaseAdmin
    .from("audit_form3_simulations")
    .upsert(
      {
        project_id: sim.projectId,
        project_name: sim.projectName || "",
        rera_registration_number: sim.reraRegistrationNumber || "",
        as_of_quarter: sim.asOfQuarter || "Q3 FY27",
        ca_compliance_status: sim.caComplianceStatus || "CERTIFIED_CLEAR",
        payload: sim,
        updated_by: auth.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "project_id" }
    )
    .select()
    .single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "REPORT",
    entityId: sim.projectId,
    entityTitle: `MahaRERA Form-3: ${sim.projectName}`,
    newValue: sim.caComplianceStatus,
  });
  return { success: true, data };
}

export async function saveAuditContractorBillAction(bill: any) {
  const auth = await requireAudit("AUDIT_REAL_ESTATE", { project_id: bill.projectId || null });
  const row = {
    ...(bill.id ? { id: bill.id } : {}),
    bill_number: bill.billNumber || `RA-${Date.now().toString().slice(-5)}`,
    project_id: bill.projectId,
    contractor_name: bill.contractorName || "",
    work_order_ref: bill.workOrderRef || "",
    package_category: bill.packageCategory || "CIVIL_STRUCTURE",
    bill_date: bill.billDate || null,
    gross_amount_inr: Number(bill.grossAmountINR || 0),
    net_payable_inr: Number(bill.netPayableINR || 0),
    audit_conclusion: bill.auditConclusion || "UNDER_AUDIT_QUERY",
    debit_note_issued_inr: Number(bill.debitNoteIssuedINR || 0),
    debit_note_ref: bill.debitNoteRef || null,
    payload: bill,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = bill.id
    ? await supabaseAdmin.from("audit_contractor_bills").update(row).eq("id", bill.id).select().single()
    : await supabaseAdmin.from("audit_contractor_bills").insert({ ...row, created_by: auth.userId }).select().single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: bill.id ? "UPDATE" : "CREATE",
    entityType: "RA_BILL",
    entityId: data.id,
    entityTitle: `${data.bill_number} — ${data.contractor_name}`,
    newValue: data.audit_conclusion,
  });
  return { success: true, data };
}

export async function saveAuditMaterialReconciliationAction(recon: any) {
  const auth = await requireAudit("AUDIT_REAL_ESTATE", { project_id: recon.projectId || null });
  const row = {
    project_id: recon.projectId,
    material_type: recon.materialType || "TMT_REBAR_STEEL",
    structural_element: recon.structuralElement || "",
    variance_percent: Number(recon.variancePercent || 0),
    financial_exposure_inr: Number(recon.financialExposureINR || 0),
    audit_status: recon.auditStatus || "PASS_WITHIN_TOLERANCE",
    payload: recon,
    updated_by: auth.userId,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = recon.id
    ? await supabaseAdmin.from("audit_material_reconciliations").update(row).eq("id", recon.id).select().single()
    : await supabaseAdmin.from("audit_material_reconciliations").insert(row).select().single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: recon.id ? "UPDATE" : "CREATE",
    entityType: "MATERIAL_RECON",
    entityId: data.id,
    entityTitle: `${data.material_type} — ${data.structural_element}`,
    newValue: data.audit_status,
  });
  return { success: true, data };
}

export async function updateAuditAnomalyStatusAction(id: string, status: string) {
  const { data: existing } = await supabaseAdmin
    .from("audit_anomalies")
    .select("id, title, department_id, project_id, status, payload")
    .eq("id", id)
    .maybeSingle();
  if (!existing) return { success: false, error: "Anomaly not found." };

  const auth = await requireAudit("AUDIT_FIELDWORK", {
    department_id: existing.department_id,
    project_id: existing.project_id,
  });
  const nextPayload = { ...(existing.payload || {}), status };
  const { error } = await supabaseAdmin
    .from("audit_anomalies")
    .update({ status, payload: nextPayload, updated_by: auth.userId, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "FINDING",
    entityId: id,
    entityTitle: existing.title,
    previousValue: existing.status,
    newValue: status,
  });
  return { success: true };
}

export async function saveAuditRealEstateSubledgerAction(
  domainType: RealEstateSubledgerDomain,
  record: any
) {
  const auth = await requireAudit("AUDIT_REAL_ESTATE", {
    department_id: record.departmentId || null,
    project_id: record.projectId || null,
  });

  const row = {
    domain_type: domainType,
    project_id: record.projectId || null,
    department_id: record.departmentId || null,
    ref_code: record.bookingRef || record.parcelCode || record.workOrderRef || record.unitCode || null,
    title:
      record.contractorName ||
      record.packageCategory ||
      record.taxCategory ||
      record.milestoneName ||
      record.tenantName ||
      record.parcelCode ||
      record.unitNumber ||
      domainType,
    risk_rating: record.riskRating || record.seniorAuditorRiskLevel || "MEDIUM",
    status:
      record.auditConclusion ||
      record.auditStatus ||
      record.auditRiskStatus ||
      record.camTrueUpStatus ||
      record.doaCompliance ||
      "OPEN",
    exposure_inr: Number(
      record.varianceShortfallINR ||
        record.ghostLaborWageExposureINR ||
        record.penaltyAssessedINR ||
        record.totalDiscountGivenINR ||
        0
    ),
    payload: record,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = record.id && !String(record.id).startsWith("LAB-")
    ? await supabaseAdmin.from("audit_real_estate_subledgers").update(row).eq("id", record.id).select().single()
    : await supabaseAdmin
        .from("audit_real_estate_subledgers")
        .insert({ ...row, created_by: auth.userId })
        .select()
        .single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: record.id ? "UPDATE" : "CREATE",
    entityType: domainType === "LAND_JDA" ? "LAND_AUDIT" : domainType === "SALES_INTEGRITY" ? "SALES_AUDIT" : "HANDOVER_AUDIT",
    entityId: data.id,
    entityTitle: `${domainType}: ${row.title}`,
    newValue: row.status,
  });
  return { success: true, data };
}

export async function saveAuditScopeItemAction(item: any) {
  const auth = await requireAudit("AUDIT_PLAN_MANAGE", { department_id: item.departmentId || null });
  const row = {
    department_id: item.departmentId,
    department_name: item.departmentName || "",
    item_number: Number(item.itemNumber || 1),
    category: item.category || "OPERATIONAL_AUDIT",
    checkpoint_title: item.checkpointTitle || "Audit Checkpoint",
    risk_level: item.riskLevel || "MEDIUM",
    audit_status: item.auditStatus || "PENDING_TESTING",
    financial_exposure_inr: Number(item.financialExposureINR || 0),
    payload: item,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = item.id && !String(item.id).startsWith("SCP-")
    ? await supabaseAdmin.from("audit_scope_items").update(row).eq("id", item.id).select().single()
    : await supabaseAdmin.from("audit_scope_items").insert({ ...row, created_by: auth.userId }).select().single();
  if (error) return { success: false, error: error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: item.id ? "UPDATE" : "CREATE",
    entityType: "ENGAGEMENT",
    entityId: data.id,
    entityTitle: data.checkpoint_title,
    newValue: data.audit_status,
  });
  return { success: true, data };
}

export async function saveAuditFrameworkRecordAction(
  frameworkType: FrameworkRecordType,
  record: any
) {
  const perm = frameworkType === "FY_DRAFT_REPORT" && record.status === "FINAL_LOCKED"
    ? "AUDIT_REPORT_APPROVE"
    : "AUDIT_PLAN_MANAGE";
  const auth = await requireAudit(perm, {
    department_id: record.departmentId || null,
    project_id: record.projectId || null,
  });

  const payload =
    frameworkType === "FY_DRAFT_REPORT" && record.status === "FINAL_LOCKED" && !record.sha256Seal
      ? { ...record, sha256Seal: auditSha256(JSON.stringify(record)) }
      : record;

  const row = {
    framework_type: frameworkType,
    department_id: record.departmentId || null,
    project_id: record.projectId || null,
    title: record.auditTitle || record.title || record.controlCode || record.findingTitle || frameworkType,
    status: record.status || record.operatingEffectiveness || "ACTIVE",
    payload,
    updated_by: auth.userId,
    updated_at: new Date().toISOString(),
  };

  const isExistingUuid = Boolean(record.id && !String(record.id).startsWith("FY-") && !String(record.id).startsWith("RBAP-") && !String(record.id).startsWith("RACM-"));
  let res;
  if (frameworkType === "FY_DRAFT_REPORT") {
    const { data: existingDraft } = await supabaseAdmin
      .from("audit_framework_records")
      .select("id")
      .eq("framework_type", "FY_DRAFT_REPORT")
      .limit(1)
      .maybeSingle();
    res = existingDraft?.id
      ? await supabaseAdmin.from("audit_framework_records").update(row).eq("id", existingDraft.id).select().single()
      : await supabaseAdmin.from("audit_framework_records").insert(row).select().single();
  } else {
    res = isExistingUuid
      ? await supabaseAdmin.from("audit_framework_records").update(row).eq("id", record.id).select().single()
      : await supabaseAdmin.from("audit_framework_records").insert(row).select().single();
  }

  if (res.error) return { success: false, error: res.error.message };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: frameworkType === "FY_DRAFT_REPORT" ? "REPORT" : "ENGAGEMENT",
    entityId: res.data.id,
    entityTitle: row.title,
    newValue: row.status,
  });
  return { success: true, data: res.data };
}
