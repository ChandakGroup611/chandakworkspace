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
export type MultiUpdateMode = "none" | "add" | "remove";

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

export interface WorkspaceChangeInput {
  membersMode: MultiUpdateMode;
  memberIds: string[];
  managersMode?: "none" | "add" | "remove";
  managerIds?: string[];
  ownerMode: "none" | "set";
  ownerId?: string;
}

export interface TaskChangeInput {
  primaryMode: "none" | "set";
  primaryAssigneeId?: string;
  executorsMode: MultiUpdateMode;
  executorIds: string[];
  watchersMode: MultiUpdateMode;
  watcherIds: string[];
}

export interface BulkUpdateMembersPayload {
  targets: { id: string; entityType: BulkRecordType }[];
  workspaceChanges?: WorkspaceChangeInput;
  subWorkspaceChanges?: WorkspaceChangeInput;
  taskChanges?: TaskChangeInput;
  subTaskChanges?: TaskChangeInput;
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
  const removeSet = new Set(inputIds);
  return cleanExisting.filter((id) => !removeSet.has(id));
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

const CLOSED_TASK_STATUS_CODES = new Set([
  "TASK COMPLETED",
  "CLOSED",
  "RESOLVED",
  "DONE",
  "CANCELLED",
]);

function isTaskRowClosed(task: any): boolean {
  const statusObj = Array.isArray(task?.status) ? task.status[0] : task?.status;
  const code = String(statusObj?.status_code || "").toUpperCase();
  return Boolean(statusObj?.is_closed || statusObj?.is_terminal || CLOSED_TASK_STATUS_CODES.has(code));
}

async function collectDescendantSubTasks(parentTaskId: string): Promise<any[]> {
  const result: any[] = [];
  const seen = new Set<string>([parentTaskId]);
  let frontier: string[] = [parentTaskId];

  while (frontier.length > 0) {
    const nextFrontier: string[] = [];
    for (let i = 0; i < frontier.length; i += 50) {
      const { data: children } = await supabaseAdmin
        .from("tasks")
        .select(
          "id, subject, assigned_to, status:status_master!tasks_status_id_fkey(status_code, is_closed, is_terminal), task_participants(user_id, participation_role)"
        )
        .in("parent_task_id", frontier.slice(i, i + 50))
        .eq("is_deleted", false);

      for (const child of children || []) {
        if (!seen.has(child.id)) {
          seen.add(child.id);
          result.push(child);
          nextFrontier.push(child.id);
        }
      }
    }
    frontier = nextFrontier;
  }

  return result;
}

async function cascadeRemoveWatchersFromSubTasks(
  subTaskIds: string[],
  removedUserIds: string[],
  taskMemberSetMap?: Map<string, Set<string>>
) {
  if (subTaskIds.length === 0 || removedUserIds.length === 0) return;

  for (let i = 0; i < subTaskIds.length; i += 100) {
    const chunk = subTaskIds.slice(i, i + 100);
    await Promise.all([
      supabaseAdmin
        .from("task_participants")
        .delete()
        .in("task_id", chunk)
        .eq("participation_role", "WATCHER")
        .in("user_id", removedUserIds),
      supabaseAdmin
        .from("task_watchers")
        .delete()
        .in("task_id", chunk)
        .in("user_id", removedUserIds),
    ]);
  }

  if (taskMemberSetMap) {
    for (const stId of subTaskIds) {
      const set = taskMemberSetMap.get(stId);
      if (set) {
        removedUserIds.forEach((uid) => set.delete(uid));
      }
    }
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

function getDirectWorkspaceUsers(
  workspaceId: string,
  wsMetaMap: Map<string, { ownerId: string | null; parentId: string | null }>,
  wsMembersMap: Map<string, Set<string>>,
  activeUserSet: Set<string>
): Set<string> {
  const direct = new Set<string>();
  const meta = wsMetaMap.get(workspaceId);
  if (meta?.ownerId && activeUserSet.has(meta.ownerId)) {
    direct.add(meta.ownerId);
  }
  const members = wsMembersMap.get(workspaceId);
  if (members) {
    for (const uid of members) {
      if (activeUserSet.has(uid)) {
        direct.add(uid);
      }
    }
  }
  return direct;
}

function getWorkspaceDepth(
  workspaceId: string,
  parentMap: Map<string, string | null>
): number {
  let depth = 0;
  let cursor = parentMap.get(workspaceId) ?? null;
  const seen = new Set<string>([workspaceId]);
  while (cursor && !seen.has(cursor) && depth < 50) {
    seen.add(cursor);
    depth++;
    cursor = parentMap.get(cursor) ?? null;
  }
  return depth;
}

function hasWorkspaceChangeInput(changes?: WorkspaceChangeInput): boolean {
  return Boolean(
    changes &&
      (changes.membersMode !== "none" ||
        (changes.managersMode && changes.managersMode !== "none") ||
        (changes.ownerMode === "set" && Boolean(changes.ownerId)))
  );
}

function hasTaskChangeInput(changes?: TaskChangeInput): boolean {
  return Boolean(
    changes &&
      ((changes.primaryMode === "set" && Boolean(changes.primaryAssigneeId)) ||
        changes.executorsMode !== "none" ||
        changes.watchersMode !== "none")
  );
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
  parentTaskMemberUserIdsByTaskId: Record<string, string[]>;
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
      parentTaskMemberUserIdsByTaskId: {},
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
      parentTaskMemberUserIdsByTaskId: {},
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

  // Compute strict direct Workspace/Sub-workspace member pools (no ancestor leakage)
  const eligibleTaskUserIdsByWs: Record<string, string[]> = {};
  const directMemberUserIdsByWs: Record<string, string[]> = {};
  for (const wsId of memberFetchWsIds) {
    const directSet = new Set<string>();
    const meta = allWsMetaMap.get(wsId);
    if (meta?.ownerId && activeUserSet.has(meta.ownerId)) {
      directSet.add(meta.ownerId);
    }
    for (const uid of wsMemberIdSetByWs.get(wsId) || []) {
      if (activeUserSet.has(uid)) directSet.add(uid);
    }
    const directArr = Array.from(directSet);
    directMemberUserIdsByWs[wsId] = directArr;
    eligibleTaskUserIdsByWs[wsId] = directArr;
  }

  // Compute parent Task member pools (Primary assignee, Executors, Watchers) for Sub-tasks
  const parentTaskMemberUserIdsByTaskId: Record<string, string[]> = {};
  const rawTaskById = new Map<string, any>();
  for (const t of rawTasks) {
    rawTaskById.set(t.id, t);
    const { executorIds, watcherIds } = splitTaskParticipants(t.assignees);
    const memberSet = new Set<string>();
    for (const uid of [t.assigned_to, ...executorIds, ...watcherIds]) {
      if (uid && activeUserSet.has(uid)) memberSet.add(uid);
    }
    parentTaskMemberUserIdsByTaskId[t.id] = Array.from(memberSet);
  }

  const missingParentTaskIds = Array.from(
    new Set(
      rawTasks
        .map((t) => t.parent_task_id)
        .filter((pid): pid is string => Boolean(pid) && !rawTaskById.has(pid))
    )
  );
  if (missingParentTaskIds.length > 0) {
    for (let i = 0; i < missingParentTaskIds.length; i += 100) {
      const { data: extraParents } = await supabaseAdmin
        .from("tasks")
        .select("id, assigned_to, task_participants(user_id, participation_role)")
        .in("id", missingParentTaskIds.slice(i, i + 100))
        .eq("is_deleted", false);
      for (const pt of extraParents || []) {
        const { executorIds, watcherIds } = splitTaskParticipants(pt.task_participants);
        const memberSet = new Set<string>();
        for (const uid of [pt.assigned_to, ...executorIds, ...watcherIds]) {
          if (uid && activeUserSet.has(uid)) memberSet.add(uid);
        }
        parentTaskMemberUserIdsByTaskId[pt.id] = Array.from(memberSet);
      }
    }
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
    parentTaskMemberUserIdsByTaskId,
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

  const rootWsTargets = payload.targets.filter((t) => t.entityType === "WORKSPACE");
  const subWsTargets = payload.targets
    .filter((t) => t.entityType === "SUB_WORKSPACE")
    .slice()
    .sort(
      (a, b) => getWorkspaceDepth(a.id, wsParentMap) - getWorkspaceDepth(b.id, wsParentMap)
    );
  const mainTaskTargets = payload.targets.filter((t) => t.entityType === "TASK");
  const subTaskTargets = payload.targets.filter((t) => t.entityType === "SUB_TASK");

  const rootWsChanges = payload.workspaceChanges;
  const subWsChanges = payload.subWorkspaceChanges ?? payload.workspaceChanges;

  // 1 & 2. Process Root Workspaces first, then Sub-workspaces (shallowest to deepest)
  const wsLevels: {
    targets: { id: string; entityType: BulkRecordType }[];
    changes: WorkspaceChangeInput | undefined;
    requireParentMembership: boolean;
  }[] = [
    { targets: rootWsTargets, changes: rootWsChanges, requireParentMembership: false },
    { targets: subWsTargets, changes: subWsChanges, requireParentMembership: true },
  ].filter((lvl) => lvl.targets.length > 0 && hasWorkspaceChangeInput(lvl.changes));

  if (wsLevels.length > 0) {
    const wsIds = Array.from(
      new Set(wsLevels.flatMap((lvl) => lvl.targets.map((t) => t.id)))
    );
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

    for (const level of wsLevels) {
      const wsChanges = level.changes!;
      for (const target of level.targets) {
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

        const parentEligibleSet =
          level.requireParentMembership && ws.parent_workspace_id
            ? getDirectWorkspaceUsers(
                ws.parent_workspace_id,
                wsMetaMap,
                wsDirectMemberSetMap,
                activeUserSet
              )
            : activeUserSet;

        // Validate Sub-workspace owner candidate against parent Workspace membership
        let requestedOwnerId: string | undefined = undefined;
        if (wsChanges.ownerMode === "set" && wsChanges.ownerId) {
          if (!activeUserSet.has(wsChanges.ownerId)) {
            skippedCount++;
            errors.push({
              id: ws.id,
              entityType: target.entityType,
              label,
              reason: "Selected Owner is inactive or deleted.",
            });
            continue;
          }
          if (level.requireParentMembership && !parentEligibleSet.has(wsChanges.ownerId)) {
            skippedCount++;
            errors.push({
              id: ws.id,
              entityType: target.entityType,
              label,
              reason: `${userNameMap.get(wsChanges.ownerId) || "Selected user"} is not a member of the parent Workspace. Add them to the parent Workspace first.`,
            });
            continue;
          }
          requestedOwnerId = wsChanges.ownerId;
        }

        // Validate Sub-workspace member additions strictly against parent Workspace membership
        let filteredMemberInputs = wsChanges.memberIds;
        if (level.requireParentMembership && wsChanges.membersMode === "add") {
          const ineligible = wsChanges.memberIds.filter(
            (uid) => activeUserSet.has(uid) && !parentEligibleSet.has(uid)
          );
          filteredMemberInputs = wsChanges.memberIds.filter((uid) =>
            parentEligibleSet.has(uid)
          );
          if (ineligible.length > 0) {
            const names = ineligible.map((uid) => userNameMap.get(uid) || uid).join(", ");
            if (filteredMemberInputs.length === 0 && !requestedOwnerId) {
              skippedCount++;
              errors.push({
                id: ws.id,
                entityType: target.entityType,
                label,
                reason: `Not a member of the parent Workspace: ${names}. Add them to the parent Workspace first.`,
              });
              continue;
            }
            warnings.push({
              id: ws.id,
              entityType: target.entityType,
              label,
              reason: `Skipped user(s) not in parent Workspace: ${names}.`,
            });
          }
        }

        const nextOwnerId = requestedOwnerId ?? ws.workspace_owner_id ?? null;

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
          filteredMemberInputs,
          wsChanges.membersMode === "add" ? parentEligibleSet : activeUserSet
        );

        // Apply optional manager additions/removals
        const managerIds = wsChanges.managerIds || [];
        if (wsChanges.managersMode === "add") {
          for (const uid of managerIds) {
            if (!parentEligibleSet.has(uid)) continue;
            if (!nextMemberIds.includes(uid)) nextMemberIds.push(uid);
            roleMap.set(uid, "manager");
          }
        } else if (wsChanges.managersMode === "remove") {
          const demoteSet = new Set(managerIds);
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
            if (wsChanges.membersMode === "remove" && wsChanges.memberIds.includes(nextOwnerId)) {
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

          // Sync in-memory maps so downstream sub-workspaces/tasks in the same batch see removals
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

        // Sync in-memory maps so downstream sub-workspaces/tasks in the same batch see updates
        wsDirectMemberSetMap.set(ws.id, new Set(nextMemberIds));
        if (ownerChanged) {
          wsMetaMap.set(ws.id, {
            ownerId: nextOwnerId,
            parentId: ws.parent_workspace_id || null,
          });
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
  }

  // 3 & 4. Process Tasks first (scoped to immediate Workspace / Sub-workspace), then Sub-tasks (scoped to parent Task)
  const taskLevels: {
    targets: { id: string; entityType: BulkRecordType }[];
    changes: TaskChangeInput | undefined;
    isSubTaskLevel: boolean;
  }[] = [
    { targets: mainTaskTargets, changes: payload.taskChanges, isSubTaskLevel: false },
    { targets: subTaskTargets, changes: payload.subTaskChanges, isSubTaskLevel: true },
  ].filter((lvl) => lvl.targets.length > 0 && hasTaskChangeInput(lvl.changes));

  if (taskLevels.length > 0) {
    const allTaskTargetIds = Array.from(
      new Set(taskLevels.flatMap((lvl) => lvl.targets.map((t) => t.id)))
    );
    const { data: taskRows } = await supabaseAdmin
      .from("tasks")
      .select(
        `
        id,
        subject,
        task_code,
        workspace_id,
        parent_task_id,
        assigned_to,
        task_participants(user_id, participation_role)
      `
      )
      .in("id", allTaskTargetIds)
      .eq("is_deleted", false);

    const taskById = new Map<string, any>((taskRows || []).map((t: any) => [t.id, t]));
    const taskMemberSetMap = new Map<string, Set<string>>();

    for (const t of taskRows || []) {
      const { executorIds, watcherIds } = splitTaskParticipants(t.task_participants);
      const memberSet = new Set<string>();
      for (const uid of [t.assigned_to, ...executorIds, ...watcherIds]) {
        if (uid && activeUserSet.has(uid)) memberSet.add(uid);
      }
      taskMemberSetMap.set(t.id, memberSet);
    }

    // Load parent Tasks for selected Sub-tasks when not already in taskMemberSetMap
    const parentIdsToLoad = Array.from(
      new Set(
        subTaskTargets
          .map((t) => taskById.get(t.id)?.parent_task_id)
          .filter((pid): pid is string => Boolean(pid) && !taskMemberSetMap.has(pid))
      )
    );
    if (parentIdsToLoad.length > 0) {
      for (let i = 0; i < parentIdsToLoad.length; i += 100) {
        const { data: parentRows } = await supabaseAdmin
          .from("tasks")
          .select("id, assigned_to, task_participants(user_id, participation_role)")
          .in("id", parentIdsToLoad.slice(i, i + 100))
          .eq("is_deleted", false);
        for (const pt of parentRows || []) {
          const { executorIds, watcherIds } = splitTaskParticipants(pt.task_participants);
          const memberSet = new Set<string>();
          for (const uid of [pt.assigned_to, ...executorIds, ...watcherIds]) {
            if (uid && activeUserSet.has(uid)) memberSet.add(uid);
          }
          taskMemberSetMap.set(pt.id, memberSet);
        }
      }
    }

    for (const level of taskLevels) {
      const tChanges = level.changes!;
      const scopeErrorLabel = level.isSubTaskLevel
        ? "the parent Task (Primary assignee, Executor, or Watcher)"
        : "this task's Workspace / Sub-workspace";

      for (const target of level.targets) {
        const task = taskById.get(target.id);
        const label = task
          ? `${task.task_code ? `${task.task_code} · ` : ""}${task.subject}`
          : target.id;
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

        let eligibleSet = activeUserSet;
        if (level.isSubTaskLevel && task.parent_task_id) {
          eligibleSet = taskMemberSetMap.get(task.parent_task_id) ?? new Set<string>();
        } else if (task.workspace_id) {
          eligibleSet = getDirectWorkspaceUsers(
            task.workspace_id,
            wsMetaMap,
            wsDirectMemberSetMap,
            activeUserSet
          );
        }

        const {
          executorIds: currentExecutors,
          watcherIds: currentWatchers,
        } = splitTaskParticipants(task.task_participants);

        // 1. Validate Primary assignee candidate
        let primaryCandidate: string | undefined = undefined;
        if (tChanges.primaryMode === "set" && tChanges.primaryAssigneeId) {
          if (!activeUserSet.has(tChanges.primaryAssigneeId)) {
            skippedCount++;
            errors.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: "Selected Primary assignee is inactive or deleted.",
            });
            continue;
          }
          if (!eligibleSet.has(tChanges.primaryAssigneeId)) {
            skippedCount++;
            errors.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: `${userNameMap.get(tChanges.primaryAssigneeId) || "Selected user"} is not a member of ${scopeErrorLabel}.`,
            });
            continue;
          }
          primaryCandidate = tChanges.primaryAssigneeId;
        }

        const effectivePrimary = primaryCandidate ?? task.assigned_to ?? null;

        // 2. Validate & compute next Executors
        let eligibleExecutorInputs = tChanges.executorIds;
        if (tChanges.executorsMode === "add") {
          const ineligible = tChanges.executorIds.filter((uid) => !eligibleSet.has(uid));
          eligibleExecutorInputs = tChanges.executorIds.filter((uid) => eligibleSet.has(uid));
          if (ineligible.length > 0) {
            const names = ineligible.map((uid) => userNameMap.get(uid) || uid).join(", ");
            if (
              eligibleExecutorInputs.length === 0 &&
              !primaryCandidate &&
              tChanges.watchersMode === "none"
            ) {
              skippedCount++;
              errors.push({
                id: task.id,
                entityType: target.entityType,
                label,
                reason: `Not a member of ${scopeErrorLabel}: ${names}.`,
              });
              continue;
            }
            warnings.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: `Skipped non-eligible member(s) for Executors: ${names}.`,
            });
          }
        }

        let nextExecutors = applyMultiMode(
          currentExecutors,
          tChanges.executorsMode,
          eligibleExecutorInputs,
          tChanges.executorsMode === "remove" ? activeUserSet : eligibleSet
        );

        if (primaryCandidate && !nextExecutors.includes(primaryCandidate)) {
          nextExecutors = [...nextExecutors, primaryCandidate];
        } else if (
          !primaryCandidate &&
          effectivePrimary &&
          tChanges.executorsMode === "remove" &&
          tChanges.executorIds.includes(effectivePrimary) &&
          currentExecutors.includes(effectivePrimary) &&
          !nextExecutors.includes(effectivePrimary)
        ) {
          nextExecutors = [...nextExecutors, effectivePrimary];
          warnings.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: `Kept ${userNameMap.get(effectivePrimary) || "Primary assignee"} as Executor because they are still the Primary assignee.`,
          });
        }

        // 3. Validate & compute next Watchers
        let eligibleWatcherInputs = tChanges.watcherIds;
        if (tChanges.watchersMode === "add") {
          const ineligible = tChanges.watcherIds.filter((uid) => !eligibleSet.has(uid));
          eligibleWatcherInputs = tChanges.watcherIds.filter((uid) => eligibleSet.has(uid));
          if (ineligible.length > 0) {
            const names = ineligible.map((uid) => userNameMap.get(uid) || uid).join(", ");
            if (
              eligibleWatcherInputs.length === 0 &&
              !primaryCandidate &&
              sameIdSet(nextExecutors, currentExecutors)
            ) {
              skippedCount++;
              errors.push({
                id: task.id,
                entityType: target.entityType,
                label,
                reason: `Not a member of ${scopeErrorLabel}: ${names}.`,
              });
              continue;
            }
            warnings.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: `Skipped non-eligible member(s) for Watchers: ${names}.`,
            });
          }
        }

        let nextWatchers = applyMultiMode(
          currentWatchers,
          tChanges.watchersMode,
          eligibleWatcherInputs,
          tChanges.watchersMode === "remove" ? activeUserSet : eligibleSet
        );

        const executorSetAfter = new Set([
          ...nextExecutors,
          ...(effectivePrimary ? [effectivePrimary] : []),
        ]);
        const skippedPromotedWatchers = nextWatchers.filter((uid) => executorSetAfter.has(uid));
        nextWatchers = nextWatchers.filter((uid) => !executorSetAfter.has(uid));

        if (skippedPromotedWatchers.length > 0 && tChanges.watchersMode === "add") {
          warnings.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: `Kept ${skippedPromotedWatchers
              .map((uid) => userNameMap.get(uid) || uid)
              .join(", ")} as Executor/Primary instead of downgrading to Watcher.`,
          });
        }

        const primaryChanged = Boolean(primaryCandidate && primaryCandidate !== task.assigned_to);
        const executorsChanged =
          (tChanges.executorsMode !== "none" || Boolean(primaryCandidate)) &&
          !sameIdSet(nextExecutors, currentExecutors);
        const watchersChanged =
          tChanges.watchersMode !== "none" && !sameIdSet(nextWatchers, currentWatchers);

        if (!primaryChanged && !executorsChanged && !watchersChanged) {
          unchangedCount++;
          continue;
        }

        if ((primaryChanged || executorsChanged) && !effectivePrimary && nextExecutors.length === 0) {
          skippedCount++;
          errors.push({
            id: task.id,
            entityType: target.entityType,
            label,
            reason: "Task must keep at least one Primary assignee or Executor.",
          });
          continue;
        }

        // 4. Reverse-order check against open child Sub-tasks when a user is completely removed from this Task
        const previousTaskMemberIds = new Set<string>(
          [task.assigned_to, ...currentExecutors, ...currentWatchers].filter(Boolean)
        );
        const nextTaskMemberIds = new Set<string>(
          [effectivePrimary, ...nextExecutors, ...nextWatchers].filter(Boolean)
        );
        const usersFullyRemovedFromTask = Array.from(previousTaskMemberIds).filter(
          (uid) => !nextTaskMemberIds.has(uid)
        );

        let openDescendantSubTasks: any[] = [];
        if (usersFullyRemovedFromTask.length > 0) {
          const allDescendants = await collectDescendantSubTasks(task.id);
          openDescendantSubTasks = allDescendants.filter((st) => !isTaskRowClosed(st));

          const blockingReasons: string[] = [];
          for (const uid of usersFullyRemovedFromTask) {
            const subBlocks: string[] = [];
            for (const st of openDescendantSubTasks) {
              const stName = st.subject || "Untitled Sub-task";
              if (st.assigned_to === uid) {
                subBlocks.push(`Sub-task "${stName}" (Primary assignee)`);
              } else {
                const participant = (st.task_participants || []).find(
                  (p: any) => p.user_id === uid
                );
                if (participant && participant.participation_role !== "WATCHER") {
                  subBlocks.push(`Sub-task "${stName}" (Executor)`);
                }
              }
            }
            if (subBlocks.length > 0) {
              blockingReasons.push(
                `${userNameMap.get(uid) || uid}: ${subBlocks.slice(0, 3).join(", ")}`
              );
            }
          }

          if (blockingReasons.length > 0) {
            skippedCount++;
            errors.push({
              id: task.id,
              entityType: target.entityType,
              label,
              reason: `Cannot remove ${blockingReasons.join("; ")}. Reassign or update those Sub-task(s) first.`,
            });
            continue;
          }
        }

        // 5. Commit updates to this Task / Sub-task
        if (primaryChanged || executorsChanged) {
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

        // Cascade watcher cleanup on open child Sub-tasks for users completely removed from parent Task
        if (usersFullyRemovedFromTask.length > 0 && openDescendantSubTasks.length > 0) {
          await cascadeRemoveWatchersFromSubTasks(
            openDescendantSubTasks.map((st) => st.id),
            usersFullyRemovedFromTask,
            taskMemberSetMap
          );
        }

        // Update in-memory Task member pool so child Sub-tasks in the same batch see changes
        const updatedMemberSet = new Set<string>();
        for (const uid of nextTaskMemberIds) {
          if (activeUserSet.has(uid)) updatedMemberSet.add(uid);
        }
        taskMemberSetMap.set(task.id, updatedMemberSet);

        updatedCount++;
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
