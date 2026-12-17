"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { hasPermission } from "@/lib/permissions";

export interface TaskExtensionPolicy {
  id?: string;
  policy_key: string;
  self_extend_max_days: number;
  tl_approval_max_days: number;
  manager_approval_min_days: number;
  mid_tier_approver: "TL" | "MANAGER";
  super_admin_can_direct_extend: boolean;
}

const DEFAULT_POLICY: TaskExtensionPolicy = {
  policy_key: "DEFAULT",
  self_extend_max_days: 2,
  tl_approval_max_days: 5,
  manager_approval_min_days: 10,
  mid_tier_approver: "MANAGER",
  super_admin_can_direct_extend: true,
};

export async function getTaskExtensionPolicy(): Promise<TaskExtensionPolicy> {
  try {
    const { data, error } = await supabaseAdmin
      .from("task_extension_policy")
      .select("id, policy_key, self_extend_max_days, tl_approval_max_days, manager_approval_min_days, mid_tier_approver, super_admin_can_direct_extend")
      .eq("policy_key", "DEFAULT")
      .maybeSingle();

    if (error || !data) return DEFAULT_POLICY;
    return {
      id: data.id,
      policy_key: data.policy_key || "DEFAULT",
      self_extend_max_days: Number(data.self_extend_max_days ?? 2),
      tl_approval_max_days: Number(data.tl_approval_max_days ?? 5),
      manager_approval_min_days: Number(data.manager_approval_min_days ?? 10),
      mid_tier_approver: data.mid_tier_approver === "TL" ? "TL" : "MANAGER",
      super_admin_can_direct_extend: data.super_admin_can_direct_extend !== false,
    };
  } catch {
    return DEFAULT_POLICY;
  }
}

export async function getTaskExtensionPolicyAction() {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated", policy: DEFAULT_POLICY };
  const policy = await getTaskExtensionPolicy();
  return { ok: true, policy };
}

export async function saveTaskExtensionPolicyAction(input: {
  self_extend_max_days: number;
  tl_approval_max_days: number;
  manager_approval_min_days: number;
  mid_tier_approver: "TL" | "MANAGER";
  super_admin_can_direct_extend: boolean;
}) {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  const [isSA, isSettings, isTasksManage] = await Promise.all([
    hasPermission(user.id, "SUPER_ADMIN"),
    hasPermission(user.id, "SYSTEM_SETTINGS_MANAGE"),
    hasPermission(user.id, "TASKS_MANAGE"),
  ]);
  if (!isSA && !isSettings && !isTasksManage) {
    return { ok: false, error: "Unauthorized: Only admins can update extension approval thresholds." };
  }

  const selfMax = Math.max(0, Math.min(30, Math.round(Number(input.self_extend_max_days))));
  const tlMax = Math.max(selfMax, Math.min(90, Math.round(Number(input.tl_approval_max_days))));
  const mgrMin = Math.max(tlMax, Math.min(365, Math.round(Number(input.manager_approval_min_days))));
  const midTier = input.mid_tier_approver === "TL" ? "TL" : "MANAGER";

  const { data, error } = await supabaseAdmin
    .from("task_extension_policy")
    .upsert(
      {
        policy_key: "DEFAULT",
        self_extend_max_days: selfMax,
        tl_approval_max_days: tlMax,
        manager_approval_min_days: mgrMin,
        mid_tier_approver: midTier,
        super_admin_can_direct_extend: Boolean(input.super_admin_can_direct_extend),
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "policy_key" }
    )
    .select()
    .single();

  if (error) return { ok: false, error: error.message };

  revalidatePath("/settings/rbac/tasks");
  revalidatePath("/workspaces/tasks");
  return { ok: true, policy: data };
}

export function resolveExtensionApprovalTier(
  addedDays: number,
  policy: TaskExtensionPolicy
): "SELF" | "TL" | "MANAGER" {
  const days = Math.max(0, Math.round(addedDays));
  if (days <= policy.self_extend_max_days) return "SELF";
  if (days <= policy.tl_approval_max_days) return "TL";
  if (days <= policy.manager_approval_min_days) return policy.mid_tier_approver;
  return "MANAGER";
}

async function resolveHierarchyLeaders(userId: string, workspaceId: string | null, departmentId: string | null) {
  const [userRes, deptRes, wsRes] = await Promise.all([
    supabaseAdmin.from("user_master").select("id, full_name, manager_id, department_id").eq("id", userId).maybeSingle(),
    departmentId
      ? supabaseAdmin.from("departments").select("id, name, manager_id").eq("id", departmentId).maybeSingle()
      : Promise.resolve({ data: null as any }),
    workspaceId
      ? supabaseAdmin.from("workspaces").select("id, workspace_name, workspace_owner_id").eq("id", workspaceId).maybeSingle()
      : Promise.resolve({ data: null as any }),
  ]);

  const requester = userRes.data;
  let tlId: string | null = requester?.manager_id || null;
  let headId: string | null = deptRes.data?.manager_id || null;

  // Fallback to requester's primary department head if task has no explicit department head
  if (!headId && requester?.department_id) {
    const { data: uDept } = await supabaseAdmin
      .from("departments")
      .select("manager_id")
      .eq("id", requester.department_id)
      .maybeSingle();
    headId = uDept?.manager_id || null;
  }

  // If TL has a manager above them, treat them as escalation Head fallback
  if (!headId && tlId) {
    const { data: tlRow } = await supabaseAdmin
      .from("user_master")
      .select("manager_id")
      .eq("id", tlId)
      .maybeSingle();
    headId = tlRow?.manager_id || null;
  }

  const wsOwnerId: string | null = wsRes.data?.workspace_owner_id || null;
  if (!tlId) tlId = wsOwnerId || headId;
  if (!headId) headId = wsOwnerId || tlId;

  const leaderIds = Array.from(new Set([tlId, headId, wsOwnerId].filter(Boolean) as string[]));
  let leadersMap = new Map<string, { id: string; full_name: string }>();
  if (leaderIds.length > 0) {
    const { data: users } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, is_active, is_deleted")
      .in("id", leaderIds)
      .eq("is_deleted", false);
    for (const u of users || []) {
      if (u.is_active !== false) {
        leadersMap.set(u.id, { id: u.id, full_name: u.full_name });
      }
    }
  }

  return {
    tlUser: tlId && leadersMap.has(tlId) ? leadersMap.get(tlId)! : null,
    headUser: headId && leadersMap.has(headId) ? leadersMap.get(headId)! : null,
    wsOwnerUser: wsOwnerId && leadersMap.has(wsOwnerId) ? leadersMap.get(wsOwnerId)! : null,
  };
}

export async function getTaskGovernanceStateAction(taskId: string) {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  const { data: taskRow } = await supabaseAdmin
    .from("tasks")
    .select("id, workspace_id, department_id")
    .eq("id", taskId)
    .maybeSingle();

  if (!taskRow) return { ok: false, error: "Task not found" };

  const [policy, leaders, extRes, escRes] = await Promise.all([
    getTaskExtensionPolicy(),
    resolveHierarchyLeaders(user.id, taskRow.workspace_id, taskRow.department_id),
    supabaseAdmin
      .from("task_due_extension_requests")
      .select("*")
      .eq("task_id", taskId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabaseAdmin
      .from("task_escalations")
      .select("*")
      .eq("task_id", taskId)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const userIds = new Set<string>();
  for (const r of extRes.data || []) {
    if (r.requested_by) userIds.add(r.requested_by);
    if (r.approver_id) userIds.add(r.approver_id);
    if (r.decided_by) userIds.add(r.decided_by);
  }
  for (const e of escRes.data || []) {
    if (e.escalated_by) userIds.add(e.escalated_by);
    if (e.escalated_to) userIds.add(e.escalated_to);
    if (e.resolved_by) userIds.add(e.resolved_by);
  }

  const namesMap: Record<string, string> = {};
  if (userIds.size > 0) {
    const { data: uRows } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name")
      .in("id", Array.from(userIds));
    for (const u of uRows || []) {
      namesMap[u.id] = u.full_name;
    }
  }

  return {
    ok: true,
    policy,
    tlUser: leaders.tlUser,
    headUser: leaders.headUser,
    extensionRequests: (extRes.data || []).map((r: any) => ({
      ...r,
      requester_name: namesMap[r.requested_by] || "User",
      approver_name: r.approver_id ? namesMap[r.approver_id] || "Approver" : null,
      decider_name: r.decided_by ? namesMap[r.decided_by] || null : null,
    })),
    escalations: (escRes.data || []).map((e: any) => ({
      ...e,
      escalated_by_name: namesMap[e.escalated_by] || "User",
      escalated_to_name: e.escalated_to ? namesMap[e.escalated_to] || "Leader" : null,
      resolved_by_name: e.resolved_by ? namesMap[e.resolved_by] || null : null,
    })),
  };
}

export async function escalateTaskToLeaderAction(params: {
  taskId: string;
  level: "TL" | "HEAD";
  reason: string;
  targetUserId?: string | null;
}) {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  const cleanReason = String(params.reason || "").trim();
  if (cleanReason.length < 3) {
    return { ok: false, error: "Please enter a brief reason for escalating this task." };
  }

  const { data: taskRow } = await supabaseAdmin
    .from("tasks")
    .select("id, subject, task_code, workspace_id, department_id, assigned_to, created_by")
    .eq("id", params.taskId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (!taskRow) return { ok: false, error: "Task not found." };

  const leaders = await resolveHierarchyLeaders(user.id, taskRow.workspace_id, taskRow.department_id);
  let targetId: string | null = params.level === "HEAD"
    ? (leaders.headUser?.id || leaders.wsOwnerUser?.id || leaders.tlUser?.id || null)
    : (leaders.tlUser?.id || leaders.wsOwnerUser?.id || leaders.headUser?.id || null);

  if (params.targetUserId) {
    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    const chk = await assertUsersHaveModuleAccess("TASK_WORKFLOW", [params.targetUserId], {
      includeSuperAdmins: true,
      label: "Escalation target",
    });
    if (!chk.ok) return { ok: false, error: chk.error };
    targetId = params.targetUserId;
  }

  if (!targetId) {
    return {
      ok: false,
      error: "No Reporting Manager (TL) or Department Head is configured for this user/department.",
    };
  }

  const [{ data: actorRow }, { data: targetRow }] = await Promise.all([
    supabaseAdmin.from("user_master").select("full_name").eq("id", user.id).maybeSingle(),
    supabaseAdmin.from("user_master").select("full_name").eq("id", targetId).maybeSingle(),
  ]);

  const { data: inserted, error } = await supabaseAdmin
    .from("task_escalations")
    .insert({
      task_id: taskRow.id,
      escalated_by: user.id,
      escalation_level: params.level,
      escalated_to: targetId,
      reason: cleanReason,
      status: "Open",
    })
    .select()
    .single();

  if (error || !inserted) {
    return { ok: false, error: error?.message || "Failed to escalate task." };
  }

  const actorName = actorRow?.full_name || "User";
  const targetName = targetRow?.full_name || (params.level === "HEAD" ? "Department Head" : "TL");

  await Promise.all([
    supabaseAdmin.from("task_activity_logs").insert({
      task_id: taskRow.id,
      actor_id: user.id,
      action: "TASK_ESCALATED",
      old_state: null,
      new_state: {
        escalation_id: inserted.id,
        level: params.level,
        escalated_to: targetId,
        escalated_to_name: targetName,
        escalated_by_name: actorName,
        reason: cleanReason,
      },
    }),
    supabaseAdmin.from("activity_events").insert({
      module_type: "TASK",
      record_id: taskRow.id,
      event_type: "TASK_ESCALATED",
      old_value: null,
      new_value: { level: params.level, escalated_to_name: targetName, reason: cleanReason },
      performed_by: user.id,
    }),
    supabaseAdmin.from("notification_queue").insert({
      entity_type: "tasks",
      entity_id: taskRow.id,
      module: "workspaces",
      action_type: "ESCALATED",
      actor: actorName,
      target_user_id: targetId,
      payload: {
        message: `${actorName} escalated task ${taskRow.task_code || taskRow.subject} to ${targetName} (${params.level}): ${cleanReason}`,
        task_id: taskRow.id,
      },
      redirect_url: `/tasks/${taskRow.id}`,
      priority_level: "HIGH",
      is_read: false,
    }),
  ]);

  revalidatePath(`/tasks/${taskRow.id}`);
  revalidatePath("/workspaces/tasks");
  return {
    ok: true,
    escalation: {
      ...inserted,
      escalated_by_name: actorName,
      escalated_to_name: targetName,
    },
  };
}

export async function resolveTaskEscalationAction(params: {
  escalationId: string;
  status: "Acknowledged" | "Resolved";
  resolutionNote?: string;
}) {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  const { data: esc } = await supabaseAdmin
    .from("task_escalations")
    .select("*")
    .eq("id", params.escalationId)
    .maybeSingle();
  if (!esc) return { ok: false, error: "Escalation record not found." };

  const [isSA, isTasksManage, actorRes] = await Promise.all([
    hasPermission(user.id, "SUPER_ADMIN"),
    hasPermission(user.id, "TASKS_MANAGE"),
    supabaseAdmin.from("user_master").select("full_name").eq("id", user.id).maybeSingle(),
  ]);

  const canAct = isSA || isTasksManage || esc.escalated_to === user.id || esc.escalated_by === user.id;
  if (!canAct) {
    return { ok: false, error: "Only the assigned TL/Head or an administrator can resolve this escalation." };
  }

  const nowIso = new Date().toISOString();
  const cleanNote = String(params.resolutionNote || "").trim() || null;

  const { data: updated, error } = await supabaseAdmin
    .from("task_escalations")
    .update({
      status: params.status,
      resolution_note: cleanNote,
      resolved_by: user.id,
      resolved_at: params.status === "Resolved" ? nowIso : null,
      updated_at: nowIso,
    })
    .eq("id", esc.id)
    .select()
    .single();

  if (error || !updated) return { ok: false, error: error?.message || "Failed to update escalation." };

  await supabaseAdmin.from("task_activity_logs").insert({
    task_id: esc.task_id,
    actor_id: user.id,
    action: params.status === "Resolved" ? "ESCALATION_RESOLVED" : "ESCALATION_ACKNOWLEDGED",
    old_state: { status: esc.status },
    new_state: { status: params.status, note: cleanNote, actor: actorRes.data?.full_name || "Leader" },
  });

  revalidatePath(`/tasks/${esc.task_id}`);
  revalidatePath("/workspaces/tasks");
  return { ok: true, escalation: updated };
}
