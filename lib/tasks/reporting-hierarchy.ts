import { supabaseAdmin } from "@/lib/supabase/service_role";
import {
  normalizeReportingLevel,
  pickApproverForTier,
  type ReportingLeader,
  type UserReportingChain,
} from "./reporting-level-meta";

export { normalizeReportingLevel, pickApproverForTier };
export type { ReportingLevel, ReportingLeader, UserReportingChain } from "./reporting-level-meta";

export async function resolveUserReportingChain(
  userId: string,
  workspaceId: string | null,
  departmentId: string | null
): Promise<UserReportingChain> {
  const [userRes, deptRes, wsRes] = await Promise.all([
    supabaseAdmin
      .from("user_master")
      .select("id, full_name, reporting_level, manager_id, level2_manager_id, level3_manager_id, department_id")
      .eq("id", userId)
      .maybeSingle(),
    departmentId
      ? supabaseAdmin.from("departments").select("id, name, manager_id").eq("id", departmentId).maybeSingle()
      : Promise.resolve({ data: null as any }),
    workspaceId
      ? supabaseAdmin.from("workspaces").select("id, workspace_name, workspace_owner_id").eq("id", workspaceId).maybeSingle()
      : Promise.resolve({ data: null as any }),
  ]);

  const requester = userRes.data as any;
  const reportingLevel = normalizeReportingLevel(requester?.reporting_level);

  const l1DirectId: string | null = requester?.manager_id || null;
  const l2DirectId: string | null = requester?.level2_manager_id || null;
  const l3DirectId: string | null = requester?.level3_manager_id || null;

  let deptHeadId: string | null = deptRes.data?.manager_id || null;
  if (!deptHeadId && requester?.department_id) {
    const { data: uDept } = await supabaseAdmin
      .from("departments")
      .select("manager_id")
      .eq("id", requester.department_id)
      .maybeSingle();
    deptHeadId = uDept?.manager_id || null;
  }

  let l1SupervisorId: string | null = null;
  if (l1DirectId) {
    const { data: l1Row } = await supabaseAdmin
      .from("user_master")
      .select("manager_id, level2_manager_id")
      .eq("id", l1DirectId)
      .maybeSingle();
    l1SupervisorId = (l1Row as any)?.manager_id || (l1Row as any)?.level2_manager_id || null;
  }

  const wsOwnerId: string | null = wsRes.data?.workspace_owner_id || null;

  // Personal reporting hierarchy configured in User Master takes precedence over Workspace Owner fallback.
  const tlId: string | null = l1DirectId || l2DirectId || deptHeadId || wsOwnerId;
  const headId: string | null =
    l2DirectId || l1SupervisorId || deptHeadId || l1DirectId || wsOwnerId;
  const execId: string | null = l3DirectId || l2DirectId || l1SupervisorId || null;

  const candidateIds = Array.from(
    new Set([tlId, headId, execId, wsOwnerId].filter(Boolean) as string[])
  );
  const leadersMap = new Map<string, ReportingLeader>();
  if (candidateIds.length > 0) {
    const { data: users } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, is_active, is_deleted")
      .in("id", candidateIds)
      .eq("is_deleted", false);
    for (const u of users || []) {
      if (u.is_active !== false) {
        leadersMap.set(u.id, { id: u.id, full_name: u.full_name });
      }
    }
  }

  return {
    reportingLevel,
    tlUser: tlId && leadersMap.has(tlId) ? leadersMap.get(tlId)! : null,
    headUser: headId && leadersMap.has(headId) ? leadersMap.get(headId)! : null,
    execUser: execId && leadersMap.has(execId) ? leadersMap.get(execId)! : null,
    wsOwnerUser: wsOwnerId && leadersMap.has(wsOwnerId) ? leadersMap.get(wsOwnerId)! : null,
  };
}
