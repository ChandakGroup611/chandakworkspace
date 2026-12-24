import { supabaseAdmin } from "@/lib/supabase/service_role";
import { MODULE_REGISTRY } from "@/lib/modules/registry.generated";

// ============================================================================
// Chandak Workspace — Module-Wise RBAC Authorization Engine
// Specification: docs/MODULE_RBAC_DESIGN.md & docs/ACCESS_RULES.md
// ============================================================================

export type ModuleCode =
  | "TASK_WORKFLOW"
  | "VEHICLE_DESK"
  | "DESIGN_TRACKING"
  | "CHANDAK_MEET"
  | "ORG_BUDGET"
  | "DASHBOARDS"
  | "AMC"
  | "AUDIT_LENS"
  | "CHANDAK_MESSENGER"
  | "LIAISON"
  | "HOD_MEET";

export interface ModuleScope {
  type:
    | "all"
    | "projects"
    | "departments"
    | "departments_projects"
    | "workspaces"
    | "vehicles"
    | "companies"
    | "assigned_only"
    | "created_only"
    | "none";
  project_ids?: (string | number)[];
  sub_project_ids?: string[];
  department_ids?: string[];
  workspace_ids?: string[];
  vehicle_ids?: string[];
  company_ids?: number[];
}

export interface UserModuleRole {
  module_code: ModuleCode;
  role_code: string;
  role_name: string;
  permissions: string[];
  scope: ModuleScope;
  is_default: boolean;
  dashboard_key?: string | null;
}

export interface RecordScopeConstraint {
  project_id?: string | number | null;
  sub_project_id?: string | null;
  department_id?: string | null;
  workspace_id?: string | null;
  vehicle_id?: string | null;
  company_id?: number | null;
  dashboard_key?: string | null;
}

interface ModuleRoleDef {
  module_code: string;
  role_code: string;
  name: string;
  permissions: string[];
}

const CANONICAL_ROLE_ALIASES: Record<string, Record<string, string>> = {
  CHANDAK_MEET: { PARTICIPANT: "STANDARD" },
  TASK_WORKFLOW: { MEMBER: "STANDARD" },
  VEHICLE_DESK: { REQUESTER: "STANDARD", FLEET_STAFF: "STANDARD", FLEET_DISPATCHER: "FLEET_LEAD", FLEET_VIEWER: "VIEWER" },
  DESIGN_TRACKING: { CONTRIBUTOR: "STANDARD", DESIGN_COORDINATOR: "DESIGN_LEAD", DESIGN_ARCHITECT: "DESIGN_LEAD" },
  ORG_BUDGET: { VIEWER: "STANDARD" },
  DASHBOARDS: { VIEWER: "STANDARD" },
  CHANDAK_MESSENGER: { MEMBER: "STANDARD" },
};

// Global in-memory cache for static module roles (24 rows)
let moduleRolesCache: Map<string, ModuleRoleDef> | null = null;
let moduleRolesCacheExpiresAt = 0;
const ROLES_CACHE_TTL_MS = 5 * 60_000; // 5-minute TTL

// Version stamp for global cache invalidation
let globalCacheVersion = 1;

// User-level context cache
interface UserContextCache {
  isSuperAdmin: boolean;
  modules: Map<string, UserModuleRole>;
  expiresAt: number;
  cacheVersion: number;
}

const userAccessCache = new Map<string, UserContextCache>();
const USER_CACHE_TTL_MS = 5_000; // 5-second max memory buffer

const DASHBOARD_LEGACY_PERM_MAP: Record<string, string> = {
  VIEW: "DASH_VIEW",
  DETAILS: "DASH_DETAILS",
  EXPORT: "DASH_EXPORT",
  SCHEDULE: "DASH_SCHEDULE",
  CHAT: "DASH_CHAT",
  ADMIN: "DASH_ADMIN",
};

const DESIGN_RETIRED_PERMISSIONS = new Set(["RFIS_VIEW", "RFIS_RAISE", "RFIS_RESPOND"]);

export function normalizeModulePermissionList(moduleCode: string, perms: unknown): string[] {
  const list = Array.isArray(perms) ? perms.map((p) => String(p)) : [];
  if (moduleCode === "DESIGN_TRACKING") {
    return list.filter((p) => !DESIGN_RETIRED_PERMISSIONS.has(p.toUpperCase()));
  }
  if (moduleCode !== "DASHBOARDS") return list;
  return Array.from(new Set(list.map((p) => DASHBOARD_LEGACY_PERM_MAP[p.toUpperCase()] || p)));
}

/**
 * Fetch and cache all module role definitions.
 */
export async function getModuleRoleRegistry(): Promise<Map<string, ModuleRoleDef>> {
  if (moduleRolesCache && moduleRolesCacheExpiresAt > Date.now()) {
    return moduleRolesCache;
  }

  const { data, error } = await supabaseAdmin
    .from("module_roles")
    .select("module_code, role_code, name, permissions");

  if (error || !data) {
    console.error("Failed to load module_roles registry:", error);
    return moduleRolesCache || new Map();
  }

  const map = new Map<string, ModuleRoleDef>();
  for (const row of data) {
    const key = `${row.module_code}:${row.role_code}`;
    map.set(key, {
      module_code: row.module_code,
      role_code: row.role_code,
      name: row.name,
      permissions: normalizeModulePermissionList(row.module_code, row.permissions),
    });
  }

  moduleRolesCache = map;
  moduleRolesCacheExpiresAt = Date.now() + ROLES_CACHE_TTL_MS;
  return map;
}

// Build dynamic permission -> module ownership lookup from all registered module manifests
const PERMISSION_OWNER_CACHE: Map<string, ModuleCode[]> = (() => {
  const map = new Map<string, ModuleCode[]>();
  for (const manifest of Object.values(MODULE_REGISTRY)) {
    const code = manifest.code as ModuleCode;
    for (const p of manifest.permissions || []) {
      const prev = map.get(p.code) || [];
      if (!prev.includes(code)) map.set(p.code, [...prev, code]);
    }
  }
  return map;
})();

const PREFIX_MODULE_OWNERS: Array<[string, ModuleCode[]]> = [
  ["VEHICLES_", ["VEHICLE_DESK"]],
  ["DRIVERS_", ["VEHICLE_DESK"]],
  ["TRIPS_", ["VEHICLE_DESK"]],
  ["MAINTENANCE_", ["VEHICLE_DESK"]],
  ["PARTS_", ["VEHICLE_DESK"]],
  ["FLEET_", ["VEHICLE_DESK"]],
  ["DESIGN_", ["DESIGN_TRACKING"]],
  ["DRAWINGS_", ["DESIGN_TRACKING"]],
  ["MATRIX_", ["DESIGN_TRACKING"]],
  ["TRANSMITTALS_", ["DESIGN_TRACKING"]],
  ["DMS_", ["DESIGN_TRACKING"]],
  ["MEETINGS_", ["CHANDAK_MEET"]],
  ["SESSIONS_", ["CHANDAK_MEET"]],
  ["AGENDA_", ["CHANDAK_MEET"]],
  ["MOM_", ["CHANDAK_MEET"]],
  ["ACTION_ITEMS_", ["CHANDAK_MEET"]],
  ["MEET_", ["CHANDAK_MEET"]],
  ["BUDGET_", ["ORG_BUDGET"]],
  ["COST_HEADS_", ["ORG_BUDGET"]],
  ["INCURRED_", ["ORG_BUDGET"]],
  ["DASH_", ["DASHBOARDS"]],
  ["AUDIT_", ["AUDIT_LENS"]],
  ["AMC_", ["AMC"]],
  ["MESSENGER_", ["CHANDAK_MESSENGER"]],
  ["WORKSPACES_", ["TASK_WORKFLOW"]],
  ["ENROLLED_WORKSPACES_", ["TASK_WORKFLOW"]],
  ["TASKS_", ["TASK_WORKFLOW"]],
  ["SPRINTS_", ["TASK_WORKFLOW"]],
  ["TICKETS_", ["TASK_WORKFLOW"]],
  ["REQUIREMENTS_", ["TASK_WORKFLOW"]],
  ["SLA_", ["TASK_WORKFLOW"]],
  ["SUPPORT_PORTAL_", ["TASK_WORKFLOW"]],
  ["DATA_MIGRATION_", ["TASK_WORKFLOW"]],
  ["REPORTS_", ["TASK_WORKFLOW"]],
  ["TRASH_", ["TASK_WORKFLOW"]],
  ["LEARNING_", ["TASK_WORKFLOW"]],
  ["USERS_", ["TASK_WORKFLOW"]],
  ["IAM_", ["TASK_WORKFLOW"]],
  ["ROLES_", ["TASK_WORKFLOW"]],
  ["MASTERS_", ["TASK_WORKFLOW"]],
  ["SYSTEM_MASTERS_", ["TASK_WORKFLOW"]],
  ["COMPANIES_", ["TASK_WORKFLOW"]],
  ["SETTINGS_", ["TASK_WORKFLOW"]],
];

export function getModuleOwnersForPermission(permissionCode: string): ModuleCode[] {
  const upper = String(permissionCode || "").toUpperCase();
  const direct = PERMISSION_OWNER_CACHE.get(upper);
  if (direct && direct.length > 0) return direct;
  for (const [prefix, owners] of PREFIX_MODULE_OWNERS) {
    if (upper.startsWith(prefix)) return owners;
  }
  return [];
}

export function isPermissionAllowedForModules(
  permissionCode: string,
  assignedModules: Set<string>,
  isSuperAdmin: boolean
): boolean {
  if (isSuperAdmin) return true;
  const upper = String(permissionCode || "").toUpperCase();
  if (upper === "SUPER_ADMIN" || upper === "SUPER_ADMIN_ACCESS" || upper === "ALL_ACCESS") {
    return false;
  }
  const owners = getModuleOwnersForPermission(upper);
  if (owners.length === 0) return false;
  return owners.some((mod) => assignedModules.has(mod));
}

/**
 * Invalidate the module access cache for a specific user, or for all users.
 */
export function invalidateModuleAccessCache(userId?: string): void {
  globalCacheVersion++;
  if (userId) {
    userAccessCache.delete(userId);
  } else {
    userAccessCache.clear();
    moduleRolesCache = null;
    moduleRolesCacheExpiresAt = 0;
  }
}

/**
 * Fetch and cache the complete RBAC context for a user.
 */
async function loadUserModuleContext(userId: string): Promise<UserContextCache> {
  const cached = userAccessCache.get(userId);
  if (cached && cached.expiresAt > Date.now() && cached.cacheVersion === globalCacheVersion) {
    return cached;
  }

  // Pre-load roles registry and fetch user data in parallel
  const [roleRegistry, userRes, secondaryRolesRes, accessRes, legacyAccessRes] = await Promise.all([
    getModuleRoleRegistry(),
    supabaseAdmin
      .from("user_master")
      .select("id, is_active, is_deleted, role_id, roles:role_id(code)")
      .eq("id", userId)
      .maybeSingle(),
    supabaseAdmin
      .from("user_roles")
      .select("roles:role_id(code)")
      .eq("user_id", userId),
    supabaseAdmin
      .from("user_module_access")
      .select("module_code, role_code, dashboard_key, scope, is_default")
      .eq("user_id", userId),
    supabaseAdmin
      .from("user_modules")
      .select("module_id, is_default, module:modules_master(code)")
      .eq("user_id", userId)
  ]);

  // If user does not exist, or is deleted, or is inactive -> zero access
  if (!userRes.data || userRes.data.is_deleted || !userRes.data.is_active) {
    const emptyContext: UserContextCache = {
      isSuperAdmin: false,
      modules: new Map(),
      expiresAt: Date.now() + USER_CACHE_TTL_MS,
      cacheVersion: globalCacheVersion,
    };
    userAccessCache.set(userId, emptyContext);
    return emptyContext;
  }

  // Determine Super Admin status strictly from SUPER_ADMIN / ROLE_SUPER_ADMIN
  const roleCodes: string[] = [];
  const primaryCode = (userRes.data?.roles as any)?.code;
  if (primaryCode) roleCodes.push(String(primaryCode).toUpperCase());

  if (secondaryRolesRes.data) {
    for (const r of secondaryRolesRes.data) {
      const code = (r.roles as any)?.code;
      if (code) roleCodes.push(String(code).toUpperCase());
    }
  }

  const isSuperAdmin = roleCodes.some(c =>
    ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(c)
  );

  // Build module map from authoritative user_module_access; fallback to user_modules only if user_module_access is empty
  const moduleMap = new Map<string, UserModuleRole>();

  if (accessRes.data && accessRes.data.length > 0) {
    for (const row of accessRes.data) {
      // Dual-read role resolution: if role is PARTICIPANT, check PARTICIPANT or alias STANDARD
      const roleKey = `${row.module_code}:${row.role_code}`;
      let roleDef = roleRegistry.get(roleKey);

      if (!roleDef) {
        // Dual-read canonical aliasing (forward check: legacy -> STANDARD)
        const forwardTarget = CANONICAL_ROLE_ALIASES[row.module_code]?.[row.role_code];
        if (forwardTarget) {
          roleDef = roleRegistry.get(`${row.module_code}:${forwardTarget}`);
        } else if (row.role_code === "STANDARD") {
          // Reverse check: STANDARD -> legacy role in registry
          const reverseEntry = Object.entries(CANONICAL_ROLE_ALIASES[row.module_code] || {}).find(
            ([_, std]) => std === "STANDARD"
          );
          if (reverseEntry) {
            roleDef = roleRegistry.get(`${row.module_code}:${reverseEntry[0]}`);
          }
        }
      }

      const roleObj: UserModuleRole = {
        module_code: row.module_code as ModuleCode,
        role_code: row.role_code,
        role_name: roleDef?.name || row.role_code,
        permissions: roleDef?.permissions || [],
        scope: (row.scope as ModuleScope) || { type: "all" },
        is_default: Boolean(row.is_default),
        dashboard_key: row.dashboard_key || null,
      };

      // Register under specific key (e.g. DASHBOARDS:it) and general module code
      const mapKey = row.dashboard_key
        ? `${row.module_code}:${row.dashboard_key}`
        : row.module_code;
      moduleMap.set(mapKey, roleObj);

      if (!moduleMap.has(row.module_code)) {
        moduleMap.set(row.module_code, roleObj);
      }
    }
  } else if (legacyAccessRes.data && legacyAccessRes.data.length > 0) {
    for (const row of legacyAccessRes.data) {
      const modCode = ((row.module as any)?.code || "") as ModuleCode;
      if (!modCode) continue;
      const defaultRoleCode = "STANDARD";
      const reverseEntry = Object.entries(CANONICAL_ROLE_ALIASES[modCode] || {}).find(
        ([_, std]) => std === "STANDARD"
      );
      const roleDef =
        roleRegistry.get(`${modCode}:${defaultRoleCode}`) ||
        (reverseEntry ? roleRegistry.get(`${modCode}:${reverseEntry[0]}`) : undefined) ||
        roleRegistry.get(`${modCode}:VIEWER`);
      moduleMap.set(modCode, {
        module_code: modCode,
        role_code: roleDef?.role_code || defaultRoleCode,
        role_name: roleDef?.name || "Standard",
        permissions: roleDef?.permissions || [],
        scope: { type: "all" },
        is_default: Boolean(row.is_default),
        dashboard_key: null,
      });
    }
  }

  const userContext: UserContextCache = {
    isSuperAdmin,
    modules: moduleMap,
    expiresAt: Date.now() + USER_CACHE_TTL_MS,
    cacheVersion: globalCacheVersion,
  };

  userAccessCache.set(userId, userContext);
  return userContext;
}

export async function getUserModuleEntitlements(userId: string): Promise<{
  isSuperAdmin: boolean;
  assignedModules: Set<ModuleCode>;
  moduleRoles: UserModuleRole[];
}> {
  if (!userId) {
    return { isSuperAdmin: false, assignedModules: new Set(), moduleRoles: [] };
  }
  const ctx = await loadUserModuleContext(userId);
  const assignedModules = new Set<ModuleCode>();
  for (const mr of ctx.modules.values()) {
    if (String(mr.scope?.type || "all").toLowerCase() === "none") continue;
    assignedModules.add(mr.module_code);
  }
  return {
    isSuperAdmin: ctx.isSuperAdmin,
    assignedModules,
    moduleRoles: Array.from(ctx.modules.values()),
  };
}

/**
 * Authorize an operational action in a given module for a user.
 * 
 * 1. Checks if user is SUPER_ADMIN -> bypasses all checks and returns true.
 * 2. Fetches user's role and scope from user_module_access + module_roles.
 * 3. Checks if requested action exists in role permissions array.
 * 4. Evaluates record-level scope constraints (projects, departments, workspaces, vehicles, companies).
 */
export async function can(
  userId: string,
  moduleCode: ModuleCode,
  action: string,
  record?: RecordScopeConstraint
): Promise<boolean> {
  if (!userId) return false;

  const ctx = await loadUserModuleContext(userId);

  // 1. Root Super Admin Global Override
  if (ctx.isSuperAdmin) {
    // If the Super Admin has explicit module assignments configured in user_module_access,
    // enforce module and dashboard scoping:
    if (ctx.modules.size > 0) {
      if (moduleCode === "DASHBOARDS" && record?.dashboard_key) {
        const hasDash = ctx.modules.has(`DASHBOARDS:${record.dashboard_key}`);
        const hasAnyDashConfig = Array.from(ctx.modules.keys()).some(k => k.startsWith("DASHBOARDS:"));
        if (hasAnyDashConfig && !hasDash) {
          return false;
        }
      } else if (!ctx.modules.has(moduleCode)) {
        return false;
      }
    }
    return true;
  }

  // 2. Resolve Module Access Record
  let access: UserModuleRole | undefined;
  if (moduleCode === "DASHBOARDS" && record?.dashboard_key) {
    access = ctx.modules.get(`DASHBOARDS:${record.dashboard_key}`) || ctx.modules.get("DASHBOARDS");
  } else {
    access = ctx.modules.get(moduleCode);
  }

  if (!access) {
    return false;
  }

  // Scope NONE ("No Access") denies every permission unconditionally
  if (String(access.scope?.type || "all").toLowerCase() === "none") {
    return false;
  }

  // 3. Permission String Verification
  if (!access.permissions.includes(action)) {
    return false;
  }

  // 4. Record-level Scope Verification
  if (!record || !access.scope || access.scope.type === "all") {
    return true;
  }

  const scope = access.scope;

  if (scope.type === "projects") {
    if (record.project_id !== undefined && record.project_id !== null) {
      const allowedProjects = (scope.project_ids || []).map(String);
      if (!allowedProjects.includes(String(record.project_id))) return false;
    }
    if (record.sub_project_id && (scope.sub_project_ids || []).length > 0) {
      const allowedSubProjects = (scope.sub_project_ids || []).map(String);
      if (!allowedSubProjects.includes(String(record.sub_project_id))) return false;
    }
    return true;
  }

  if (scope.type === "departments" && record.department_id) {
    const allowedDepts = (scope.department_ids || []).map(String);
    if (allowedDepts.length === 0) return false;
    return allowedDepts.includes(String(record.department_id));
  }

  if (scope.type === "departments_projects") {
    const allowedDepts = (scope.department_ids || []).map(String);
    const allowedProjects = (scope.project_ids || []).map(String);
    if (record.department_id && (allowedDepts.length === 0 || !allowedDepts.includes(String(record.department_id)))) {
      return false;
    }
    if (record.project_id !== undefined && record.project_id !== null && (allowedProjects.length === 0 || !allowedProjects.includes(String(record.project_id)))) {
      return false;
    }
    return true;
  }

  if (scope.type === "workspaces" && record.workspace_id) {
    const allowedWorkspaces = (scope.workspace_ids || []).map(String);
    return allowedWorkspaces.includes(String(record.workspace_id));
  }

  if (scope.type === "vehicles" && record.vehicle_id) {
    const allowedVehicles = (scope.vehicle_ids || []).map(String);
    return allowedVehicles.includes(String(record.vehicle_id));
  }

  if (scope.type === "companies" && record.company_id !== undefined && record.company_id !== null) {
    const allowedCompanies = (scope.company_ids || []).map(Number);
    return allowedCompanies.includes(Number(record.company_id));
  }

  return true;
}

/**
 * Retrieve active module role and scope details for a user in a module.
 */
export async function getModuleRole(
  userId: string,
  moduleCode: ModuleCode,
  dashboardKey?: string
): Promise<UserModuleRole | null> {
  if (!userId) return null;

  const ctx = await loadUserModuleContext(userId);

  if (ctx.isSuperAdmin) {
    if (ctx.modules.size > 0) {
      if (moduleCode === "DASHBOARDS" && dashboardKey) {
        const hasDash = ctx.modules.has(`DASHBOARDS:${dashboardKey}`);
        const hasAnyDashConfig = Array.from(ctx.modules.keys()).some(k => k.startsWith("DASHBOARDS:"));
        if (hasAnyDashConfig && !hasDash) {
          return null;
        }
      } else if (!ctx.modules.has(moduleCode)) {
        return null;
      }
    }

    if (moduleCode === "DASHBOARDS") {
      return {
        module_code: "DASHBOARDS",
        role_code: "EDITOR",
        role_name: "Super Administrator",
        permissions: ["VIEW", "DETAILS", "EXPORT", "SCHEDULE", "CHAT", "ADMIN"],
        scope: { type: "all" },
        is_default: false,
        dashboard_key: dashboardKey || null,
      };
    }
  }

  if (moduleCode === "DASHBOARDS" && dashboardKey) {
    const exact = ctx.modules.get(`DASHBOARDS:${dashboardKey}`);
    if (exact) return exact;
  }

  return ctx.modules.get(moduleCode) || null;
}

/**
 * Retrieve all module roles and scopes assigned to a user.
 */
export async function getAllUserModuleRoles(userId: string): Promise<UserModuleRole[]> {
  if (!userId) return [];
  const ctx = await loadUserModuleContext(userId);
  return Array.from(ctx.modules.values());
}

/**
 * Strict permission assertion: throws an Error if the user lacks the permission.
 */
export async function requireModulePermission(
  userId: string,
  moduleCode: ModuleCode,
  action: string,
  record?: RecordScopeConstraint
): Promise<void> {
  const allowed = await can(userId, moduleCode, action, record);
  if (!allowed) {
    throw new Error(`Unauthorized: User lacks "${action}" permission on ${moduleCode}`);
  }
}

export async function isSuperAdmin(userId: string): Promise<boolean> {
  if (!userId) return false;
  const ctx = await loadUserModuleContext(userId);
  return ctx.isSuperAdmin;
}

export async function hasModuleAccess(userId: string, moduleCode: ModuleCode): Promise<boolean> {
  if (!userId) return false;
  const ctx = await loadUserModuleContext(userId);
  if (ctx.isSuperAdmin) {
    if (ctx.modules.size === 0) return true;
    const role = ctx.modules.get(moduleCode);
    if (role && role.scope?.type === "none") return false;
    return ctx.modules.has(moduleCode);
  }
  const role = await getModuleRole(userId, moduleCode);
  return Boolean(role && role.scope?.type !== "none");
}

export async function getUserModuleAccess(
  userId: string,
  moduleCode: ModuleCode
): Promise<UserModuleRole | null> {
  return getModuleRole(userId, moduleCode);
}
