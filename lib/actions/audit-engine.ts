"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireAudit } from "@/lib/permissions/modules/audit";
import { auditSha256, isAuditRecordInScope, writeAuditTrail } from "@/lib/audit/trail";
import {
  callAuditEngine,
  type AuditCatalogItem,
  type AuditEngineStatus,
  type AuditQueryResult,
} from "@/lib/audit/engine";

export async function fetchAuditEngineCatalogAction(): Promise<{
  ok: boolean;
  items: AuditCatalogItem[];
  status: AuditEngineStatus | null;
  error?: string;
}> {
  const auth = await requireAudit("AUDIT_DATA_ACCESS");
  const res = await callAuditEngine<{ items: AuditCatalogItem[]; status: AuditEngineStatus }>(
    "/api/catalog",
    auth
  );
  if (!res.ok) {
    return { ok: false, items: [], status: null, error: res.error };
  }
  return {
    ok: true,
    items: res.data.items || [],
    status: res.data.status || null,
  };
}

export async function queryAuditEngineAction(
  queryKey: string,
  params: { project?: string; search?: string; from_date?: string; to_date?: string; limit?: number } = {}
): Promise<{ ok: boolean; data?: AuditQueryResult; error?: string }> {
  const requiredPerm = queryKey === "in4.hr_sod" ? "AUDIT_HR_DATA_ACCESS" : "AUDIT_DATA_ACCESS";
  const auth = await requireAudit(requiredPerm);

  const res = await callAuditEngine<AuditQueryResult>("/api/query", auth, {
    method: "POST",
    body: { query_key: queryKey, params },
  });

  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "VIEW",
    entityType: "EVIDENCE",
    entityId: queryKey,
    entityTitle: `Live ${res.data.source} query: ${queryKey} (${res.data.returned_rows}/${res.data.total_rows} rows)`,
    newValue: res.data.sha256_hash,
  });

  return { ok: true, data: res.data };
}

export async function saveAuditEvidenceSnapshotAction(input: {
  source: "IN4" | "SFDC";
  queryKey: string;
  queryTitle: string;
  params?: Record<string, unknown>;
  summary?: Record<string, unknown>;
  rows: Record<string, unknown>[];
  findingId?: string | null;
  engagementId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
}) {
  const auth = await requireAudit("AUDIT_DATA_ACCESS", {
    department_id: input.departmentId || null,
    project_id: input.projectId || null,
  });

  const rows = Array.isArray(input.rows) ? input.rows.slice(0, 200) : [];
  const params = input.params || {};
  const summary = input.summary || {};
  const sha256Hash = auditSha256(
    JSON.stringify({
      source: input.source,
      queryKey: input.queryKey,
      params,
      rows,
    })
  );

  const { data, error } = await supabaseAdmin
    .from("audit_evidence_snapshots")
    .insert({
      finding_id: input.findingId || null,
      engagement_id: input.engagementId || null,
      department_id: input.departmentId || null,
      project_id: input.projectId || null,
      source: input.source,
      query_key: input.queryKey,
      query_title: input.queryTitle || input.queryKey,
      params,
      summary,
      result_data: rows,
      sha256_hash: sha256Hash,
      row_count: rows.length,
      fetched_by: auth.userId,
      fetched_by_name: auth.fullName,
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
    entityTitle: `Snapshot [${input.source}] ${input.queryTitle || input.queryKey} (${rows.length} rows)`,
    newValue: sha256Hash,
  });

  return { success: true, data };
}

export async function listAuditEvidenceSnapshotsAction(limit = 50) {
  const auth = await requireAudit("AUDIT_VIEW");
  const scope = auth.moduleRole?.scope;
  const { data, error } = await supabaseAdmin
    .from("audit_evidence_snapshots")
    .select("*")
    .order("fetched_at", { ascending: false })
    .limit(Math.min(100, Math.max(1, limit)));

  if (error) return { success: false, error: error.message, items: [] };
  const items = (data || []).filter((row: any) =>
    isAuditRecordInScope(scope, { department_id: row.department_id, project_id: row.project_id }, auth.isAuditAdmin)
  );
  return { success: true, items };
}

export async function refreshAuditEngineAction(source: "all" | "sfdc" | "in4" = "all", full = false) {
  const auth = await requireAudit("AUDIT_SETTINGS");
  const res = await callAuditEngine<{ ok: boolean; message: string }>("/api/refresh", auth, {
    method: "POST",
    body: { source, full },
  });
  if (!res.ok) return { success: false, error: res.error };

  await writeAuditTrail({
    actorId: auth.userId,
    actorName: auth.fullName,
    actorRole: auth.roleCode,
    action: "UPDATE",
    entityType: "CONTROL",
    entityId: `ENGINE_REFRESH_${source.toUpperCase()}`,
    entityTitle: `Triggered ${source.toUpperCase()} cache refresh (full=${full})`,
  });

  return { success: true, message: res.data.message };
}

export async function testAuditEngineConnectionAction() {
  const auth = await requireAudit("AUDIT_SETTINGS");
  const res = await callAuditEngine<{
    sfdc?: { ok: boolean; message: string };
    in4?: { ok: boolean; message: string };
  }>("/api/admin/connection", auth);
  if (!res.ok) return { success: false, error: res.error };
  return { success: true, result: res.data };
}
