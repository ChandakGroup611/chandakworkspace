"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserAccessScope } from "@/lib/auth/scope";
import { isOverdue } from "@/lib/utils/date-utils";

export async function fetchLiveDashboardMetrics() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { user } = await getCachedUser();
  if (!user) return { error: "Unauthenticated" };
  const userId = user.id;

  try {
    // Calculate complete enterprise hierarchical scope
    const scope = await getUserAccessScope(userId);
    const isSuperAdmin = scope.isSuperAdmin;
    const userIdsForScope = scope.subordinateUserIds; // self + all direct/indirect reports

    // Always fetch enrolled workspaces for personal dashboard
    let workspaceIds: string[] = [];
    let subWorkspaceIds: string[] = [];
    let participantTaskIds: string[] = [];
    // 1. Get workspaces where user is enrolled or created
    const { data: wsMembers } = await supabase
      .from("workspace_members")
      .select("workspace_id, workspaces!inner(id)")
      .eq("user_id", userId)
      .eq("is_deleted", false)
      .eq("workspaces.is_deleted", false);

    workspaceIds = wsMembers?.map(m => m.workspace_id) || [];

    const userScopeChunks: string[][] = [];
    for (let i = 0; i < userIdsForScope.length; i += 100) {
      userScopeChunks.push(userIdsForScope.slice(i, i + 100));
    }

    const wsCreatedResults = await Promise.all(
      userScopeChunks.map((uChunk) =>
        supabase
          .from("workspaces")
          .select("id")
          .in("created_by", uChunk)
          .eq("is_deleted", false)
          .limit(500)
      )
    );
    for (const { data: wsCreated } of wsCreatedResults) {
      if (wsCreated) {
        wsCreated.forEach(w => {
          if (!workspaceIds.includes(w.id)) workspaceIds.push(w.id);
        });
      }
    }

    // Get tasks where user is a participant (for scope & personal "Enrolled me" filter)
    const myEnrolledTaskIds = new Set<string>();
    const [{ data: myTaskParticipants }, partTaskResults] = await Promise.all([
      supabase
        .from("task_participants")
        .select("task_id, tasks!inner(id)")
        .eq("user_id", userId)
        .eq("tasks.is_deleted", false)
        .limit(1000),
      Promise.all(
        userScopeChunks.map((uChunk) =>
          supabase
            .from("task_participants")
            .select("task_id, tasks!inner(id)")
            .in("user_id", uChunk)
            .eq("tasks.is_deleted", false)
            .limit(1000)
        )
      ),
    ]);
    if (myTaskParticipants) {
      myTaskParticipants.forEach((p: any) => myEnrolledTaskIds.add(p.task_id));
    }

    const myEnrolledWsIds = new Set<string>(wsMembers?.map((m: any) => m.workspace_id) || []);

    for (const { data: taskParticipants } of partTaskResults) {
      if (taskParticipants) {
        taskParticipants.forEach(p => {
          if (!participantTaskIds.includes(p.task_id)) participantTaskIds.push(p.task_id);
        });
      }
    }

    // 2. Fetch scoped data
    let tasksPromise: any;
    if (isSuperAdmin) {
      tasksPromise = supabaseAdmin.from("tasks")
        .select(`id, task_code, created_at, updated_at, created_by, assigned_to, subject, status_id, status_master(status_name), priority_id, priority:priority_master(priority_name), end_date, parent_task_id, workspace_id`)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(5000)
        .then(res => ({ data: res.data || [], error: res.error }));
    } else {
      const createdPromise = supabaseAdmin.from("tasks").select(`id, task_code, created_at, updated_at, created_by, assigned_to, subject, status_id, status_master(status_name), priority_id, priority:priority_master(priority_name), end_date, parent_task_id, workspace_id`).in('created_by', userIdsForScope).eq("is_deleted", false).order("created_at", { ascending: false }).limit(1000);
      const assignedPromise = supabaseAdmin.from("tasks").select(`id, task_code, created_at, updated_at, created_by, assigned_to, subject, status_id, status_master(status_name), priority_id, priority:priority_master(priority_name), end_date, parent_task_id, workspace_id`).in('assigned_to', userIdsForScope).eq("is_deleted", false).order("created_at", { ascending: false }).limit(1000);

      const partTaskChunks: any[] = [];
      if (participantTaskIds.length > 0) {
        const CHUNK_SIZE = 150;
        for (let i = 0; i < participantTaskIds.length; i += CHUNK_SIZE) {
          const chunk = participantTaskIds.slice(i, i + CHUNK_SIZE);
          partTaskChunks.push(
            supabaseAdmin.from("tasks")
              .select(`id, task_code, created_at, updated_at, created_by, assigned_to, subject, status_id, status_master(status_name), priority_id, priority:priority_master(priority_name), end_date, parent_task_id, workspace_id`)
              .in('id', chunk)
              .eq("is_deleted", false)
              .then(res => res)
          );
        }
      }

      tasksPromise = Promise.all([
        createdPromise,
        assignedPromise,
        Promise.all(partTaskChunks)
      ]).then(([cRes, aRes, partResList]) => {
        if (cRes.error) return { data: null, error: cRes.error };
        if (aRes.error) return { data: null, error: aRes.error };

        const partTasksData: any[] = [];
        for (const r of partResList) {
          if (r.error) return { data: null, error: r.error };
          if (r.data) partTasksData.push(...r.data);
        }

        const merged = [...(cRes.data || []), ...(aRes.data || []), ...partTasksData];
        const unique = Array.from(new Map(merged.map(item => [item.id, item])).values());

        return { data: unique.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()), error: null };
      });
    }

    let subTasksPromise: any;
    if (isSuperAdmin) {
      subTasksPromise = supabaseAdmin.from("sub_tasks")
        .select(`id, created_at, updated_at, created_by, assigned_to, subject, status, task_id, tasks!inner(is_deleted)`)
        .eq("is_deleted", false)
        .eq("tasks.is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(5000)
        .then(res => ({ data: res.data || [], error: res.error }));
    } else {
      const createdSubPromise = supabaseAdmin.from("sub_tasks").select(`id, created_at, updated_at, created_by, assigned_to, subject, status, task_id, tasks!inner(is_deleted)`).in('created_by', userIdsForScope).eq("is_deleted", false).eq("tasks.is_deleted", false).order("created_at", { ascending: false }).limit(2000);
      const assignedSubPromise = supabaseAdmin.from("sub_tasks").select(`id, created_at, updated_at, created_by, assigned_to, subject, status, task_id, tasks!inner(is_deleted)`).in('assigned_to', userIdsForScope).eq("is_deleted", false).eq("tasks.is_deleted", false).order("created_at", { ascending: false }).limit(2000);

      subTasksPromise = Promise.all([createdSubPromise, assignedSubPromise]).then(([cRes, aRes]) => {
        if (cRes.error) return { data: null, error: cRes.error };
        if (aRes.error) return { data: null, error: aRes.error };
        const merged = [...(cRes.data || []), ...(aRes.data || [])];
        const unique = Array.from(new Map(merged.map(item => [item.id, item])).values());
        return { data: unique.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()), error: null };
      });
    }


    let ticketsPromise: any;
    if (isSuperAdmin) {
      ticketsPromise = supabaseAdmin.from("tickets")
        .select(`id, code, created_at, updated_at, creator_id, title, status_id, status_master(status_name), priority_id, priority:priority_master(priority_name), due_date, assignee_id`)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(5000)
        .then(res => ({ data: res.data || [], error: res.error }));
    } else {
      const createdTkPromise = supabaseAdmin.from("tickets").select(`id, code, created_at, updated_at, creator_id, title, status_id, status_master(status_name), priority_id, priority:priority_master(priority_name), due_date, assignee_id`).in('creator_id', userIdsForScope).eq("is_deleted", false).order("created_at", { ascending: false }).limit(1000);
      const assignedTkPromise = supabaseAdmin.from("tickets").select(`id, code, created_at, updated_at, creator_id, title, status_id, status_master(status_name), priority_id, priority:priority_master(priority_name), due_date, assignee_id`).in('assignee_id', userIdsForScope).eq("is_deleted", false).order("created_at", { ascending: false }).limit(1000);

      ticketsPromise = Promise.all([createdTkPromise, assignedTkPromise]).then(([cRes, aRes]) => {
        if (cRes.error) return { data: null, error: cRes.error };
        if (aRes.error) return { data: null, error: aRes.error };
        const merged = [...(cRes.data || []), ...(aRes.data || [])];
        const unique = Array.from(new Map(merged.map(item => [item.id, item])).values());
        return { data: unique.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()), error: null };
      });
    }

    let requirementsPromise: any;
    if (isSuperAdmin) {
      requirementsPromise = supabaseAdmin
        .from("requirements")
        .select(`id, code, created_at, updated_at, creator_id, title, status_id, approval_status, status_master(status_name), due_date`)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(5000);
    } else {
      requirementsPromise = supabaseAdmin
        .from("requirements")
        .select(`id, code, created_at, updated_at, creator_id, title, status_id, approval_status, status_master(status_name), due_date`)
        .eq("is_deleted", false)
        .in('creator_id', userIdsForScope)
        .order("created_at", { ascending: false })
        .limit(1000);
    }

    let workspacesPromise: any;
    if (isSuperAdmin) {
      workspacesPromise = supabaseAdmin
        .from("workspaces")
        .select(`id, workspace_code, created_at, updated_at, workspace_name, parent_workspace_id, status_id, status_master(status_name), end_date, workspace_owner_id, created_by`)
        .eq('is_deleted', false)
        .order("created_at", { ascending: false })
        .limit(2000);
    } else {
      const idsToFetch = [...workspaceIds];
      workspacesPromise = idsToFetch.length > 0 ? supabaseAdmin
        .from("workspaces")
        .select(`id, workspace_code, created_at, updated_at, workspace_name, parent_workspace_id, status_id, status_master(status_name), end_date, workspace_owner_id, created_by`)
        .in('id', idsToFetch)
        .eq('is_deleted', false)
        .order("created_at", { ascending: false })
        .limit(500) : Promise.resolve({ data: [], error: null });
    }

    // Execute parallel groups
    const [
      { data: tasksData, error: tasksError },
      { data: subTasksData, error: subTasksError },
      { data: ticketsData, error: ticketsError },
      { data: requirementsData, error: requirementsError },
      { data: workspacesData, error: workspacesError }
    ] = await Promise.all([
      tasksPromise,
      subTasksPromise,
      ticketsPromise,
      requirementsPromise,
      workspacesPromise
    ]);

    if (tasksError) console.error("Tasks Error:", JSON.stringify(tasksError, null, 2));

    // Fetch caller's profile
    const { data: callerProfile } = await supabaseAdmin
      .from('user_master')
      .select('id, full_name, role_id, department_id, designation_id, manager_id, roles(name), departments(id, name)')
      .eq('id', userId)
      .maybeSingle();

    const { data: directReports } = await supabaseAdmin
      .from('user_master')
      .select('id')
      .eq('manager_id', userId)
      .eq('is_deleted', false);

    const directReportIds = directReports?.map(r => r.id) || [];

    const { data: deptsData } = await supabaseAdmin
      .from('departments')
      .select('id, name, code')
      .eq('is_deleted', false);

    // Fetch user details manually to avoid foreign key ambiguity errors
    const userIdsToFetch = new Set<string>();
    tasksData?.forEach((t: any) => { if (t.assigned_to) userIdsToFetch.add(t.assigned_to); if (t.created_by) userIdsToFetch.add(t.created_by); });
    subTasksData?.forEach((t: any) => { if (t.assigned_to) userIdsToFetch.add(t.assigned_to); if (t.created_by) userIdsToFetch.add(t.created_by); });
    ticketsData?.forEach((t: any) => { if (t.creator_id) userIdsToFetch.add(t.creator_id); if (t.assignee_id) userIdsToFetch.add(t.assignee_id); });
    requirementsData?.forEach((t: any) => { if (t.creator_id) userIdsToFetch.add(t.creator_id); });
    workspacesData?.forEach((w: any) => { if (w.workspace_owner_id) userIdsToFetch.add(w.workspace_owner_id); if (w.created_by) userIdsToFetch.add(w.created_by); });

    let userMap: Record<string, any> = {};
    if (userIdsToFetch.size > 0) {
      const { data: usersData } = await supabaseAdmin
        .from('user_master')
        .select('id, full_name, role_id, department_id, manager_id, roles(name), departments(id, name)')
        .in('id', Array.from(userIdsToFetch));

      if (usersData) {
        usersData.forEach((u: any) => {
          userMap[u.id] = {
            id: u.id,
            name: u.full_name,
            role: u.roles?.name || "Team Member",
            departmentId: u.department_id || null,
            departmentName: u.departments?.name || "General",
            managerId: u.manager_id || null
          };
        });
      }
    }

    // Process & Aggregate all the data
    const now = new Date().getTime();

    // Mapping Functions
    const mapStatus = (sName: string) => {
      const lower = (sName || "").toLowerCase();
      if (lower.includes("resolv") || lower.includes("archiv") || lower.includes("complet") || lower.includes("done") || lower.includes("closed")) return "Resolved";
      if (lower.includes("escalat") || lower.includes("block")) return "Escalated";
      if (lower.includes("review") || lower.includes("qa") || lower.includes("testing") || lower.includes("approval") || lower.includes("pending")) return "Review";
      return "Active";
    };

    let totalTasks = 0;
    let upcomingTasks = 0;
    let escalatedCount = 0;
    let resolvedCount = 0;

    const allItems: any[] = [];

    const tasks = tasksData || [];
    const subTasks = subTasksData || [];
    const tickets = ticketsData || [];
    const requirements = requirementsData || [];
    const workspaces = workspacesData || [];

    const wsLookup = new Map<string, any>();
    workspaces.forEach((w: any) => wsLookup.set(w.id, w));

    tasks.forEach((t: any) => {
      const isSubTask = !!t.parent_task_id;
      if (!isSubTask) totalTasks++;

      const rawStatusStr = (t.status_master as any)?.status_name || "Unknown";
      const status = mapStatus(rawStatusStr);
      if (status === "Resolved" && !isSubTask) resolvedCount++;
      if (status === "Escalated") escalatedCount++;

      if (t.end_date && status !== "Resolved") {
        const diffDays = (new Date(t.end_date).getTime() - now) / (1000 * 3600 * 24);
        if (diffDays >= 0 && diffDays <= 7 && !isSubTask) upcomingTasks++;
        if (diffDays < 0) escalatedCount++; // Overdue
      }

      const assignedUserId = t.assigned_to || null;
      const assignedUser = assignedUserId ? userMap[assignedUserId] : null;
      const updatedAtDate = t.updated_at || t.created_at;
      const daysInStatus = updatedAtDate ? Math.max(0, Math.floor((now - new Date(updatedAtDate).getTime()) / (1000 * 3600 * 24))) : 0;
      const slaRemainingMs = t.end_date ? (new Date(t.end_date).getTime() - now) : null;

      let wsId: string | null = null;
      let wsName: string | null = null;
      let subWsId: string | null = null;
      let subWsName: string | null = null;

      if (t.workspace_id) {
        const directWs = wsLookup.get(t.workspace_id);
        if (directWs) {
          if (directWs.parent_workspace_id) {
            subWsId = directWs.id;
            subWsName = directWs.workspace_name;
            const parentWs = wsLookup.get(directWs.parent_workspace_id);
            if (parentWs) {
              wsId = parentWs.id;
              wsName = parentWs.workspace_name;
            } else {
              wsId = directWs.id;
              wsName = directWs.workspace_name;
            }
          } else {
            wsId = directWs.id;
            wsName = directWs.workspace_name;
          }
        } else {
          wsId = t.workspace_id;
        }
      }

      allItems.push({
        module: isSubTask ? "Sub Tasks" : "Tasks",
        id: t.id,
        code: t.task_code || (isSubTask ? `SUB-${t.id.substring(0, 6).toUpperCase()}` : `TSK-${t.id.substring(0, 6).toUpperCase()}`),
        title: t.subject || (isSubTask ? "Untitled Sub Task" : "Untitled Task"),
        status: status,
        rawStatus: rawStatusStr,
        userId: assignedUserId,
        user: assignedUser?.name || "Unassigned",
        userRole: assignedUser?.role || "Team Member",
        departmentId: assignedUser?.departmentId || null,
        departmentName: assignedUser?.departmentName || "General",
        managerId: assignedUser?.managerId || null,
        priority: t.priority?.priority_name || "Standard",
        workspaceId: wsId,
        workspaceName: wsName,
        subWorkspaceId: subWsId,
        subWorkspaceName: subWsName,
        createdAt: t.created_at,
        updatedAt: updatedAtDate,
        dueDate: t.end_date,
        daysInStatus: daysInStatus,
        slaRemainingMs: slaRemainingMs,
        isOverdue: isOverdue(t.end_date, status),
        isUnassigned: !assignedUserId,
        isOnTimeResolved: status === "Resolved" && (!t.end_date || new Date(updatedAtDate).getTime() <= new Date(t.end_date).getTime() + 24 * 3600 * 1000),
        isEnrolled: myEnrolledTaskIds.has(t.id)
      });
    });

    subTasks.forEach((t: any) => {
      const rawStatusStr = t.status || "Unknown";
      const status = mapStatus(rawStatusStr);
      const assignedUserId = t.assigned_to || null;
      const assignedUser = assignedUserId ? userMap[assignedUserId] : null;
      const updatedAtDate = t.updated_at || t.created_at;
      const daysInStatus = updatedAtDate ? Math.max(0, Math.floor((now - new Date(updatedAtDate).getTime()) / (1000 * 3600 * 24))) : 0;

      allItems.push({
        module: "Sub Tasks",
        id: t.id,
        parentTaskId: t.task_id || null,
        code: `SUB-${t.id.substring(0, 6).toUpperCase()}`,
        title: t.subject || "Untitled Sub Task",
        status: status,
        rawStatus: rawStatusStr,
        userId: assignedUserId,
        user: assignedUser?.name || "Unassigned",
        userRole: assignedUser?.role || "Team Member",
        departmentId: assignedUser?.departmentId || null,
        departmentName: assignedUser?.departmentName || "General",
        managerId: assignedUser?.managerId || null,
        priority: "Standard",
        createdAt: t.created_at,
        updatedAt: updatedAtDate,
        dueDate: null,
        daysInStatus: daysInStatus,
        slaRemainingMs: null,
        isOverdue: false
      });
    });

    tickets.forEach((t: any) => {
      const rawStatusStr = (t.status_master as any)?.status_name || "Unknown";
      const status = mapStatus(rawStatusStr);
      if (status === "Escalated") escalatedCount++;
      if (t.due_date && status !== "Resolved" && new Date(t.due_date).getTime() < now) {
        escalatedCount++;
      }

      const assignedUserId = t.assignee_id || null;
      const assignedUser = assignedUserId ? userMap[assignedUserId] : null;
      const updatedAtDate = t.updated_at || t.created_at;
      const daysInStatus = updatedAtDate ? Math.max(0, Math.floor((now - new Date(updatedAtDate).getTime()) / (1000 * 3600 * 24))) : 0;
      const slaRemainingMs = t.due_date ? (new Date(t.due_date).getTime() - now) : null;

      allItems.push({
        module: "Tickets",
        id: t.id,
        code: t.code || `TCK-${t.id.substring(0, 6).toUpperCase()}`,
        title: t.title || "Untitled Ticket",
        status: status,
        rawStatus: rawStatusStr,
        userId: assignedUserId,
        user: assignedUser?.name || "Unassigned",
        userRole: assignedUser?.role || "Team Member",
        departmentId: assignedUser?.departmentId || null,
        departmentName: assignedUser?.departmentName || "General",
        managerId: assignedUser?.managerId || null,
        priority: t.priority?.priority_name || "Standard",
        createdAt: t.created_at,
        updatedAt: updatedAtDate,
        dueDate: t.due_date,
        daysInStatus: daysInStatus,
        slaRemainingMs: slaRemainingMs,
        isOverdue: isOverdue(t.due_date, status),
        slaBreached: isOverdue(t.due_date, status),
        isUnassigned: !assignedUserId,
        isOnTimeResolved: status === "Resolved" && (!t.due_date || new Date(updatedAtDate).getTime() <= new Date(t.due_date).getTime())
      });
    });

    requirements.forEach((r: any) => {
      const rawStatusStr = (r.status_master as any)?.status_name || "Unknown";
      const status = mapStatus(rawStatusStr);
      if (r.due_date && status !== "Resolved") {
        const diffDays = (new Date(r.due_date).getTime() - now) / (1000 * 3600 * 24);
        if (diffDays >= 0 && diffDays <= 7) upcomingTasks++;
        if (diffDays < 0) escalatedCount++;
      }

      const authorUserId = r.creator_id || null;
      const authorUser = authorUserId ? userMap[authorUserId] : null;
      const updatedAtDate = r.updated_at || r.created_at;
      const daysInStatus = updatedAtDate ? Math.max(0, Math.floor((now - new Date(updatedAtDate).getTime()) / (1000 * 3600 * 24))) : 0;
      const slaRemainingMs = r.due_date ? (new Date(r.due_date).getTime() - now) : null;

      allItems.push({
        module: "Requirements",
        id: r.id,
        code: r.code || `REQ-${r.id.substring(0, 6).toUpperCase()}`,
        title: r.title || "Untitled Requirement",
        status: status,
        rawStatus: rawStatusStr,
        userId: authorUserId,
        user: authorUser?.name || "Unassigned",
        userRole: authorUser?.role || "Team Member",
        departmentId: authorUser?.departmentId || null,
        departmentName: authorUser?.departmentName || "General",
        managerId: authorUser?.managerId || null,
        priority: "Standard",
        createdAt: r.created_at,
        updatedAt: updatedAtDate,
        dueDate: r.due_date,
        daysInStatus: daysInStatus,
        slaRemainingMs: slaRemainingMs,
        isOverdue: isOverdue(r.due_date, status),
        approvalStatus: r.approval_status || null,
        isUnassigned: !authorUserId,
        isOnTimeResolved: status === "Resolved" && (!r.due_date || new Date(updatedAtDate).getTime() <= new Date(r.due_date).getTime())
      });
    });

    workspaces.forEach((w: any) => {
      const rawStatusStr = (w.status_master as any)?.status_name || "Unknown";
      const status = mapStatus(rawStatusStr);
      if (w.end_date && status !== "Resolved") {
        const diffDays = (new Date(w.end_date).getTime() - now) / (1000 * 3600 * 24);
        if (diffDays >= 0 && diffDays <= 7) upcomingTasks++;
        if (diffDays < 0) escalatedCount++;
      }

      const ownerUserId = w.workspace_owner_id || w.created_by || null;
      const ownerUser = ownerUserId ? userMap[ownerUserId] : null;
      const updatedAtDate = w.updated_at || w.created_at;
      const daysInStatus = updatedAtDate ? Math.max(0, Math.floor((now - new Date(updatedAtDate).getTime()) / (1000 * 3600 * 24))) : 0;

      const isSub = !!w.parent_workspace_id;
      const wsId = isSub ? w.parent_workspace_id : w.id;
      const parentWs = isSub ? wsLookup.get(w.parent_workspace_id) : null;
      const wsName = isSub ? (parentWs?.workspace_name || "Workspace") : w.workspace_name;
      const subWsId = isSub ? w.id : null;
      const subWsName = isSub ? w.workspace_name : null;

      allItems.push({
        module: w.parent_workspace_id ? "Sub Workspaces" : "Workspaces",
        id: w.id,
        code: w.workspace_code || `WS-${w.id.substring(0, 6).toUpperCase()}`,
        title: w.workspace_name || "Untitled Workspace",
        status: status,
        rawStatus: rawStatusStr,
        userId: ownerUserId,
        user: ownerUser ? ownerUser.name : "System",
        userRole: ownerUser ? ownerUser.role : "Owner",
        departmentId: ownerUser?.departmentId || null,
        departmentName: ownerUser?.departmentName || "General",
        managerId: ownerUser?.managerId || null,
        priority: "Standard",
        workspaceId: wsId,
        workspaceName: wsName,
        subWorkspaceId: subWsId,
        subWorkspaceName: subWsName,
        createdAt: w.created_at,
        updatedAt: updatedAtDate,
        dueDate: w.end_date,
        daysInStatus: daysInStatus,
        slaRemainingMs: null,
        isOverdue: isOverdue(w.end_date, status),
        isEnrolled: myEnrolledWsIds.has(w.id)
      });
    });

    const kpis = {
      workspaces: {
        total: workspaces.filter((w: any) => !w.parent_workspace_id).length,
        resolved: workspaces.filter((w: any) => !w.parent_workspace_id && mapStatus((w.status_master as any)?.status_name) === 'Resolved').length
      },
      sub_workspaces: {
        total: workspaces.filter((w: any) => w.parent_workspace_id).length,
        resolved: workspaces.filter((w: any) => w.parent_workspace_id && mapStatus((w.status_master as any)?.status_name) === 'Resolved').length
      },
      tasks: {
        total: tasks.filter((t: any) => !t.parent_task_id).length,
        resolved: tasks.filter((t: any) => !t.parent_task_id && mapStatus((t.status_master as any)?.status_name) === 'Resolved').length,
        upcoming_due: tasks.filter((t: any) => !t.parent_task_id && t.end_date && mapStatus((t.status_master as any)?.status_name) !== 'Resolved' && (new Date(t.end_date).getTime() - now) / (1000 * 3600 * 24) >= 0 && (new Date(t.end_date).getTime() - now) / (1000 * 3600 * 24) <= 3).length
      },
      sub_tasks: {
        total: subTasks.length + tasks.filter((t: any) => !!t.parent_task_id).length,
        resolved: subTasks.filter((t: any) => mapStatus(t.status) === 'Resolved').length + tasks.filter((t: any) => !!t.parent_task_id && mapStatus((t.status_master as any)?.status_name) === 'Resolved').length
      },
      requirements: {
        total: requirements.length,
        resolved: requirements.filter((r: any) => mapStatus((r.status_master as any)?.status_name) === 'Resolved').length,
        upcoming_due: requirements.filter((r: any) => r.due_date && mapStatus((r.status_master as any)?.status_name) !== 'Resolved' && (new Date(r.due_date).getTime() - now) / (1000 * 3600 * 24) >= 0 && (new Date(r.due_date).getTime() - now) / (1000 * 3600 * 24) <= 3).length
      },
      tickets: {
        total: tickets.length,
        resolved: tickets.filter((t: any) => mapStatus((t.status_master as any)?.status_name) === 'Resolved').length,
        upcoming_due: tickets.filter((t: any) => t.due_date && mapStatus((t.status_master as any)?.status_name) !== 'Resolved' && (new Date(t.due_date).getTime() - now) / (1000 * 3600 * 24) >= 0 && (new Date(t.due_date).getTime() - now) / (1000 * 3600 * 24) <= 3).length
      },
    };

    return {
      data: allItems,
      kpis: kpis,
      meta: {
        currentUser: {
          id: userId,
          name: callerProfile?.full_name || "User",
          role: (callerProfile?.roles as any)?.name || "Team Member",
          departmentId: callerProfile?.department_id || null,
          departmentName: (callerProfile?.departments as any)?.name || "General",
          isSuperAdmin: scope.isSuperAdmin,
          isManager: scope.isManager,
          isDepartmentHead: scope.isDepartmentHead,
          directReportIds: scope.directReportIds,
          subordinateUserIds: scope.subordinateUserIds,
          managedDepartmentIds: scope.managedDepartmentIds,
          managedDepartments: scope.managedDepartments
        },
        departments: scope.allDepartments
      }
    };
  } catch (err: any) {
    console.error("Dashboard metric parsing error", err);
    return { error: err.message };
  }
}
