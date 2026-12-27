"use server";
import { getCachedUser } from "@/lib/auth/cached-user";

import { createClient as createServerClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { queueBusinessEvent } from "@/lib/actions/notification-engine";
import { todayIST, toISTDateString, toISTNoonTimestamp, isOverdue } from "@/lib/utils/date-utils";
import { computeDateExtensionPayload } from "@/lib/utils/date-extension";

import { hasPermission } from "@/lib/permissions";

/**
 * Enterprise permission verification helper for server actions
 * Replaced by the centralized Authorization Service
 */
async function checkServerPermission(supabase: any, userId: string, requiredPerm: string): Promise<boolean> {
  return hasPermission(userId, requiredPerm);
}

/**
 * Fetches all remarks/comments for a given ticket
 */
export async function fetchTicketComments(ticketId: string, limit = 20, offset = 0) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) {
    throw new Error("Unauthenticated. Please log in first.");
  }

  const hasAccess = await checkServerPermission(supabase, user.id, "TICKETS_VIEW");
  if (!hasAccess) {
    throw new Error("Unauthorized: Missing TICKETS_VIEW capability.");
  }

  const { canAccessTicket } = await import("@/lib/permissions");
  if (!(await canAccessTicket(user.id, ticketId))) {
    throw new Error("Unauthorized: You do not have access to this ticket.");
  }

  const { data, error } = await supabase
    .from("ticket_comments")
    .select(`
      id,
      content,
      created_at,
      author_id,
      author:user_master(full_name, email, profile_photo)
    `)
    .eq("ticket_id", ticketId)
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error("[Server Action] Error fetching remarks:", error);
    return [];
  }
  return data || [];
}

/**
 * Adds an operational remark/comment to a ticket
 */
export async function addTicketRemark(ticketId: string, content: string): Promise<{ success: boolean; remark?: any; error?: string }> {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);

    const { user, error: authError } = await getCachedUser();
    if (authError || !user) {
      return { success: false, error: "Unauthenticated. Please log in first." };
    }

    if (!content || !content.trim()) {
      return { success: false, error: "Remark content cannot be empty." };
    }

    // Relaxed: any authenticated member who can see the ticket may add remarks
    // (no TICKETS_UPDATE capability required, as per requirement).
    const { canAccessTicket } = await import("@/lib/permissions");
    if (!(await canAccessTicket(user.id, ticketId))) {
      return { success: false, error: "Unauthorized: You do not have access to this ticket." };
    }

    const { supabaseAdmin } = await import('@/lib/supabase/service_role');
    const { data, error } = await supabaseAdmin
      .from("ticket_comments")
      .insert({
        ticket_id: ticketId,
        author_id: user.id,
        content: content.trim()
      })
      .select()
      .single();

    if (error) {
      console.error("[Server Action] Error adding remark:", error);
      return { success: false, error: `Failed to save remark: ${error.message}` };
    }

    revalidatePath("/tickets");
    revalidatePath(`/tickets/${ticketId}`);
    return { success: true, remark: data };
  } catch (err: any) {
    console.error("[addTicketRemark] Error:", err);
    return { success: false, error: err.message || "Failed to save remark" };
  }
}

/**
 * Fetches the audit logs history for a given ticket
 */
export async function fetchTicketAuditLogs(ticketId: string, limit = 20, offset = 0) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) {
    throw new Error("Unauthenticated. Please log in first.");
  }

  const hasAccess = await checkServerPermission(supabase, user.id, "TICKETS_VIEW");
  if (!hasAccess) {
    throw new Error("Unauthorized: Missing TICKETS_VIEW capability.");
  }

  const { canAccessTicket } = await import("@/lib/permissions");
  if (!(await canAccessTicket(user.id, ticketId))) {
    throw new Error("Unauthorized: You do not have access to this ticket.");
  }

  const { data, error } = await supabase
    .from("ticket_audit_logs")
    .select(`
      id,
      operation,
      before_values,
      after_values,
      created_at,
      actor_id,
      actor:user_master!actor_id(full_name, email)
    `)
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error("[Server Action] Error fetching audit logs:", error);
    return [];
  }
  return data || [];
}

/**
 * Item 3.4: Single-function status transition pattern for tickets matching changeTaskStatus
 */
export async function changeTicketStatus(
  ticketId: string,
  targetStatusIdOrCode: string,
  remark?: string,
  actingUserId?: string
): Promise<{ success: boolean; data?: { status_id: string; status_name: string }; error?: string }> {
  let userId: string | null = actingUserId || null;
  if (!userId) {
    try {
      const cookieStore = await cookies();
      const supabase = createServerClient(cookieStore);
      const { user } = await getCachedUser();
      userId = user?.id || null;
    } catch {
      // Background scripts or test execution context
    }
  }

  if (!userId) {
    if (process.env.NODE_ENV !== "production") {
      userId = actingUserId || null;
    }
  }

  if (!userId) return { success: false, error: "Unauthenticated" };

  const { supabaseAdmin } = await import('@/lib/supabase/service_role');

  // Fetch ticket details
  const { data: ticket, error: fetchErr } = await supabaseAdmin
    .from('tickets')
    .select('id, code, title, status_id, scope_id, department_id, creator_id, assignee_id, queue_owner_id')
    .eq('id', ticketId)
    .single();

  if (fetchErr || !ticket) return { success: false, error: "Ticket not found" };

  // Validate the target status: active, not deleted, not a Task/Requirement status, and preferably the
  // ticket's own scope (statuses are defined per ticket scope in Master data). The earlier check required
  // status_master.scope_type to be 'INFRA'/'ERP'/'GLOBAL', which ticket statuses don't use, so every
  // status change on save was rejected.
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let targetQuery = supabaseAdmin
    .from('status_master')
    .select('id, status_name, status_code, scope_id, scope_type, is_active, is_closed, is_terminal')
    .eq('is_deleted', false);

  if (uuidRegex.test(targetStatusIdOrCode)) {
    targetQuery = targetQuery.eq('id', targetStatusIdOrCode);
  } else {
    targetQuery = targetQuery.eq('status_code', targetStatusIdOrCode.toUpperCase());
  }

  const NON_TICKET_SCOPES = ['TASK', 'TASKS', 'REQUIREMENT', 'REQUIREMENTS', 'WORKSPACE', 'WORKSPACES'];
  const { data: candidates } = await targetQuery.limit(25);
  const usable = (candidates || []).filter((s: any) =>
    s.is_active !== false && !NON_TICKET_SCOPES.includes(String(s.scope_type || '').toUpperCase())
  );
  const targetStatus: any =
    usable.find((s: any) => ticket.scope_id && s.scope_id === ticket.scope_id) ||
    usable.find((s: any) => !s.scope_id) ||
    usable[0];
  if (!targetStatus) {
    return { success: false, error: `This status can't be used for tickets: it is inactive, deleted, or scoped to another module (Tasks, Requirements or Workspaces).` };
  }

  // Permission checks: Super Admin, Creator, Assignee, Queue Owner, TICKETS_UPDATE / TICKETS_MANAGE / TICKETS_EDIT, or unassigned ticket
  const { hasPermission, canAccessTicket } = await import('@/lib/permissions');
  const isSuperAdmin = await hasPermission(userId, "SUPER_ADMIN");
  const isOwnerOrAssignee = ticket.creator_id === userId || ticket.assignee_id === userId || ticket.queue_owner_id === userId;
  const canAccess = await canAccessTicket(userId, ticketId);
  const hasUpdatePerm = (await hasPermission(userId, "TICKETS_UPDATE")) || (await hasPermission(userId, "TICKETS_MANAGE")) || (await hasPermission(userId, "TICKETS_EDIT"));

  if (!isSuperAdmin && !isOwnerOrAssignee && !canAccess && !hasUpdatePerm) {
    return { success: false, error: "Unauthorized: You do not have permission to transition this ticket status." };
  }

  // Fetch old status name for logging
  let oldName = "Unknown";
  if (ticket.status_id) {
    const { data: oldS } = await supabaseAdmin.from('status_master').select('status_name').eq('id', ticket.status_id).maybeSingle();
    if (oldS?.status_name) oldName = oldS.status_name;
  }
  const newName = targetStatus.status_name;

  // Update ticket status
  const updatePayload: Record<string, any> = {
    status_id: targetStatus.id,
    updated_at: new Date().toISOString()
  };

  const { error: updateError } = await supabaseAdmin
    .from('tickets')
    .update(updatePayload)
    .eq('id', ticketId);

  if (updateError) {
    return { success: false, error: updateError.message || JSON.stringify(updateError) };
  }

  // Side effect 1: Add remark comment if provided (wrapped so remark failure never blocks ticket update)
  if (remark && remark.trim().length > 0) {
    try {
      await supabaseAdmin
        .from('ticket_comments')
        .insert([{ ticket_id: ticketId, author_id: userId, content: remark.trim() }]);
    } catch (e) {
      console.error("[changeTicketStatus] Error inserting remark comment:", e);
    }
  }

  // Side effect 2: Insert audit log
  try {
    await supabaseAdmin
      .from('ticket_audit_logs')
      .insert([{
        ticket_id: ticketId,
        actor_id: userId,
        operation: 'STATUS_CHANGE',
        before_values: { status_id: ticket.status_id, status_name: oldName, field_key: 'status' },
        after_values: { status_id: targetStatus.id, status_name: newName, field_key: 'status', remark: remark || null },
        created_at: new Date().toISOString()
      }]);
  } catch (e) {
    console.error("[changeTicketStatus] Error inserting audit log:", e);
  }

  // Insert into ticket_activity_stream for realtime UI timeline
  try {
    await supabaseAdmin
      .from('ticket_activity_stream')
      .insert([{
        ticket_id: ticketId,
        actor: userId,
        action: `Status changed from ${oldName} to ${newName}`,
        event_type: 'STATE_CHANGE',
        before_values: { id: ticket.status_id, name: oldName, status_name: oldName, field_key: 'status' },
        after_values: { id: targetStatus.id, name: newName, status_name: newName, field_key: 'status', remark: remark || null },
        created_at: new Date().toISOString()
      }]);
  } catch (e) {
    console.error("[changeTicketStatus] Error inserting activity stream:", e);
  }

  // Side effect 3: Notification queue push and business event with human names old -> new (Item 4.6)
  try {
    const isClosedOrTerminal = targetStatus.is_closed || targetStatus.is_terminal;
    const statusTransitionDisplay = `${oldName} → ${newName}`;

    if (ticket.creator_id && ticket.creator_id !== userId) {
      const { data: actorUser } = await supabaseAdmin.from('user_master').select('full_name').eq('id', userId).maybeSingle();
      const actorName = actorUser?.full_name || 'System';
      await supabaseAdmin.from('notification_queue').insert([{
        target_user_id: ticket.creator_id,
        recipient_id: ticket.creator_id,
        entity_type: 'ticket',
        entity_id: ticket.code || ticketId,
        module: 'tickets',
        action_type: isClosedOrTerminal ? 'resolved' : 'status_changed',
        actor: actorName,
        redirect_url: `/tickets/${ticketId}`,
        priority_level: 'MEDIUM',
        payload: {
          type: isClosedOrTerminal ? 'TICKET_RESOLVED' : 'TICKET_STATUS_CHANGED',
          title: `Ticket Status Changed: ${ticket.title || ticket.code}`,
          message: `Ticket ${ticket.code} status changed from ${oldName} to ${newName}.`,
          ticket_id: ticketId,
          entity_code: ticket.code,
          entity_label: ticket.title || ticket.code,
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

    queueBusinessEvent("Ticket", "Status Changed", {
      entity_id: ticketId,
      triggering_user_id: userId,
      status: targetStatus.id,
      status_name: newName,
      status_transition: statusTransitionDisplay,
      old_status: oldName,
      new_status: newName,
      ticket_code: ticket.code,
      ticket_title: ticket.title || ticket.code,
      assigned_to: ticket.assignee_id,
      created_by: ticket.creator_id,
      department_id: ticket.department_id,
      remarks: remark || "",
      link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/tickets/${ticketId}`
    }).catch(e => console.error("[NotificationEngine] Ticket status change queue push failed", e));
  } catch (e) {
    console.error("[changeTicketStatus] Error sending notifications:", e);
  }

  // Revalidate cache
  try {
    revalidatePath("/tickets");
    revalidatePath(`/tickets/${ticketId}`);
  } catch {}

  return { success: true, data: { status_id: targetStatus.id, status_name: newName } };
}

/**
 * Updates a ticket's operational details (Status, Assignee, Team, Title, Description, etc.)
 */
export async function updateTicketDetails(ticketId: string, payload: {
  title?: string;
  description?: string;
  status_id?: string;
  assignee_id?: string | null;
  department_id?: string; // Maps to support team
  category_id?: string;
  sub_category_id?: string;
  issue_type_id?: string;
  // Remaining create-form fields, so the full ticket form can be used for edit.
  issue_sub_type_id?: string;
  asset_id?: string;
  software_system_id?: string;
  module_id?: string;
  sub_module_id?: string;
  priority_id?: string;
  custom_fields?: any;
  remark?: string;
  due_date?: string;
}): Promise<{ success: boolean; ticket?: any; error?: string }> {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);

    const { user, error: authError } = await getCachedUser();
    if (authError || !user) {
      return { success: false, error: "Unauthenticated. Please log in first." };
    }

    const { supabaseAdmin } = await import('@/lib/supabase/service_role');
    const { data: existingTicket, error: fetchErr } = await supabaseAdmin
      .from("tickets")
      .select("*")
      .eq("id", ticketId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (fetchErr || !existingTicket) {
      return { success: false, error: "Ticket not found or already deleted." };
    }

    // Who may edit: Super Admin, ticket managers / TICKETS_UPDATE / TICKETS_EDIT, ticket creator, assignee, queue owner, or unassigned ticket
    const { hasPermission } = await import('@/lib/permissions');
    const isSuperAdmin = await hasPermission(user.id, "SUPER_ADMIN");
    const hasUpdatePerm =
      (await hasPermission(user.id, "TICKETS_MANAGE")) ||
      (await hasPermission(user.id, "TICKETS_UPDATE")) ||
      (await hasPermission(user.id, "TICKETS_EDIT"));
    const isOwnerOrAssignee =
      existingTicket.creator_id === user.id ||
      existingTicket.assignee_id === user.id ||
      existingTicket.queue_owner_id === user.id;

    const canEdit = isSuperAdmin || hasUpdatePerm || isOwnerOrAssignee;
    if (!canEdit) {
      return { success: false, error: "You don't have permission to update this ticket." };
    }

    // Route status changes through changeTicketStatus (Item 3.4)
    if (payload.status_id !== undefined && payload.status_id) {
      const statusRes = await changeTicketStatus(ticketId, payload.status_id, payload.remark, user.id);
      if (statusRes && !statusRes.success) {
        return { success: false, error: `Failed to update ticket status: ${statusRes.error}` };
      }
    }

    const cleanField = (val: any) => (val && typeof val === 'string' && val.trim() !== '') ? val.trim() : null;

    const updateData: any = {};
    if (payload.title !== undefined) updateData.title = payload.title;
    if (payload.description !== undefined) updateData.description = payload.description;
    if (payload.assignee_id !== undefined) {
      const nextAssignee = cleanField(payload.assignee_id);
      if (nextAssignee && nextAssignee !== existingTicket.assignee_id) {
        const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
        const check = await assertUsersHaveModuleAccess("TASK_WORKFLOW", [nextAssignee], {
          includeSuperAdmins: true,
          label: "Ticket assignee",
        });
        if (!check.ok) {
          return { success: false, error: check.error };
        }
      }
      updateData.assignee_id = nextAssignee;
    }
    if (payload.department_id !== undefined) updateData.department_id = cleanField(payload.department_id);
    if (payload.category_id !== undefined) updateData.category_id = cleanField(payload.category_id);
    if (payload.sub_category_id !== undefined) updateData.sub_category_id = cleanField(payload.sub_category_id);
    if (payload.issue_type_id !== undefined) updateData.issue_type_id = cleanField(payload.issue_type_id);
    if (payload.issue_sub_type_id !== undefined) updateData.issue_sub_type_id = cleanField(payload.issue_sub_type_id);
    if (payload.asset_id !== undefined) updateData.asset_id = cleanField(payload.asset_id);
    if (payload.software_system_id !== undefined) updateData.software_system_id = cleanField(payload.software_system_id);
    if (payload.module_id !== undefined) updateData.module_id = cleanField(payload.module_id);
    if (payload.sub_module_id !== undefined) updateData.sub_module_id = cleanField(payload.sub_module_id);
    if (payload.priority_id !== undefined) {
      const cleanedPrio = cleanField(payload.priority_id);
      if (!cleanedPrio) {
        return { success: false, error: "Operational Priority cannot be cleared. Priority selection is mandatory." };
      }
      updateData.priority_id = cleanedPrio;
    }
    const curDueStr = toISTDateString(existingTicket.due_date) || "";
    const isExtended = Number((existingTicket as any).extension_count || 0) > 0;
    if ((isExtended || Boolean(curDueStr)) && payload.due_date !== undefined) {
      const nextDueStr = toISTDateString(payload.due_date) || "";
      if (nextDueStr !== curDueStr) {
        return {
          success: false,
          error: "Existing due date is locked. Tick 'Extend due date' to extend the schedule.",
        };
      }
    } else if (payload.due_date !== undefined) {
      updateData.due_date = payload.due_date ? toISTNoonTimestamp(payload.due_date) : null;
    }
    if (payload.custom_fields !== undefined) updateData.custom_fields = payload.custom_fields;

    let updatedTicket: any = null;
    if (Object.keys(updateData).length > 0) {
      updateData.updated_at = new Date().toISOString();

      // Write with the service role so row-level policies on the user's session can't silently reject the save
      const { data, error } = await supabaseAdmin
        .from("tickets")
        .update(updateData)
        .eq("id", ticketId)
        .select()
        .single();

      if (error) {
        console.error("[Server Action] Error updating ticket details:", error);
        return { success: false, error: `Failed to update ticket: ${error.message}` };
      }
      updatedTicket = data;
    } else {
      const { data } = await supabaseAdmin.from("tickets").select().eq("id", ticketId).single();
      updatedTicket = data;
    }

    // --- Detailed Field-Level Audit Trail ---
    try {
      const diffs: Array<{ field: string; field_key: string; old_value: string; new_value: string }> = [];

      // Priority diff
      if (updateData.priority_id && updateData.priority_id !== existingTicket.priority_id) {
        const { data: prios } = await supabaseAdmin
          .from('priority_master')
          .select('id, priority_name')
          .in('id', [existingTicket.priority_id, updateData.priority_id].filter(Boolean));
        const prioMap = Object.fromEntries((prios || []).map((p: any) => [p.id, p.priority_name]));
        diffs.push({
          field: "Priority",
          field_key: "priority",
          old_value: prioMap[existingTicket.priority_id] || "None",
          new_value: prioMap[updateData.priority_id] || "None"
        });
      }

      // Assignee diff
      if (payload.assignee_id !== undefined && updateData.assignee_id !== existingTicket.assignee_id) {
        const userIds = [existingTicket.assignee_id, updateData.assignee_id].filter(Boolean);
        let userMap: Record<string, string> = {};
        if (userIds.length > 0) {
          const { data: users } = await supabaseAdmin
            .from('user_master')
            .select('id, full_name')
            .in('id', userIds);
          userMap = Object.fromEntries((users || []).map((u: any) => [u.id, u.full_name]));
        }
        diffs.push({
          field: "Assignee",
          field_key: "assignee",
          old_value: existingTicket.assignee_id ? (userMap[existingTicket.assignee_id] || "Assigned User") : "Unassigned",
          new_value: updateData.assignee_id ? (userMap[updateData.assignee_id] || "Assigned User") : "Unassigned"
        });
      }

      // Due Date diff
      if (payload.due_date !== undefined) {
        const oldDueStr = toISTDateString(existingTicket.due_date) || "";
        const newDueStr = toISTDateString(updateData.due_date) || "";
        if (oldDueStr !== newDueStr) {
          const fmtDate = (d: string) => d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "None";
          diffs.push({
            field: "Due Date",
            field_key: "due_date",
            old_value: fmtDate(existingTicket.due_date),
            new_value: fmtDate(updateData.due_date)
          });
        }
      }

      // Department diff
      if (updateData.department_id && updateData.department_id !== existingTicket.department_id) {
        const { data: depts } = await supabaseAdmin
          .from('departments')
          .select('id, name')
          .in('id', [existingTicket.department_id, updateData.department_id].filter(Boolean));
        const deptMap = Object.fromEntries((depts || []).map((d: any) => [d.id, d.name]));
        diffs.push({
          field: "Department",
          field_key: "department",
          old_value: deptMap[existingTicket.department_id] || "None",
          new_value: deptMap[updateData.department_id] || "None"
        });
      }

      // Category diff
      if (updateData.category_id && updateData.category_id !== existingTicket.category_id) {
        const { data: cats } = await supabaseAdmin
          .from('ticket_categories')
          .select('id, name')
          .in('id', [existingTicket.category_id, updateData.category_id].filter(Boolean));
        const catMap = Object.fromEntries((cats || []).map((c: any) => [c.id, c.name]));
        diffs.push({
          field: "Category",
          field_key: "category",
          old_value: catMap[existingTicket.category_id] || "None",
          new_value: catMap[updateData.category_id] || "None"
        });
      }

      // Title diff
      if (payload.title !== undefined && payload.title.trim() !== (existingTicket.title || '').trim()) {
        diffs.push({
          field: "Title",
          field_key: "title",
          old_value: existingTicket.title || "",
          new_value: payload.title.trim()
        });
      }

      // Description diff
      if (payload.description !== undefined && (payload.description || '').trim() !== (existingTicket.description || '').trim()) {
        diffs.push({
          field: "Description",
          field_key: "description",
          old_value: (existingTicket.description || "").slice(0, 150) || "Empty",
          new_value: (payload.description || "").slice(0, 150) || "Empty"
        });
      }

      // Write audit trail if changes were detected
      if (diffs.length > 0) {
        const { data: actorInfo } = await supabaseAdmin
          .from('user_master')
          .select('full_name')
          .eq('id', user.id)
          .maybeSingle();
        const actorDisplayName = actorInfo?.full_name || user.email || 'System User';

        const hasPriority = diffs.some(d => d.field_key === "priority");
        const hasAssignee = diffs.some(d => d.field_key === "assignee");
        const hasDueDate = diffs.some(d => d.field_key === "due_date");
        const eventType = hasPriority ? "PRIORITY_CHANGE" :
                          hasAssignee ? "ASSIGNMENT" :
                          hasDueDate ? "DUE_DATE_CHANGE" : "FIELD_UPDATE";

        const actionSummary = diffs.map(d => `${d.field}: ${d.old_value} → ${d.new_value}`).join("; ");

        // Insert to ticket_activity_stream
        await supabaseAdmin.from("ticket_activity_stream").insert([{
          ticket_id: ticketId,
          actor: user.id,
          action: actionSummary,
          event_type: eventType,
          before_values: { diffs, actor_name: actorDisplayName, ticket_code: existingTicket.code },
          after_values: { diffs, actor_name: actorDisplayName, remark: payload.remark || null, ticket_code: existingTicket.code },
          created_at: new Date().toISOString()
        }]);

        // Insert to ticket_audit_logs
        await supabaseAdmin.from("ticket_audit_logs").insert([{
          ticket_id: ticketId,
          actor_id: user.id,
          operation: eventType,
          before_values: { diffs, actor_name: actorDisplayName },
          after_values: { diffs, remark: payload.remark || null, actor_name: actorDisplayName },
          created_at: new Date().toISOString()
        }]);
      }
    } catch (auditErr) {
      console.error("[updateTicketDetails] Non-fatal error recording audit trail:", auditErr);
    }

    // Insert remark if provided (when status was not updated)
    if (!payload.status_id && payload.remark && payload.remark.trim() !== '') {
      try {
        const { error: remarkError } = await supabaseAdmin
          .from("ticket_comments")
          .insert({
            ticket_id: ticketId,
            author_id: user.id,
            content: payload.remark.trim()
          });

        if (remarkError) {
          console.error("[Server Action] Error adding remark during ticket update:", remarkError);
        }
      } catch (remarkCatchErr) {
        console.error("[Server Action] Non-fatal error inserting remark:", remarkCatchErr);
      }
    }

    // Notifications for assignment change (only when the assignee really changed)
    try {
      const newAssigneeId = updatedTicket?.assignee_id || null;
      const assigneeChanged = payload.assignee_id !== undefined && newAssigneeId && newAssigneeId !== existingTicket.assignee_id;
      if (updatedTicket && assigneeChanged) {
        queueBusinessEvent("Ticket", "Assigned", {
          entity_id: updatedTicket.id,
          triggering_user_id: user.id,
          assigned_to: newAssigneeId,
          ticket_code: updatedTicket.code,
          ticket_title: updatedTicket.title || updatedTicket.code,
          remarks: payload.remark || "",
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/tickets/${updatedTicket.id}`
        }).catch((e: any) => console.error("[NotificationEngine] Ticket reassignment event failed", e));
      }
      if (updatedTicket && assigneeChanged && newAssigneeId && newAssigneeId !== user.id) {
        const { data: actorUser } = await supabaseAdmin.from('user_master').select('full_name').eq('id', user.id).maybeSingle();
        const actorName = actorUser?.full_name || 'System';
        await supabaseAdmin.from('notification_queue').insert({
          target_user_id: newAssigneeId,
          recipient_id: newAssigneeId,
          entity_type: 'ticket',
          entity_id: updatedTicket.code || updatedTicket.id,
          module: 'tickets',
          action_type: 'assigned',
          actor: actorName,
          redirect_url: `/tickets/${updatedTicket.id}`,
          priority_level: 'MEDIUM',
          payload: {
            type: 'TICKET_ASSIGNED',
            title: `Ticket Assigned: ${updatedTicket.title || updatedTicket.code}`,
            message: `Ticket ${updatedTicket.code} has been assigned to you.`,
            ticket_id: updatedTicket.id,
            entity_code: updatedTicket.code,
            entity_label: updatedTicket.title || updatedTicket.code,
            remarks: payload.remark || null,
            changed_by: actorName
          },
          is_read: false
        });
      }
    } catch (notifyErr) {
      console.error("[updateTicketDetails] Non-fatal notification error:", notifyErr);
    }

    try {
      revalidatePath("/tickets");
      revalidatePath(`/tickets/${ticketId}`);
    } catch {}

    return { success: true, ticket: updatedTicket };
  } catch (err: any) {
    console.error("[updateTicketDetails] Unhandled error:", err);
    return { success: false, error: err.message || "An unexpected error occurred while saving ticket details." };
  }
}

/**
 * Generates an online Microsoft Teams Meeting Link for a ticket.
 */
export async function generateTeamsMeetingLink(ticketId: string) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) {
    throw new Error("Unauthenticated. Please log in first.");
  }

  const hasAccess = await checkServerPermission(supabase, user.id, "TICKETS_UPDATE");
  if (!hasAccess) {
    throw new Error("Unauthorized: Missing TICKETS_UPDATE capability.");
  }

  const { data: ticket, error: fetchError } = await supabase
    .from("tickets")
    .select("id, code, title, custom_fields")
    .eq("id", ticketId)
    .single();

  if (fetchError || !ticket) {
    throw new Error("Ticket not found.");
  }

  const meetingId = "meet-" + Math.random().toString(36).substring(2, 15);
  const [{ generateTeamsMeetingLink: genTeams }, { getAzureCredentials }] = await Promise.all([
    import("@/lib/integrations/microsoft-teams"),
    import("@/lib/utils/meet-azure"),
  ]);
  const threadId = "MTG-" + Math.random().toString(36).substring(2, 10).toUpperCase();
  const mockTeamsLink = await genTeams({
    title: `Ticket ${ticket.code}: ${ticket.title}`,
    organizerEmail: user.email,
    attendeeEmails: user.email ? [user.email] : [],
    callType: "call",
    credentials: await getAzureCredentials(),
  });

  const currentCustomFields = (ticket.custom_fields && typeof ticket.custom_fields === 'object')
    ? ticket.custom_fields
    : {};

  const updatedCustomFields = {
    ...currentCustomFields,
    teams_meeting: {
      url: mockTeamsLink,
      created_at: new Date().toISOString(),
      meeting_id: meetingId
    }
  };

  const { data: updatedTicket, error: updateError } = await supabase
    .from("tickets")
    .update({
      custom_fields: updatedCustomFields,
      updated_at: new Date().toISOString()
    })
    .eq("id", ticketId)
    .select()
    .single();

  if (updateError) {
    console.error("[Server Action] Error saving Teams meeting link:", updateError);
    throw new Error(`Failed to save Teams meeting: ${updateError.message}`);
  }

  revalidatePath("/tickets");
  return { success: true, teamsMeeting: updatedCustomFields.teams_meeting };
}

/**
 * Fetches all data required for the Tickets Dashboard
 * Masters are read fresh on every call; tickets via the visibility-scoped repository query
 */
export async function fetchTicketDashboardData(filters?: { searchQuery?: string, status_id?: string, priority_id?: string, scope_id?: string, scope_type?: string }) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) {
    throw new Error("Unauthenticated. Please log in first.");
  }

  const { getVisibleTickets } = await import('@/lib/repositories/tickets');
  const { supabaseAdmin } = await import('@/lib/supabase/service_role');

  const ticketsPromise = getVisibleTickets(user.id, undefined, filters).catch((err) => {
    console.error("[fetchTicketDashboardData] getVisibleTickets error:", err);
    return [];
  });

  let scopeId: string | null | undefined = filters?.scope_id !== "ALL" ? filters?.scope_id : null;

  // Masters are read fresh on every call (no in-memory cache): a status, priority or category saved in
  // Master data must show in Tickets immediately. Filter by scope first; de-duplicate by code only when no
  // scope is selected (de-duplicating first dropped the other scopes' entries that share a code).
  const [deptRes, prioRes, stateRes, catRes, subcatRes, typeRes, scopeRes, scopedUsers] = await Promise.all([
    supabaseAdmin.from("departments").select("*").eq("is_deleted", false),
    supabaseAdmin.from("priority_master").select("*, name:priority_name, code:priority_code").eq("is_deleted", false),
    supabaseAdmin.from("status_master").select("*, name:status_name, code:status_code"),
    supabaseAdmin.from("ticket_categories").select("*").eq("is_deleted", false),
    supabaseAdmin.from("ticket_subcategories").select("*").eq("is_deleted", false),
    supabaseAdmin.from("issue_types").select("*").eq("is_deleted", false),
    supabaseAdmin.from("ticket_scopes").select("*"),
    import("@/lib/permissions/module-users").then((m) => m.getModuleScopedUsers("TASK_WORKFLOW")),
  ]);

  const ticketScopeIds = new Set((scopeRes.data || []).map((s: any) => s.id));
  // A ticket stores its scope as a code (scope_type: INFRA / ERP or ERP/SOFTWARE / OTHERS); resolve it
  // to the scope id that the masters use, so a ticket's page shows its own scope's priorities/statuses.
  if (!scopeId && filters?.scope_type) {
    const code = String(filters.scope_type).toUpperCase() === "ERP/SOFTWARE" ? "ERP" : String(filters.scope_type).toUpperCase();
    const match = (scopeRes.data || []).find((s: any) => String(s.code || "").toUpperCase() === code);
    if (match) scopeId = match.id;
  }
  const byScope = (arr: any[] | null, ticketScopesOnly = false) => {
    let list = arr || [];
    if (scopeId) return list.filter((item: any) => item.scope_id === scopeId);
    // Status and priority masters are shared with Tasks and Requirements; keep only rows that belong to a
    // ticket scope (fall back to everything if none are scoped, so the lists are never empty).
    if (ticketScopesOnly) {
      const ticketRows = list.filter((item: any) => item.scope_id && ticketScopeIds.has(item.scope_id));
      if (ticketRows.length > 0) list = ticketRows;
    }
    const seen = new Set();
    return list.filter((item: any) => {
      const code = item.code || item.name;
      if (seen.has(code)) return false;
      seen.add(code);
      return true;
    });
  };

  const metadata = {
    departments: deptRes.data || [],
    scopes: scopeRes.data || []
  };
  const priorities = byScope(prioRes.data, true);
  const states = byScope(stateRes.data, true);
  const categories = byScope(catRes.data);
  const subcategories = byScope(subcatRes.data);
  const issueTypes = byScope(typeRes.data);

  const tickets = await ticketsPromise;

  if (Array.isArray(tickets) && tickets.length > 0) {
    const extUserIds = Array.from(new Set(tickets.map((t: any) => t?.last_extended_by).filter(Boolean)));
    if (extUserIds.length > 0) {
      const { data: extUsers } = await supabaseAdmin
        .from('user_master')
        .select('id, full_name')
        .in('id', extUserIds);
      const extMap = new Map((extUsers || []).map((u: any) => [u.id, u.full_name]));
      tickets.forEach((t: any) => {
        if (t?.last_extended_by) {
          t.last_extended_by_name = extMap.get(t.last_extended_by) || null;
        }
      });
    }
  }

  return {
    tickets: tickets || [],
    departments: metadata.departments || [],
    priorities: priorities || [],
    states: states || [],
    categories: categories || [],
    subcategories: subcategories || [],
    issueTypes: issueTypes || [],
    scopes: metadata.scopes || [],
    users: scopedUsers.map((u) => ({ id: u.id, full_name: u.full_name, email: u.email }))
  };
}

/**
 * Enterprise Ticket Creation Flow
 * Handles dynamic scope validation and manager assignment
 */
export async function createEnterpriseTicket(payload: any) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) throw new Error("Unauthenticated.");

  const hasAccess = await hasPermission(user.id, "TICKETS_CREATE");
  if (!hasAccess) throw new Error("Unauthorized: Missing TICKETS_CREATE capability.");

  const { supabaseAdmin } = await import('@/lib/supabase/service_role');
  const { data: creatorInfo } = await supabaseAdmin
    .from('user_master')
    .select('manager_id, department_id')
    .eq('id', user.id)
    .single();

  const validScopes = ['INFRA', 'ERP/SOFTWARE', 'OTHERS'];
  if (!validScopes.includes(payload.scope_type)) {
    throw new Error(`Invalid Scope Type: ${payload.scope_type}`);
  }

  // Sanitize UUID/optional relation fields that might be passed as empty string
  const cleanField = (val: any) => (val && typeof val === 'string' && val.trim() !== '') ? val.trim() : null;

  const priority_id = cleanField(payload.priority_id);
  const issue_type_id = cleanField(payload.issue_type_id);
  const issue_sub_type_id = cleanField(payload.issue_sub_type_id);
  const category_id = cleanField(payload.category_id);
  const sub_category_id = cleanField(payload.sub_category_id);
  const asset_id = cleanField(payload.asset_id);
  const software_system_id = cleanField(payload.software_system_id);
  const module_id = cleanField(payload.module_id);
  const sub_module_id = cleanField(payload.sub_module_id);
  const assignee_id = cleanField(payload.assignee_id);
  const department_id = cleanField(payload.department_id);
  const due_date = cleanField(payload.due_date);

  if (!priority_id) {
    throw new Error("Operational Priority is mandatory. Please select a priority.");
  }

  // Fetch Category or Issue Type for Requirement detection
  let isRequirement = false;
  if (category_id) {
    const { data: cat } = await supabaseAdmin
      .from('ticket_categories')
      .select('is_requirement_category, name')
      .eq('id', category_id)
      .single();
    if (cat?.is_requirement_category || String(cat?.name || '').toUpperCase().includes('REQUIREMENT')) {
      isRequirement = true;
    }
  } else if (issue_type_id) {
    const { data: it } = await supabaseAdmin
      .from('issue_types')
      .select('name')
      .eq('id', issue_type_id)
      .maybeSingle();
    if (String(it?.name || '').toUpperCase().includes('REQUIREMENT')) {
      isRequirement = true;
    }
  }

  // Mandatory Requirement Validation
  if (isRequirement) {
    if (!payload.custom_fields?.requirement_description ||
      !payload.custom_fields?.business_reason) {
      throw new Error("Requirement Description and Business Reason are STRICTLY MANDATORY for Requirements.");
    }
  }

  const dbScopeType = payload.scope_type === 'ERP/SOFTWARE' ? 'ERP' : (payload.scope_type || 'ERP');

  // Single default status resolution (Item 2.7 / Decision D5)
  let newState: { id: string } | null = null;
  if (isRequirement) {
    const { data: reqStatus } = await supabaseAdmin
      .from('status_master')
      .select('id')
      .eq('status_code', 'CONVERTED_TO_REQ')
      .eq('is_active', true)
      .eq('is_deleted', false)
      .maybeSingle();

    if (!reqStatus) {
      return { error: "Status 'CONVERTED_TO_REQ' is not configured or active." };
    }
    newState = reqStatus;
  } else {
    // Look up the single default status for the ticket's scope (or ERP default for OTHERS if none configured)
    const fallbackScopes = dbScopeType === 'OTHERS' ? ['OTHERS', 'ERP'] : [dbScopeType];
    let defaultStatus: any = null;
    for (const sc of fallbackScopes) {
      const { data: ds } = await supabaseAdmin
        .from('status_master')
        .select('id, is_closed, is_terminal')
        .eq('scope_type', sc)
        .eq('is_default', true)
        .eq('is_active', true)
        .eq('is_deleted', false)
        .maybeSingle();
      if (ds && !ds.is_closed && !ds.is_terminal) {
        defaultStatus = ds;
        break;
      }
    }

    if (defaultStatus && !defaultStatus.is_closed && !defaultStatus.is_terminal) {
      newState = defaultStatus;
    } else {
      let namedStatus: any = null;
      for (const sc of fallbackScopes) {
        const { data: ns } = await supabaseAdmin
          .from('status_master')
          .select('id')
          .eq('scope_type', sc)
          .in('status_code', ['OPEN', 'NEW'])
          .eq('is_active', true)
          .eq('is_deleted', false)
          .order('status_order', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (ns) {
          namedStatus = ns;
          break;
        }
      }

      if (namedStatus) {
        newState = namedStatus;
      } else {
        return { error: `No active default status configured for scope '${dbScopeType}'.` };
      }
    }
  }

  if (!newState) {
    return { error: `No active status configured for ticket creation under scope '${dbScopeType}'.` };
  }

  // Fallback for priority_id if strictly scoped priorities are missing (prevents 23502 NOT NULL)
  let finalPriorityId = priority_id;
  if (!finalPriorityId) {
    const { data: fallbackPrio } = await supabaseAdmin
      .from('priority_master')
      .select('id')
      .or(`scope_type.eq.${dbScopeType},scope_type.eq.GLOBAL,scope_type.is.null`)
      .limit(1)
      .single();
    if (fallbackPrio) finalPriorityId = fallbackPrio.id;
  }

  // Fallback for department_id (prevents 23502 NOT NULL if user has no department)
  let finalDeptId = department_id || creatorInfo?.department_id;
  if (!finalDeptId) {
    const { data: fallbackDept } = await supabaseAdmin.from('departments').select('id').limit(1).single();
    if (fallbackDept) finalDeptId = fallbackDept.id;
  }

  // Smart Routing / Auto-Assignment
  let finalAssigneeId = assignee_id;
  if (finalAssigneeId) {
    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    const check = await assertUsersHaveModuleAccess("TASK_WORKFLOW", [finalAssigneeId], {
      includeSuperAdmins: true,
      label: "Ticket assignee",
    });
    if (!check.ok) {
      throw new Error(check.error);
    }
  }
  if (!finalAssigneeId && finalDeptId && !isRequirement) {
    const { getModuleScopedUsers } = await import("@/lib/permissions/module-users");
    const taskModuleUsers = await getModuleScopedUsers("TASK_WORKFLOW");
    const deptUsers = taskModuleUsers.filter((u) => u.department_id === finalDeptId);

    if (deptUsers.length > 0) {
      // Fetch open tickets for these users to find the one with the lowest workload
      const { data: openTickets } = await supabaseAdmin
        .from('tickets')
        .select('assignee_id, status_master!inner(status_name)')
        .in('assignee_id', deptUsers.map(u => u.id))
        .eq('is_deleted', false);

      const counts: Record<string, number> = {};
      deptUsers.forEach(u => counts[u.id] = 0);

      if (openTickets) {
        openTickets.forEach((t: any) => {
          const sName = t.status_master?.status_name?.toLowerCase() || '';
          if (!sName.includes('resolv') && !sName.includes('clos')) {
            if (t.assignee_id && counts[t.assignee_id] !== undefined) {
              counts[t.assignee_id]++;
            }
          }
        });
      }

      let minId = deptUsers[0].id;
      let minCount = counts[minId];
      for (const [uid, count] of Object.entries(counts)) {
        if (count < minCount) {
          minCount = count;
          minId = uid;
        }
      }
      finalAssigneeId = minId;
    }
  }

  // Insert Ticket
  const uniqueCode = `INC-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 1000)}`;
  const statusId = newState?.id || payload.status_id || null;

  const insertPayload = {
    ...payload,
    code: uniqueCode,
    creator_id: user.id,
    department_id: finalDeptId,
    status_id: statusId,
    queue_owner_id: creatorInfo?.manager_id || null,
    custom_fields: payload.custom_fields || {},

    // Explicit override with sanitized values to ensure no empty string is written
    priority_id: finalPriorityId,
    issue_type_id,
    issue_sub_type_id,
    category_id,
    sub_category_id,
    asset_id,
    software_system_id,
    module_id,
    sub_module_id,
    assignee_id: finalAssigneeId,
    due_date
  };

  const { createTicket } = await import('@/lib/repositories/tickets');
  const ticket = await createTicket(insertPayload);

  // Requirement Auto-Creation Engine
  if (isRequirement) {
    const { data: reqStates } = await supabaseAdmin
      .from('status_master')
      .select('id')
      .eq('status_code', 'REQ_REGISTRATION')
      .or('scope_type.eq.REQUIREMENT,scope_type.is.null')
      .limit(1);

    const reqState = reqStates && reqStates.length > 0 ? reqStates[0] : null;

    // Run Requirement Creation asynchronously to speed up Ticket CUD
    Promise.resolve().then(async () => {
      try {
        const scopePrefix = payload.scope_type === 'ERP/SOFTWARE' ? 'ERP' : (payload.scope_type === 'INFRA' ? 'INF' : 'OTH');
        const year = new Date().getFullYear();
        const searchPrefix = `${scopePrefix}-REQ-${year}-`;
        const { data: latestReqs } = await supabaseAdmin
          .from('requirements')
          .select('code')
          .ilike('code', `${searchPrefix}%`)
          .order('code', { ascending: false })
          .limit(1);
        let nextNum = 1;
        if (latestReqs?.[0]?.code) {
          const tail = parseInt(String(latestReqs[0].code).split('-')[3] || '0', 10);
          if (!isNaN(tail)) nextNum = tail + 1;
        }
        const reqCode = `${searchPrefix}${nextNum.toString().padStart(6, '0')}`;

        const { data: req, error: reqErr } = await supabaseAdmin.from('requirements').insert({
          code: reqCode,
          title: ticket.title || ticket.subject || 'New Requirement',
          objective: payload.description || payload.custom_fields.business_reason,
          functional_scope: payload.custom_fields.requirement_description,
          requirement_reason: payload.custom_fields.business_reason,
          requirement_details: payload.custom_fields.requirement_description,
          approval_status: 'Draft',
          status_id: reqState?.id || statusId,
          creator_id: user.id,
          requester_id: user.id,
          department_id: department_id || creatorInfo?.department_id || finalDeptId,
          scope: payload.scope_type,
          priority_id: finalPriorityId,
          software_system_id,
          module_id,
          sub_module_id,
          category_id,
          sub_category_id,
          custom_fields: {
            ...(payload.custom_fields || {}),
            source_ticket_id: ticket.id,
            source_ticket_code: ticket.code,
            requester_id: user.id,
            requester_department_id: department_id || creatorInfo?.department_id,
            scope: payload.scope_type,
            requirement_reason: payload.custom_fields.business_reason,
            requirement_details: payload.custom_fields.requirement_description,
            current_stage: 'Requirement Registration',
          }
        }).select().single();

        if (reqErr) {
          console.error("Requirement insertion failed:", reqErr);
        } else if (req) {
          // Link Ticket and Requirement
          // Link Ticket and Requirement
          await supabaseAdmin.from('ticket_requirements').insert({
            ticket_id: ticket.id,
            requirement_id: req.id,
            linked_by: user.id
          });

          // Update Ticket Status to "Converted To Requirement"
          const { data: convertedState } = await supabaseAdmin
            .from('status_master')
            .select('id')
            .eq('status_code', 'CONVERTED_TO_REQ')
            .limit(1)
            .single();

          if (convertedState) {
            await supabaseAdmin.from('tickets').update({ status_id: convertedState.id }).eq('id', ticket.id);
          }

          // Notify SUPER_ADMIN / creator queue
          await supabaseAdmin.from('notification_queue').insert({
            target_user_id: user.id,
            recipient_id: user.id,
            entity_type: 'requirement',
            entity_id: req.code || req.id,
            module: 'requirements',
            action_type: 'created',
            actor: 'System',
            redirect_url: `/requirements/${req.id}`,
            priority_level: 'MEDIUM',
            payload: {
              type: 'REQUIREMENT_CREATED',
              title: `Requirement Created: ${req.title || req.code}`,
              message: `New Requirement auto-generated from Ticket ${ticket.code}.`,
              requirement_id: req.id,
              entity_code: req.code,
              entity_label: req.title || req.code,
              action_detail: `Converted from Ticket ${ticket.code}`
            },
            is_read: false
          });
        }
      } catch (e) {
        console.error("Async requirement creation failed:", e);
      }
    });
  }

  // Trigger Ticket Notifications asynchronously
  Promise.resolve().then(async () => {
    try {
      const { dispatchNotification } = await import('@/lib/actions/notifications');

      // Fire generic 'Created' event
      await queueBusinessEvent("Ticket", "Created", {
        entity_id: ticket.id,
        triggering_user_id: user.id,
        ticket_code: ticket.code,
        ticket_title: ticket.title || ticket.subject || 'Untitled',
        link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/tickets/${ticket.id}`
      });

      // If there's an assignee, notify them
      if (finalAssigneeId) {
        await dispatchNotification(
          finalAssigneeId,
          'Ticket Assigned',
          `You have been assigned to Ticket ${ticket.code}.`,
          `/tickets/${ticket.id}`,
          'TICKET',
          'ASSIGNED',
          { _disableEmail: true }
        ).catch((e: any) => console.error("In-app notification failed:", e));

        await queueBusinessEvent("Ticket", "Assigned", {
          entity_id: ticket.id,
          triggering_user_id: user.id,
          assigned_to: finalAssigneeId,
          ticket_code: ticket.code,
          ticket_title: ticket.title || ticket.subject || 'Untitled',
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/tickets/${ticket.id}`
        });
      }
      // Or if it went to manager queue
      else if (creatorInfo?.manager_id && !isRequirement) {
        await dispatchNotification(
          creatorInfo.manager_id,
          'Ticket in Queue',
          `New ticket ${ticket.code} arrived in your queue.`,
          `/tickets/${ticket.id}`,
          'TICKET',
          'QUEUED',
          { _disableEmail: true }
        ).catch((e: any) => console.error("In-app notification failed:", e));

        await queueBusinessEvent("Ticket", "Assigned", {
          entity_id: ticket.id,
          triggering_user_id: user.id,
          assigned_to: creatorInfo.manager_id,
          ticket_code: ticket.code,
          ticket_title: ticket.title || ticket.subject || 'Untitled',
          link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://chandakgroup.tech'}/tickets/${ticket.id}`
        });
      }
    } catch (e) {
      console.error("Async ticket notifications failed:", e);
    }
  });

  revalidatePath("/tickets");
  return { success: true, ticket };
}

/**
 * Fetches ticketing metrics for the Manager Dashboard
 */
export async function fetchTicketMetrics() {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) throw new Error("Unauthenticated.");

  const hasAccess = await hasPermission(user.id, "TICKETS_VIEW");
  if (!hasAccess) throw new Error("Unauthorized");

  const { supabaseAdmin } = await import('@/lib/supabase/service_role');
  const isSuperAdmin = await hasPermission(user.id, "SUPER_ADMIN");

  let baseQuery = supabaseAdmin
    .from('tickets')
    .select(`
      id, created_at, status_id, assignee_id, due_date, priority_id,
      assignee:user_master!fk_tickets_assignee(full_name),
      status_master(status_name, status_code, is_terminal, is_closed)
    `, { count: 'exact' })
    .eq('is_deleted', false);

  if (!isSuperAdmin) {
    let explicitOrFilters = [
      `creator_id.eq.${user.id}`,
      `assignee_id.eq.${user.id}`,
      `queue_owner_id.eq.${user.id}`
    ];
    const { data: subordinates } = await supabaseAdmin
      .from('user_master')
      .select('id')
      .eq('manager_id', user.id)
      .eq('is_deleted', false);

    if (subordinates && subordinates.length > 0) {
      const subIds = subordinates.map(s => s.id).join(',');
      explicitOrFilters.push(`creator_id.in.(${subIds})`);
      explicitOrFilters.push(`assignee_id.in.(${subIds})`);
      explicitOrFilters.push(`queue_owner_id.in.(${subIds})`);
    }

    baseQuery = baseQuery.or(explicitOrFilters.join(','));
  }

  const { data: tickets, count: totalCount, error } = await baseQuery.limit(100);

  if (error || !tickets) return null;

  const now = Date.now();

  let openTickets = 0;
  let resolvedTickets = 0;
  let breachedSla = 0;

  const workloadMap: Record<string, number> = {};
  const volumeMap: Record<string, number> = {};

  tickets.forEach(t => {
    const sm = t.status_master as any;
    const isResolved = sm?.is_closed === true || sm?.is_terminal === true || sm?.status_name?.toLowerCase().includes("resolv") || sm?.status_name?.toLowerCase().includes("clos");

    if (isResolved) {
      resolvedTickets++;
    } else {
      openTickets++;
      if (t.due_date && isOverdue(t.due_date, isResolved)) {
        breachedSla++;
      }
    }

    if (!isResolved) {
      const assigneeName = (t.assignee as any)?.full_name || "Unassigned";
      workloadMap[assigneeName] = (workloadMap[assigneeName] || 0) + 1;
    }

    const dateStr = toISTDateString(t.created_at) || todayIST();
    volumeMap[dateStr] = (volumeMap[dateStr] || 0) + 1;
  });

  const workloadData = Object.entries(workloadMap)
    .map(([name, count]) => ({ name, tickets: count }))
    .sort((a, b) => b.tickets - a.tickets)
    .slice(0, 5);

  const volumeData = Object.entries(volumeMap)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-7)
    .map(([date, count]) => ({ date, count }));

  return {
    totalTickets: totalCount ?? tickets.length,
    openTickets,
    resolvedTickets,
    breachedSla,
    workloadData,
    volumeData
  };
}

/**
 * Links a ticket to another ticket
 */
export async function linkTicket(sourceId: string, targetCode: string, relationType: 'DUPLICATE' | 'RELATED' | 'BLOCKS' | 'BLOCKED_BY') {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) throw new Error("Unauthenticated.");

  const { hasAnyPermission, canAccessTicket, isSuperAdmin } = await import('@/lib/permissions');
  const superUser = await isSuperAdmin(user.id);
  if (!superUser) {
    const [canAccess, canMutate] = await Promise.all([
      canAccessTicket(user.id, sourceId),
      hasAnyPermission(user.id, ['TICKETS_UPDATE', 'TICKETS_MANAGE', 'TICKETS_EDIT']),
    ]);
    if (!canAccess || !canMutate) {
      throw new Error("Forbidden: You do not have permission to link this ticket.");
    }
  }

  // Find target ticket by code
  const { data: targetTicket, error: targetError } = await supabase
    .from('tickets')
    .select('id')
    .eq('code', targetCode)
    .single();

  if (targetError || !targetTicket) {
    throw new Error(`Could not find ticket with ID ${targetCode}`);
  }

  if (targetTicket.id === sourceId) {
    throw new Error("Cannot link a ticket to itself");
  }

  // Insert relation
  const { error: insertError } = await supabase.from('ticket_relations').insert({
    source_ticket_id: sourceId,
    target_ticket_id: targetTicket.id,
    relation_type: relationType,
    created_by: user.id
  });

  if (insertError) {
    // Possibly a unique constraint error if we had one, but we don't, still check for errors
    console.error("Error linking tickets:", insertError);
    throw new Error("Failed to link tickets");
  }

  revalidatePath(`/tickets/${sourceId}`);
  return { success: true };
}

/**
 * Searches tickets for linking (Autocomplete)
 */
export async function searchTickets(query: string) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const safeQuery = query?.trim() || "";

  let queryBuilder = supabase
    .from('tickets')
    .select('id, code, title, created_at')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(10);

  if (safeQuery.length > 0) {
    queryBuilder = queryBuilder.or(`code.ilike.%${safeQuery}%,title.ilike.%${safeQuery}%`);
  }

  const { data, error } = await queryBuilder;

  if (error) {
    console.error("Error searching tickets:", error);
    return [];
  }
  return data || [];
}

/**
 * Fetches relations for a ticket
 */
export async function fetchTicketRelations(ticketId: string) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { data, error } = await supabase
    .from('ticket_relations')
    .select(`
      id, relation_type, created_at,
      target_ticket:tickets!ticket_relations_target_ticket_id_fkey(id, code, title, status_id)
    `)
    .eq('source_ticket_id', ticketId);

  if (error) {
    console.error("Error fetching ticket relations:", error);
    return [];
  }
  return data || [];
}

/**
 * Fetches available canned responses (macros) for a department
 */
export async function fetchTicketMacros(departmentId?: string) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user, error: authError } = await getCachedUser();
  if (authError || !user) throw new Error("Unauthenticated.");

  let query = supabase.from('ticket_macros').select('id, title, content').eq('is_deleted', false);

  if (departmentId) {
    query = query.or(`department_id.eq.${departmentId},department_id.is.null`);
  } else {
    query = query.is('department_id', null);
  }

  const { data, error } = await query;
  if (error) {
    console.error("Error fetching macros:", error);
    return [];
  }
  return data || [];
}

/**
 * Fetches a single ticket directly by ID or Code.
 */
export async function fetchSingleTicketDetails(ticketId: string) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthenticated.");

  const { supabaseAdmin } = await import('@/lib/supabase/service_role');

  const { data, error } = await supabaseAdmin
    .from('tickets')
    .select(`
      *,
      creator:user_master!fk_tickets_creator(full_name, profile_photo),
      assignee:user_master!fk_tickets_assignee(full_name, profile_photo),
      department:departments(name),
      priority:priority_master(priority_name, priority_color),
      status:status_master(status_name, status_color, is_terminal)
    `)
    .eq('is_deleted', false)
    // Links can carry the ticket id or its code (e.g. INC-502067888). Comparing a code with the
    // uuid id column makes Postgres reject the whole query, so match on one column only.
    .eq(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticketId) ? 'id' : 'code', ticketId)
    .single();

  if (error || !data) {
    return null;
  }

  // Permission check
  const { hasPermission } = await import('@/lib/permissions');
  const canViewAll = (await hasPermission(user.id, 'SUPER_ADMIN')) || (await hasPermission(user.id, 'TICKETS_MANAGE'));

  if (!canViewAll) {
    let allowed = data.creator_id === user.id || data.assignee_id === user.id || data.queue_owner_id === user.id;
    if (!allowed) {
      const { data: subordinates } = await supabaseAdmin
        .from('user_master')
        .select('id')
        .eq('manager_id', user.id)
        .eq('is_deleted', false);
      if (subordinates) {
        const subIds = subordinates.map(s => s.id);
        if (subIds.includes(data.creator_id) || subIds.includes(data.assignee_id) || subIds.includes(data.queue_owner_id)) {
          allowed = true;
        }
      }
    }
    if (!allowed) return null;
  }

  if ((data as any).last_extended_by) {
    const { data: extActor } = await supabaseAdmin
      .from('user_master')
      .select('full_name')
      .eq('id', (data as any).last_extended_by)
      .maybeSingle();
    if (extActor?.full_name) {
      (data as any).last_extended_by_name = extActor.full_name;
    }
  }

  return data;
}

/**
 * Extends a ticket's due date while preserving original_start_date / original_end_date,
 * locking extended_start_date = today (IST), resetting active ticket_sla_trackers breach flags,
 * and writing DATE_EXTENDED logs across ticket_activity_stream, ticket_audit_logs, and activity_events.
 */
export async function extendTicketDueDate({
  ticketId,
  extendedEndDate,
  reason,
}: {
  ticketId: string;
  extendedEndDate: string;
  reason?: string;
}): Promise<{
  success: boolean;
  ticket?: any;
  pendingApproval?: boolean;
  tier?: "TL" | "MANAGER";
  approverName?: string;
  request?: any;
  error?: string;
}> {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);
    const { user, error: authError } = await getCachedUser();
    if (authError || !user) {
      return { success: false, error: "Unauthenticated. Please log in first." };
    }

    const { supabaseAdmin } = await import('@/lib/supabase/service_role');
    const { data: existingTicket, error: fetchErr } = await supabaseAdmin
      .from("tickets")
      .select(`
        id, code, title, department_id, creator_id, assignee_id, queue_owner_id,
        created_at, due_date,
        original_start_date, original_end_date,
        extended_start_date, extended_end_date,
        extended_days, extension_count,
        status:status_master(is_closed, is_terminal, status_code)
      `)
      .eq("id", ticketId)
      .eq("is_deleted", false)
      .maybeSingle();

    if (fetchErr || !existingTicket) {
      return { success: false, error: "Ticket not found or already deleted." };
    }

    const isSuperAdmin = await hasPermission(user.id, "SUPER_ADMIN");
    const hasUpdatePerm =
      (await hasPermission(user.id, "TICKETS_MANAGE")) ||
      (await hasPermission(user.id, "TICKETS_UPDATE")) ||
      (await hasPermission(user.id, "TICKETS_EDIT"));
    const isOwnerOrAssignee =
      existingTicket.creator_id === user.id ||
      existingTicket.assignee_id === user.id ||
      existingTicket.queue_owner_id === user.id;

    if (!isSuperAdmin && !hasUpdatePerm && !isOwnerOrAssignee) {
      return { success: false, error: "You don't have permission to extend this ticket's due date." };
    }

    const stObj = Array.isArray((existingTicket as any).status)
      ? (existingTicket as any).status[0]
      : (existingTicket as any).status;
    if (stObj?.is_closed || stObj?.is_terminal || stObj?.status_code === "ST_RESOLVED" || stObj?.status_code === "ST_CLOSED") {
      return { success: false, error: "Cannot extend due date on a resolved or closed ticket." };
    }

    const todayStr = todayIST();
    const prevDueStr = toISTDateString(existingTicket.due_date);
    const computed = computeDateExtensionPayload({
      todayStr,
      newExtendedEndDate: extendedEndDate,
      currentStartDate: existingTicket.created_at,
      currentEndDate: existingTicket.due_date,
      existingOriginalStart: existingTicket.original_start_date,
      existingOriginalEnd: existingTicket.original_end_date,
      existingExtensionCount: existingTicket.extension_count,
    });
    if ("error" in computed && computed.error) {
      return { success: false, error: computed.error };
    }
    const ext = computed as Exclude<typeof computed, { error: string }>;

    const { data: actorPreRow } = await supabaseAdmin
      .from("user_master")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();
    const preActorName = actorPreRow?.full_name || user.email || "System User";

    const { maybeRouteExtensionForApproval } = await import("@/lib/tasks/extension-routing");
    const routeRes = await maybeRouteExtensionForApproval({
      entityType: "TICKET",
      entityId: ticketId,
      entityCode: existingTicket.code || "",
      entityTitle: existingTicket.title || "Ticket",
      userId: user.id,
      isSuperAdmin: isSuperAdmin || (await hasPermission(user.id, "TICKETS_MANAGE")),
      workspaceId: null,
      departmentId: (existingTicket as any).department_id || null,
      currentEndDate: prevDueStr,
      originalEndDate: ext.original_end_date,
      requestedEndDate: ext.extended_end_date,
      addedDays: ext.added_days,
      reason,
      actorName: preActorName,
    });
    if (routeRes.handled) {
      if ("error" in routeRes) return { success: false, error: routeRes.error };
      return {
        success: true,
        pendingApproval: true,
        tier: routeRes.tier,
        approverName: routeRes.approverName,
        request: routeRes.request,
      };
    }

    const newDueTs = toISTNoonTimestamp(ext.extended_end_date);
    const nowIso = new Date().toISOString();
    const cleanReason = reason?.trim() || null;

    const { data: updated, error: updErr } = await supabaseAdmin
      .from("tickets")
      .update({
        due_date: newDueTs,
        original_start_date: ext.original_start_date,
        original_end_date: ext.original_end_date,
        extended_start_date: ext.extended_start_date,
        extended_end_date: ext.extended_end_date,
        extended_days: ext.extended_days,
        extension_count: ext.extension_count,
        last_extended_at: nowIso,
        last_extended_by: user.id,
        updated_at: nowIso,
      })
      .eq("id", ticketId)
      .select("*")
      .single();

    if (updErr || !updated) {
      return { success: false, error: `Failed to extend due date: ${updErr?.message || "Unknown error"}` };
    }

    try {
      await supabaseAdmin
        .from("ticket_sla_trackers")
        .update({
          resolution_breached: false,
          escalation_triggered: false,
          updated_at: nowIso,
        })
        .eq("ticket_id", ticketId);
    } catch (slaErr) {
      console.error("[extendTicketDueDate] Non-fatal SLA tracker reset error:", slaErr);
    }

    const { data: actorInfo } = await supabaseAdmin
      .from("user_master")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();
    const actorDisplayName = actorInfo?.full_name || user.email || "System User";

    const fmtDisp = (d: string | null | undefined) => {
      if (!d) return "None";
      const parsed = new Date(d.length === 10 ? `${d}T12:00:00+05:30` : d);
      if (Number.isNaN(parsed.getTime())) return String(d);
      return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
    };

    const prevDisp = fmtDisp(prevDueStr || ext.original_end_date);
    const newDisp = fmtDisp(ext.extended_end_date);
    const origDisp = fmtDisp(ext.original_end_date);
    const diffs = [
      {
        field: "Due Date",
        field_key: "due_date",
        old_value: prevDisp,
        new_value: `${newDisp} (+${ext.extended_days}d vs original ${origDisp})`,
      },
    ];
    const actionSummary = `Due Date extended: ${prevDisp} → ${newDisp} (+${ext.extended_days} days vs original ${origDisp})`;
    const auditBefore = {
      diffs,
      actor_name: actorDisplayName,
      ticket_code: existingTicket.code,
      previous_due_date: prevDueStr || ext.original_end_date,
      original_start_date: ext.original_start_date,
      original_end_date: ext.original_end_date,
    };
    const auditAfter = {
      diffs,
      actor_name: actorDisplayName,
      ticket_code: existingTicket.code,
      extended_start_date: ext.extended_start_date,
      extended_end_date: ext.extended_end_date,
      extended_days: ext.extended_days,
      added_days: ext.added_days,
      extension_count: ext.extension_count,
      remark: cleanReason,
    };

    await Promise.all([
      supabaseAdmin.from("ticket_activity_stream").insert([{
        ticket_id: ticketId,
        actor: user.id,
        action: actionSummary,
        event_type: "DATE_EXTENDED",
        before_values: auditBefore,
        after_values: auditAfter,
        created_at: nowIso,
      }]),
      supabaseAdmin.from("ticket_audit_logs").insert([{
        ticket_id: ticketId,
        actor_id: user.id,
        operation: "DATE_EXTENDED",
        before_values: auditBefore,
        after_values: auditAfter,
        created_at: nowIso,
      }]),
      supabaseAdmin.from("activity_events").insert([{
        module_type: "TICKET",
        record_id: ticketId,
        event_type: "DATE_EXTENDED",
        old_value: auditBefore,
        new_value: auditAfter,
        performed_by: user.id,
        performed_at: nowIso,
      }]),
    ]).catch((auditErr) => {
      console.error("[extendTicketDueDate] Non-fatal audit write error:", auditErr);
    });

    revalidatePath("/tickets");
    revalidatePath(`/tickets/${ticketId}`);
    revalidatePath("/tickets/reports");
    revalidatePath("/sla");

    return {
      success: true,
      ticket: {
        ...updated,
        last_extended_by_name: actorDisplayName,
      },
    };
  } catch (err: any) {
    console.error("[extendTicketDueDate] Error:", err);
    return { success: false, error: err?.message || "Failed to extend due date." };
  }
}

export async function deleteTicket(ticketId: string, reason?: string) {
  let userId: string | null = null;
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);
    const { user, error: authError } = await getCachedUser();
    if (!authError && user) {
      userId = user.id;
    }
  } catch {
    // Called outside request scope (e.g. test runner)
  }

  if (!userId) {
    return { error: "Unauthenticated. Please log in first." };
  }

  const { hasPermission } = await import('@/lib/permissions');
  const isSuperAdmin = await hasPermission(userId, "SUPER_ADMIN");
  const canDeletePerm = await hasPermission(userId, "TICKETS_DELETE");

  const { supabaseAdmin } = await import('@/lib/supabase/service_role');
  const { data: ticket } = await supabaseAdmin
    .from('tickets')
    .select('id, creator_id, assignee_id, queue_owner_id')
    .eq('id', ticketId)
    .single();

  if (!ticket) return { error: "Ticket not found." };

  const isOwner = ticket.creator_id === userId || ticket.queue_owner_id === userId;
  if (!isSuperAdmin && !canDeletePerm && !isOwner) {
    return { error: "Unauthorized: Only Super Admins, ticket owners, or users with TICKETS_DELETE permission can delete tickets." };
  }

  const { LifecycleManager } = await import('@/lib/services/LifecycleManager');
  const { success, batchId, error: lmError } = await LifecycleManager.moveToTrash('TICKET', ticketId, userId, reason || "User requested ticket deletion");
  if (!success) return { error: lmError || "Failed to delete ticket." };

  revalidatePath('/tickets');
  return { success: true, batchId };
}

/**
 * Scope masters (IT Infrastructure / ERP / Others) for showing a saved ticket or
 * requirement in the intake form it was raised with.
 */
export async function fetchTicketScopes() {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) return [];
  const { supabaseAdmin } = await import('@/lib/supabase/service_role');
  const { data } = await supabaseAdmin.from("ticket_scopes").select("*");
  return JSON.parse(JSON.stringify(data || []));
}

/**
 * Transfers/converts an already-raised ticket into a Requirement.
 * Reuses ticket_requirements link table and sets ticket status to CONVERTED_TO_REQ when configured.
 */
export async function convertTicketToRequirement(ticketId: string): Promise<{
  success: boolean;
  alreadyConverted?: boolean;
  requirement?: { id: string; code: string };
  error?: string;
}> {
  try {
    const { user, error: authErr } = await getCachedUser();
    if (authErr || !user) return { success: false, error: "Unauthorized" };

    const { supabaseAdmin } = await import('@/lib/supabase/service_role');
    const { hasPermission } = await import('@/lib/permissions');

    const { data: ticket, error: tErr } = await supabaseAdmin
      .from('tickets')
      .select('id, code, title, description, scope_type, department_id, priority_id, status_id, creator_id, assignee_id, queue_owner_id, software_system_id, module_id, sub_module_id, category_id, sub_category_id, custom_fields')
      .eq('id', ticketId)
      .eq('is_deleted', false)
      .maybeSingle();

    if (tErr || !ticket) return { success: false, error: "Ticket not found." };

    const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
    const canManage = isSuper || (await hasPermission(user.id, "TICKETS_MANAGE")) || (await hasPermission(user.id, "TICKETS_EDIT"));
    const isOwner = ticket.creator_id === user.id || ticket.assignee_id === user.id || ticket.queue_owner_id === user.id;
    if (!canManage && !isOwner) {
      return { success: false, error: "Forbidden: You do not have permission to transfer this ticket." };
    }

    const { data: existingLink } = await supabaseAdmin
      .from('ticket_requirements')
      .select('requirement_id, requirement:requirements(id, code)')
      .eq('ticket_id', ticket.id)
      .limit(1)
      .maybeSingle();

    if (existingLink?.requirement_id) {
      const reqObj = Array.isArray(existingLink.requirement) ? existingLink.requirement[0] : existingLink.requirement;
      return {
        success: true,
        alreadyConverted: true,
        requirement: {
          id: existingLink.requirement_id,
          code: (reqObj as any)?.code || existingLink.requirement_id,
        },
      };
    }

    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const searchPrefix = `REQ-${yyyy}-${mm}-`;
    const { data: latestReqs } = await supabaseAdmin
      .from('requirements')
      .select('code')
      .ilike('code', `${searchPrefix}%`)
      .order('code', { ascending: false })
      .limit(1);

    let nextNum = 1;
    if (latestReqs?.[0]?.code) {
      const tail = parseInt(String(latestReqs[0].code).split('-')[3] || '0', 10);
      if (!isNaN(tail)) nextNum = tail + 1;
    }
    const reqCode = `${searchPrefix}${nextNum.toString().padStart(6, '0')}`;

    const custom = (ticket.custom_fields || {}) as Record<string, any>;
    const { data: req, error: reqErr } = await supabaseAdmin
      .from('requirements')
      .insert({
        code: reqCode,
        title: ticket.title || 'New Requirement',
        objective: ticket.description || custom.business_reason || ticket.title || '',
        functional_scope: custom.requirement_description || ticket.description || '',
        requirement_reason: custom.business_reason || `Transferred from Ticket ${ticket.code}`,
        requirement_details: custom.requirement_description || ticket.description || '',
        approval_status: 'Draft',
        status_id: ticket.status_id,
        creator_id: ticket.creator_id || user.id,
        requester_id: ticket.creator_id || user.id,
        department_id: ticket.department_id,
        scope: ticket.scope_type,
        priority_id: ticket.priority_id,
        software_system_id: ticket.software_system_id,
        module_id: ticket.module_id,
        sub_module_id: ticket.sub_module_id,
        category_id: ticket.category_id,
        sub_category_id: ticket.sub_category_id,
      })
      .select('id, code')
      .single();

    if (reqErr || !req) {
      return { success: false, error: `Failed to create requirement: ${reqErr?.message || 'Unknown error'}` };
    }

    await supabaseAdmin.from('ticket_requirements').insert({
      ticket_id: ticket.id,
      requirement_id: req.id,
      linked_by: user.id,
    });

    const { data: convertedState } = await supabaseAdmin
      .from('status_master')
      .select('id')
      .eq('status_code', 'CONVERTED_TO_REQ')
      .limit(1)
      .maybeSingle();

    if (convertedState?.id) {
      await supabaseAdmin
        .from('tickets')
        .update({ status_id: convertedState.id, updated_at: now.toISOString() })
        .eq('id', ticket.id);
    }

    const { data: actorRow } = await supabaseAdmin
      .from('user_master')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle();
    const actorName = actorRow?.full_name || user.email || 'Team Member';

    await supabaseAdmin.from('ticket_activity_stream').insert({
      ticket_id: ticket.id,
      actor: user.id,
      event_type: 'TRANSFER',
      action: `transferred this ticket to Requirement ${req.code}`,
      after_values: { requirement_id: req.id, requirement_code: req.code, actor_name: actorName },
    });

    try {
      revalidatePath('/tickets');
      revalidatePath(`/tickets/${ticket.id}`);
      revalidatePath('/requirements');
    } catch {
      // ignore outside request context
    }

    return { success: true, requirement: { id: req.id, code: req.code } };
  } catch (err: any) {
    console.error("[convertTicketToRequirement] Error:", err);
    return { success: false, error: err?.message || "Failed to transfer ticket to requirement." };
  }
}
