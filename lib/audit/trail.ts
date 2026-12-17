import crypto from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import type { ModuleScope } from "@/lib/permissions/module-access";
import type { AuditProjectMatcher } from "@/lib/audit/live-summary";

export async function loadAuditProjectMatchers(): Promise<AuditProjectMatcher[]> {
  const [auditProjRes, designProjRes] = await Promise.all([
    supabaseAdmin.from("audit_projects").select("id, code, name").eq("is_deleted", false).limit(400),
    supabaseAdmin.from("design_projects").select("id, code, name").limit(400),
  ]);
  const combined: AuditProjectMatcher[] = [];
  const seen = new Set<string>();
  for (const row of [...(auditProjRes.data || []), ...(designProjRes.data || [])]) {
    const id = String(row.id);
    if (seen.has(id)) continue;
    seen.add(id);
    combined.push({ id, code: String(row.code || ""), name: String(row.name || "") });
  }
  return combined;
}

export function auditSha256(input: string): string {
  return "sha256_" + crypto.createHash("sha256").update(input).digest("hex").slice(0, 32);
}

export function isAuditRecordInScope(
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

export async function writeAuditTrail(params: {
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
    const sig = auditSha256(`${params.actorId}:${params.action}:${params.entityType}:${params.entityId}:${Date.now()}`);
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
