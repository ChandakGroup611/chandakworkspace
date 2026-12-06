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
