import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { roleNeedsTwoFactor } from "@/lib/auth/two-factor";
import { resolveDesignProjectScopeFromModuleScope, type DesignProjectScope } from "./design-project-scope";

// ---------- server-side access guard for Design Tracking, DMAC and DMS ----------
// Server actions in this module run with full database access, so module permissions and project
// scope from user_module_access must be checked here. Legacy Design rows do not grant access.
export type DesignCap =
  | "any"
  | "admin"
  | "masters"
  | "matrix"
  | "drawings"
  | "gfc"
  | "design_tasks"
  | "dept_transfer"
  | "design_accept"
  | "transmittals"
  | "rfis"
  | "dms_view"
  | "dms_upload"
  | "dms_qc"
  | "dms_masters"
  | "dms_settings";

const CAP_LABEL: Record<DesignCap, string> = {
  any: "use Design Tracking",
  admin: "manage Design access and policies",
  masters: "manage Design masters",
  matrix: "edit the design matrix",
  drawings: "upload or change drawings",
  gfc: "approve drawings for GFC",
  design_tasks: "view design tasks and handoffs",
  dept_transfer: "transfer design tasks between departments",
  design_accept: "accept designs and close coordination",
  transmittals: "create transmittals",
  rfis: "manage RFIs",
  dms_view: "view DMS folders",
  dms_upload: "upload DMS documents",
  dms_qc: "approve or reject DMS QA",
  dms_masters: "manage DMS masters",
  dms_settings: "manage DMS settings",
};

const CAP_PERMISSION_MAP: Record<DesignCap, string> = {
  any: "DESIGN_PROJECTS_VIEW",
  admin: "DESIGN_SETTINGS",
  masters: "DESIGN_MASTERS_MANAGE",
  matrix: "MATRIX_EDIT",
  drawings: "DRAWINGS_UPLOAD",
  gfc: "DRAWINGS_APPROVE_GFC",
  design_tasks: "DESIGN_TASKS_VIEW",
  dept_transfer: "DESIGN_DEPT_TRANSFER",
  design_accept: "DESIGN_ACCEPT",
  transmittals: "TRANSMITTALS_CREATE",
  rfis: "RFIS_RAISE",
  dms_view: "DMS_VIEW",
  dms_upload: "DMS_UPLOAD",
  dms_qc: "DMS_QC_APPROVE",
  dms_masters: "DMS_MASTERS_MANAGE",
  dms_settings: "DMS_SETTINGS",
};

// Loaded once per request: a DMS action used to repeat these reads up to five times.
const loadDesignAccess = cache(async (userId: string) => {
  const { data } = await supabaseAdmin.from("design_user_access").select("*").eq("user_id", userId).maybeSingle();
  return data as Record<string, any> | null;
});
const isSuperAdminCached = cache(async (userId: string) => {
  const { hasPermission } = await import("@/lib/permissions");
  return hasPermission(userId, "SUPER_ADMIN");
});

/**
 * Which projects this person may see in Design Tracking. The module scope is authoritative;
 * a missing or revoked module grant returns no projects.
 * Used to filter data on the server so other projects never reach the browser.
 */
export async function getDesignProjectScope(userId: string): Promise<DesignProjectScope> {
  const { getUserModuleAccess, hasModuleAccess } = await import("@/lib/permissions/module-access");
  const isSuperAdmin = await isSuperAdminCached(userId);
  const moduleAccess = await getUserModuleAccess(userId, "DESIGN_TRACKING");
  if (!moduleAccess) {
    if (isSuperAdmin && (await hasModuleAccess(userId, "DESIGN_TRACKING"))) return { all: true, projectIds: null };
    return { all: false, projectIds: [] };
  }
  return resolveDesignProjectScopeFromModuleScope(moduleAccess?.scope);
}

/**
 * DMAC tables use dmac_projects ids, while Design access lists design_projects ids
 * (dmac_projects.legacy_design_project_id links them). Returns the dmac project ids this
 * person may see, or null for all projects.
 */
export async function getAllowedDmacProjectIds(userId: string): Promise<Set<string> | null> {
  const scope = await getDesignProjectScope(userId);
  if (scope.all) return null;
  const allowed = new Set(scope.projectIds);
  const { data, error } = await supabaseAdmin.from("dmac_projects").select("id, legacy_design_project_id");
  if (error) throw error;
  const out = new Set<string>();
  for (const p of data || []) {
    if (allowed.has(p.id) || (p.legacy_design_project_id && allowed.has(p.legacy_design_project_id))) out.add(p.id);
  }
  return out;
}

/** The id that Design access checks for a dmac project: its design_projects id when linked. */
export async function designScopeIdForDmacProject(dmacProjectId: string | null | undefined): Promise<string | null> {
  if (!dmacProjectId) return null;
  const { data, error } = await supabaseAdmin.from("dmac_projects").select("id, legacy_design_project_id").eq("id", dmacProjectId).maybeSingle();
  if (error) throw error;
  return data?.legacy_design_project_id || data?.id || dmacProjectId;
}

export async function requireDesign(
  cap: DesignCap,
  projectIds?: (string | null | undefined)[] | string | null,
  subProjectIds?: (string | null | undefined)[] | string | null
) {
  const { getCachedUser } = await import("@/lib/auth/cached-user");
  const { user } = await getCachedUser();
  if (!user) throw new Error("Please sign in again.");
  if (await isSuperAdminCached(user.id)) return user;

  const ids = (Array.isArray(projectIds) ? projectIds : [projectIds]).filter((x): x is string => !!x && x !== "ALL");
  const subIds = (Array.isArray(subProjectIds) ? subProjectIds : [subProjectIds]).filter((x): x is string => !!x && x !== "ALL");
  const reqPerm = CAP_PERMISSION_MAP[cap] || "DESIGN_PROJECTS_VIEW";
  // module-access keeps its own per-user cache, so repeated checks stay cheap
  const { can } = await import("@/lib/permissions/module-access");

  let allowedByModule = false;
  if (ids.length > 0 || subIds.length > 0) {
    const pairs = ids.length > 0 ? ids : [null];
    const subPairs = subIds.length > 0 ? subIds : [null];
    const checks: Promise<boolean>[] = [];
    for (const pid of pairs) {
      for (const sid of subPairs) {
        checks.push(can(user.id, "DESIGN_TRACKING", reqPerm, { project_id: pid, sub_project_id: sid }));
      }
    }
    allowedByModule = (await Promise.all(checks)).every(Boolean);
  } else {
    allowedByModule = await can(user.id, "DESIGN_TRACKING", reqPerm);
  }

  const access = await loadDesignAccess(user.id);
  if (access && roleNeedsTwoFactor(access.design_role)) {
    const { getCachedAal } = await import("@/lib/auth/cached-user");
    if ((await getCachedAal()) !== "aal2") throw new Error("Finish two-step sign-in to continue.");
  }
  if (!allowedByModule) {
    throw new Error(`Your Design module access does not allow you to ${CAP_LABEL[cap]} in the selected scope.`);
  }
  return user;
}

/** Succeeds if the user passes at least one of the listed Design capabilities within project scope. */
export async function requireDesignAny(
  caps: DesignCap[],
  projectIds?: (string | null | undefined)[] | string | null,
  subProjectIds?: (string | null | undefined)[] | string | null
) {
  let lastErr: unknown;
  for (const cap of caps) {
    try {
      return await requireDesign(cap, projectIds, subProjectIds);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Access denied for this Design action.");
}

// Files this module may hand out signed links for. Anything else (tickets, vehicles, meet…) is refused.
const DESIGN_FILE_BUCKETS = new Set(["design-drawings", "ticket-attachments", "dms-documents"]);
const DESIGN_FILE_PREFIXES = ["drawings/", "dms/"];

export function isDesignStoragePath(bucket: string, path: string): boolean {
  if (!DESIGN_FILE_BUCKETS.has(bucket)) return false;
  if (!path || path.includes("..") || path.startsWith("/")) return false;
  return DESIGN_FILE_PREFIXES.some((p) => path.startsWith(p));
}

// One path segment for storage keys: letters, digits, dash and underscore only.
export function safeStorageSegment(value: string | null | undefined, fallback: string): string {
  const s = String(value || "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[_.]+/, "")
    .slice(0, 64);
  return s || fallback;
}

/**
 * Resolve fail-closed Design Tracking project/tower scope from `user_module_access`.
 */
export async function resolveDesignProjectScope(userId: string): Promise<{
  unrestricted: boolean;
  projectIds: string[];
  towerIds: string[];
}> {
  const { getUserModuleAccess, hasModuleAccess } = await import("@/lib/permissions/module-access");
  const isSuperAdmin = await isSuperAdminCached(userId);
  const moduleAccess = await getUserModuleAccess(userId, "DESIGN_TRACKING");
  if (!moduleAccess) {
    if (isSuperAdmin && (await hasModuleAccess(userId, "DESIGN_TRACKING"))) {
      return { unrestricted: true, projectIds: [], towerIds: [] };
    }
    return { unrestricted: false, projectIds: [], towerIds: [] };
  }
  const scope = resolveDesignProjectScopeFromModuleScope(moduleAccess?.scope);
  const projectIds = scope.all ? [] : scope.projectIds;
  const towerIds =
    moduleAccess?.scope?.type === "projects"
      ? (moduleAccess.scope.sub_project_ids || []).map(String).filter(Boolean)
      : [];

  return {
    unrestricted: scope.all,
    projectIds,
    towerIds,
  };
}
