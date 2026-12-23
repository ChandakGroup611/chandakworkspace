import { supabaseAdmin } from '@/lib/supabase/service_role';
import { hasPermission } from '@/lib/permissions';

export async function getVisibleRequirements(
  userId: string, 
  customSelect?: string,
  options?: { limit?: number; offset?: number; page?: number }
) {
  const canViewAll = (await hasPermission(userId, 'SUPER_ADMIN')) || (await hasPermission(userId, 'REQUIREMENTS_MANAGE'));
  
  const defaultSelect = `
      *,
      department:departments!requirements_department_id_fkey(name),
      status:status_master(status_name, status_color),
      priority:priority_master!requirements_priority_id_fkey(priority_name, priority_color),
      requester:user_master!requirements_requester_id_fkey(full_name, profile_photo),
      analyst:user_master!requirements_current_assignee_id_fkey(full_name, profile_photo),
      watchers:requirement_watchers(user_id),
      approvers:requirement_approval_flow(approver_id, status)
  `;

  const maxLimit = Math.min(options?.limit || 1000, 1000);
  const offset = options?.offset ?? (options?.page ? (options.page - 1) * maxLimit : 0);

  let query = supabaseAdmin
    .from('requirements')
    .select(customSelect || defaultSelect, { count: 'exact' })
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .range(offset, offset + maxLimit - 1);

  if (!canViewAll) {
    const orFilters = [
      `creator_id.eq.${userId}`,
      `requester_id.eq.${userId}`,
      `owner_id.eq.${userId}`,
      `current_assignee_id.eq.${userId}`
    ];
    const reqIds: string[] = [];

    // Watchers
    const { data: watchers } = await supabaseAdmin
      .from('requirement_watchers')
      .select('requirement_id')
      .eq('user_id', userId)
      .eq('is_deleted', false);
    if (watchers) reqIds.push(...watchers.map(w => w.requirement_id));

    // Approvers
    const { data: approvers } = await supabaseAdmin
      .from('requirement_approval_flow')
      .select('requirement_id')
      .eq('approver_id', userId);
    if (approvers) reqIds.push(...approvers.map(a => a.requirement_id));

    // Department Manager (can see all dept requirements)
    const { data: deptInfo } = await supabaseAdmin
      .from('departments')
      .select('id')
      .eq('manager_id', userId)
      .eq('is_deleted', false);
      
    if (deptInfo && deptInfo.length > 0) {
      const deptIds = deptInfo.map(d => d.id).join(',');
      orFilters.push(`department_id.in.(${deptIds})`);
    }

    if (reqIds.length > 0) {
      const uniqueIds = [...new Set(reqIds)];
      if (uniqueIds.length > 80) {
        // Chunk large requirement ID lists so PostgREST GET URLs never hit UND_ERR_HEADERS_OVERFLOW
        const baseSelect = customSelect || defaultSelect;
        const baseOr = [...orFilters];
        const filters: string[] = [];
        for (let i = 0; i < uniqueIds.length; i += 80) {
          const slice = uniqueIds.slice(i, i + 80);
          const clauses = i === 0 ? [...baseOr, `id.in.(${slice.join(',')})`] : [`id.in.(${slice.join(',')})`];
          filters.push(clauses.join(','));
        }
        const results = await Promise.all(
          filters.map((f) =>
            supabaseAdmin
              .from('requirements')
              .select(baseSelect)
              .eq('is_deleted', false)
              .or(f)
              .order('created_at', { ascending: false })
              .limit(offset + maxLimit)
          )
        );
        const firstErr = results.find((r) => r.error)?.error;
        if (firstErr) throw firstErr;
        const merged = new Map<string, any>();
        for (const r of results) {
          for (const row of (r.data as any[]) || []) {
            if (row?.id && !merged.has(row.id)) merged.set(row.id, row);
          }
        }
        return Array.from(merged.values())
          .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
          .slice(offset, offset + maxLimit);
      }
      orFilters.push(`id.in.(${uniqueIds.join(',')})`);
    }

    query = query.or(orFilters.join(','));
  }

  const { data, error } = await query;
  if (error) throw error;
  
  return data;
}

export async function getRequirementById(requirementId: string, userId: string) {
  const { canAccessRequirementRecord } = await import("@/lib/security/attachment-access");
  const allowed = await canAccessRequirementRecord(userId, requirementId);
  if (!allowed) throw new Error("Requirement not found or access denied");

  const { data, error } = await supabaseAdmin
    .from('requirements')
    .select(`
      *,
      department:departments!requirements_department_id_fkey(name),
      status:status_master(status_name, status_color),
      priority:priority_master!requirements_priority_id_fkey(priority_name, priority_color),
      requester:user_master!requirements_requester_id_fkey(full_name, profile_photo),
      analyst:user_master!requirements_current_assignee_id_fkey(full_name, profile_photo),
      watchers:requirement_watchers(user_id),
      approvers:requirement_approval_flow(approver_id, status)
    `)
    .eq('id', requirementId)
    .eq('is_deleted', false)
    .maybeSingle();

  if (error || !data) throw new Error("Requirement not found or access denied");
  return data;
}

export async function canModifyRequirement(requirementId: string, userId: string): Promise<boolean> {
  const req = await getRequirementById(requirementId, userId) as any;
  const canManage = (await hasPermission(userId, 'SUPER_ADMIN')) || (await hasPermission(userId, 'REQUIREMENTS_MANAGE')) || (await hasPermission(userId, 'REQUIREMENTS_UPDATE'));
  if (canManage) return true;
  
  // Creator, Requester, Owner, Current Assignee, or Approver can modify
  if (req.creator_id === userId) return true;
  if (req.requester_id === userId) return true;
  if (req.owner_id === userId) return true;
  if (req.current_assignee_id === userId) return true;
  if (req.approvers?.some((a: any) => a.approver_id === userId)) return true;
  
  return false;
}

/**
 * Internal server-only transition helper used cleanly after authorization (or by server-side task completion rollup).
 */
export async function applyRequirementStatusTransition(
  reqId: string,
  targetStatusIdOrCode: string,
  remark?: string,
  actorId?: string | null
): Promise<{ success: boolean; data?: { status_id: string; status_name: string; approval_status?: string }; error?: string }> {
  const { data: req, error: fetchErr } = await supabaseAdmin
    .from('requirements')
    .select('id, code, title, status_id, approval_status, creator_id, owner_id, current_assignee_id, requester_id')
    .eq('id', reqId)
    .single();

  if (fetchErr || !req) return { success: false, error: "Requirement not found" };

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
    return { success: false, error: `Invalid target status '${targetStatusIdOrCode}'.` };
  }

  let newApprovalStatus = req.approval_status;
  const isClosedOrTerminal = targetStatus.is_closed || targetStatus.is_terminal || targetStatus.status_code === 'REQ_CLOSED';
  if (isClosedOrTerminal) newApprovalStatus = 'Ready to Put to Use';
  else if (targetStatus.status_code === 'REQ_APPROVED') newApprovalStatus = 'Approved';
  else if (targetStatus.status_code === 'REQ_REJECTED') newApprovalStatus = 'Rejected';
  else if (targetStatus.status_code === 'REQ_DEVELOPMENT') newApprovalStatus = 'In Progress';
  else if (targetStatus.status_code === 'REQ_UAT') newApprovalStatus = 'Pending UAT';

  const { error: updErr } = await supabaseAdmin
    .from('requirements')
    .update({ status_id: targetStatus.id, approval_status: newApprovalStatus, updated_at: new Date().toISOString() })
    .eq('id', reqId);

  if (updErr) return { success: false, error: updErr.message };

  const validActorId = actorId && uuidRegex.test(actorId) ? actorId : req.owner_id || req.creator_id;
  if (validActorId) {
    await supabaseAdmin.from('activity_events').insert([{
      module_type: 'REQUIREMENT',
      record_id: reqId,
      event_type: 'STATUS_CHANGED',
      old_value: { status_id: req.status_id },
      new_value: { status_id: targetStatus.id, status_name: targetStatus.status_name, remark: remark || null },
      performed_by: validActorId,
      performed_at: new Date().toISOString(),
    }]).then(() => {}, () => {});
  }

  return {
    success: true,
    data: { status_id: targetStatus.id, status_name: targetStatus.status_name, approval_status: newApprovalStatus },
  };
}
