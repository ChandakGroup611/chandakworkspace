"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserAccessScope } from "@/lib/auth/scope";
import {
  classifyStatus,
  getIstDaysRemaining,
  getIstTodayKey,
  isRecordDueThisWeekIst,
  isRecordDueTodayIst,
  isRecordOverdueIst,
  resolveEffectiveDueDate,
  toIstDateKey,
} from "@/lib/dashboard/kpi-contract";

export interface PortfolioItem {
  id: string;
  code: string | null;
  title: string;
  module: "Tasks" | "Sub Tasks" | "Tickets" | "Requirements" | "Workspaces";
  status: "Active" | "Review" | "Escalated" | "Resolved";
  rawStatus: string;
  priority: "Critical" | "High" | "Medium" | "Low" | "Standard" | "N/A";
  userId: string | null;
  userName: string;
  userRole: string;
  userAvatar?: string | null;
  creatorId: string | null;
  creatorName: string;
  createdAt: string;
  updatedAt: string;
  dueDate: string | null;
  originalDueDate?: string | null;
  revisedAt?: string | null;
  revisionCount?: number;
  isOverdue: boolean;
  overdueDays: number;
  dueWithinPeriod?: boolean;
  dueNotCompletedInPeriod?: boolean;
  statusOnDueDate?: string;
  completedAt?: string | null;
  isOnTime?: boolean;
  parentContext?: string | null;
  workspaceName?: string | null;
  departmentName?: string | null;
  lifecycle?: string;
  effectiveDueDate?: string | null;
  daysRemaining?: number | null;
  isDueToday?: boolean;
  isDueThisWeek?: boolean;
  isExtended?: boolean;
  pendingExtensionCount?: number;
  approvedExtensionCount?: number;
  rejectedExtensionCount?: number;
  extensionStatus?: string | null;
  requestedDueDate?: string | null;
  approvedDueDate?: string | null;
  isEscalated?: boolean;
  escalationLevel?: string | null;
  escalationStatus?: string | null;
  escalationReason?: string | null;
  escalationAgeDays?: number;
}

export interface PortfolioUser {
  id: string;
  fullName: string;
  email: string;
  userCode: string | null;
  role: string;
  department: string;
  avatarUrl?: string | null;
}

export interface PortfolioMetricsResponse {
  items: PortfolioItem[];
  users: PortfolioUser[];
  currentUserId: string;
  currentUserName: string;
  isSuperAdmin?: boolean;
  canViewTeam?: boolean;
  canCompareUsers?: boolean;
  istTodayKey?: string;
  error: string | null;
}

export async function fetchLivePortfolioData(): Promise<PortfolioMetricsResponse> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { user } = await getCachedUser();
  if (!user) {
    return {
      items: [],
      users: [],
      currentUserId: "",
      currentUserName: "",
      error: "Unauthenticated"
    };
  }

  const userId = user.id;

  try {
    const [{ hasPermission }, accessScope, umaRes] = await Promise.all([
      import("@/lib/permissions"),
      getUserAccessScope(userId),
      supabaseAdmin
        .from("user_module_access")
        .select("user_id, role_code, scope")
        .eq("module_code", "TASK_WORKFLOW")
        .limit(500),
    ]);
    const isSuperAdmin = accessScope.isSuperAdmin || (await hasPermission(userId, "SUPER_ADMIN"));
    // Strict scope invariant: ONLY Super Admin may view users or portfolio records outside their own scope/reporting tree.
    const canViewAllPortfolio = isSuperAdmin;

    // Fast targeted user lookup: fetch ONLY granted TASK_WORKFLOW users (avoids scanning 720+ directory-only rows)
    const grantedRoleById = new Map<string, string>();
    for (const row of umaRes.data || []) {
      const st = String((row.scope as any)?.type || "all").toLowerCase();
      if (st !== "none" && row.user_id) {
        grantedRoleById.set(String(row.user_id), String(row.role_code || "STANDARD"));
      }
    }
    const candidateIds = canViewAllPortfolio
      ? Array.from(new Set([userId, ...Array.from(grantedRoleById.keys())]))
      : accessScope.isManager
        ? Array.from(new Set([userId, ...accessScope.subordinateUserIds.filter((id) => id === userId || grantedRoleById.has(id))]))
        : [userId];

    const { data: usersRows } = candidateIds.length > 0
      ? await supabaseAdmin
          .from("user_master")
          .select("id, full_name, email, user_code, profile_photo, department:departments(name)")
          .in("id", candidateIds)
          .eq("is_active", true)
          .eq("is_deleted", false)
          .order("full_name", { ascending: true })
      : { data: [] as any[] };

    const usersList: PortfolioUser[] = (usersRows || []).map((u: any) => ({
      id: u.id,
      fullName: u.full_name || "Unknown User",
      email: u.email || "",
      userCode: u.user_code || null,
      role: grantedRoleById.get(u.id) || "Team Member",
      department: (Array.isArray(u.department) ? u.department[0]?.name : u.department?.name) || "General",
      avatarUrl: u.profile_photo || null,
    }));

    const userMap = new Map<string, PortfolioUser>();
    usersList.forEach(u => userMap.set(u.id, u));

    const currentUserObj = userMap.get(userId);
    const currentUserName = currentUserObj ? currentUserObj.fullName : "Current User";

    let tasksData: any[] | null = null;
    let subTasksData: any[] | null = null;
    let ticketsData: any[] | null = null;
    let requirementsData: any[] | null = null;
    let workspacesData: any[] | null = null;
    let activityEvents: any[] | null = null;

    if (canViewAllPortfolio) {
      const [tasksRes, subRes, tktRes, reqRes, wsRes, actRes] = await Promise.all([
        supabaseAdmin
          .from("tasks")
          .select(`
            id, task_code, created_at, updated_at, created_by, assigned_to, subject, workspace_id,
            status_id, status_master(status_name, is_closed, is_terminal, status_category),
            priority_id, priority:priority_master(priority_name),
            end_date, start_date, original_end_date, extended_end_date, extended_days, extension_count, last_extended_at, parent_task_id
          `)
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(1500),
        supabaseAdmin
          .from("sub_tasks")
          .select("id, created_at, updated_at, created_by, assigned_to, subject, status, task_id, tasks!inner(is_deleted)")
          .eq("is_deleted", false)
          .eq("tasks.is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(1500),
        supabaseAdmin
          .from("tickets")
          .select(`
            id, code, created_at, updated_at, creator_id, assignee_id, title,
            status_id, status_master(status_name, is_closed),
            priority_id, priority:priority_master(priority_name),
            due_date
          `)
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(1500),
        supabaseAdmin
          .from("requirements")
          .select(`
            id, code, created_at, updated_at, creator_id, title,
            status_id, status_master(status_name, is_closed),
            due_date
          `)
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(1500),
        supabaseAdmin
          .from("workspaces")
          .select(`
            id, workspace_code, created_at, updated_at, created_by, workspace_name, parent_workspace_id,
            status_id, status_master(status_name, is_closed),
            end_date, workspace_owner_id
          `)
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(1000),
        supabaseAdmin
          .from("activity_events")
          .select("record_id, module_type, event_type, old_value, new_value, performed_at, performed_by")
          .eq("is_deleted", false)
          .in("event_type", ["DUE_DATE", "DUE_DATE_REVISED", "TIMELINE_REVISED", "UPDATE", "STATUS_CHANGE"])
          .order("performed_at", { ascending: true })
          .limit(2500),
      ]);

      if (tasksRes.error) console.error("Tasks Fetch Error:", tasksRes.error);
      if (subRes.error) console.error("SubTasks Fetch Error:", subRes.error);
      if (tktRes.error) console.error("Tickets Fetch Error:", tktRes.error);
      if (reqRes.error) console.error("Requirements Fetch Error:", reqRes.error);
      if (wsRes.error) console.error("Workspaces Fetch Error:", wsRes.error);

      tasksData = tasksRes.data;
      subTasksData = subRes.data;
      ticketsData = tktRes.data;
      requirementsData = reqRes.data;
      workspacesData = wsRes.data;
      activityEvents = actRes.data;
    } else {
      const [{ getVisibleTasks }, { getVisibleTickets }, { getVisibleRequirements }, { getVisibleWorkspaces }] = await Promise.all([
        import("@/lib/repositories/tasks"),
        import("@/lib/repositories/tickets"),
        import("@/lib/repositories/requirements"),
        import("@/lib/repositories/workspaces"),
      ]);

      const [visTasks, visTickets, visReqs, visWs] = await Promise.all([
        getVisibleTasks(
          userId,
          `id, task_code, created_at, updated_at, created_by, assigned_to, subject, workspace_id, status_id, status_master(status_name, is_closed, is_terminal, status_category), priority_id, priority:priority_master(priority_name), end_date, start_date, original_end_date, extended_end_date, extended_days, extension_count, last_extended_at, parent_task_id`,
          { limit: 1000 }
        ),
        getVisibleTickets(
          userId,
          `id, code, created_at, updated_at, creator_id, assignee_id, title, status_id, status_master(status_name, is_closed), priority_id, priority:priority_master(priority_name), due_date`,
          undefined,
          { limit: 1000 }
        ),
        getVisibleRequirements(
          userId,
          `id, code, created_at, updated_at, creator_id, title, status_id, status_master(status_name, is_closed), due_date`,
          { limit: 1000 }
        ),
        getVisibleWorkspaces(userId),
      ]);

      tasksData = visTasks || [];
      ticketsData = visTickets || [];
      requirementsData = visReqs || [];
      workspacesData = visWs || [];

      const visibleTaskIds = (tasksData || []).map((t: any) => t.id).filter(Boolean).slice(0, 500);
      const visibleRecordIds = [
        ...visibleTaskIds,
        ...(ticketsData || []).map((t: any) => t.id).filter(Boolean).slice(0, 300),
      ].slice(0, 800);

      const [subRes, actRes] = await Promise.all([
        visibleTaskIds.length > 0
          ? supabaseAdmin
              .from("sub_tasks")
              .select("id, created_at, updated_at, created_by, assigned_to, subject, status, task_id, tasks!inner(is_deleted)")
              .in("task_id", visibleTaskIds)
              .eq("is_deleted", false)
              .eq("tasks.is_deleted", false)
              .limit(1000)
          : Promise.resolve({ data: [] as any[], error: null }),
        visibleRecordIds.length > 0
          ? supabaseAdmin
              .from("activity_events")
              .select("record_id, module_type, event_type, old_value, new_value, performed_at, performed_by")
              .in("record_id", visibleRecordIds)
              .eq("is_deleted", false)
              .in("event_type", ["DUE_DATE", "DUE_DATE_REVISED", "TIMELINE_REVISED", "UPDATE", "STATUS_CHANGE"])
              .order("performed_at", { ascending: true })
              .limit(2000)
          : Promise.resolve({ data: [] as any[], error: null }),
      ]);
      subTasksData = subRes.data || [];
      activityEvents = actRes.data || [];
    }

    // Fetch escalations & due-date extensions strictly for visible records
    const visibleTaskIdsAll = (tasksData || []).map((t: any) => t.id).filter(Boolean).slice(0, 1000);
    const visibleEntityIdsAll = Array.from(
      new Set([
        ...visibleTaskIdsAll,
        ...(ticketsData || []).map((t: any) => t.id).filter(Boolean).slice(0, 500),
        ...(requirementsData || []).map((r: any) => r.id).filter(Boolean).slice(0, 500),
      ])
    ).slice(0, 1500);

    // Fetch escalations & due-date extensions strictly for visible records (chunked <=150 UUIDs to avoid HTTP 414)
    const CHUNK_IDS = 150;
    const chunkIds = (arr: string[]) => {
      const out: string[][] = [];
      for (let i = 0; i < arr.length; i += CHUNK_IDS) out.push(arr.slice(i, i + CHUNK_IDS));
      return out;
    };
    const escChunks = chunkIds(visibleTaskIdsAll);
    const extChunks = chunkIds(visibleEntityIdsAll);

    const [escBatchResults, extBatchResults] = await Promise.all([
      Promise.all(
        escChunks.map((ids) =>
          supabaseAdmin
            .from("task_escalations")
            .select("id, task_id, escalation_level, reason, status, escalated_by, escalated_to, resolved_at, created_at")
            .in("task_id", ids)
            .order("created_at", { ascending: false })
            .limit(500)
        )
      ),
      Promise.all(
        extChunks.map((ids) =>
          supabaseAdmin
            .from("task_due_extension_requests")
            .select("id, entity_type, entity_id, status, original_end_date, requested_end_date, approved_end_date, reason, requested_by, approver_id, decided_by, decided_at, created_at")
            .in("entity_id", ids)
            .order("created_at", { ascending: false })
            .limit(500)
        )
      ),
    ]);

    const escRes = { data: escBatchResults.flatMap((r) => r.data || []) };
    const extRes = { data: extBatchResults.flatMap((r) => r.data || []) };

    const escByTask = new Map<string, any[]>();
    for (const row of escRes.data || []) {
      const list = escByTask.get(row.task_id) || [];
      list.push(row);
      escByTask.set(row.task_id, list);
    }
    const extByEntity = new Map<string, any[]>();
    for (const row of extRes.data || []) {
      const key = `${String(row.entity_type || "TASK").toUpperCase()}:${row.entity_id}`;
      const list = extByEntity.get(key) || [];
      list.push(row);
      extByEntity.set(key, list);
    }

    const wsNameById = new Map<string, string>();
    for (const ws of workspacesData || []) {
      if (ws?.id && ws?.workspace_name) wsNameById.set(ws.id, ws.workspace_name);
    }

    // Group activity events by record_id
    const revisionsMap = new Map<string, { originalDueDate: string | null; lastRevisedAt: string | null; count: number }>();
    (activityEvents || []).forEach((ev: any) => {
      if (!ev.record_id) return;
      const recId = ev.record_id;

      const oldDue = ev.old_value?.end_date || ev.old_value?.due_date;
      const newDue = ev.new_value?.end_date || ev.new_value?.due_date;

      if (oldDue && newDue && oldDue !== newDue) {
        const existing = revisionsMap.get(recId) || { originalDueDate: oldDue, lastRevisedAt: ev.performed_at, count: 0 };
        existing.count += 1;
        existing.lastRevisedAt = ev.performed_at;
        if (!existing.originalDueDate) existing.originalDueDate = oldDue;
        revisionsMap.set(recId, existing);
      }
    });

    const nowTime = Date.now();
    const todayIst = getIstTodayKey();

    const normalizeStatus = (sName: string): "Active" | "Review" | "Escalated" | "Resolved" =>
      classifyStatus({ status_name: sName }).bucket;

    const normalizePriority = (pName: string): "Critical" | "High" | "Medium" | "Low" | "Standard" | "N/A" => {
      const lower = (pName || "").toLowerCase();
      if (lower.includes("crit") || lower.includes("urgent") || lower.includes("highest") || lower.includes("p1")) return "Critical";
      if (lower.includes("high") || lower.includes("p2")) return "High";
      if (lower.includes("med") || lower.includes("moderate") || lower.includes("p3")) return "Medium";
      if (lower.includes("low") || lower.includes("minor") || lower.includes("p4")) return "Low";
      if (lower.includes("stand")) return "Standard";
      return "Standard";
    };

    const allItems: PortfolioItem[] = [];

    // Process Tasks
    (tasksData || []).forEach((t: any) => {
      const isSub = !!t.parent_task_id;
      const statusMeta = (t.status_master as any) || {};
      const rawStatus = statusMeta.status_name || "Open";
      const { lifecycle, bucket: status, isClosed } = classifyStatus(statusMeta);
      const priority = normalizePriority(t.priority?.priority_name || "Standard");

      const assignedUser = t.assigned_to ? userMap.get(t.assigned_to) : null;
      const creatorUser = t.created_by ? userMap.get(t.created_by) : null;

      const { originalDueDate, effectiveDueDate, isExtended } = resolveEffectiveDueDate(t);
      const daysRemaining = isClosed ? null : getIstDaysRemaining(effectiveDueDate, todayIst);
      const isOverdue = isRecordOverdueIst(effectiveDueDate, isClosed, todayIst);
      const overdueDays = (daysRemaining !== null && daysRemaining < 0) ? Math.abs(daysRemaining) : 0;

      const revInfo = revisionsMap.get(t.id);
      const taskEscRows = escByTask.get(t.id) || [];
      const activeEsc = taskEscRows.find((e: any) => String(e.status || "").toLowerCase() !== "resolved" && String(e.status || "").toLowerCase() !== "closed");
      const taskExtRows = extByEntity.get(`TASK:${t.id}`) || [];
      const pendingExt = taskExtRows.filter((e: any) => e.status === "Pending");
      const approvedExt = taskExtRows.filter((e: any) => e.status === "Approved");
      const rejectedExt = taskExtRows.filter((e: any) => e.status === "Rejected");
      const latestExt = taskExtRows[0] || null;

      const completedKey = isClosed ? toIstDateKey(t.updated_at || t.created_at) : null;
      const effDueKey = toIstDateKey(effectiveDueDate);
      const isOnTime = isClosed ? (!effDueKey || (completedKey ? completedKey <= effDueKey : true)) : false;

      allItems.push({
        id: t.id,
        code: t.task_code || (isSub ? `SUB-${t.id.substring(0, 5).toUpperCase()}` : `TSK-${t.id.substring(0, 5).toUpperCase()}`),
        title: t.subject || (isSub ? "Untitled Subtask" : "Untitled Task"),
        module: isSub ? "Sub Tasks" : "Tasks",
        status,
        lifecycle,
        rawStatus,
        priority,
        userId: t.assigned_to || null,
        userName: assignedUser ? assignedUser.fullName : "Unassigned",
        userRole: assignedUser ? assignedUser.role : "Team Member",
        userAvatar: assignedUser?.avatarUrl,
        creatorId: t.created_by || null,
        creatorName: creatorUser ? creatorUser.fullName : "System",
        workspaceName: t.workspace_id ? wsNameById.get(t.workspace_id) || null : null,
        departmentName: assignedUser?.department || null,
        createdAt: t.created_at || new Date().toISOString(),
        updatedAt: t.updated_at || t.created_at || new Date().toISOString(),
        dueDate: effectiveDueDate,
        effectiveDueDate,
        originalDueDate: originalDueDate || revInfo?.originalDueDate || effectiveDueDate,
        daysRemaining,
        isDueToday: isRecordDueTodayIst(effectiveDueDate, isClosed, todayIst),
        isDueThisWeek: isRecordDueThisWeekIst(effectiveDueDate, isClosed, todayIst),
        isExtended,
        revisedAt: t.last_extended_at || revInfo?.lastRevisedAt || null,
        revisionCount: Math.max(Number(t.extension_count || 0), approvedExt.length, revInfo?.count || 0),
        pendingExtensionCount: pendingExt.length,
        approvedExtensionCount: approvedExt.length,
        rejectedExtensionCount: rejectedExt.length,
        extensionStatus: pendingExt.length > 0 ? "Pending" : approvedExt.length > 0 ? "Approved" : rejectedExt.length > 0 ? "Rejected" : null,
        requestedDueDate: latestExt?.requested_end_date || null,
        approvedDueDate: latestExt?.approved_end_date || null,
        isEscalated: Boolean(activeEsc) || status === "Escalated",
        escalationLevel: activeEsc?.escalation_level || null,
        escalationStatus: activeEsc?.status || taskEscRows[0]?.status || null,
        escalationReason: activeEsc?.reason || null,
        escalationAgeDays: activeEsc?.created_at
          ? Math.max(0, Math.floor((nowTime - new Date(activeEsc.created_at).getTime()) / (1000 * 3600 * 24)))
          : 0,
        isOverdue,
        overdueDays,
        statusOnDueDate: isOverdue ? "Due Date Breached" : rawStatus,
        completedAt: isClosed ? (t.updated_at || t.created_at) : null,
        isOnTime: !!isOnTime,
      });
    });

    // Process Sub Tasks
    (subTasksData || []).forEach((st: any) => {
      const rawStatus = st.status || "Pending";
      const status = normalizeStatus(rawStatus);
      const assignedUser = st.assigned_to ? userMap.get(st.assigned_to) : null;
      const creatorUser = st.created_by ? userMap.get(st.created_by) : null;
      const isResolved = status === "Resolved";

      allItems.push({
        id: st.id,
        code: `SUB-${st.id.substring(0, 5).toUpperCase()}`,
        title: st.subject || "Untitled Sub Task",
        module: "Sub Tasks",
        status,
        rawStatus,
        priority: "Standard",
        userId: st.assigned_to || null,
        userName: assignedUser ? assignedUser.fullName : "Unassigned",
        userRole: assignedUser ? assignedUser.role : "Team Member",
        userAvatar: assignedUser?.avatarUrl,
        creatorId: st.created_by || null,
        creatorName: creatorUser ? creatorUser.fullName : "System",
        createdAt: st.created_at || new Date().toISOString(),
        updatedAt: st.updated_at || st.created_at || new Date().toISOString(),
        dueDate: null,
        originalDueDate: null,
        revisedAt: null,
        revisionCount: 0,
        isOverdue: false,
        overdueDays: 0,
        statusOnDueDate: rawStatus,
        completedAt: isResolved ? (st.updated_at || st.created_at) : null,
        isOnTime: isResolved
      });
    });

    // Process Tickets
    (ticketsData || []).forEach((tk: any) => {
      const statusMeta = (tk.status_master as any) || {};
      const rawStatus = statusMeta.status_name || "Open";
      const { lifecycle, bucket: status, isClosed } = classifyStatus(statusMeta);
      const priority = normalizePriority(tk.priority?.priority_name || "Standard");

      const assignedUser = tk.assignee_id ? userMap.get(tk.assignee_id) : null;
      const creatorUser = tk.creator_id ? userMap.get(tk.creator_id) : null;

      const daysRemaining = isClosed ? null : getIstDaysRemaining(tk.due_date, todayIst);
      const isOverdue = isRecordOverdueIst(tk.due_date, isClosed, todayIst);
      const overdueDays = (daysRemaining !== null && daysRemaining < 0) ? Math.abs(daysRemaining) : 0;

      const revInfo = revisionsMap.get(tk.id);
      const isResolved = isClosed;
      const completedKey = isResolved ? toIstDateKey(tk.updated_at || tk.created_at) : null;
      const dueKey = toIstDateKey(tk.due_date);
      const isOnTime = isResolved ? (!dueKey || (completedKey ? completedKey <= dueKey : true)) : false;

      allItems.push({
        id: tk.id,
        code: tk.code || `TCK-${tk.id.substring(0, 5).toUpperCase()}`,
        title: tk.title || "Untitled Ticket",
        module: "Tickets",
        status,
        rawStatus,
        priority,
        userId: tk.assignee_id || null,
        userName: assignedUser ? assignedUser.fullName : "Unassigned",
        userRole: assignedUser ? assignedUser.role : "Team Member",
        userAvatar: assignedUser?.avatarUrl,
        creatorId: tk.creator_id || null,
        creatorName: creatorUser ? creatorUser.fullName : "System",
        createdAt: tk.created_at || new Date().toISOString(),
        updatedAt: tk.updated_at || tk.created_at || new Date().toISOString(),
        dueDate: tk.due_date || null,
        originalDueDate: revInfo?.originalDueDate || tk.due_date || null,
        revisedAt: revInfo?.lastRevisedAt || null,
        revisionCount: revInfo?.count || 0,
        isOverdue,
        overdueDays,
        statusOnDueDate: isOverdue ? "Due Date Breached" : rawStatus,
        completedAt: isResolved ? (tk.updated_at || tk.created_at) : null,
        isOnTime: !!isOnTime
      });
    });

    // Process Requirements
    (requirementsData || []).forEach((rq: any) => {
      const statusMeta = (rq.status_master as any) || {};
      const rawStatus = statusMeta.status_name || "Draft";
      const { lifecycle, bucket: status, isClosed } = classifyStatus(statusMeta);

      const creatorUser = rq.creator_id ? userMap.get(rq.creator_id) : null;

      const daysRemaining = isClosed ? null : getIstDaysRemaining(rq.due_date, todayIst);
      const isOverdue = isRecordOverdueIst(rq.due_date, isClosed, todayIst);
      const overdueDays = (daysRemaining !== null && daysRemaining < 0) ? Math.abs(daysRemaining) : 0;

      const isResolved = isClosed;
      const completedKey = isResolved ? toIstDateKey(rq.updated_at || rq.created_at) : null;
      const dueKey = toIstDateKey(rq.due_date);
      const isOnTime = isResolved ? (!dueKey || (completedKey ? completedKey <= dueKey : true)) : false;

      allItems.push({
        id: rq.id,
        code: rq.code || `REQ-${rq.id.substring(0, 5).toUpperCase()}`,
        title: rq.title || "Untitled Requirement",
        module: "Requirements",
        status,
        rawStatus,
        priority: "High",
        userId: rq.creator_id || null,
        userName: creatorUser ? creatorUser.fullName : "Unassigned",
        userRole: creatorUser ? creatorUser.role : "Author",
        userAvatar: creatorUser?.avatarUrl,
        creatorId: rq.creator_id || null,
        creatorName: creatorUser ? creatorUser.fullName : "System",
        createdAt: rq.created_at || new Date().toISOString(),
        updatedAt: rq.updated_at || rq.created_at || new Date().toISOString(),
        dueDate: rq.due_date || null,
        originalDueDate: rq.due_date || null,
        revisedAt: null,
        revisionCount: 0,
        isOverdue,
        overdueDays,
        statusOnDueDate: isOverdue ? "Due Date Breached" : rawStatus,
        completedAt: isResolved ? (rq.updated_at || rq.created_at) : null,
        isOnTime: !!isOnTime
      });
    });

    // Process Workspaces
    (workspacesData || []).forEach((ws: any) => {
      const statusMeta = (ws.status_master as any) || {};
      const rawStatus = statusMeta.status_name || "Active";
      const { bucket: status, isClosed } = classifyStatus(statusMeta);
      const ownerUserId = ws.workspace_owner_id || ws.created_by || null;
      const ownerUser = ownerUserId ? userMap.get(ownerUserId) : null;
      const creatorUser = ws.created_by ? userMap.get(ws.created_by) : null;

      const daysRemaining = isClosed ? null : getIstDaysRemaining(ws.end_date, todayIst);
      const isOverdue = isRecordOverdueIst(ws.end_date, isClosed, todayIst);
      const overdueDays = (daysRemaining !== null && daysRemaining < 0) ? Math.abs(daysRemaining) : 0;

      const isResolved = isClosed;
      const completedKey = isResolved ? toIstDateKey(ws.updated_at || ws.created_at) : null;
      const dueKey = toIstDateKey(ws.end_date);
      const isOnTime = isResolved ? (!dueKey || (completedKey ? completedKey <= dueKey : true)) : false;

      allItems.push({
        id: ws.id,
        code: ws.workspace_code || `WS-${ws.id.substring(0, 5).toUpperCase()}`,
        title: ws.workspace_name || "Untitled Workspace",
        module: "Workspaces",
        status,
        rawStatus,
        priority: "Standard",
        userId: ownerUserId,
        userName: ownerUser ? ownerUser.fullName : "Workspace Owner",
        userRole: ownerUser ? ownerUser.role : "Owner",
        userAvatar: ownerUser?.avatarUrl,
        creatorId: ws.created_by || null,
        creatorName: creatorUser ? creatorUser.fullName : (ownerUser ? ownerUser.fullName : "System"),
        createdAt: ws.created_at || new Date().toISOString(),
        updatedAt: ws.updated_at || ws.created_at || new Date().toISOString(),
        dueDate: ws.end_date || null,
        originalDueDate: ws.end_date || null,
        revisedAt: null,
        revisionCount: 0,
        isOverdue,
        overdueDays,
        statusOnDueDate: isOverdue ? "Target Date Breached" : rawStatus,
        completedAt: isResolved ? (ws.updated_at || ws.created_at) : null,
        isOnTime: !!isOnTime
      });
    });

    const allowedUserSet = new Set(candidateIds);
    const scopedItems = isSuperAdmin
      ? allItems
      : allItems.filter((item) =>
          (item.userId && allowedUserSet.has(item.userId)) ||
          (item.creatorId && allowedUserSet.has(item.creatorId))
        );

    return {
      items: scopedItems,
      users: usersList,
      currentUserId: userId,
      currentUserName,
      isSuperAdmin,
      canViewTeam: isSuperAdmin || (accessScope.isManager && usersList.length > 1),
      canCompareUsers: (isSuperAdmin || accessScope.isManager) && usersList.length > 1,
      istTodayKey: todayIst,
      error: null
    };

  } catch (err: any) {
    console.error("[fetchLivePortfolioData] Unexpected Exception:", err);
    return {
      items: [],
      users: [],
      currentUserId: "",
      currentUserName: "",
      error: err?.message || "Failed to fetch live portfolio metrics."
    };
  }
}
