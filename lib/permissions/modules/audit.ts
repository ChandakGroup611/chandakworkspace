import { getCachedUser } from "@/lib/auth/cached-user";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { checkIsSuperAdmin } from "@/lib/repositories/users";
import { can, getModuleRole, RecordScopeConstraint, UserModuleRole } from "../module-access";

export const AUDIT_LENS_MODULE = "AUDIT_LENS" as const;

export const AUDIT_ROLES = {
  AUDIT_ADMIN: "AUDIT_ADMIN",
  AUDIT_LEAD: "AUDIT_LEAD",
  STANDARD: "STANDARD",
  AUDITEE: "AUDITEE",
  VIEWER: "VIEWER",
} as const;

export const AUDIT_PERMISSIONS = {
  AUDIT_VIEW: "AUDIT_VIEW",
  AUDIT_PLAN_MANAGE: "AUDIT_PLAN_MANAGE",
  AUDIT_ENGAGEMENTS_MANAGE: "AUDIT_ENGAGEMENTS_MANAGE",
  AUDIT_FIELDWORK: "AUDIT_FIELDWORK",
  AUDIT_EVIDENCE_UPLOAD: "AUDIT_EVIDENCE_UPLOAD",
  AUDIT_FINDINGS_MANAGE: "AUDIT_FINDINGS_MANAGE",
  AUDIT_CAPA_MANAGE: "AUDIT_CAPA_MANAGE",
  AUDIT_CAPA_RESPOND: "AUDIT_CAPA_RESPOND",
  AUDIT_REPORT_APPROVE: "AUDIT_REPORT_APPROVE",
  AUDIT_REAL_ESTATE: "AUDIT_REAL_ESTATE",
  AUDIT_RERA_VIEW: "AUDIT_RERA_VIEW",
  AUDIT_SOP_MANAGE: "AUDIT_SOP_MANAGE",
  AUDIT_KRA_MANAGE: "AUDIT_KRA_MANAGE",
  AUDIT_DATA_ACCESS: "AUDIT_DATA_ACCESS",
  AUDIT_HR_DATA_ACCESS: "AUDIT_HR_DATA_ACCESS",
  AUDIT_SETTINGS: "AUDIT_SETTINGS",
} as const;

export type AuditRole = keyof typeof AUDIT_ROLES;
export type AuditPermission = keyof typeof AUDIT_PERMISSIONS;

export interface AuditAuthContext {
  userId: string;
  email?: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  permissions: string[];
  isSuperAdmin: boolean;
  isAuditAdmin: boolean;
  moduleRole: UserModuleRole | null;
}

export async function canAudit(
  userId: string,
  permission: AuditPermission,
  record?: RecordScopeConstraint
): Promise<boolean> {
  return can(userId, AUDIT_LENS_MODULE, permission, record);
}

/**
 * Server-side authorization guard for Chandak Audit Lens actions and routes.
 */
export async function requireAudit(
  permission: AuditPermission = "AUDIT_VIEW",
  record?: RecordScopeConstraint
): Promise<AuditAuthContext> {
  const { user } = await getCachedUser();
  if (!user || !user.id) {
    throw new Error("Unauthorized: Please sign in to access Chandak Audit Lens.");
  }

  const allowed = await can(user.id, AUDIT_LENS_MODULE, permission, record);
  if (!allowed) {
    throw new Error(`Forbidden: Missing ${permission} permission in Chandak Audit Lens.`);
  }

  const [modRole, isSuperAdmin, userRow] = await Promise.all([
    getModuleRole(user.id, AUDIT_LENS_MODULE),
    checkIsSuperAdmin(user.id),
    supabaseAdmin
      .from("user_master")
      .select("full_name, email")
      .eq("id", user.id)
      .maybeSingle()
      .then((r) => r.data),
  ]);
  const isAuditAdmin = isSuperAdmin || modRole?.role_code === "AUDIT_ADMIN";

  return {
    userId: user.id,
    email: user.email || userRow?.email || "",
    fullName: userRow?.full_name || user.user_metadata?.full_name || user.email?.split("@")[0] || "Auditor",
    roleCode: modRole?.role_code || (isSuperAdmin ? "AUDIT_ADMIN" : "STANDARD"),
    roleName: modRole?.role_name || (isSuperAdmin ? "Chief Audit Executive / Audit Admin" : "Auditor"),
    permissions: isSuperAdmin
      ? Object.values(AUDIT_PERMISSIONS)
      : (modRole?.permissions || []),
    isSuperAdmin,
    isAuditAdmin,
    moduleRole: modRole,
  };
}
