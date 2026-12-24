"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { dispatchNotification } from "@/lib/actions/notifications";
import { queueBusinessEvent } from "@/lib/actions/notification-engine";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { revalidatePath } from "next/cache";
import { getCachedUser } from "@/lib/auth/cached-user";

import { hasPermission } from "@/lib/permissions";
import { can } from "@/lib/permissions/module-access";
import { getVisibleWorkspaces } from "@/lib/repositories/workspaces";
import { logActivityEvent } from "@/lib/actions/tasks";
import { toISTDateString, todayIST } from "@/lib/utils/date-utils";
import { computeDateExtensionPayload } from "@/lib/utils/date-extension";
import { LifecycleManager } from "@/lib/services/LifecycleManager";
import { HierarchyManager } from "@/lib/services/HierarchyManager";
import { formatHierarchicalWorkspaceName } from "@/lib/utils/workspace-naming";
import { buildWorkspaceTreeIndex } from "@/lib/utils/workspace-tree";

function applyFullTaskWorkspaceHierarchy(task: any, wsTree: ReturnType<typeof buildWorkspaceTreeIndex<any>>) {
  if (task.workspace && task.workspace.parent_workspace_id) {
    const directSub = task.workspace;
    const rootWs = wsTree.getRoot(directSub.id);
    task.sub_workspace = directSub;
    task.sub_workspace_path = wsTree.getSubWorkspacePath(directSub.id) || directSub.name || null;
    task.workspace_ancestor_ids = wsTree.getAncestorIds(directSub.id);
    if (rootWs) {
      task.workspace = {
        id: rootWs.id,
        name: rootWs.name || rootWs.workspace_name,
        code: rootWs.code || rootWs.workspace_code,
        parent_workspace_id: rootWs.parent_workspace_id ?? null,
      };
    }
  } else {
    task.sub_workspace = null;
    task.sub_workspace_path = null;
    task.workspace_ancestor_ids = task.workspace?.id ? [task.workspace.id] : [];
  }
}

/**
 * Enterprise permission verification helper for server actions
 * Replaced by the centralized Authorization Service
 */
async function checkServerPermission(supabase: any, userId: string, requiredPerm: string): Promise<boolean> {
  const allowed = await can(userId, "TASK_WORKFLOW", requiredPerm);
  if (allowed) return true;
  return hasPermission(userId, requiredPerm);
}

/** Returns the signed-in user's ID or throws. Every exported action here is a public endpoint. */
async function requireUserId(): Promise<string> {
  const { user } = await getCachedUser();
  if (!user?.id) throw new Error("Unauthenticated. Please log in.");
  return user.id;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Enterprise Workspace & Task Server Actions
 */

export async function fetchEnrolledWorkspaces() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated");

  const isSuper = await hasPermission(user.id, "SUPER_ADMIN");

  let workspaces: any[] = [];
  let subWorkspaces: any[] = [];

  if (isSuper) {
    const { data: allWs } = await supabaseAdmin
      .from('workspaces')
      .select('*, status:status_master!workspaces_status_id_fkey(status_name, status_color), company:company_master(company_name)')
      .eq('is_deleted', false);
    workspaces = (allWs || []).filter(w => !w.parent_workspace_id);
    subWorkspaces = (allWs || []).filter(w => !!w.parent_workspace_id);
  } else {
    // Fetch workspaces the user is explicitly a member of or owns
    const { data: wsMembers } = await supabaseAdmin.from("workspace_members").select("workspace_id").eq("user_id", user.id).eq("is_deleted", false);
    const wsIds = wsMembers?.map(m => m.workspace_id) || [];

    const { data: ownedWs } = await supabaseAdmin.from("workspaces").select("id").eq("workspace_owner_id", user.id).eq("is_deleted", false);
    (ownedWs || []).forEach(ow => { if (!wsIds.includes(ow.id)) wsIds.push(ow.id); });

    if (wsIds.length > 0) {
      const { data: ws } = await supabaseAdmin
        .from('workspaces')
        .select('*, status:status_master!workspaces_status_id_fkey(status_name, status_color), company:company_master(company_name)')
        .in('id', wsIds)
        .eq('is_deleted', false);
      workspaces = (ws || []).filter(w => !w.parent_workspace_id);

      const { data: sw } = await supabaseAdmin
        .from('workspaces')
        .select('*, status:status_master!workspaces_status_id_fkey(status_name, status_color), company:company_master(company_name)')
        .in('id', wsIds)
        .not('parent_workspace_id', 'is', null)
        .eq('is_deleted', false);
      subWorkspaces = sw || [];
    }
  }

  return { workspaces, subWorkspaces };
}

export async function fetchCompanies() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { data, error } = await supabase
    .from("company_master")
    .select("id, name:company_name, code:company_code")
    .eq('is_active', true)
    .eq('is_deleted', false)
    .order("company_name", { ascending: true });

  if (error) console.error(`[fetchCompanies] Error: ${error.message}`);
  return data || [];
}

export async function fetchPriorities(scopeId?: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const TASK_OTHERS_SCOPE_ID = "e3f8e8e8-e3e3-4e3e-a3e3-e3e3e3e3e3e3";

  let results: any[] = [];
  if (scopeId) {
    const { data, error } = await supabase
      .from("priority_master")
      .select("id, name:priority_name, code:priority_code, scope_id, scope_type, priority_color")
      .eq("is_active", true)
      .eq("is_deleted", false)
      .eq("scope_id", scopeId);
    if (error) console.error(`[fetchPriorities] Error: ${error.message}`);
    results = data || [];
  }

  // Fallback / global TASK scope includes legacy scope_id=null, Task-created rows (scope_type='TASK'), and task-used OTHERS priorities (LOW/Medium/HIGH)
  if (!scopeId || results.length === 0) {
    const { data: fallback, error } = await supabase
      .from("priority_master")
      .select("id, name:priority_name, code:priority_code, scope_id, scope_type, priority_color")
      .eq("is_active", true)
      .eq("is_deleted", false)
      .or(`scope_id.is.null,scope_type.eq.TASK,scope_id.eq.${TASK_OTHERS_SCOPE_ID}`);
    if (error) console.error(`[fetchPriorities] Fallback error: ${error.message}`);
    results = fallback || [];
  }

  const scoreItem = (item: any, upperName: string) => {
    let score = 0;
    if (item.scope_type === "TASK") score += 100;
    if (String(item.code || "").trim().toUpperCase() === upperName) score += 20;
    if (!item.scope_id) score += 10;
    return score;
  };

  const dedupedByName = new Map<string, any>();
  for (const item of results) {
    const key = String(item.name || item.code || item.id).trim().toUpperCase();
    const existing = dedupedByName.get(key);
    if (!existing || scoreItem(item, key) > scoreItem(existing, key)) {
      dedupedByName.set(key, item);
    }
  }

  const ORDER: Record<string, number> = {
    CRITICAL: 1,
    "SHOW STOPPER": 2,
    URGENT: 3,
    "URGENT PRIORITY (OTHERS)": 4,
    HIGH: 5,
    MEDIUM: 6,
    NORMAL: 7,
    LOW: 8,
  };

  return Array.from(dedupedByName.values()).sort((a, b) => {
    const ak = String(a.name || a.code || "").trim().toUpperCase();
    const bk = String(b.name || b.code || "").trim().toUpperCase();
    const ao = ORDER[ak] ?? 50;
    const bo = ORDER[bk] ?? 50;
    if (ao !== bo) return ao - bo;
    return ak.localeCompare(bk);
  });
}

export async function fetchStatusesByScope(scopeType: string, scopeId?: string) {
  if (scopeType === "TASK") {
    const { resolveTaskStatusesForWorkspace } = await import("@/lib/tasks/workspace-statuses");
    const resolved = await resolveTaskStatusesForWorkspace(scopeId || null);
    return resolved.statuses.map((s) => ({
      id: s.id,
      name: s.name,
      code: s.code,
      color: s.color,
      scope_id: s.scope_id,
      status_order: s.status_order,
      is_closed: s.is_closed,
      is_terminal: s.is_terminal,
      status_category: s.status_category,
    }));
  }

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  let query = supabase
    .from("status_master")
    .select("id, name:status_name, code:status_code, scope_id, status_order")
    .eq('is_active', true)
    .eq('is_deleted', false)
    .eq('scope_type', scopeType);

  if (scopeId) {
    query = query.eq('scope_id', scopeId);
  } else {
    query = query.is('scope_id', null);
  }

  const { data, error } = await query;
  if (error) console.error(`[fetchStatusesByScope] Error: ${error.message}`);

  let results = data || [];

  // If a scope was specified but no custom statuses exist for it, fallback to global
  if (scopeId && results.length === 0) {
    const { data: fallback, error: fbError } = await supabase
      .from("status_master")
      .select("id, name:status_name, code:status_code, scope_id, status_order")
      .eq('is_active', true)
      .eq('is_deleted', false)
      .eq('scope_type', scopeType)
      .is('scope_id', null);
    if (fbError) console.error(`[fetchStatusesByScope] Global fallback error: ${fbError.message}`);
    results = fallback || [];
  }

  // Last resort: the organisation's statuses of this type, whatever they are scoped to. Without it the
  // Status list was empty (and a task could not be created) whenever the statuses had been set up under a
  // workspace id that no longer exists and no global (unscoped) statuses had been defined.
  if (results.length === 0) {
    const { data: anyScope, error: anyError } = await supabase
      .from("status_master")
      .select("id, name:status_name, code:status_code, scope_id, status_order")
      .eq('is_active', true)
      .eq('is_deleted', false)
      .eq('scope_type', scopeType);
    if (anyError) console.error(`[fetchStatusesByScope] Any-scope fallback error: ${anyError.message}`);
    const seen = new Set<string>();
    results = (anyScope || []).filter((st: any) => {
      const key = String(st.code || st.name || st.id).toUpperCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  return results.sort((a, b) => (a.status_order || 0) - (b.status_order || 0));
}

export async function createWorkspace(formData: any) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) throw new Error("Unauthenticated");

    let hasAccess = await checkServerPermission(supabase, userId, "WORKSPACES_CREATE") ||
      await checkServerPermission(supabase, userId, "SUPER_ADMIN") ||
      await checkServerPermission(supabase, userId, "WORKSPACES_MANAGE");

    // Allow parent workspace owner or manager to create sub-workspaces
    if (!hasAccess && formData.parent_workspace_id) {
      const { data: parentWs } = await supabaseAdmin
        .from("workspaces")
        .select("workspace_owner_id")
        .eq("id", formData.parent_workspace_id)
        .maybeSingle();

      if (parentWs?.workspace_owner_id === userId) {
        hasAccess = true;
      } else {
        const { data: member } = await supabaseAdmin
          .from("workspace_members")
          .select("role")
          .eq("workspace_id", formData.parent_workspace_id)
          .eq("user_id", userId)
          .eq("is_deleted", false)
          .maybeSingle();
        if (member && (member.role === 'manager' || member.role === 'owner' || member.role === 'WORKSPACE_MANAGER' || member.role === 'WORKSPACE_OWNER')) {
          hasAccess = true;
        }
      }
    }

    if (!hasAccess) {
      throw new Error("Unauthorized: Missing WORKSPACES_CREATE capability.");
    }

    if (!formData.name || !formData.name.trim()) {
      throw new Error("Validation Error: Workspace name is required.");
    }

    let statusId = formData.status_id || null;
    if (!statusId) {
      // 1. Try finding status with scope_type WORKSPACE and status_code OPEN / ACTIVE / is_default
      const { data: status } = await supabaseAdmin
        .from("status_master")
        .select("id")
        .eq("scope_type", "WORKSPACE")
        .in("status_code", ["OPEN", "ACTIVE", "PLANNING", "NEW"])
        .eq("is_active", true)
        .eq("is_deleted", false)
        .order("status_order", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (status?.id) {
        statusId = status.id;
      } else {
        // 2. Fallback: Any active status with scope_type WORKSPACE
        const { data: anyWorkspaceStatus } = await supabaseAdmin
          .from("status_master")
          .select("id")
          .eq("scope_type", "WORKSPACE")
          .eq("is_active", true)
          .eq("is_deleted", false)
          .order("status_order", { ascending: true })
          .limit(1)
          .maybeSingle();

        if (anyWorkspaceStatus?.id) {
          statusId = anyWorkspaceStatus.id;
        } else {
          // 3. Fallback: Any OPEN or ACTIVE status in status_master
          const { data: defaultStatus } = await supabaseAdmin
            .from("status_master")
            .select("id")
            .in("status_code", ["OPEN", "ACTIVE"])
            .eq("is_active", true)
            .eq("is_deleted", false)
            .limit(1)
            .maybeSingle();

          if (defaultStatus?.id) {
            statusId = defaultStatus.id;
          } else {
            // 4. Auto-provision default WORKSPACE status in status_master
            try {
              const { data: newStatus } = await supabaseAdmin
                .from("status_master")
                .insert([{
                  status_name: "Open",
                  status_code: "OPEN",
                  scope_type: "WORKSPACE",
                  status_color: "#10b981",
                  status_order: 1,
                  is_default: true,
                  is_active: true,
                  is_deleted: false
                }])
                .select("id")
                .single();
              statusId = newStatus?.id || null;
            } catch {
              statusId = null;
            }
          }
        }
      }
    }

    let finalWorkspaceName = formData.name.trim();
    const parentWorkspaceId = (formData.parent_workspace_id && formData.parent_workspace_id.trim()) ? formData.parent_workspace_id : null;

    // Validate target assignees have active TASK_WORKFLOW access & strictly belong to parent workspace (if Sub-workspace)
    const candidateAssigneeIds = Array.from(new Set((formData.assigneeIds || []).filter(Boolean))) as string[];
    if (candidateAssigneeIds.length > 0) {
      const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
      const modCheck = await assertUsersHaveModuleAccess("TASK_WORKFLOW", candidateAssigneeIds, {
        includeSuperAdmins: true,
        label: "Selected workspace member(s)",
      });
      if (!modCheck.ok) {
        return { error: modCheck.error };
      }
    }

    let parentMemberSet: Set<string> | null = null;
    if (parentWorkspaceId) {
      const [{ data: parentWs }, { data: parentMembers }] = await Promise.all([
        supabaseAdmin
          .from("workspaces")
          .select("workspace_name, workspace_owner_id")
          .eq("id", parentWorkspaceId)
          .maybeSingle(),
        supabaseAdmin
          .from("workspace_members")
          .select("user_id")
          .eq("workspace_id", parentWorkspaceId)
          .eq("is_deleted", false),
      ]);

      parentMemberSet = new Set<string>(
        [parentWs?.workspace_owner_id, ...(parentMembers || []).map((m: any) => m.user_id)].filter(Boolean)
      );
      const outOfParent = candidateAssigneeIds.filter((uid) => !parentMemberSet!.has(uid));
      if (outOfParent.length > 0) {
        return { error: "Sub-workspace members must already belong to the parent workspace." };
      }

      if (parentWs?.workspace_name) {
        finalWorkspaceName = formatHierarchicalWorkspaceName(finalWorkspaceName, parentWs.workspace_name);
      }
    }

    const { data, error } = await supabaseAdmin
      .from("workspaces")
      .insert([{
        workspace_name: finalWorkspaceName,
        workspace_code: formData.code || null,
        description: formData.description,
        company_id: (formData.company_id && formData.company_id.trim()) ? formData.company_id : null,
        start_date: toISTDateString(formData.start_date) || null,
        end_date: toISTDateString(formData.end_date) || null,
        status_id: statusId,
        workspace_owner_id: userId,
        parent_workspace_id: parentWorkspaceId,
        visibility_settings: formData.visibility_settings || { public: false }
      }])
      .select()
      .single();

    if (error) {
      console.error("[Workspaces] Error creating workspace:", error.message);
      throw new Error(error.message);
    }

    // Insert assignees (on sub-workspaces, only include creator if already in parent workspace)
    const includeCreatorInMembers = !parentWorkspaceId || !parentMemberSet || parentMemberSet.has(userId);
    const assigneesArray = Array.from(
      new Set([...(includeCreatorInMembers ? [userId] : []), ...candidateAssigneeIds])
    ).filter(Boolean) as string[];

    if (assigneesArray.length > 0) {
      await supabaseAdmin.from("workspace_members").insert(
        assigneesArray.map((id: string) => ({
          workspace_id: data.id,
          user_id: id,
          role: id === userId ? 'manager' : 'member'
        }))
      );
    }

    // 4. Dispatch Notifications concurrently in the background
    const notifications = assigneesArray.map(async (assigneeId) => {
      if (assigneeId === userId) return; // Skip notifying the user who just created it

      const isSub = !!formData.parent_workspace_id;
      const title = isSub ? "Assigned to New Sub-Workspace" : "Assigned to New Workspace";
      const message = `You have been assigned to the ${isSub ? 'Sub-Workspace' : 'Workspace'}: "${data.workspace_name}" (${data.workspace_code}).`;

      try {
        await dispatchNotification(
          assigneeId,
          title,
          message,
          `/workspaces`,
          'WORKSPACE',
          'ASSIGNED',
          {
            workspace_name: data.workspace_name,
            workspace_code: data.workspace_code,
            type: isSub ? 'Sub-Workspace' : 'Workspace',
            _disableEmail: true
          }
        );

        await queueBusinessEvent("Workspace", "Assigned", {
          entity_id: data.id,
          triggering_user_id: userId,
          assigned_to: assigneeId,
          workspace_owner_id: userId,
          workspace_name: data.workspace_name,
          workspace_code: data.workspace_code,
          description: data.description,
          start_date: data.start_date,
          end_date: data.end_date,
          due_date: data.end_date,
          status_id: data.status_id,
          company_id: data.company_id,
          parent_workspace_id: data.parent_workspace_id,
          type: isSub ? 'Sub-Workspace' : 'Workspace',
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/workspaces`
        });
      } catch (e) {
        console.error("Failed to dispatch notification to", assigneeId, e);
      }
    });

    // Also queue Workspace Created event (for Workspace Owner or Creator)
    queueBusinessEvent("Workspace", "Created", {
      entity_id: data.id,
      triggering_user_id: userId,
      workspace_owner_id: userId,
      workspace_name: data.workspace_name,
      workspace_code: data.workspace_code,
      description: data.description,
      start_date: data.start_date,
      end_date: data.end_date,
      due_date: data.end_date,
      status_id: data.status_id,
      company_id: data.company_id,
      parent_workspace_id: data.parent_workspace_id,
      type: !!formData.parent_workspace_id ? 'Sub-Workspace' : 'Workspace',
      link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/workspaces`
    }).catch(e => console.error("[createWorkspace] Workspace Created queue push failed", e));

    // Fire and forget so we don't block the UI response
    Promise.all(notifications).catch(console.error);

    // Map to frontend expected shape
    return {
      ...data,
      name: data.workspace_name,
      code: data.workspace_code,
      members: formData.assigneeIds?.map((uid: any) => ({ user_id: uid, role: 'member' })) || []
    };
  } catch (err: any) {
    console.error("[createWorkspace] Error:", err?.message || String(err));
    return { error: err?.message || "Failed to create workspace" };
  }
}

export async function fetchWorkspaces() {
  const { user } = await getCachedUser();
  const userId = user?.id;
  if (!userId) return [];

  // Fetch workspaces using the explicit repository layer
  return await getVisibleWorkspaces(userId);
}

export async function fetchWorkspacesInitialData() {
  const [workspaces, companies, priorities] = await Promise.all([
    fetchWorkspaces(),
    fetchCompanies(),
    fetchPriorities()
  ]);
  return { workspaces, companies, priorities };
}

export async function fetchWorkspaceDashboardData(preferredWorkspaceId?: string | null) {
  const tId = Math.random().toString(36).substr(2, 5);
  console.time(`[PROFILER] fetchWorkspaceDashboardData_TOTAL_${tId}`);
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    console.time(`auth_${tId}`);
    // 1. Get current authenticated user
    const { user } = await getCachedUser();
    console.timeEnd(`auth_${tId}`);

    if (!user) {
      return {
        userProfile: null,
        workspaces: [],
        companies: [],
        priorities: [],
        prefetchWorkspaceId: null,
        prefetchTasks: [],
        prefetchStakeholders: []
      };
    }


    // 2. Fetch independent data concurrently to avoid waterfalls
    const [profileRes, workspaces, managedDeptsRes, companies, priorities, taskStatuses, allUsersScoped] = await Promise.all([
      supabase.from("user_master").select("id, full_name, email, role_id, department_id, designation_id, manager_id, is_active, created_at, updated_at").eq("id", user.id).single(),
      getVisibleWorkspaces(user.id), // Independent, can run concurrently
      supabase.from("departments").select("id").eq("manager_id", user.id),
      fetchCompanies(),
      fetchPriorities(),
      import('@/lib/actions/tasks').then(m => m.getTaskStatuses()),
      import('@/lib/permissions/module-users').then(m => m.getModuleScopedUsers("TASK_WORKFLOW"))
    ]);

    let profile: any = profileRes.data;
    if (profileRes.error || !profile) {
      console.warn("[fetchWorkspaceDashboardData] Profile fetch notice:", profileRes.error?.message);
      const { data: adminProfile } = await supabaseAdmin
        .from("user_master")
        .select("id, full_name, email, role_id, department_id, designation_id, manager_id, is_active, created_at, updated_at")
        .eq("id", user.id)
        .maybeSingle();
      profile = adminProfile || { id: user.id, email: user.email, full_name: user.email?.split('@')[0] || 'User' };
    }
    const managedDepts = managedDeptsRes.data || [];
    const managedDeptIds = managedDepts.map((d: any) => d.id);
    const userProfile = profile ? { ...profile, id: user.id, managedDeptIds } : null;

    // Determine active workspace ID to prefetch
    const activeWSId = preferredWorkspaceId || (workspaces.length > 0 ? workspaces[0].id : null);

    // 3. Hierarchy Roots Only (Level 1)
    const masterHierarchy = await fetchHierarchyRoots(user.id, workspaces);

    const { getUserAccessScope } = await import("@/lib/auth/scope");
    const userScope = await getUserAccessScope(user.id);

    return {
      userProfile,
      userScope,
      workspaces,
      companies,
      priorities,
      prefetchWorkspaceId: activeWSId,
      prefetchTasks: [], // DEFERRED TO LAZY LOAD
      prefetchStakeholders: [], // DEFERRED TO LAZY LOAD
      masterHierarchy,
      taskStatuses,
      allUsers: allUsersScoped.map((u) => ({
        id: u.id,
        full_name: u.full_name,
        user_code: u.user_code,
        email: u.email,
      }))
    };
  } catch (err: any) {
    console.error("[fetchWorkspaceDashboardData] Error:", err?.message || String(err));
    throw new Error(err?.message || "Failed to load workspace dashboard");
  } finally {
    console.timeEnd(`[PROFILER] fetchWorkspaceDashboardData_TOTAL_${tId}`);
  }
}

// Internal only (not exported): takes a userId, so it must never be a callable server action.
async function fetchHierarchyRoots(userId: string, cachedVisibleWorkspaces?: any[]) {
  const tId = Math.random().toString(36).substr(2, 5);
  console.time(`[PROFILER] fetchHierarchyRoots_TOTAL_${tId}`);
  try {
    // 1. Fetch ALL Visible Workspaces (use cached if provided to save DB queries)
    const visibleWorkspaces = cachedVisibleWorkspaces || await getVisibleWorkspaces(userId);
    const wsIds = visibleWorkspaces.map((w: any) => w.id);

    if (wsIds.length === 0) return [];

    // Filter to roots: Nodes where parent_workspace_id is null OR parent is not in the visible set
    const rootWorkspaces = visibleWorkspaces.filter((ws: any) => !ws.parent_workspace_id || !wsIds.includes(ws.parent_workspace_id));

    // Note: Statistics (direct_task_count, etc.) will be handled by Phase 10 Statistics Table in the future.
    // For now, we return 0 or rely on a lightweight cache to prevent N+1 COUNT queries.
    return rootWorkspaces.map((ws: any) => ({
      ...ws,
      type: ws.parent_workspace_id ? 'SUB_WORKSPACE' : 'WORKSPACE',
      subworkspace_count: ws.hierarchy_subws_count || 0,
      direct_task_count: (Array.isArray(ws.stats) ? ws.stats[0] : ws.stats)?.task_count || 0,
      total_hierarchy_task_count: ws.hierarchy_task_count || 0,
      children: [] // Children will be fetched on demand
    }));
  } finally {
    console.timeEnd(`[PROFILER] fetchHierarchyRoots_TOTAL_${tId}`);
  }
}

/**
 * Resolves user task enrollment filter criteria.
 * Returns participant task IDs, subordinate user IDs (if manager), and managed department IDs.
 */
// Internal only (not exported): takes a userId, so it must never be a callable server action.
async function getUserTaskEnrollmentContext(userId: string) {
  const [partRes, scopeRes] = await Promise.all([
    supabaseAdmin.from("task_participants").select("task_id").eq("user_id", userId),
    import("@/lib/auth/scope").then(m => m.getUserAccessScope(userId)).catch(() => null)
  ]);

  const partTaskIds: string[] = (partRes.data || []).map((p: any) => p.task_id);
  const subordinateUserIds: string[] = scopeRes?.subordinateUserIds && scopeRes.subordinateUserIds.length > 0
    ? scopeRes.subordinateUserIds
    : [userId];
  const managedDeptIds: string[] = scopeRes?.managedDepartmentIds || [];

  return {
    partTaskIds,
    subordinateUserIds,
    managedDeptIds
  };
}

const ENROLLMENT_ID_CHUNK = 80; // Keeps each PostgREST GET URL well below Node/Cloudflare header limits (~2.9 KB)

/**
 * Builds PostgREST OR filter string for strict task enrollment checking.
 */
function buildTaskEnrollmentFilter(context: {
  partTaskIds: string[];
  subordinateUserIds: string[];
  managedDeptIds: string[];
}): string {
  const { partTaskIds, subordinateUserIds, managedDeptIds } = context;
  const orClauses: string[] = [
    `assigned_to.in.(${subordinateUserIds.join(',')})`,
    `created_by.in.(${subordinateUserIds.join(',')})`,
    `owner_id.in.(${subordinateUserIds.join(',')})`
  ];
  if (partTaskIds.length > 0) {
    orClauses.push(`id.in.(${partTaskIds.join(',')})`);
  }
  if (managedDeptIds.length > 0) {
    orClauses.push(`department_id.in.(${managedDeptIds.join(',')})`);
  }
  return orClauses.join(',');
}

/**
 * Splits large enrollment filters into safe chunks so users with hundreds of
 * task_participants rows never trigger UND_ERR_HEADERS_OVERFLOW (414/fetch failed).
 */
function buildTaskEnrollmentFilterChunks(context: {
  partTaskIds: string[];
  subordinateUserIds: string[];
  managedDeptIds: string[];
}): string[] {
  const { partTaskIds, subordinateUserIds, managedDeptIds } = context;
  const baseClauses: string[] = [
    `assigned_to.in.(${subordinateUserIds.join(',')})`,
    `created_by.in.(${subordinateUserIds.join(',')})`,
    `owner_id.in.(${subordinateUserIds.join(',')})`
  ];
  if (managedDeptIds.length > 0) {
    baseClauses.push(`department_id.in.(${managedDeptIds.join(',')})`);
  }
  if (partTaskIds.length <= ENROLLMENT_ID_CHUNK) {
    if (partTaskIds.length > 0) baseClauses.push(`id.in.(${partTaskIds.join(',')})`);
    return [baseClauses.join(',')];
  }
  const filters: string[] = [];
  for (let i = 0; i < partTaskIds.length; i += ENROLLMENT_ID_CHUNK) {
    const slice = partTaskIds.slice(i, i + ENROLLMENT_ID_CHUNK);
    const clauses = i === 0 ? [...baseClauses, `id.in.(${slice.join(',')})`] : [`id.in.(${slice.join(',')})`];
    filters.push(clauses.join(','));
  }
  return filters;
}

/** Deduplicates chunked task rows by id and sorts newest-first. */
function mergeUniqueTasks(lists: any[][], limit: number): any[] {
  const map = new Map<string, any>();
  for (const list of lists) {
    for (const row of list || []) {
      if (row?.id && !map.has(row.id)) map.set(row.id, row);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
    .slice(0, limit);
}

export async function fetchHierarchyChildren(parentId: string, parentType: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { user: authUser } = await getCachedUser();
  const userId = authUser?.id;
  if (!userId) return [];

  // Check if user is super admin
  const canManageAll = await checkServerPermission(supabase, userId, "WORKSPACES_MANAGE");

  // If expanding a Workspace/Sub-Workspace, fetch its Sub-Workspaces and Direct Tasks
  if (parentType === 'WORKSPACE' || parentType === 'SUB_WORKSPACE') {
    let allowedWorkspaceIds: string[] = [];
    if (!canManageAll) {
      const visibleWorkspaces = await getVisibleWorkspaces(userId);
      const wsIds = new Set<string>(visibleWorkspaces.map((w: any) => w.id));
      if (!wsIds.has(parentId)) {
        return [];
      }
      allowedWorkspaceIds = Array.from(wsIds);
    }

    let subWsQuery = supabaseAdmin
      .from('workspaces')
      .select('id, name:workspace_name, code:workspace_code, description, owner_id:workspace_owner_id, parent_workspace_id, company_id, status_id, start_date, end_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by, created_at, company:company_master(name:company_name), status:status_master(name:status_name, status_color), hierarchy_task_count, hierarchy_subws_count, members:workspace_members(user_id, role), parent:workspaces!parent_workspace_id(name:workspace_name, code:workspace_code), stats:workspace_statistics(task_count, subtask_count)')
      .eq('parent_workspace_id', parentId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false });

    if (!canManageAll) {
      if (allowedWorkspaceIds.length === 0) {
        subWsQuery = subWsQuery.eq('id', '00000000-0000-0000-0000-000000000000');
      } else {
        subWsQuery = subWsQuery.in('id', allowedWorkspaceIds);
      }
    }

    let tasksQuery = supabaseAdmin
      .from('tasks')
      .select('id, name:subject, code:task_code, description, owner_id, assigned_to, workspace_id, parent_task_id, status_id, priority_id, start_date, end_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by, created_at, created_by, status:status_master!tasks_status_id_fkey(name:status_name, code:status_code, status_color, is_closed, is_terminal), priority:priority_master!tasks_priority_id_fkey(name:priority_name, priority_color), subtasks:tasks!parent_task_id(count), parent:tasks!parent_task_id(name:subject, code:task_code), assignees:task_participants(user_id, participation_role)')
      .eq('workspace_id', parentId)
      .is('parent_task_id', null)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(100); // Safety net to prevent UI freeze on expansion

    if (!canManageAll) {
      const enrollContext = await getUserTaskEnrollmentContext(userId);
      tasksQuery = tasksQuery.or(buildTaskEnrollmentFilter(enrollContext));
    }

    // 1 & 2. Fetch Sub-Workspaces & Tasks Concurrently
    const [subWsRes, tasksRes] = await Promise.all([
      subWsQuery,
      tasksQuery
    ]);

    const subWs = subWsRes.data;
    const tasks = tasksRes.data;

    const nodes = [];
    if (subWs) {
      nodes.push(...subWs.map((ws: any) => ({
        ...ws,
        type: 'SUB_WORKSPACE',
        subworkspace_count: ws.hierarchy_subws_count || 0,
        direct_task_count: (Array.isArray(ws.stats) ? ws.stats[0] : ws.stats)?.task_count || 0,
        total_hierarchy_task_count: ws.hierarchy_task_count || 0,
        children: []
      })));
    }
    if (tasks) {
      nodes.push(...tasks.map((t: any) => ({
        ...t,
        type: 'TASK',
        child_task_count: (Array.isArray(t.subtasks) ? t.subtasks[0]?.count : t.subtasks?.count) || 0,
        children: []
      })));
    }
    return nodes;
  }

  // If expanding a Task/Sub-Task, fetch its Sub-Tasks
  if (parentType === 'TASK' || parentType === 'SUB_TASK') {
    let subTasksQuery = supabaseAdmin
      .from('tasks')
      .select('id, name:subject, code:task_code, description, owner_id, assigned_to, workspace_id, parent_task_id, status_id, priority_id, start_date, end_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by, created_at, created_by, status:status_master!tasks_status_id_fkey(name:status_name, code:status_code, status_color, is_closed, is_terminal), priority:priority_master!tasks_priority_id_fkey(name:priority_name, priority_color), subtasks:tasks!parent_task_id(count), parent:tasks!parent_task_id(name:subject, code:task_code), assignees:task_participants(user_id, participation_role)')
      .eq('parent_task_id', parentId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(100);

    if (!canManageAll) {
      const enrollContext = await getUserTaskEnrollmentContext(userId);
      const { partTaskIds, subordinateUserIds, managedDeptIds } = enrollContext;

      // Check if user is enrolled in the parent task itself
      const { data: parentTask } = await supabaseAdmin
        .from('tasks')
        .select('id, assigned_to, created_by, owner_id, department_id')
        .eq('id', parentId)
        .maybeSingle();

      const isEnrolledInParent = parentTask && (
        subordinateUserIds.includes(parentTask.assigned_to) ||
        subordinateUserIds.includes(parentTask.created_by) ||
        subordinateUserIds.includes(parentTask.owner_id) ||
        partTaskIds.includes(parentId) ||
        (parentTask.department_id && managedDeptIds.includes(parentTask.department_id))
      );

      // If user is not enrolled in parent task, only return subtasks they are directly enrolled in
      if (!isEnrolledInParent) {
        subTasksQuery = subTasksQuery.or(buildTaskEnrollmentFilter(enrollContext));
      }
    }

    const { data: subTasks } = await subTasksQuery;

    if (subTasks) {
      return subTasks.map((t: any) => ({
        ...t,
        type: 'SUB_TASK',
        child_task_count: (Array.isArray(t.subtasks) ? t.subtasks[0]?.count : t.subtasks?.count) || 0,
        children: []
      }));
    }
  }

  return [];
}

/**
 * Resolves the parent task ancestors and workspace for a given task ID,
 * enabling hierarchical branch restoration and focus on return.
 */
export async function fetchTaskHierarchyAncestors(taskId: string): Promise<{
  ancestorTaskIds: string[];
  workspaceId: string | null;
}> {
  try {
    const userId = await requireUserId();
    const { canAccessTask } = await import("@/lib/permissions");
    if (!taskId || !(await canAccessTask(userId, taskId))) {
      return { ancestorTaskIds: [], workspaceId: null };
    }

    const ancestorTaskIds: string[] = [];
    let currentId: string | null = taskId;
    let wsId: string | null = null;
    let depth = 0;

    while (currentId && depth < 10) {
      depth++;
      const { data: task, error }: any = await supabaseAdmin
        .from('tasks')
        .select('id, parent_task_id, workspace_id')
        .eq('id', currentId)
        .maybeSingle();

      if (error || !task) break;

      if (!wsId && task.workspace_id) {
        wsId = task.workspace_id;
      }

      if (task.parent_task_id) {
        ancestorTaskIds.unshift(task.parent_task_id);
        currentId = task.parent_task_id;
      } else {
        break;
      }
    }

    return { ancestorTaskIds, workspaceId: wsId };
  } catch (err) {
    console.error('[fetchTaskHierarchyAncestors] Error:', err);
    return { ancestorTaskIds: [], workspaceId: null };
  }
}

export interface HierarchyFilterOptions {
  entityType?: 'ALL' | 'WORKSPACES' | 'SUB_WORKSPACES' | 'TASKS';
  entityTypes?: ('WORKSPACES' | 'SUB_WORKSPACES' | 'TASKS')[];
  workspaceId?: string;
  workspaceIds?: string[];
  subWorkspaceId?: string;
  subWorkspaceIds?: string[];
  companyId?: string;
  companyIds?: string[];
  statusId?: string;
  statusIds?: string[];
  priorityId?: string;
  priorityIds?: string[];
  assigneeId?: string;
  assigneeIds?: string[];
  myTasksOnly?: boolean;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Deep search across the entire Execution Hierarchy (Workspaces, Sub-Workspaces, Tasks, Sub-Tasks)
 * Scopes tasks strictly to user assignment / visible workspaces as required.
 */
export async function searchHierarchyDeep(query?: string, filters?: HierarchyFilterOptions) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) return { hierarchy: [], matchedNodeIds: [], expandedNodeIds: [] };

  const canManageAll = await checkServerPermission(supabase, user.id, "WORKSPACES_MANAGE");

  // 1. Fetch visible workspaces
  const visibleWorkspaces = await getVisibleWorkspaces(user.id, canManageAll);
  const visibleWsMap = new Map<string, any>(visibleWorkspaces.map((w: any) => [w.id, w]));
  const visibleWsIds = Array.from(visibleWsMap.keys());
  if (visibleWsIds.length === 0) return { hierarchy: [], matchedNodeIds: [], expandedNodeIds: [] };

  // Fetch task IDs where current user is an active executor/participant
  const { data: userPartData } = await supabaseAdmin
    .from("task_participants")
    .select("task_id, participation_role")
    .eq("user_id", user.id)
    .neq("participation_role", "WATCHER");
  const myParticipantTaskIds = new Set<string>((userPartData || []).map((p: any) => p.task_id));
  const { subordinateUserIds, managedDeptIds } = await getUserTaskEnrollmentContext(user.id);

  // Resolve multi-select array filters with single-value fallback
  const selectedWorkspaceIds = Array.isArray(filters?.workspaceIds) && filters.workspaceIds.length > 0
    ? filters.workspaceIds
    : (filters?.workspaceId ? [filters.workspaceId] : []);

  const selectedSubWorkspaceIds = Array.isArray(filters?.subWorkspaceIds) && filters.subWorkspaceIds.length > 0
    ? filters.subWorkspaceIds
    : (filters?.subWorkspaceId ? [filters.subWorkspaceId] : []);

  const selectedCompanyIds = Array.isArray(filters?.companyIds) && filters.companyIds.length > 0
    ? filters.companyIds
    : (filters?.companyId ? [filters.companyId] : []);

  const selectedAssigneeIds = Array.isArray(filters?.assigneeIds) && filters.assigneeIds.length > 0
    ? filters.assigneeIds
    : (filters?.assigneeId ? [filters.assigneeId] : []);

  const selectedStatusIds = Array.isArray(filters?.statusIds) && filters.statusIds.length > 0
    ? filters.statusIds
    : (filters?.statusId ? [filters.statusId] : []);

  const selectedPriorityIds = Array.isArray(filters?.priorityIds) && filters.priorityIds.length > 0
    ? filters.priorityIds
    : (filters?.priorityId ? [filters.priorityId] : []);

  // Compute filtered workspace IDs based on workspaceIds and companyIds filters
  let targetWsIds = new Set<string>();
  if (selectedWorkspaceIds.length > 0) {
    selectedWorkspaceIds.forEach(id => targetWsIds.add(id));
    let added = true;
    while (added) {
      added = false;
      for (const w of visibleWorkspaces) {
        if (w.parent_workspace_id && targetWsIds.has(w.parent_workspace_id) && !targetWsIds.has(w.id)) {
          targetWsIds.add(w.id);
          added = true;
        }
      }
    }
  }

  let subWsTargetIds = new Set<string>();
  let parentIdsOfSelectedSubWs = new Set<string>();
  if (selectedSubWorkspaceIds.length > 0) {
    selectedSubWorkspaceIds.forEach(id => subWsTargetIds.add(id));
    visibleWorkspaces.forEach((w: any) => {
      if (subWsTargetIds.has(w.id) && w.parent_workspace_id) {
        parentIdsOfSelectedSubWs.add(w.parent_workspace_id);
      }
    });
  }

  let companyWsIds = new Set<string>();
  if (selectedCompanyIds.length > 0) {
    visibleWorkspaces.forEach((w: any) => {
      if (selectedCompanyIds.includes(w.company_id)) {
        companyWsIds.add(w.id);
      }
    });
    let added = true;
    while (added) {
      added = false;
      for (const w of visibleWorkspaces) {
        if (w.parent_workspace_id && companyWsIds.has(w.parent_workspace_id) && !companyWsIds.has(w.id)) {
          companyWsIds.add(w.id);
          added = true;
        }
      }
    }
  }

  let filteredWsIds = visibleWsIds;
  if (selectedWorkspaceIds.length > 0 || selectedCompanyIds.length > 0 || selectedSubWorkspaceIds.length > 0) {
    filteredWsIds = visibleWsIds.filter(id => {
      if (selectedWorkspaceIds.length > 0 && !targetWsIds.has(id)) return false;
      if (selectedCompanyIds.length > 0 && !companyWsIds.has(id)) return false;
      if (selectedSubWorkspaceIds.length > 0 && !subWsTargetIds.has(id) && !parentIdsOfSelectedSubWs.has(id)) return false;
      return true;
    });
    if (filteredWsIds.length === 0) {
      return { hierarchy: [], matchedNodeIds: [], expandedNodeIds: [] };
    }
  }

  // If specific assignee filters are passed, fetch task IDs for those assignees
  let targetAssigneeTaskIds = new Set<string>();
  if (selectedAssigneeIds.length > 0) {
    const { data: targetPartData } = await supabaseAdmin
      .from("task_participants")
      .select("task_id, participation_role")
      .in("user_id", selectedAssigneeIds)
      .neq("participation_role", "WATCHER");
    targetAssigneeTaskIds = new Set<string>((targetPartData || []).map((p: any) => p.task_id));
  }

  const cleanQuery = query ? query.trim() : "";
  const matchedNodeIds = new Set<string>();
  const expandedNodeIds = new Set<string>();

  // If no search query and no filters provided, return roots
  const hasEntityFilter = (filters?.entityTypes && filters.entityTypes.length > 0 && !(filters.entityTypes.length === 3 || filters.entityTypes.includes('ALL' as any))) ||
    (filters?.entityType && filters.entityType !== 'ALL');

  const hasFilters = !!(
    selectedWorkspaceIds.length > 0 ||
    selectedSubWorkspaceIds.length > 0 ||
    selectedCompanyIds.length > 0 ||
    selectedStatusIds.length > 0 ||
    selectedPriorityIds.length > 0 ||
    selectedAssigneeIds.length > 0 ||
    filters?.myTasksOnly ||
    hasEntityFilter ||
    filters?.dateFrom ||
    filters?.dateTo
  );
  if (!cleanQuery && !hasFilters) {
    const masterHierarchy = await fetchHierarchyRoots(user.id, visibleWorkspaces);
    return { hierarchy: masterHierarchy, matchedNodeIds: [], expandedNodeIds: [] };
  }

  // 2. Query Tasks across all visible workspaces
  let tasks: any[] = [];
  const includeTasks = filters?.entityTypes && filters.entityTypes.length > 0
    ? filters.entityTypes.includes('TASKS')
    : (filters?.entityType !== 'WORKSPACES' && filters?.entityType !== 'SUB_WORKSPACES');

  if (includeTasks) {
    const effectiveTaskWsIds = selectedSubWorkspaceIds.length > 0
      ? Array.from(subWsTargetIds)
      : filteredWsIds;

    let taskQuery = supabaseAdmin
      .from('tasks')
      .select(`
        id,
        name:subject,
        code:task_code,
        description,
        owner_id,
        assigned_to,
        workspace_id,
        parent_task_id,
        status_id,
        priority_id,
        start_date,
        end_date,
        original_start_date,
        original_end_date,
        extended_start_date,
        extended_end_date,
        extended_days,
        extension_count,
        last_extended_at,
        last_extended_by,
        created_at,
        created_by,
        status:status_master!tasks_status_id_fkey(name:status_name, status_color, is_closed, is_terminal, is_default, is_reopen, status_category),
        priority:priority_master!tasks_priority_id_fkey(name:priority_name, priority_color),
        subtasks:tasks!parent_task_id(count),
        parent:tasks!parent_task_id(id, name:subject, code:task_code),
        assignees:task_participants(user_id, participation_role)
      `)
      .in('workspace_id', effectiveTaskWsIds)
      .eq('is_deleted', false);

    if (cleanQuery) {
      taskQuery = taskQuery.or(`subject.ilike.%${cleanQuery}%,task_code.ilike.%${cleanQuery}%,description.ilike.%${cleanQuery}%`);
    }

    if (selectedStatusIds.length > 0) {
      taskQuery = taskQuery.in('status_id', selectedStatusIds);
    }
    if (selectedPriorityIds.length > 0) {
      taskQuery = taskQuery.in('priority_id', selectedPriorityIds);
    }
    if (filters?.dateFrom) {
      taskQuery = taskQuery.gte('created_at', filters.dateFrom);
    }
    if (filters?.dateTo) {
      taskQuery = taskQuery.lte('created_at', filters.dateTo);
    }

    const { data: fetchedTasks, error: taskErr } = await taskQuery.order('created_at', { ascending: false }).limit(1000);
    if (!taskErr && fetchedTasks) {
      tasks = fetchedTasks;
    }
  }

  // Strictly enforce user assignment / enrollment filtering
  tasks = tasks.filter((t: any) => {
    if (!canManageAll) {
      const isEnrolled = subordinateUserIds.includes(t.assigned_to) ||
        subordinateUserIds.includes(t.owner_id) ||
        subordinateUserIds.includes(t.created_by) ||
        myParticipantTaskIds.has(t.id) ||
        t.assignees?.some((a: any) => subordinateUserIds.includes(a.user_id)) ||
        (t.department_id && managedDeptIds.includes(t.department_id));
      if (!isEnrolled) return false;
    }
    if (selectedAssigneeIds.length > 0) {
      const isAssigned = selectedAssigneeIds.includes(t.assigned_to) ||
        selectedAssigneeIds.includes(t.owner_id) ||
        targetAssigneeTaskIds.has(t.id) ||
        t.assignees?.some((a: any) => selectedAssigneeIds.includes(a.user_id) && a.participation_role !== 'WATCHER');
      if (!isAssigned) return false;
    }
    if (filters?.myTasksOnly) {
      const isMyTask = t.assigned_to === user.id ||
        t.owner_id === user.id ||
        myParticipantTaskIds.has(t.id) ||
        t.assignees?.some((a: any) => a.user_id === user.id && a.participation_role !== 'WATCHER');
      if (!isMyTask) return false;
    }
    return true;
  });

  // 3. Query Workspaces & Sub-Workspaces
  let workspaces: any[] = [];
  const includeWorkspaces = filters?.entityTypes && filters.entityTypes.length > 0
    ? (filters.entityTypes.includes('WORKSPACES') || filters.entityTypes.includes('SUB_WORKSPACES'))
    : (filters?.entityType !== 'TASKS');

  if (includeWorkspaces) {
    let wsQuery = supabaseAdmin
      .from('workspaces')
      .select(`
        id,
        name:workspace_name,
        code:workspace_code,
        description,
        owner_id:workspace_owner_id,
        parent_workspace_id,
        company_id,
        status_id,
        start_date,
        end_date,
        original_start_date,
        original_end_date,
        extended_start_date,
        extended_end_date,
        extended_days,
        extension_count,
        last_extended_at,
        last_extended_by,
        created_at,
        company:company_master(name:company_name),
        status:status_master(name:status_name, status_color),
        hierarchy_task_count,
        hierarchy_subws_count,
        members:workspace_members(user_id, role),
        stats:workspace_statistics(task_count, subtask_count)
      `)
      .in('id', filteredWsIds)
      .eq('is_deleted', false);

    if (cleanQuery) {
      wsQuery = wsQuery.or(`workspace_name.ilike.%${cleanQuery}%,workspace_code.ilike.%${cleanQuery}%,description.ilike.%${cleanQuery}%`);
    }
    if (selectedStatusIds.length > 0) {
      wsQuery = wsQuery.in('status_id', selectedStatusIds);
    }
    if (filters?.dateFrom) {
      wsQuery = wsQuery.gte('created_at', filters.dateFrom);
    }
    if (filters?.dateTo) {
      wsQuery = wsQuery.lte('created_at', filters.dateTo);
    }

    const { data: fetchedWs, error: wsErr } = await wsQuery.order('created_at', { ascending: false });
    if (!wsErr && fetchedWs) {
      workspaces = fetchedWs;
    }

    if (selectedAssigneeIds.length > 0) {
      workspaces = workspaces.filter(w =>
        selectedAssigneeIds.includes(w.owner_id) ||
        selectedAssigneeIds.includes(w.created_by) ||
        w.members?.some((m: any) => selectedAssigneeIds.includes(m.user_id))
      );
    }
    if (filters?.myTasksOnly) {
      workspaces = workspaces.filter(w =>
        w.owner_id === user.id ||
        w.created_by === user.id ||
        w.members?.some((m: any) => m.user_id === user.id)
      );
    }
  }

  if (filters?.entityTypes && filters.entityTypes.length > 0) {
    const hasWs = filters.entityTypes.includes('WORKSPACES');
    const hasSubWs = filters.entityTypes.includes('SUB_WORKSPACES');
    if (hasWs && !hasSubWs) {
      workspaces = workspaces.filter(w => !w.parent_workspace_id);
    } else if (hasSubWs && !hasWs) {
      workspaces = workspaces.filter(w => !!w.parent_workspace_id);
    }
  } else if (filters?.entityType === 'WORKSPACES') {
    workspaces = workspaces.filter(w => !w.parent_workspace_id);
  } else if (filters?.entityType === 'SUB_WORKSPACES') {
    workspaces = workspaces.filter(w => !!w.parent_workspace_id);
  }

  // Record direct matches
  tasks.forEach(t => matchedNodeIds.add(t.id));
  workspaces.forEach(w => matchedNodeIds.add(w.id));

  // 4. Resolve complete lineage branches
  const requiredWorkspaceIds = new Set<string>();
  const allTasksMap = new Map<string, any>();

  tasks.forEach(t => {
    allTasksMap.set(t.id, {
      ...t,
      type: t.parent_task_id ? 'SUB_TASK' : 'TASK',
      child_task_count: (Array.isArray(t.subtasks) ? t.subtasks[0]?.count : t.subtasks?.count) || 0,
      children: [],
      childrenFetched: true,
      isMatched: true
    });
    if (t.workspace_id) requiredWorkspaceIds.add(t.workspace_id);
    if (t.parent_task_id) expandedNodeIds.add(t.parent_task_id);
  });

  // Fetch missing parent tasks if any matched tasks are sub-tasks
  const missingParentTaskIds = tasks
    .map(t => t.parent_task_id)
    .filter((id): id is string => !!id && !allTasksMap.has(id));

  if (missingParentTaskIds.length > 0) {
    const { data: parentTasks } = await supabaseAdmin
      .from('tasks')
      .select(`
        id,
        name:subject,
        code:task_code,
        description,
        owner_id,
        assigned_to,
        workspace_id,
        parent_task_id,
        status_id,
        priority_id,
        start_date,
        end_date,
        original_start_date,
        original_end_date,
        extended_start_date,
        extended_end_date,
        extended_days,
        extension_count,
        last_extended_at,
        last_extended_by,
        created_at,
        created_by,
        status:status_master!tasks_status_id_fkey(name:status_name, status_color, is_closed, is_terminal, is_default, is_reopen, status_category),
        priority:priority_master!tasks_priority_id_fkey(name:priority_name, priority_color),
        subtasks:tasks!parent_task_id(count),
        parent:tasks!parent_task_id(id, name:subject, code:task_code),
        assignees:task_participants(user_id, participation_role)
      `)
      .in('id', missingParentTaskIds)
      .eq('is_deleted', false);

    (parentTasks || []).forEach((pt: any) => {
      allTasksMap.set(pt.id, {
        ...pt,
        type: pt.parent_task_id ? 'SUB_TASK' : 'TASK',
        child_task_count: (Array.isArray(pt.subtasks) ? pt.subtasks[0]?.count : pt.subtasks?.count) || 0,
        children: [],
        childrenFetched: true,
        isMatched: false
      });
      if (pt.workspace_id) requiredWorkspaceIds.add(pt.workspace_id);
      expandedNodeIds.add(pt.id);
    });
  }

  workspaces.forEach(w => requiredWorkspaceIds.add(w.id));

  // Walk up workspace tree to include all ancestor workspaces up to root
  const allWorkspaceNodesMap = new Map<string, any>();
  const processWorkspaceId = (wsId: string) => {
    let curr = visibleWsMap.get(wsId);
    while (curr) {
      if (!allWorkspaceNodesMap.has(curr.id)) {
        allWorkspaceNodesMap.set(curr.id, {
          ...curr,
          type: curr.parent_workspace_id ? 'SUB_WORKSPACE' : 'WORKSPACE',
          subworkspace_count: curr.hierarchy_subws_count || 0,
          direct_task_count: (Array.isArray(curr.stats) ? curr.stats[0] : curr.stats)?.task_count || 0,
          total_hierarchy_task_count: curr.hierarchy_task_count || 0,
          children: [],
          childrenFetched: true,
          isMatched: matchedNodeIds.has(curr.id)
        });
      }
      if (curr.parent_workspace_id) {
        expandedNodeIds.add(curr.parent_workspace_id);
        curr = visibleWsMap.get(curr.parent_workspace_id);
      } else {
        curr = null;
      }
    }
  };

  requiredWorkspaceIds.forEach(id => processWorkspaceId(id));

  // Auto-expand any workspace that contains matched items
  tasks.forEach(t => {
    if (t.workspace_id) expandedNodeIds.add(t.workspace_id);
  });
  workspaces.forEach(w => {
    if (w.parent_workspace_id) expandedNodeIds.add(w.parent_workspace_id);
  });

  // 5. Assemble the Hierarchy Tree
  allTasksMap.forEach(task => {
    if (task.parent_task_id && allTasksMap.has(task.parent_task_id)) {
      const parent = allTasksMap.get(task.parent_task_id);
      if (!parent.children.some((c: any) => c.id === task.id)) {
        parent.children.push(task);
      }
    }
  });

  allTasksMap.forEach(task => {
    if (!task.parent_task_id && task.workspace_id && allWorkspaceNodesMap.has(task.workspace_id)) {
      const wsNode = allWorkspaceNodesMap.get(task.workspace_id);
      if (!wsNode.children.some((c: any) => c.id === task.id)) {
        wsNode.children.push(task);
      }
    }
  });

  allWorkspaceNodesMap.forEach(wsNode => {
    if (wsNode.parent_workspace_id && allWorkspaceNodesMap.has(wsNode.parent_workspace_id)) {
      const parentWsNode = allWorkspaceNodesMap.get(wsNode.parent_workspace_id);
      if (!parentWsNode.children.some((c: any) => c.id === wsNode.id)) {
        parentWsNode.children.push(wsNode);
      }
    }
  });

  const roots: any[] = [];
  allWorkspaceNodesMap.forEach(wsNode => {
    if (!wsNode.parent_workspace_id || !allWorkspaceNodesMap.has(wsNode.parent_workspace_id)) {
      roots.push(wsNode);
    }
  });

  return {
    hierarchy: roots,
    matchedNodeIds: Array.from(matchedNodeIds),
    expandedNodeIds: Array.from(expandedNodeIds)
  };
}

/**
 * Loads all levels of visible hierarchy (workspaces, sub-workspaces, tasks, subtasks)
 * for instant 1-click Expand All.
 */
export async function fetchAllHierarchyBranches() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) return [];

  const canManageAll = await checkServerPermission(supabase, user.id, "WORKSPACES_MANAGE");
  const visibleWorkspaces = await getVisibleWorkspaces(user.id, canManageAll);
  const visibleWsIds = visibleWorkspaces.map((w: any) => w.id);
  if (visibleWsIds.length === 0) return [];

  // Fetch all tasks for visible workspaces
  let tasksQuery = supabaseAdmin
    .from('tasks')
    .select(`
      id,
      name:subject,
      code:task_code,
      description,
      owner_id,
      assigned_to,
      workspace_id,
      parent_task_id,
      status_id,
      priority_id,
      start_date,
      end_date,
      original_start_date,
      original_end_date,
      extended_start_date,
      extended_end_date,
      extended_days,
      extension_count,
      last_extended_at,
      last_extended_by,
      created_at,
      created_by,
      status:status_master!tasks_status_id_fkey(name:status_name, status_color),
      priority:priority_master!tasks_priority_id_fkey(name:priority_name, priority_color),
      subtasks:tasks!parent_task_id(count),
      parent:tasks!parent_task_id(id, name:subject, code:task_code),
      assignees:task_participants(user_id, participation_role)
    `)
    .in('workspace_id', visibleWsIds)
    .eq('is_deleted', false);

  if (!canManageAll) {
    const enrollContext = await getUserTaskEnrollmentContext(user.id);
    tasksQuery = tasksQuery.or(buildTaskEnrollmentFilter(enrollContext));
  }

  const { data: allTasks } = await tasksQuery.order('created_at', { ascending: false }).limit(1000);

  const tasksMap = new Map<string, any>();
  (allTasks || []).forEach((t: any) => {
    tasksMap.set(t.id, {
      ...t,
      type: t.parent_task_id ? 'SUB_TASK' : 'TASK',
      child_task_count: (Array.isArray(t.subtasks) ? t.subtasks[0]?.count : t.subtasks?.count) || 0,
      children: [],
      childrenFetched: true
    });
  });

  // Link sub-tasks
  tasksMap.forEach(task => {
    if (task.parent_task_id && tasksMap.has(task.parent_task_id)) {
      tasksMap.get(task.parent_task_id).children.push(task);
    }
  });

  const wsMap = new Map<string, any>();
  visibleWorkspaces.forEach((ws: any) => {
    wsMap.set(ws.id, {
      ...ws,
      type: ws.parent_workspace_id ? 'SUB_WORKSPACE' : 'WORKSPACE',
      subworkspace_count: ws.hierarchy_subws_count || 0,
      direct_task_count: (Array.isArray(ws.stats) ? ws.stats[0] : ws.stats)?.task_count || 0,
      total_hierarchy_task_count: ws.hierarchy_task_count || 0,
      children: [],
      childrenFetched: true
    });
  });

  // Link top-level tasks to workspaces
  tasksMap.forEach(task => {
    if (!task.parent_task_id && task.workspace_id && wsMap.has(task.workspace_id)) {
      wsMap.get(task.workspace_id).children.push(task);
    }
  });

  // Link sub-workspaces to parent workspaces
  wsMap.forEach(wsNode => {
    if (wsNode.parent_workspace_id && wsMap.has(wsNode.parent_workspace_id)) {
      wsMap.get(wsNode.parent_workspace_id).children.push(wsNode);
    }
  });

  // Collect root workspaces
  const roots: any[] = [];
  wsMap.forEach(wsNode => {
    if (!wsNode.parent_workspace_id || !wsMap.has(wsNode.parent_workspace_id)) {
      roots.push(wsNode);
    }
  });

  return roots;
}

export async function updateWorkspace(id: string, formData: any) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return { error: "Unauthenticated" };

    // Check if user has global UPDATE permissions via IAM/RBAC or Super Admin
    const canUpdateGlobal = await checkServerPermission(supabase, userId, "WORKSPACES_UPDATE") ||
      await checkServerPermission(supabase, userId, "SUPER_ADMIN") ||
      await checkServerPermission(supabase, userId, "WORKSPACES_MANAGE");

    let canUpdate = canUpdateGlobal;

    // If no global permissions, check if they are the owner or manager of the workspace
    if (!canUpdate) {
      const { data: ws } = await supabaseAdmin.from("workspaces").select("workspace_owner_id").eq("id", id).maybeSingle();
      if (ws && ws.workspace_owner_id === userId) {
        canUpdate = true;
      } else {
        const { data: member } = await supabaseAdmin
          .from("workspace_members")
          .select("role")
          .eq("workspace_id", id)
          .eq("user_id", userId)
          .eq("is_deleted", false)
          .maybeSingle();
        if (member && (member.role === 'manager' || member.role === 'owner' || member.role === 'WORKSPACE_MANAGER' || member.role === 'WORKSPACE_OWNER')) {
          canUpdate = true;
        }
      }
    }

    if (!canUpdate) {
      await logActivityEvent('WORKSPACE', id, 'UNAUTHORIZED_WORKSPACE_ACTION', null, { action_attempted: 'UPDATE_WORKSPACE' }, userId);
      return { error: "Unauthorized: Missing WORKSPACES_UPDATE capability or owner/manager access." };
    }

    const { data: oldWs } = await supabaseAdmin
      .from("workspaces")
      .select(
        "workspace_name, parent_workspace_id, start_date, end_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count"
      )
      .eq("id", id)
      .single();

    let finalUpdateName = formData.name ? formData.name.trim() : formData.name;
    const effectiveParentId = (formData.parent_workspace_id !== undefined)
      ? ((formData.parent_workspace_id && formData.parent_workspace_id.trim()) ? formData.parent_workspace_id : null)
      : oldWs?.parent_workspace_id;

    if (finalUpdateName && effectiveParentId) {
      const { data: parentWs } = await supabaseAdmin
        .from("workspaces")
        .select("workspace_name")
        .eq("id", effectiveParentId)
        .maybeSingle();

      if (parentWs?.workspace_name) {
        finalUpdateName = formatHierarchicalWorkspaceName(finalUpdateName, parentWs.workspace_name);
      }
    }

    const updatePayload: Record<string, any> = {
      workspace_name: finalUpdateName,
      description: formData.description,
      company_id: (formData.company_id && formData.company_id.trim()) ? formData.company_id : null,
      start_date: formData.start_date !== undefined ? (toISTDateString(formData.start_date) || null) : undefined,
      end_date: formData.end_date !== undefined ? (toISTDateString(formData.end_date) || null) : undefined,
      parent_workspace_id: (formData.parent_workspace_id !== undefined)
        ? ((formData.parent_workspace_id && formData.parent_workspace_id.trim()) ? formData.parent_workspace_id : null)
        : undefined,
      ...(formData.visibility_settings !== undefined && { visibility_settings: formData.visibility_settings }),
    };

    let wsDateExtAudit: {
      oldSnapshot: Record<string, any>;
      newSnapshot: Record<string, any>;
    } | null = null;

    if (formData.dateExtension?.enabled) {
      const ext = computeDateExtensionPayload({
        todayStr: todayIST(),
        newExtendedEndDate: formData.dateExtension.extendedEndDate,
        currentStartDate: toISTDateString(oldWs?.start_date),
        currentEndDate: toISTDateString(oldWs?.end_date),
        existingOriginalStart: toISTDateString(oldWs?.original_start_date),
        existingOriginalEnd: toISTDateString(oldWs?.original_end_date),
        existingExtensionCount: oldWs?.extension_count,
      });
      if ("error" in ext) {
        return { error: ext.error };
      }
      const nowIso = new Date().toISOString();
      // Keep original start date intact; update active end_date so reports/SLA reflect extended target
      updatePayload.start_date = oldWs?.start_date ? toISTDateString(oldWs.start_date) : undefined;
      updatePayload.end_date = ext.extended_end_date;
      updatePayload.original_start_date = ext.original_start_date;
      updatePayload.original_end_date = ext.original_end_date;
      updatePayload.extended_start_date = ext.extended_start_date;
      updatePayload.extended_end_date = ext.extended_end_date;
      updatePayload.extended_days = ext.extended_days;
      updatePayload.extension_count = ext.extension_count;
      updatePayload.last_extended_at = nowIso;
      updatePayload.last_extended_by = userId;

      const { data: actorRow } = await supabaseAdmin
        .from("user_master")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle();

      wsDateExtAudit = {
        oldSnapshot: {
          start_date: toISTDateString(oldWs?.start_date),
          end_date: toISTDateString(oldWs?.end_date),
          original_start_date: ext.original_start_date,
          original_end_date: ext.original_end_date,
        },
        newSnapshot: {
          from_end_date: toISTDateString(oldWs?.end_date) || ext.original_end_date,
          to_end_date: ext.extended_end_date,
          extended_start_date: ext.extended_start_date,
          original_start_date: ext.original_start_date,
          original_end_date: ext.original_end_date,
          added_days: ext.added_days,
          extended_days: ext.extended_days,
          extension_count: ext.extension_count,
          changed_by_name: actorRow?.full_name || "User",
          reason: formData.dateExtension.reason?.trim() || null,
        },
      };
    } else {
      const oldStart = toISTDateString(oldWs?.start_date) || "";
      const oldEnd = toISTDateString(oldWs?.end_date) || "";
      const isExtended = Number(oldWs?.extension_count || 0) > 0;
      const nextStart = updatePayload.start_date !== undefined ? (toISTDateString(updatePayload.start_date) || "") : oldStart;
      const nextEnd = updatePayload.end_date !== undefined ? (toISTDateString(updatePayload.end_date) || "") : oldEnd;
      if ((isExtended || Boolean(oldStart)) && nextStart !== oldStart) {
        return { error: "Existing start date is locked. Use 'Extend end date' to update the schedule." };
      }
      if ((isExtended || Boolean(oldEnd)) && nextEnd !== oldEnd) {
        return { error: "Existing target end date is locked. Tick 'Extend end date' to extend the schedule." };
      }
      if (isExtended || Boolean(oldStart)) delete updatePayload.start_date;
      if (isExtended || Boolean(oldEnd)) delete updatePayload.end_date;
    }

    // Prevent cyclical assignments: Workspace cannot be its own parent
    if (updatePayload.parent_workspace_id === id) {
      return { error: "Validation Error: A workspace cannot be assigned as its own parent." };
    }

    // Phase W1: Full descendant validation to prevent cyclical hierarchy loops
    if (updatePayload.parent_workspace_id) {
      const { data: allWs } = await supabaseAdmin
        .from("workspaces")
        .select("id, parent_workspace_id")
        .eq("is_deleted", false);

      if (allWs) {
        let currentCheckId = updatePayload.parent_workspace_id;
        let depth = 0;
        let isCycle = false;

        while (currentCheckId && depth < 100) {
          if (currentCheckId === id) {
            isCycle = true;
            break;
          }
          const parentNode = allWs.find(w => w.id === currentCheckId);
          currentCheckId = parentNode ? parentNode.parent_workspace_id : null;
          depth++;
        }

        if (isCycle) {
          return { error: "Validation Error: Cyclical hierarchy detected. A workspace cannot be assigned as a child of its own descendant." };
        }
      }
    }

    // Validate removed members BEFORE mutating workspace fields or memberships
    let existingMembersForUpdate: any[] | null = null;
    let roleMap = new Map<string, string>();
    let idMap = new Map<string, string>();
    let ownerIdForUpdate: string | null = null;
    let assigneesArray: string[] = [];
    let removedUserIds: string[] = [];

    if (formData.assigneeIds !== undefined) {
      const [{ data: existingMembers }, { data: wsOwnerRow }] = await Promise.all([
        supabaseAdmin
          .from("workspace_members")
          .select("id, user_id, role, is_deleted")
          .eq("workspace_id", id),
        supabaseAdmin.from("workspaces").select("workspace_owner_id").eq("id", id).single()
      ]);

      existingMembersForUpdate = existingMembers || [];
      existingMembersForUpdate.forEach(m => {
        roleMap.set(m.user_id, m.role);
        idMap.set(m.user_id, m.id);
      });

      ownerIdForUpdate = wsOwnerRow?.workspace_owner_id || null;
      assigneesArray = Array.from(new Set(formData.assigneeIds)).filter(Boolean) as string[];
      if (ownerIdForUpdate && !assigneesArray.includes(ownerIdForUpdate)) {
        assigneesArray.push(ownerIdForUpdate);
      }

      const activeExistingUserIds = new Set(
        existingMembersForUpdate.filter(m => !m.is_deleted).map(m => m.user_id)
      );
      const preservedIds = new Set([
        ...activeExistingUserIds,
        ...(ownerIdForUpdate ? [ownerIdForUpdate] : []),
      ]);
      const newlyAddedUserIds = assigneesArray.filter(uid => !preservedIds.has(uid));
      if (newlyAddedUserIds.length > 0) {
        const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
        const modCheck = await assertUsersHaveModuleAccess("TASK_WORKFLOW", newlyAddedUserIds, {
          includeSuperAdmins: true,
          label: "Added workspace member(s)",
        });
        if (!modCheck.ok) {
          return { error: modCheck.error };
        }
        if (effectiveParentId) {
          const [{ data: parentWs }, { data: parentMembers }] = await Promise.all([
            supabaseAdmin
              .from("workspaces")
              .select("workspace_owner_id")
              .eq("id", effectiveParentId)
              .maybeSingle(),
            supabaseAdmin
              .from("workspace_members")
              .select("user_id")
              .eq("workspace_id", effectiveParentId)
              .eq("is_deleted", false),
          ]);
          const parentAllowedSet = new Set<string>(
            [parentWs?.workspace_owner_id, ...(parentMembers || []).map((m: any) => m.user_id)].filter(Boolean)
          );
          const outsideParent = newlyAddedUserIds.filter((uid) => !parentAllowedSet.has(uid));
          if (outsideParent.length > 0) {
            return { error: "Sub-workspace members must already be members of the parent workspace." };
          }
        }
      }

      removedUserIds = existingMembersForUpdate
        .filter(m => !m.is_deleted && !assigneesArray.includes(m.user_id))
        .map(m => m.user_id);

      if (removedUserIds.length > 0) {
        const { checkWorkspaceUserDependencies } = await import("@/lib/actions/dependencies");
        const depResults = await checkWorkspaceUserDependencies(id, removedUserIds);
        for (const rUid of removedUserIds) {
          const res = depResults[rUid];
          if (res && res.type === 'executive') {
            return {
              error: `Cannot remove member: User is an active Primary Assignee or Executor on ${res.blockingItems.length} task(s). Please reassign their tasks first.`
            };
          }
        }
      }
    }

    const { data, error } = await supabaseAdmin
      .from("workspaces")
      .update(updatePayload)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("[Workspaces] Error updating workspace:", error);
      if (error.code === 'PGRST116' || error.message.includes('JSON object')) {
        return { error: "Unauthorized: You do not have permission to modify this workspace." };
      }
      return { error: error.message };
    }

    // Audit Log for title change
    if (oldWs && formData.name && oldWs.workspace_name !== formData.name) {
      await supabaseAdmin.from('activity_events').insert({
        module_type: 'WORKSPACE',
        record_id: id,
        event_type: 'TITLE',
        old_value: { title: oldWs.workspace_name },
        new_value: { title: formData.name },
        performed_by: userId
      });
    }

    if (wsDateExtAudit) {
      await supabaseAdmin.from('activity_events').insert({
        module_type: 'WORKSPACE',
        record_id: id,
        event_type: 'DATE_EXTENDED',
        old_value: wsDateExtAudit.oldSnapshot,
        new_value: wsDateExtAudit.newSnapshot,
        performed_by: userId
      });
    }

    // Update assignees and teams if provided
    if (formData.assigneeIds !== undefined) {
      const existingMembers = existingMembersForUpdate || [];
      const ownerId = ownerIdForUpdate;

      const usersToDelete = existingMembers.filter(m => !assigneesArray.includes(m.user_id)).map(m => m.id);
      if (usersToDelete.length > 0) {
        await supabaseAdmin.from("workspace_members").delete().in("id", usersToDelete);
      }

      // Also clean up any previously soft-deleted members for this workspace to fix the bug
      await supabaseAdmin.from("workspace_members").delete().eq("workspace_id", id).eq("is_deleted", true);

      // CASCADE REMOVAL: Automatically remove removed workspace members from all tasks/subtasks across workspace and descendants
      if (removedUserIds.length > 0) {
        try {
          let targetWorkspaceIds = [id];
          try {
            const descendants = await HierarchyManager.getDescendants('WORKSPACE', id);
            if (descendants && descendants.length > 0) {
              targetWorkspaceIds = Array.from(new Set([id, ...descendants]));
            }
          } catch (hErr) {
            console.warn("[updateWorkspace] Hierarchy resolution fallback:", hErr);
          }

          const descendantWsIds = targetWorkspaceIds.filter((wid) => wid !== id);
          if (descendantWsIds.length > 0) {
            await supabaseAdmin
              .from("workspace_members")
              .delete()
              .in("workspace_id", descendantWsIds)
              .in("user_id", removedUserIds);
          }

          const { data: wsTasks } = await supabaseAdmin
            .from("tasks")
            .select("id")
            .in("workspace_id", targetWorkspaceIds);

          const wsTaskIds = wsTasks?.map(t => t.id) || [];
          if (wsTaskIds.length > 0) {
            await Promise.all([
              supabaseAdmin
                .from("task_participants")
                .delete()
                .in("task_id", wsTaskIds)
                .in("user_id", removedUserIds),
              supabaseAdmin
                .from("task_watchers")
                .delete()
                .in("task_id", wsTaskIds)
                .in("user_id", removedUserIds),
            ]);
          }
        } catch (cascadeErr) {
          console.warn("[updateWorkspace] Cascade task participant cleanup warning:", cascadeErr);
        }
      }

      for (const uid of assigneesArray) {
        const existingRole = roleMap.get(uid);
        const role = existingRole ? existingRole : (uid === ownerId ? 'manager' : 'member');
        const recordId = idMap.get(uid);

        if (recordId) {
          await supabaseAdmin.from("workspace_members").update({ is_deleted: false, role }).eq("id", recordId);
        } else {
          await supabaseAdmin.from("workspace_members").insert({ workspace_id: id, user_id: uid, role, is_deleted: false });
        }
      }

      const existingMembersForNotif = existingMembersForUpdate || [];
      const newAssignees = assigneesArray.filter(uid => !existingMembersForNotif.some((m: any) => m.user_id === uid && !m.is_deleted));

      for (const assigneeId of newAssignees) {
        if (assigneeId === userId) continue; // Skip the updater

        const isSub = !!formData.parent_workspace_id;
        const title = isSub ? "Workspace Assignment Updated" : "Workspace Assignment Updated";
        const message = `You have been added/re-assigned to the workspace: "${data.workspace_name}".`;

        await dispatchNotification(
          assigneeId,
          title,
          message,
          `/workspaces`,
          'WORKSPACE',
          'UPDATED',
          {
            workspace_name: data.workspace_name,
            workspace_code: data.workspace_code,
            type: isSub ? 'Sub-Workspace' : 'Workspace',
            _disableEmail: true
          }
        );

        queueBusinessEvent("Workspace", "Assigned", {
          entity_id: data.id,
          triggering_user_id: userId,
          assigned_to: assigneeId,
          workspace_owner_id: data.workspace_owner_id || userId,
          workspace_name: data.workspace_name,
          workspace_code: data.workspace_code,
          description: data.description,
          start_date: data.start_date,
          end_date: data.end_date,
          due_date: data.end_date,
          status_id: data.status_id,
          company_id: data.company_id,
          parent_workspace_id: data.parent_workspace_id,
          type: isSub ? 'Sub-Workspace' : 'Workspace',
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/workspaces`
        }).catch(e => console.error("[updateWorkspace] Workspace Assigned queue push failed", e));
      }

      // Queue Workspace Updated event
      queueBusinessEvent("Workspace", "Updated", {
        entity_id: data.id,
        triggering_user_id: userId,
        workspace_owner_id: data.workspace_owner_id || userId,
        workspace_name: data.workspace_name,
        workspace_code: data.workspace_code,
        description: data.description,
        start_date: data.start_date,
        end_date: data.end_date,
        due_date: data.end_date,
        status_id: data.status_id,
        company_id: data.company_id,
        parent_workspace_id: data.parent_workspace_id,
        type: !!formData.parent_workspace_id ? 'Sub-Workspace' : 'Workspace',
        link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/workspaces`
      }).catch(e => console.error("[updateWorkspace] Workspace Updated queue push failed", e));
    }

    revalidatePath("/workspaces");

    const { data: latestMembers } = await supabaseAdmin
      .from("workspace_members")
      .select("user_id, role, user:user_master(id, full_name, user_code, email, profile_photo, is_active)")
      .eq("workspace_id", id)
      .eq("is_deleted", false);

    // Map to frontend expected shape with authoritative members
    return {
      ...data,
      name: data.workspace_name,
      code: data.workspace_code,
      members: (latestMembers || []).map((m: any) => ({
        user_id: m.user_id,
        id: m.user_id,
        role: m.role || 'member',
        ...(Array.isArray(m.user) ? m.user[0] : m.user)
      }))
    };
  } catch (err: any) {
    console.error("[updateWorkspace] Error:", err?.message || String(err));
    return { error: err?.message || "Failed to update workspace" };
  }
}

export async function deleteWorkspace(id: string) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      throw new Error("Unauthorized");
    }
    const userId = user.id;

    const { data: ws } = await supabaseAdmin.from("workspaces").select("workspace_owner_id").eq("id", id).single();

    // Check if user has global DELETE permissions via IAM/RBAC
    const canDeleteGlobal = await checkServerPermission(supabase, userId, "WORKSPACES_DELETE");
    const isOwner = ws && ws.workspace_owner_id === userId;

    if (!canDeleteGlobal && !isOwner) {
      await logActivityEvent('WORKSPACE', id, 'UNAUTHORIZED_WORKSPACE_ACTION', null, { action_attempted: 'DELETE_WORKSPACE' }, userId);
      return { error: "Unauthorized: Missing WORKSPACES_DELETE capability or owner access." };
    }

    const { success, batchId } = await LifecycleManager.moveToTrash('WORKSPACE', id, userId, "User requested workspace deletion");

    if (!success) {
      return { error: "Failed to move workspace to trash" };
    }

    revalidatePath("/workspaces");
    return { success: true, batchId };
  } catch (err: any) {
    console.error("[Workspaces] Delete error:", err);
    return { error: err.message };
  }
}

export async function fetchWorkspaceDirectMembers(workspaceId: string): Promise<any[]> {
  if (!workspaceId) return [];
  const callerId = await requireUserId();
  const { canAccessWorkspace } = await import("@/lib/permissions");
  if (!(await canAccessWorkspace(callerId, workspaceId))) {
    throw new Error("Forbidden: You do not have access to this workspace.");
  }

  const [{ data: ws }, { data: members, error }, taskModuleUsers] = await Promise.all([
    supabaseAdmin
      .from("workspaces")
      .select("workspace_owner_id")
      .eq("id", workspaceId)
      .maybeSingle(),
    supabaseAdmin
      .from("workspace_members")
      .select("user_id, role")
      .eq("workspace_id", workspaceId)
      .eq("is_deleted", false),
    import("@/lib/permissions/module-users").then((m) =>
      m.getModuleScopedUsers("TASK_WORKFLOW", { includeSuperAdmins: true })
    ),
  ]);

  if (error) console.error("[Workspaces] Error fetching direct members:", error);

  const taskModuleSet = new Set(taskModuleUsers.map((u) => u.id));
  const userIdsSet = new Set<string>();
  const roleMap = new Map<string, string>();
  (members || []).forEach(m => {
    if (!taskModuleSet.has(m.user_id)) return;
    userIdsSet.add(m.user_id);
    roleMap.set(m.user_id, m.role || 'MEMBER');
  });
  if (ws?.workspace_owner_id && taskModuleSet.has(ws.workspace_owner_id)) {
    userIdsSet.add(ws.workspace_owner_id);
    if (!roleMap.has(ws.workspace_owner_id)) {
      roleMap.set(ws.workspace_owner_id, 'owner');
    }
  }

  const userIds = Array.from(userIdsSet);
  if (userIds.length === 0) return [];

  const { data: users } = await supabaseAdmin
    .from("user_master")
    .select("id, full_name, user_code, email, is_active, department:departments(name)")
    .in("id", userIds)
    .eq("is_deleted", false)
    .eq("is_active", true)
    .order("full_name", { ascending: true });

  return (users || []).map((u: any) => {
    const deptObj = Array.isArray(u.department) ? u.department[0] : u.department;
    return {
      id: u.id,
      full_name: u.full_name,
      user_code: u.user_code,
      email: u.email,
      is_active: u.is_active,
      department: deptObj?.name || null,
      workspace_role: roleMap.get(u.id) || 'MEMBER',
    };
  });
}

/**
 * Returns ONLY the direct active TASK_WORKFLOW members of `workspaceId` (including its owner).
 * Strict top-down hierarchy: NEVER unions parent or ancestor workspace members upward.
 */
export async function fetchWorkspaceStakeholders(workspaceId: string): Promise<any[]> {
  return fetchWorkspaceDirectMembers(workspaceId);
}

export async function fetchTasksByWorkspace(workspaceId: string, includeDescendants: boolean = false) {
  const tId = Math.random().toString(36).substr(2, 5);
  console.time(`[PROFILER] fetchTasksByWorkspace_TOTAL_${tId}`);
  try {
    const cookieStore = await cookies();
    const supabaseClient = createClient(cookieStore);

    const { data: userData } = await supabaseClient.auth.getUser();
    if (!userData.user) return [];

    const canManageAll = await hasPermission(userData.user.id, "WORKSPACES_MANAGE");
    const supabase = canManageAll ? supabaseAdmin : supabaseClient;

    // Get Hierarchy
    let targetWorkspaceIds = [workspaceId];
    if (includeDescendants) {
      console.log(`[PROFILER] Hierarchy_CTE_Start_${tId}`);
      console.time(`[PROFILER] Hierarchy_CTE_Duration_${tId}`);
      targetWorkspaceIds = await HierarchyManager.getDescendants('WORKSPACE', workspaceId);
      console.timeEnd(`[PROFILER] Hierarchy_CTE_Duration_${tId}`);
      console.log(`[PROFILER] Hierarchy_CTE_End_${tId}`);
    }

    let query = supabase
      .from("tasks")
      .select(`
        id, subject, task_code, created_at, updated_at, start_date, end_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by, status_id, priority_id, workspace_id, created_by, assigned_to, parent_task_id, is_deleted, custom_fields,
        title:subject,
        status:status_master(name:status_name, code:status_code, status_color, is_closed, is_terminal, is_default, is_reopen, status_category),
        priority:priority_master(name:priority_name, code:priority_code, priority_color),
        department:departments(id, name),
        participants:task_participants(user_id, participation_role),
        workspace:workspaces(id, name:workspace_name, code:workspace_code, parent_workspace_id)
      `)
      .in("workspace_id", targetWorkspaceIds)
      .eq("is_deleted", false);

    if (!canManageAll) {
      const visibleWorkspaces = await getVisibleWorkspaces(userData.user.id);
      const visibleWsIds = new Set<string>(visibleWorkspaces.map((w: any) => w.id));

      const allowedWsIds = targetWorkspaceIds.filter(id => visibleWsIds.has(id));
      if (allowedWsIds.length === 0) {
        return [];
      }

      query = query.in("workspace_id", allowedWsIds);
      const enrollContext = await getUserTaskEnrollmentContext(userData.user.id);
      query = query.or(buildTaskEnrollmentFilter(enrollContext));
    }

    const { data: workspaceTasks, error: tasksError } = await query
      .order("created_at", { ascending: false })
      .limit(300);

    if (tasksError) {
      console.error("[Workspaces] Error fetching tasks by workspace:", tasksError);
      return [];
    }

    if (workspaceTasks && workspaceTasks.length > 0) {
      const { data: allWsRows } = await supabaseAdmin
        .from("workspaces")
        .select("id, name:workspace_name, code:workspace_code, parent_workspace_id")
        .eq("is_deleted", false);
      const wsTree = buildWorkspaceTreeIndex(allWsRows || []);

      const userIds = new Set<string>();
      workspaceTasks.forEach((t: any) => {
        if (t.created_by) userIds.add(t.created_by);
        if (t.assigned_to) userIds.add(t.assigned_to);
        if (t.last_extended_by) userIds.add(t.last_extended_by);
        if (t.participants) t.participants.forEach((p: any) => userIds.add(p.user_id));
      });
      let userMap: Record<string, any> = {};
      if (userIds.size > 0) {
        const { data: usersData } = await supabaseAdmin.from("user_master").select("id, full_name, profile_photo, manager_id, is_active, is_deleted").in("id", Array.from(userIds));
        if (usersData) usersData.forEach((u: any) => userMap[u.id] = u);
      }

      const taskIds = workspaceTasks.map((t: any) => t.id);
      const taskIdChunks: string[][] = [];
      for (let i = 0; i < taskIds.length; i += 100) {
        taskIdChunks.push(taskIds.slice(i, i + 100));
      }

      const checklistMap: Record<string, any[]> = {};
      const attachmentCountMap: Record<string, number> = {};
      const commentCountMap: Record<string, number> = {};

      await Promise.all(taskIdChunks.map(async (chunk) => {
        const [checklistsData, attachmentsData, commentsData] = await Promise.all([
          supabaseAdmin.from("task_checklists").select("task_id, is_completed").in("task_id", chunk),
          supabaseAdmin.from("task_attachments").select("task_id").in("task_id", chunk),
          supabaseAdmin.from("task_comments").select("task_id").in("task_id", chunk)
        ]);

        if (checklistsData.data) {
          checklistsData.data.forEach((c: any) => {
            if (!checklistMap[c.task_id]) checklistMap[c.task_id] = [];
            checklistMap[c.task_id].push(c);
          });
        }
        if (attachmentsData.data) {
          attachmentsData.data.forEach((a: any) => {
            attachmentCountMap[a.task_id] = (attachmentCountMap[a.task_id] || 0) + 1;
          });
        }
        if (commentsData.data) {
          commentsData.data.forEach((c: any) => {
            commentCountMap[c.task_id] = (commentCountMap[c.task_id] || 0) + 1;
          });
        }
      }));

      workspaceTasks.forEach((t: any) => {
        applyFullTaskWorkspaceHierarchy(t, wsTree);

        t.assignees = []; // Implicitly workspace members

        t.checklists = checklistMap[t.id] || [];
        t.attachmentCount = attachmentCountMap[t.id] || 0;
        t.commentCount = commentCountMap[t.id] || 0;

        t.creator = userMap[t.created_by] || null;
        t.assignee = userMap[t.assigned_to] || null;
        t.last_extended_by_name = t.last_extended_by ? (userMap[t.last_extended_by]?.full_name || null) : null;

        // Map Participants
        t.executors = [];
        t.reviewers = [];
        t.watchers = [];
        if (t.participants) {
          t.participants.forEach((p: any) => {
            const u = userMap[p.user_id];
            if (p.participation_role === "EXECUTOR" && u) t.executors.push(u);
            if ((p.participation_role === "REVIEWER" || p.participation_role === "WATCHER") && u) {
              t.reviewers.push(u);
              t.watchers.push(u);
            }
          });
        }

        // Calculate progress percentage
        if (t.status?.code === "CLOSED" || t.status?.code === "RESOLVED" || t.status?.code === "DONE") {
          t.progress_percentage = 100;
        } else if (t.checklists && t.checklists.length > 0) {
          const completed = t.checklists.filter((c: any) => c.is_completed).length;
          t.progress_percentage = Math.round((completed / t.checklists.length) * 100);
        } else {
          // Fallback: Use status to infer progress if no checklists exist
          if (t.status?.code === "IN_PROGRESS" || t.status?.code === "WIP") {
            t.progress_percentage = 50;
          } else if (t.status?.code === "REVIEW" || t.status?.code === "TESTING") {
            t.progress_percentage = 80;
          } else {
            t.progress_percentage = 0;
          }
        }
      });
    }

    // Also fetch parent tasks for sub-tasks
    const subTasks = workspaceTasks?.filter(t => t.parent_task_id) || [];
    if (subTasks.length > 0) {
      const parentIds = Array.from(new Set(subTasks.map(t => t.parent_task_id)));
      const { data: parentTasks } = await supabaseAdmin.from("tasks").select("id, subject, task_code").in("id", parentIds);
      if (parentTasks) {
        const taskMap = new Map(parentTasks.map(t => [t.id, { id: t.id, title: t.subject, code: t.task_code }]));
        workspaceTasks?.forEach(t => {
          if (t.parent_task_id && taskMap.has(t.parent_task_id)) {
            (t as any).parent_task = taskMap.get(t.parent_task_id);
          }
        });
      }
    }

    return workspaceTasks || [];
  } finally {
    console.timeEnd(`[PROFILER] fetchTasksByWorkspace_TOTAL_${tId}`);
  }
}


export async function fetchAllTasks(timings?: Record<string, number>) {
  const t0 = Date.now();
  const mark = (k: string) => { if (timings) timings[k] = Date.now() - t0; };
  const cookieStore = await cookies();
  const supabaseClient = createClient(cookieStore);

  // Get current user (cached per request to avoid duplicate auth network calls)
  const { user } = await getCachedUser();
  if (!user) return [];
  mark("auth");

  const canManageAll = await hasPermission(user.id, "WORKSPACES_MANAGE");
  const supabase = canManageAll ? supabaseAdmin : supabaseClient;
  mark("perm");

  let query = supabase
    .from("tasks")
    .select(`
      id, subject, task_code, created_at, updated_at, start_date, end_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by, status_id, priority_id, workspace_id, created_by, assigned_to, parent_task_id, is_deleted, custom_fields,
      title:subject,
      status:status_master(name:status_name, code:status_code, status_color, is_closed, is_terminal, status_category),
      priority:priority_master(name:priority_name, code:priority_code, priority_color),
      department:departments(id, name),
      participants:task_participants(user_id, participation_role),
      workspace:workspaces(id, name:workspace_name, code:workspace_code, parent_workspace_id)
    `)
    .eq("is_deleted", false);

  // Workspace visibility only narrows the list for people who cannot manage all workspaces,
  // so admins skip that lookup. Large participant lists are chunked so HTTP headers never overflow.
  let allTasks: any[] | null = null;
  let tasksError: any = null;
  if (!canManageAll) {
    const [visibleWorkspaces, enrollContext] = await Promise.all([
      getVisibleWorkspaces(user.id),
      getUserTaskEnrollmentContext(user.id),
    ]);
    const visibleWsIds = visibleWorkspaces.map((w: any) => w.id);
    // A user with NO visible workspaces has 0 workspace tasks
    if (visibleWsIds.length === 0) return [];
    const filters = buildTaskEnrollmentFilterChunks(enrollContext);
    mark("scope");
    const taskSelect = `
      id, subject, task_code, created_at, updated_at, start_date, end_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by, status_id, priority_id, workspace_id, created_by, assigned_to, owner_id, parent_task_id, is_deleted, custom_fields,
      title:subject,
      status:status_master(name:status_name, code:status_code, status_color, is_closed, is_terminal, status_category),
      priority:priority_master(name:priority_name, code:priority_code, priority_color),
      department:departments(id, name),
      participants:task_participants(user_id, participation_role),
      workspace:workspaces(id, name:workspace_name, code:workspace_code, parent_workspace_id)
    `;
    const chunkResults = await Promise.all(
      filters.map((f) =>
        supabase
          .from("tasks")
          .select(taskSelect)
          .eq("is_deleted", false)
          .in("workspace_id", visibleWsIds)
          .or(f)
          .order("created_at", { ascending: false })
          .limit(2000)
      )
    );
    const firstErr = chunkResults.find((r) => r.error)?.error || null;
    if (firstErr) {
      tasksError = firstErr;
    } else {
      allTasks = mergeUniqueTasks(chunkResults.map((r) => r.data || []), 2000);
    }
  } else {
    const res = await query.order("created_at", { ascending: false }).limit(2000);
    allTasks = res.data;
    tasksError = res.error;
  }
  mark("tasks");

  if (tasksError) {
    console.error("[Workspaces] Error fetching all tasks:", tasksError);
    return [];
  }

  if (allTasks && allTasks.length > 0) {
    const userIds = new Set<string>();
    allTasks.forEach((t: any) => {
      if (t.created_by) userIds.add(t.created_by);
      if (t.assigned_to) userIds.add(t.assigned_to);
      if (t.last_extended_by) userIds.add(t.last_extended_by);
      if (t.participants) t.participants.forEach((p: any) => userIds.add(p.user_id));
    });

    const taskIds = allTasks.map((t: any) => t.id);
    const userIdArr = Array.from(userIds);
    const USER_CHUNK = 150;
    const userParts: string[][] = [];
    for (let i = 0; i < userIdArr.length; i += USER_CHUNK) userParts.push(userIdArr.slice(i, i + USER_CHUNK));

    // Single SQL RPC aggregates checklists, attachments, comments, escalations & extensions in 1 round trip
    const [pWsRes, usersResults, countsRes] = await Promise.all([
      supabaseAdmin.from("workspaces").select("id, name:workspace_name, code:workspace_code, parent_workspace_id").eq("is_deleted", false),
      userParts.length > 0
        ? Promise.all(
            userParts.map((ids) =>
              supabaseAdmin
                .from("user_master")
                .select("id, full_name, profile_photo, manager_id, is_active, is_deleted")
                .in("id", ids)
            )
          )
        : Promise.resolve([] as any[]),
      supabaseAdmin.rpc("get_workspace_tasks_counts", { p_task_ids: taskIds }),
    ]);
    mark("details");

    const parentWorkspaces: any[] = (pWsRes as any).data || [];
    const wsTree = buildWorkspaceTreeIndex(parentWorkspaces);
    const userMap: Record<string, any> = {};
    (usersResults as any[]).forEach((r: any) => {
      (r?.data || []).forEach((u: any) => { userMap[u.id] = u; });
    });

    const checklistMap: Record<string, any[]> = {};
    const attachmentCountMap: Record<string, number> = {};
    const commentCountMap: Record<string, number> = {};
    const activeEscalationsMap: Record<string, number> = {};
    const pendingExtMap: Record<string, number> = {};

    if (!countsRes.error && Array.isArray(countsRes.data)) {
      countsRes.data.forEach((row: any) => {
        const tid = row.task_id;
        const clTotal = Number(row.checklists_total || 0);
        const clDone = Number(row.checklists_completed || 0);
        if (clTotal > 0) {
          checklistMap[tid] = Array.from({ length: clTotal }, (_, idx) => ({ is_completed: idx < clDone }));
        }
        attachmentCountMap[tid] = Number(row.attachments_count || 0);
        commentCountMap[tid] = Number(row.comments_count || 0);
        activeEscalationsMap[tid] = Number(row.active_escalations_count || 0);
        pendingExtMap[tid] = Number(row.pending_ext_count || 0);
      });
    } else if (countsRes.error) {
      console.error("[Workspaces] get_workspace_tasks_counts RPC error:", countsRes.error);
    }

    const parentTaskMap: Record<string, { id: string; title: string; code: string }> = {};
    allTasks.forEach((t: any) => {
      parentTaskMap[t.id] = { id: t.id, title: t.title || t.subject, code: t.task_code || "" };
    });
    const missingParentIds = Array.from(
      new Set(
        allTasks
          .map((t: any) => t.parent_task_id)
          .filter((pid: any) => Boolean(pid) && !parentTaskMap[pid])
      )
    );
    if (missingParentIds.length > 0) {
      const { data: missingParents } = await supabaseAdmin
        .from("tasks")
        .select("id, subject, task_code")
        .in("id", missingParentIds);
      (missingParents || []).forEach((p: any) => {
        parentTaskMap[p.id] = { id: p.id, title: p.subject, code: p.task_code || "" };
      });
    }

    allTasks.forEach((t: any) => {
      applyFullTaskWorkspaceHierarchy(t, wsTree);

      t.assignees = []; // Implicitly workspace members

      t.checklists = checklistMap[t.id] || [];
      t.attachmentCount = attachmentCountMap[t.id] || 0;
      t.commentCount = commentCountMap[t.id] || 0;
      t.active_escalations_count = activeEscalationsMap[t.id] || 0;
      t.pending_extensions_count = pendingExtMap[t.id] || 0;
      if (t.parent_task_id && parentTaskMap[t.parent_task_id]) {
        t.parent_task = parentTaskMap[t.parent_task_id];
      }

      t.creator = userMap[t.created_by] || null;
      t.assignee = userMap[t.assigned_to] || null;
      t.last_extended_by_name = t.last_extended_by ? (userMap[t.last_extended_by]?.full_name || null) : null;

      // Map Participants
      t.executors = [];
      t.reviewers = [];
      t.watchers = [];
      if (t.participants) {
        t.participants.forEach((p: any) => {
          const u = userMap[p.user_id];
          if (p.participation_role === "EXECUTOR" && u) t.executors.push(u);
          if ((p.participation_role === "REVIEWER" || p.participation_role === "WATCHER") && u) {
            t.reviewers.push(u);
            t.watchers.push(u);
          }
        });
      }

      // Calculate progress percentage
      if (t.status?.code === "CLOSED" || t.status?.code === "RESOLVED" || t.status?.code === "DONE") {
        t.progress_percentage = 100;
      } else if (t.checklists && t.checklists.length > 0) {
        const completed = t.checklists.filter((c: any) => c.is_completed).length;
        t.progress_percentage = Math.round((completed / t.checklists.length) * 100);
      } else {
        // Fallback: Use status to infer progress if no checklists exist
        if (t.status?.code === "IN_PROGRESS" || t.status?.code === "WIP") {
          t.progress_percentage = 50;
        } else if (t.status?.code === "REVIEW" || t.status?.code === "TESTING") {
          t.progress_percentage = 80;
        } else {
          t.progress_percentage = 0;
        }
      }
    });
  }

  return allTasks || [];
}


export async function toggleChecklistItem(itemId: string, completed: boolean) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) throw new Error("Unauthenticated");

  const { data: item } = await supabaseAdmin
    .from("task_checklists")
    .select("task_id")
    .eq("id", itemId)
    .maybeSingle();
  if (!item) throw new Error("Checklist item not found");

  const { canAccessTask } = await import("@/lib/permissions");
  if (!(await canAccessTask(userId, item.task_id))) {
    throw new Error("Unauthorized: You do not have access to this task.");
  }

  const { data, error } = await supabaseAdmin
    .from("task_checklists")
    .update({
      is_completed: completed
    })
    .eq("id", itemId)
    .select()
    .single();

  if (error) throw new Error("Failed to update checklist item");

  if (data) {
    await supabaseAdmin.from('task_activity_logs').insert([{
      task_id: data.task_id,
      actor_id: userId,
      action: 'CHECKLIST_UPDATE',
      new_state: { label: data.label, is_completed: completed }
    }]);
  }
}

export async function updateTaskProgress(taskId: string, progress: number) {
  const cookieStore = await cookies();
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated. Please log in.");

  const { data: task, error: fetchErr } = await supabaseAdmin
    .from("tasks")
    .select("custom_fields, assigned_to, created_by, workspace_id")
    .eq("id", taskId)
    .single();

  if (fetchErr || !task) throw new Error("Task not found");

  const { hasPermission, canManageWorkspace } = await import("@/lib/permissions");
  const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
  const isAssigned = task.assigned_to === user.id || task.created_by === user.id;

  if (!isSuper && !isAssigned) {
    const canManage = await canManageWorkspace(user.id, task.workspace_id);
    if (!canManage) {
      const { count } = await supabaseAdmin
        .from("task_participants")
        .select("*", { count: "exact", head: true })
        .eq("task_id", taskId)
        .eq("user_id", user.id);
      if (!count || count === 0) {
        throw new Error("Unauthorized: Only task assignees, participants, or workspace managers can update task progress.");
      }
    }
  }

  const customFields = task?.custom_fields && typeof task.custom_fields === 'object' ? task.custom_fields : {};
  const { error } = await supabaseAdmin
    .from("tasks")
    .update({
      custom_fields: { ...customFields, progress_percentage: progress },
      updated_at: new Date().toISOString()
    })
    .eq("id", taskId);

  if (error) throw new Error("Failed to update task progress");
}

export async function fetchSidebarCounts() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  try {
    const { data, error } = await supabase.rpc('get_sidebar_counts');
    if (error) {
      console.warn(`[fetchSidebarCounts] Error:`, error);
      return { tickets: 0, workspaces: 0, requirements: 0, sla: 0, users: 0 };
    }
    return {
      tickets: data.tickets || 0,
      workspaces: data.workspaces || 0,
      requirements: data.requirements || 0,
      sla: data.sla || 0,
      users: data.users || 0
    };
  } catch (err) {
    console.error("Error fetching sidebar counts:", err);
    return { tickets: 0, workspaces: 0, requirements: 0, sla: 0, users: 0 };
  }
}

export async function fetchAssignableUsers() {
  await requireUserId();
  try {
    const { getModuleScopedUsers } = await import("@/lib/permissions/module-users");
    const scoped = await getModuleScopedUsers("TASK_WORKFLOW");
    return scoped.map((u) => ({
      id: u.id,
      full_name: u.full_name,
      user_code: u.user_code,
    }));
  } catch (error) {
    console.error("[fetchAssignableUsers] Error:", error);
    return [];
  }
}

export async function createSprint(workspaceId: string, formData: any) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated");

  const { canManageWorkspace } = await import("@/lib/permissions");
  if (!(await canManageWorkspace(user.id, workspaceId))) {
    throw new Error("Unauthorized: You do not have permission to create sprints in this workspace.");
  }

  const { data, error } = await supabaseAdmin.from("sprints").insert([{
    workspace_id: workspaceId,
    name: formData.name,
    goal: formData.goal,
    start_date: (formData.start_date && formData.start_date.trim()) ? formData.start_date : null,
    end_date: (formData.end_date && formData.end_date.trim()) ? formData.end_date : null,
    status: formData.status || 'PLANNING',
    created_by: user.id
  }]).select().single();

  if (error) throw error;
  return data;
}

export async function fetchSprints(workspaceId: string) {
  const userId = await requireUserId();
  const { canAccessWorkspace } = await import("@/lib/permissions");
  if (!workspaceId || !(await canAccessWorkspace(userId, workspaceId))) return [];

  const { data: allWs } = await supabaseAdmin.from("workspaces").select("id, parent_workspace_id").eq("is_deleted", false);
  if (!allWs) return [];

  const byId = new Map<string, any>(allWs.map((w: any) => [w.id, w]));
  const childrenOf = new Map<string, string[]>();
  for (const w of allWs) {
    if (!w.parent_workspace_id) continue;
    const list = childrenOf.get(w.parent_workspace_id) || [];
    list.push(w.id);
    childrenOf.set(w.parent_workspace_id, list);
  }

  // Find the root workspace (guard against cycles)
  let rootId = workspaceId;
  const seenUp = new Set<string>([rootId]);
  let current = byId.get(rootId);
  while (current?.parent_workspace_id && !seenUp.has(current.parent_workspace_id)) {
    rootId = current.parent_workspace_id;
    seenUp.add(rootId);
    current = byId.get(rootId);
  }

  // Collect all descendants of the root
  const hierarchyIds: string[] = [];
  const seen = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    hierarchyIds.push(id);
    stack.push(...(childrenOf.get(id) || []));
  }

  const { data, error } = await supabaseAdmin.from("sprints")
    .select("*")
    .in("workspace_id", hierarchyIds)
    .order("start_date", { ascending: true });
  if (error) {
    console.error("fetchSprintsHierarchy error:", error);
    throw new Error(`Failed to fetch sprints: ${error.message}`);
  }
  return data || [];
}

export async function updateSprint(id: string, formData: any) {
  const cookieStore = await cookies();
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated. Please log in.");

  const { data: sprint, error: sprintErr } = await supabaseAdmin.from("sprints").select("workspace_id").eq("id", id).maybeSingle();
  if (sprintErr || !sprint) throw new Error("Sprint not found");

  const { hasPermission, canManageWorkspace } = await import("@/lib/permissions");
  const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
  const canManage = isSuper || (await canManageWorkspace(user.id, sprint.workspace_id));
  if (!canManage) throw new Error("Unauthorized: You do not have permission to update sprints in this workspace.");

  const { data, error } = await supabaseAdmin.from("sprints")
    .update({
      name: formData.name,
      goal: formData.goal,
      start_date: formData.start_date !== undefined ? (toISTDateString(formData.start_date) || null) : undefined,
      end_date: formData.end_date !== undefined ? (toISTDateString(formData.end_date) || null) : undefined,
      status: formData.status,
      updated_at: new Date().toISOString()
    })
    .eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function createTaskTemplate(workspaceId: string, formData: any) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated");

  const { canManageWorkspace } = await import("@/lib/permissions");
  if (!(await canManageWorkspace(user.id, workspaceId))) {
    throw new Error("Unauthorized: You do not have permission to create templates in this workspace.");
  }

  const { data, error } = await supabaseAdmin.from("task_templates").insert([{
    workspace_id: workspaceId,
    template_name: formData.template_name,
    subject: formData.subject,
    description: formData.description,
    default_priority_id: (formData.default_priority_id && formData.default_priority_id.trim()) ? formData.default_priority_id : null,
    default_tags: formData.default_tags || [],
    created_by: user.id
  }]).select().single();

  if (error) throw error;
  return data;
}

export async function fetchTaskTemplates(workspaceId: string) {
  const userId = await requireUserId();
  // Validate before interpolating into the PostgREST filter string (prevents filter injection).
  if (!workspaceId || !UUID_RE.test(workspaceId)) return [];
  const { canAccessWorkspace } = await import("@/lib/permissions");
  if (!(await canAccessWorkspace(userId, workspaceId))) return [];

  const { data, error } = await supabaseAdmin.from("task_templates")
    .select("*")
    .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
    .order("template_name", { ascending: true });
  if (error) {
    console.error("fetchTaskTemplates error:", error);
    throw new Error(`Failed to fetch task templates: ${error.message}`);
  }
  return data || [];
}

export async function deleteTaskTemplate(id: string) {
  const cookieStore = await cookies();
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated. Please log in.");

  const { data: template, error: tmplErr } = await supabaseAdmin.from("task_templates").select("workspace_id, created_by").eq("id", id).maybeSingle();
  if (tmplErr || !template) throw new Error("Task template not found");

  const { hasPermission, canManageWorkspace } = await import("@/lib/permissions");
  const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
  const isOwner = template.created_by === user.id;
  const canManage = isSuper || isOwner || (template.workspace_id ? await canManageWorkspace(user.id, template.workspace_id) : false);
  if (!canManage) throw new Error("Unauthorized: You do not have permission to delete this task template.");

  const { error } = await supabaseAdmin.from("task_templates").delete().eq("id", id);
  if (error) throw error;
}
