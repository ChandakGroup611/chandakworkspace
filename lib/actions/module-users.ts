"use server";

import { revalidatePath } from "next/cache";
import { getCachedUser } from "@/lib/auth/cached-user";
import { hasPermission, invalidateAllAuthorizationCaches } from "@/lib/permissions";
import { hasModuleAccess, isSuperAdmin, type ModuleCode } from "@/lib/permissions/module-access";
import { getModuleScopedUsers, type ModuleScopedUser } from "@/lib/permissions/module-users";
import { supabaseAdmin } from "@/lib/supabase/service_role";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAIN_MODULE_CATALOG: {
  code: ModuleCode;
  name: string;
  description: string;
}[] = [
  { code: "TASK_WORKFLOW", name: "Task Workflow", description: "Workspaces, Tasks, Tickets, Requirements & SLA" },
  { code: "CHANDAK_MEET", name: "Chandak Meet", description: "Meetings, Task Tracker, Points, MoM & Decisions" },
  { code: "VEHICLE_DESK", name: "Vehicle Desk", description: "Fleet Inventory, Trips, Drivers, Sales & Maintenance" },
  { code: "DESIGN_TRACKING", name: "Design Tracking", description: "DMS Folders, Drawings, RFIs, Submittals & Handover" },
  { code: "ORG_BUDGET", name: "Org Budget", description: "Budget Books, Forecasts, Revisions & Approvals" },
  { code: "AMC", name: "AMC & Subscriptions", description: "Contracts, Software Renewals & License Allocations" },
  { code: "AUDIT_LENS", name: "Audit Lens", description: "Audit Plans, Checklists, Findings, CAPA & RERA" },
  { code: "LIAISON", name: "Liaison Tracker", description: "Approvals with authorities: cases, stages, tasks and follow-ups" },
  { code: "HOD_MEET", name: "Leadership Action Meeting", description: "Project tracker for the leadership review: projects, task lists, tasks and due dates" },
  { code: "DASHBOARDS", name: "Dashboards", description: "Executive & Department KPI Analytics" },
];

export interface ModuleRoleOption {
  roleCode: string;
  name: string;
  description: string | null;
}

export interface ModuleUserMasterEntry {
  code: ModuleCode;
  name: string;
  description: string;
  roles: ModuleRoleOption[];
  members: ModuleScopedUser[];
}

export interface ModuleUserMasterCandidate {
  id: string;
  fullName: string;
  email: string;
  userCode: string | null;
  departmentName: string | null;
  isWorkspaceUser: boolean;
}

async function getCallerAuth() {
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated");
  const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
  const canView =
    isSuper ||
    (await hasPermission(user.id, "USERS_VIEW")) ||
    (await hasPermission(user.id, "IAM_VIEW")) ||
    (await hasPermission(user.id, "MASTERS_VIEW")) ||
    (await hasPermission(user.id, "SYSTEM_MASTERS_VIEW"));
  const canManage =
    isSuper ||
    (await hasPermission(user.id, "USERS_MANAGE")) ||
    (await hasPermission(user.id, "USERS_UPDATE")) ||
    (await hasPermission(user.id, "IAM_MANAGE"));
  return { userId: user.id, canView, canManage };
}

/** Authenticated server action for client components needing strict module-scoped user lists. */
export async function fetchModuleScopedUsersAction(moduleCode: ModuleCode): Promise<{
  success: boolean;
  users: ModuleScopedUser[];
  error?: string;
}> {
  try {
    const { user } = await getCachedUser();
    if (!user) return { success: false, users: [], error: "Please sign in." };
    const allowed =
      (await isSuperAdmin(user.id)) ||
      (await hasModuleAccess(user.id, moduleCode)) ||
      (await hasPermission(user.id, "USERS_VIEW")) ||
      (await hasPermission(user.id, "IAM_VIEW")) ||
      (await hasPermission(user.id, "MASTERS_VIEW"));
    if (!allowed) {
      return { success: false, users: [], error: "Forbidden: You do not have access to this module." };
    }
    const users = await getModuleScopedUsers(moduleCode);
    return { success: true, users };
  } catch (err: any) {
    return { success: false, users: [], error: err?.message || "Failed to load module users." };
  }
}

/** Loads Module User Master across all 8 assignable main modules + candidate employees list. */
export async function getModuleUserMasterBootstrapAction(): Promise<{
  success: boolean;
  canManage?: boolean;
  modules?: ModuleUserMasterEntry[];
  allActiveUsers?: ModuleUserMasterCandidate[];
  error?: string;
}> {
  try {
    const caller = await getCallerAuth();
    if (!caller.canView) {
      return { success: false, error: "You do not have permission to view Module User Master." };
    }

    const [rolesRes, usersRes, ...scopedLists] = await Promise.all([
      supabaseAdmin
        .from("module_roles")
        .select("module_code, role_code, name, description")
        .order("role_code"),
      supabaseAdmin
        .from("user_master")
        .select("id, full_name, email, user_code, is_workspace_user, department:departments(name)")
        .eq("is_active", true)
        .eq("is_deleted", false)
        .order("full_name")
        .limit(2000),
      ...MAIN_MODULE_CATALOG.map((m) => getModuleScopedUsers(m.code)),
    ]);

    const rolesByMod = new Map<string, ModuleRoleOption[]>();
    for (const r of rolesRes.data || []) {
      const list = rolesByMod.get(r.module_code) || [];
      list.push({ roleCode: r.role_code, name: r.name, description: r.description || null });
      rolesByMod.set(r.module_code, list);
    }

    const modules: ModuleUserMasterEntry[] = MAIN_MODULE_CATALOG.map((m, idx) => ({
      code: m.code,
      name: m.name,
      description: m.description,
      roles: rolesByMod.get(m.code) || [{ roleCode: "STANDARD", name: "Standard", description: null }],
      members: scopedLists[idx] || [],
    }));

    const allActiveUsers: ModuleUserMasterCandidate[] = (usersRes.data || []).map((u: any) => {
      const deptObj = Array.isArray(u.department) ? u.department[0] : u.department;
      return {
        id: u.id,
        fullName: u.full_name || u.email || "User",
        email: u.email || "",
        userCode: u.user_code || null,
        departmentName: deptObj?.name || null,
        isWorkspaceUser: Boolean(u.is_workspace_user),
      };
    });

    return { success: true, canManage: caller.canManage, modules, allActiveUsers };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load Module User Master." };
  }
}

async function syncSingleModuleLegacyRow(
  moduleCode: ModuleCode,
  userId: string,
  grant: boolean,
  roleCode: string
) {
  const { data: mod } = await supabaseAdmin
    .from("modules_master")
    .select("id")
    .eq("code", moduleCode)
    .maybeSingle();

  if (mod?.id) {
    if (grant) {
      const { data: existing } = await supabaseAdmin
        .from("user_modules")
        .select("id")
        .eq("user_id", userId)
        .eq("module_id", mod.id)
        .maybeSingle();
      if (!existing) {
        await supabaseAdmin.from("user_modules").insert({
          user_id: userId,
          module_id: mod.id,
          is_default: false,
        });
      }
    } else {
      await supabaseAdmin
        .from("user_modules")
        .delete()
        .eq("user_id", userId)
        .eq("module_id", mod.id);
    }
  }

  if (moduleCode === "DESIGN_TRACKING") {
    if (grant) {
      const rc = String(roleCode || "STANDARD").toUpperCase();
      const isAdmin = rc === "DESIGN_ADMIN";
      const isLead = isAdmin || rc === "DESIGN_LEAD";
      const isContrib = isLead || rc === "STANDARD";
      await supabaseAdmin.from("design_user_access").upsert(
        {
          user_id: userId,
          design_role: rc,
          project_access_type: "ALL",
          assigned_project_ids: [],
          can_matrix_edit: isContrib,
          can_drawings_upload: isContrib,
          can_drawings_approve_gfc: isLead,
          can_transmittals_create: isContrib,
          can_rfis_manage: isContrib,
          can_masters_manage: isAdmin,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } else {
      await supabaseAdmin.from("design_user_access").delete().eq("user_id", userId);
    }
  } else if (moduleCode === "VEHICLE_DESK") {
    if (grant) {
      const rc = String(roleCode || "STANDARD").toUpperCase();
      await supabaseAdmin.from("fleet_user_access").upsert(
        {
          user_id: userId,
          fleet_role: rc,
          scope_type: "ALL_VEHICLES",
          assigned_vehicle_ids: [],
          can_manage_vehicles: rc === "FLEET_ADMIN",
          can_manage_drivers: rc === "FLEET_ADMIN" || rc === "FLEET_LEAD",
          can_dispatch_trips: rc === "FLEET_ADMIN" || rc === "FLEET_LEAD",
          can_manage_maintenance: rc !== "VIEWER",
          can_view_reports: true,
          can_manage_settings: rc === "FLEET_ADMIN",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } else {
      await supabaseAdmin.from("fleet_user_access").delete().eq("user_id", userId);
    }
  } else if (moduleCode === "ORG_BUDGET" && !grant) {
    await supabaseAdmin.from("budget_members").delete().eq("user_id", userId);
  }
}

/** Checks a choice of Liaison projects: null means every project. */
async function liaisonScopeFor(projectIds: string[] | null): Promise<{ scope: Record<string, unknown> } | { error: string }> {
  if (projectIds === null) return { scope: { type: "all" } };
  const ids = Array.from(new Set(projectIds.filter((id) => UUID_RE.test(id))));
  if (!ids.length) return { error: "Choose at least one project, or give all projects." };
  const { data, error } = await supabaseAdmin.from("liaison_projects").select("id").in("id", ids).eq("is_deleted", false);
  if (error) return { error: error.message };
  if ((data || []).length !== ids.length) return { error: "One of these projects no longer exists. Refresh and choose again." };
  return { scope: { type: "projects", project_ids: ids } };
}

/** Sets which Liaison projects a member sees, from Module User Master. null means every project. */
export async function updateLiaisonUserProjectsAction(params: {
  userId: string;
  projectIds: string[] | null;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const caller = await getCallerAuth();
    if (!caller.canManage) return { success: false, error: "Only administrators can change project access." };
    if (!UUID_RE.test(params.userId)) return { success: false, error: "Invalid user ID." };
    const res = await liaisonScopeFor(params.projectIds);
    if ("error" in res) return { success: false, error: res.error };
    const { data, error } = await supabaseAdmin
      .from("user_module_access")
      .update({ scope: res.scope, granted_by: caller.userId, granted_at: new Date().toISOString() })
      .eq("user_id", params.userId)
      .eq("module_code", "LIAISON")
      .select("id");
    if (error) return { success: false, error: error.message };
    if (!data?.length) return { success: false, error: "This person does not have Liaison Tracker access yet. Add them first." };
    await invalidateAllAuthorizationCaches({ userIds: [params.userId], moduleCode: "LIAISON", actorId: caller.userId });
    revalidatePath("/masters/module-users");
    revalidatePath("/rbac");
    revalidatePath("/liaison", "layout");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update project access." };
  }
}

/** Grants module access for one or more users inside Module User Master. */
export async function addUsersToModuleMasterAction(params: {
  moduleCode: ModuleCode;
  userIds: string[];
  roleCode: string;
  /** Liaison only: the projects these people see. Leave out or null for every project. */
  liaisonProjectIds?: string[] | null;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const caller = await getCallerAuth();
    if (!caller.canManage) {
      return { success: false, error: "Only administrators can grant module user access." };
    }
    const cleanIds = Array.from(new Set(params.userIds.filter((id) => UUID_RE.test(id))));
    if (cleanIds.length === 0) return { success: false, error: "Select at least one user." };

    const roleCode = String(params.roleCode || "STANDARD").trim() || "STANDARD";
    const nowIso = new Date().toISOString();

    let scope: Record<string, unknown> = { type: "all" };
    if (params.moduleCode === "LIAISON") {
      const res = await liaisonScopeFor(params.liaisonProjectIds ?? null);
      if ("error" in res) return { success: false, error: res.error };
      scope = res.scope;
    }

    for (const userId of cleanIds) {
      await supabaseAdmin
        .from("user_module_access")
        .delete()
        .eq("user_id", userId)
        .eq("module_code", params.moduleCode);

      if (params.moduleCode === "DASHBOARDS") {
        await supabaseAdmin.from("user_module_access").insert({
          user_id: userId,
          module_code: "DASHBOARDS",
          role_code: roleCode,
          dashboard_key: "all",
          scope: { type: "all" },
          is_default: false,
          granted_by: caller.userId,
          granted_at: nowIso,
        });
      } else {
        await supabaseAdmin.from("user_module_access").insert({
          user_id: userId,
          module_code: params.moduleCode,
          role_code: roleCode,
          scope,
          is_default: false,
          granted_by: caller.userId,
          granted_at: nowIso,
        });
      }

      await syncSingleModuleLegacyRow(params.moduleCode, userId, true, roleCode);
      const { data: uRow } = await supabaseAdmin
        .from("user_master")
        .select("invited_at")
        .eq("id", userId)
        .maybeSingle();
      await supabaseAdmin
        .from("user_master")
        .update({
          is_workspace_user: true,
          invited_at: uRow?.invited_at || nowIso,
          invited_by: caller.userId,
          updated_at: nowIso,
        })
        .eq("id", userId);
    }

    await invalidateAllAuthorizationCaches({
      userIds: cleanIds,
      moduleCode: params.moduleCode,
      actorId: caller.userId,
    });
    revalidatePath("/masters/module-users");
    revalidatePath("/rbac");
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to add users to module." };
  }
}

/** Updates a user's role inside a module from Module User Master. */
export async function updateModuleUserRoleAction(params: {
  moduleCode: ModuleCode;
  userId: string;
  roleCode: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const caller = await getCallerAuth();
    if (!caller.canManage) {
      return { success: false, error: "Only administrators can update module roles." };
    }
    if (!UUID_RE.test(params.userId)) return { success: false, error: "Invalid user ID." };
    const roleCode = String(params.roleCode || "STANDARD").trim() || "STANDARD";

    const { data: existing } = await supabaseAdmin
      .from("user_module_access")
      .select("id")
      .eq("user_id", params.userId)
      .eq("module_code", params.moduleCode);

    if (existing && existing.length > 0) {
      await supabaseAdmin
        .from("user_module_access")
        .update({ role_code: roleCode })
        .eq("user_id", params.userId)
        .eq("module_code", params.moduleCode);
    } else {
      await addUsersToModuleMasterAction({
        moduleCode: params.moduleCode,
        userIds: [params.userId],
        roleCode,
      });
      return { success: true };
    }

    await syncSingleModuleLegacyRow(params.moduleCode, params.userId, true, roleCode);
    await invalidateAllAuthorizationCaches({
      userIds: [params.userId],
      moduleCode: params.moduleCode,
      roleCode,
      actorId: caller.userId,
    });
    revalidatePath("/masters/module-users");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update user role." };
  }
}

/** Removes a user's access from a specific module inside Module User Master. */
export async function removeUserFromModuleMasterAction(params: {
  moduleCode: ModuleCode;
  userId: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const caller = await getCallerAuth();
    if (!caller.canManage) {
      return { success: false, error: "Only administrators can remove users from a module." };
    }
    if (!UUID_RE.test(params.userId)) return { success: false, error: "Invalid user ID." };

    await supabaseAdmin
      .from("user_module_access")
      .delete()
      .eq("user_id", params.userId)
      .eq("module_code", params.moduleCode);

    await syncSingleModuleLegacyRow(params.moduleCode, params.userId, false, "");

    await invalidateAllAuthorizationCaches({
      userIds: [params.userId],
      moduleCode: params.moduleCode,
      actorId: caller.userId,
    });
    revalidatePath("/masters/module-users");
    revalidatePath("/rbac");
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to remove user from module." };
  }
}
