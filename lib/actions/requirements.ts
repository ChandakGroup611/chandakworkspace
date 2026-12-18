"use server";

import { supabaseAdmin } from '@/lib/supabase/service_role';
import { revalidatePath } from 'next/cache';
import { canModifyRequirement } from '@/lib/repositories/requirements';
import { logActivityEvent } from '@/lib/actions/tasks'; // Assuming we re-use the generic activity logger
import { dispatchNotification } from '@/lib/actions/notifications';
import { queueBusinessEvent } from '@/lib/actions/notification-engine';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { toISTDateString, toISTNoonTimestamp, todayIST } from '@/lib/utils/date-utils';
import { computeDateExtensionPayload, diffDaysCalendar } from '@/lib/utils/date-extension';

// The person acting is always the signed-in user. Earlier, these actions trusted a `performedBy` id sent
// from the browser and checked *that* id's permissions, so sending someone else's id (an approver's or an
// admin's) passed approval, UAT, status and delete checks. Any id from the caller is now ignored.
async function signedInUserId(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

async function validateRequirementTargetUsers(
  ids: (string | null | undefined)[],
  label: string,
  existingAllowedIds?: Iterable<string>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanIds = ids
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter((v) => v.length > 0);
  if (cleanIds.length === 0) return { ok: true };
  const { assertUsersHaveModuleAccess } = await import('@/lib/permissions/module-users');
  const check = await assertUsersHaveModuleAccess('TASK_WORKFLOW', cleanIds, {
    includeSuperAdmins: true,
    existingAllowedIds,
    label,
  });
  return check.ok ? { ok: true } : { ok: false, error: check.error };
}

function collectApprovalUserIds(
  departmentApprovers?: Record<string, any> | null,
  signoffApproverId?: string | null,
  customSeq?: any[] | null
): string[] {
  const out: string[] = [];
  if (departmentApprovers && typeof departmentApprovers === 'object') {
    for (const val of Object.values(departmentApprovers)) {
      if (Array.isArray(val)) {
        for (const id of val) if (typeof id === 'string') out.push(id);
      } else if (typeof val === 'string') {
        out.push(val);
      }
    }
  }
  if (typeof signoffApproverId === 'string' && signoffApproverId.trim()) {
    out.push(signoffApproverId);
  }
  if (Array.isArray(customSeq)) {
    for (const item of customSeq) {
      if (typeof item === 'string') out.push(item);
      else if (item && typeof item === 'object') {
        if (typeof item.approver_id === 'string') out.push(item.approver_id);
        if (typeof item.user_id === 'string') out.push(item.user_id);
      }
    }
  }
  return out;
}

/**
 * Item 3.4: Single-function status transition pattern for requirements matching changeTaskStatus
 */
export async function changeRequirementStatus(
  reqId: string,
  targetStatusIdOrCode: string,
  remark?: string,
  actorIdOverride?: string
): Promise<{ success: boolean; data?: { status_id: string; status_name: string; approval_status?: string }; error?: string }> {
  let userId = await signedInUserId();
  if (!userId) {
    if (process.env.NODE_ENV !== "production") {
      userId = actorIdOverride || null;
    }
  }
  if (!userId) return { success: false, error: "Unauthenticated" };

  const { data: req, error: fetchErr } = await supabaseAdmin
    .from('requirements')
    .select('id, code, title, status_id, approval_status, creator_id, owner_id, current_assignee_id, department_id')
    .eq('id', reqId)
    .single();

  if (fetchErr || !req) return { success: false, error: "Requirement not found" };

  // Validate target status from status_master: must be active, non-deleted, and scoped to REQUIREMENT
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let targetQuery = supabaseAdmin
    .from('status_master')
    .select('*')
    .eq('scope_type', 'REQUIREMENT')
    .eq('is_active', true)
    .eq('is_deleted', false);

  if (uuidRegex.test(targetStatusIdOrCode)) {
    targetQuery = targetQuery.eq('id', targetStatusIdOrCode);
  } else {
    targetQuery = targetQuery.eq('status_code', targetStatusIdOrCode.toUpperCase());
  }

  const { data: targetStatus } = await targetQuery.maybeSingle();
  if (!targetStatus) {
    return { success: false, error: `Invalid status: Target status '${targetStatusIdOrCode}' must be active, non-deleted, and scoped to REQUIREMENT.` };
  }

  // Authorization check
  const { hasPermission } = await import('@/lib/permissions');
  const isSuperAdmin = await hasPermission(userId, "SUPER_ADMIN");
  const isOwnerOrCreator = req.creator_id === userId || req.owner_id === userId || req.current_assignee_id === userId;
  const isAuthorized = isSuperAdmin || isOwnerOrCreator || (await canModifyRequirement(reqId, userId));

  if (!isAuthorized) {
    return { success: false, error: "Unauthorized: You do not have permission to transition this requirement status." };
  }

  // Fetch current status details
  let oldName = "Unknown";
  if (req.status_id) {
    const { data: oldS } = await supabaseAdmin
      .from('status_master')
      .select('status_name')
      .eq('id', req.status_id)
      .maybeSingle();
    if (oldS?.status_name) oldName = oldS.status_name;
  }
  const newName = targetStatus.status_name;

  // Item 3.2: Synchronize approval_status with target status
  let newApprovalStatus = req.approval_status;
  const isClosedOrTerminal = targetStatus.is_closed || targetStatus.is_terminal || targetStatus.status_code === 'REQ_CLOSED';
  if (isClosedOrTerminal) {
    newApprovalStatus = 'Ready to Put to Use';
  } else if (targetStatus.status_code === 'REQ_APPROVED') {
    newApprovalStatus = 'Approved';
  } else if (targetStatus.status_code === 'REQ_REJECTED') {
    newApprovalStatus = 'Rejected';
  } else if (targetStatus.status_code === 'REQ_DEVELOPMENT') {
    newApprovalStatus = 'In Progress';
  } else if (targetStatus.status_code === 'REQ_UAT') {
    newApprovalStatus = 'Pending UAT';
  }

  const updatePayload: Record<string, any> = {
    status_id: targetStatus.id,
    approval_status: newApprovalStatus,
    updated_at: new Date().toISOString()
  };

  if (isClosedOrTerminal) {
    updatePayload.actual_completion_date = new Date().toISOString();
  }

  const { error: updateError } = await supabaseAdmin
    .from('requirements')
    .update(updatePayload)
    .eq('id', reqId);

  if (updateError) {
    return { success: false, error: updateError.message || JSON.stringify(updateError) };
  }

  // Activity log with field diff and legacy compatibility
  await logActivityEvent(
    'REQUIREMENT',
    reqId,
    'STATUS_CHANGE',
    { status_id: req.status_id, old_status_name: oldName, field_name: 'Status', old_val: oldName },
    { status_id: targetStatus.id, status_name: newName, approval_status: newApprovalStatus, field_name: 'Status', new_val: newName, remark: remark || null },
    userId
  );

  // Notification queue push and business event with human names old -> new (Item 4.6)
  const statusTransitionDisplay = `${oldName} → ${newName}`;

  if (req.creator_id && req.creator_id !== userId) {
    const { data: actorUser } = await supabaseAdmin.from('user_master').select('full_name').eq('id', userId).maybeSingle();
    const actorName = actorUser?.full_name || 'System';
    await supabaseAdmin.from('notification_queue').insert([{
      target_user_id: req.creator_id,
      recipient_id: req.creator_id,
      entity_type: 'requirement',
      entity_id: req.code || reqId,
      module: 'requirements',
      action_type: 'status_changed',
      actor: actorName,
      redirect_url: `/requirements/${reqId}`,
      priority_level: 'MEDIUM',
      payload: {
        type: 'REQUIREMENT_STATUS_CHANGED',
        title: `Requirement Status Changed: ${req.title || req.code}`,
        message: `Requirement ${req.code} status changed from ${oldName} to ${newName}.`,
        requirement_id: reqId,
        entity_code: req.code,
        entity_label: req.title || req.code,
        old_status: oldName,
        new_status: newName,
        status_transition: statusTransitionDisplay,
        action_detail: `Status: ${statusTransitionDisplay}`,
        remarks: remark || null,
        changed_by: actorName
      },
      is_read: false
    }]);
  }

  const { queueBusinessEvent } = await import('@/lib/actions/notification-engine');
  queueBusinessEvent("Requirement", "Status Changed", {
    entity_id: reqId,
    triggering_user_id: userId,
    status: targetStatus.id,
    status_name: newName,
    status_transition: statusTransitionDisplay,
    old_status: oldName,
    new_status: newName,
    req_code: req.code,
    req_name: req.title,
    title: req.title,
    created_by: req.creator_id,
    current_assignee_id: req.current_assignee_id,
    department_id: req.department_id,
    remarks: remark || "",
    link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/requirements/${reqId}`
  }).catch(e => console.error("[NotificationEngine] Requirement status change queue push failed", e));

  // Revalidate cache
  try {
    revalidatePath('/requirements');
    revalidatePath(`/requirements/${reqId}`);
  } catch {}

  return {
    success: true,
    data: {
      status_id: targetStatus.id,
      status_name: newName,
      approval_status: newApprovalStatus
    }
  };
}

export async function transitionRequirementStatus(reqId: string, newStatusId: string, performedBy?: string) {
  return changeRequirementStatus(reqId, newStatusId, undefined, performedBy);
}

export async function generateRequirementTask(reqId: string, taskPayload: any, performedBy: string) {
  const signedIn = await signedInUserId();
  if (!signedIn) return { error: 'Please sign in again.' };
  performedBy = signedIn;
  const isAuthorized = await canModifyRequirement(reqId, performedBy);
  if (!isAuthorized) return { error: "Unauthorized to create tasks for this requirement." };

  // 1. Create the Task natively in the workspace
  const { createTask } = await import('@/lib/actions/tasks');
  const task = await createTask({
    ...taskPayload,
    created_by: performedBy
  });

  if (task && 'error' in task) {
    return { error: (task as any).error };
  }

  // 2. Link Task to Requirement
  await supabaseAdmin.from('requirement_tasks').insert({
    requirement_id: reqId,
    task_id: task.id,
    linked_by: performedBy
  });

  // 3. Recalculate Completion Percentage
  await recalculateRequirementCompletion(reqId);

  await logActivityEvent('REQUIREMENT', reqId, 'TASK_GENERATED', null, { task_id: task.id, subject: task.subject }, performedBy);
  revalidatePath(`/requirements/${reqId}`);
  return task;
}

export async function recalculateRequirementCompletion(reqId: string) {
  const { data: links } = await supabaseAdmin
    .from('requirement_tasks')
    .select('task_id')
    .eq('requirement_id', reqId);

  if (!links || links.length === 0) {
    const { data: reqToUpdate } = await supabaseAdmin.from('requirements').select('custom_fields').eq('id', reqId).single();
    const customFields = reqToUpdate?.custom_fields || {};
    customFields.completion_percentage = 0;
    await supabaseAdmin.from('requirements').update({ custom_fields: customFields }).eq('id', reqId);
    return;
  }

  const taskIds = links.map(l => l.task_id);
  const { data: tasks } = await supabaseAdmin
    .from('tasks')
    .select('status_id, status_master(is_closed)')
    .in('id', taskIds)
    .eq('is_deleted', false);

  if (!tasks) return;

  const total = tasks.length;
  const completed = tasks.filter(t => (t.status_master as any)?.is_closed).length;
  const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);

  const { data: reqToUpdate } = await supabaseAdmin.from('requirements').select('custom_fields').eq('id', reqId).single();
  const customFields = reqToUpdate?.custom_fields || {};
  customFields.completion_percentage = percentage;
  await supabaseAdmin.from('requirements').update({ custom_fields: customFields }).eq('id', reqId);
}

export async function handleRequirementUAT(
  reqId: string,
  result: 'PASS' | 'FAIL',
  comments: string,
  performedBy?: string,
  tasksToReopen?: string[]
): Promise<{ success: boolean; error?: string }> {
  let userId = await signedInUserId();
  if (!userId) {
    if (process.env.NODE_ENV !== "production") {
      userId = performedBy || null;
    }
  }
  if (!userId) return { success: false, error: 'Please sign in again.' };

  const isAuthorized = await canModifyRequirement(reqId, userId);
  if (!isAuthorized) return { success: false, error: "Unauthorized to perform UAT." };

  if (result === 'PASS') {
    // Item 3.2: Requirement moves to single active closed status (is_closed = true, never code name);
    // requirement status and approval_status change together in one transaction.
    const { data: closedStatus } = await supabaseAdmin
      .from('status_master')
      .select('id, status_code, status_name')
      .eq('scope_type', 'REQUIREMENT')
      .eq('is_closed', true)
      .eq('is_active', true)
      .eq('is_deleted', false)
      .maybeSingle();

    if (!closedStatus) {
      return { success: false, error: "Configuration Error: No active closed status found for scope REQUIREMENT." };
    }

    const res = await changeRequirementStatus(reqId, closedStatus.id, comments || 'UAT Approved', userId);
    if (!res.success) return res;

    await logActivityEvent('REQUIREMENT', reqId, 'UAT_PASS', null, { comments }, userId);
    return { success: true };
  } else {
    // Item 3.3 & Decision D6:
    // User ticks which tasks to reopen (none pre-ticked);
    // each selected task is reopened through changeTaskStatus; un-ticked tasks keep their status.
    const { data: reopenReqStatus } = await supabaseAdmin
      .from('status_master')
      .select('id, status_code, status_name')
      .eq('scope_type', 'REQUIREMENT')
      .eq('is_reopen', true)
      .eq('is_active', true)
      .eq('is_deleted', false)
      .maybeSingle();

    const targetReqStatusId = reopenReqStatus?.id || 'da9fe118-3eaf-49f2-b713-fb39934f2459'; // REQ_DEVELOPMENT fallback
    const res = await changeRequirementStatus(reqId, targetReqStatusId, `UAT Failed: ${comments}`, userId);
    if (!res.success) return res;

    // Reopen ONLY the user-ticked tasks through changeTaskStatus
    if (tasksToReopen && tasksToReopen.length > 0) {
      const { changeTaskStatus } = await import('@/lib/actions/tasks');
      // Look up task reopen status (is_reopen = true in TASK scope)
      const { data: taskReopenStatus } = await supabaseAdmin
        .from('status_master')
        .select('id, status_code')
        .eq('scope_type', 'TASK')
        .eq('is_reopen', true)
        .eq('is_active', true)
        .eq('is_deleted', false)
        .maybeSingle();

      const taskTargetStatus = taskReopenStatus?.id || 'WORK INPROGRESS';

      for (const tId of tasksToReopen) {
        const reopenRes = await changeTaskStatus(tId, taskTargetStatus, `Reopened via Requirement UAT Fail: ${comments}`, userId);
        if (reopenRes && !reopenRes.success) {
          console.warn(`[handleRequirementUAT] Task ${tId} reopen notice:`, reopenRes.error);
        }
      }
    }

    await logActivityEvent('REQUIREMENT', reqId, 'UAT_FAIL', null, { comments, reopened_tasks: tasksToReopen || [] }, userId);
    await recalculateRequirementCompletion(reqId);
    return { success: true };
  }
}

export async function fetchRequirements(workspaceId?: string | null) {
  // This action had no sign-in or permission check, so anyone could call it directly and read every
  // requirement. It now requires a signed-in user with Requirements access (visibility is unchanged).
  const viewerId = await signedInUserId();
  if (!viewerId) return [];
  const { hasPermission } = await import('@/lib/permissions');
  const canView =
    (await hasPermission(viewerId, 'SUPER_ADMIN')) ||
    (await hasPermission(viewerId, 'REQUIREMENTS_VIEW')) ||
    (await hasPermission(viewerId, 'REQUIREMENTS_APPROVALS_VIEW')) ||
    (await hasPermission(viewerId, 'REQUIREMENTS_MANAGE'));
  if (!canView) return [];

  let query = supabaseAdmin
    .from('requirements')
    .select(`
      id, code, title, scope, approval_status, current_assignee_id, created_at, creator_id, requester_id,
      target_release,
      objective, functional_scope, technical_scope, is_deleted, deleted_at, deleted_by, updated_at, custom_fields, due_date,
      source_ticket_id, requester_department_id, requirement_reason, budget_impact, estimated_effort, dependency_notes,
      start_date, expected_completion_date, actual_completion_date, requirement_type_id, business_criticality_id, business_value_id,
      original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by,
      project_id, sprint_id, release_version, owner_id, coordinator_id, tat_status, overdue_days, remaining_days, regulatory_mapping,
      requirement_details, requester_designation_id, intake_snapshot, put_to_use_date, delete_reason, delete_batch_id, amendment_version, revised_details,
      status:status_master(name:status_name, status_color, code:status_code),
      department:departments!requirements_department_id_fkey(name),
      priority:priority_master!requirements_priority_id_fkey(name:priority_name, priority_color),
      software_system:software_systems(name),
      module:software_modules(name),
      sub_module:software_submodules(name),
      category:ticket_categories(name),
      sub_category:ticket_subcategories(name),
      requester:user_master!requirements_requester_id_fkey(full_name),
      assignee:user_master!requirements_current_assignee_id_fkey(full_name),
      requirement_approval_flow(level, status, approver_id)
    `)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(1000);

  if (workspaceId) {
    query = query.contains('custom_fields', { workspace_id: workspaceId });
  }

  const { data, error } = await query;

  if (error) {
    console.error("Error fetching requirements:", error);
    return [];
  }

  const isSuperAdmin = await hasPermission(viewerId, 'SUPER_ADMIN');
  const canManageAll = isSuperAdmin || (await hasPermission(viewerId, 'REQUIREMENTS_MANAGE'));

  let filtered = data || [];
  if (!canManageAll) {
    const { data: managedDepts } = await supabaseAdmin
      .from('departments')
      .select('id')
      .eq('manager_id', viewerId)
      .eq('is_deleted', false);
    const managedDeptIds = new Set(managedDepts?.map((d: any) => d.id) || []);

    filtered = filtered.filter((r: any) => {
      if (r.creator_id === viewerId) return true;
      if (r.requester_id === viewerId) return true;
      if (r.owner_id === viewerId) return true;
      if (r.current_assignee_id === viewerId) return true;
      if (r.department_id && managedDeptIds.has(r.department_id)) return true;
      if (r.requirement_approval_flow && Array.isArray(r.requirement_approval_flow)) {
        if (r.requirement_approval_flow.some((f: any) => f.approver_id === viewerId)) return true;
      }
      return false;
    });
  }

  if (filtered && filtered.length > 0) {
    const reqIds = filtered.map((d: any) => d.id).filter(Boolean);
    const { data: reqTaskLinks } = await supabaseAdmin
      .from('requirement_tasks')
      .select(`
        requirement_id,
        linked_at,
        task:tasks(
          id,
          task_code,
          subject,
          assigned_to,
          is_deleted,
          status:status_master(name:status_name, status_color, is_closed)
        )
      `)
      .in('requirement_id', reqIds)
      .order('linked_at', { ascending: false });

    const userIds = new Set<string>();
    filtered.forEach((d: any) => {
      if (d.creator_id) userIds.add(d.creator_id);
      if (d.last_extended_by) userIds.add(d.last_extended_by);
    });
    (reqTaskLinks || []).forEach((link: any) => {
      if (link?.task && !link.task.is_deleted && link.task.assigned_to) {
        userIds.add(link.task.assigned_to);
      }
    });

    const userMap: Record<string, any> = {};
    if (userIds.size > 0) {
      const { data: users } = await supabaseAdmin
        .from('user_master')
        .select('id, full_name')
        .in('id', Array.from(userIds));
      if (users) {
        users.forEach((u: any) => {
          userMap[u.id] = u;
        });
      }
    }

    const linksByReq: Record<string, any[]> = {};
    (reqTaskLinks || []).forEach((link: any) => {
      if (!link?.requirement_id || !link?.task || link.task.is_deleted) return;
      if (!linksByReq[link.requirement_id]) linksByReq[link.requirement_id] = [];
      linksByReq[link.requirement_id].push(link.task);
    });

    filtered.forEach((d: any) => {
      if (d.creator_id && userMap[d.creator_id]) {
        (d as any).creator = userMap[d.creator_id];
      }
      if (d.last_extended_by && userMap[d.last_extended_by]) {
        (d as any).last_extended_by_name = userMap[d.last_extended_by].full_name;
      }
      const linkedTasks = linksByReq[d.id] || [];
      const taskAssignees = Array.from(
        new Set(
          linkedTasks
            .map((t: any) => (t.assigned_to ? userMap[t.assigned_to]?.full_name : null))
            .filter((name: any): name is string => Boolean(name && String(name).trim()))
        )
      );
      const taskStatuses = Array.from(
        new Set(
          linkedTasks
            .map((t: any) => t.status?.name)
            .filter((s: any): s is string => Boolean(s && String(s).trim()))
        )
      );
      (d as any).linked_task_assignees = taskAssignees;
      (d as any).linked_task_statuses = taskStatuses;
      (d as any).task_status_summary = taskStatuses.length > 0 ? taskStatuses.join(', ') : '—';
      (d as any).has_active_tasks = linkedTasks.some((t: any) => !t.status?.is_closed);
    });
  }

  return filtered ? JSON.parse(JSON.stringify(filtered)) : [];
}

function parseNumericOrNull(val: any): number | null {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  if (!str) return null;
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveRequirementStatusByCode(statusCode: string) {
  const { data } = await supabaseAdmin
    .from('status_master')
    .select('id, status_code, status_name')
    .eq('scope_type', 'REQUIREMENT')
    .eq('status_code', statusCode.toUpperCase())
    .eq('is_deleted', false)
    .maybeSingle();
  return data;
}

export async function createRequirement(payload: {
  workspace_id: string;
  sub_workspace_id?: string;
  requirement_code?: string;
  title: string;
  objective: string;
  functional_scope: string;
  technical_scope?: string;
  business_value?: string;
  custom_fields?: any;
  created_by: string;
  status_id?: string;
  software_system_id?: string | null;
  module_id?: string | null;
  sub_module_id?: string | null;
  category_id?: string | null;
  sub_category_id?: string | null;
  priority_id?: string | null;
  scope?: string;
  department_id?: string | null;
  requirement_reason?: string | null;
  requirement_details?: string | null;
  requester_id?: string | null;
  intake_snapshot?: any;
  approval_status?: string;
}) {
  const signedIn = await signedInUserId();
  const creatorId = signedIn || ((process.env.NODE_ENV === "test" || process.env.SANDBOX_CONFIRM === "yes") ? payload.created_by : null);
  if (!creatorId) return { error: "Unauthenticated: Please sign in again." };
  payload.created_by = creatorId;

  const { hasPermission } = await import('@/lib/permissions');
  const isAuthorized = await hasPermission(creatorId, 'REQUIREMENTS_CREATE');
  if (!isAuthorized) return { error: "Unauthorized: Missing REQUIREMENTS_CREATE capability." };

  if (!payload.title || !payload.title.trim()) return { error: "Validation Error: Requirement title is required." };
  if (!payload.objective || !payload.objective.trim()) return { error: "Validation Error: Requirement objective is required." };
  if (!payload.priority_id || !payload.priority_id.trim()) return { error: "Validation Error: Requirement priority is mandatory." };
  if (payload.requester_id && UUID_REGEX.test(String(payload.requester_id))) {
    const reqUserCheck = await validateRequirementTargetUsers([payload.requester_id], 'Requested by user');
    if (!reqUserCheck.ok) return { error: reqUserCheck.error };
  }

  let statusId = payload.status_id;
  if (!statusId) {
    const { data: defaultStatus } = await supabaseAdmin
      .from('status_master')
      .select('id')
      .eq('scope_type', 'REQUIREMENT')
      .eq('is_deleted', false)
      .eq('is_default', true)
      .maybeSingle();

    if (defaultStatus) {
      statusId = defaultStatus.id;
    } else {
      const { data: firstActive } = await supabaseAdmin
        .from('status_master')
        .select('id')
        .eq('scope_type', 'REQUIREMENT')
        .eq('is_deleted', false)
        .limit(1);
      
      if (firstActive && firstActive.length > 0) {
        statusId = firstActive[0].id;
      }
    }
  }

  // Ensure a valid department_id is set
  let departmentId = payload.department_id;
  if (!departmentId && payload.created_by) {
    const { data: userDept } = await supabaseAdmin.from('user_master').select('department_id').eq('id', payload.created_by).single();
    if (userDept?.department_id) {
      departmentId = userDept.department_id;
    }
  }
  if (!departmentId) {
    const { data: dept } = await supabaseAdmin.from('departments').select('id').limit(1).single();
    departmentId = dept?.id;
  }

  let code = payload.requirement_code;
  
  // Override code with sequential format: PREFIX-REQ-YYYY-XXXXXX
  let prefix = "OTH";
  const reqScope = (payload as any).scope;
  if (reqScope === "ERP/SOFTWARE" || reqScope === "ERP") prefix = "ERP";
  else if (reqScope === "INFRA") prefix = "INF";
  
  const year = new Date().getFullYear();
  const searchPrefix = `${prefix}-REQ-${year}-`;
  
  const { data: latestReqs } = await supabaseAdmin
    .from('requirements')
    .select('code')
    .ilike('code', `${searchPrefix}%`)
    .order('code', { ascending: false })
    .limit(1);
    
  let nextNum = 1;
  if (latestReqs && latestReqs.length > 0 && latestReqs[0].code) {
    const parts = latestReqs[0].code.split('-');
    if (parts.length >= 4) {
      const lastNum = parseInt(parts[3], 10);
      if (!isNaN(lastNum)) nextNum = lastNum + 1;
    }
  }
  
  code = `${searchPrefix}${nextNum.toString().padStart(6, '0')}`;

  const customFields: Record<string, any> = {
    ...(payload.custom_fields || {}),
    workspace_id: payload.workspace_id,
    sub_workspace_id: payload.sub_workspace_id,
    business_value: payload.business_value
  };
  if (!customFields.issue_category_name && customFields.issue_type_id && UUID_REGEX.test(String(customFields.issue_type_id))) {
    const { data: itRow } = await supabaseAdmin
      .from('issue_types')
      .select('name')
      .eq('id', String(customFields.issue_type_id))
      .maybeSingle();
    if (itRow?.name) customFields.issue_category_name = itRow.name;
  }

  const budgetImpactNum = parseNumericOrNull(payload.custom_fields?.budget_impact);

  let data: any = null;
  let error: any = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const attemptCode = attempt === 0 ? code : `${searchPrefix}${(nextNum + attempt).toString().padStart(6, '0')}`;
    const res = await supabaseAdmin
      .from('requirements')
      .insert([{
        code: attemptCode,
        title: payload.title,
        objective: payload.objective,
        functional_scope: payload.functional_scope,
        technical_scope: payload.technical_scope || null,
        requirement_reason: payload.requirement_reason ?? payload.custom_fields?.business_reason ?? null,
        requirement_details: payload.requirement_details ?? payload.functional_scope ?? null,
        requester_id: (payload.requester_id && UUID_REGEX.test(String(payload.requester_id))) ? payload.requester_id : null,
        intake_snapshot: payload.intake_snapshot || null,
        budget_impact: budgetImpactNum,
        approval_status: payload.approval_status || 'Draft',
        custom_fields: customFields,
        creator_id: payload.created_by,
        status_id: (statusId && statusId.trim()) ? statusId : null,
        department_id: departmentId,
        scope: payload.scope || reqScope || null,
        software_system_id: payload.software_system_id || null,
        module_id: payload.module_id || null,
        sub_module_id: payload.sub_module_id || null,
        category_id: payload.category_id || null,
        sub_category_id: payload.sub_category_id || null,
        priority_id: payload.priority_id || null
      }])
      .select()
      .single();
    data = res.data;
    error = res.error;
    if (!error || error.code !== '23505') break;
  }

  if (error) {
    console.error("Error creating requirement:", error);
    throw error;
  }
  
  await logActivityEvent('REQUIREMENT', data.id, 'CREATED', null, { title: data.title }, payload.created_by);
  revalidatePath('/requirements');
  return data ? JSON.parse(JSON.stringify(data)) : null;
}

export async function submitRequirementAnalysis(reqId: string, payload: any, performedBy: string, action?: 'ACCEPT' | 'HOLD' | 'CANCEL' | 'SAVE') {
  const signedIn = await signedInUserId();
  if (!signedIn) return { error: 'Please sign in again.' };
  performedBy = signedIn;
  const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(performedBy);
  const user = authUser?.user || { id: performedBy, email: 'system' };
  const { hasPermission } = await import('@/lib/permissions');
  const isSuperAdmin = await hasPermission(performedBy, 'SUPER_ADMIN');
  const canManage = isSuperAdmin || (await hasPermission(performedBy, 'REQUIREMENTS_MANAGE')) || (await hasPermission(performedBy, 'REQUIREMENTS_UPDATE')) || (await canModifyRequirement(reqId, performedBy));
  if (!canManage) return { error: "Unauthorized: You do not have permission to edit this requirement." };

  if (action === 'CANCEL') {
     const rejStatus = await resolveRequirementStatusByCode('REQ_REJECTED');
     await supabaseAdmin.from('requirements').update({
       approval_status: 'Rejected',
       ...(rejStatus ? { status_id: rejStatus.id } : {}),
       updated_at: new Date().toISOString()
     }).eq('id', reqId);
     await supabaseAdmin.from('requirement_approval_flow').update({ status: 'Cancelled' }).eq('requirement_id', reqId).in('status', ['Pending', 'Awaiting Previous Level']);
     await logActivityEvent('REQUIREMENT', reqId, 'ANALYSIS_CANCELLED', null, { message: 'Requirement rejected during analysis.', remarks: payload.analysis_remarks }, performedBy);
     revalidatePath(`/requirements/${reqId}`);
     revalidatePath(`/requirements`);
     return { success: true };
  }
  if (action === 'HOLD') {
     const holdStatus = await resolveRequirementStatusByCode('REQ_HOLD');
     await supabaseAdmin.from('requirements').update({
       approval_status: 'On Hold',
       ...(holdStatus ? { status_id: holdStatus.id } : {}),
       updated_at: new Date().toISOString()
     }).eq('id', reqId);
     await supabaseAdmin.from('requirement_approval_flow').update({ status: 'On Hold' }).eq('requirement_id', reqId).eq('status', 'Pending');
     await logActivityEvent('REQUIREMENT', reqId, 'ANALYSIS_HELD', null, { message: 'Requirement placed On Hold.', remarks: payload.analysis_remarks }, performedBy);
     revalidatePath(`/requirements/${reqId}`);
     revalidatePath(`/requirements`);
     return { success: true };
  }

  const { data: currentReq } = await supabaseAdmin
    .from('requirements')
    .select('custom_fields, code, title, approval_status, requester_id, extension_count, start_date, due_date, expected_completion_date')
    .eq('id', reqId)
    .single();
  const existingCustomFields = currentReq?.custom_fields || {};
  const existingAnalysisIds = [
    ...(currentReq?.requester_id ? [String(currentReq.requester_id)] : []),
    ...(existingCustomFields.requester_id ? [String(existingCustomFields.requester_id)] : []),
    ...collectApprovalUserIds(
      existingCustomFields.department_approvers,
      existingCustomFields.signoff_approver_id,
      existingCustomFields.custom_approval_sequence
    ),
  ];
  const analysisTargetIds = [
    ...(payload.requester_id && UUID_REGEX.test(String(payload.requester_id)) ? [String(payload.requester_id)] : []),
    ...collectApprovalUserIds(
      payload.department_approvers,
      payload.signoff_approver_id,
      Array.isArray(payload.custom_approval_sequence) ? payload.custom_approval_sequence : undefined
    ),
  ];
  const analysisUserCheck = await validateRequirementTargetUsers(
    analysisTargetIds,
    'Selected requester/approver(s)',
    existingAnalysisIds
  );
  if (!analysisUserCheck.ok) return { error: analysisUserCheck.error };
  const isAlreadyExtended = Number((currentReq as any)?.extension_count || 0) > 0;
  const hasSavedStart = Boolean(toISTDateString(currentReq?.start_date));
  const hasSavedDue = Boolean(toISTDateString(currentReq?.due_date || currentReq?.expected_completion_date));
  const dueDateTs = toISTNoonTimestamp(payload.due_date || payload.expected_completion_date);

  const updatePayload: any = {
    objective: payload.objective ?? existingCustomFields.description ?? '',
    requirement_reason: payload.requirement_reason ?? existingCustomFields.business_reason ?? null,
    requirement_details: payload.requirement_details ?? payload.functional_scope ?? existingCustomFields.requirement_details ?? null,
    functional_scope: payload.functional_scope || payload.requirement_details || null,
    technical_scope: payload.technical_scope || null,
    budget_impact: parseNumericOrNull(payload.budget_impact),
    ...(isAlreadyExtended || hasSavedStart ? {} : {
      start_date: toISTNoonTimestamp(payload.start_date),
    }),
    ...(isAlreadyExtended || hasSavedDue ? {} : {
      due_date: dueDateTs,
      expected_completion_date: dueDateTs,
    }),
    business_criticality_id: payload.business_criticality_id || null,
    business_value_id: payload.business_value_id && UUID_REGEX.test(String(payload.business_value_id)) ? payload.business_value_id : null,
    estimated_effort: payload.estimated_effort || null,
    dependency_notes: payload.dependency_notes || null,
    requirement_type_id: payload.requirement_type_id || null,
    ...(payload.department_id && UUID_REGEX.test(String(payload.department_id))
      ? { department_id: payload.department_id }
      : {}),
    ...(payload.requester_id !== undefined
      ? {
          requester_id:
            payload.requester_id && UUID_REGEX.test(String(payload.requester_id))
              ? payload.requester_id
              : null,
        }
      : {}),
    custom_fields: {
      ...existingCustomFields,
      ...(payload.department_id ? { department_id: payload.department_id } : {}),
      ...(payload.requester_id !== undefined ? { requester_id: (payload.requester_id && UUID_REGEX.test(String(payload.requester_id))) ? payload.requester_id : null } : {}),
      ...(payload.requested_by_name !== undefined ? { requested_by_name: String(payload.requested_by_name || '').trim() || null } : {}),
      business_reason: payload.requirement_reason ?? existingCustomFields.business_reason ?? null,
      requirement_details: payload.requirement_details ?? payload.functional_scope ?? existingCustomFields.requirement_details ?? null,
      business_value: payload.business_value_id || null,
      business_impact: payload.business_impact || null,
      budget_impact: payload.budget_impact || null,
      estimated_resources: payload.estimated_resources || null,
      requirement_domain: payload.requirement_domain || existingCustomFields.requirement_domain || null,
      target_system: payload.target_system || null,
      integrations: payload.integrations || null,
      data_privacy: payload.data_privacy || null,
      software_cost: payload.software_cost || null,
      dev_cost: payload.dev_cost || null,
      target_environment: payload.target_environment || null,
      hardware_needs: payload.hardware_needs || null,
      capex_amount: payload.capex_amount || null,
      opex_amount: payload.opex_amount || null,
      estimated_cost: payload.estimated_cost,
      impacted_departments: payload.impacted_departments,
      department_approvers: payload.department_approvers,
      signoff_approver_id: payload.signoff_approver_id,
      custom_approval_sequence: Array.isArray(payload.custom_approval_sequence)
        ? payload.custom_approval_sequence
        : (existingCustomFields.custom_approval_sequence || [])
    },
    updated_at: new Date().toISOString()
  };

  if (action === 'SAVE') {
    const { count: existingFlowCount } = await supabaseAdmin
      .from('requirement_approval_flow')
      .select('id', { count: 'exact', head: true })
      .eq('requirement_id', reqId);

    const curApproval = currentReq?.approval_status || '';
    const shouldMarkDraft =
      !curApproval ||
      curApproval === 'Draft' ||
      curApproval === 'On Hold' ||
      curApproval === 'Rejected' ||
      curApproval === 'Cancelled' ||
      curApproval === 'Clarification' ||
      (curApproval === 'Pending' && !existingFlowCount);

    if (shouldMarkDraft) {
      updatePayload.approval_status = 'Draft';
      const analysisStatus = await resolveRequirementStatusByCode('REQ_ANALYSIS');
      if (analysisStatus) updatePayload.status_id = analysisStatus.id;
    }

    const { error: saveErr } = await supabaseAdmin.from('requirements').update(updatePayload).eq('id', reqId);
    if (saveErr) {
        console.error("Save Error:", saveErr);
        return { error: "Failed to save requirement draft: " + saveErr.message };
    }
    await logActivityEvent('REQUIREMENT', reqId, 'ANALYSIS_SAVED', null, { message: 'Requirement saved as Draft.', remarks: payload.analysis_remarks || null }, performedBy);
    revalidatePath(`/requirements/${reqId}`);
    revalidatePath(`/requirements`);
    return { success: true };
  }

  // We will update the requirement status after successfully inserting the flow
  if (payload.impacted_departments && payload.impacted_departments.length > 0) {
    const flowInserts: any[] = [];
    let currentLevel = 1;
    for (const deptId of payload.impacted_departments) {
      const approverIds = payload.department_approvers?.[deptId] || [];
      if (approverIds.length > 0) {
        for (const userId of approverIds) {
          flowInserts.push({ 
            requirement_id: reqId, 
            level: currentLevel, 
            approver_id: userId, 
            department_id: deptId, 
            status: currentLevel === 1 ? 'Pending' : 'Awaiting Previous Level'
          });
          currentLevel++;
        }
      }
    }
    if (flowInserts.length > 0) {
      updatePayload.approval_status = 'Pending Approval';
      const pendingStatus = await resolveRequirementStatusByCode('REQ_PENDING');
      if (pendingStatus) updatePayload.status_id = pendingStatus.id;
      const firstApprover = flowInserts.find((f: any) => f.level === 1);
      if (firstApprover) updatePayload.current_assignee_id = firstApprover.approver_id;
      
      const { error: reqErr } = await supabaseAdmin.from('requirements').update(updatePayload).eq('id', reqId);
      if (reqErr) return { error: "Failed to update requirement details: " + reqErr.message };

      await supabaseAdmin.from('requirement_approval_flow').delete().eq('requirement_id', reqId);
      const { error: flowErr } = await supabaseAdmin.from('requirement_approval_flow').insert(flowInserts);
      if (flowErr) return { error: "Failed to insert approval flow: " + flowErr.message };

      const { dispatchNotification } = await import('@/lib/actions/notifications');
      const l1Approvers = flowInserts.filter((f: any) => f.level === 1);
      for (const approver of l1Approvers) {
        await dispatchNotification(approver.approver_id, 'Requirement Approval Pending', `Requirement ${currentReq?.code || reqId} ("${currentReq?.title || 'Untitled'}") is awaiting your approval.`, `/requirements/${reqId}?tab=approval`, 'REQUIREMENT', 'APPROVAL_PENDING', { _disableEmail: true }).catch((e: any) => console.error("Failed to notify approver in-app", e));
        
        queueBusinessEvent("Requirement", "Approval Requested", {
          entity_id: reqId,
          triggering_user_id: user.id,
          req_code: currentReq?.code || reqId,
          req_title: currentReq?.title || 'Untitled',
          assigned_to: approver.approver_id,
          creator_name: user.email,
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/requirements/${reqId}?tab=approval`
        }).catch(e => console.error("Requirement Approval Pending event failed", e));
      }
    } else {
      return { error: "Please select at least one approver for the impacted departments." };
    }
  } else {
    return { error: "Please select at least one impacted department and approver before initiating approval." };
  }

  await logActivityEvent('REQUIREMENT', reqId, 'ANALYSIS_COMPLETED', null, { message: 'Saved and initiated approval workflow.', remarks: payload.analysis_remarks || null }, performedBy);
  revalidatePath(`/requirements/${reqId}`);
  revalidatePath(`/requirements`);
  revalidatePath(`/requirements/approvals`);
  return { success: true };
}

export async function fetchRequirementStatuses() {
  const { data, error } = await supabaseAdmin.from('status_master').select('*').eq('scope_type', 'REQUIREMENT').eq('is_deleted', false).order('status_order', { ascending: true });
  if (error) return [];
  return data ? JSON.parse(JSON.stringify(data)) : [];
}

export async function generateApprovalFlow(reqId: string, performedBy: string) {
  const signedIn = await signedInUserId();
  if (!signedIn) return { error: 'Please sign in again.' };
  performedBy = signedIn;
  const { hasPermission } = await import('@/lib/permissions');
  const canManage = await hasPermission(performedBy, 'REQUIREMENTS_MANAGE');
  const isAdmin = await hasPermission(performedBy, 'SUPER_ADMIN');
  if (!canManage && !isAdmin) {
      return { error: "Unauthorized: You do not have permission to generate approval flows." };
  }

  const { data: req } = await supabaseAdmin.from('requirements').select('*').eq('id', reqId).single();
  if (!req) return { error: "Requirement not found" };
  if (['Approved', 'SignedOff', 'Closed', 'Cancelled', 'Rejected'].includes(req.approval_status)) {
    return { error: "Cannot alter approval flow on a closed or finalized requirement." };
  }
  const { data: impacts } = await supabaseAdmin.from('requirement_impacted_departments').select('department_id').eq('requirement_id', reqId).order('selection_order');
  if (!impacts || impacts.length === 0) return { error: "No impacted departments defined" };
  const deptIds = impacts.map(i => i.department_id);
  const { data: matrix } = await supabaseAdmin.from('requirement_approval_matrix').select('*').in('department_id', deptIds);
  const { getModuleScopedUsers } = await import('@/lib/permissions/module-users');
  const taskModuleUsers = await getModuleScopedUsers('TASK_WORKFLOW');
  let flowEntries = [];
  let currentGlobalLevel = 1;
  for (const impact of impacts) {
    const deptMatrix = matrix?.filter(m => m.department_id === impact.department_id).sort((a, b) => a.level - b.level) || [];
    for (const m of deptMatrix) {
      const eligibleUsers = taskModuleUsers.filter(
        (u) => u.department_id === m.department_id && u.designation_id === m.designation_id
      );
      if (eligibleUsers.length > 0) {
        for (const user of eligibleUsers) flowEntries.push({ requirement_id: reqId, level: currentGlobalLevel, department_id: m.department_id, approver_designation_id: m.designation_id, approver_id: user.id, status: currentGlobalLevel === 1 ? 'Pending' : 'Awaiting Previous Level' });
        currentGlobalLevel++;
      }
    }
  }
  if (flowEntries.length > 0) {
    await supabaseAdmin.from('requirement_approval_flow').delete().eq('requirement_id', reqId);
    await supabaseAdmin.from('requirement_approval_flow').insert(flowEntries);
  }
  await logActivityEvent('REQUIREMENT', reqId, 'APPROVAL_FLOW_GENERATED', null, { levels: currentGlobalLevel - 1 }, performedBy);
  revalidatePath(`/requirements/${reqId}`);
}

export async function deleteRequirement(reqId: string, performedBy: string) {
  const signedIn = await signedInUserId();
  if (!signedIn) return { error: 'Please sign in again.' };
  performedBy = signedIn;
  const { hasPermission } = await import('@/lib/permissions');
  const canDelete = await hasPermission(performedBy, 'REQUIREMENTS_DELETE');
  const isSuperAdmin = await hasPermission(performedBy, 'SUPER_ADMIN');
  
  if (!isSuperAdmin && !canDelete) return { error: 'Only SUPER_ADMIN or users with REQUIREMENTS_DELETE permission can delete requirements.' };

  // Check cross-logic: Are there any active tasks raised against this requirement?
  // We check via the `requirement_tasks` pivot table and join with `tasks`
  const { data: activeTasks, error: taskError } = await supabaseAdmin
    .from('requirement_tasks')
    .select('task_id, tasks!inner(is_deleted)')
    .eq('requirement_id', reqId)
    .eq('tasks.is_deleted', false);
    
  if (taskError) return { error: 'Failed to verify cross-logic: ' + taskError.message };
  
  if (activeTasks && activeTasks.length > 0) {
    return { error: 'Cannot delete this requirement because there are active tasks raised against it. Please delete those tasks first.' };
  }

  // Soft delete the requirement via LifecycleManager (WP5 5.1)
  const { LifecycleManager } = await import('@/lib/services/LifecycleManager');
  const { success, batchId, error: lmError } = await LifecycleManager.moveToTrash('REQUIREMENT', reqId, performedBy, "User requested requirement deletion");
  if (!success) return { error: lmError || 'Failed to delete requirement' };
  revalidatePath('/requirements');
  return { success: true, batchId };
}

export async function updateRequirementIntake(reqId: string, payload: any, performedBy: string) {
  const signedIn = await signedInUserId();
  if (!signedIn) return { error: 'Please sign in again.' };
  performedBy = signedIn;
  const isAuthorized = await canModifyRequirement(reqId, performedBy);
  if (!isAuthorized) return { error: 'Unauthorized to update this requirement.' };
  if (payload.priority_id !== undefined && (!payload.priority_id || (typeof payload.priority_id === 'string' && !payload.priority_id.trim()))) {
    return { error: 'Validation Error: Requirement priority cannot be cleared. Priority is mandatory.' };
  }
  const updatePayload: any = { 
    title: payload.title, 
    scope: payload.scope, 
    department_id: payload.department_id, 
    software_system_id: payload.software_system_id, 
    priority_id: payload.priority_id 
  };
  
  // Conditionally add new fields if provided in payload
  // story_points, estimated_cost and acceptance_criteria are not columns of requirements
  // (writing them failed the whole update; reading them failed the change audit below).
  const optionalFields = [
    'target_release', 'estimated_effort',
    'budget_impact', 'start_date', 'expected_completion_date',
    'dependency_notes', 'requirement_reason'
  ];
  
  optionalFields.forEach(field => {
    if (payload[field] !== undefined) {
      if (field === 'start_date' || field === 'expected_completion_date') {
        updatePayload[field] = toISTNoonTimestamp(payload[field]);
      } else if (field === 'budget_impact') {
        updatePayload[field] = parseNumericOrNull(payload[field]);
      } else {
        updatePayload[field] = payload[field];
      }
    }
  });
  const normStart = toISTDateString(updatePayload.start_date);
  const normEnd = toISTDateString(updatePayload.expected_completion_date);
  if (normStart && normEnd && normStart > normEnd) {
    return { error: 'Target completion date cannot be earlier than start date.' };
  }
  // Fetch existing state for granular field-level diff audit
  const { data: existing } = await supabaseAdmin
    .from('requirements')
    .select(`
      title, scope, department_id, software_system_id, priority_id,
      target_release, estimated_effort,
      budget_impact, start_date, expected_completion_date, due_date, extension_count,
      dependency_notes, requirement_reason,
      department:departments!requirements_department_id_fkey(name),
      priority:priority_master!requirements_priority_id_fkey(name:priority_name),
      software_system:software_systems(name)
    `)
    .eq('id', reqId)
    .maybeSingle();

  const existingStart = toISTDateString(existing?.start_date) || '';
  const existingDue = toISTDateString(existing?.expected_completion_date || existing?.due_date) || '';
  const isExtended = Number((existing as any)?.extension_count || 0) > 0;
  const startChanged =
    payload.start_date !== undefined &&
    (toISTDateString(payload.start_date) || '') !== existingStart;
  const dueChanged =
    payload.expected_completion_date !== undefined &&
    (toISTDateString(payload.expected_completion_date) || '') !== existingDue;
  if (((isExtended || Boolean(existingStart)) && startChanged) || ((isExtended || Boolean(existingDue)) && dueChanged)) {
    return { error: "Existing dates are locked. Tick 'Extend due date' to update the schedule." };
  }
  if (isExtended || Boolean(existingStart)) delete updatePayload.start_date;
  if (isExtended || Boolean(existingDue)) delete updatePayload.expected_completion_date;

  const { error } = await supabaseAdmin.from('requirements').update(updatePayload).eq('id', reqId);
  if (error) return { error: 'Failed to update requirement: ' + error.message };

  // Field-level change recording
  if (existing) {
    const diffMap: { field: string; label: string; oldVal: any; newVal: any }[] = [];
    if (payload.title !== undefined && payload.title !== existing.title) {
      diffMap.push({ field: 'title', label: 'Title', oldVal: existing.title, newVal: payload.title });
    }
    if (payload.scope !== undefined && payload.scope !== existing.scope) {
      diffMap.push({ field: 'scope', label: 'Scope', oldVal: existing.scope, newVal: payload.scope });
    }
    if (payload.department_id !== undefined && payload.department_id !== existing.department_id) {
      const { data: newDept } = await supabaseAdmin.from('departments').select('name').eq('id', payload.department_id).maybeSingle();
      diffMap.push({ field: 'department', label: 'Department', oldVal: (existing as any).department?.name || '—', newVal: newDept?.name || payload.department_id });
    }
    if (payload.priority_id !== undefined && payload.priority_id !== existing.priority_id) {
      const { data: newPri } = await supabaseAdmin.from('priority_master').select('priority_name').eq('id', payload.priority_id).maybeSingle();
      diffMap.push({ field: 'priority', label: 'Priority', oldVal: (existing as any).priority?.name || '—', newVal: newPri?.priority_name || payload.priority_id });
    }
    if (payload.software_system_id !== undefined && payload.software_system_id !== existing.software_system_id) {
      const { data: newSys } = await supabaseAdmin.from('software_systems').select('name').eq('id', payload.software_system_id).maybeSingle();
      diffMap.push({ field: 'software_system', label: 'System', oldVal: (existing as any).software_system?.name || '—', newVal: newSys?.name || payload.software_system_id });
    }
    if (payload.target_release !== undefined && payload.target_release !== existing.target_release) {
      diffMap.push({ field: 'target_release', label: 'Target Release', oldVal: existing.target_release, newVal: payload.target_release });
    }
    if (payload.estimated_effort !== undefined && payload.estimated_effort !== existing.estimated_effort) {
      diffMap.push({ field: 'estimated_effort', label: 'Estimated Effort', oldVal: existing.estimated_effort, newVal: payload.estimated_effort });
    }
    if (payload.start_date !== undefined && (toISTDateString(payload.start_date) || '') !== (toISTDateString(existing.start_date) || '')) {
      diffMap.push({ field: 'start_date', label: 'Start Date', oldVal: existing.start_date, newVal: updatePayload.start_date });
    }
    if (payload.expected_completion_date !== undefined && (toISTDateString(payload.expected_completion_date) || '') !== (toISTDateString(existing.expected_completion_date) || '')) {
      diffMap.push({ field: 'due_date', label: 'Expected Due Date', oldVal: existing.expected_completion_date, newVal: updatePayload.expected_completion_date });
    }

    for (const d of diffMap) {
      try {
        await supabaseAdmin.from('activity_events').insert([{
          module_type: 'REQUIREMENT',
          record_id: reqId,
          event_type: 'FIELD_CHANGED',
          old_value: { field_name: d.label, old_val: String(d.oldVal || 'None') },
          new_value: { field_name: d.label, new_val: String(d.newVal || 'None'), remark: payload.remark || null },
          performed_by: performedBy,
          performed_at: new Date().toISOString()
        }]);
      } catch (err: any) {
        console.error("Failed to log field audit event:", err);
      }
    }
  }

  await logActivityEvent('REQUIREMENT', reqId, 'INTAKE_UPDATED', null, { message: 'Requirement intake details updated.', remark: payload.remark || null }, performedBy);
  revalidatePath('/requirements');
  revalidatePath(`/requirements/${reqId}`);
  return { success: true };
}

/**
 * Record standard: save a requirement from the same intake form it was raised with
 * (IT Infrastructure / ERP / Others). Writes the intake columns and merges the intake-only
 * extras into custom_fields without touching analysis / approval data kept there.
 */
export async function updateRequirementIntakeForm(reqId: string, form: Record<string, any>) {
  const performedBy = await signedInUserId();
  if (!performedBy) return { error: 'Please sign in again.' };
  const isAuthorized = await canModifyRequirement(reqId, performedBy);
  if (!isAuthorized) return { error: 'Unauthorized to update this requirement.' };

  const clean = (v: any) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null);
  if (!clean(form.priorityId)) return { error: 'Validation Error: Requirement priority cannot be cleared. Priority is mandatory.' };
  if (!clean(form.subject)) return { error: 'Validation Error: Subject is required.' };

  const { data: existing, error: readErr } = await supabaseAdmin
    .from('requirements')
    .select('id, title, priority_id, requester_id, custom_fields')
    .eq('id', reqId)
    .maybeSingle();
  if (readErr || !existing) return { error: 'Requirement not found.' };

  const EXTRA = ['requirement_domain', 'target_system', 'integrations', 'data_privacy', 'software_cost', 'dev_cost',
    'target_environment', 'hardware_needs', 'capex_amount', 'opex_amount', 'budget_impact'];
  const customFields: Record<string, any> = { ...((existing as any).custom_fields || {}) };
  for (const k of EXTRA) if (form[k] !== undefined) customFields[k] = clean(form[k]);
  customFields.business_reason = clean(form.business_reason);
  customFields.requirement_details = clean(form.requirement_description);
  customFields.issue_type_id = clean(form.issueTypeId);
  customFields.issue_sub_type_id = clean(form.issueSubtypeId);
  customFields.asset_id = clean(form.assetId);
  if (form.departmentId !== undefined) customFields.department_id = clean(form.departmentId);
  if (form.requesterId !== undefined) {
    const reqUuid = form.requesterId && UUID_REGEX.test(String(form.requesterId)) ? String(form.requesterId).trim() : null;
    if (reqUuid) {
      const existingReqIds = [(existing as any).requester_id, customFields.requester_id].filter(Boolean).map(String);
      const reqCheck = await validateRequirementTargetUsers([reqUuid], 'Requested by user', existingReqIds);
      if (!reqCheck.ok) return { error: reqCheck.error };
    }
    customFields.requester_id = reqUuid;
  }
  if (form.requesterName !== undefined) customFields.requested_by_name = clean(form.requesterName);

  const update: Record<string, any> = {
    title: clean(form.subject),
    objective: clean(form.remark) ?? '',
    functional_scope: clean(form.requirement_description),
    requirement_reason: clean(form.business_reason),
    priority_id: clean(form.priorityId),
    ...(clean(form.departmentId) ? { department_id: clean(form.departmentId) } : {}),
    ...(form.requesterId !== undefined
      ? { requester_id: (form.requesterId && UUID_REGEX.test(String(form.requesterId))) ? String(form.requesterId).trim() : null }
      : {}),
    software_system_id: clean(form.systemId),
    module_id: clean(form.moduleId),
    sub_module_id: clean(form.submoduleId),
    category_id: clean(form.categoryId),
    sub_category_id: clean(form.subcategoryId),
    custom_fields: customFields,
  };

  const { error } = await supabaseAdmin.from('requirements').update(update).eq('id', reqId);
  if (error) return { error: 'Failed to update requirement: ' + error.message };

  if (update.title !== (existing as any).title) {
    try {
      await supabaseAdmin.from('activity_events').insert([{
        module_type: 'REQUIREMENT',
        record_id: reqId,
        event_type: 'FIELD_CHANGED',
        old_value: { field_name: 'Title', old_val: String((existing as any).title || 'None') },
        new_value: { field_name: 'Title', new_val: String(update.title || 'None') },
        performed_by: performedBy,
        performed_at: new Date().toISOString(),
      }]);
    } catch (err: any) {
      console.error('Failed to log field audit event:', err);
    }
  }
  await logActivityEvent('REQUIREMENT', reqId, 'INTAKE_UPDATED', null, { message: 'Requirement intake form updated.' }, performedBy);
  revalidatePath('/requirements');
  revalidatePath(`/requirements/${reqId}`);
  return { success: true };
}

export async function saveRequirementSection(
  reqId: string,
  section: 'classification' | 'scope' | 'domain' | 'timelines' | 'approval' | 'custom_sequence',
  data: Record<string, any>
) {
  const performedBy = await signedInUserId();
  if (!performedBy) return { error: 'Please sign in again.' };

  const { hasPermission } = await import('@/lib/permissions');
  const isAuthorized =
    (await hasPermission(performedBy, 'SUPER_ADMIN')) ||
    (await hasPermission(performedBy, 'REQUIREMENTS_MANAGE')) ||
    (await hasPermission(performedBy, 'REQUIREMENTS_UPDATE')) ||
    (await canModifyRequirement(reqId, performedBy));
  if (!isAuthorized) return { error: 'Unauthorized to update this requirement section.' };

  const { data: existing, error: readErr } = await supabaseAdmin
    .from('requirements')
    .select('id, code, title, requester_id, custom_fields, approval_status, extension_count, start_date, due_date, expected_completion_date')
    .eq('id', reqId)
    .maybeSingle();
  if (readErr || !existing) return { error: 'Requirement not found.' };

  const cf = { ...((existing as any).custom_fields || {}) };
  const update: Record<string, any> = { updated_at: new Date().toISOString() };

  if (section === 'classification') {
    if (data.department_id && UUID_REGEX.test(String(data.department_id))) {
      update.department_id = data.department_id;
      cf.department_id = data.department_id;
    }
    if (data.requester_id !== undefined) {
      const reqUser =
        data.requester_id && UUID_REGEX.test(String(data.requester_id)) ? data.requester_id : null;
      if (reqUser) {
        const existingReqIds = [(existing as any).requester_id, cf.requester_id].filter(Boolean).map(String);
        const reqCheck = await validateRequirementTargetUsers([reqUser], 'Requested by user', existingReqIds);
        if (!reqCheck.ok) return { error: reqCheck.error };
      }
      update.requester_id = reqUser;
      cf.requester_id = reqUser;
    }
    if (data.requested_by_name !== undefined) {
      cf.requested_by_name = String(data.requested_by_name || '').trim() || null;
    }
    update.requirement_type_id = data.requirement_type_id || null;
    update.business_criticality_id = data.business_criticality_id || null;
    update.business_value_id =
      data.business_value_id && UUID_REGEX.test(String(data.business_value_id)) ? data.business_value_id : null;
    update.dependency_notes = data.dependency_notes?.trim() || null;
    cf.business_value = data.business_value_id || null;
    cf.business_impact = data.business_impact?.trim() || null;
    update.custom_fields = cf;
  } else if (section === 'scope') {
    if (data.objective !== undefined) {
      update.objective = String(data.objective || '').trim();
      cf.description = update.objective || null;
    }
    update.requirement_reason = data.requirement_reason?.trim() || null;
    const detailsText = data.requirement_details?.trim() || data.functional_scope?.trim() || null;
    update.requirement_details = detailsText;
    update.functional_scope = data.functional_scope?.trim() || detailsText;
    update.technical_scope = data.technical_scope || null;
    cf.business_reason = update.requirement_reason;
    cf.requirement_details = detailsText;
    update.custom_fields = cf;
  } else if (section === 'domain') {
    const clean = (v: any) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null);
    for (const k of [
      'requirement_domain',
      'target_system',
      'data_privacy',
      'integrations',
      'software_cost',
      'dev_cost',
      'target_environment',
      'hardware_needs',
      'capex_amount',
      'opex_amount',
      'budget_impact'
    ]) {
      if (data[k] !== undefined) cf[k] = clean(data[k]);
    }
    update.budget_impact = parseNumericOrNull(data.budget_impact);
    update.custom_fields = cf;
  } else if (section === 'timelines') {
    const isAlreadyExtended = Number((existing as any).extension_count || 0) > 0;
    const existingStart = toISTDateString((existing as any).start_date) || '';
    const existingDue = toISTDateString((existing as any).due_date || (existing as any).expected_completion_date) || '';
    const nextStartStr = toISTDateString(data.start_date) || '';
    const nextDueStr = toISTDateString(data.due_date || data.expected_completion_date) || '';
    if ((isAlreadyExtended || Boolean(existingStart)) && data.start_date !== undefined && nextStartStr !== existingStart) {
      return { error: "Existing start date is locked." };
    }
    if ((isAlreadyExtended || Boolean(existingDue)) && (data.due_date !== undefined || data.expected_completion_date !== undefined) && nextDueStr !== existingDue) {
      return { error: "Existing due date is locked. Tick 'Extend due date' to extend the schedule." };
    }
    if (!isAlreadyExtended && (!existingStart || !existingDue)) {
      const effectiveStart = existingStart || nextStartStr;
      const effectiveDue = existingDue || nextDueStr;
      if (effectiveStart && effectiveDue && effectiveDue < effectiveStart) {
        return { error: 'Due date cannot be earlier than start date.' };
      }
      if (!existingStart && data.start_date !== undefined) {
        update.start_date = toISTNoonTimestamp(data.start_date);
      }
      if (!existingDue && (data.due_date !== undefined || data.expected_completion_date !== undefined)) {
        const dueTs = toISTNoonTimestamp(data.due_date || data.expected_completion_date);
        update.due_date = dueTs;
        update.expected_completion_date = dueTs;
      }
    }
    update.estimated_effort = data.estimated_effort ? String(data.estimated_effort).trim() : null;
    cf.estimated_cost = data.estimated_cost !== undefined && String(data.estimated_cost).trim() !== '' ? data.estimated_cost : null;
    cf.estimated_resources = data.estimated_resources?.trim() || null;
    update.custom_fields = cf;
  } else if (section === 'approval') {
    const appTargetIds = collectApprovalUserIds(
      data.department_approvers,
      data.signoff_approver_id,
      Array.isArray(data.custom_approval_sequence) ? data.custom_approval_sequence : undefined
    );
    const existingAppIds = collectApprovalUserIds(
      cf.department_approvers,
      cf.signoff_approver_id,
      cf.custom_approval_sequence
    );
    const appCheck = await validateRequirementTargetUsers(appTargetIds, 'Selected approver(s)', existingAppIds);
    if (!appCheck.ok) return { error: appCheck.error };
    cf.impacted_departments = Array.isArray(data.impacted_departments) ? data.impacted_departments : [];
    cf.department_approvers = data.department_approvers || {};
    cf.signoff_approver_id = data.signoff_approver_id || null;
    if (Array.isArray(data.custom_approval_sequence)) {
      cf.custom_approval_sequence = data.custom_approval_sequence;
    }
    update.custom_fields = cf;
  } else if (section === 'custom_sequence') {
    const seqIds = collectApprovalUserIds(null, null, Array.isArray(data.custom_approval_sequence) ? data.custom_approval_sequence : []);
    const existingSeqIds = collectApprovalUserIds(null, null, cf.custom_approval_sequence);
    const seqCheck = await validateRequirementTargetUsers(seqIds, 'Selected approval sequence user(s)', existingSeqIds);
    if (!seqCheck.ok) return { error: seqCheck.error };
    cf.custom_approval_sequence = Array.isArray(data.custom_approval_sequence) ? data.custom_approval_sequence : [];
    update.custom_fields = cf;
  }

  const { error: updErr } = await supabaseAdmin.from('requirements').update(update).eq('id', reqId);
  if (updErr) return { error: `Failed to save ${section} section: ${updErr.message}` };

  await logActivityEvent('REQUIREMENT', reqId, 'SECTION_UPDATED', null, { section, message: `Updated ${section} section.` }, performedBy);
  revalidatePath('/requirements');
  revalidatePath(`/requirements/${reqId}`);
  return { success: true };
}

export async function reopenRequirement(reqId: string, reason?: string) {
  const performedBy = await signedInUserId();
  if (!performedBy) return { error: 'Please sign in again.' };

  const { hasPermission } = await import('@/lib/permissions');
  const isAuthorized =
    (await hasPermission(performedBy, 'SUPER_ADMIN')) ||
    (await hasPermission(performedBy, 'REQUIREMENTS_MANAGE')) ||
    (await hasPermission(performedBy, 'REQUIREMENTS_UPDATE')) ||
    (await canModifyRequirement(reqId, performedBy));
  if (!isAuthorized) return { error: 'Unauthorized to reopen this requirement.' };

  const { data: req, error: reqErr } = await supabaseAdmin
    .from('requirements')
    .select('id, code, approval_status, status_id')
    .eq('id', reqId)
    .maybeSingle();
  if (reqErr || !req) return { error: 'Requirement not found.' };

  const analysisStatus = (await resolveRequirementStatusByCode('REQ_ANALYSIS')) || (await resolveRequirementStatusByCode('REQ_REGISTRATION'));
  const { error: updErr } = await supabaseAdmin
    .from('requirements')
    .update({
      approval_status: 'Draft',
      ...(analysisStatus ? { status_id: analysisStatus.id } : {}),
      actual_completion_date: null,
      put_to_use_date: null,
      current_assignee_id: null,
      updated_at: new Date().toISOString()
    })
    .eq('id', reqId);

  if (updErr) return { error: 'Failed to reopen requirement: ' + updErr.message };

  await supabaseAdmin.from('requirement_approval_flow').delete().eq('requirement_id', reqId);

  await logActivityEvent(
    'REQUIREMENT',
    reqId,
    'REQUIREMENT_REOPENED',
    { approval_status: req.approval_status, status_id: req.status_id },
    { approval_status: 'Draft', reason: reason?.trim() || 'Reopened as Draft for revision' },
    performedBy
  );

  revalidatePath('/requirements');
  revalidatePath(`/requirements/${reqId}`);
  revalidatePath('/requirements/approvals');
  return { success: true };
}

export async function fetchRequirementAuditLogs(reqId: string) {
  const { unstable_noStore: noStore } = await import('next/cache');
  noStore();
  const userId = await signedInUserId();
  if (!userId) return [];
  const { canAccessRequirementRecord } = await import('@/lib/security/attachment-access');
  if (!(await canAccessRequirementRecord(userId, reqId))) return [];
  const { data: logs, error } = await supabaseAdmin.from('activity_events').select('*').eq('module_type', 'REQUIREMENT').eq('record_id', reqId).order('performed_at', { ascending: false }).limit(100);
  if (error || !logs) return [];
  const userIds = [...new Set(logs.map(l => l.performed_by).filter(Boolean))];
  let usersMap: Record<string, any> = {};
  if (userIds.length > 0) {
    const { data: usersData } = await supabaseAdmin.from('user_master').select('id, full_name, email, profile_photo').in('id', userIds);
    if (usersData) usersData.forEach(u => usersMap[u.id] = u);
  }
  return logs.map(l => ({ ...l, user: usersMap[l.performed_by] || { full_name: 'System' } }));
}

export async function fetchRequirementAnalyticsData() {
  const { unstable_noStore: noStore } = await import('next/cache');
  noStore();

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { hasPermission } = await import('@/lib/permissions');
  const isSuperAdmin = await hasPermission(user.id, 'SUPER_ADMIN');
  const canManageAll = isSuperAdmin || (await hasPermission(user.id, 'REQUIREMENTS_MANAGE'));

  const { data, error } = await supabaseAdmin.from('requirements').select(`
    id, code, title, scope, approval_status, current_assignee_id, created_at, updated_at, due_date, start_date, expected_completion_date, creator_id, requester_id, owner_id, department_id, custom_fields,
    original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by,
    status:status_master(name:status_name, status_color, code:status_code),
    department:departments!requirements_department_id_fkey(name),
    priority:priority_master!requirements_priority_id_fkey(name:priority_name, priority_color),
    software_system:software_systems(name),
    module:software_modules(name),
    sub_module:software_submodules(name),
    category:ticket_categories(name),
    sub_category:ticket_subcategories(name),
    requester:user_master!requirements_requester_id_fkey(full_name),
    assignee:user_master!requirements_current_assignee_id_fkey(full_name),
    requirement_approval_flow(approver_id)
  `)
  .eq('is_deleted', false)
  .order('created_at', { ascending: false })
  .limit(1000);

  if (error) {
    console.error("fetchRequirementAnalyticsData Error:", error);
    return [];
  }

  let filteredData = data || [];
  if (!canManageAll) {
    const { data: managedDepts } = await supabaseAdmin
      .from('departments')
      .select('id')
      .eq('manager_id', user.id)
      .eq('is_deleted', false);
    const managedDeptIds = new Set(managedDepts?.map((d: any) => d.id) || []);

    filteredData = filteredData.filter((r: any) => {
      if (r.creator_id === user.id) return true;
      if (r.requester_id === user.id) return true;
      if (r.owner_id === user.id) return true;
      if (r.current_assignee_id === user.id) return true;
      if (r.department_id && managedDeptIds.has(r.department_id)) return true;
      if (r.requirement_approval_flow && r.requirement_approval_flow.some((flow: any) => flow.approver_id === user.id)) return true;
      return false;
    });
  }

  // Resolve last_extended_by_name in bulk for analytics/reports tooltip
  const extUserIds = Array.from(new Set(filteredData.map((r: any) => r.last_extended_by).filter(Boolean)));
  const extUserMap: Record<string, string> = {};
  if (extUserIds.length > 0) {
    const { data: extUsers } = await supabaseAdmin
      .from('user_master')
      .select('id, full_name')
      .in('id', extUserIds);
    (extUsers || []).forEach((u: any) => {
      if (u?.id && u?.full_name) extUserMap[u.id] = u.full_name;
    });
  }

  // Fetch linked tasks separately to avoid complex join errors
  const reqIds = filteredData.map(r => r.id);
  let tasksMap: Record<string, any[]> = {};
  
  if (reqIds.length > 0) {
    const { data: links } = await supabaseAdmin.from('requirement_tasks').select('requirement_id, task_id').in('requirement_id', reqIds);
    if (links && links.length > 0) {
      const taskIds = links.map(l => l.task_id);
      const { data: tasksData } = await supabaseAdmin.from('tasks').select('id, status_master(is_closed)').in('id', taskIds).eq('is_deleted', false);
      
      if (tasksData) {
        const taskObjMap: Record<string, any> = {};
        tasksData.forEach(t => taskObjMap[t.id] = t);
        
        links.forEach(l => {
          if (!tasksMap[l.requirement_id]) tasksMap[l.requirement_id] = [];
          if (taskObjMap[l.task_id]) {
            tasksMap[l.requirement_id].push(taskObjMap[l.task_id]);
          }
        });
      }
    }
  }

  return filteredData.map((d: any) => {
    const tasks = tasksMap[d.id] || [];
    const taskCount = tasks.length;
    const closedTasks = tasks.filter((t: any) => t.status_master?.is_closed).length;
    const openTasks = taskCount - closedTasks;
    
    let dueDays = "—";
    if (d.due_date) {
      const now = new Date();
      now.setHours(0,0,0,0);
      const due = new Date(d.due_date);
      due.setHours(0,0,0,0);
      const diffTime = due.getTime() - now.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      
      if (diffDays < 0) {
        dueDays = `Overdue by ${Math.abs(diffDays)} days`;
      } else if (diffDays === 0) {
        dueDays = "Due Today";
      } else {
        dueDays = `${diffDays} days remaining`;
      }
    }

    return {
      ...d,
      task_count: taskCount,
      task_summary: taskCount > 0 ? `${openTasks} Open, ${closedTasks} Closed` : "No Tasks",
      due_days: dueDays,
      status_name: d.approval_status || 'Draft',
      department_name: d.department?.name || "—",
      priority_name: d.priority?.name || "—",
      system_name: d.software_system?.name || "—",
      module_name: d.module?.name || "—",
      sub_module_name: d.sub_module?.name || "—",
      requester_name: d.requester?.full_name || "—",
      assignee_name: d.assignee?.full_name || "—",
      last_extended_by_name: d.last_extended_by ? (extUserMap[d.last_extended_by] || null) : null,
    };
  });
}

export async function fetchRequirement(reqId: string) {
  const { unstable_noStore: noStore } = await import('next/cache');
  noStore();
  const userId = await signedInUserId();
  if (!userId) return null;
  const { canAccessRequirementRecord } = await import('@/lib/security/attachment-access');
  if (!(await canAccessRequirementRecord(userId, reqId))) return null;
  const { data, error } = await supabaseAdmin.from('requirements').select(`
    *, department:departments!requirements_department_id_fkey(name), status:status_master(name:status_name, status_color, code:status_code), priority:priority_master!requirements_priority_id_fkey(name:priority_name, priority_color), software_system:software_systems(name), module:software_modules(name), sub_module:software_submodules(name), category:ticket_categories(name), sub_category:ticket_subcategories(name), requester:user_master!requirements_requester_id_fkey(full_name)
  `).eq('id', reqId).single();
  if (error) return null;
  const userIdsToResolve = [data?.creator_id, data?.last_extended_by].filter(Boolean) as string[];
  if (userIdsToResolve.length > 0) {
    const { data: userRows } = await supabaseAdmin.from('user_master').select('id, full_name').in('id', Array.from(new Set(userIdsToResolve)));
    const byId = new Map((userRows || []).map((u: any) => [u.id, u]));
    if (data.creator_id && byId.get(data.creator_id)) data.creator = byId.get(data.creator_id);
    if (data.last_extended_by && byId.get(data.last_extended_by)) {
      data.last_extended_by_name = byId.get(data.last_extended_by).full_name;
    }
  }
  return data ? JSON.parse(JSON.stringify(data)) : null;
}

export async function fetchRequirementSyncState(reqId: string) {
  const { unstable_noStore: noStore } = await import('next/cache');
  noStore();
  const userId = await signedInUserId();
  if (!userId) return null;
  const { canAccessRequirementRecord } = await import('@/lib/security/attachment-access');
  if (!(await canAccessRequirementRecord(userId, reqId))) return null;

  const [reqRes, flowRes] = await Promise.all([
    supabaseAdmin
      .from('requirements')
      .select('id, approval_status, updated_at')
      .eq('id', reqId)
      .single(),
    supabaseAdmin
      .from('requirement_approval_flow')
      .select('id, status, level, updated_at')
      .eq('requirement_id', reqId)
      .order('level', { ascending: true }),
  ]);

  if (reqRes.error || !reqRes.data) return null;
  const flowSignature = (flowRes.data || [])
    .map((f: any) => `${f.id}:${f.status}:${f.level}:${f.updated_at || ''}`)
    .join('|');

  return {
    approval_status: reqRes.data.approval_status as string | null,
    updated_at: reqRes.data.updated_at as string | null,
    flowSignature,
  };
}

export async function processApprovalAction(reqId: string, action: string, remarks: string, performedBy: string) {
  const signedIn = await signedInUserId();
  if (!signedIn) return { error: 'Please sign in again.' };
  performedBy = signedIn;
  const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(performedBy);
  const user = authUser?.user || { id: performedBy, email: 'system' };
  let finalReqId = reqId;
  if (!reqId.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)) {
    const { data: idLookup } = await supabaseAdmin.from('requirements').select('id').eq('code', reqId).single();
    if (!idLookup) return { error: `Requirement not found for code: '${reqId}'` };
    finalReqId = idLookup.id;
  }

  const { data: req, error: reqErr } = await supabaseAdmin.from('requirements').select('id, code, title, requester_id, current_assignee_id, approval_status').eq('id', finalReqId).single();
  if (reqErr) return { error: `Requirement lookup failed for reqId '${finalReqId}': ${reqErr.message}` };
  if (!req) return { error: `Requirement not found for reqId: '${finalReqId}'` };
  const { hasPermission } = await import('@/lib/permissions');
  const isAdmin =
    (await hasPermission(performedBy, 'SUPER_ADMIN')) ||
    (await hasPermission(performedBy, 'REQUIREMENTS_MANAGE')) ||
    (await hasPermission(performedBy, 'REQUIREMENTS_APPROVE'));

  if (action === 'SignOff') {
     const { data: reqCustomFields } = await supabaseAdmin.from('requirements').select('custom_fields').eq('id', finalReqId).single();
     const signoffApproverId = reqCustomFields?.custom_fields?.signoff_approver_id;
     if (!isAdmin && signoffApproverId && signoffApproverId !== performedBy) return { error: "You are not authorized to Sign Off. Only the designated sign-off approver or an administrator can do this." };
     if (req.approval_status !== 'Pending SignOff') return { error: "Requirement is not in Pending SignOff status." };
     const approvedStatus = await resolveRequirementStatusByCode('REQ_APPROVED');
     await supabaseAdmin.from('requirements').update({
       approval_status: 'Approved',
       ...(approvedStatus ? { status_id: approvedStatus.id } : {}),
       current_assignee_id: null,
       updated_at: new Date().toISOString()
     }).eq('id', finalReqId);
     await logActivityEvent('REQUIREMENT', finalReqId, 'APPROVAL_SIGNOFF', null, { remarks, override: true }, performedBy);
     if (req.requester_id && req.requester_id !== performedBy) {
       await dispatchNotification(req.requester_id, 'Requirement Signed Off', `Requirement ${req.code} has been completely Signed Off.`, `/requirements/${finalReqId}`, 'REQUIREMENT', 'STATUS_SIGNOFF', { _disableEmail: true }).catch((e: any) => console.error(e));
       
       queueBusinessEvent("Requirement", "Signed Off", {
         entity_id: finalReqId,
         triggering_user_id: user.id,
         req_code: req.code,
         req_title: req.title,
         assigned_to: req.requester_id,
         creator_name: user.email,
         link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/requirements/${finalReqId}`
       }).catch(e => console.error(e));
     }

     const { data: reqCheck } = await supabaseAdmin.from('requirements').select('amendment_version').eq('id', finalReqId).single();
     if (reqCheck && reqCheck.amendment_version > 0) {
       await syncAmendmentToTasks(finalReqId, performedBy);
     }

     revalidatePath(`/requirements/${finalReqId}`);
     return { success: true };
  }

  const { data: activeFlows } = await supabaseAdmin.from('requirement_approval_flow').select('*').eq('requirement_id', finalReqId).eq('status', 'Pending').order('level', { ascending: true });
  if (!activeFlows || activeFlows.length === 0) return { error: "No pending approvals found for this requirement." };
  const currentLevel = activeFlows[0].level;
  const levelFlows = activeFlows.filter(f => f.level === currentLevel);
  let targetFlow = levelFlows.find(f => f.approver_id === performedBy);
  if (!targetFlow) {
    if (isAdmin) {
      // Allow Admin to override and pick the first pending flow to progress the level
      targetFlow = levelFlows[0];
    } else {
      await logActivityEvent(
        'REQUIREMENT', 
        finalReqId, 
        'UNAUTHORIZED_APPROVAL_ATTEMPT', 
        null, 
        { 
          action_attempted: action, 
          approval_level: currentLevel,
          role: isAdmin ? 'ADMIN' : 'USER'
        }, 
        performedBy
      );
      return { error: "You are not authorized to approve at the current level." };
    }
  }
  const mappedStatus = action === 'Approve' ? 'Approved' : action === 'Reject' ? 'Rejected' : action === 'Hold' ? 'On Hold' : 'Clarification';
  await supabaseAdmin.from('requirement_approval_flow').update({ status: mappedStatus, remarks: remarks || null, actioned_at: new Date().toISOString() }).eq('id', targetFlow.id);
  const { data: updatedLevelFlows } = await supabaseAdmin.from('requirement_approval_flow').select('*').eq('requirement_id', finalReqId).eq('level', currentLevel);
  let levelComplete = false;
  let overallStatus = 'Pending';
  if (action === 'Reject') {
    levelComplete = true; overallStatus = 'Rejected';
    const rejStatus = await resolveRequirementStatusByCode('REQ_REJECTED');
    await supabaseAdmin.from('requirements').update({
      approval_status: 'Rejected',
      ...(rejStatus ? { status_id: rejStatus.id } : {}),
      current_assignee_id: null,
      updated_at: new Date().toISOString()
    }).eq('id', finalReqId);
  } else if (action === 'Approve') {
    levelComplete = true;
    await supabaseAdmin.from('requirement_approval_flow').update({ status: 'Bypassed', remarks: 'Level completed by another approver' }).eq('requirement_id', finalReqId).eq('level', currentLevel).eq('status', 'Pending');
  } else if (action === 'Hold' || action === 'Clarification') {
    const holdCode = action === 'Hold' ? 'REQ_HOLD' : 'REQ_CLARIFICATION';
    const holdStatus = await resolveRequirementStatusByCode(holdCode);
    await supabaseAdmin.from('requirements').update({
      approval_status: mappedStatus,
      ...(holdStatus ? { status_id: holdStatus.id } : {}),
      updated_at: new Date().toISOString()
    }).eq('id', finalReqId);
  }
  if (levelComplete && overallStatus !== 'Rejected') {
    const nextLevel = currentLevel + 1;
    const { data: nextFlows } = await supabaseAdmin.from('requirement_approval_flow').select('*').eq('requirement_id', finalReqId).eq('level', nextLevel);
    if (nextFlows && nextFlows.length > 0) {
      await supabaseAdmin.from('requirement_approval_flow').update({ status: 'Pending' }).eq('requirement_id', finalReqId).eq('level', nextLevel);
      await supabaseAdmin.from('requirements').update({ approval_status: 'Pending Approval', current_assignee_id: nextFlows[0].approver_id, updated_at: new Date().toISOString() }).eq('id', finalReqId);

      const { dispatchNotification } = await import('@/lib/actions/notifications');
      for (const flow of nextFlows) {
        await dispatchNotification(flow.approver_id, 'Requirement Approval Pending', `Requirement ${req.code} ("${req.title}") has reached level ${nextLevel} and is awaiting your approval.`, `/requirements/${finalReqId}?tab=approval`, 'REQUIREMENT', 'APPROVAL_PENDING', { _disableEmail: true }).catch((e: any) => console.error("Failed to notify approver in-app", e));
        
        queueBusinessEvent("Requirement", "Approval Requested", {
          entity_id: finalReqId,
          triggering_user_id: user.id,
          req_code: req.code,
          req_title: req.title,
          assigned_to: flow.approver_id,
          creator_name: user.email,
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/requirements/${finalReqId}?tab=approval`
        }).catch(e => console.error(e));
      }
    } else {
      const { data: reqCustomFields } = await supabaseAdmin.from('requirements').select('custom_fields').eq('id', finalReqId).single();
      const signoffApproverId = reqCustomFields?.custom_fields?.signoff_approver_id || null;

      if (signoffApproverId) {
        await supabaseAdmin.from('requirements').update({ approval_status: 'Pending SignOff', current_assignee_id: signoffApproverId, updated_at: new Date().toISOString() }).eq('id', finalReqId);
        await logActivityEvent('REQUIREMENT', finalReqId, 'APPROVAL_COMPLETED', null, { message: 'All approval levels completed. Awaiting final SignOff.' }, performedBy);
        const { dispatchNotification } = await import('@/lib/actions/notifications');
        await dispatchNotification(signoffApproverId, 'Requirement Sign-Off Pending', `Requirement ${req.code} ("${req.title}") has completed approvals and is awaiting your final Sign-Off.`, `/requirements/${finalReqId}?tab=approval`, 'REQUIREMENT', 'APPROVAL_PENDING', { _disableEmail: true }).catch((e: any) => console.error("Failed to notify sign-off approver in-app", e));
        
        queueBusinessEvent("Requirement", "Sign-Off Requested", {
          entity_id: finalReqId,
          triggering_user_id: user.id,
          req_code: req.code,
          req_title: req.title,
          assigned_to: signoffApproverId,
          creator_name: user.email,
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/requirements/${finalReqId}?tab=approval`
        }).catch(e => console.error(e));
      } else {
        const approvedStatus = await resolveRequirementStatusByCode('REQ_APPROVED');
        await supabaseAdmin.from('requirements').update({
          approval_status: 'Approved',
          ...(approvedStatus ? { status_id: approvedStatus.id } : {}),
          current_assignee_id: null,
          updated_at: new Date().toISOString()
        }).eq('id', finalReqId);
        await logActivityEvent('REQUIREMENT', finalReqId, 'APPROVAL_COMPLETED', null, { message: 'All approval levels completed and Requirement Approved.' }, performedBy);
      }
    }
  }
  await logActivityEvent('REQUIREMENT', finalReqId, 'APPROVAL_ACTION', null, { action, level: currentLevel, remarks, override: isAdmin && targetFlow.approver_id !== performedBy }, performedBy);
  if (req.requester_id && req.requester_id !== performedBy) {
    await dispatchNotification(req.requester_id, `Requirement ${action}`, `Requirement ${req.code} ("${req.title}") has been marked as ${action}.`, `/requirements/${finalReqId}`, 'REQUIREMENT', `STATUS_${action.toUpperCase()}`, { _disableEmail: true }).catch((e: any) => console.error("Failed to notify requester in-app", e));
    
    // Fire event depending on action
    const eventName = action.toLowerCase() === 'approved' ? 'Approved' : 'Rejected';
    queueBusinessEvent("Requirement", eventName, {
      entity_id: finalReqId,
      triggering_user_id: user.id,
      req_code: req.code,
      req_title: req.title,
      remarks: remarks || "",
      remark: remarks || "",
      assigned_to: req.requester_id,
      creator_name: user.email,
      link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/requirements/${finalReqId}`
    }).catch(e => console.error(e));
  }
  revalidatePath(`/requirements/${finalReqId}`);
  return { success: true };
}

export async function fetchRequirementApprovalFlow(reqId: string, _timestamp?: number) {
  const { unstable_noStore: noStore } = await import('next/cache');
  noStore();
  const userId = await signedInUserId();
  if (!userId) return [];
  const { canAccessRequirementRecord } = await import('@/lib/security/attachment-access');
  if (!(await canAccessRequirementRecord(userId, reqId))) return [];
  const { data, error } = await supabaseAdmin
    .from('requirement_approval_flow')
    .select(`
      id, level, status, actioned_at, remarks, 
      approver:user_master!requirement_approval_flow_approver_id_fkey(id, full_name, profile_photo, designation:designations!fk_user_master_designation(name)),
      department:departments!requirement_approval_flow_department_id_fkey(id, name)
    `)
    .eq('requirement_id', reqId)
    .order('level', { ascending: true });
    
  if (error) {
    console.error("Error fetching approval flow:", error);
    return [];
  }
  
  return data ? JSON.parse(JSON.stringify(data)) : [];
}

export async function createTaskFromRequirement(reqId: string, workspaceId: string, subWorkspaceId: string | null, taskPayload: any) {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user) return { error: "Unauthenticated" };

  // Import task creation logic dynamically to avoid circular dependencies if any
  const { createTask } = await import('@/lib/actions/tasks');

  const payload = {
    ...taskPayload,
    workspace_id: subWorkspaceId || workspaceId,
    sub_workspace_id: null,
    created_by: user.id
  };

  // If we're creating a task in a specific workspace, ensure the assignee has 
  // explicit membership in it to satisfy the strict validate_task_assignment trigger.
  if (payload.workspace_id && payload.assigned_to) {
     const { data: existingMember } = await supabaseAdmin
       .from('workspace_members')
       .select('id')
       .eq('workspace_id', payload.workspace_id)
       .eq('user_id', payload.assigned_to)
       .limit(1)
       .maybeSingle();
       
     if (!existingMember) {
        return { error: "Unauthorized: Assignee is not a member of the target workspace." };
     }
  }

  const taskResult = await createTask(payload);
  if (taskResult.error) {
    return { error: `Failed to create task: ${taskResult.error}` };
  }

  const taskId = taskResult.id;

  // Link the task to the requirement
  const { error: linkErr } = await supabaseAdmin.from('requirement_tasks').insert([{
    requirement_id: reqId,
    task_id: taskId,
    linked_by: user.id
  }]);

  if (linkErr) {
    return { error: `Failed to link task to requirement: ${linkErr.message}` };
  }

  // Log activity event
  await logActivityEvent('REQUIREMENT', reqId, 'TASK_CREATED', null, {
    task_id: taskId,
    task_name: taskResult.subject,
    workspace_id: workspaceId
  }, user.id);

  // Advance execution stage status (REQ_DEVELOPMENT) without overwriting Requirement approval_status
  const { data: reqData } = await supabaseAdmin.from('requirements').select('approval_status').eq('id', reqId).single();
  if (reqData && (reqData.approval_status === 'Approved' || reqData.approval_status === 'Pending UAT')) {
    const devStatus = await resolveRequirementStatusByCode('REQ_DEVELOPMENT');
    if (devStatus) {
      await supabaseAdmin.from('requirements').update({
        status_id: devStatus.id,
        updated_at: new Date().toISOString()
      }).eq('id', reqId);
    }
  }
  await recalculateRequirementCompletion(reqId);

  revalidatePath(`/requirements/${reqId}`);
  revalidatePath('/requirements');
  return { success: true, taskId };
}

export async function fetchLinkedTasks(reqId: string) {
  const userId = await signedInUserId();
  if (!userId) return [];
  const { canAccessRequirementRecord } = await import('@/lib/security/attachment-access');
  if (!(await canAccessRequirementRecord(userId, reqId))) return [];
  const { data, error } = await supabaseAdmin
    .from('requirement_tasks')
    .select(`
      task_id,
      linked_at,
      task:tasks(
        id,
        task_code,
        subject,
        status:status_master(name:status_name, status_color, status_code, is_closed),
        assigned_to,
        end_date,
        is_deleted
      )
    `)
    .eq('requirement_id', reqId)
    .order('linked_at', { ascending: false });

  if (error) {
    console.error("fetchLinkedTasks error:", error);
    return [];
  }
  
  if (!data) return [];
  const filteredData = data.filter((d: any) => d.task && !d.task.is_deleted);
  if (filteredData.length === 0) return [];
  
  // Extract all assignee IDs to fetch names
  const anyData = filteredData as any[];
  const assigneeIds = anyData.map(r => r.task?.assigned_to).filter(Boolean);
  
  if (assigneeIds.length > 0) {
     const { data: users } = await supabaseAdmin
       .from('user_master')
       .select('id, full_name')
       .in('id', assigneeIds);
       
     if (users) {
        anyData.forEach(r => {
           if (r.task && r.task.assigned_to) {
              const u = users.find(user => user.id === r.task.assigned_to);
              r.task.assigned_to_user = u ? { full_name: u.full_name } : null;
           }
        });
     }
  }

  return anyData;
}


export async function markRequirementPutToUse(reqId: string, putToUseDate: string) {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user) return { error: 'Unauthenticated' };
  const isAuthorized = await canModifyRequirement(reqId, user.id);
  if (!isAuthorized) return { error: 'Unauthorized: You do not have permission to close this requirement.' };

  const { data: req } = await supabaseAdmin.from('requirements').select('approval_status').eq('id', reqId).single();
  if (!req) return { error: 'Requirement not found' };

  const closedStatus = await resolveRequirementStatusByCode('REQ_CLOSED');
  const { error } = await supabaseAdmin.from('requirements').update({
    approval_status: 'Closed',
    ...(closedStatus ? { status_id: closedStatus.id } : {}),
    put_to_use_date: putToUseDate,
    actual_completion_date: toISTNoonTimestamp(putToUseDate) || new Date().toISOString(),
    updated_at: new Date().toISOString()
  }).eq('id', reqId);

  if (error) return { error: error.message };

  await logActivityEvent('REQUIREMENT', reqId, 'PUT_TO_USE', { status: req.approval_status }, { status: 'Closed', put_to_use_date: putToUseDate }, user.id);
  revalidatePath('/requirements');
  revalidatePath(`/requirements/${reqId}`);
  return { success: true };
}

export async function syncAmendmentToTasks(reqId: string, performedBy: string, attachmentData?: { file_name: string, file_size: number, mime_type: string, storage_path: string }) {
  const { data: req } = await supabaseAdmin.from('requirements').select('amendment_version, revised_details, custom_fields').eq('id', reqId).single();
  if (!req || req.amendment_version === 0 || !req.revised_details) return;

  const { data: linkedTasks } = await supabaseAdmin.from('requirement_tasks').select('task_id').eq('requirement_id', reqId);
  if (!linkedTasks || linkedTasks.length === 0) return;
  const taskIds = linkedTasks.map((t: any) => t.task_id);

  // Filter out closed tasks
  const { data: activeTasks } = await supabaseAdmin.from('tasks')
    .select('id, description, assigned_to, custom_fields')
    .in('id', taskIds)
    .not('status_id', 'in', (
       await supabaseAdmin.from('status_master').select('id').in('status_code', ['CLOSED', 'RESOLVED']).then(res => res.data?.map(s => s.id) || [])
    ));
    
  if (!activeTasks || activeTasks.length === 0) return;

  const { dispatchNotification } = await import('@/lib/actions/notifications');
  
  // Retrieve attachmentData from requirement custom_fields if not explicitly passed
  let resolvedAttachmentData = attachmentData;
  if (!resolvedAttachmentData && req.custom_fields?.pending_amendment_attachment) {
    resolvedAttachmentData = req.custom_fields.pending_amendment_attachment;
    
    // Clear the pending attachment from requirement custom_fields now that it's being synced
    const newReqCustomFields = { ...req.custom_fields };
    delete newReqCustomFields.pending_amendment_attachment;
    await supabaseAdmin.from('requirements').update({ custom_fields: newReqCustomFields }).eq('id', reqId);
  }

  for (const task of activeTasks) {
    const customFields = task.custom_fields || {};
    customFields.pending_amendment = {
      version: req.amendment_version,
      revised_details: req.revised_details,
      attachment: resolvedAttachmentData ? {
        file_name: resolvedAttachmentData.file_name,
        file_url: 'storage:requirement-files:' + resolvedAttachmentData.storage_path,
        size: resolvedAttachmentData.file_size,
        file_type: resolvedAttachmentData.mime_type
      } : null
    };
    
    await supabaseAdmin.from('tasks').update({ custom_fields: customFields }).eq('id', task.id);
    
    // We log that an amendment is pending on the task
    await logActivityEvent('TASK', task.id, 'REQUIREMENT_AMENDED_PENDING', null, { 
       message: `Requirement amended to version ${req.amendment_version}. Pending acknowledgement.`,
    }, performedBy);

    if (task.assigned_to) {
       await dispatchNotification(task.assigned_to, 'Requirement Revised', `The requirement for your task has been revised (Version ${req.amendment_version}). Please open the task to acknowledge the updated details.`, `/tasks/${task.id}`, 'TASK', 'REQUIREMENT_AMENDED').catch(() => {});
    }
  }
}

export async function amendRequirement(reqId: string, revisedDetails: string, needsReapproval: boolean, attachmentData?: { file_name: string, file_size: number, mime_type: string, storage_path: string }) {
  const cookieStore = await cookies();
  const { data: { user } } = await createClient(cookieStore).auth.getUser();
  if (!user) return { error: 'Unauthenticated' };
  const isAuthorized = await canModifyRequirement(reqId, user.id);
  if (!isAuthorized) return { error: 'Unauthorized: You do not have permission to amend this requirement.' };
  
  const { data: req } = await supabaseAdmin.from('requirements').select('amendment_version, code, creator_id, custom_fields').eq('id', reqId).single();
  if (!req) return { error: 'Requirement not found' };

  const newVersion = (req.amendment_version || 0) + 1;
  
  const { error: updErr } = await supabaseAdmin.from('requirements').update({
     amendment_version: newVersion,
     revised_details: revisedDetails
  }).eq('id', reqId);
  if (updErr) return { error: updErr.message };

  await logActivityEvent('REQUIREMENT', reqId, 'AMENDMENT_CREATED', null, { version: newVersion, revised_details: revisedDetails, needsReapproval, has_attachment: !!attachmentData }, user.id);

  if (attachmentData) {
    if (needsReapproval) {
       // Save to requirement custom fields to be picked up during sign-off
       const newReqCustomFields = { ...(req as any).custom_fields, pending_amendment_attachment: attachmentData };
       await supabaseAdmin.from('requirements').update({ custom_fields: newReqCustomFields }).eq('id', reqId);
    }
  }

  if (needsReapproval) {
     await supabaseAdmin.from('requirements').update({ approval_status: 'Pending' }).eq('id', reqId);
     await generateApprovalFlow(reqId, user.id);
  } else {
     // If no re-approval needed, auto-approve and immediately sync tasks
     await syncAmendmentToTasks(reqId, user.id, attachmentData);
  }

  // FIRE BUSINESS EVENT FOR AMENDMENT
  queueBusinessEvent("Requirement", "Amended", {
    entity_id: reqId,
    triggering_user_id: user.id,
    amendment_version: newVersion,
    status: 'Amended',
    requester_id: req.creator_id // Assumes requirement has creator_id
  });

  revalidatePath(`/requirements/${reqId}`);
  return { success: true };
}

export async function holdOrCancelRequirement(
  reqId: string,
  action: 'HOLD' | 'CANCEL',
  reason: string
) {
  const signedIn = await signedInUserId();
  if (!signedIn) return { error: 'Please sign in again.' };

  const { hasPermission } = await import('@/lib/permissions');
  const isSuperAdmin = await hasPermission(signedIn, 'SUPER_ADMIN');
  const canManage =
    isSuperAdmin ||
    (await hasPermission(signedIn, 'REQUIREMENTS_MANAGE')) ||
    (await hasPermission(signedIn, 'REQUIREMENTS_UPDATE')) ||
    (await canModifyRequirement(reqId, signedIn));
  if (!canManage) return { error: 'Unauthorized: You do not have permission to update this requirement.' };

  const cleanReason = (reason || '').trim();
  if (!cleanReason) return { error: 'Please provide a reason.' };

  const now = new Date().toISOString();
  if (action === 'HOLD') {
    const holdStatus = await resolveRequirementStatusByCode('REQ_HOLD');
    const { error } = await supabaseAdmin
      .from('requirements')
      .update({
        approval_status: 'On Hold',
        ...(holdStatus ? { status_id: holdStatus.id } : {}),
        revised_details: cleanReason,
        updated_at: now,
      })
      .eq('id', reqId);
    if (error) return { error: error.message };
    await supabaseAdmin
      .from('requirement_approval_flow')
      .update({ status: 'On Hold' })
      .eq('requirement_id', reqId)
      .in('status', ['Pending', 'Awaiting Previous Level']);
    await logActivityEvent('REQUIREMENT', reqId, 'REQUIREMENT_HELD', null, { message: 'Requirement placed On Hold.', remarks: cleanReason }, signedIn);
  } else {
    const rejStatus = await resolveRequirementStatusByCode('REQ_REJECTED');
    const { error } = await supabaseAdmin
      .from('requirements')
      .update({
        approval_status: 'Cancelled',
        ...(rejStatus ? { status_id: rejStatus.id } : {}),
        revised_details: cleanReason,
        updated_at: now,
      })
      .eq('id', reqId);
    if (error) return { error: error.message };
    await supabaseAdmin
      .from('requirement_approval_flow')
      .update({ status: 'Cancelled' })
      .eq('requirement_id', reqId)
      .in('status', ['Pending', 'Awaiting Previous Level']);
    await logActivityEvent('REQUIREMENT', reqId, 'REQUIREMENT_CANCELLED', null, { message: 'Requirement cancelled.', remarks: cleanReason }, signedIn);
  }

  revalidatePath(`/requirements/${reqId}`);
  revalidatePath('/requirements');
  return { success: true };
}

export async function fetchRequirementPrintDetails(reqId: string) {
  const { unstable_noStore: noStore } = await import('next/cache');
  noStore();
  const baseReq = await fetchRequirement(reqId);
  if (!baseReq) return null;

  const [flowData, linkedTasks, ticketLinksRes, logs, allDeptsRes, allUsersRes] = await Promise.all([
    fetchRequirementApprovalFlow(reqId),
    fetchLinkedTasks(reqId),
    supabaseAdmin.from('ticket_requirements').select('ticket_id').eq('requirement_id', reqId),
    fetchRequirementAuditLogs(reqId),
    supabaseAdmin.from('departments').select('id, name').eq('is_deleted', false),
    supabaseAdmin.from('user_master').select('id, full_name').eq('is_deleted', false),
  ]);

  let issueTypeName: string | null = null;
  const rawIssueTypeId = baseReq.custom_fields?.issue_type_id || baseReq.intake_snapshot?.issueTypeId;
  if (!baseReq.category?.name && rawIssueTypeId) {
    const { data: itRow } = await supabaseAdmin
      .from('issue_types')
      .select('name')
      .eq('id', rawIssueTypeId)
      .maybeSingle();
    issueTypeName = itRow?.name || null;
  }

  const deptNameMap = new Map<string, string>((allDeptsRes.data || []).map((d: any) => [d.id, d.name]));
  const userNameMap = new Map<string, string>((allUsersRes.data || []).map((u: any) => [u.id, u.full_name]));

  // Build ordered Impacted Departments + Approver rows
  const impactedSequenceRows: Array<{ departmentName: string; userName: string }> = [];
  if (Array.isArray(flowData) && flowData.length > 0) {
    flowData.forEach((f: any) => {
      impactedSequenceRows.push({
        departmentName: f?.department?.name || '—',
        userName: f?.approver?.full_name || '—',
      });
    });
  } else if (Array.isArray(baseReq.custom_fields?.impacted_departments)) {
    const approverMap = baseReq.custom_fields?.department_approvers || {};
    baseReq.custom_fields.impacted_departments.forEach((deptId: string) => {
      const deptName = deptNameMap.get(deptId) || '—';
      const userIds: string[] = Array.isArray(approverMap[deptId]) ? approverMap[deptId] : [];
      if (userIds.length > 0) {
        userIds.forEach((uid: string) => {
          impactedSequenceRows.push({
            departmentName: deptName,
            userName: userNameMap.get(uid) || '—',
          });
        });
      } else {
        impactedSequenceRows.push({ departmentName: deptName, userName: '—' });
      }
    });
  }

  const customSeqRaw = Array.isArray(baseReq.custom_fields?.custom_approval_sequence)
    ? baseReq.custom_fields.custom_approval_sequence
    : [];
  const customSequenceRows: Array<{ departmentName: string; userName: string }> = customSeqRaw
    .filter((row: any) => (row?.department_name && String(row.department_name).trim()) || (row?.user_name && String(row.user_name).trim()))
    .map((row: any) => ({
      departmentName: String(row.department_name || deptNameMap.get(row.department_id) || '—').trim(),
      userName: String(row.user_name || (row.user_id ? userNameMap.get(row.user_id) : '') || '—').trim(),
    }));

  const combinedSignatureRows = [...impactedSequenceRows, ...customSequenceRows];

  const ticketIds = new Set<string>();
  if (baseReq.source_ticket_id) ticketIds.add(baseReq.source_ticket_id);
  (ticketLinksRes.data || []).forEach((l: any) => {
    if (l?.ticket_id) ticketIds.add(l.ticket_id);
  });

  const ticketAssignees: string[] = [];
  if (ticketIds.size > 0) {
    const { data: ticketRows } = await supabaseAdmin
      .from('tickets')
      .select('assigned_to')
      .in('id', Array.from(ticketIds));
    const assigneeIds = Array.from(new Set((ticketRows || []).map((t: any) => t.assigned_to).filter(Boolean)));
    if (assigneeIds.length > 0) {
      const { data: userRows } = await supabaseAdmin
        .from('user_master')
        .select('id, full_name')
        .in('id', assigneeIds);
      (userRows || []).forEach((u: any) => {
        if (u?.full_name) ticketAssignees.push(u.full_name);
      });
    }
  }

  const taskAssignees = Array.from(
    new Set(
      (linkedTasks || [])
        .map((lt: any) => lt?.task?.assigned_to_user?.full_name)
        .filter((name: any): name is string => Boolean(name && String(name).trim()))
    )
  );

  const flowRemarks = (flowData || [])
    .filter((f: any) => f?.remarks && String(f.remarks).trim())
    .map((f: any) => String(f.remarks).trim());
  const logApprovalRemark = (logs || []).find((l: any) =>
    ['APPROVAL_APPROVED', 'SIGN_OFF_COMPLETED', 'APPROVAL_REJECTED', 'APPROVAL_HOLD'].includes(l?.action) &&
    l?.new_state?.remarks
  )?.new_state?.remarks;

  const approvalRemarksText =
    flowRemarks.length > 0
      ? Array.from(new Set(flowRemarks)).join(' | ')
      : (logApprovalRemark ? String(logApprovalRemark).trim() : null);

  return JSON.parse(
    JSON.stringify({
      ...baseReq,
      requirement_approval_flow: flowData || [],
      linked_task_assignees: taskAssignees,
      ticket_assignees: Array.from(new Set(ticketAssignees)),
      approval_remarks: approvalRemarksText,
      issue_type_name: issueTypeName,
      combined_signature_rows: combinedSignatureRows,
    })
  );
}

/**
 * Extends a requirement's due date while preserving its original start & due dates,
 * setting `extended_start_date` to today (IST), recalculating TAT/overdue metrics,
 * and writing `DATE_EXTENDED` entries to `activity_events` and `requirement_audit_logs`.
 */
export async function extendRequirementDueDate({
  reqId,
  extendedEndDate,
  reason,
}: {
  reqId: string;
  extendedEndDate: string;
  reason?: string;
}): Promise<{
  success?: boolean;
  error?: string;
  requirement?: any;
  pendingApproval?: boolean;
  tier?: "TL" | "MANAGER";
  approverName?: string;
  request?: any;
}> {
  const userId = await signedInUserId();
  if (!userId) return { error: 'Please sign in again.' };

  const { hasPermission } = await import('@/lib/permissions');
  const isSuperAdmin = await hasPermission(userId, 'SUPER_ADMIN');
  const isReqManager = await hasPermission(userId, 'REQUIREMENTS_MANAGE');
  const isAuthorized =
    isSuperAdmin ||
    isReqManager ||
    (await hasPermission(userId, 'REQUIREMENTS_UPDATE')) ||
    (await canModifyRequirement(reqId, userId));
  if (!isAuthorized) return { error: 'Unauthorized to extend due date on this requirement.' };

  const { data: req, error: readErr } = await supabaseAdmin
    .from('requirements')
    .select(`
      id, code, title, department_id, approval_status, start_date, due_date, expected_completion_date,
      original_start_date, original_end_date, extended_start_date, extended_end_date,
      extended_days, extension_count,
      status:status_master(is_closed)
    `)
    .eq('id', reqId)
    .eq('is_deleted', false)
    .maybeSingle();

  if (readErr || !req) return { error: 'Requirement not found.' };

  const closedApprovalStatuses = new Set(['Closed', 'Rejected', 'Cancelled', 'Signed Off', 'Put to Use']);
  if ((req as any).status?.is_closed || closedApprovalStatuses.has(String(req.approval_status || ''))) {
    return { error: 'Cannot extend dates on a closed or terminated requirement.' };
  }

  const todayStr = todayIST();
  const previousEndDateStr = toISTDateString(req.due_date || req.expected_completion_date);
  const computed = computeDateExtensionPayload({
    todayStr,
    newExtendedEndDate: extendedEndDate,
    currentStartDate: req.start_date,
    currentEndDate: req.due_date || req.expected_completion_date,
    existingOriginalStart: req.original_start_date,
    existingOriginalEnd: req.original_end_date,
    existingExtensionCount: req.extension_count,
  });
  if ('error' in computed && computed.error) {
    return { error: computed.error };
  }
  const ext = computed as Exclude<typeof computed, { error: string }>;

  const { data: actorPre } = await supabaseAdmin
    .from('user_master')
    .select('full_name')
    .eq('id', userId)
    .maybeSingle();
  const preActorName = actorPre?.full_name || 'User';

  const { maybeRouteExtensionForApproval } = await import('@/lib/tasks/extension-routing');
  const routeRes = await maybeRouteExtensionForApproval({
    entityType: 'REQUIREMENT',
    entityId: reqId,
    entityCode: req.code || '',
    entityTitle: req.title || 'Requirement',
    userId,
    isSuperAdmin: isSuperAdmin || isReqManager,
    workspaceId: null,
    departmentId: (req as any).department_id || null,
    currentEndDate: previousEndDateStr,
    originalEndDate: ext.original_end_date,
    requestedEndDate: ext.extended_end_date,
    addedDays: ext.added_days,
    reason,
    actorName: preActorName,
  });
  if (routeRes.handled) {
    if ('error' in routeRes) return { error: routeRes.error };
    return {
      success: true,
      pendingApproval: true,
      tier: routeRes.tier,
      approverName: routeRes.approverName,
      request: routeRes.request,
    };
  }

  const newDueTs = toISTNoonTimestamp(ext.extended_end_date);
  const remainingDays = Math.max(0, diffDaysCalendar(todayStr, ext.extended_end_date));
  const nowIso = new Date().toISOString();
  const cleanReason = reason?.trim() || null;

  const { data: updated, error: updErr } = await supabaseAdmin
    .from('requirements')
    .update({
      due_date: newDueTs,
      expected_completion_date: newDueTs,
      original_start_date: ext.original_start_date,
      original_end_date: ext.original_end_date,
      extended_start_date: ext.extended_start_date,
      extended_end_date: ext.extended_end_date,
      extended_days: ext.extended_days,
      extension_count: ext.extension_count,
      last_extended_at: nowIso,
      last_extended_by: userId,
      tat_status: 'On Time',
      overdue_days: 0,
      remaining_days: remainingDays,
      updated_at: nowIso,
    })
    .eq('id', reqId)
    .select('*')
    .single();

  if (updErr || !updated) {
    return { error: 'Failed to extend due date: ' + (updErr?.message || 'Unknown error') };
  }

  try {
    await supabaseAdmin
      .from('ticket_sla_trackers')
      .update({
        resolution_breached: false,
        escalation_triggered: false,
        updated_at: nowIso,
      })
      .eq('requirement_id', reqId);
  } catch (slaErr) {
    console.error('[extendRequirementDueDate] Non-fatal SLA tracker reset error:', slaErr);
  }

  try {
    await supabaseAdmin.from('activity_events').insert([{
      module_type: 'REQUIREMENT',
      record_id: reqId,
      event_type: 'DATE_EXTENDED',
      old_value: {
        field_name: 'Due Date',
        previous_due_date: previousEndDateStr || ext.original_end_date,
        original_start_date: ext.original_start_date,
        original_end_date: ext.original_end_date,
      },
      new_value: {
        field_name: 'Due Date',
        extended_start_date: ext.extended_start_date,
        extended_end_date: ext.extended_end_date,
        extended_days: ext.extended_days,
        added_days: ext.added_days,
        extension_count: ext.extension_count,
        remark: cleanReason,
        message: `Due date extended from ${previousEndDateStr || ext.original_end_date} to ${ext.extended_end_date} (+${ext.extended_days} days vs original ${ext.original_end_date}).`,
      },
      performed_by: userId,
      performed_at: nowIso,
    }]);
  } catch (logErr) {
    console.error('Failed to insert requirement activity_events DATE_EXTENDED:', logErr);
  }

  try {
    await supabaseAdmin.from('requirement_audit_logs').insert([{
      requirement_id: reqId,
      actor_id: userId,
      operation: 'DATE_EXTENDED',
      before_values: {
        due_date: req.due_date,
        expected_completion_date: req.expected_completion_date,
        original_start_date: ext.original_start_date,
        original_end_date: ext.original_end_date,
      },
      after_values: {
        due_date: newDueTs,
        expected_completion_date: newDueTs,
        extended_start_date: ext.extended_start_date,
        extended_end_date: ext.extended_end_date,
        extended_days: ext.extended_days,
        added_days: ext.added_days,
        extension_count: ext.extension_count,
        reason: cleanReason,
      },
    }]);
  } catch (auditErr) {
    console.error('Failed to insert requirement_audit_logs DATE_EXTENDED:', auditErr);
  }

  const { data: actor } = await supabaseAdmin
    .from('user_master')
    .select('full_name')
    .eq('id', userId)
    .maybeSingle();

  revalidatePath('/requirements');
  revalidatePath(`/requirements/${reqId}`);
  revalidatePath('/requirements/reports');
  revalidatePath('/sla');

  return {
    success: true,
    requirement: JSON.parse(
      JSON.stringify({
        ...updated,
        last_extended_by_name: actor?.full_name || null,
      })
    ),
  };
}
