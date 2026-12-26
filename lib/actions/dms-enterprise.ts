"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { dmsActor, dmsError, documentRights, folderRights, isUuid, resolveWorkspaceId, type DmsRights } from "@/lib/dms/access";
import { namesFor } from "@/lib/dms/documents";
import { notifyDmsEvent } from "@/lib/dms/notify";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

type Result<T = {}> = ({ success: true } & T) | { success: false; error: string };

export interface FolderDeletePreflight {
  folderId: string;
  folderName: string;
  displayPath: string;
  isRoot: boolean;
  canDelete: boolean;
  canManage: boolean;
  blockingReasons: string[];
  dependencies: {
    activeSubfoldersCount: number;
    activeSubfolders: { id: string; name: string; displayPath: string }[];
    activeDocumentsCount: number;
    activeDocuments: { id: string; title: string; approvalStatus: string }[];
    recycleBinCount: number;
    crossFolderTagCount: number;
    activeShareCount: number;
    permissionGrantCount: number;
    docTypeLinkCount: number;
    fieldGroupLinkCount: number;
    masterTableLinkCount: number;
  };
}

export interface FolderInfoAndAudit {
  folder: {
    id: string;
    name: string;
    displayPath: string;
    path: string;
    colorToken: string | null;
    approvalRequired: boolean;
    inheritPermissions: boolean;
    qaStatus: string;
    qaAssigneeName: string | null;
    createdByName: string;
    createdAt: string;
    updatedAt: string;
  };
  metrics: {
    directSubfolders: number;
    totalSubfolders: number;
    directDocuments: number;
    totalDocuments: number;
    approvedDocuments: number;
    pendingQcDocuments: number;
    rejectedDocuments: number;
    recycleBinDocuments: number;
    totalStorageBytes: number;
    permissionGrants: number;
    linkedDocTypes: string[];
  };
  auditEntries: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string;
    actorName: string;
    actorEmail: string | null;
    details: Record<string, any>;
    createdAt: string;
  }>;
}

export interface DmsReportSummary {
  generatedAt: string;
  totals: {
    folders: number;
    documents: number;
    approvedDocs: number;
    pendingQcDocs: number;
    rejectedDocs: number;
    lockedDocs: number;
    recycleBinDocs: number;
    totalBytes: number;
    activeShares: number;
    revokedOrExpiredShares: number;
    auditEventsInRange: number;
  };
  folderRows: Array<{
    folderId: string;
    name: string;
    displayPath: string;
    colorToken: string | null;
    approvalRequired: boolean;
    qaStatus: string;
    documentCount: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
    totalBytes: number;
    lastUpdatedAt: string;
  }>;
  docTypeBreakdown: Array<{
    code: string;
    name: string;
    count: number;
    totalBytes: number;
  }>;
  formatBreakdown: Array<{
    ext: string;
    count: number;
    totalBytes: number;
  }>;
  recentAudit: Array<{
    id: string;
    action: string;
    entityType: string;
    actorName: string;
    actorEmail: string | null;
    targetLabel: string;
    createdAt: string;
  }>;
}

async function resolveActorDisplayName(actorId: string, fallback: string): Promise<string> {
  const names = await namesFor([actorId]);
  return names.get(actorId) || fallback;
}

export async function preflightFolderDeleteAction(
  folderId: string
): Promise<Result<{ preflight: FolderDeletePreflight }>> {
  try {
    const actor = await dmsActor();
    if (!isUuid(folderId)) return { success: false, error: "Invalid folder." };

    const fr = await folderRights(actor, folderId);
    if (!fr.view && !fr.admin && !fr.manage) {
      return { success: false, error: "You do not have access to inspect this folder." };
    }

    const { data: f, error: fErr } = await supabaseAdmin
      .from("dms_folders")
      .select("id, parent_id, workspace_id, name, path, display_path")
      .eq("id", folderId)
      .is("deleted_at", null)
      .maybeSingle();

    if (fErr || !f) return { success: false, error: "Folder not found or already deleted." };

    const isRoot = !f.parent_id;
    const canManage = !!(fr.admin || fr.manage);

    const [
      descendantsRes,
      activeDocsRes,
      recycleDocsRes,
      tagsRes,
      permsRes,
      docTypesRes,
      fieldGroupsRes,
      mastersRes,
    ] = await Promise.all([
      supabaseAdmin
        .from("dms_folders")
        .select("id, name, display_path, path")
        .eq("workspace_id", f.workspace_id)
        .is("deleted_at", null)
        .neq("id", folderId),
      supabaseAdmin
        .from("dms_documents")
        .select("id, title, approval_status")
        .eq("folder_id", folderId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(50),
      supabaseAdmin
        .from("dms_documents")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", folderId)
        .not("deleted_at", "is", null)
        .is("purged_at", null),
      supabaseAdmin
        .from("dms_document_folder_tags")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", folderId),
      supabaseAdmin
        .from("dms_folder_permissions")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", folderId),
      supabaseAdmin
        .from("dms_folder_doc_types")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", folderId),
      supabaseAdmin
        .from("dms_folder_field_groups")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", folderId),
      supabaseAdmin
        .from("dms_folder_master_tables")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", folderId),
    ]);

    const folderPathPrefix = `${String(f.path || "")}.`;
    const activeSubfolders = (descendantsRes.data || [])
      .filter((c: any) => String(c.path || "").startsWith(folderPathPrefix))
      .map((c: any) => ({
        id: c.id,
        name: c.name,
        displayPath: c.display_path || c.name,
      }));
    const activeDocuments = (activeDocsRes.data || []).map((d: any) => ({
      id: d.id,
      title: d.title,
      approvalStatus: d.approval_status || "PENDING",
    }));

    let activeShareCount = 0;
    const activeDocIds = activeDocuments.map((d) => d.id);
    if (activeDocIds.length > 0) {
      const { data: shareItemRows } = await supabaseAdmin
        .from("dms_share_items")
        .select("share_id, dms_shares!inner(id, is_revoked, expires_at)")
        .in("document_id", activeDocIds);
      const uniqueActiveShares = new Set<string>();
      const nowMs = Date.now();
      for (const row of shareItemRows || []) {
        const sh = Array.isArray((row as any).dms_shares)
          ? (row as any).dms_shares[0]
          : (row as any).dms_shares;
        if (sh && !sh.is_revoked && new Date(sh.expires_at).getTime() > nowMs) {
          uniqueActiveShares.add(sh.id);
        }
      }
      activeShareCount = uniqueActiveShares.size;
    }

    const recycleBinCount = recycleDocsRes.count || 0;
    const crossFolderTagCount = tagsRes.count || 0;

    const blockingReasons: string[] = [];
    if (isRoot) blockingReasons.push("The root archive folder cannot be deleted.");
    if (!canManage) blockingReasons.push("You lack manage/admin permission on this folder.");
    if (activeSubfolders.length > 0) {
      blockingReasons.push(`${activeSubfolders.length} child subfolder(s) must be deleted or transferred first.`);
    }
    if (activeDocuments.length > 0) {
      blockingReasons.push(`${activeDocuments.length} active document(s) inside this folder must be deleted or moved first.`);
    }
    if (recycleBinCount > 0) {
      blockingReasons.push(`${recycleBinCount} deleted document(s) in the Recycle Bin still belong to this folder (restore or purge first).`);
    }

    return {
      success: true,
      preflight: {
        folderId: f.id,
        folderName: f.name,
        displayPath: f.display_path || f.name,
        isRoot,
        canDelete: blockingReasons.length === 0,
        canManage,
        blockingReasons,
        dependencies: {
          activeSubfoldersCount: activeSubfolders.length,
          activeSubfolders: activeSubfolders.slice(0, 15),
          activeDocumentsCount: activeDocuments.length,
          activeDocuments: activeDocuments.slice(0, 15),
          recycleBinCount,
          crossFolderTagCount,
          activeShareCount,
          permissionGrantCount: permsRes.count || 0,
          docTypeLinkCount: docTypesRes.count || 0,
          fieldGroupLinkCount: fieldGroupsRes.count || 0,
          masterTableLinkCount: mastersRes.count || 0,
        },
      },
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not inspect folder dependencies.") };
  }
}

export async function transferFolderAction(params: {
  folderId: string;
  targetParentId: string;
  permissionMode?: "INHERIT_TARGET" | "KEEP_EXISTING";
}): Promise<Result<{ propagatedSubfolders: number; documentsMoved: number }>> {
  try {
    const actor = await dmsActor();
    if (!isUuid(params.folderId) || !isUuid(params.targetParentId)) {
      return { success: false, error: "Select valid source and destination folders." };
    }

    const mode = params.permissionMode === "KEEP_EXISTING" ? "KEEP_EXISTING" : "INHERIT_TARGET";
    const { data, error } = await supabaseAdmin.rpc("fn_dms_transfer_folder", {
      p_actor: actor.id,
      p_base: actor.base,
      p_folder: params.folderId,
      p_target_parent: params.targetParentId,
      p_permission_mode: mode,
    });
    if (error) throw error;

    const actorName = await resolveActorDisplayName(actor.id, actor.email || "User");
    const folderName = String((data as any)?.folder_name || "Folder");
    const subCount = Number((data as any)?.propagated_subfolders || 0);
    const docsCount = Number((data as any)?.documents_moved || 0);

    await notifyDmsEvent({
      folderId: params.folderId,
      secondaryFolderId: params.targetParentId,
      actorId: actor.id,
      actorName,
      eventCode: "DMS_FOLDER_TRANSFERRED",
      entityCode: folderName,
      title: `Folder Transferred: ${folderName}`,
      message: `${actorName} transferred "${folderName}" (${subCount} subfolder(s), ${docsCount} document(s)) to a new parent folder.`,
      link: `/design/dms?folder=${encodeURIComponent(params.folderId)}`,
    });

    return {
      success: true,
      propagatedSubfolders: subCount,
      documentsMoved: docsCount,
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not transfer folder.") };
  }
}

export async function transferDocumentsBulkAction(params: {
  documentIds: string[];
  targetFolderId: string;
}): Promise<Result<{ moved: number; skipped: number; errors: string[] }>> {
  try {
    const actor = await dmsActor();
    const docIds = Array.from(new Set((params.documentIds || []).filter(isUuid)));
    if (docIds.length === 0 || !isUuid(params.targetFolderId)) {
      return { success: false, error: "Choose at least one document and a valid destination folder." };
    }

    const fr = await folderRights(actor, params.targetFolderId);
    if (!fr.upload) {
      return { success: false, error: "You do not have upload permission in the destination folder." };
    }

    const [{ data: destFolder }, { data: allowedTypes }] = await Promise.all([
      supabaseAdmin.from("dms_folders").select("id, name, approval_required").eq("id", params.targetFolderId).is("deleted_at", null).maybeSingle(),
      supabaseAdmin.from("dms_folder_doc_types").select("doc_type_id").eq("folder_id", params.targetFolderId),
    ]);
    if (!destFolder) return { success: false, error: "Destination folder not found." };

    const allowedSet = new Set((allowedTypes || []).map((t: any) => t.doc_type_id as string));

    let moved = 0;
    let skipped = 0;
    const errors: string[] = [];
    const sourceFolders = new Set<string>();

    for (const documentId of docIds) {
      const dr = await documentRights(actor, documentId);
      if (!dr.edit) {
        skipped++;
        errors.push("Skipped a document without edit rights.");
        continue;
      }

      const { data: doc } = await supabaseAdmin
        .from("dms_documents")
        .select("id, title, folder_id, doc_type_id, original_file_name")
        .eq("id", documentId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!doc || doc.folder_id === params.targetFolderId) {
        skipped++;
        continue;
      }

      const { data: lockRow } = await supabaseAdmin
        .from("dms_document_locks")
        .select("locked_by, expires_at")
        .eq("document_id", documentId)
        .maybeSingle();
      if (lockRow && new Date(lockRow.expires_at).getTime() > Date.now() && lockRow.locked_by && lockRow.locked_by !== actor.id) {
        skipped++;
        errors.push(`"${doc.title}" is checked out by another user.`);
        continue;
      }

      if (allowedSet.size > 0 && !allowedSet.has(doc.doc_type_id)) {
        skipped++;
        errors.push(`"${doc.title}" doc type is restricted in "${destFolder.name}".`);
        continue;
      }

      const { data: dup } = await supabaseAdmin
        .from("dms_documents")
        .select("id")
        .eq("folder_id", params.targetFolderId)
        .ilike("original_file_name", doc.original_file_name)
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();

      if (dup) {
        skipped++;
        errors.push(`"${doc.original_file_name}" already exists in "${destFolder.name}".`);
        continue;
      }

      const { error: uErr } = await supabaseAdmin
        .from("dms_documents")
        .update({ folder_id: params.targetFolderId, updated_at: new Date().toISOString() })
        .eq("id", documentId);
      if (uErr) {
        skipped++;
        errors.push(`Failed updating "${doc.title}".`);
        continue;
      }

      sourceFolders.add(doc.folder_id);
      moved++;
      await supabaseAdmin.rpc("fn_dms_audit", {
        p_actor: actor.id,
        p_action: "DOCUMENT_MOVED",
        p_entity_type: "DOCUMENT",
        p_entity_id: documentId,
        p_details: { title: doc.title, from_folder: doc.folder_id, to_folder: params.targetFolderId },
      });
    }

    if (moved > 0) {
      const actorName = await resolveActorDisplayName(actor.id, actor.email || "User");
      await notifyDmsEvent({
        folderId: params.targetFolderId,
        secondaryFolderId: Array.from(sourceFolders)[0] || null,
        actorId: actor.id,
        actorName,
        eventCode: "DMS_DOCUMENTS_TRANSFERRED",
        entityCode: destFolder.name,
        title: `Documents Transferred to ${destFolder.name}`,
        message: `${actorName} transferred ${moved} document(s) into "${destFolder.name}".`,
        link: `/design/dms?folder=${encodeURIComponent(params.targetFolderId)}`,
      });
    }

    return { success: true, moved, skipped, errors: errors.slice(0, 8) };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not transfer documents.") };
  }
}

export async function logFolderOpenedAction(folderId: string): Promise<Result> {
  try {
    const actor = await dmsActor();
    if (!isUuid(folderId)) return { success: false, error: "Invalid folder." };
    const fr = await folderRights(actor, folderId);
    if (!fr.view) return { success: false, error: "Forbidden." };

    const { data: f } = await supabaseAdmin
      .from("dms_folders")
      .select("name, display_path")
      .eq("id", folderId)
      .maybeSingle();

    await supabaseAdmin.rpc("fn_dms_audit", {
      p_actor: actor.id,
      p_action: "FOLDER_OPENED",
      p_entity_type: "FOLDER",
      p_entity_id: folderId,
      p_details: { name: f?.name || null, display_path: f?.display_path || null },
    });
    return { success: true };
  } catch {
    return { success: false, error: "Could not record folder open event." };
  }
}

function docCurrentSizeBytes(d: any): number {
  const vers = Array.isArray(d?.dms_document_versions) ? d.dms_document_versions : [];
  if (vers.length === 0) return Number(d?.file_size_bytes || 0);
  const cur =
    vers.find((v: any) => Number(v.version_no) === Number(d.current_version_no)) ||
    [...vers].sort((a: any, b: any) => Number(b.version_no || 0) - Number(a.version_no || 0))[0];
  return Number(cur?.file_size_bytes || 0);
}

export async function fetchFolderInfoAndAuditAction(
  folderId: string
): Promise<Result<{ data: FolderInfoAndAudit }>> {
  try {
    const actor = await dmsActor();
    if (!isUuid(folderId)) return { success: false, error: "Invalid folder." };
    const fr = await folderRights(actor, folderId);
    if (!fr.view) return { success: false, error: "You do not have permission to view this folder." };

    const { data: f, error: fErr } = await supabaseAdmin
      .from("dms_folders")
      .select("id, workspace_id, name, display_path, path, color_token, approval_required, inherit_permissions, qa_status, qa_assignee_id, created_by, created_at, updated_at")
      .eq("id", folderId)
      .is("deleted_at", null)
      .maybeSingle();

    if (fErr || !f) return { success: false, error: "Folder not found." };

    const { data: wsFolders, error: wsFoldersError } = await fetchAllRows(() =>
      supabaseAdmin
        .from("dms_folders")
        .select("id, parent_id, path")
        .eq("workspace_id", f.workspace_id)
        .is("deleted_at", null)
        .order("id")
    );
    if (wsFoldersError) {
      console.error("[DMS] fetchFolderInfoAndAuditAction wsFoldersError:", wsFoldersError);
    }

    const rootPath = String(f.path || "");
    const subtreeFolders = rootPath
      ? (wsFolders || []).filter((x: any) => {
          const xp = String(x.path || "");
          return xp === rootPath || xp.startsWith(`${rootPath}.`);
        })
      : [{ id: folderId, parent_id: null, path: "" }];
    const subtreeIds = Array.from(new Set([folderId, ...subtreeFolders.map((x: any) => String(x.id))]));
    const directSubfolders = subtreeFolders.filter((x: any) => x.parent_id === folderId).length;
    const totalSubfolders = Math.max(0, subtreeIds.length - 1);

    const [docsRes, permsRes, docTypeLinksRes] = await Promise.all([
      fetchAllRows(() =>
        supabaseAdmin
          .from("dms_documents")
          .select("id, folder_id, approval_status, current_version_no, deleted_at, purged_at, dms_document_versions(version_no, file_size_bytes)")
          .in("folder_id", subtreeIds)
          .order("id")
      ),
      supabaseAdmin
        .from("dms_folder_permissions")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", folderId),
      supabaseAdmin
        .from("dms_folder_doc_types")
        .select("doc_type_id")
        .eq("folder_id", folderId),
    ]);
    if (docsRes.error) {
      console.error("[DMS] fetchFolderInfoAndAuditAction docsRes error:", docsRes.error);
    }
    if (permsRes.error) {
      console.error("[DMS] fetchFolderInfoAndAuditAction permsRes error:", permsRes.error);
    }
    if (docTypeLinksRes.error) {
      console.error("[DMS] fetchFolderInfoAndAuditAction docTypeLinksRes error:", docTypeLinksRes.error);
    }

    const docTypeIds = Array.from(
      new Set((docTypeLinksRes.data || []).map((r: any) => String(r.doc_type_id || "")).filter(isUuid))
    );
    let docTypeRows: any[] = [];
    if (docTypeIds.length > 0) {
      const dtRes = await supabaseAdmin
        .from("dms_doc_types")
        .select("id, name, code")
        .in("id", docTypeIds);
      if (dtRes.error) {
        console.error("[DMS] fetchFolderInfoAndAuditAction dms_doc_types error:", dtRes.error);
      } else {
        docTypeRows = dtRes.data || [];
      }
    }

    const allDocs = docsRes.data || [];
    const liveDocs = allDocs.filter((d: any) => !d.deleted_at);
    const recycleDocs = allDocs.filter((d: any) => d.deleted_at && !d.purged_at);
    const directDocs = liveDocs.filter((d: any) => d.folder_id === folderId);
    const directDocIds = allDocs.filter((d: any) => d.folder_id === folderId).map((d: any) => d.id as string);

    const auditEntityIds = [folderId, ...directDocIds.slice(0, 150)];
    const { data: auditRows, error: auditErr } = await supabaseAdmin
      .from("dms_audit_logs")
      .select("id, action, entity_type, entity_id, actor_id, actor_email, details, created_at")
      .in("entity_id", auditEntityIds)
      .order("created_at", { ascending: false })
      .limit(150);
    if (auditErr) {
      console.error("[DMS] fetchFolderInfoAndAuditAction auditErr:", auditErr);
    }

    const userIdsToResolve = [
      f.created_by,
      f.qa_assignee_id,
      ...(auditRows || []).map((a: any) => a.actor_id),
    ].filter(Boolean);
    let names = new Map<string, string>();
    try {
      names = await namesFor(userIdsToResolve);
    } catch (nameErr) {
      console.error("[DMS] fetchFolderInfoAndAuditAction namesFor error:", nameErr);
    }

    const linkedDocTypes = docTypeRows
      .map((dt: any) => (dt?.name ? `${dt.name}${dt.code ? ` (${dt.code})` : ""}` : null))
      .filter((x: any): x is string => Boolean(x));

    return {
      success: true,
      data: {
        folder: {
          id: f.id,
          name: f.name,
          displayPath: f.display_path || f.name,
          path: String(f.path || ""),
          colorToken: f.color_token || null,
          approvalRequired: !!f.approval_required,
          inheritPermissions: f.inherit_permissions !== false,
          qaStatus: !f.approval_required ? "NOT_REQUIRED" : (f.qa_status || "PENDING"),
          qaAssigneeName: f.qa_assignee_id ? names.get(f.qa_assignee_id) || "Assigned" : null,
          createdByName: f.created_by ? names.get(f.created_by) || "System" : "System",
          createdAt: f.created_at,
          updatedAt: f.updated_at,
        },
        metrics: {
          directSubfolders,
          totalSubfolders,
          directDocuments: directDocs.length,
          totalDocuments: liveDocs.length,
          approvedDocuments: liveDocs.filter((d: any) => d.approval_status === "APPROVED").length,
          pendingQcDocuments: liveDocs.filter((d: any) => d.approval_status === "PENDING").length,
          rejectedDocuments: liveDocs.filter((d: any) => d.approval_status === "REJECTED").length,
          recycleBinDocuments: recycleDocs.length,
          totalStorageBytes: liveDocs.reduce((acc: number, d: any) => acc + docCurrentSizeBytes(d), 0),
          permissionGrants: permsRes.count || 0,
          linkedDocTypes,
        },
        auditEntries: (auditRows || []).map((a: any) => ({
          id: a.id,
          action: a.action,
          entityType: a.entity_type,
          entityId: a.entity_id,
          actorName: (a.actor_id && names.get(a.actor_id)) || a.actor_email || "System",
          actorEmail: a.actor_email || null,
          details: (a.details && typeof a.details === "object" ? a.details : {}) as Record<string, any>,
          createdAt: a.created_at,
        })),
      },
    };
  } catch (err: any) {
    console.error("[DMS] fetchFolderInfoAndAuditAction fatal:", err);
    const detail = err?.code ? ` (${String(err.code)})` : "";
    return { success: false, error: `${dmsError(err, "Could not load folder info and audit logs.")}${detail}` };
  }
}

export async function deleteShareHistoryAction(params: {
  shareIds: string[];
}): Promise<Result<{ deletedCount: number; skippedCount: number }>> {
  try {
    const actor = await dmsActor();
    const ids = Array.from(new Set((params.shareIds || []).filter(isUuid)));
    if (ids.length === 0) {
      return { success: false, error: "Select at least one revoked, expired, or inactive share link." };
    }

    const { data, error } = await supabaseAdmin.rpc("fn_dms_delete_share_history", {
      p_actor: actor.id,
      p_base: actor.base,
      p_share_ids: ids,
    });
    if (error) throw error;

    const deletedCount = Number((data as any)?.deleted_count || 0);
    const skippedCount = Number((data as any)?.skipped_count || 0);

    return { success: true, deletedCount, skippedCount };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not delete share history.") };
  }
}

export async function fetchDmsReportsAction(params: {
  workspaceId?: string;
  rangeDays?: number;
  folderId?: string;
} = {}): Promise<Result<{ report: DmsReportSummary }>> {
  try {
    const actor = await dmsActor();
    const wsId = await resolveWorkspaceId(params.workspaceId);
    if (!wsId) {
      return {
        success: true,
        report: {
          generatedAt: new Date().toISOString(),
          totals: {
            folders: 0,
            documents: 0,
            approvedDocs: 0,
            pendingQcDocs: 0,
            rejectedDocs: 0,
            lockedDocs: 0,
            recycleBinDocs: 0,
            totalBytes: 0,
            activeShares: 0,
            revokedOrExpiredShares: 0,
            auditEventsInRange: 0,
          },
          folderRows: [],
          docTypeBreakdown: [],
          formatBreakdown: [],
          recentAudit: [],
        },
      };
    }

    const rangeDays = Math.min(365, Math.max(1, Number(params.rangeDays || 30)));
    const sinceIso = new Date(Date.now() - rangeDays * 86400_000).toISOString();

    const [{ data: folders, error: fErr }, { data: rightsRows, error: rErr }] = await Promise.all([
      supabaseAdmin
        .from("dms_folders")
        .select("id, parent_id, name, display_path, path, color_token, approval_required, qa_status, updated_at")
        .eq("workspace_id", wsId)
        .is("deleted_at", null)
        .order("display_path", { ascending: true }),
      supabaseAdmin.rpc("fn_dms_folder_rights_all", {
        p_user: actor.id,
        p_workspace: wsId,
        p_base: actor.base,
      }),
    ]);
    if (fErr) throw fErr;
    if (rErr) throw rErr;

    const rightsMap = new Map<string, DmsRights>(
      ((rightsRows as any[]) || []).map((r) => [r.folder_id, r.rights])
    );

    let visibleFolders = (folders || []).filter((f: any) => rightsMap.get(f.id)?.view);
    if (params.folderId && isUuid(params.folderId)) {
      const target = visibleFolders.find((f: any) => f.id === params.folderId);
      if (target) {
        visibleFolders = visibleFolders.filter((f: any) => String(f.path).startsWith(String(target.path)));
      }
    }

    const visibleFolderIds = visibleFolders.map((f: any) => f.id as string);
    if (visibleFolderIds.length === 0) {
      return {
        success: true,
        report: {
          generatedAt: new Date().toISOString(),
          totals: {
            folders: 0,
            documents: 0,
            approvedDocs: 0,
            pendingQcDocs: 0,
            rejectedDocs: 0,
            lockedDocs: 0,
            recycleBinDocs: 0,
            totalBytes: 0,
            activeShares: 0,
            revokedOrExpiredShares: 0,
            auditEventsInRange: 0,
          },
          folderRows: [],
          docTypeBreakdown: [],
          formatBreakdown: [],
          recentAudit: [],
        },
      };
    }

    const [docsRes, locksRes, sharesRes, auditRes] = await Promise.all([
      supabaseAdmin
        .from("dms_documents")
        .select("id, folder_id, title, original_file_name, doc_type_id, approval_status, current_version_no, deleted_at, purged_at, created_by, updated_at, dms_doc_types(code, name), dms_document_versions(version_no, file_size_bytes)")
        .eq("workspace_id", wsId)
        .in("folder_id", visibleFolderIds)
        .limit(5000),
      supabaseAdmin
        .from("dms_document_locks")
        .select("document_id, expires_at")
        .gt("expires_at", new Date().toISOString()),
      supabaseAdmin
        .from("dms_shares")
        .select("id, created_by, is_revoked, expires_at")
        .eq("workspace_id", wsId)
        .limit(1000),
      supabaseAdmin
        .from("dms_audit_logs")
        .select("id, action, entity_type, entity_id, actor_id, actor_email, details, created_at")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(300),
    ]);

    const allDocs = docsRes.data || [];
    const liveDocs = allDocs.filter((d: any) => !d.deleted_at);
    const recycleDocs = allDocs.filter((d: any) => d.deleted_at && !d.purged_at);
    const liveDocIds = new Set(liveDocs.map((d: any) => d.id as string));

    const lockedCount = (locksRes.data || []).filter((l: any) => liveDocIds.has(l.document_id)).length;

    const perFolderStats = new Map<
      string,
      { count: number; approved: number; pending: number; rejected: number; bytes: number; lastUpdatedAt: string }
    >();
    const docTypeMap = new Map<string, { code: string; name: string; count: number; totalBytes: number }>();
    const extMap = new Map<string, { ext: string; count: number; totalBytes: number }>();

    for (const d of liveDocs) {
      const size = docCurrentSizeBytes(d);
      const cur = perFolderStats.get(d.folder_id) || {
        count: 0,
        approved: 0,
        pending: 0,
        rejected: 0,
        bytes: 0,
        lastUpdatedAt: d.updated_at || "",
      };
      cur.count += 1;
      cur.bytes += size;
      if (d.approval_status === "APPROVED") cur.approved += 1;
      else if (d.approval_status === "REJECTED") cur.rejected += 1;
      else cur.pending += 1;
      if (d.updated_at && (!cur.lastUpdatedAt || d.updated_at > cur.lastUpdatedAt)) {
        cur.lastUpdatedAt = d.updated_at;
      }
      perFolderStats.set(d.folder_id, cur);

      const dt = Array.isArray(d.dms_doc_types) ? d.dms_doc_types[0] : d.dms_doc_types;
      const dtCode = dt?.code || "OTHER";
      const dtName = dt?.name || "Other Documents";
      const dtCur = docTypeMap.get(dtCode) || { code: dtCode, name: dtName, count: 0, totalBytes: 0 };
      dtCur.count += 1;
      dtCur.totalBytes += size;
      docTypeMap.set(dtCode, dtCur);

      const ext = ((String(d.original_file_name || "").split(".").pop() || "FILE").toUpperCase()).slice(0, 8);
      const extCur = extMap.get(ext) || { ext, count: 0, totalBytes: 0 };
      extCur.count += 1;
      extCur.totalBytes += size;
      extMap.set(ext, extCur);
    }

    const folderRows = visibleFolders.map((f: any) => {
      const st = perFolderStats.get(f.id);
      return {
        folderId: f.id,
        name: f.name,
        displayPath: f.display_path || f.name,
        colorToken: f.color_token || null,
        approvalRequired: !!f.approval_required,
        qaStatus: !f.approval_required ? "NOT_REQUIRED" : st && st.pending > 0 ? "PENDING" : (f.qa_status || "PENDING"),
        documentCount: st?.count || 0,
        approvedCount: st?.approved || 0,
        pendingCount: st?.pending || 0,
        rejectedCount: st?.rejected || 0,
        totalBytes: st?.bytes || 0,
        lastUpdatedAt: st?.lastUpdatedAt || f.updated_at,
      };
    });

    const scopedShares = (sharesRes.data || []).filter(
      (s: any) => actor.base.admin || s.created_by === actor.id
    );
    const nowMs = Date.now();
    const activeShares = scopedShares.filter(
      (s: any) => !s.is_revoked && new Date(s.expires_at).getTime() > nowMs
    ).length;
    const revokedOrExpiredShares = Math.max(0, scopedShares.length - activeShares);

    const visibleEntitySet = new Set<string>([...visibleFolderIds, ...allDocs.map((d: any) => d.id as string)]);
    const folderNameById = new Map(visibleFolders.map((f: any) => [f.id as string, f.name as string]));
    const docNameById = new Map(allDocs.map((d: any) => [d.id as string, d.title as string]));

    const visibleAudit = (auditRes.data || []).filter(
      (a: any) => actor.base.admin || visibleEntitySet.has(a.entity_id)
    );
    const auditUserNames = await namesFor(visibleAudit.map((a: any) => a.actor_id).filter(Boolean));

    return {
      success: true,
      report: {
        generatedAt: new Date().toISOString(),
        totals: {
          folders: visibleFolders.length,
          documents: liveDocs.length,
          approvedDocs: liveDocs.filter((d: any) => d.approval_status === "APPROVED").length,
          pendingQcDocs: liveDocs.filter((d: any) => d.approval_status === "PENDING").length,
          rejectedDocs: liveDocs.filter((d: any) => d.approval_status === "REJECTED").length,
          lockedDocs: lockedCount,
          recycleBinDocs: recycleDocs.length,
          totalBytes: liveDocs.reduce((acc: number, d: any) => acc + docCurrentSizeBytes(d), 0),
          activeShares,
          revokedOrExpiredShares,
          auditEventsInRange: visibleAudit.length,
        },
        folderRows,
        docTypeBreakdown: Array.from(docTypeMap.values()).sort((a, b) => b.count - a.count),
        formatBreakdown: Array.from(extMap.values()).sort((a, b) => b.count - a.count),
        recentAudit: visibleAudit.slice(0, 120).map((a: any) => ({
          id: a.id,
          action: a.action,
          entityType: a.entity_type,
          actorName: (a.actor_id && auditUserNames.get(a.actor_id)) || a.actor_email || "System",
          actorEmail: a.actor_email || null,
          targetLabel:
            (a.details as any)?.name ||
            (a.details as any)?.folder_name ||
            (a.details as any)?.new_name ||
            (a.details as any)?.title ||
            folderNameById.get(a.entity_id) ||
            docNameById.get(a.entity_id) ||
            a.entity_type,
          createdAt: a.created_at,
        })),
      },
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not build DMS report.") };
  }
}
