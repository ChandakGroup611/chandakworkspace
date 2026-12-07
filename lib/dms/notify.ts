import { supabaseAdmin } from "@/lib/supabase/service_role";
import { dispatchNotification } from "@/lib/actions/notifications";

interface DmsNotifyParams {
  folderId?: string | null;
  secondaryFolderId?: string | null;
  documentId?: string | null;
  actorId: string;
  actorName: string;
  title: string;
  message: string;
  eventCode: string;
  entityCode?: string | null;
  link?: string;
  extraUserIds?: string[];
}

/**
 * Resolves active users who hold folder/QA access on the affected DMS folder(s)
 * and sends non-blocking in-app workspace notifications without alerting the actor.
 */
export async function notifyDmsEvent(params: DmsNotifyParams): Promise<void> {
  try {
    const folderIds = Array.from(
      new Set([params.folderId, params.secondaryFolderId].filter((x): x is string => Boolean(x)))
    );
    const candidateUserIds = new Set<string>(params.extraUserIds || []);

    if (folderIds.length > 0) {
      const [{ data: folderRows }, { data: permRows }] = await Promise.all([
        supabaseAdmin
          .from("dms_folders")
          .select("id, created_by, qa_assignee_id")
          .in("id", folderIds),
        supabaseAdmin
          .from("dms_folder_permissions")
          .select("user_id, group_id, can_view")
          .in("folder_id", folderIds)
          .eq("can_view", true),
      ]);

      for (const f of folderRows || []) {
        if (f.created_by) candidateUserIds.add(f.created_by);
        if (f.qa_assignee_id) candidateUserIds.add(f.qa_assignee_id);
      }

      const groupIds = Array.from(
        new Set((permRows || []).map((p: any) => p.group_id).filter(Boolean))
      );
      for (const p of permRows || []) {
        if (p.user_id) candidateUserIds.add(p.user_id);
      }

      if (groupIds.length > 0) {
        const { data: gmRows } = await supabaseAdmin
          .from("dms_group_members")
          .select("user_id")
          .in("group_id", groupIds);
        for (const gm of gmRows || []) {
          if (gm.user_id) candidateUserIds.add(gm.user_id);
        }
      }
    }

    if (params.documentId) {
      const { data: docRow } = await supabaseAdmin
        .from("dms_documents")
        .select("created_by")
        .eq("id", params.documentId)
        .maybeSingle();
      if (docRow?.created_by) candidateUserIds.add(docRow.created_by);
    }

    candidateUserIds.delete(params.actorId);
    const targetIds = Array.from(candidateUserIds);
    if (targetIds.length === 0) return;

    // Exclude inactive or deleted employees
    const { data: activeUsers } = await supabaseAdmin
      .from("user_master")
      .select("id")
      .in("id", targetIds)
      .eq("is_active", true)
      .eq("is_deleted", false);

    const recipients = (activeUsers || []).map((u: any) => u.id as string);
    if (recipients.length === 0) return;

    const targetLink =
      params.link ||
      (params.documentId && params.folderId
        ? `/design/dms?doc=${encodeURIComponent(params.documentId)}&folder=${encodeURIComponent(params.folderId)}`
        : params.folderId
          ? `/design/dms?folder=${encodeURIComponent(params.folderId)}`
          : "/design/dms");

    await Promise.allSettled(
      recipients.map((uid) =>
        dispatchNotification(
          uid,
          params.title,
          params.message,
          targetLink,
          "DESIGN_TRACKING",
          params.eventCode,
          {
            _disableEmail: true,
            actor_name: params.actorName,
            entity_code: params.entityCode || undefined,
          }
        )
      )
    );
  } catch (err) {
    console.warn("[dms/notify] Notification dispatch failed cleanly:", err);
  }
}
