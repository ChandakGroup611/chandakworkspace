"use server";

import { createClient as createServerClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { assertFileSecurity, resolveMimeFromExtension } from "@/lib/security/file-guard";

/**
 * Validates file security parameters
 */
function validateFileSecurity(fileName: string, mimeType: string, fileSize: number) {
  assertFileSecurity(fileName, fileSize);
}

/**
 * Prepares an upload request, registers in DB, and returns a signed upload URL
 */
export async function initializeAttachmentUpload(payload: {
  module_type: 'ticket' | 'chat' | 'resolution' | 'requirement' | 'task';
  record_id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
}) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Unauthenticated.");

  const { canAccessAttachmentTarget } = await import("@/lib/security/attachment-access");
  if (!(await canAccessAttachmentTarget(user.id, payload.module_type, payload.record_id))) {
    throw new Error("Forbidden: You do not have permission to upload attachments to this record.");
  }

  const sanitizedMime = resolveMimeFromExtension(payload.file_name, payload.mime_type);
  validateFileSecurity(payload.file_name, sanitizedMime, payload.file_size);

  const bucketName = payload.module_type === 'chat' ? 'chat-attachments' 
                   : payload.module_type === 'resolution' ? 'resolution-files' 
                   : payload.module_type === 'requirement' ? 'requirement-files'
                   : 'ticket-attachments';

  // Generate unique storage path
  const cleanName = payload.file_name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${payload.record_id}/${Date.now()}_${cleanName}`;

  // Insert DB record using Service Role to ensure it succeeds safely
  const { data: attachmentRecord, error: dbError } = await supabaseAdmin
    .from('attachments')
    .insert({
      module_type: payload.module_type,
      record_id: payload.record_id,
      file_name: storagePath,
      original_file_name: payload.file_name,
      mime_type: sanitizedMime,
      file_size: payload.file_size,
      storage_path: storagePath,
      uploaded_by: user.id
    })
    .select()
    .single();

  if (dbError) {
    console.error("DB Error initializing attachment:", dbError);
    throw new Error(`Failed to register attachment: ${dbError.message}`);
  }

  // Generate signed upload URL using Service Role
  const { data: signedUploadUrl, error: storageError } = await supabaseAdmin
    .storage
    .from(bucketName)
    .createSignedUploadUrl(storagePath);

  if (storageError) {
    console.error("Storage Error generating upload URL:", storageError);
    await supabaseAdmin.from('attachments').delete().eq('id', attachmentRecord.id);
    throw new Error(`Failed to generate upload URL: ${storageError.message}`);
  }

  return {
    attachment_id: attachmentRecord.id,
    signed_url: signedUploadUrl.signedUrl,
    token: signedUploadUrl.token,
    path: storagePath
  };
}

/**
 * Generates a signed download URL for an existing attachment
 */
export async function getAttachmentDownloadUrl(attachmentId: string, forceDownload: boolean = false) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Unauthenticated.");

  const { data: attachment, error: fetchError } = await supabaseAdmin
    .from('attachments')
    .select('*')
    .eq('id', attachmentId)
    .eq('is_deleted', false)
    .single();

  if (fetchError || !attachment) {
    // Check fallback in legacy tables
    const { data: taskAtt } = await supabaseAdmin.from('task_attachments').select('*').eq('id', attachmentId).single();
    if (taskAtt) {
      const { canAccessTask } = await import("@/lib/permissions");
      if (!(await canAccessTask(user.id, taskAtt.task_id))) {
        throw new Error("Forbidden: You do not have access to this attachment.");
      }
      const proxyUrl = forceDownload 
        ? `/api/proxy-attachment/${attachmentId}?download=1` 
        : `/api/proxy-attachment/${attachmentId}`;
      return {
        signedUrl: proxyUrl,
        proxyUrl,
        directSignedUrl: taskAtt.file_url || proxyUrl,
        fileName: taskAtt.file_name,
        mimeType: taskAtt.file_type || resolveMimeFromExtension(taskAtt.file_name)
      };
    }

    const { data: ticketAtt } = await supabaseAdmin.from('ticket_attachments').select('*').eq('id', attachmentId).single();
    if (ticketAtt) {
      const { canAccessTicket } = await import("@/lib/permissions");
      if (!(await canAccessTicket(user.id, ticketAtt.ticket_id))) {
        throw new Error("Forbidden: You do not have access to this attachment.");
      }
      const proxyUrl = forceDownload 
        ? `/api/proxy-attachment/${attachmentId}?download=1` 
        : `/api/proxy-attachment/${attachmentId}`;
      return {
        signedUrl: proxyUrl,
        proxyUrl,
        directSignedUrl: ticketAtt.file_url || proxyUrl,
        fileName: ticketAtt.file_name,
        mimeType: ticketAtt.file_type || resolveMimeFromExtension(ticketAtt.file_name)
      };
    }

    throw new Error("Attachment not found or deleted.");
  }

  const { canAccessAttachmentTarget } = await import("@/lib/security/attachment-access");
  if (!(await canAccessAttachmentTarget(user.id, attachment.module_type, attachment.record_id))) {
    throw new Error("Forbidden: You do not have access to this attachment.");
  }

  const bucketName = attachment.module_type === 'chat' ? 'chat-attachments' 
                   : attachment.module_type === 'resolution' ? 'resolution-files' 
                   : attachment.module_type === 'requirement' ? 'requirement-files'
                   : 'ticket-attachments';

  const options = forceDownload ? { download: attachment.original_file_name || attachment.file_name } : undefined;

  const { data: signedUrl } = await supabaseAdmin
    .storage
    .from(bucketName)
    .createSignedUrl(attachment.storage_path, 60 * 60, options);

  const proxyUrl = forceDownload 
    ? `/api/proxy-attachment/${attachmentId}?download=1` 
    : `/api/proxy-attachment/${attachmentId}`;

  return { 
    signedUrl: proxyUrl,
    proxyUrl,
    directSignedUrl: signedUrl?.signedUrl || proxyUrl,
    fileName: attachment.original_file_name || attachment.file_name,
    mimeType: attachment.mime_type
  };
}

/**
 * Fetches attachments for a given module and record, bypassing RLS and supporting dual IDs (UUID & Code).
 */
export async function fetchAttachments(moduleType: string, recordId: string, _timestamp?: number) {
  if (!recordId) return [];

  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return [];

  const candidateIds = new Set<string>([recordId]);

  try {
    if (moduleType === 'ticket') {
      const { data: t } = await supabaseAdmin
        .from('tickets')
        .select('id, code')
        .or(`id.eq.${recordId},code.eq.${recordId}`)
        .limit(1)
        .maybeSingle();
      if (t && t.id) candidateIds.add(t.id);
    } else if (moduleType === 'requirement') {
      const { data: r } = await supabaseAdmin
        .from('requirements')
        .select('id, code')
        .or(`id.eq.${recordId},code.eq.${recordId}`)
        .limit(1)
        .maybeSingle();
      if (r && r.id) candidateIds.add(r.id);
    } else if (moduleType === 'task') {
      const { data: tk } = await supabaseAdmin
        .from('tasks')
        .select('id, task_code')
        .or(`id.eq.${recordId},task_code.eq.${recordId}`)
        .limit(1)
        .maybeSingle();
      if (tk && tk.id) candidateIds.add(tk.id);
    }
  } catch (e) {
    console.error("[Attachments] Candidate ID resolution:", e);
  }

  // Filter out any non-UUID values from candidateIds to prevent Postgres 22P02 errors
  const isValidUUID = (uuid: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid);
  const candidateArray = Array.from(candidateIds).filter(isValidUUID);
  if (candidateArray.length === 0) return [];

  const { canAccessAttachmentTarget, canModifyAttachmentTarget } = await import("@/lib/security/attachment-access");
  const { hasPermission } = await import("@/lib/permissions");
  const isSuperAdmin = await hasPermission(user.id, "SUPER_ADMIN");
  const accessChecks = await Promise.all(
    candidateArray.map(async (id) => ({
      id,
      allowed: await canAccessAttachmentTarget(user.id, moduleType, id),
      canModifyTarget: isSuperAdmin || (await canModifyAttachmentTarget(user.id, moduleType, id)),
    }))
  );
  const modifyMap = new Map(accessChecks.map((entry) => [entry.id, entry.canModifyTarget]));
  const idsArray = accessChecks.filter((entry) => entry.allowed).map((entry) => entry.id);
  if (idsArray.length === 0) return [];

  const { data: unifiedData } = await supabaseAdmin
    .from('attachments')
    .select('*')
    .eq('module_type', moduleType)
    .in('record_id', idsArray)
    .eq('is_deleted', false)
    .order('uploaded_at', { ascending: false });

  let results: any[] = (unifiedData || []).map((att) => ({
    ...att,
    can_modify: Boolean(isSuperAdmin || att.uploaded_by === user.id || modifyMap.get(att.record_id)),
  }));

  // Module-specific fallback for tickets and tasks
  if (moduleType === 'ticket') {
    const { data: ticketAtts } = await supabaseAdmin
      .from('ticket_attachments')
      .select('*')
      .in('ticket_id', idsArray);
    if (ticketAtts && ticketAtts.length > 0) {
      ticketAtts.forEach(ta => {
        if (!results.some(r => r.id === ta.id || r.original_file_name === ta.file_name || r.file_name === ta.file_name)) {
          results.push({
            id: ta.id,
            module_type: 'ticket',
            record_id: ta.ticket_id,
            file_name: ta.file_name,
            original_file_name: ta.file_name,
            mime_type: resolveMimeFromExtension(ta.file_name),
            file_size: 0,
            storage_path: ta.file_url,
            uploaded_by: ta.uploader_id,
            uploaded_at: ta.created_at,
            can_modify: Boolean(isSuperAdmin || ta.uploader_id === user.id || modifyMap.get(ta.ticket_id)),
          });
        }
      });
    }
  } else if (moduleType === 'task') {
    const { data: taskAtts } = await supabaseAdmin
      .from('task_attachments')
      .select('*')
      .in('task_id', idsArray);
    if (taskAtts && taskAtts.length > 0) {
      taskAtts.forEach(ta => {
        if (!results.some(r => r.id === ta.id || r.original_file_name === ta.file_name || r.file_name === ta.file_name)) {
          results.push({
            id: ta.id,
            module_type: 'task',
            record_id: ta.task_id,
            file_name: ta.file_name,
            original_file_name: ta.file_name,
            mime_type: resolveMimeFromExtension(ta.file_name, ta.file_type),
            file_size: ta.size || 0,
            storage_path: ta.file_url,
            uploaded_by: ta.uploaded_by,
            uploaded_at: ta.created_at,
            can_modify: Boolean(isSuperAdmin || ta.uploaded_by === user.id || modifyMap.get(ta.task_id)),
          });
        }
      });
    }
  }

  return results;
}

/**
 * Renames an uploaded attachment (supports unified `attachments`, legacy `task_attachments`, and `ticket_attachments`).
 */
export async function renameAttachmentAction(attachmentId: string, newFileName: string) {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return { error: "Unauthenticated." };

    const trimmedName = (newFileName || "").trim();
    if (!trimmedName) return { error: "File name is required." };
    assertFileSecurity(trimmedName);

    const { canAccessAttachmentTarget, canModifyAttachmentTarget } = await import("@/lib/security/attachment-access");
    const { hasPermission } = await import("@/lib/permissions");
    const isSuperAdmin = await hasPermission(user.id, "SUPER_ADMIN");
    const nextMime = resolveMimeFromExtension(trimmedName);

    const { data: attachment } = await supabaseAdmin
      .from('attachments')
      .select('id, module_type, record_id, original_file_name, file_name, uploaded_by')
      .eq('id', attachmentId)
      .eq('is_deleted', false)
      .maybeSingle();

    if (attachment) {
      const canAccess = await canAccessAttachmentTarget(user.id, attachment.module_type, attachment.record_id);
      const canModify = isSuperAdmin || (canAccess && (attachment.uploaded_by === user.id || await canModifyAttachmentTarget(user.id, attachment.module_type, attachment.record_id)));
      if (!canModify) return { error: "Forbidden: You do not have permission to rename this attachment." };

      const { error: updErr } = await supabaseAdmin
        .from('attachments')
        .update({ original_file_name: trimmedName, mime_type: nextMime })
        .eq('id', attachmentId);
      if (updErr) return { error: updErr.message };

      if (attachment.module_type === 'task') {
        await supabaseAdmin.from('task_activity_logs').insert([{
          task_id: attachment.record_id,
          actor_id: user.id,
          action: 'ATTACHMENT_RENAMED',
          new_state: { old_name: attachment.original_file_name || attachment.file_name, file_name: trimmedName }
        }]);
      }
      return { success: true, fileName: trimmedName, mimeType: nextMime };
    }

    const { data: taskAtt } = await supabaseAdmin
      .from('task_attachments')
      .select('id, task_id, file_name, uploaded_by')
      .eq('id', attachmentId)
      .maybeSingle();

    if (taskAtt) {
      const canAccess = await canAccessAttachmentTarget(user.id, 'task', taskAtt.task_id);
      const canModify = isSuperAdmin || (canAccess && (taskAtt.uploaded_by === user.id || await canModifyAttachmentTarget(user.id, 'task', taskAtt.task_id)));
      if (!canModify) return { error: "Forbidden: You do not have permission to rename this attachment." };

      const { error: updErr } = await supabaseAdmin
        .from('task_attachments')
        .update({ file_name: trimmedName })
        .eq('id', attachmentId);
      if (updErr) return { error: updErr.message };

      await supabaseAdmin.from('task_activity_logs').insert([{
        task_id: taskAtt.task_id,
        actor_id: user.id,
        action: 'ATTACHMENT_RENAMED',
        new_state: { old_name: taskAtt.file_name, file_name: trimmedName }
      }]);
      return { success: true, fileName: trimmedName, mimeType: nextMime };
    }

    const { data: ticketAtt } = await supabaseAdmin
      .from('ticket_attachments')
      .select('id, ticket_id, file_name, uploader_id')
      .eq('id', attachmentId)
      .maybeSingle();

    if (ticketAtt) {
      const canAccess = await canAccessAttachmentTarget(user.id, 'ticket', ticketAtt.ticket_id);
      const canModify = isSuperAdmin || (canAccess && (ticketAtt.uploader_id === user.id || await canModifyAttachmentTarget(user.id, 'ticket', ticketAtt.ticket_id)));
      if (!canModify) return { error: "Forbidden: You do not have permission to rename this attachment." };

      const { error: updErr } = await supabaseAdmin
        .from('ticket_attachments')
        .update({ file_name: trimmedName })
        .eq('id', attachmentId);
      if (updErr) return { error: updErr.message };
      return { success: true, fileName: trimmedName, mimeType: nextMime };
    }

    return { error: "Attachment not found or already deleted." };
  } catch (err: any) {
    console.error("[renameAttachmentAction] Error:", err);
    return { error: err?.message || "Failed to rename attachment." };
  }
}

/**
 * Deletes an uploaded attachment (supports unified `attachments`, legacy `task_attachments`, and `ticket_attachments`).
 */
export async function deleteAttachmentAction(attachmentId: string) {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return { error: "Unauthenticated." };

    const { canAccessAttachmentTarget, canModifyAttachmentTarget } = await import("@/lib/security/attachment-access");
    const { hasPermission } = await import("@/lib/permissions");
    const isSuperAdmin = await hasPermission(user.id, "SUPER_ADMIN");

    const { data: attachment } = await supabaseAdmin
      .from('attachments')
      .select('id, module_type, record_id, original_file_name, file_name, uploaded_by')
      .eq('id', attachmentId)
      .eq('is_deleted', false)
      .maybeSingle();

    if (attachment) {
      const canAccess = await canAccessAttachmentTarget(user.id, attachment.module_type, attachment.record_id);
      const canModify = isSuperAdmin || (canAccess && (attachment.uploaded_by === user.id || await canModifyAttachmentTarget(user.id, attachment.module_type, attachment.record_id)));
      if (!canModify) return { error: "Forbidden: You do not have permission to remove this attachment." };

      const { error: delErr } = await supabaseAdmin
        .from('attachments')
        .update({
          is_deleted: true,
          deleted_at: new Date().toISOString(),
          deleted_by: user.id
        })
        .eq('id', attachmentId);
      if (delErr) return { error: delErr.message };

      if (attachment.module_type === 'task') {
        await supabaseAdmin.from('task_activity_logs').insert([{
          task_id: attachment.record_id,
          actor_id: user.id,
          action: 'ATTACHMENT_DELETED',
          new_state: { file_name: attachment.original_file_name || attachment.file_name }
        }]);
      }
      return { success: true };
    }

    const { data: taskAtt } = await supabaseAdmin
      .from('task_attachments')
      .select('id, task_id, file_name, uploaded_by')
      .eq('id', attachmentId)
      .maybeSingle();

    if (taskAtt) {
      const canAccess = await canAccessAttachmentTarget(user.id, 'task', taskAtt.task_id);
      const canModify = isSuperAdmin || (canAccess && (taskAtt.uploaded_by === user.id || await canModifyAttachmentTarget(user.id, 'task', taskAtt.task_id)));
      if (!canModify) return { error: "Forbidden: You do not have permission to remove this attachment." };

      const { error: delErr } = await supabaseAdmin.from('task_attachments').delete().eq('id', attachmentId);
      if (delErr) return { error: delErr.message };

      await supabaseAdmin.from('task_activity_logs').insert([{
        task_id: taskAtt.task_id,
        actor_id: user.id,
        action: 'ATTACHMENT_DELETED',
        new_state: { file_name: taskAtt.file_name }
      }]);
      return { success: true };
    }

    const { data: ticketAtt } = await supabaseAdmin
      .from('ticket_attachments')
      .select('id, ticket_id, uploader_id')
      .eq('id', attachmentId)
      .maybeSingle();

    if (ticketAtt) {
      const canAccess = await canAccessAttachmentTarget(user.id, 'ticket', ticketAtt.ticket_id);
      const canModify = isSuperAdmin || (canAccess && (ticketAtt.uploader_id === user.id || await canModifyAttachmentTarget(user.id, 'ticket', ticketAtt.ticket_id)));
      if (!canModify) return { error: "Forbidden: You do not have permission to remove this attachment." };

      const { error: delErr } = await supabaseAdmin.from('ticket_attachments').delete().eq('id', attachmentId);
      if (delErr) return { error: delErr.message };
      return { success: true };
    }

    return { error: "Attachment not found or already deleted." };
  } catch (err: any) {
    console.error("[deleteAttachmentAction] Error:", err);
    return { error: err?.message || "Failed to remove attachment." };
  }
}
