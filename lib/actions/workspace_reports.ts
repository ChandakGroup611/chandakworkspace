"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { buildWorkspaceTreeIndex } from "@/lib/utils/workspace-tree";

export type ReportEntityType = "WORKSPACE" | "SUB_WORKSPACE" | "TASK" | "SUB_TASK";
export type ReportScope = "ALL" | "ASSIGNED_TO_ME" | "ENROLLED_TASKS";

const APPROVED_TASK_COLUMNS = [
  "id", "task_code", "subject", "description", "custom_fields",
  "start_date", "end_date",
  "original_start_date", "original_end_date", "extended_start_date", "extended_end_date",
  "extended_days", "extension_count", "last_extended_at", "last_extended_by",
  "created_at", "updated_at",
  "created_by", "assigned_to", "owner_id", "workspace_id", "parent_task_id", 
  "is_deleted"
];

const APPROVED_WORKSPACE_COLUMNS = [
  "id", "workspace_code", "workspace_name", "description", 
  "start_date", "end_date",
  "original_start_date", "original_end_date", "extended_start_date", "extended_end_date",
  "extended_days", "extension_count", "last_extended_at", "last_extended_by",
  "created_at", "updated_at",
  "workspace_owner_id", "parent_workspace_id", "is_deleted"
];

export async function generateWorkspaceReportData(entityType: ReportEntityType, scope: ReportScope) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error("Unauthenticated");

  let query: any;
  let isTask = entityType === "TASK" || entityType === "SUB_TASK";

  if (isTask) {
    const taskSelect = [
      ...APPROVED_TASK_COLUMNS,
      "code:task_code",
      "title:subject",
      "status:status_master!tasks_status_id_fkey(name:status_name, color:status_color)",
      "priority:priority_master(name:priority_name, color:priority_color)",
      "department:departments(name)",
      "workspace:workspaces!workspace_id(id, name:workspace_name, code:workspace_code, parent_workspace_id)",
      "assignees:task_participants(user_id, role:participation_role)"
    ].join(", ");

    query = supabaseAdmin
      .from("tasks")
      .select(taskSelect)
      .eq("is_deleted", false)
      .order('created_at', { ascending: false });

    if (entityType === "TASK") {
      query = query.is("parent_task_id", null);
    } else {
      query = query.not("parent_task_id", "is", null);
    }

  } else {
    const workspaceSelect = [
      ...APPROVED_WORKSPACE_COLUMNS,
      "code:workspace_code",
      "title:workspace_name",
      "created_by:workspace_owner_id",
      "company:company_master(name:company_name)",
      "status:status_master(name:status_name, color:status_color)",
      "members:workspace_members(user_id, role)"
    ].join(", ");

    query = supabaseAdmin
      .from("workspaces")
      .select(workspaceSelect)
      .eq("is_deleted", false)
      .eq("workspace_members.is_deleted", false)
      .order('created_at', { ascending: false });

    if (entityType === "WORKSPACE") {
      query = query.is("parent_workspace_id", null);
    } else {
      query = query.not("parent_workspace_id", "is", null);
    }
  }

  const [{ data, error }, { data: allWorkspacesList }] = await Promise.all([
    query,
    supabaseAdmin
      .from("workspaces")
      .select("id, workspace_name, workspace_code, parent_workspace_id")
      .eq("is_deleted", false),
  ]);
  if (error) {
    console.error("Report Generation Error:", error);
    throw new Error(error.message);
  }
  const wsTree = buildWorkspaceTreeIndex(allWorkspacesList || []);

  // Extract all unique user IDs needed (creators + assignees/members)
  const userIdsToFetch = new Set<string>();
  
  if (data) {
    data.forEach((item: any) => {
      if (item.created_by) userIdsToFetch.add(item.created_by);
      if (item.assigned_to) userIdsToFetch.add(item.assigned_to);
      if (item.last_extended_by) userIdsToFetch.add(item.last_extended_by);
      if (isTask && item.assignees) {
        item.assignees.forEach((a: any) => { if (a.user_id) userIdsToFetch.add(a.user_id); });
      } else if (!isTask && item.members) {
        item.members.forEach((m: any) => { if (m.user_id) userIdsToFetch.add(m.user_id); });
      }
    });
  }

  // Fetch all user details
  const usersMap: Record<string, any> = {};
  const userIdsArray = Array.from(userIdsToFetch);
  
  if (userIdsArray.length > 0) {
    const { data: users } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, manager_id")
      .in("id", userIdsArray);
      
    if (users) {
      users.forEach((u: any) => usersMap[u.id] = u);
    }
  }

  // Inject user data back into items
  const enrichedData = data ? data.map((item: any) => {
    item.creator = usersMap[item.created_by] || null;
    
    if (isTask && item.assignees) {
      item.assignees = item.assignees.map((a: any) => ({
        ...a,
        user: usersMap[a.user_id] || null
      }));
    } else if (!isTask && item.members) {
      item.members = item.members.map((m: any) => ({
        ...m,
        user: usersMap[m.user_id] || null
      }));
    }
    return item;
  }) : [];

  // Post-process filtering based on scope
  let filteredData = enrichedData;

  if (scope === "ASSIGNED_TO_ME") {
    filteredData = filteredData.filter((item: any) => {
      if (isTask) {
        return item.assignees?.some((a: any) => a.user_id === userId && a.role === 'ASSIGNEE');
      } else {
        return item.members?.some((m: any) => m.user_id === userId);
      }
    });
  } else if (scope === "ENROLLED_TASKS") {
    filteredData = filteredData.filter((item: any) => {
      if (isTask) {
        return item.assignees?.some((a: any) => a.user_id === userId && (a.role === 'EXECUTOR' || a.role === 'WATCHER' || a.role === 'REVIEWER'));
      } else {
        return item.members?.some((m: any) => m.user_id === userId);
      }
    });
  } else if (scope === "ALL") {
    // Standard visibility
    filteredData = filteredData.filter((item: any) => {
      const isCreator = item.created_by === userId;
      const isOwner = isTask ? item.owner_id === userId : item.created_by === userId;
      const isAssigned = isTask 
        ? item.assignees?.some((a: any) => a.user_id === userId)
        : item.members?.some((m: any) => m.user_id === userId);
      return isCreator || isAssigned || isOwner;
    });
  }

  return filteredData.map((item: any) => {
    // Map assigned users, executors, and watchers to strings for clear reporting
    const assignees = item.assignees || [];
    const primaryAssignee = usersMap[item.assigned_to]?.full_name || null;
    
    const executors = assignees
      .filter((a: any) => a.role === 'EXECUTOR' && a.user?.full_name)
      .map((a: any) => a.user.full_name);
    const executorsString = executors.length > 0 ? executors.join(', ') : '—';

    const watchers = assignees
      .filter((a: any) => (a.role === 'WATCHER' || a.role === 'REVIEWER') && a.user?.full_name)
      .map((a: any) => a.user.full_name);
    const watchersString = watchers.length > 0 ? watchers.join(', ') : '—';

    const assignedArray = isTask ? item.assignees : item.members;
    const assignedString = isTask 
      ? (primaryAssignee || (assignees.length > 0 ? assignees.map((a: any) => a.user?.full_name || 'Unknown').join(', ') : '—'))
      : (assignedArray?.map((a: any) => a.user?.full_name || 'Unknown').join(', ') || '—');

    const wsNodeId = item.workspace_id || item.workspace?.id || item.id;
    const rootWs = wsTree.getRoot(wsNodeId);
    const subPath = wsTree.getSubWorkspacePath(wsNodeId);
    const ancestorIds = wsTree.getAncestorIds(wsNodeId);
    const rootWsName = rootWs ? wsTree.getName(rootWs) : null;

    return {
      ...item, // R2: Spread to preserve dynamic native columns safely
      id: item.id,
      code: item.code,
      title: item.title,
      description: item.description,
      workspace_id: wsNodeId,
      root_workspace_id: rootWs?.id || null,
      workspace_ancestor_ids: ancestorIds,
      parent_workspace_id: item.parent_workspace_id || item.workspace?.parent_workspace_id || null,
      workspace:
        entityType === "WORKSPACE"
          ? (item.company ? item.company.name : "—")
          : (rootWsName || (item.workspace ? item.workspace.name : (item.company ? item.company.name : "—"))),
      sub_workspace: subPath || (item.workspace?.parent_workspace_id ? item.workspace.name : (item.parent_workspace_id ? item.title : "—")),
      status: item.status?.name || "—",
      status_color: item.status?.color || null,
      priority: item.priority?.name || "—",
      priority_color: item.priority?.color || null,
      department: item.department?.name || "—",
      start_date: item.start_date,
      end_date: item.end_date,
      due_date: item.end_date,
      original_start_date: item.original_start_date || null,
      original_end_date: item.original_end_date || null,
      extended_start_date: item.extended_start_date || null,
      extended_end_date: item.extended_end_date || null,
      extended_days: Number(item.extended_days || 0),
      extension_count: Number(item.extension_count || 0),
      last_extended_at: item.last_extended_at || null,
      last_extended_by_name: item.last_extended_by ? (usersMap[item.last_extended_by]?.full_name || null) : null,
      created_at: item.created_at,
      updated_at: item.updated_at,
      creator_name: item.creator?.full_name || "Unknown",
      assigned_to: assignedString,
      executors: executorsString,
      watchers: watchersString,
      reviewers: watchersString,
      custom_fields: item.custom_fields || {}
    };
  });
}

export async function getAllReportCustomFields() {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user) return [];

  const { data, error } = await supabaseAdmin
    .from('task_custom_fields_master')
    .select('field_key, field_name, field_type')
    .eq('is_deleted', false)
    .order('created_at', { ascending: true });

  if (error) {
    console.error("Failed to fetch custom fields for reports:", error);
    return [];
  }

  if (!data) return [];

  // Group by field_key to remove duplicates
  const uniqueFieldsMap = new Map<string, any>();
  data.forEach((field: any) => {
    if (!uniqueFieldsMap.has(field.field_key)) {
      uniqueFieldsMap.set(field.field_key, field);
    }
  });

  return Array.from(uniqueFieldsMap.values()).map(f => {
    let dt: 'text' | 'date' | 'badge' | 'user' | 'number' | 'boolean' | 'link' | 'custom' = "text";
    if (f.field_type === "DATE") dt = "date";
    if (f.field_type === "NUMBER") dt = "number";
    if (f.field_type === "URL") dt = "link";
    if (f.field_type === "CHECKBOX") dt = "boolean";
    if (f.field_type === "SELECT") dt = "badge";
    if (f.field_type === "USER") dt = "user";

    return {
      field_key: f.field_key,
      display_name: f.field_name,
      data_type: dt,
      is_default: false,
      default_width: 150
    };
  });
}
