"use server";

import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { canAccessTask, canAccessTicket, hasAnyPermission, hasPermission } from "@/lib/permissions";
import { getVisibleRequirements } from "@/lib/repositories/requirements";
import { getTaskExtensionPolicy } from "@/lib/actions/task-governance";
import { resolveUserReportingChain } from "@/lib/tasks/reporting-hierarchy";
import { decideTaskTicketRequirementExtension } from "@/lib/tasks/extension-routing";
import { toISTDateString } from "@/lib/utils/date-utils";
import {
  type ExtensionEntityType,
  type ExtensionRequestItem,
} from "@/lib/tasks/extension-approvals-shared";

async function getSignedInUid(): Promise<string | null> {
  const cookieStore = await cookies();
  const {
    data: { user },
  } = await createClient(cookieStore).auth.getUser();
  return user?.id || null;
}

export async function fetchEntityExtensionGovernanceAction(
  entityType: ExtensionEntityType,
  entityId: string
) {
  const uid = await getSignedInUid();
  if (!uid) return { ok: false as const, error: "Unauthenticated" };

  let workspaceId: string | null = null;
  let departmentId: string | null = null;
  let entityCode = "";
  let entityTitle = "";

  if (entityType === "TASK") {
    const { data: t } = await supabaseAdmin
      .from("tasks")
      .select("id, subject, task_code, workspace_id, department_id")
      .eq("id", entityId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!t) return { ok: false as const, error: "Task not found" };
    workspaceId = t.workspace_id || null;
    departmentId = (t as any).department_id || null;
    entityCode = t.task_code || "";
    entityTitle = t.subject || "Task";
  } else if (entityType === "TICKET") {
    const { data: tk } = await supabaseAdmin
      .from("tickets")
      .select("id, code, title, department_id")
      .eq("id", entityId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!tk) return { ok: false as const, error: "Ticket not found" };
    departmentId = (tk as any).department_id || null;
    entityCode = tk.code || "";
    entityTitle = tk.title || "Ticket";
  } else {
    const { data: rq } = await supabaseAdmin
      .from("requirements")
      .select("id, code, title, department_id")
      .eq("id", entityId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!rq) return { ok: false as const, error: "Requirement not found" };
    departmentId = (rq as any).department_id || null;
    entityCode = rq.code || "";
    entityTitle = rq.title || "Requirement";
  }

  const managePerm =
    entityType === "TICKET"
      ? "TICKETS_MANAGE"
      : entityType === "REQUIREMENT"
        ? "REQUIREMENTS_MANAGE"
        : "TASKS_MANAGE";

  const [policy, leaders, isSA, isModMgr, reqRes] = await Promise.all([
    getTaskExtensionPolicy(),
    resolveUserReportingChain(uid, workspaceId, departmentId),
    hasPermission(uid, "SUPER_ADMIN"),
    hasPermission(uid, managePerm),
    supabaseAdmin
      .from("task_due_extension_requests")
      .select("*")
      .eq("entity_type", entityType)
      .eq("entity_id", entityId)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  const rows = reqRes.data || [];
  const userIds = new Set<string>();
  const requesterIds = new Set<string>();
  for (const r of rows) {
    if (r.requested_by) {
      userIds.add(r.requested_by);
      requesterIds.add(r.requested_by);
    }
    if (r.approver_id) userIds.add(r.approver_id);
    if (r.decided_by) userIds.add(r.decided_by);
  }

  const [{ data: uRows }, { data: rqMgrRows }] = await Promise.all([
    userIds.size
      ? supabaseAdmin.from("user_master").select("id, full_name").in("id", Array.from(userIds))
      : Promise.resolve({ data: [] as any[] }),
    requesterIds.size
      ? supabaseAdmin
          .from("user_master")
          .select("id, manager_id, level2_manager_id, level3_manager_id")
          .in("id", Array.from(requesterIds))
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const namesMap: Record<string, string> = {};
  for (const u of uRows || []) namesMap[u.id] = u.full_name;
  const managerOfRequester = new Set<string>();
  for (const m of rqMgrRows || []) {
    if (m.manager_id === uid || m.level2_manager_id === uid || m.level3_manager_id === uid) {
      managerOfRequester.add(m.id);
    }
  }

  const href =
    entityType === "TICKET"
      ? `/tickets/${entityId}`
      : entityType === "REQUIREMENT"
        ? `/requirements/${entityId}`
        : `/tasks/${entityId}`;
  const isAdmin = isSA || isModMgr;

  const requests: ExtensionRequestItem[] = rows.map((r: any) => {
    const reqEnd = toISTDateString(r.requested_end_date) || String(r.requested_end_date);
    const appEnd = r.approved_end_date ? toISTDateString(r.approved_end_date) : null;
    const canDecide =
      r.status === "Pending" &&
      (isAdmin || r.approver_id === uid || (r.approval_tier === "TL" && managerOfRequester.has(r.requested_by)));
    return {
      id: r.id,
      source: "UNIFIED",
      entity_type: entityType,
      entity_id: entityId,
      entity_code: entityCode,
      entity_title: entityTitle,
      entity_href: href,
      requested_by: r.requested_by,
      requester_name: namesMap[r.requested_by] || "User",
      approver_id: r.approver_id || null,
      approver_name: r.approver_id ? namesMap[r.approver_id] || "Approver" : null,
      decided_by: r.decided_by || null,
      decider_name: r.decided_by ? namesMap[r.decided_by] || "Approver" : null,
      approval_tier: r.approval_tier,
      original_end_date: r.original_end_date ? toISTDateString(r.original_end_date) : null,
      current_end_date: r.current_end_date ? toISTDateString(r.current_end_date) : null,
      requested_end_date: reqEnd,
      approved_end_date: appEnd,
      date_modified_by_approver: Boolean(r.date_modified_by_approver || (appEnd && appEnd !== reqEnd)),
      extension_days: Number(r.extension_days || 0),
      reason: r.reason || null,
      decision_note: r.decision_note || null,
      status: r.status,
      decided_at: r.decided_at || null,
      created_at: r.created_at,
      can_decide: canDecide,
    };
  });

  return {
    ok: true as const,
    currentUid: uid,
    canBypassPolicy: isAdmin && policy.super_admin_can_direct_extend,
    policy,
    reportingLevel: leaders.reportingLevel,
    tlUser: leaders.tlUser,
    headUser: leaders.headUser,
    execUser: leaders.execUser,
    wsOwnerUser: leaders.wsOwnerUser,
    requests,
  };
}

/**
 * Fetches due-date extension requests strictly within a SINGLE dedicated module and its own RBAC & record scope:
 * - TASK: scoped strictly by TASK_WORKFLOW permissions + `canAccessTask` / requester / approver / reporting manager
 * - TICKET: scoped strictly by TICKETS permissions + `canAccessTicket` / requester / approver / reporting manager
 * - REQUIREMENT: scoped strictly by REQUIREMENTS permissions + `getVisibleRequirements` / requester / approver / reporting manager
 * Never mixes modules or leaks Liaison into core tables.
 */
export async function fetchModuleExtensionApprovalsAction(
  entityType: ExtensionEntityType,
  statusFilter: "Pending" | "Approved" | "Rejected" | "All" = "All"
): Promise<{ ok: boolean; error?: string; items: ExtensionRequestItem[]; currentUid?: string }> {
  const uid = await getSignedInUid();
  if (!uid) return { ok: false, error: "Unauthenticated", items: [] };

  const requiredPerms =
    entityType === "TASK"
      ? ["SUPER_ADMIN", "WORKSPACES_VIEW", "TASKS_VIEW", "TASKS_APPROVE", "TASKS_MANAGE"]
      : entityType === "TICKET"
        ? ["SUPER_ADMIN", "TICKETS_VIEW", "TICKETS_UPDATE", "TICKETS_MANAGE"]
        : ["SUPER_ADMIN", "REQUIREMENTS_VIEW", "REQUIREMENTS_APPROVALS_VIEW", "REQUIREMENTS_APPROVE", "REQUIREMENTS_MANAGE"];

  const managePerm =
    entityType === "TASK"
      ? "TASKS_MANAGE"
      : entityType === "TICKET"
        ? "TICKETS_MANAGE"
        : "REQUIREMENTS_MANAGE";

  const [hasModAccess, isSA, isModManage, { data: subordinateRows }] = await Promise.all([
    hasAnyPermission(uid, requiredPerms),
    hasPermission(uid, "SUPER_ADMIN"),
    hasPermission(uid, managePerm),
    supabaseAdmin
      .from("user_master")
      .select("id")
      .or(`manager_id.eq.${uid},level2_manager_id.eq.${uid},level3_manager_id.eq.${uid}`)
      .eq("is_deleted", false),
  ]);

  if (!hasModAccess) {
    return { ok: false, error: "You do not have permission to view this module's extension approvals.", items: [] };
  }

  const isModAdmin = isSA || isModManage;
  const subordinateIds = new Set((subordinateRows || []).map((u: any) => String(u.id)));

  let q = supabaseAdmin
    .from("task_due_extension_requests")
    .select("*")
    .eq("entity_type", entityType)
    .neq("status", "Cancelled")
    .order("created_at", { ascending: false })
    .limit(200);

  if (statusFilter !== "All") q = q.eq("status", statusFilter);

  const { data: rawReqs, error } = await q;
  if (error) return { ok: false, error: error.message, items: [] };

  const rows = rawReqs || [];
  if (rows.length === 0) return { ok: true, items: [], currentUid: uid };

  const entityIds = Array.from(
    new Set(rows.map((r: any) => String(r.entity_id || r.task_id || "")).filter(Boolean))
  );
  const userIds = new Set<string>();
  for (const r of rows) {
    if (r.requested_by) userIds.add(r.requested_by);
    if (r.approver_id) userIds.add(r.approver_id);
    if (r.decided_by) userIds.add(r.decided_by);
  }

  const visibleReqSet =
    entityType === "REQUIREMENT" && !isModAdmin
      ? new Set((await getVisibleRequirements(uid, undefined, { limit: 250 })).map((x: any) => String(x.id)))
      : null;

  const accessMap = new Map<string, boolean>();
  if (!isModAdmin && entityType !== "REQUIREMENT") {
    await Promise.all(
      entityIds.map(async (eid) => {
        const ok =
          entityType === "TASK"
            ? await canAccessTask(uid, eid)
            : await canAccessTicket(uid, eid);
        accessMap.set(eid, ok);
      })
    );
  }

  const [entityRes, uRes] = await Promise.all([
    entityType === "TASK"
      ? supabaseAdmin
          .from("tasks")
          .select("id, subject, task_code, parent_task_id, is_deleted")
          .in("id", entityIds)
      : entityType === "TICKET"
        ? supabaseAdmin
            .from("tickets")
            .select("id, code, title, is_deleted")
            .in("id", entityIds)
        : supabaseAdmin
            .from("requirements")
            .select("id, code, title, is_deleted")
            .in("id", entityIds),
    userIds.size
      ? supabaseAdmin.from("user_master").select("id, full_name").in("id", Array.from(userIds))
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const entityMap = new Map(
    (entityRes.data || []).filter((x: any) => !x.is_deleted).map((x: any) => [String(x.id), x])
  );
  const userMap = new Map((uRes.data || []).map((x: any) => [String(x.id), x.full_name]));

  const items: ExtensionRequestItem[] = [];
  for (const r of rows) {
    const eid = String(r.entity_id || r.task_id || "");
    const ent = entityMap.get(eid);
    if (!ent) continue;

    const isDirectParty =
      r.approver_id === uid ||
      r.requested_by === uid ||
      r.decided_by === uid ||
      subordinateIds.has(String(r.requested_by));

    const inScope =
      isModAdmin ||
      isDirectParty ||
      (entityType === "REQUIREMENT" ? Boolean(visibleReqSet?.has(eid)) : Boolean(accessMap.get(eid)));

    if (!inScope) continue;

    const entityCode =
      entityType === "TASK" ? ent.task_code || eid.slice(0, 8) : ent.code || eid.slice(0, 8);
    const entityTitle = entityType === "TASK" ? ent.subject : ent.title;
    const entitySubtitle =
      entityType === "TASK"
        ? ent.parent_task_id
          ? "Sub-task"
          : "Workspace task"
        : entityType === "TICKET"
          ? "Support ticket"
          : "Requirement";
    const entityHref =
      entityType === "TASK"
        ? `/tasks/${eid}`
        : entityType === "TICKET"
          ? `/tickets/${eid}`
          : `/requirements/${eid}`;

    const canDecide =
      r.status === "Pending" &&
      (isModAdmin || r.approver_id === uid || (r.approval_tier === "TL" && subordinateIds.has(String(r.requested_by))));

    const reqEnd = toISTDateString(r.requested_end_date) || String(r.requested_end_date);
    const appEnd = r.approved_end_date ? toISTDateString(r.approved_end_date) : null;

    items.push({
      id: r.id,
      source: "UNIFIED",
      entity_type: entityType,
      entity_id: eid,
      entity_code: entityCode,
      entity_title: entityTitle,
      entity_subtitle: entitySubtitle,
      entity_href: entityHref,
      requested_by: r.requested_by,
      requester_name: userMap.get(r.requested_by) || "Requester",
      approver_id: r.approver_id || null,
      approver_name: r.approver_id ? userMap.get(r.approver_id) || "Approver" : null,
      decided_by: r.decided_by || null,
      decider_name: r.decided_by ? userMap.get(r.decided_by) || "Approver" : null,
      approval_tier: r.approval_tier,
      original_end_date: r.original_end_date ? toISTDateString(r.original_end_date) : null,
      current_end_date: r.current_end_date ? toISTDateString(r.current_end_date) : null,
      requested_end_date: reqEnd,
      approved_end_date: appEnd,
      date_modified_by_approver: Boolean(r.date_modified_by_approver || (appEnd && appEnd !== reqEnd)),
      extension_days: Number(r.extension_days || 0),
      reason: r.reason || null,
      decision_note: r.decision_note || null,
      status: r.status,
      decided_at: r.decided_at || null,
      created_at: r.created_at,
      can_decide: canDecide,
    });
  }

  return { ok: true, items, currentUid: uid };
}

export async function decideModuleExtensionAction(params: {
  requestId: string;
  decision: "Approved" | "Rejected";
  decisionNote?: string;
  approvedEndDate?: string | null;
}): Promise<{ success?: boolean; error?: string; request?: any; entity?: any }> {
  const uid = await getSignedInUid();
  if (!uid) return { error: "Unauthenticated" };

  return decideTaskTicketRequirementExtension({
    userId: uid,
    requestId: params.requestId,
    decision: params.decision,
    decisionNote: params.decisionNote,
    approvedEndDate: params.approvedEndDate,
  });
}
