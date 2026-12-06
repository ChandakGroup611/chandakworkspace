"use server";

import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { cookies } from "next/headers";

/**
 * Enterprise Notification & Webhook Engine
 */

export async function fetchUnreadNotifications() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase
    .from("task_notifications")
    .select("*")
    .eq("user_id", userData.user.id)
    .eq("is_read", false)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("Error fetching notifications:", error);
    return [];
  }
  return data || [];
}

export async function markNotificationAsRead(notificationId: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { error } = await supabase
    .from("task_notifications")
    .update({ is_read: true })
    .eq("id", notificationId);

  if (error) throw new Error("Failed to mark notification as read");
}

export async function deleteNotification(notificationId: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  // Use admin client to bypass RLS, but enforce user_id match for security
  const { error } = await supabaseAdmin
    .from("task_notifications")
    .delete()
    .eq("id", notificationId)
    .eq("user_id", user.id);

  if (error) {
    console.error("Failed to delete notification:", error);
    throw new Error("Failed to delete notification");
  }
}

export async function deleteQueueNotification(notificationId: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  const { data: notif } = await supabaseAdmin.from("notification_queue").select("target_user_id").eq("id", notificationId).single();
  if (!notif) return;

  if (notif.target_user_id !== user.id && notif.target_user_id !== 'GLOBAL_OPS') {
    throw new Error("Unauthorized");
  }

  await supabaseAdmin.from("notification_queue").delete().eq("id", notificationId);
}

export async function clearAllQueueNotifications() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  await supabaseAdmin.from("notification_queue").delete().or(`target_user_id.eq.${user.id},recipient_id.eq.${user.id}`);
  
  // Try to clear GLOBAL_OPS if they are admin, fail silently if not
  try {
     const { data: roleData } = await supabaseAdmin.from("user_master").select("role:roles(code)").eq("id", user.id).single();
     const rCode = (roleData as any)?.role?.code || (Array.isArray((roleData as any)?.role) ? (roleData as any)?.role[0]?.code : null);
     if (rCode === 'SUPER_ADMIN') {
        await supabaseAdmin.from("notification_queue").delete().eq("target_user_id", 'GLOBAL_OPS');
     }
  } catch (e) {}
}

// Nodemailer will be dynamically imported in dispatchNotification

import { fetchSpecificEventConfig, fetchSystemEmailConfig } from "./email-config";

export async function dispatchNotification(
  userId: string, 
  title: string, 
  message: string, 
  link?: string,
  moduleCode?: string,
  eventCode?: string,
  customPayload?: Record<string, any>
) {
  
  // 0. Fail-Fast Trigger Interceptor
  let isEmailEnabled = true;
  let isInAppEnabled = true;
  
  if (moduleCode && eventCode) {
    const config = await fetchSpecificEventConfig(moduleCode, eventCode);
    if (config) {
      isEmailEnabled = config.is_email_enabled !== false;
      isInAppEnabled = config.is_inapp_enabled !== false;
    }
  }

  if (customPayload?._disableEmail) {
    isEmailEnabled = false;
  }
    
    // If both are disabled, abort immediately to save resources
    if (!isEmailEnabled && !isInAppEnabled) {
      console.log(`[Notification Engine] Trigger aborted for ${moduleCode}:${eventCode} - both channels disabled.`);
      return;
    }

  const isMessenger = moduleCode === "CHANDAK_MESSENGER" || Boolean(link?.includes("#messenger:"));
  const rawLinkSegment = link
    ? (link.includes("task=")
        ? link.split("task=")[1]
        : link.includes("id=")
          ? link.split("id=")[1]
          : link.split("/").pop()) || "SYS"
    : "SYS";
  const extractedEntityId = isMessenger
    ? (customPayload?.entity_code || "CHAT")
    : rawLinkSegment;

  // 1. Insert into DB (In-App Queue)
  let notif: any = null;
  if (isInAppEnabled) {
    const sixtySecondsAgo = new Date(Date.now() - 60000).toISOString();
    const { data: recentExisting } = await supabaseAdmin
      .from("task_notifications")
      .select("id")
      .eq("user_id", userId)
      .eq("title", title)
      .gte("created_at", sixtySecondsAgo)
      .limit(1);

    if (!recentExisting || recentExisting.length === 0) {
      const { data: insertedNotif, error: notifError } = await supabaseAdmin.from("task_notifications").insert([{
        user_id: userId,
        title,
        message,
        link,
        is_read: false
      }]).select().single();
      if (notifError) console.error("Error inserting task_notification:", notifError);
      notif = insertedNotif;

      // Also insert into global notification queue for realtime stream consumers
      try {
        const isWorkspace = !isMessenger && link?.includes('workspaces') && !link?.includes('task=');
        const isTicket = !isMessenger && link?.includes('tickets');
        const isDesign = !isMessenger && (moduleCode === 'DESIGN_TRACKING' || link?.startsWith('/design'));
        const entityType = isMessenger ? 'messenger' : (isWorkspace ? 'workspace' : (isTicket ? 'ticket' : (isDesign ? 'design' : 'task')));
        const moduleType = isMessenger ? 'messenger' : (isWorkspace ? 'workspaces' : (isTicket ? 'tickets' : (isDesign ? 'designs' : 'tasks')));

        await supabaseAdmin.from('notification_queue').insert([{
          target_user_id: userId,
          recipient_id: userId,
          entity_type: entityType,
          entity_id: extractedEntityId,
          module: moduleType,
          action_type: eventCode?.toLowerCase() || 'notification',
          actor: customPayload?.actor_name || 'System',
          redirect_url: link || null,
          priority_level: eventCode === 'CRITICAL' ? 'CRITICAL' : 'MEDIUM',
          is_read: false,
          payload: { 
            id: notif?.id || null,
            title,
            message,
            entity_code: customPayload?.entity_code || null,
          }
        }]);
      } catch (e) {
        console.error('Failed to insert into notification_queue', e);
      }
    }
  }

  // 2. Email Delivery Phase
  if (isEmailEnabled) {
    // Fetch User Email
    const { data: user } = await supabaseAdmin.from("user_master").select("email, full_name").eq("id", userId).single();
    if (!user?.email) return;

    // Build absolute URL for emails from configured tenant site URL
    const { getTenantConfig } = await import('@/lib/config/tenant');
    const tenantConfig = await getTenantConfig();
    const baseUrl = tenantConfig.siteUrl;
    
    const { createDirectActivityUrl, transformEmailContentLinks } = await import('@/lib/auth/direct-access');
    const directLink = link ? createDirectActivityUrl(userId, user.email, link, baseUrl) : '';

    // Insert into corporate email_queue table
    try {
      const { buildEmailCardHtml, inferActionText } = await import('@/lib/email/email-renderer');
      let finalSubject = title;
      let finalBody = '';

      if (moduleCode && eventCode) {
        const { data: template } = await supabaseAdmin
          .from("email_templates")
          .select("subject, html_body")
          .ilike("module", moduleCode)
          .ilike("event", eventCode)
          .eq("is_active", true)
          .single();

        if (template) {
          const payload = { title, message, link: directLink, recipient_name: user.full_name || user.email, ...(customPayload || {}) };
          const hydrate = (text: string) => {
            if (!text) return text;
            let hydrated = text;
            const matches = hydrated.match(/{{(.*?)}}/g);
            if (matches) {
              matches.forEach(match => {
                const key = match.replace(/[{}]/g, "").trim();
                const value = payload[key as keyof typeof payload] !== undefined && payload[key as keyof typeof payload] !== null ? payload[key as keyof typeof payload] : "";
                hydrated = hydrated.replace(match, String(value));
              });
            }
            return hydrated;
          };

          if (template.subject) finalSubject = hydrate(template.subject);
          if (template.html_body) finalBody = hydrate(template.html_body);
        }
      }

      // If no custom template or template has no html_body, dynamically build rich HTML card
      if (!finalBody) {
        const cardDetails = { ...(customPayload || {}) };
        delete cardDetails._disableEmail;
        delete cardDetails._disableInApp;

        finalBody = buildEmailCardHtml({
          title,
          description: message,
          details: Object.keys(cardDetails).length > 0 ? cardDetails : undefined,
          actionUrl: directLink || undefined,
          actionText: inferActionText(title, directLink)
        });
      }

      // Transform any remaining site links to direct access links for this recipient
      finalBody = transformEmailContentLinks(finalBody, userId, user.email, baseUrl);

      // 60-second Anti-Spam / Rapid Coalescing Gate:
      const targetEntityId = String(customPayload?.task_id || customPayload?.entity_id || extractedEntityId || '');
      const sixtySecondsAgo = new Date(Date.now() - 60000).toISOString();
      const { data: recentQueued } = await supabaseAdmin
        .from('email_queue')
        .select('subject, body_template')
        .eq('recipient_email', user.email)
        .gte('created_at', sixtySecondsAgo);

      const isDuplicate = recentQueued && recentQueued.some(q => {
        if (targetEntityId && targetEntityId !== 'SYS' && q.body_template?.includes(targetEntityId)) return true;
        if (finalSubject && q.subject?.includes(finalSubject)) return true;
        return false;
      });

      if (isDuplicate) {
        console.log(`[dispatchNotification] Coalesced duplicate email for ${user.email} on entity ${targetEntityId} within 60s window.`);
        return;
      }

      if (targetEntityId && targetEntityId !== 'SYS') {
        finalBody += `\n<!-- entity_id:${targetEntityId} -->`;
      }

      await supabaseAdmin.from('email_queue').insert([{
        recipient_email: user.email,
        subject: finalSubject,
        body_template: finalBody,
        is_sent: false
      }]);
      
      // Async trigger the queue processor in the background
      import('./email-queue').then(module => {
        module.processEmailQueueAsync().catch((e) => console.error("Instant cron trigger failed:", e));
      });
      
    } catch (e) {
      console.error('Failed to insert into email_queue', e);
    }
  }
}

export async function handleMentions(
  entityId: string,
  messageId: string,
  mentionedUserIds: string[] = [],
  isAll: boolean = false,
  _senderId?: string,
  entityType: 'task' | 'ticket' = 'task'
) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) throw new Error("Unauthorized");

  const { canAccessTask, canAccessTicket } = await import("@/lib/permissions");
  const allowed =
    entityType === 'ticket'
      ? await canAccessTicket(authUser.id, entityId)
      : await canAccessTask(authUser.id, entityId);
  if (!allowed) throw new Error("Forbidden");

  const senderId = authUser.id;
  let targetUserIds = new Set<string>(mentionedUserIds);
  let workspaceId: string | null = null;
  let entityLabel = entityType === 'ticket' ? 'Ticket' : 'Task';

  if (entityType === 'ticket') {
    const { data: ticket } = await supabaseAdmin.from("tickets").select("id, code, title, department_id").eq("id", entityId).single();
    if (ticket) {
      entityLabel = ticket.code ? `Ticket #${ticket.code}` : (ticket.title || 'Ticket');
      if (isAll && ticket.department_id) {
        const { data: deptUsers } = await supabaseAdmin.from("user_master").select("id").eq("department_id", ticket.department_id).eq("is_active", true);
        deptUsers?.forEach(u => targetUserIds.add(u.id));
      }
    }
  } else {
    const { data: task } = await supabaseAdmin.from("tasks").select("workspace_id, subject").eq("id", entityId).single();
    if (task) {
      workspaceId = task.workspace_id;
      entityLabel = task.subject || 'Task';
    }
  }

  if (isAll && workspaceId) {
    const { data: members } = await supabaseAdmin.from("workspace_members").select("user_id").eq("workspace_id", workspaceId);
    if (members) {
      members.forEach(m => targetUserIds.add(m.user_id));
    }
  }

  // Remove the sender from the notification list so they don't notify themselves
  if (senderId) {
    targetUserIds.delete(senderId);
  }

  const matchedUserIds = Array.from(targetUserIds);
  if (matchedUserIds.length === 0) return;

  // Insert mentions into DB for tracking
  if (entityType === 'task') {
    const mentionsToInsert = matchedUserIds.map(uid => ({
      message_id: messageId,
      mentioned_user_id: uid
    }));
    try {
      await supabaseAdmin.from("task_mentions").insert(mentionsToInsert);
    } catch (e) {
      console.warn("task_mentions insert notice:", e);
    }
  }

  // Fetch sender name for better notification
  const { data: sender } = await supabaseAdmin.from("user_master").select("full_name").eq("id", senderId).single();
  const senderName = sender?.full_name || "A team member";

  const notifTitle = isAll 
    ? `Announcement in ${entityLabel} from ${senderName}` 
    : `Mentioned in ${entityLabel} by ${senderName}`;
  const notifMessage = isAll 
    ? `${senderName} mentioned @All in ${entityLabel.toLowerCase()} chat.`
    : `${senderName} mentioned you in ${entityLabel.toLowerCase()} chat.`;

  const link = entityType === 'ticket' ? `/tickets?id=${entityId}` : `/tasks/${entityId}`;

  // Trigger Notifications for each mention
  for (const uid of matchedUserIds) {
    await dispatchNotification(
      uid,
      notifTitle,
      notifMessage,
      link,
      entityType === 'ticket' ? 'TICKETS' : 'TASKS',
      'MENTION',
      {
        [entityType === 'ticket' ? 'ticket_title' : 'task_name']: entityLabel,
        'Mentioned By': senderName,
        'Type': isAll ? 'Announcement (@All)' : 'Direct Mention'
      }
    );
  }
}

export async function markMentionsReadForTask(taskId: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return;

  // Fetch message ids for the task
  const { data: msgs } = await supabase.from('task_chat_messages').select('id').eq('task_id', taskId);
  const msgIds = (msgs || []).map((m: any) => m.id);
  if (msgIds.length === 0) return;

  // Mark mentions for this user and those messages as read
  const { error } = await supabase.from('task_mentions').update({ is_read: true }).eq('mentioned_user_id', userId).in('message_id', msgIds);
  if (error) console.error('Failed to mark mentions read', error);
}
