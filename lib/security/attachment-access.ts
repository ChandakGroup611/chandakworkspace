import { supabaseAdmin } from "@/lib/supabase/service_role";
import { canAccessTask, canAccessTicket, hasPermission } from "@/lib/permissions";
import { getUserModuleEntitlements } from "@/lib/permissions/module-access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checks record-level visibility for a requirement (without loading 1,000 rows). */
export async function canAccessRequirementRecord(userId: string, requirementId: string): Promise<boolean> {
  if (!userId || !requirementId || !UUID_RE.test(requirementId)) return false;
  if (await hasPermission(userId, "SUPER_ADMIN")) return true;
  if (await hasPermission(userId, "REQUIREMENTS_MANAGE")) return true;

  const entitlements = await getUserModuleEntitlements(userId);
  if (!entitlements.assignedModules.has("TASK_WORKFLOW")) return false;

  const { data: req } = await supabaseAdmin
    .from("requirements")
    .select("id, creator_id, requester_id, owner_id, current_assignee_id, department_id")
    .eq("id", requirementId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (!req) return false;
  if (
    req.creator_id === userId ||
    req.requester_id === userId ||
    req.owner_id === userId ||
    req.current_assignee_id === userId
  ) {
    return true;
  }

  const [watcherRes, approverRes, deptRes] = await Promise.all([
    supabaseAdmin
      .from("requirement_watchers")
      .select("id")
      .eq("requirement_id", requirementId)
      .eq("user_id", userId)
      .eq("is_deleted", false)
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("requirement_approval_flow")
      .select("id")
      .eq("requirement_id", requirementId)
      .eq("approver_id", userId)
      .limit(1)
      .maybeSingle(),
    req.department_id
      ? supabaseAdmin
          .from("departments")
          .select("manager_id")
          .eq("id", req.department_id)
          .eq("is_deleted", false)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (watcherRes.data || approverRes.data) return true;
  if (deptRes.data?.manager_id === userId) return true;
  return false;
}

/** Verifies whether `userId` is authorized to read/attach files for `(moduleType, recordId)`. */
export async function canAccessAttachmentTarget(
  userId: string,
  moduleType: string,
  recordId: string
): Promise<boolean> {
  if (!userId || !recordId) return false;
  if (await hasPermission(userId, "SUPER_ADMIN")) return true;

  switch (moduleType) {
    case "task":
      return canAccessTask(userId, recordId);
    case "ticket":
      return canAccessTicket(userId, recordId);
    case "requirement":
      return canAccessRequirementRecord(userId, recordId);
    case "resolution": {
      const [okTicket, okTask] = await Promise.all([
        canAccessTicket(userId, recordId).catch(() => false),
        canAccessTask(userId, recordId).catch(() => false),
      ]);
      return okTicket || okTask;
    }
    case "chat": {
      const [msgPart, ticketChat, okTask, okTicket] = await Promise.all([
        UUID_RE.test(recordId)
          ? supabaseAdmin
              .from("messenger_participants")
              .select("id")
              .eq("conversation_id", recordId)
              .eq("user_id", userId)
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        UUID_RE.test(recordId)
          ? supabaseAdmin
              .from("ticket_chats")
              .select("ticket_id")
              .eq("id", recordId)
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        canAccessTask(userId, recordId).catch(() => false),
        canAccessTicket(userId, recordId).catch(() => false),
      ]);
      if (msgPart.data) return true;
      if (ticketChat.data?.ticket_id && (await canAccessTicket(userId, ticketChat.data.ticket_id))) {
        return true;
      }
      return okTask || okTicket;
    }
    default:
      return false;
  }
}

/** Verifies whether `userId` can rename/remove attachments belonging to `(moduleType, recordId)`. */
export async function canModifyAttachmentTarget(
  userId: string,
  moduleType: string,
  recordId: string
): Promise<boolean> {
  if (!userId || !recordId) return false;
  if (await hasPermission(userId, "SUPER_ADMIN")) return true;

  switch (moduleType) {
    case "task": {
      if (!UUID_RE.test(recordId)) return false;
      const { data: task } = await supabaseAdmin
        .from("tasks")
        .select("assigned_to, owner_id, created_by, workspace_id, status:status_master(is_closed), workspace:workspaces(workspace_owner_id)")
        .eq("id", recordId)
        .eq("is_deleted", false)
        .maybeSingle();
      const taskStatus = Array.isArray((task as any)?.status) ? (task as any).status[0] : (task as any)?.status;
      if (!task || taskStatus?.is_closed) return false;
      if (task.assigned_to === userId || task.owner_id === userId || task.created_by === userId) {
        return true;
      }
      const wsOwner = Array.isArray(task.workspace)
        ? (task.workspace[0] as any)?.workspace_owner_id
        : (task.workspace as any)?.workspace_owner_id;
      if (wsOwner === userId) return true;
      if (task.workspace_id) {
        const { data: member } = await supabaseAdmin
          .from("workspace_members")
          .select("role")
          .eq("workspace_id", task.workspace_id)
          .eq("user_id", userId)
          .eq("is_deleted", false)
          .maybeSingle();
        if (member && ["manager", "owner", "WORKSPACE_MANAGER", "WORKSPACE_OWNER"].includes(member.role)) {
          return true;
        }
      }
      const [participantRes, assigneeRes] = await Promise.all([
        supabaseAdmin
          .from("task_participants")
          .select("participation_role")
          .eq("task_id", recordId)
          .eq("user_id", userId)
          .maybeSingle(),
        supabaseAdmin
          .from("task_assignees")
          .select("id")
          .eq("task_id", recordId)
          .eq("user_id", userId)
          .eq("is_deleted", false)
          .limit(1)
          .maybeSingle(),
      ]);
      const participant = participantRes.data;
      return Boolean(
        assigneeRes.data ||
        (participant && (participant.participation_role === "EXECUTOR" || participant.participation_role === "PRIMARY"))
      );
    }
    case "ticket": {
      if (!UUID_RE.test(recordId)) return false;
      if (await hasPermission(userId, "REQUIREMENTS_MANAGE")) return true;
      const { data: ticket } = await supabaseAdmin
        .from("tickets")
        .select("creator_id, assignee_id, queue_owner_id")
        .eq("id", recordId)
        .maybeSingle();
      return Boolean(
        ticket &&
          (ticket.creator_id === userId ||
            ticket.assignee_id === userId ||
            ticket.queue_owner_id === userId)
      );
    }
    case "requirement": {
      if (!UUID_RE.test(recordId)) return false;
      if (await hasPermission(userId, "REQUIREMENTS_MANAGE")) return true;
      const { data: req } = await supabaseAdmin
        .from("requirements")
        .select("creator_id, requester_id, owner_id, current_assignee_id")
        .eq("id", recordId)
        .eq("is_deleted", false)
        .maybeSingle();
      return Boolean(
        req &&
          (req.creator_id === userId ||
            req.requester_id === userId ||
            req.owner_id === userId ||
            req.current_assignee_id === userId)
      );
    }
    case "resolution":
      return (
        (await canModifyAttachmentTarget(userId, "ticket", recordId).catch(() => false)) ||
        (await canModifyAttachmentTarget(userId, "task", recordId).catch(() => false))
      );
    default:
      return false;
  }
}
