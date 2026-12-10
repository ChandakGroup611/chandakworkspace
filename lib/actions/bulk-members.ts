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

/**
 * Loads editable Workspaces, Sub-workspaces, Tasks, Sub-tasks and active users
 * for the Bulk Update Members console, strictly filtering records to those the caller can edit.
 */
export async function fetchBulkMembersConsoleData(): Promise<{
  error?: string;
  records: BulkMemberRecord[];
  users: BulkMemberUserOption[];
  workspaces: { id: string; name: string; parent_workspace_id: string | null }[];
}> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Unauthenticated", records: [], users: [], workspaces: [] };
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

  const [visibleWorkspaces, moduleUsers] = await Promise.all([
    getVisibleWorkspaces(user.id, isSuperAdmin),
    getModuleScopedUsers("TASK_WORKFLOW"),
  ]);

  const wsList = visibleWorkspaces || [];
  const wsMap = new Map<string, any>();
  wsList.forEach((w: any) => wsMap.set(w.id, w));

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

  // Fetch active workspace_members explicitly so deleted rows are excluded
  const wsMembersByWs = new Map<string, { user_id: string; role: string }[]>();
  for (let i = 0; i < wsIds.length; i += 100) {
    const chunk = wsIds.slice(i, i + 100);
    const { data: members } = await supabaseAdmin
      .from("workspace_members")
      .select("workspace_id, user_id, role")
      .in("workspace_id", chunk)
      .eq("is_deleted", false);

    (members || []).forEach((m: any) => {
      const arr = wsMembersByWs.get(m.workspace_id) || [];
      arr.push({ user_id: m.user_id, role: m.role });
      wsMembersByWs.set(m.workspace_id, arr);
    });
  }

  // Fetch tasks & sub-tasks inside visible workspaces
  let rawTasks: any[] = [];
  for (let i = 0; i < wsIds.length; i += 100) {
    const chunk = wsIds.slice(i, i + 100);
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
      .order("created_at", { ascending: false });

    if (tasksChunk) rawTasks = rawTasks.concat(tasksChunk);
  }

  const wsLeaderIds = new Set<string>();
  const editableWorkspaceIds = new Set<string>();

  for (const w of wsList) {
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
  }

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
    const isLeader = t.workspace_id ? wsLeaderIds.has(t.workspace_id) : false;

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

  return {
    records,
    users: (moduleUsers || []).map((u: any) => ({
      id: u.id,
      full_name: u.full_name || u.email || "Unknown user",
      email: u.email || "",
      avatar_url: u.avatar_url || null,
      department_name: u.department_name || null,
      designation_name: u.designation_name || null,
    })),
    workspaces: wsList.map((w: any) => ({
      id: w.id,
      name: w.name,
      parent_workspace_id: w.parent_workspace_id || null,
    })),
  };
}

/**
 * Applies role-aware bulk member updates across Workspaces, Sub-workspaces, Tasks, and Sub-tasks.
 * Reuses per-record RBAC checks, dependency validation, ancestor auto-enrollment, and audit trails.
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
      skippedCount: 0,
      warnings: [],
      errors: [],
    };
  }

  const activeUsers = await getModuleScopedUsers("TASK_WORKFLOW");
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

  // Build parent map for ancestor enrollment of sub-workspaces
  const { data: allWsTreeRows } = await supabaseAdmin
    .from("workspaces")
    .select("id, parent_workspace_id")
    .eq("is_deleted", false);
  const wsParentMap = new Map<string, string | null>(
    (allWsTreeRows || []).map((w: any) => [w.id, w.parent_workspace_id || null])
  );

  const warnings: BulkUpdateItemError[] = [];
  const errors: BulkUpdateItemError[] = [];
  let updatedCount = 0;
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

      const roleMap = new Map<string, string>();
      const rowIdByUser = new Map<string, string>();
      rawMembers.forEach((m) => {
        rowIdByUser.set(m.user_id, m.id);
        if (!m.is_deleted) roleMap.set(m.user_id, m.role || "member");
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
          if (uid !== nextOwnerId && roleMap.has(uid)) {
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

      // Validate task dependencies before removing any member
      if (removedIds.length > 0) {
        const deps = await checkWorkspaceUserDependencies(ws.id, removedIds);
        const blockingReasons: string[] = [];
        const blockedSet = new Set<string>();

        for (const uid of removedIds) {
          const res = deps[uid];
          if (res && res.type === "executive") {
            blockedSet.add(uid);
            blockingReasons.push(
              `${userNameMap.get(uid) || uid} is active Assignee/Executor on ${res.blockingItems.length} task(s)`
            );
          }
        }

        if (blockedSet.size > 0) {
          // Keep blocked users so no active task is orphaned, still apply non-blocked edits or fail item cleanly
          skippedCount++;
          errors.push({
            id: ws.id,
            entityType: target.entityType,
            label,
            reason: `Cannot remove: ${blockingReasons.join("; ")}. Reassign those tasks first.`,
          });
          continue;
        }
      }

      // Update workspace owner if changed
      if (nextOwnerId && nextOwnerId !== ws.workspace_owner_id) {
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

      // Remove removed members + purge stale soft-deleted rows
      if (removedIds.length > 0) {
        await supabaseAdmin
          .from("workspace_members")
          .delete()
          .eq("workspace_id", ws.id)
          .in("user_id", removedIds);

        await cascadeRemoveUsersFromWorkspaceTasks(ws.id, removedIds);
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

      // Ensure added members are also enrolled in ancestor parent workspaces
      const addedIds = nextMemberIds.filter((uid) => !currentMemberIds.includes(uid));
      if (ws.parent_workspace_id && addedIds.length > 0) {
        await enrollUsersInAncestorWorkspaces(ws.id, addedIds, wsParentMap);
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

  // 2. Process Tasks & Sub-tasks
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

      const {
        executorIds: currentExecutors,
        watcherIds: currentWatchers,
      } = splitTaskParticipants(task.task_participants);

      let nextExecutors = applyMultiMode(
        currentExecutors,
        taskChanges.executorsMode,
        taskChanges.executorIds,
        activeUserSet
      );

      const primaryCandidate =
        taskChanges.primaryMode === "set" &&
        taskChanges.primaryAssigneeId &&
        activeUserSet.has(taskChanges.primaryAssigneeId)
          ? taskChanges.primaryAssigneeId
          : undefined;

      const effectivePrimary = primaryCandidate ?? task.assigned_to ?? null;

      // Ensure new Primary Assignee is included cleanly if no executors exist or updating assignees
      if (primaryCandidate && !nextExecutors.includes(primaryCandidate)) {
        nextExecutors = [...nextExecutors, primaryCandidate];
      }

      const primaryChanged = Boolean(primaryCandidate && primaryCandidate !== task.assigned_to);
      const executorsChanged =
        taskChanges.executorsMode !== "none" &&
        (nextExecutors.length !== currentExecutors.length ||
          nextExecutors.some((id) => !currentExecutors.includes(id)));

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
      }

      let nextWatchers = applyMultiMode(
        currentWatchers,
        taskChanges.watchersMode,
        taskChanges.watcherIds,
        activeUserSet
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
        taskChanges.watchersMode !== "none" &&
        (nextWatchers.length !== currentWatchers.length ||
          nextWatchers.some((id) => !currentWatchers.includes(id)));

      if (watchersChanged) {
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
      }

      // Ensure parent workspaces also enroll any newly added task assignees/watchers
      if (task.workspace_id && wsParentMap.get(task.workspace_id)) {
        const addedTaskUsers = Array.from(
          new Set([
            ...(primaryCandidate ? [primaryCandidate] : []),
            ...nextExecutors,
            ...nextWatchers,
          ])
        );
        await enrollUsersInAncestorWorkspaces(task.workspace_id, addedTaskUsers, wsParentMap);
      }

      updatedCount++;
    }
  }

  revalidatePath("/workspaces");
  revalidatePath("/workspaces/tasks");
  revalidatePath("/workspaces/bulk-members");

  return {
    success: errors.length === 0,
    updatedCount,
    skippedCount,
    warnings,
    errors,
  };
}
