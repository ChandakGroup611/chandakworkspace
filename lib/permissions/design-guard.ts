import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { roleNeedsTwoFactor } from "@/lib/auth/two-factor";

// ---------- server-side access guard for Design Tracking, DMAC and DMS ----------
// Server actions in this module run with full database access, so this guard is what enforces the
// Design access set on Design → Access & roles (design_user_access): the person's Design role, their
// project scope (all projects or the assigned ones) and the capability switches. Super Admin passes.
export type DesignCap = "any" | "admin" | "masters" | "matrix" | "drawings" | "gfc" | "transmittals" | "rfis";

const CAP_COLUMN: Record<Exclude<DesignCap, "any" | "admin">, string> = {
  masters: "can_masters_manage", matrix: "can_matrix_edit", drawings: "can_drawings_upload",
  gfc: "can_drawings_approve_gfc", transmittals: "can_transmittals_create", rfis: "can_rfis_manage",
};
const CAP_LABEL: Record<DesignCap, string> = {
  any: "use Design Tracking", admin: "manage Design access and policies", masters: "manage Design masters",
  matrix: "edit the design matrix", drawings: "upload or change drawings", gfc: "approve drawings for GFC",
  transmittals: "create transmittals", rfis: "manage RFIs",
};

const CAP_PERMISSION_MAP: Record<DesignCap, string> = {
  any: "DESIGN_PROJECTS_VIEW",
  admin: "DESIGN_SETTINGS",
  masters: "DESIGN_MASTERS_MANAGE",
  matrix: "MATRIX_EDIT",
  drawings: "DRAWINGS_UPLOAD",
  gfc: "DRAWINGS_APPROVE_GFC",
  transmittals: "TRANSMITTALS_CREATE",
  rfis: "RFIS_RAISE",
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
const canCached = cache(async (userId: string, perm: string, projectId: string | null, subProjectId: string | null) => {
  const { can } = await import("@/lib/permissions/module-access");
  if (!projectId && !subProjectId) return can(userId, "DESIGN_TRACKING", perm);
  return can(userId, "DESIGN_TRACKING", perm, { project_id: projectId, sub_project_id: subProjectId });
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
    // No Design access row: the module role alone decides, and it carries no project list.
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
  if (await isSuperAdminCached(user.id)) return user;

  const ids = (Array.isArray(projectIds) ? projectIds : [projectIds]).filter((x): x is string => !!x && x !== "ALL");
  const subIds = (Array.isArray(subProjectIds) ? subProjectIds : [subProjectIds]).filter((x): x is string => !!x && x !== "ALL");
  const reqPerm = CAP_PERMISSION_MAP[cap] || "DESIGN_PROJECTS_VIEW";

  let allowedByModule = false;
  if (ids.length > 0 || subIds.length > 0) {
    const pairs = ids.length > 0 ? ids : [null];
    const subPairs = subIds.length > 0 ? subIds : [null];
    const checks: Promise<boolean>[] = [];
    for (const pid of pairs) {
      for (const sid of subPairs) {
        checks.push(canCached(user.id, reqPerm, pid, sid));
      }
    }
    allowedByModule = (await Promise.all(checks)).every(Boolean);
  } else {
    allowedByModule = await canCached(user.id, reqPerm, null, null);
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
  if (cap === "admin" && !isDesignAdmin) throw new Error(`Only a Design administrator can ${CAP_LABEL.admin}.`);
  if (!isDesignAdmin && cap !== "any" && cap !== "admin" && !access[CAP_COLUMN[cap]]) {
    throw new Error(`Your Design access doesn't allow you to ${CAP_LABEL[cap]}.`);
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
  const cleaned = String(value || "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  return cleaned.replace(/^_+$/, "") ? cleaned : fallback;
}
