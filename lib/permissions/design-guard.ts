import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { roleNeedsTwoFactor } from "@/lib/auth/two-factor";

// ---------- server-side access guard for Design Tracking, DMAC and DMS ----------
// Server actions in this module run with full database access, so this guard is what enforces the
// Design access set on Design → Access & roles (design_user_access): the person's Design role, their
// project scope (all projects or the assigned ones) and the capability switches. Super Admin passes.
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

const CAP_COLUMN: Record<Exclude<DesignCap, "any" | "admin">, string> = {
  masters: "can_masters_manage",
  matrix: "can_matrix_edit",
  drawings: "can_drawings_upload",
  gfc: "can_drawings_approve_gfc",
  design_tasks: "can_drawings_upload",
  dept_transfer: "can_drawings_approve_gfc",
  design_accept: "can_drawings_approve_gfc",
  transmittals: "can_transmittals_create",
  rfis: "can_rfis_manage",
  dms_view: "can_drawings_upload",
  dms_upload: "can_drawings_upload",
  dms_qc: "can_drawings_approve_gfc",
  dms_masters: "can_masters_manage",
  dms_settings: "dms_settings_strict",
};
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

export type DesignProjectScope = { all: true; projectIds: null } | { all: false; projectIds: string[] };

/**
 * Which projects this person may see in Design Tracking. Super Admins, Design administrators and
 * people with project access "ALL" see everything; everyone else sees only their assigned projects.
 * Used to filter data on the server so other projects never reach the browser.
 */
export async function getDesignProjectScope(userId: string): Promise<DesignProjectScope> {
  if (await isSuperAdminCached(userId)) return { all: true, projectIds: null };
  const access = await loadDesignAccess(userId);
  if (!access) {
    // Check module-level RBAC assignment and scope when no legacy design_user_access row exists
    const { getUserModuleEntitlements } = await import("@/lib/permissions/module-access");
    const ent = await getUserModuleEntitlements(userId);
    const designRole = ent.moduleRoles.find((m) => m.module_code === "DESIGN_TRACKING");
    if (!designRole) {
      return { all: false, projectIds: [] };
    }
    if (designRole.scope?.type === "projects" && Array.isArray(designRole.scope.project_ids)) {
      return { all: false, projectIds: designRole.scope.project_ids.map(String).filter(Boolean) };
    }
    return { all: true, projectIds: null };
  }
  const isDesignAdmin = String(access.design_role || "").toUpperCase() === "DESIGN_ADMIN";
  if (isDesignAdmin || String(access.project_access_type || "ALL").toUpperCase() !== "SPECIFIC") {
    return { all: true, projectIds: null };
  }
  return { all: false, projectIds: (access.assigned_project_ids || []).filter(Boolean) };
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
  const { data } = await supabaseAdmin.from("dmac_projects").select("id, legacy_design_project_id");
  const out = new Set<string>();
  for (const p of data || []) {
    if (allowed.has(p.id) || (p.legacy_design_project_id && allowed.has(p.legacy_design_project_id))) out.add(p.id);
  }
  return out;
}

/** The id that Design access checks for a dmac project: its design_projects id when linked. */
export async function designScopeIdForDmacProject(dmacProjectId: string | null | undefined): Promise<string | null> {
  if (!dmacProjectId) return null;
  const { data } = await supabaseAdmin.from("dmac_projects").select("id, legacy_design_project_id").eq("id", dmacProjectId).maybeSingle();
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
  const { hasPermission } = await import("@/lib/permissions");
  if (await hasPermission(user.id, "SUPER_ADMIN")) return user;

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
  if (allowedByModule) {
    // The Design project limits apply even when the module role allows the action
    if (access && ids.length > 0) {
      const isDesignAdmin = String(access.design_role || "").toUpperCase() === "DESIGN_ADMIN";
      if (!isDesignAdmin && String(access.project_access_type || "ALL").toUpperCase() === "SPECIFIC") {
        const allowed: string[] = access.assigned_project_ids || [];
        if (ids.some((id) => !allowed.includes(id))) throw new Error("This project is outside your assigned Design projects.");
      }
    }
    // Also enforce sub-project isolation if design_user_access restricts sub-projects
    if (access && subIds.length > 0) {
      const isDesignAdmin = String(access.design_role || "").toUpperCase() === "DESIGN_ADMIN";
      const assignedSubs: string[] = access.assigned_sub_project_ids || [];
      if (!isDesignAdmin && assignedSubs.length > 0 && subIds.some((sid) => !assignedSubs.includes(sid))) {
        throw new Error("This sub-project is outside your assigned Design sub-projects.");
      }
    }
    return user;
  }

  if (!access) throw new Error("You don't have access to Design Tracking. Ask a Design administrator to add you.");
  const isDesignAdmin = String(access.design_role || "").toUpperCase() === "DESIGN_ADMIN";
  if ((cap === "admin" || cap === "dms_settings") && !isDesignAdmin) {
    throw new Error(`Only a Design administrator can ${CAP_LABEL[cap]}.`);
  }
  if (!isDesignAdmin && cap !== "any" && cap !== "admin") {
    const col = CAP_COLUMN[cap];
    if (!col || !access[col]) {
      throw new Error(`Your Design access doesn't allow you to ${CAP_LABEL[cap]}.`);
    }
  }
  if (!isDesignAdmin && ids.length && String(access.project_access_type || "ALL").toUpperCase() === "SPECIFIC") {
    const allowed: string[] = access.assigned_project_ids || [];
    if (ids.some((id) => !allowed.includes(id))) throw new Error("This project is outside your assigned Design projects.");
  }
  if (!isDesignAdmin && subIds.length > 0) {
    const allowedSubs: string[] = access.assigned_sub_project_ids || [];
    if (allowedSubs.length > 0 && subIds.some((sid) => !allowedSubs.includes(sid))) {
      throw new Error("This sub-project is outside your assigned Design sub-projects.");
    }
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
 * Resolve fail-closed Design Tracking project/tower scope from both unified
 * `user_module_access` and legacy `design_user_access`.
 */
export async function resolveDesignProjectScope(userId: string): Promise<{
  unrestricted: boolean;
  projectIds: string[];
  towerIds: string[];
}> {
  if (await isSuperAdminCached(userId)) {
    return { unrestricted: true, projectIds: [], towerIds: [] };
  }
  const { getUserModuleAccess } = await import("@/lib/permissions/module-access");
  const [uma, access] = await Promise.all([
    getUserModuleAccess(userId, "DESIGN_TRACKING"),
    loadDesignAccess(userId),
  ]);
  if (!uma && !access) {
    return { unrestricted: false, projectIds: [], towerIds: [] };
  }
  if (uma?.scope?.type === "none" || String(access?.design_role || "").toUpperCase() === "NONE") {
    return { unrestricted: false, projectIds: [], towerIds: [] };
  }

  const umaRestricted = uma?.scope?.type === "projects" && Array.isArray(uma.scope.project_ids);
  const accessRestricted =
    access &&
    String(access.design_role || "").toUpperCase() !== "DESIGN_ADMIN" &&
    String(access.project_access_type || "ALL").toUpperCase() === "SPECIFIC";

  const projectIds = umaRestricted
    ? (uma!.scope!.project_ids as string[])
    : accessRestricted
      ? (access!.assigned_project_ids || [])
      : [];

  const towerIds = accessRestricted ? (access!.assigned_sub_project_ids || []) : [];

  return {
    unrestricted: !umaRestricted && !accessRestricted,
    projectIds,
    towerIds,
  };
}
