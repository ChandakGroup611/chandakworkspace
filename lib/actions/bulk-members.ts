"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { hasAnyPermission, hasPermission } from "@/lib/permissions";
import { can } from "@/lib/permissions/module-access";
import { getVisibleWorkspaces } from "@/lib/repositories/workspaces";
import { getModuleScopedUsers } from "@/lib/permissions/module-users";
import { checkWorkspaceUserDependencies } from "@/lib/actions/dependencies";
import { HierarchyManager } from "@/lib/services/HierarchyManager";
import {
  logActivityEvent,
  updateTaskAssignees,
  updateTaskWatchers,
} from "@/lib/actions/tasks";

export type BulkRecordType = "WORKSPACE" | "SUB_WORKSPACE" | "TASK" | "SUB_TASK";
export type MultiUpdateMode = "none" | "add" | "remove" | "replace";

export interface BulkMemberRecord {
  id: string;
  entityType: BulkRecordType;
  code: string;
  title: string;
  parentId: string | null;
  parentLabel: string;
  workspaceId: string;
  rootWorkspaceId: string;
  rootWorkspaceName: string;
  statusName: string | null;
  statusColor: string | null;
  primaryUserId: string | null;
  memberIds: string[];
  managerIds: string[];
  executorIds: string[];
  watcherIds: string[];
}

export interface BulkMemberUserOption {
  id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  department_name?: string | null;
  designation_name?: string | null;
}

export interface BulkUpdateMembersPayload {
  targets: { id: string; entityType: BulkRecordType }[];
  workspaceChanges?: {
    membersMode: MultiUpdateMode;
    memberIds: string[];
    managersMode: "none" | "add" | "remove";
    managerIds: string[];
    ownerMode: "none" | "set";
    ownerId?: string;
  };
  taskChanges?: {
    primaryMode: "none" | "set";
    primaryAssigneeId?: string;
    executorsMode: MultiUpdateMode;
    executorIds: string[];
    watchersMode: MultiUpdateMode;
    watcherIds: string[];
  };
}

export interface BulkUpdateItemError {
  id: string;
  entityType: BulkRecordType;
  label: string;
  reason: string;
}

export interface BulkUpdateMembersResult {
  success: boolean;
  error?: string;
  updatedCount: number;
  unchangedCount?: number;
  skippedCount: number;
  warnings: BulkUpdateItemError[];
  errors: BulkUpdateItemError[];
}

const LEADER_ROLES = new Set([
  "manager",
  "owner",
  "WORKSPACE_MANAGER",
  "WORKSPACE_OWNER",
]);

function applyMultiMode(
  existing: string[],
  mode: MultiUpdateMode,
  inputIds: string[],
  activeUserSet: Set<string>
): string[] {
  const cleanExisting = Array.from(new Set(existing.filter(Boolean)));
  const cleanActiveInputs = Array.from(
    new Set(inputIds.filter((id) => activeUserSet.has(id)))
  );

  if (mode === "none") return cleanExisting;
  if (mode === "add") {
    return Array.from(new Set([...cleanExisting, ...cleanActiveInputs]));
  }
  if (mode === "remove") {
    const removeSet = new Set(inputIds);
    return cleanExisting.filter((id) => !removeSet.has(id));
  }
  // replace: preserve existing active/inactive only from incoming selection
  return cleanActiveInputs;
}

function splitTaskParticipants(participants: unknown): {
  executorIds: string[];
  watcherIds: string[];
} {
  const rows = Array.isArray(participants) ? participants : [];
  const executorSet = new Set<string>();
  const watcherSet = new Set<string>();
  for (const row of rows as { user_id?: string; participation_role?: string }[]) {
    if (!row?.user_id) continue;
    if (row.participation_role === "WATCHER") {
      watcherSet.add(row.user_id);
    } else {
      executorSet.add(row.user_id);
    }
  }
  return {
    executorIds: Array.from(executorSet),
    watcherIds: Array.from(watcherSet),
  };
}

async function canCallerManageWorkspace(
  userId: string,
  workspaceId: string,
  wsOwnerId: string | null | undefined,
  globalWsAdmin: boolean,
  wsMemberRole?: string | null
): Promise<boolean> {
  if (globalWsAdmin) return true;
  if (wsOwnerId === userId) return true;
  if (wsMemberRole && LEADER_ROLES.has(wsMemberRole)) return true;

  if (
    await can(userId, "TASK_WORKFLOW", "WORKSPACES_UPDATE", {
      workspace_id: workspaceId,
    })
  ) {
    return true;
  }

  const { data: member } = await supabaseAdmin
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("is_deleted", false)
    .maybeSingle();

  return Boolean(member?.role && LEADER_ROLES.has(member.role));
}

async function enrollUsersInAncestorWorkspaces(
  workspaceId: string,
  userIds: string[],
  parentMap: Map<string, string | null>
) {
  if (userIds.length === 0) return;

  const ancestorIds: string[] = [];
  let cursor = parentMap.get(workspaceId) ?? null;
  const seen = new Set<string>([workspaceId]);
  while (cursor && !seen.has(cursor) && ancestorIds.length < 50) {
    seen.add(cursor);
    ancestorIds.push(cursor);
    cursor = parentMap.get(cursor) ?? null;
  }

  if (ancestorIds.length === 0) return;

  const { data: existingRows } = await supabaseAdmin
    .from("workspace_members")
    .select("workspace_id, user_id, is_deleted")
    .in("workspace_id", ancestorIds)
    .in("user_id", userIds);

  const existingActive = new Set(
    (existingRows || [])
      .filter((r: any) => !r.is_deleted)
      .map((r: any) => `${r.workspace_id}:${r.user_id}`)
  );

  const rowsToUpsert: {
    workspace_id: string;
    user_id: string;
    role: string;
    is_deleted: boolean;
  }[] = [];

  for (const ancId of ancestorIds) {
    for (const uid of userIds) {
      if (!existingActive.has(`${ancId}:${uid}`)) {
        rowsToUpsert.push({
          workspace_id: ancId,
          user_id: uid,
          role: "member",
          is_deleted: false,
        });
      }
    }
  }

  if (rowsToUpsert.length > 0) {
    await supabaseAdmin
      .from("workspace_members")
      .upsert(rowsToUpsert, { onConflict: "workspace_id,user_id" });
  }
}

async function cascadeRemoveUsersFromWorkspaceTasks(
  workspaceId: string,
  removedUserIds: string[]
) {
  if (removedUserIds.length === 0) return;

  let targetWorkspaceIds = [workspaceId];
  try {
    const descendants = await HierarchyManager.getDescendants("WORKSPACE", workspaceId);
    if (descendants && descendants.length > 0) {
      targetWorkspaceIds = Array.from(new Set([workspaceId, ...descendants]));
    }
  } catch (err) {
    console.warn("[BulkMembers] Hierarchy descendant fallback:", err);
  }

  const { data: wsTasks } = await supabaseAdmin
    .from("tasks")
    .select("id")
    .in("workspace_id", targetWorkspaceIds)
    .eq("is_deleted", false);

  const taskIds = (wsTasks || []).map((t: any) => t.id);
  if (taskIds.length === 0) return;

  for (let i = 0; i < taskIds.length; i += 100) {
    const chunk = taskIds.slice(i, i + 100);
    await Promise.all([
      supabaseAdmin
        .from("task_participants")
        .delete()
        .in("task_id", chunk)
        .in("user_id", removedUserIds),
      supabaseAdmin
        .from("task_watchers")
        .delete()
        .in("task_id", chunk)
        .in("user_id", removedUserIds),
      supabaseAdmin
        .from("tasks")
        .update({ assigned_to: null, updated_at: new Date().toISOString() })
        .in("id", chunk)
        .in("assigned_to", removedUserIds),
    ]);
  }
}

function collectDescendantIds(
  rootId: string,
  childrenMap: Map<string, string[]>
): string[] {
  const result: string[] = [];
  const seen = new Set<string>([rootId]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const childId of childrenMap.get(cur) || []) {
      if (!seen.has(childId)) {
        seen.add(childId);
        result.push(childId);
        queue.push(childId);
      }
    }
  }
  return result;
}

function computeEligibleHierarchyUsers(
  workspaceId: string,
  wsMetaMap: Map<string, { ownerId: string | null; parentId: string | null }>,
  wsMembersMap: Map<string, Set<string>>,
  activeUserSet: Set<string>
): Set<string> {
  const eligible = new Set<string>();
  let cursor: string | null = workspaceId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor) && seen.size < 50) {
    seen.add(cursor);
    const meta = wsMetaMap.get(cursor);
    if (meta?.ownerId && activeUserSet.has(meta.ownerId)) {
      eligible.add(meta.ownerId);
    }
    const direct = wsMembersMap.get(cursor);
    if (direct) {
      for (const uid of direct) {
        if (activeUserSet.has(uid)) {
          eligible.add(uid);
        }
      }
    }
    cursor = meta?.parentId ?? null;
  }
  return eligible;
}

function sameIdSet(a: string[], b: string[]): boolean {
  const setA = new Set(a.filter(Boolean));
  const setB = new Set(b.filter(Boolean));
  if (setA.size !== setB.size) return false;
  for (const id of setA) {
    if (!setB.has(id)) return false;
  }
  return true;
}

/**
 * Loads editable Workspaces, Sub-workspaces, Tasks, Sub-tasks and active users
 * for the Bulk Update Members console, strictly filtering records to those the caller can edit
 * and computing Workspace/Sub-workspace hierarchy eligible users for Tasks & Sub-tasks.
 */
export async function fetchBulkMembersConsoleData(): Promise<{
  error?: string;
  records: BulkMemberRecord[];
  users: BulkMemberUserOption[];
  workspaces: { id: string; name: string; parent_workspace_id: string | null }[];
  eligibleTaskUserIdsByWs: Record<string, string[]>;
  directMemberUserIdsByWs: Record<string, string[]>;
  userNamesById: Record<string, string>;
}> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      error: "Unauthenticated",
      records: [],
      users: [],
      workspaces: [],
      eligibleTaskUserIdsByWs: {},
      directMemberUserIdsByWs: {},
      userNamesById: {},
    };
  }

  const hasEntryPerm = await hasAnyPermission(user.id, [
    "SUPER_ADMIN",
    "TASKS_TRANSFER_VIEW",
    "WORKSPACES_UPDATE",
    "WORKSPACES_MANAGE",
    "TASKS_ASSIGN",
    "TASKS_MANAGE",
  ]);
  if (!hasEntryPerm) {
    return {
      error: "Unauthorized: Missing permission to bulk update members.",
      records: [],
      users: [],
      workspaces: [],
      eligibleTaskUserIdsByWs: {},
      directMemberUserIdsByWs: {},
      userNamesById: {},
    };
  }

  const [isSuperAdmin, wsManagePerm, wsUpdatePerm, taskManagePerm, taskAssignPerm] =
    await Promise.all([
      hasPermission(user.id, "SUPER_ADMIN"),
      hasPermission(user.id, "WORKSPACES_MANAGE"),
      hasPermission(user.id, "WORKSPACES_UPDATE"),
      hasPermission(user.id, "TASKS_MANAGE"),
      hasPermission(user.id, "TASKS_ASSIGN"),
    ]);

  const globalWsAdmin = isSuperAdmin || wsManagePerm || wsUpdatePerm;
  const globalTaskAssign = isSuperAdmin || taskManagePerm || taskAssignPerm;

  const [visibleWorkspaces, moduleUsers, { data: allWsTree }] = await Promise.all([
    getVisibleWorkspaces(user.id, isSuperAdmin),
    getModuleScopedUsers("TASK_WORKFLOW", { includeSuperAdmins: true }),
    supabaseAdmin
      .from("workspaces")
      .select("id, workspace_owner_id, parent_workspace_id")
      .eq("is_deleted", false),
  ]);

  const wsList = visibleWorkspaces || [];
  const wsMap = new Map<string, any>();
  wsList.forEach((w: any) => wsMap.set(w.id, w));

  const allWsMetaMap = new Map<string, { ownerId: string | null; parentId: string | null }>();
  for (const w of allWsTree || []) {
    allWsMetaMap.set(w.id, {
      ownerId: w.workspace_owner_id || null,
      parentId: w.parent_workspace_id || null,
    });
  }

  const getRootWs = (wsId: string) => {
    let cur = wsMap.get(wsId);
    const guard = new Set<string>();
    while (cur && cur.parent_workspace_id && !guard.has(cur.id)) {
      guard.add(cur.id);
      const parent = wsMap.get(cur.parent_workspace_id);
      if (!parent) break;
      cur = parent;
    }
    return cur || wsMap.get(wsId);
  };

  const wsIds = wsList.map((w: any) => w.id);

  // Include all ancestor workspace IDs so hierarchy member resolution stays complete
  const memberFetchWsSet = new Set<string>(wsIds);
  for (const wsId of wsIds) {
    let cursor = allWsMetaMap.get(wsId)?.parentId ?? null;
    const seen = new Set<string>([wsId]);
    while (cursor && !seen.has(cursor) && seen.size < 50) {
      seen.add(cursor);
      memberFetchWsSet.add(cursor);
      cursor = allWsMetaMap.get(cursor)?.parentId ?? null;
    }
  }
  const memberFetchWsIds = Array.from(memberFetchWsSet);

  // Fetch active workspace_members explicitly so deleted rows are excluded
  const wsMembersByWs = new Map<string, { user_id: string; role: string }[]>();
  const wsMemberIdSetByWs = new Map<string, Set<string>>();
  for (let i = 0; i < memberFetchWsIds.length; i += 100) {
    const chunk = memberFetchWsIds.slice(i, i + 100);
    const { data: members } = await supabaseAdmin
      .from("workspace_members")
      .select("workspace_id, user_id, role")
      .in("workspace_id", chunk)
      .eq("is_deleted", false);

    (members || []).forEach((m: any) => {
      const arr = wsMembersByWs.get(m.workspace_id) || [];
      arr.push({ user_id: m.user_id, role: m.role });
      wsMembersByWs.set(m.workspace_id, arr);

      const idSet = wsMemberIdSetByWs.get(m.workspace_id) || new Set<string>();
      idSet.add(m.user_id);
      wsMemberIdSetByWs.set(m.workspace_id, idSet);
    });
  }

  // Fetch tasks & sub-tasks inside visible workspaces (paginated to avoid 1000-row cap)
  let rawTasks: any[] = [];
  for (let i = 0; i < wsIds.length; i += 50) {
    const chunk = wsIds.slice(i, i + 50);
    let offset = 0;
    while (true) {
      const { data: tasksChunk } = await supabaseAdmin
        .from("tasks")
        .select(
          `
          id,
          subject,
          task_code,
          workspace_id,
          parent_task_id,
          assigned_to,
          owner_id,
          created_by,
          created_at,
          status:status_master!tasks_status_id_fkey(status_name, status_color),
          parent_task:tasks!parent_task_id(subject, task_code),
          assignees:task_participants(user_id, participation_role)
        `
        )
        .in("workspace_id", chunk)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .range(offset, offset + 999);

      if (!tasksChunk || tasksChunk.length === 0) break;
      rawTasks = rawTasks.concat(tasksChunk);
      if (tasksChunk.length < 1000) break;
      offset += 1000;
    }
  }

  const wsLeaderIds = new Set<string>();
  const editableWorkspaceIds = new Set<string>();

  await Promise.all(
    wsList.map(async (w: any) => {
      const members = wsMembersByWs.get(w.id) || [];
      const myMember = members.find((m) => m.user_id === user.id);
      if (w.owner_id === user.id || (myMember && LEADER_ROLES.has(myMember.role))) {
        wsLeaderIds.add(w.id);
      }
      const editableWs = await canCallerManageWorkspace(
        user.id,
        w.id,
        w.owner_id,
        globalWsAdmin,
        myMember?.role
      );
      if (editableWs) {
        editableWorkspaceIds.add(w.id);
      }
    })
  );

  // Inherit leader status down from ancestor workspaces when caller leads an ancestor
  const wsHasAncestorLeader = (wsId: string): boolean => {
    let cursor: string | null = wsId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor) && seen.size < 50) {
      seen.add(cursor);
      if (wsLeaderIds.has(cursor)) return true;
      const meta = allWsMetaMap.get(cursor);
      if (meta?.ownerId === user.id) return true;
      const ancMembers = wsMembersByWs.get(cursor) || [];
      if (ancMembers.some((m) => m.user_id === user.id && LEADER_ROLES.has(m.role))) {
        return true;
      }
      cursor = meta?.parentId ?? null;
    }
    return false;
  };

  const records: BulkMemberRecord[] = [];

  for (const w of wsList) {
    if (!editableWorkspaceIds.has(w.id)) continue;

    const isSub = Boolean(w.parent_workspace_id);
    const members = wsMembersByWs.get(w.id) || [];
    const rootWs = getRootWs(w.id);
    const parentWs = w.parent_workspace_id ? wsMap.get(w.parent_workspace_id) : null;
    const statusObj = Array.isArray(w.status) ? w.status[0] : w.status;

    records.push({
      id: w.id,
      entityType: isSub ? "SUB_WORKSPACE" : "WORKSPACE",
      code: w.code || "",
      title: w.name || "Untitled Workspace",
      parentId: w.parent_workspace_id || null,
      parentLabel: parentWs?.name || "Root workspace",
      workspaceId: w.id,
      rootWorkspaceId: rootWs?.id || w.id,
      rootWorkspaceName: rootWs?.name || w.name || "Workspace",
      statusName: statusObj?.name || null,
      statusColor: statusObj?.status_color || null,
      primaryUserId: w.owner_id || null,
      memberIds: Array.from(new Set(members.map((m) => m.user_id))),
      managerIds: Array.from(
        new Set(members.filter((m) => LEADER_ROLES.has(m.role)).map((m) => m.user_id))
      ),
      executorIds: [],
      watcherIds: [],
    });
  }

  for (const t of rawTasks) {
    const isTaskOwnerOrCreator =
      t.assigned_to === user.id || t.owner_id === user.id || t.created_by === user.id;
    const isLeader = t.workspace_id ? wsHasAncestorLeader(t.workspace_id) : false;

    if (!globalTaskAssign && !isLeader && !isTaskOwnerOrCreator) {
      continue;
    }

    const ws = t.workspace_id ? wsMap.get(t.workspace_id) : null;
    const rootWs = t.workspace_id ? getRootWs(t.workspace_id) : null;
    const parentTask = Array.isArray(t.parent_task) ? t.parent_task[0] : t.parent_task;
    const statusObj = Array.isArray(t.status) ? t.status[0] : t.status;
    const { executorIds, watcherIds } = splitTaskParticipants(t.assignees);

    const isSubTask = Boolean(t.parent_task_id);
    const parentLabel = isSubTask
      ? `${ws?.name ? `${ws.name} › ` : ""}${parentTask?.subject || parentTask?.task_code || "Parent task"}`
      : ws?.name || "Workspace";

    records.push({
      id: t.id,
      entityType: isSubTask ? "SUB_TASK" : "TASK",
      code: t.task_code || "",
      title: t.subject || "Untitled Task",
      parentId: t.parent_task_id || t.workspace_id || null,
      parentLabel,
      workspaceId: t.workspace_id || "",
      rootWorkspaceId: rootWs?.id || t.workspace_id || "",
      rootWorkspaceName: rootWs?.name || ws?.name || "Workspace",
      statusName: statusObj?.status_name || null,
      statusColor: statusObj?.status_color || null,
      primaryUserId: t.assigned_to || null,
      memberIds: [],
      managerIds: [],
      executorIds,
      watcherIds,
    });
  }

  const mappedUsers: BulkMemberUserOption[] = (moduleUsers || []).map((u: any) => ({
    id: u.id,
    full_name: u.full_name || u.email || "Unknown user",
    email: u.email || "",
    avatar_url: u.avatar_url || null,
    department_name: u.department_name || null,
    designation_name: u.designation_name || null,
  }));

  const activeUserSet = new Set<string>(mappedUsers.map((u) => u.id));
  const userNamesById: Record<string, string> = {};
  for (const u of mappedUsers) {
    userNamesById[u.id] = u.full_name;
  }

  // Resolve names for any inactive or cross-module assignees/members shown in the grid
  const missingNameIds = new Set<string>();
  for (const r of records) {
    for (const uid of [
      r.primaryUserId,
      ...r.memberIds,
      ...r.managerIds,
      ...r.executorIds,
      ...r.watcherIds,
    ]) {
      if (uid && !userNamesById[uid]) missingNameIds.add(uid);
    }
  }
  if (missingNameIds.size > 0) {
    const idList = Array.from(missingNameIds);
    for (let i = 0; i < idList.length; i += 200) {
      const { data: extraUsers } = await supabaseAdmin
        .from("user_master")
        .select("id, full_name, email")
        .in("id", idList.slice(i, i + 200));
      for (const eu of extraUsers || []) {
        userNamesById[eu.id] = eu.full_name || eu.email || "User";
      }
    }
  }

  // Compute eligible hierarchy users (Workspace + Sub-workspace chain) per workspaceId
  const eligibleTaskUserIdsByWs: Record<string, string[]> = {};
  const directMemberUserIdsByWs: Record<string, string[]> = {};
  for (const wsId of memberFetchWsIds) {
    const eligible = computeEligibleHierarchyUsers(
      wsId,
      allWsMetaMap,
      wsMemberIdSetByWs,
      activeUserSet
    );
    eligibleTaskUserIdsByWs[wsId] = Array.from(eligible);

    const directSet = new Set<string>();
    const meta = allWsMetaMap.get(wsId);
    if (meta?.ownerId && activeUserSet.has(meta.ownerId)) {
      directSet.add(meta.ownerId);
    }
    for (const uid of wsMemberIdSetByWs.get(wsId) || []) {
      if (activeUserSet.has(uid)) directSet.add(uid);
    }
    directMemberUserIdsByWs[wsId] = Array.from(directSet);
  }

  return {
    records,
    users: mappedUsers,
    workspaces: wsList.map((w: any) => ({
      id: w.id,
      name: w.name,
      parent_workspace_id: w.parent_workspace_id || null,
    })),
    eligibleTaskUserIdsByWs,
    directMemberUserIdsByWs,
    userNamesById,
  };
}

/**
 * Applies role-aware bulk member updates across Workspaces, Sub-workspaces, Tasks, and Sub-tasks.
 * Enforces Workspace/Sub-workspace hierarchy membership for Tasks & Sub-tasks, dependency checks,
 * ancestor auto-enrollment for Sub-workspaces, and audit trails.
 */
export async function bulkUpdateMembersAction(
  payload: BulkUpdateMembersPayload
): Promise<BulkUpdateMembersResult> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false,
      error: "Unauthenticated",
      updatedCount: 0,
      unchangedCount: 0,
      skippedCount: 0,
      warnings: [],
      errors: [],
    };
  }

  if (!payload?.targets || payload.targets.length === 0) {
    return {
      success: false,
      error: "Select at least one record to update.",
      updatedCount: 0,
      unchangedCount: 0,
      skippedCount: 0,
      warnings: [],
      errors: [],
    };
  }

  const activeUsers = await getModuleScopedUsers("TASK_WORKFLOW", { includeSuperAdmins: true });
  const activeUserSet = new Set<string>((activeUsers || []).map((u: any) => u.id));
  const userNameMap = new Map<string, string>(
    (activeUsers || []).map((u: any) => [u.id, u.full_name || u.email || u.id])
  );

  const [isSuperAdmin, wsManagePerm, wsUpdatePerm] = await Promise.all([
    hasPermission(user.id, "SUPER_ADMIN"),
    hasPermission(user.id, "WORKSPACES_MANAGE"),
    hasPermission(user.id, "WORKSPACES_UPDATE"),
  ]);
  const globalWsAdmin = isSuperAdmin || wsManagePerm || wsUpdatePerm;

  // Load workspace tree & active workspace memberships for hierarchy checks & cascading
  const [{ data: allWsTreeRows }, { data: allActiveWsMembers }] = await Promise.all([
    supabaseAdmin
      .from("workspaces")
      .select("id, workspace_owner_id, parent_workspace_id")
      .eq("is_deleted", false),
    supabaseAdmin
      .from("workspace_members")
      .select("workspace_id, user_id")
      .eq("is_deleted", false),
  ]);

  const wsParentMap = new Map<string, string | null>();
  const wsMetaMap = new Map<string, { ownerId: string | null; parentId: string | null }>();
  const wsChildrenMap = new Map<string, string[]>();
  for (const w of allWsTreeRows || []) {
    wsParentMap.set(w.id, w.parent_workspace_id || null);
    wsMetaMap.set(w.id, {
      ownerId: w.workspace_owner_id || null,
      parentId: w.parent_workspace_id || null,
    });
    if (w.parent_workspace_id) {
      const children = wsChildrenMap.get(w.parent_workspace_id) || [];
      children.push(w.id);
      wsChildrenMap.set(w.parent_workspace_id, children);
    }
  }

  const wsDirectMemberSetMap = new Map<string, Set<string>>();
  for (const m of allActiveWsMembers || []) {
    const set = wsDirectMemberSetMap.get(m.workspace_id) || new Set<string>();
    set.add(m.user_id);
    wsDirectMemberSetMap.set(m.workspace_id, set);
  }

  const warnings: BulkUpdateItemError[] = [];
  const errors: BulkUpdateItemError[] = [];
  let updatedCount = 0;
  let unchangedCount = 0;
  let skippedCount = 0;

  const wsTargets = payload.targets.filter(
    (t) => t.entityType === "WORKSPACE" || t.entityType === "SUB_WORKSPACE"
  );
  const taskTargets = payload.targets.filter(
    (t) => t.entityType === "TASK" || t.entityType === "SUB_TASK"
  );

  // 1. Process Workspaces & Sub-workspaces
  const wsChanges = payload.workspaceChanges;
  const hasWsChanges =
    wsChanges &&
    (wsChanges.membersMode !== "none" ||
      wsChanges.managersMode !== "none" ||
      (wsChanges.ownerMode === "set" && Boolean(wsChanges.ownerId)));

  if (wsTargets.length > 0 && hasWsChanges && wsChanges) {
    const wsIds = wsTargets.map((t) => t.id);
    const { data: wsRows } = await supabaseAdmin
      .from("workspaces")
      .select("id, workspace_name, workspace_owner_id, parent_workspace_id")
      .in("id", wsIds)
      .eq("is_deleted", false);

    const wsById = new Map<string, any>((wsRows || []).map((w: any) => [w.id, w]));

    const { data: memberRows } = await supabaseAdmin
      .from("workspace_members")
      .select("id, workspace_id, user_id, role, is_deleted")
      .in("workspace_id", wsIds);

    const membersByWs = new Map<string, any[]>();
    (memberRows || []).forEach((m: any) => {
      const list = membersByWs.get(m.workspace_id) || [];
      list.push(m);
      membersByWs.set(m.workspace_id, list);
    });

    for (const target of wsTargets) {
      const ws = wsById.get(target.id);
      const label = ws?.workspace_name || target.id;
      if (!ws) {
        skippedCount++;
        errors.push({
          id: target.id,
          entityType: target.entityType,
          label,
          reason: "Workspace or sub-workspace no longer exists.",
        });
        continue;
      }

      const rawMembers = membersByWs.get(ws.id) || [];
      const activeMembers = rawMembers.filter((m) => !m.is_deleted);
      const myMember = activeMembers.find((m) => m.user_id === user.id);

      const allowed = await canCallerManageWorkspace(
        user.id,
        ws.id,
        ws.workspace_owner_id,
        globalWsAdmin,
        myMember?.role
      );
      if (!allowed) {
        skippedCount++;
        errors.push({
          id: target.id,
          entityType: target.entityType,
          label,
          reason: "You do not have permission to update members on this workspace.",
        });
        continue;
      }

      const nextOwnerId =
        wsChanges.ownerMode === "set" && wsChanges.ownerId && activeUserSet.has(wsChanges.ownerId)
          ? wsChanges.ownerId
          : ws.workspace_owner_id || null;

      const prevRoleMap = new Map<string, string>();
      const roleMap = new Map<string, string>();
      rawMembers.forEach((m) => {
        if (!m.is_deleted) {
          const r = m.role || "member";
          prevRoleMap.set(m.user_id, r);
          roleMap.set(m.user_id, r);
        }
      });

      const currentMemberIds = activeMembers.map((m) => m.user_id as string);
      let nextMemberIds = applyMultiMode(
        currentMemberIds,
        wsChanges.membersMode,
        wsChanges.memberIds,
        activeUserSet
      );

      // Apply manager additions/removals
      if (wsChanges.managersMode === "add") {
        for (const uid of wsChanges.managerIds) {
          if (!activeUserSet.has(uid)) continue;
          if (!nextMemberIds.includes(uid)) nextMemberIds.push(uid);
          roleMap.set(uid, "manager");
        }
      } else if (wsChanges.managersMode === "remove") {
        const demoteSet = new Set(wsChanges.managerIds);
        for (const uid of demoteSet) {
          if (uid === nextOwnerId) {
            warnings.push({
              id: ws.id,
              entityType: target.entityType,
              label,
              reason: `Kept workspace owner (${userNameMap.get(uid) || "Owner"}) as manager.`,
            });
          } else if (roleMap.has(uid)) {
            roleMap.set(uid, "member");
          }
        }
      }

      // Workspace Owner is always retained as manager
      if (nextOwnerId) {
        if (!nextMemberIds.includes(nextOwnerId)) {
          if (
            (wsChanges.membersMode === "remove" && wsChanges.memberIds.includes(nextOwnerId)) ||
            (wsChanges.membersMode === "replace" && !wsChanges.memberIds.includes(nextOwnerId))
          ) {
            warnings.push({
              id: ws.id,
              entityType: target.entityType,
              label,
              reason: `Kept workspace owner (${userNameMap.get(nextOwnerId) || "Owner"}) enrolled.`,
            });
          }
          nextMemberIds.push(nextOwnerId);
        }
        roleMap.set(nextOwnerId, "manager");
      }

      nextMemberIds = Array.from(new Set(nextMemberIds)).filter(Boolean);
      const nextMemberSet = new Set(nextMemberIds);
      const removedIds = currentMemberIds.filter((uid) => !nextMemberSet.has(uid));
      const addedIds = nextMemberIds.filter((uid) => !currentMemberIds.includes(uid));
      const ownerChanged = Boolean(nextOwnerId && nextOwnerId !== ws.workspace_owner_id);
      const rolesChanged = nextMemberIds.some(
        (uid) => (roleMap.get(uid) || "member") !== (prevRoleMap.get(uid) || "member")
      );

      if (!ownerChanged && removedIds.length === 0 && addedIds.length === 0 && !rolesChanged) {
        unchangedCount++;
        continue;
      }

      // Validate task & sub-workspace dependencies before removing any member
      if (removedIds.length > 0) {
        const deps = await checkWorkspaceUserDependencies(ws.id, removedIds);
        const blockingReasons: string[] = [];
        const blockedSet = new Set<string>();

        for (const uid of removedIds) {
          const res = deps[uid];
          if (res && res.type === "executive") {
            blockedSet.add(uid);
            const itemsPreview =
              res.blockingItems.length > 0
                ? res.blockingItems.slice(0, 3).join(", ")
                : `${res.blockingItems.length} active item(s)`;
            blockingReasons.push(`${userNameMap.get(uid) || uid}: ${itemsPreview}`);
          }
        }

        if (blockedSet.size > 0) {
          skippedCount++;
          errors.push({
            id: ws.id,
            entityType: target.entityType,
            label,
            reason: `Cannot remove: ${blockingReasons.join("; ")}. Reassign those items first.`,
          });
          continue;
        }
      }

      // Update workspace owner if changed
      if (ownerChanged) {
        const { error: ownerErr } = await supabaseAdmin
          .from("workspaces")
          .update({
            workspace_owner_id: nextOwnerId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", ws.id);

        if (ownerErr) {
          skippedCount++;
          errors.push({
            id: ws.id,
            entityType: target.entityType,
            label,
            reason: ownerErr.message,
          });
          continue;
        }
      }

      // Remove removed members (+ descendant sub-workspace memberships + tasks) & purge soft-deleted rows
      if (removedIds.length > 0) {
        const descendantIds = collectDescendantIds(ws.id, wsChildrenMap);
        const removeWsScope = [ws.id, ...descendantIds];
        for (let i = 0; i < removeWsScope.length; i += 100) {
          await supabaseAdmin
            .from("workspace_members")
            .delete()
            .in("workspace_id", removeWsScope.slice(i, i + 100))
            .in("user_id", removedIds);
        }

        await cascadeRemoveUsersFromWorkspaceTasks(ws.id, removedIds);

        // Sync in-memory maps so downstream tasks in the same batch see removals
        for (const rwsId of removeWsScope) {
          const set = wsDirectMemberSetMap.get(rwsId);
          if (set) {
            removedIds.forEach((uid) => set.delete(uid));
          }
        }
      }

      await supabaseAdmin
        .from("workspace_members")
        .delete()
        .eq("workspace_id", ws.id)
        .eq("is_deleted", true);

      // Upsert remaining / new members
      const upsertRows = nextMemberIds.map((uid) => ({
        workspace_id: ws.id,
        user_id: uid,
        role: roleMap.get(uid) || (uid === nextOwnerId ? "manager" : "member"),
        is_deleted: false,
      }));

      if (upsertRows.length > 0) {
        const { error: upsertErr } = await supabaseAdmin
          .from("workspace_members")
          .upsert(upsertRows, { onConflict: "workspace_id,user_id" });

        if (upsertErr) {
          skippedCount++;
          errors.push({
            id: ws.id,
            entityType: target.entityType,
            label,
            reason: upsertErr.message,
          });
          continue;
        }
      }

      // Sync in-memory maps so downstream tasks in the same batch see newly added members/owner
      wsDirectMemberSetMap.set(ws.id, new Set(nextMemberIds));
      if (ownerChanged) {
        wsMetaMap.set(ws.id, {
          ownerId: nextOwnerId,
          parentId: ws.parent_workspace_id || null,
        });
      }

      // Ensure added sub-workspace members are also enrolled in ancestor parent workspaces
      if (ws.parent_workspace_id && addedIds.length > 0) {
        await enrollUsersInAncestorWorkspaces(ws.id, addedIds, wsParentMap);
        let cursor = ws.parent_workspace_id as string | null;
        const seen = new Set<string>([ws.id]);
        while (cursor && !seen.has(cursor) && seen.size < 50) {
          seen.add(cursor);
          const ancSet = wsDirectMemberSetMap.get(cursor) || new Set<string>();
          addedIds.forEach((uid) => ancSet.add(uid));
          wsDirectMemberSetMap.set(cursor, ancSet);
          cursor = wsParentMap.get(cursor) ?? null;
        }
      }

      await logActivityEvent(
        "WORKSPACE",
        ws.id,
        "BULK_MEMBERS_UPDATE",
        { member_count: currentMemberIds.length },
        { member_count: nextMemberIds.length, owner_id: nextOwnerId },
        user.id
      );

      updatedCount++;
    }
  }

  // 2. Process Tasks & Sub-tasks (with strict Workspace / Sub-workspace hierarchy enforcement)
  const taskChanges = payload.taskChanges;
  const hasTaskChanges =
    taskChanges &&
    ((taskChanges.primaryMode === "set" && Boolean(taskChanges.primaryAssigneeId)) ||
      taskChanges.executorsMode !== "none" ||
      taskChanges.watchersMode !== "none");

  if (taskTargets.length > 0 && hasTaskChanges && taskChanges) {
    const taskIds = taskTargets.map((t) => t.id);
    const { data: taskRows } = await supabaseAdmin
      .from("tasks")
      .select(
        `
        id,
        subject,
        task_code,
        workspace_id,
        assigned_to,
        task_participants(user_id, participation_role)
      `
      )
      .in("id", taskIds)
      .eq("is_deleted", false);

    const taskById = new Map<string, any>((taskRows || []).map((t: any) => [t.id, t]));
    const hierarchyEligibleCache = new Map<string, Set<string>>();

    for (const target of taskTargets) {
      const task = taskById.get(target.id);
      const label = task ? `${task.task_code ? `${task.task_code} · ` : ""}${task.subject}` : target.id;
      if (!task) {
        skippedCount++;
        errors.push({
          id: target.id,
          entityType: target.entityType,
          label,
          reason: "Task or sub-task no longer exists.",
        });
        continue;
      }

      let wsEligibleSet = activeUserSet;
      if (task.workspace_id) {
        if (!hierarchyEligibleCache.has(task.workspace_id)) {
          hierarchyEligibleCache.set(
            task.workspace_id,
            computeEligibleHierarchyUsers(
              task.workspace_id,
              wsMetaMap,
              wsDirectMemberSetMap,
              activeUserSet
            )
          );
        }
        wsEligibleSet = hierarchyEligibleCache.get(task.workspace_id)!;
      }

      const {
        executorIds: currentExecutors,
        watcherIds: currentWatchers,
      } = splitTaskParticipants(task.task_participants);

      // Validate Primary Assignee against task's Workspace/Sub-workspace hierarchy
      let primaryCandidate: string | undefined = undefined;
      if (taskChanges.primaryMode === "set" && taskChanges.primaryAssigneeId) {
        if (!activeUserSet.has(taskChanges.primaryAssigneeId)) {
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: "Selected Primary Assignee is inactive or deleted.",
          });
          continue;
        }
        if (!wsEligibleSet.has(taskChanges.primaryAssigneeId)) {
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: `${userNameMap.get(taskChanges.primaryAssigneeId) || "Selected user"} is not a member of this task's Workspace / Sub-workspace hierarchy.`,
          });
          continue;
        }
        primaryCandidate = taskChanges.primaryAssigneeId;
      }

      const effectivePrimary = primaryCandidate ?? task.assigned_to ?? null;

      // Filter / validate Executives against hierarchy on add / replace
      let eligibleExecutorInputs = taskChanges.executorIds;
      if (taskChanges.executorsMode === "add") {
        const ineligible = taskChanges.executorIds.filter((uid) => !wsEligibleSet.has(uid));
        eligibleExecutorInputs = taskChanges.executorIds.filter((uid) => wsEligibleSet.has(uid));
        if (ineligible.length > 0) {
          const names = ineligible.map((uid) => userNameMap.get(uid) || uid).join(", ");
          if (
            eligibleExecutorInputs.length === 0 &&
            !primaryCandidate &&
            taskChanges.watchersMode === "none"
          ) {
            skippedCount++;
            errors.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: `Not a member of this task's Workspace / Sub-workspace hierarchy: ${names}.`,
            });
            continue;
          }
          warnings.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: `Skipped non-hierarchy member(s) for Executives: ${names}.`,
          });
        }
      } else if (taskChanges.executorsMode === "replace") {
        const ineligible = taskChanges.executorIds.filter((uid) => !wsEligibleSet.has(uid));
        if (ineligible.length > 0) {
          const names = ineligible.map((uid) => userNameMap.get(uid) || uid).join(", ");
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: `Cannot replace Executives — not in this task's Workspace / Sub-workspace hierarchy: ${names}.`,
          });
          continue;
        }
      }

      let nextExecutors = applyMultiMode(
        currentExecutors,
        taskChanges.executorsMode,
        eligibleExecutorInputs,
        taskChanges.executorsMode === "remove" ? activeUserSet : wsEligibleSet
      );

      // Primary Assignee stays implicitly an Executor if newly set (or guard against removing unchanged Primary)
      if (primaryCandidate && !nextExecutors.includes(primaryCandidate)) {
        nextExecutors = [...nextExecutors, primaryCandidate];
      } else if (
        !primaryCandidate &&
        effectivePrimary &&
        taskChanges.executorsMode === "remove" &&
        taskChanges.executorIds.includes(effectivePrimary) &&
        currentExecutors.includes(effectivePrimary) &&
        !nextExecutors.includes(effectivePrimary)
      ) {
        nextExecutors = [...nextExecutors, effectivePrimary];
        warnings.push({
          id: task.id,
          entityType: target.entityType,
          label,
          reason: `Kept ${userNameMap.get(effectivePrimary) || "Primary Assignee"} as Executive because they are still the Primary Assignee.`,
        });
      }

      const primaryChanged = Boolean(primaryCandidate && primaryCandidate !== task.assigned_to);
      const executorsChanged =
        (taskChanges.executorsMode !== "none" || Boolean(primaryCandidate)) &&
        !sameIdSet(nextExecutors, currentExecutors);

      if (primaryChanged || executorsChanged) {
        if (!effectivePrimary && nextExecutors.length === 0) {
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: "Task must keep at least one Primary Assignee or Executive.",
          });
          continue;
        }

        try {
          const assignRes = await updateTaskAssignees(
            task.id,
            task.workspace_id || "",
            nextExecutors,
            primaryCandidate
          );
          if (assignRes && assignRes.error) {
            skippedCount++;
            errors.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: assignRes.error,
            });
            continue;
          }
        } catch (err: any) {
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: err?.message || "Failed to update task assignees.",
          });
          continue;
        }
      }

      // Filter / validate Watchers against hierarchy on add / replace
      let eligibleWatcherInputs = taskChanges.watcherIds;
      if (taskChanges.watchersMode === "add") {
        const ineligible = taskChanges.watcherIds.filter((uid) => !wsEligibleSet.has(uid));
        eligibleWatcherInputs = taskChanges.watcherIds.filter((uid) => wsEligibleSet.has(uid));
        if (ineligible.length > 0) {
          const names = ineligible.map((uid) => userNameMap.get(uid) || uid).join(", ");
          if (
            eligibleWatcherInputs.length === 0 &&
            !primaryChanged &&
            !executorsChanged
          ) {
            skippedCount++;
            errors.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: `Not a member of this task's Workspace / Sub-workspace hierarchy: ${names}.`,
            });
            continue;
          }
          warnings.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: `Skipped non-hierarchy member(s) for Watchers: ${names}.`,
          });
        }
      } else if (taskChanges.watchersMode === "replace") {
        const ineligible = taskChanges.watcherIds.filter((uid) => !wsEligibleSet.has(uid));
        if (ineligible.length > 0) {
          const names = ineligible.map((uid) => userNameMap.get(uid) || uid).join(", ");
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: `Cannot replace Watchers — not in this task's Workspace / Sub-workspace hierarchy: ${names}.`,
          });
          continue;
        }
      }

      let nextWatchers = applyMultiMode(
        currentWatchers,
        taskChanges.watchersMode,
        eligibleWatcherInputs,
        taskChanges.watchersMode === "remove" ? activeUserSet : wsEligibleSet
      );

      // Avoid overwriting active EXECUTOR/Primary role into WATCHER on the unique (task_id, user_id) key
      const executorSetAfter = new Set([
        ...nextExecutors,
        ...(effectivePrimary ? [effectivePrimary] : []),
      ]);
      const skippedPromotedWatchers = nextWatchers.filter((uid) => executorSetAfter.has(uid));
      nextWatchers = nextWatchers.filter((uid) => !executorSetAfter.has(uid));

      if (skippedPromotedWatchers.length > 0 && taskChanges.watchersMode === "add") {
        warnings.push({
          id: task.id,
          entityType: target.entityType,
          label,
          reason: `Kept ${skippedPromotedWatchers
            .map((uid) => userNameMap.get(uid) || uid)
            .join(", ")} as Executive/Primary instead of downgrading to Watcher.`,
        });
      }

      const watchersChanged =
        taskChanges.watchersMode !== "none" && !sameIdSet(nextWatchers, currentWatchers);

      if (watchersChanged) {
        try {
          const watchRes = await updateTaskWatchers(
            task.id,
            task.workspace_id || "",
            nextWatchers
          );
          if (watchRes && watchRes.error) {
            skippedCount++;
            errors.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: watchRes.error,
            });
            continue;
          }
        } catch (err: any) {
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: err?.message || "Failed to update task watchers.",
          });
          continue;
        }
      }

      if (primaryChanged || executorsChanged || watchersChanged) {
        updatedCount++;
      } else {
        unchangedCount++;
      }
    }
  }

  revalidatePath("/workspaces");
  revalidatePath("/workspaces/tasks");
  revalidatePath("/workspaces/bulk-members");

  return {
    success: errors.length === 0,
    updatedCount,
    unchangedCount,
    skippedCount,
    warnings,
    errors,
  };
}
