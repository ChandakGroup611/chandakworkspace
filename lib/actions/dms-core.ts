"use server";

import { createHash } from "crypto";
import { PDFDocument } from "pdf-lib";
import { safeStorageSegment } from "@/lib/permissions/design-guard";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { readDmsShareSettings, type DmsShareSettings } from "@/lib/actions/dms-groups";
import { getDesignModuleUsers, resolveUserDesignDepartmentId } from "@/lib/dmac/design-users-internal";
import {
  dmsActor,
  dmsError,
  documentRights,
  documentRightsMany,
  folderRights,
  hiddenFieldIds,
  isUuid,
  resolveWorkspaceId,
  type DmsActor,
  type DmsRights,
} from "@/lib/dms/access";
import { DOC_SELECT, namesFor, summarize } from "@/lib/dms/documents";
import { notifyDmsEvent } from "@/lib/dms/notify";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

/**
 * DMS core: folders, documents, versions, check-out, recycle bin, purge and QC.
 * Every rule (the six permission layers, locks, QC, purge) lives in the database functions of
 * supabase/migrations/20261126120000_dms_core.sql; these actions resolve the person, store files
 * and call those functions. Nothing is kept in server memory.
 */

export type { DmsRights } from "@/lib/dms/access";

async function assertActiveDesignQaReviewer(userId?: string | null): Promise<void> {
  if (!userId) return;
  if (!isUuid(userId)) throw new Error("Choose a valid QA reviewer.");
  const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
  const check = await assertUsersHaveModuleAccess("DESIGN_TRACKING", [userId], { label: "QA reviewer" });
  if (!check.ok) throw new Error(check.error);
}

export interface DmsFolderPermissionItem {
  id: string;
  folderId: string;
  userId?: string | null;
  groupId?: string | null;
  departmentId?: string | null;
  departmentName?: string;
  userEmail?: string;
  userName?: string;
  roleCode?: string | null;
  canView: boolean;
  canUpload: boolean;
  canDownload: boolean;
  canDelete: boolean;
  canManage: boolean;
  canQc?: boolean;
}

export interface DmsFolderRenamePattern {
  separator?: "_" | "-" | ".";
  parts?: string[];
}

export interface DmsFolderNode {
  id: string;
  workspaceId: string;
  parentId: string | null;
  name: string;
  path: string;
  displayPath?: string;
  colorToken?: string | null;
  depth: number;
  approvalRequired: boolean;
  inheritPermissions: boolean;
  qaAssigneeId?: string | null;
  qaAssigneeName?: string;
  qaStatus?: "NOT_REQUIRED" | "PENDING" | "COMPLETED";
  pendingQcCount?: number;
  renamePattern?: DmsFolderRenamePattern | null;
  documentCount?: number;
  /** false when the folder is shown only because something inside it is visible */
  canOpen?: boolean;
  rights?: DmsRights;
  children?: DmsFolderNode[];
}

export interface DmsDocumentSummary {
  id: string;
  folderId: string;
  docTypeId: string;
  docTypeCode: string;
  docTypeName: string;
  title: string;
  referenceNumber?: string | null;
  originalFileName: string;
  currentVersionNo: number;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  fileSizeBytes: number;
  pageCount?: number | null;
  mimeType: string;
  /** kept for older callers; files are always served through /api/proxy-attachment */
  storageKey: string;
  isLocked: boolean;
  lockedByMe?: boolean;
  lockedByName?: string;
  lockExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
  createdByName?: string;
  isPrivate?: boolean;
  rights?: DmsRights;
  fieldValues?: Record<string, any>;
  masterTags?: { tableCode: string; recordKey: string }[];
}

export interface DmsFieldDefinitionItem {
  id: string;
  fieldKey: string;
  fieldLabel: string;
  dataType: "TEXT" | "TEXTAREA" | "NUMBER" | "DATE" | "DROPDOWN" | "BOOLEAN";
  isRequired: boolean;
  defaultValue?: string;
  placeholder?: string;
  dropdownOptions?: string[];
  fieldGroupId?: string;
  fieldGroupName?: string;
  sortOrder?: number;
}

export interface DmsDocTypeItem {
  id: string;
  code: string;
  name: string;
  description?: string;
  isCommon?: boolean;
  departmentIds?: string[];
  departmentNames?: string[];
  fieldDefinitions?: DmsFieldDefinitionItem[];
}

export interface DmsVersionItem {
  id: string;
  versionNo: number;
  fileName: string;
  fileSizeBytes: number;
  pageCount?: number | null;
  mimeType: string;
  changeNote: string | null;
  uploadedByName: string;
  uploadedByMe: boolean;
  createdAt: string;
  qcStatus: string | null;
  qcComment: string | null;
  qcByName: string | null;
}

export interface DmsActivityItem {
  action: string;
  actorName?: string | null;
  actorEmail: string | null;
  details: Record<string, any>;
  createdAt: string;
}

export interface DmsRecycleItem {
  documentId: string;
  title: string;
  fileName: string;
  folderName: string;
  deletedAt: string;
  deletedByName: string;
  canRestore: boolean;
  canPurge: boolean;
}

export interface DmsQcItem {
  documentId: string;
  title: string;
  folderId: string;
  folderName: string;
  versionNo: number;
  uploadedByName: string;
  uploadedAt: string;
  ownUpload: boolean;
}

export interface DmsQaFolderItem {
  folderId: string;
  name: string;
  path: string;
  approvalRequired: boolean;
  qaAssigneeId: string | null;
  qaAssigneeName: string;
  qaStatus: string;
  pendingDocCount: number;
  createdByName: string;
  updatedAt: string;
}

type Result<T = {}> = ({ success: true } & T) | { success: false; error: string };

const MAX_FILE_BYTES = 28 * 1024 * 1024; // the server action body limit is 30 MB
const BLOCKED_EXTENSIONS = new Set(["exe", "bat", "cmd", "com", "msi", "js", "vbs", "ps1", "sh", "jar", "scr", "dll", "html", "htm", "svg"]);

// ---------- helpers ----------

function parseStorageKey(key: string | null | undefined): { bucket: string; path: string } | null {
  const m = /^storage:([^:]+):(.+)$/.exec(key || "");
  return m ? { bucket: m[1], path: m[2] } : null;
}

async function storeDmsBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  workspaceId: string,
  folderId: string,
  documentKey: string
) {
  if (!buffer || buffer.length === 0) throw new Error("Choose a file to upload.");
  if (buffer.length > MAX_FILE_BYTES) throw new Error("Files must be 28 MB or smaller.");
  const ext = (fileName.split(".").pop() || "").toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) throw new Error(`.${ext} files cannot be stored in the DMS.`);

  const checksum = createHash("sha256").update(buffer).digest("hex");
  const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "file";
  const path = `dms/${safeStorageSegment(workspaceId, "ws")}/${safeStorageSegment(folderId, "folder")}/${safeStorageSegment(
    documentKey,
    "doc"
  )}/${Date.now()}_${cleanName}`;
  const safeMime = mimeType || "application/octet-stream";
  const { error } = await supabaseAdmin.storage.from("dms-documents").upload(path, buffer, { contentType: safeMime, upsert: false });
  if (error) {
    console.error("[dms] storage upload failed:", error);
    throw new Error("Could not store the file. Please try again.");
  }
  return { storageKey: `storage:dms-documents:${path}`, path, checksum, mimeType: safeMime, size: buffer.length, fileName };
}

async function extractServerPageCount(buffer: Buffer, fileName: string, mimeType: string, clientPageCount?: unknown): Promise<number | null> {
  const isPdf = fileName.toLowerCase().endsWith(".pdf") || mimeType.toLowerCase() === "application/pdf";
  if (isPdf) {
    try {
      const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
      const pages = pdf.getPageCount();
      if (Number.isFinite(pages) && pages > 0) return pages;
    } catch {
      // Fallback to optional client-extracted count if server PDF parsing fails
    }
  }
  const n = Number(clientPageCount);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function storeDmsFile(file: File, workspaceId: string, folderId: string, documentKey: string, clientPageCount?: unknown) {
  if (!file || typeof file.arrayBuffer !== "function" || file.size === 0) throw new Error("Choose a file to upload.");
  if (file.size > MAX_FILE_BYTES) throw new Error("Files must be 28 MB or smaller.");
  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = file.type || "application/octet-stream";
  const pageCount = await extractServerPageCount(buffer, file.name, mime, clientPageCount);
  const stored = await storeDmsBuffer(buffer, file.name, mime, workspaceId, folderId, documentKey);
  return { ...stored, pageCount };
}

async function removeStoredFiles(keys: string[]) {
  const byBucket = new Map<string, string[]>();
  for (const k of keys) {
    const p = parseStorageKey(k);
    if (!p) continue;
    byBucket.set(p.bucket, [...(byBucket.get(p.bucket) || []), p.path]);
  }
  for (const [bucket, paths] of byBucket) {
    const { error } = await supabaseAdmin.storage.from(bucket).remove(paths);
    if (error) console.error(`[dms] could not remove ${paths.length} file(s) from ${bucket}:`, error);
  }
}

function toNode(
  f: any,
  counts: Map<string, number>,
  rights?: DmsRights,
  canOpen = true,
  pendingQcCounts?: Map<string, number>,
  names?: Map<string, string>
): DmsFolderNode {
  const path = String(f.path || "");
  const pendingQcCount = canOpen ? (pendingQcCounts?.get(f.id) || 0) : 0;
  const fallbackQa = !f.approval_required ? "NOT_REQUIRED" : pendingQcCount > 0 ? "PENDING" : (f.qa_status || "PENDING");
  return {
    id: f.id,
    workspaceId: f.workspace_id,
    parentId: f.parent_id,
    name: f.name,
    path,
    displayPath: f.display_path || f.name,
    colorToken: f.color_token || null,
    depth: Math.max(0, path.split(".").length - 1),
    approvalRequired: !!f.approval_required,
    inheritPermissions: f.inherit_permissions !== false,
    qaAssigneeId: f.qa_assignee_id || null,
    qaAssigneeName: f.qa_assignee_id ? names?.get(f.qa_assignee_id) || undefined : undefined,
    qaStatus: fallbackQa,
    pendingQcCount,
    renamePattern: (f.rename_pattern as DmsFolderRenamePattern | null) || null,
    documentCount: counts.get(f.id) || 0,
    canOpen,
    rights,
    children: [],
  };
}

// ---------- folders ----------

export async function resolveDefaultDmsWorkspaceAction(): Promise<{ success: boolean; workspaceId?: string; error?: string }> {
  try {
    await dmsActor();
    const wsId = await resolveWorkspaceId();
    if (!wsId) return { success: false, error: "DMS workspace not initialized." };
    return { success: true, workspaceId: wsId };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not resolve DMS workspace.") };
  }
}

export async function fetchFolderTreeAction(workspaceId?: string): Promise<{
  success: boolean;
  folders?: DmsFolderNode[];
  error?: string;
}> {
  try {
    const actor = await dmsActor();
    const wsId = await resolveWorkspaceId(workspaceId);
    if (!wsId) return { success: true, folders: [] };

    const [{ data: folders, error }, { data: rightsRows, error: rErr }, { data: docRows, error: dErr }] = await Promise.all([
      fetchAllRows(() =>
        supabaseAdmin
          .from("dms_folders")
          .select("id, workspace_id, parent_id, name, path, display_path, color_token, approval_required, inherit_permissions, rename_pattern, qa_assignee_id, qa_status")
          .eq("workspace_id", wsId)
          .is("deleted_at", null)
          .order("path", { ascending: true })
          .order("id")
      ),
      fetchAllRows(() =>
        supabaseAdmin
          .rpc("fn_dms_folder_rights_all", { p_user: actor.id, p_workspace: wsId, p_base: actor.base })
          .order("folder_id")
      ),
      fetchAllRows(() =>
        supabaseAdmin
          .from("dms_documents")
          .select("folder_id, approval_status")
          .eq("workspace_id", wsId)
          .is("deleted_at", null)
          .order("id")
      ),
    ]);
    if (error) throw error;
    if (rErr) throw rErr;
    if (dErr) throw dErr;

    const rights = new Map<string, DmsRights>(((rightsRows as any[]) || []).map((r) => [r.folder_id, r.rights]));
    const counts = new Map<string, number>();
    const pendingQcCounts = new Map<string, number>();
    for (const d of docRows || []) {
      counts.set(d.folder_id, (counts.get(d.folder_id) || 0) + 1);
      if (d.approval_status === "PENDING") {
        pendingQcCounts.set(d.folder_id, (pendingQcCounts.get(d.folder_id) || 0) + 1);
      }
    }
    const qaNames = await namesFor((folders || []).map((f: any) => f.qa_assignee_id));

    // Show folders the person can open, plus the parents needed to reach them
    const byId = new Map((folders || []).map((f: any) => [f.id, f]));
    const shown = new Set<string>();
    for (const f of folders || []) {
      if (!rights.get(f.id)?.view) continue;
      let cur: any = f;
      while (cur && !shown.has(cur.id)) {
        shown.add(cur.id);
        cur = cur.parent_id ? byId.get(cur.parent_id) : null;
      }
    }

    const nodes = new Map<string, DmsFolderNode>();
    for (const f of folders || []) {
      if (!shown.has(f.id)) continue;
      const r = rights.get(f.id);
      const canOpen = !!r?.view;
      // Document counts and QA counts only for folders the person can open
      nodes.set(f.id, toNode(f, canOpen ? counts : new Map(), r, canOpen, canOpen ? pendingQcCounts : new Map(), qaNames));
    }
    const tree: DmsFolderNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : null;
      if (parent) parent.children!.push(node);
      else tree.push(node);
    }
    return { success: true, folders: tree };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load folders."), folders: [] };
  }
}

export async function createFolderAction(params: {
  workspaceId: string;
  parentId?: string;
  name: string;
  colorToken?: string | null;
  approvalRequired?: boolean;
  qaAssigneeId?: string | null;
  replicateFromFolderId?: string;
}): Promise<{ success: boolean; folder?: DmsFolderNode; error?: string }> {
  try {
    const actor = await dmsActor();
    await assertActiveDesignQaReviewer(params.qaAssigneeId);
    let parentId = params.parentId;
    if (!isUuid(parentId)) {
      const wsId = await resolveWorkspaceId(params.workspaceId);
      const { data: root } = await supabaseAdmin
        .from("dms_folders")
        .select("id")
        .eq("workspace_id", wsId)
        .is("parent_id", null)
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      parentId = root?.id;
    }
    if (!parentId) return { success: false, error: "Choose the parent folder." };

    let parentWorkspaceId = await resolveWorkspaceId(params.workspaceId);
    if (isUuid(parentId)) {
      const { data: pFolder } = await supabaseAdmin
        .from("dms_folders")
        .select("workspace_id")
        .eq("id", parentId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!pFolder) return { success: false, error: "Choose the parent folder." };
      parentWorkspaceId = pFolder.workspace_id;
    }

    let sourceSettings: { approval_required?: boolean; auto_index_pattern?: any; rename_pattern?: any; workspace_id?: string } | null = null;
    if (isUuid(params.replicateFromFolderId)) {
      const srcRights = await folderRights(actor, params.replicateFromFolderId);
      if (!srcRights.view) {
        return { success: false, error: "You do not have permission to replicate from the selected folder." };
      }
      const { data: src } = await supabaseAdmin
        .from("dms_folders")
        .select("workspace_id, approval_required, auto_index_pattern, rename_pattern")
        .eq("id", params.replicateFromFolderId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!src || src.workspace_id !== parentWorkspaceId) {
        return { success: false, error: "Source folder for replication was not found in this workspace." };
      }
      sourceSettings = src;
    }

    const shareSettings = await readDmsShareSettings();
    const { data: id, error } = await supabaseAdmin.rpc("fn_dms_create_folder", {
      p_actor: actor.id,
      p_base: actor.base,
      p_parent: parentId,
      p_name: params.name,
      p_approval_required: sourceSettings ? !!sourceSettings.approval_required : (params.approvalRequired ?? true),
      p_inherit_permissions: shareSettings.inheritByDefault,
      p_qa_assignee: isUuid(params.qaAssigneeId) ? params.qaAssigneeId : null,
      p_color_token: params.colorToken ? String(params.colorToken).trim().toLowerCase() : null,
    });
    if (error) throw error;
    if (sourceSettings && (sourceSettings.auto_index_pattern || sourceSettings.rename_pattern)) {
      await supabaseAdmin
        .from("dms_folders")
        .update({
          auto_index_pattern: sourceSettings.auto_index_pattern || null,
          rename_pattern: sourceSettings.rename_pattern || null,
        })
        .eq("id", id as string);
    }
    const { data: f } = await supabaseAdmin
      .from("dms_folders")
      .select("id, workspace_id, parent_id, name, path, display_path, color_token, approval_required, inherit_permissions, rename_pattern, qa_assignee_id, qa_status")
      .eq("id", id)
      .single();

    const actorNames = await namesFor([actor.id]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    await notifyDmsEvent({
      folderId: id as string,
      secondaryFolderId: parentId,
      actorId: actor.id,
      actorName,
      eventCode: "DMS_FOLDER_CREATED",
      entityCode: f?.name || params.name,
      title: `Subfolder Created: ${f?.name || params.name}`,
      message: `${actorName} created folder "${f?.name || params.name}" under ${f?.display_path || "DMS"}.`,
      link: `/design/dms?folder=${encodeURIComponent(id as string)}`,
      extraUserIds: isUuid(params.qaAssigneeId) ? [params.qaAssigneeId as string] : [],
    });

    return { success: true, folder: toNode(f, new Map(), await folderRights(actor, id as string)) };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not create the folder.") };
  }
}

export async function updateFolderAction(params: {
  folderId: string;
  name?: string;
  colorToken?: string | null;
  approvalRequired?: boolean;
  qaAssigneeId?: string | null;
  renamePattern?: DmsFolderRenamePattern | null;
}): Promise<Result<{ propagatedChildren?: number }>> {
  try {
    const actor = await dmsActor();
    let propagatedChildren = 0;
    let renamedMeta: { renamed?: boolean; old_name?: string; new_name?: string } | null = null;
    if (params.name !== undefined || params.approvalRequired !== undefined || params.colorToken !== undefined) {
      const { data: rpcRes, error } = await supabaseAdmin.rpc("fn_dms_update_folder", {
        p_actor: actor.id,
        p_base: actor.base,
        p_folder: params.folderId,
        p_name: params.name ?? null,
        p_approval_required: params.approvalRequired ?? null,
        p_color_token: params.colorToken === null ? "__CLEAR__" : (params.colorToken ?? null),
      });
      if (error) throw error;
      if (rpcRes && typeof rpcRes === "object") {
        renamedMeta = rpcRes as any;
        propagatedChildren = Number((rpcRes as any).propagated_children || 0);
      }
      if (params.approvalRequired !== undefined) {
        const nextQaStatus = params.approvalRequired ? "PENDING" : "NOT_REQUIRED";
        await supabaseAdmin
          .from("dms_folders")
          .update({ qa_status: nextQaStatus, updated_at: new Date().toISOString() })
          .eq("id", params.folderId);
      }
    }
    if (params.qaAssigneeId !== undefined) {
      const fr = await folderRights(actor, params.folderId);
      if (!fr.admin && !fr.manage) return { success: false, error: "You cannot assign QA reviewers for this folder." };
      await assertActiveDesignQaReviewer(params.qaAssigneeId);
      const nextAssignee = isUuid(params.qaAssigneeId) ? params.qaAssigneeId : null;
      const { error: qaErr } = await supabaseAdmin
        .from("dms_folders")
        .update({ qa_assignee_id: nextAssignee, updated_at: new Date().toISOString() })
        .eq("id", params.folderId);
      if (qaErr) throw qaErr;
    }
    if (params.renamePattern !== undefined) {
      const fr = await folderRights(actor, params.folderId);
      if (!fr.admin && !fr.manage) return { success: false, error: "You cannot change download rename settings for this folder." };
      const clean =
        params.renamePattern && params.renamePattern.parts?.length
          ? {
              separator: (["_", "-", "."].includes(String(params.renamePattern.separator)) ? params.renamePattern.separator : "_") as "_" | "-" | ".",
              parts: params.renamePattern.parts.map((p) => String(p).trim()).filter(Boolean).slice(0, 5),
            }
          : null;
      const { error: rpErr } = await supabaseAdmin
        .from("dms_folders")
        .update({ rename_pattern: clean, updated_at: new Date().toISOString() })
        .eq("id", params.folderId);
      if (rpErr) throw rpErr;
    }

    const { data: fInfo } = await supabaseAdmin
      .from("dms_folders")
      .select("name, display_path, parent_id")
      .eq("id", params.folderId)
      .maybeSingle();
    const actorNames = await namesFor([actor.id]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    const folderLabel = fInfo?.name || renamedMeta?.new_name || "Folder";
    const isRename = Boolean(renamedMeta?.renamed);
    await notifyDmsEvent({
      folderId: params.folderId,
      secondaryFolderId: fInfo?.parent_id || null,
      actorId: actor.id,
      actorName,
      eventCode: isRename ? "DMS_FOLDER_RENAMED" : "DMS_FOLDER_UPDATED",
      entityCode: folderLabel,
      title: isRename
        ? `Folder Renamed: ${renamedMeta?.old_name} → ${folderLabel}`
        : `Folder Updated: ${folderLabel}`,
      message: isRename
        ? `${actorName} renamed "${renamedMeta?.old_name}" to "${folderLabel}"${propagatedChildren > 0 ? ` (propagated hierarchy across ${propagatedChildren} subfolder(s))` : ""}.`
        : `${actorName} updated settings for folder "${folderLabel}".`,
      link: `/design/dms?folder=${encodeURIComponent(params.folderId)}`,
      extraUserIds: isUuid(params.qaAssigneeId) ? [params.qaAssigneeId as string] : [],
    });

    return { success: true, propagatedChildren };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not update the folder.") };
  }
}

export async function deleteFolderAction(folderId: string): Promise<Result> {
  try {
    const actor = await dmsActor();
    const { data: meta } = await supabaseAdmin
      .from("dms_folders")
      .select("name, parent_id, display_path")
      .eq("id", folderId)
      .maybeSingle();
    const { error } = await supabaseAdmin.rpc("fn_dms_delete_folder", { p_actor: actor.id, p_base: actor.base, p_folder: folderId });
    if (error) throw error;

    const actorNames = await namesFor([actor.id]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    await notifyDmsEvent({
      folderId: meta?.parent_id || undefined,
      actorId: actor.id,
      actorName,
      eventCode: "DMS_FOLDER_DELETED",
      entityCode: meta?.name || "Folder",
      title: `Folder Deleted: ${meta?.name || "Folder"}`,
      message: `${actorName} deleted folder "${meta?.display_path || meta?.name || folderId}".`,
      link: meta?.parent_id ? `/design/dms?folder=${encodeURIComponent(meta.parent_id)}` : "/design/dms",
    });

    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not delete the folder.") };
  }
}

// ---------- documents ----------

export async function fetchFolderDocumentsAction(params: {
  folderId: string;
  limit?: number;
  offset?: number;
  searchQuery?: string;
  searchScope?: "THIS" | "SUBFOLDERS" | "ALL";
  docTypeId?: string;
  statusFilter?: string;
}): Promise<{
  success: boolean;
  documents?: DmsDocumentSummary[];
  listFields?: { id: string; label: string; groupName: string }[];
  totalCount?: number;
  folderRights?: DmsRights;
  error?: string;
}> {
  try {
    const actor = await dmsActor();
    if (!isUuid(params.folderId)) return { success: true, documents: [], totalCount: 0 };

    const limit = Math.min(Math.max(params.limit || 50, 1), 200);
    const offset = Math.max(params.offset || 0, 0);
    const qLower = (params.searchQuery || "").trim().toLowerCase();
    const effectiveScope: "THIS" | "SUBFOLDERS" | "ALL" = qLower
      ? params.searchScope || "SUBFOLDERS"
      : "THIS";

    // Start independent folder rights + field metadata queries in parallel
    const metaPromise = Promise.all([
      resolveUserDesignDepartmentId(actor.id),
      supabaseAdmin
        .from("dms_field_groups")
        .select("id, name, is_common, is_active")
        .is("deleted_at", null)
        .eq("is_active", true),
      supabaseAdmin.from("dms_field_group_departments").select("field_group_id, department_id"),
      supabaseAdmin
        .from("dms_field_definitions")
        .select("id, field_group_id, field_label, sort_order, is_active, show_in_list")
        .is("deleted_at", null)
        .eq("is_active", true)
        .eq("show_in_list", true)
        .order("sort_order", { ascending: true })
        .order("field_label", { ascending: true }),
    ]);

    const [fr, allFoldersRes] = await Promise.all([
      folderRights(actor, params.folderId),
      effectiveScope === "SUBFOLDERS" || effectiveScope === "ALL"
        ? supabaseAdmin.from("dms_folders").select("id, parent_id, name").is("deleted_at", null)
        : Promise.resolve({ data: null as any[] | null }),
    ]);
    if (!fr.view) return { success: false, error: "You don't have access to this folder.", documents: [] };

    // Build folder scope IDs (supports THIS folder, + SUBFOLDERS, or ALL DMS)
    let scopedFolderIds: string[] = [params.folderId];
    const folderNameMap = new Map<string, string>();
    if (effectiveScope === "SUBFOLDERS" || effectiveScope === "ALL") {
      const rowsF = allFoldersRes.data || [];
      for (const f of rowsF) folderNameMap.set(String(f.id), String(f.name || ""));
      if (effectiveScope === "SUBFOLDERS") {
        const childrenByParent = new Map<string, string[]>();
        for (const f of rowsF) {
          const pid = f.parent_id ? String(f.parent_id) : "";
          if (!pid) continue;
          const arr = childrenByParent.get(pid) || [];
          arr.push(String(f.id));
          childrenByParent.set(pid, arr);
        }
        const seen = new Set<string>([params.folderId]);
        const stack = [params.folderId];
        while (stack.length > 0) {
          const cur = stack.pop()!;
          for (const ch of childrenByParent.get(cur) || []) {
            if (!seen.has(ch)) {
              seen.add(ch);
              stack.push(ch);
            }
          }
        }
        scopedFolderIds = Array.from(seen);
      }
    }

    const { data: tagRows } = effectiveScope === "ALL"
      ? { data: [] as any[] }
      : await supabaseAdmin
          .from("dms_document_folder_tags")
          .select("document_id")
          .in("folder_id", scopedFolderIds)
          .limit(300);
    const taggedIds = Array.from(
      new Set((tagRows || []).map((t: any) => String(t.document_id)).filter(Boolean))
    ).slice(0, 300);

    const visible: any[] = [];
    let exhausted = false;

    if (!qLower) {
      // Standard browse mode (fast paginated SQL, zero .or() conflict)
      const batchSize = Math.max(limit, 60);
      let sqlOffset = 0;
      while (visible.length < offset + limit) {
        let qBuilder = supabaseAdmin
          .from("dms_documents")
          .select(`${DOC_SELECT}, is_private`)
          .is("deleted_at", null)
          .order("updated_at", { ascending: false });
        if (taggedIds.length > 0) {
          qBuilder = qBuilder.or(`folder_id.eq.${params.folderId},id.in.(${taggedIds.join(",")})`);
        } else {
          qBuilder = qBuilder.eq("folder_id", params.folderId);
        }
        if (isUuid(params.docTypeId)) qBuilder = qBuilder.eq("doc_type_id", params.docTypeId);
        if (params.statusFilter && ["PENDING", "APPROVED", "REJECTED"].includes(params.statusFilter)) {
          qBuilder = qBuilder.eq("approval_status", params.statusFilter);
        }
        const { data: chunk, error } = await qBuilder.range(sqlOffset, sqlOffset + batchSize - 1);
        if (error) throw error;
        const chunkRows = chunk || [];
        if (chunkRows.length === 0) {
          exhausted = true;
          break;
        }
        const rights = await documentRightsMany(actor, chunkRows.map((r: any) => r.id));
        for (const r of chunkRows) {
          if (rights.get(r.id)?.view && (!r.is_private || r.created_by === actor.id || actor.base.admin)) {
            visible.push({ ...r, _rights: rights.get(r.id) });
          }
        }
        if (chunkRows.length < batchSize) {
          exhausted = true;
          break;
        }
        sqlOffset += batchSize;
      }
    } else {
      // Unified string search mode — NEVER overwrites folder .or()!
      // Searches title, filename, reference_number, status, doc-set type, folder name, uploader, AND all custom index fields.
      let qBuilder = supabaseAdmin
        .from("dms_documents")
        .select(`${DOC_SELECT}, is_private`)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false });
      if (effectiveScope !== "ALL") {
        if (taggedIds.length > 0) {
          qBuilder = qBuilder.or(`folder_id.in.(${scopedFolderIds.join(",")}),id.in.(${taggedIds.join(",")})`);
        } else {
          qBuilder = qBuilder.in("folder_id", scopedFolderIds);
        }
      }
      if (isUuid(params.docTypeId)) qBuilder = qBuilder.eq("doc_type_id", params.docTypeId);
      if (params.statusFilter && ["PENDING", "APPROVED", "REJECTED"].includes(params.statusFilter)) {
        qBuilder = qBuilder.eq("approval_status", params.statusFilter);
      }

      const { data: candidates, error } = await qBuilder.range(0, 999);
      if (error) throw error;
      const candRows = candidates || [];
      const candIds = candRows.map((r: any) => String(r.id));

      const [rights, candNames, candFieldsRes] = await Promise.all([
        documentRightsMany(actor, candIds),
        namesFor(candRows.map((r: any) => r.created_by)),
        candIds.length > 0
          ? supabaseAdmin
              .from("dms_field_values")
              .select("document_id, text_value, number_value, date_value, json_value")
              .in("document_id", candIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const fieldTextByDoc = new Map<string, string>();
      for (const fv of candFieldsRes.data || []) {
        const docId = String(fv.document_id);
        const val =
          fv.text_value ??
          (fv.number_value !== null ? String(fv.number_value) : null) ??
          fv.date_value ??
          (fv.json_value !== null ? (fv.json_value ? "yes" : "no") : "");
        if (!val) continue;
        fieldTextByDoc.set(docId, `${fieldTextByDoc.get(docId) || ""} ${String(val)}`);
      }

      for (const r of candRows) {
        const rt = rights.get(r.id);
        if (!rt?.view || (r.is_private && r.created_by !== actor.id && !actor.base.admin)) continue;
        const dtObj = Array.isArray(r.dms_doc_types) ? r.dms_doc_types[0] : r.dms_doc_types;
        const haystack = [
          r.title,
          r.original_file_name,
          r.reference_number,
          r.approval_status,
          dtObj?.name,
          dtObj?.code,
          folderNameMap.get(String(r.folder_id)),
          candNames.get(String(r.created_by)),
          fieldTextByDoc.get(String(r.id)),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (haystack.includes(qLower)) {
          visible.push({ ...r, _rights: rt });
        }
      }
      exhausted = true;
    }

    const page = visible.slice(offset, offset + limit);
    const pageDocIds = page.map((r: any) => String(r.id));

    const [names, [userDeptId, listGroupRes, listDeptMapsRes, listFieldDefsRes]] = await Promise.all([
      namesFor(
        page.flatMap((r: any) => {
          const l = Array.isArray(r.dms_document_locks) ? r.dms_document_locks[0] : r.dms_document_locks;
          return [r.created_by, l?.locked_by];
        })
      ),
      metaPromise,
    ]);

    const deptIdsByGroup = new Map<string, string[]>();
    for (const m of listDeptMapsRes.data || []) {
      const gid = String(m.field_group_id);
      const arr = deptIdsByGroup.get(gid) || [];
      arr.push(String(m.department_id));
      deptIdsByGroup.set(gid, arr);
    }
    const allowedGroupName = new Map<string, string>();
    for (const g of listGroupRes.data || []) {
      const gid = String(g.id);
      const depts = deptIdsByGroup.get(gid) || [];
      const ok = actor.base.admin || Boolean(g.is_common) || (userDeptId ? depts.includes(userDeptId) : false);
      if (ok) allowedGroupName.set(gid, String(g.name || ""));
    }
    const listFields = (listFieldDefsRes.data || [])
      .filter((f: any) => allowedGroupName.has(String(f.field_group_id)))
      .map((f: any) => ({
        id: String(f.id),
        label: String(f.field_label || "Field"),
        groupName: allowedGroupName.get(String(f.field_group_id)) || "",
      }));

    const fieldValuesByDoc = new Map<string, Record<string, string>>();
    if (listFields.length > 0 && pageDocIds.length > 0) {
      const { data: fvals } = await supabaseAdmin
        .from("dms_field_values")
        .select("document_id, field_definition_id, text_value, number_value, date_value, json_value")
        .in("document_id", pageDocIds)
        .in("field_definition_id", listFields.map((f) => f.id));
      for (const v of fvals || []) {
        const docId = String(v.document_id);
        const val =
          v.text_value ??
          (v.number_value !== null ? String(v.number_value) : null) ??
          v.date_value ??
          (v.json_value !== null ? (v.json_value ? "Yes" : "No") : "");
        const rec = fieldValuesByDoc.get(docId) || {};
        rec[String(v.field_definition_id)] = String(val ?? "");
        fieldValuesByDoc.set(docId, rec);
      }
    }

    return {
      success: true,
      documents: page.map((r: any) => ({
        ...summarize(r, r._rights, actor.id, names),
        fieldValues: fieldValuesByDoc.get(String(r.id)) || {},
      })),
      listFields,
      // Never expose raw SQL count that includes restricted/private files.
      totalCount: exhausted ? visible.length : visible.length + 1,
      folderRights: fr,
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load documents."), documents: [] };
  }
}

export async function fetchDocumentDetailAction(documentId: string): Promise<
  Result<{
    document: DmsDocumentSummary;
    versions: DmsVersionItem[];
    fields: {
      id: string;
      label: string;
      value: string;
      groupName?: string;
      dataType?: string;
      isRequired?: boolean;
      placeholder?: string;
      defaultValue?: string;
      dropdownOptions?: string[];
      rawBoolean?: boolean;
    }[];
    activity: DmsActivityItem[];
    folderName: string;
  }>
> {
  try {
    const actor = await dmsActor();
    if (!isUuid(documentId)) return { success: false, error: "Document not found." };
    const rights = await documentRights(actor, documentId);
    if (!rights.view) return { success: false, error: "You don't have access to this document." };

    const { data: row, error } = await supabaseAdmin.from("dms_documents").select(`${DOC_SELECT}, workspace_id`).eq("id", documentId).single();
    if (error) throw error;

    const [
      { data: versions },
      { data: qc },
      { data: values },
      { data: activity },
      { data: folder },
      hidden,
      userDeptId,
      { data: fgRows },
      { data: fgDeptMaps },
      { data: allFieldDefs },
    ] = await Promise.all([
      supabaseAdmin
        .from("dms_document_versions")
        .select("id, version_no, file_name, file_size_bytes, page_count, mime_type, change_note, uploaded_by, created_at")
        .eq("document_id", documentId)
        .order("version_no", { ascending: false }),
      supabaseAdmin.from("dms_qc_approvals").select("version_no, status, decision_comment, decided_by").eq("document_id", documentId),
      supabaseAdmin
        .from("dms_field_values")
        .select("field_definition_id, text_value, number_value, date_value, json_value, dms_field_definitions ( field_label, data_type, is_required, default_value, placeholder, dropdown_options, show_in_detail, sort_order, dms_field_groups ( name ) )")
        .eq("document_id", documentId),
      supabaseAdmin
        .from("dms_audit_logs")
        .select("action, actor_id, actor_email, details, created_at")
        .eq("entity_type", "DOCUMENT")
        .eq("entity_id", documentId)
        .order("created_at", { ascending: false })
        .limit(50),
      supabaseAdmin.from("dms_folders").select("name").eq("id", row.folder_id).maybeSingle(),
      hiddenFieldIds(actor, row.workspace_id),
      resolveUserDesignDepartmentId(actor.id),
      supabaseAdmin
        .from("dms_field_groups")
        .select("id, name, is_common, is_active")
        .is("deleted_at", null)
        .eq("is_active", true)
        .order("name"),
      supabaseAdmin.from("dms_field_group_departments").select("field_group_id, department_id"),
      supabaseAdmin
        .from("dms_field_definitions")
        .select("id, field_group_id, field_label, data_type, is_required, default_value, placeholder, dropdown_options, sort_order, show_in_detail, show_on_upload, is_active")
        .is("deleted_at", null)
        .eq("is_active", true)
        .eq("show_on_upload", true)
        .order("sort_order", { ascending: true })
        .order("field_label", { ascending: true }),
    ]);

    const qcByVersion = new Map((qc || []).map((q: any) => [q.version_no, q]));
    const lockRow = Array.isArray(row.dms_document_locks) ? row.dms_document_locks[0] : row.dms_document_locks;
    const names = await namesFor([
      row.created_by,
      lockRow?.locked_by,
      ...(versions || []).map((v: any) => v.uploaded_by),
      ...(qc || []).map((q: any) => q.decided_by),
      ...(activity || []).map((a: any) => a.actor_id),
    ]);

    // Build visible field-group map (same rules as fetchDocTypesAndFieldsAction)
    const fgDeptIds = new Map<string, string[]>();
    for (const m of fgDeptMaps || []) {
      const gid = String(m.field_group_id);
      const list = fgDeptIds.get(gid) || [];
      list.push(String(m.department_id));
      fgDeptIds.set(gid, list);
    }
    const allowedGroupNameById = new Map<string, string>();
    for (const g of fgRows || []) {
      const gid = String(g.id);
      const mapped = fgDeptIds.get(gid) || [];
      const visibleToActor =
        actor.base.admin ||
        Boolean(g.is_common) ||
        (userDeptId ? mapped.includes(userDeptId) : false);
      if (visibleToActor) allowedGroupNameById.set(gid, String(g.name || ""));
    }

    // Merge saved values with ALL allowed upload field definitions so blank/unfilled fields remain visible
    const savedById = new Map<string, any>();
    for (const v of values || []) {
      savedById.set(String(v.field_definition_id), v);
    }

    const mergedFields: {
      id: string;
      label: string;
      value: string;
      groupName?: string;
      dataType?: string;
      isRequired?: boolean;
      placeholder?: string;
      defaultValue?: string;
      dropdownOptions?: string[];
      rawBoolean?: boolean;
      sortOrder: number;
    }[] = [];
    const seenFieldIds = new Set<string>();

    // 1. Saved field values first (respecting hidden / show_in_detail)
    for (const v of values || []) {
      const fid = String(v.field_definition_id);
      if (hidden.has(fid)) continue;
      const def = Array.isArray(v.dms_field_definitions) ? v.dms_field_definitions[0] : v.dms_field_definitions;
      if (def?.show_in_detail === false) continue;
      const grp = Array.isArray(def?.dms_field_groups) ? def.dms_field_groups[0] : def?.dms_field_groups;
      const dataType = def?.data_type ? String(def.data_type).toUpperCase() : "TEXT";
      const rawOpts = def?.dropdown_options;
      const dropdownOptions = Array.isArray(rawOpts)
        ? rawOpts.map((o: unknown) => String(o))
        : undefined;
      const value =
        v.text_value ??
        (v.number_value !== null ? String(v.number_value) : null) ??
        v.date_value ??
        (v.json_value !== null ? (v.json_value ? "Yes" : "No") : "");
      seenFieldIds.add(fid);
      mergedFields.push({
        id: fid,
        label: def?.field_label || "Field",
        value: String(value ?? ""),
        groupName: grp?.name ? String(grp.name) : undefined,
        dataType,
        isRequired: Boolean(def?.is_required),
        placeholder: def?.placeholder ? String(def.placeholder) : undefined,
        defaultValue: def?.default_value ? String(def.default_value) : undefined,
        dropdownOptions,
        rawBoolean: dataType === "BOOLEAN" ? Boolean(v.json_value) : undefined,
        sortOrder: Number(def?.sort_order ?? 0),
      });
    }

    // 2. Append any allowed upload field definitions that have no saved value yet (render blank)
    for (const def of allFieldDefs || []) {
      const fid = String(def.id);
      if (seenFieldIds.has(fid) || hidden.has(fid) || savedById.has(fid)) continue;
      if (def.show_in_detail === false) continue;
      const gid = String(def.field_group_id);
      if (!allowedGroupNameById.has(gid)) continue;
      const dataType = def.data_type ? String(def.data_type).toUpperCase() : "TEXT";
      const dropdownOptions = Array.isArray(def.dropdown_options)
        ? def.dropdown_options.map((o: unknown) => String(o))
        : undefined;
      seenFieldIds.add(fid);
      mergedFields.push({
        id: fid,
        label: String(def.field_label || "Field"),
        value: "",
        groupName: allowedGroupNameById.get(gid) || undefined,
        dataType,
        isRequired: Boolean(def.is_required),
        placeholder: def.placeholder ? String(def.placeholder) : undefined,
        defaultValue: def.default_value ? String(def.default_value) : undefined,
        dropdownOptions,
        rawBoolean: dataType === "BOOLEAN" ? false : undefined,
        sortOrder: Number(def.sort_order ?? 0),
      });
    }

    mergedFields.sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));

    return {
      success: true,
      document: summarize(row, rights, actor.id, names),
      folderName: folder?.name || "",
      versions: (versions || []).map((v: any) => {
        const q: any = qcByVersion.get(v.version_no);
        return {
          id: v.id,
          versionNo: v.version_no,
          fileName: v.file_name,
          fileSizeBytes: Number(v.file_size_bytes || 0),
          pageCount: v.page_count != null ? Number(v.page_count) : null,
          mimeType: v.mime_type,
          changeNote: v.change_note,
          uploadedByName: names.get(v.uploaded_by) || "",
          uploadedByMe: v.uploaded_by === actor.id,
          createdAt: v.created_at,
          qcStatus: q?.status || null,
          qcComment: q?.decision_comment || null,
          qcByName: q?.decided_by ? names.get(q.decided_by) || null : null,
        };
      }),
      fields: mergedFields.map(({ sortOrder: _sortOrder, ...rest }) => rest),
      activity: (activity || []).map((a: any) => {
        const resolved = a.actor_id ? names.get(a.actor_id) || "" : "";
        const emailFallback =
          !resolved && a.actor_email
            ? String(a.actor_email)
                .split("@")[0]
                .replace(/[._-]+/g, " ")
                .replace(/\b\w/g, (c) => c.toUpperCase())
            : "";
        return {
          action: a.action,
          actorName: resolved || emailFallback || "System",
          actorEmail: a.actor_email,
          details: a.details || {},
          createdAt: a.created_at,
        };
      }),
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load the document.") };
  }
}

export async function fetchDocTypesAndFieldsAction(
  workspaceId?: string,
  opts?: { filterForDepartment?: boolean }
): Promise<{
  success: boolean;
  docTypes?: DmsDocTypeItem[];
  allDocTypes?: DmsDocTypeItem[];
  departments?: { id: string; code: string; name: string }[];
  userDepartmentId?: string | null;
  userDepartmentName?: string | null;
  isAdmin?: boolean;
  error?: string;
}> {
  try {
    const actor = await dmsActor();
    const wsId = await resolveWorkspaceId(workspaceId);
    const [{ data: types, error }, { data: fields }, hidden, { data: deptMaps }, { data: depts }, userDeptId, { data: fgRows }, { data: fgDeptMaps }] = await Promise.all([
      supabaseAdmin
        .from("dms_doc_types")
        .select("id, code, name, description, is_common")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("name"),
      supabaseAdmin
        .from("dms_field_definitions")
        .select("id, field_group_id, field_key, field_label, data_type, is_required, default_value, placeholder, dropdown_options, sort_order, show_on_upload, is_active")
        .is("deleted_at", null)
        .eq("is_active", true)
        .eq("show_on_upload", true)
        .order("sort_order", { ascending: true })
        .order("field_label", { ascending: true }),
      wsId ? hiddenFieldIds(actor, wsId) : Promise.resolve(new Set<string>()),
      supabaseAdmin.from("dms_doc_type_departments").select("doc_type_id, department_id"),
      supabaseAdmin
        .from("design_departments")
        .select("id, code, name")
        .eq("is_deleted", false)
        .eq("is_active", true)
        .order("sort_order")
        .order("name"),
      resolveUserDesignDepartmentId(actor.id),
      supabaseAdmin
        .from("dms_field_groups")
        .select("id, name, is_common, is_active")
        .is("deleted_at", null)
        .eq("is_active", true)
        .order("name"),
      supabaseAdmin.from("dms_field_group_departments").select("field_group_id, department_id"),
    ]);
    if (error) throw error;

    const deptById = new Map<string, { id: string; code: string; name: string }>(
      (depts || []).map((d: any) => [String(d.id), { id: d.id, code: d.code || "", name: d.name }])
    );
    const deptIdsByDocType = new Map<string, string[]>();
    for (const m of deptMaps || []) {
      const list = deptIdsByDocType.get(m.doc_type_id) || [];
      list.push(m.department_id);
      deptIdsByDocType.set(m.doc_type_id, list);
    }

    const fgDeptIds = new Map<string, string[]>();
    for (const m of fgDeptMaps || []) {
      const gid = String(m.field_group_id);
      const list = fgDeptIds.get(gid) || [];
      list.push(String(m.department_id));
      fgDeptIds.set(gid, list);
    }
    const allowedGroupNameById = new Map<string, string>();
    for (const g of fgRows || []) {
      const gid = String(g.id);
      const mapped = fgDeptIds.get(gid) || [];
      const visibleToActor =
        actor.base.admin ||
        Boolean(g.is_common) ||
        (userDeptId ? mapped.includes(userDeptId) : false);
      if (visibleToActor) allowedGroupNameById.set(gid, String(g.name || ""));
    }

    const defs: DmsFieldDefinitionItem[] = (fields || [])
      .filter((f: any) => !hidden.has(f.id) && allowedGroupNameById.has(String(f.field_group_id)))
      .map((f: any) => ({
        id: f.id,
        fieldKey: f.field_key,
        fieldLabel: f.field_label,
        dataType: String(f.data_type || "TEXT").toUpperCase() as DmsFieldDefinitionItem["dataType"],
        isRequired: !!f.is_required,
        defaultValue: f.default_value || undefined,
        placeholder: f.placeholder || undefined,
        dropdownOptions: Array.isArray(f.dropdown_options) ? f.dropdown_options : [],
        fieldGroupId: String(f.field_group_id),
        fieldGroupName: allowedGroupNameById.get(String(f.field_group_id)) || undefined,
        sortOrder: Number(f.sort_order ?? 0),
      }));

    const allDocTypes: DmsDocTypeItem[] = (types || []).map((t: any) => {
      const mappedIds = deptIdsByDocType.get(t.id) || [];
      return {
        id: t.id,
        code: t.code,
        name: t.name,
        description: t.description,
        isCommon: Boolean(t.is_common),
        departmentIds: mappedIds,
        departmentNames: mappedIds.map((did) => deptById.get(did)?.name).filter(Boolean) as string[],
        fieldDefinitions: defs,
      };
    });

    const filteredDocTypes =
      opts?.filterForDepartment && !actor.base.admin
        ? allDocTypes.filter((dt) => {
            if (dt.isCommon) return true;
            if (!userDeptId) return false;
            return (dt.departmentIds || []).includes(userDeptId);
          })
        : allDocTypes;

    return {
      success: true,
      docTypes: filteredDocTypes,
      allDocTypes,
      departments: (depts || []).map((d: any) => ({ id: d.id, code: d.code || "", name: d.name })),
      userDepartmentId: userDeptId,
      userDepartmentName: userDeptId ? deptById.get(userDeptId)?.name || null : null,
      isAdmin: actor.base.admin,
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load document types."), docTypes: [] };
  }
}

export async function createDocTypeAction(params: {
  name: string;
  code?: string;
  description?: string;
  workspaceId?: string;
  departmentIds?: string[];
  isCommon?: boolean;
}): Promise<{ success: boolean; docType?: DmsDocTypeItem; error?: string }> {
  try {
    const actor = await dmsActor();
    if (!actor.base.masters) return { success: false, error: "Your Design access doesn't allow you to manage Design masters." };
    const name = params.name.trim();
    if (!name) return { success: false, error: "Document type name is required." };
    const code = (params.code?.trim() || name).toUpperCase().replace(/[^A-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
    if (!code) return { success: false, error: "Give the document type a code using letters or numbers." };

    const validDeptIds = Array.from(new Set((params.departmentIds || []).filter((id) => isUuid(id))));
    const isCommon = Boolean(params.isCommon);

    const { data, error } = await supabaseAdmin
      .from("dms_doc_types")
      .insert({ name, code, description: params.description?.trim() || null, is_active: true, is_common: isCommon })
      .select("id, code, name, description, is_common")
      .single();
    if (error) {
      if (error.code === "23505") return { success: false, error: `A document type with code ${code} already exists.` };
      throw error;
    }

    if (validDeptIds.length > 0) {
      await supabaseAdmin.from("dms_doc_type_departments").insert(
        validDeptIds.map((departmentId) => ({ doc_type_id: data.id, department_id: departmentId }))
      );
    }

    const { data: deptRows } = validDeptIds.length
      ? await supabaseAdmin.from("design_departments").select("id, name").in("id", validDeptIds)
      : { data: [] as any[] };

    await supabaseAdmin.rpc("fn_dms_audit", {
      p_actor: actor.id,
      p_action: "DOC_TYPE_CREATED",
      p_entity_type: "DOC_TYPE",
      p_entity_id: data.id,
      p_details: { code, name, isCommon, departmentIds: validDeptIds },
    });
    return {
      success: true,
      docType: {
        id: data.id,
        code: data.code,
        name: data.name,
        description: data.description,
        isCommon: Boolean(data.is_common),
        departmentIds: validDeptIds,
        departmentNames: (deptRows || []).map((d: any) => d.name),
        fieldDefinitions: [],
      },
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not create the document type.") };
  }
}

/** Updates the Design Departments mapped to a DMS Document Type (and its Common-for-All flag). */
export async function saveDocTypeDepartmentsAction(params: {
  docTypeId: string;
  departmentIds: string[];
  isCommon: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await dmsActor();
    if (!actor.base.masters) {
      return { success: false, error: "Your Design access doesn't allow you to manage Design masters." };
    }
    if (!isUuid(params.docTypeId)) {
      return { success: false, error: "Invalid document type ID." };
    }
    const validDeptIds = Array.from(new Set((params.departmentIds || []).filter((id) => isUuid(id))));
    const isCommon = Boolean(params.isCommon);

    const { error: uErr } = await supabaseAdmin
      .from("dms_doc_types")
      .update({ is_common: isCommon })
      .eq("id", params.docTypeId);
    if (uErr) throw uErr;

    await supabaseAdmin.from("dms_doc_type_departments").delete().eq("doc_type_id", params.docTypeId);
    if (validDeptIds.length > 0) {
      const { error: iErr } = await supabaseAdmin
        .from("dms_doc_type_departments")
        .insert(validDeptIds.map((departmentId) => ({ doc_type_id: params.docTypeId, department_id: departmentId })));
      if (iErr) throw iErr;
    }

    await supabaseAdmin.rpc("fn_dms_audit", {
      p_actor: actor.id,
      p_action: "DOC_TYPE_DEPARTMENTS_UPDATED",
      p_entity_type: "DOC_TYPE",
      p_entity_id: params.docTypeId,
      p_details: { isCommon, departmentIds: validDeptIds },
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not update document type department mapping.") };
  }
}

export async function checkFolderDuplicateFileAction(params: {
  folderId: string;
  fileName: string;
}): Promise<Result<{ exists: boolean; documentId?: string; currentVersionNo?: number; title?: string }>> {
  try {
    const actor = await dmsActor();
    if (!isUuid(params.folderId) || !params.fileName?.trim()) return { success: true, exists: false };
    const fr = await folderRights(actor, params.folderId);
    if (!fr.view) return { success: false, error: "Access denied." };
    const { data: dup } = await supabaseAdmin
      .from("dms_documents")
      .select("id, title, current_version_no")
      .eq("folder_id", params.folderId)
      .ilike("original_file_name", params.fileName.trim())
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    if (!dup) return { success: true, exists: false };
    return { success: true, exists: true, documentId: dup.id, currentVersionNo: dup.current_version_no, title: dup.title };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not check file name.") };
  }
}

/**
 * Upload a file and index it as a new document in one step (v1), OR if a document with
 * the same filename already exists in this folder, automatically check in a new version
 * (v2, v3, ...) requiring both `whatChanged` and `remark`.
 */
export async function addDmsDocumentAction(formData: FormData): Promise<Result<{ documentId: string; approvalStatus: string; versionNo?: number; isNewVersion?: boolean }>> {
  let storedKey: string | null = null;
  try {
    const actor = await dmsActor();
    const folderId = String(formData.get("folderId") || "");
    const docTypeId = String(formData.get("docTypeId") || "");
    if (!isUuid(folderId)) return { success: false, error: "Choose a folder." };
    if (!isUuid(docTypeId)) return { success: false, error: "Choose a document type." };

    const fr = await folderRights(actor, folderId);
    if (!fr.upload) return { success: false, error: "You cannot add documents to this folder." };
    const { data: folder } = await supabaseAdmin.from("dms_folders").select("workspace_id").eq("id", folderId).is("deleted_at", null).maybeSingle();
    if (!folder) return { success: false, error: "Folder not found." };

    let fieldValues: Record<string, unknown> = {};
    let masterRecordIds: string[] = [];
    try {
      fieldValues = JSON.parse(String(formData.get("fieldValues") || "{}")) || {};
      masterRecordIds = (JSON.parse(String(formData.get("masterRecordIds") || "[]")) || []).filter(isUuid);
    } catch {
      return { success: false, error: "The index fields could not be read." };
    }

    const file = formData.get("file") as File | null;
    const rawRefNo = String(formData.get("referenceNumber") || "").trim();
    if (rawRefNo.length > 100) {
      return { success: false, error: "Document reference number cannot exceed 100 characters." };
    }
    const rawSplitRanges = String(formData.get("splitPageRanges") || "").trim();
    const rawDocPerms = formData.get("documentPermissions");
    let parsedDocPerms: any[] = [];
    if (rawDocPerms) {
      try {
        const parsed = JSON.parse(String(rawDocPerms));
        if (Array.isArray(parsed) && parsed.length > 0) {
          const shareSettings = await readDmsShareSettings();
          if (!shareSettings.allowDocumentRestriction) {
            return { success: false, error: "Document-level permission restriction is disabled in Share Settings." };
          }
          for (const g of parsed) {
            if (g.userId && !shareSettings.document.userWise) return { success: false, error: "User-wise document sharing is disabled." };
            if (g.groupId && !shareSettings.document.groupWise) return { success: false, error: "Group-wise document sharing is disabled." };
            if (g.departmentId && !shareSettings.document.departmentWise) return { success: false, error: "Department-wise document sharing is disabled." };
          }
          parsedDocPerms = parsed;
        }
      } catch {
        // Ignore malformed optional RBAC payload
      }
    }

    // Split PDF Set mode: parse & validate page ranges, extract separate PDF documents
    if (rawSplitRanges) {
      if (!file || !file.name.toLowerCase().endsWith(".pdf")) {
        return { success: false, error: "Split PDF Set requires a .pdf file." };
      }
      if (file.size === 0 || file.size > MAX_FILE_BYTES) {
        return { success: false, error: "PDF file must be between 1 byte and 28 MB." };
      }
      const rangeTokens = rawSplitRanges.split(",").map((s) => s.trim()).filter(Boolean);
      if (rangeTokens.length === 0 || rangeTokens.length > 25) {
        return { success: false, error: "Specify between 1 and 25 comma-separated page ranges (e.g. 1-5, 6-10)." };
      }
      const srcBytes = Buffer.from(await file.arrayBuffer());
      const srcPdf = await PDFDocument.load(srcBytes);
      const totalPages = srcPdf.getPageCount();
      if (totalPages > 500) {
        return { success: false, error: "Split PDF Set supports up to 500 pages per source PDF." };
      }

      const ranges: { start: number; end: number }[] = [];
      const usedPages = new Set<number>();
      for (const tok of rangeTokens) {
        const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(tok);
        if (!m) return { success: false, error: `Invalid page range "${tok}". Use formats like "1-5, 6-10".` };
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : start;
        if (start < 1 || end < start || end > totalPages) {
          return { success: false, error: `Page range "${tok}" is out of bounds (PDF has ${totalPages} page(s)).` };
        }
        for (let p = start; p <= end; p++) {
          if (usedPages.has(p)) {
            return { success: false, error: `Page ${p} appears in overlapping ranges.` };
          }
          usedPages.add(p);
        }
        ranges.push({ start, end });
      }

      const uploadedKeys: string[] = [];
      let firstDocId = "";
      let firstApproval = "PENDING";
      const baseTitle = String(formData.get("title") || "").trim() || file.name.replace(/\.pdf$/i, "");
      const baseStem = file.name.replace(/\.pdf$/i, "");

      try {
        for (const r of ranges) {
          const outPdf = await PDFDocument.create();
          const indices = Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start - 1 + i);
          const copied = await outPdf.copyPages(srcPdf, indices);
          for (const page of copied) outPdf.addPage(page);
          const outBytes = Buffer.from(await outPdf.save());

          const label = r.start === r.end ? `p${r.start}` : `p${r.start}-${r.end}`;
          const partFileName = `${baseStem}_${label}.pdf`;
          const partTitle = ranges.length > 1 ? `${baseTitle} (${label})` : baseTitle;

          const storedPart = await storeDmsBuffer(outBytes, partFileName, "application/pdf", folder.workspace_id, folderId, `split-${Date.now()}-${label}`);
          uploadedKeys.push(storedPart.storageKey);

          const { data: docId, error: cErr } = await supabaseAdmin.rpc("fn_dms_create_document", {
            p_actor: actor.id,
            p_base: actor.base,
            p_folder: folderId,
            p_doc_type: docTypeId,
            p_title: partTitle,
            p_storage_key: storedPart.storageKey,
            p_file_name: storedPart.fileName,
            p_size: storedPart.size,
            p_checksum: storedPart.checksum,
            p_mime: storedPart.mimeType,
            p_ocr_text: String(formData.get("ocrText") || "") || null,
            p_field_values: fieldValues,
            p_master_record_ids: masterRecordIds,
            p_page_count: copied.length,
            p_reference_number: rawRefNo || null,
          });
          if (cErr) throw cErr;

          if (parsedDocPerms.length > 0) {
            await supabaseAdmin.rpc("fn_dms_set_document_permissions", {
              p_actor: actor.id,
              p_base: actor.base,
              p_document: docId,
              p_grants: parsedDocPerms,
            });
          }

          if (!firstDocId) {
            firstDocId = docId as string;
            const { data: docRow } = await supabaseAdmin.from("dms_documents").select("approval_status").eq("id", docId).single();
            firstApproval = docRow?.approval_status || "PENDING";
          }
        }
        return { success: true, documentId: firstDocId, approvalStatus: firstApproval };
      } catch (splitErr) {
        if (uploadedKeys.length > 0) await removeStoredFiles(uploadedKeys);
        throw splitErr;
      }
    }
    let existingDoc: { id: string; current_version_no: number } | null = null;
    if (file?.name) {
      const { validateDmsFileName } = await import("@/lib/dms/filename-rules");
      const nameErr = validateDmsFileName(file.name);
      if (nameErr) return { success: false, error: nameErr };

      const { data: dup } = await supabaseAdmin
        .from("dms_documents")
        .select("id, current_version_no")
        .eq("folder_id", folderId)
        .ilike("original_file_name", file.name.trim())
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();
      if (dup) existingDoc = dup;
    }

    if (existingDoc) {
      const whatChanged = String(formData.get("whatChanged") || "").trim();
      const remark = String(formData.get("remark") || "").trim();
      if (!whatChanged || !remark) {
        return {
          success: false,
          error: `"${file?.name}" already exists (v${existingDoc.current_version_no}). Enter both "What changed in document" and "Remark" to upload v${existingDoc.current_version_no + 1}.`,
        };
      }
      const combinedNote = `Changed: ${whatChanged} | Remark: ${remark}`;
      const stored = await storeDmsFile(file as File, folder!.workspace_id, folderId, existingDoc.id, formData.get("pageCount"));
      storedKey = stored.storageKey;
      const { data: versionNo, error: vErr } = await supabaseAdmin.rpc("fn_dms_add_version", {
        p_actor: actor.id,
        p_base: actor.base,
        p_document: existingDoc.id,
        p_storage_key: stored.storageKey,
        p_file_name: stored.fileName,
        p_size: stored.size,
        p_checksum: stored.checksum,
        p_mime: stored.mimeType,
        p_change_note: combinedNote,
        p_ocr_text: String(formData.get("ocrText") || "") || null,
        p_page_count: stored.pageCount,
      });
      if (vErr) throw vErr;
      storedKey = null;
      await supabaseAdmin.rpc("fn_dms_audit", {
        p_actor: actor.id,
        p_action: "DOCUMENT_VERSION_ADDED",
        p_entity_type: "DOCUMENT",
        p_entity_id: existingDoc.id,
        p_details: { version_no: versionNo, what_changed: whatChanged, remark, previous_version_locked: existingDoc.current_version_no },
      });
      const { data: doc } = await supabaseAdmin.from("dms_documents").select("approval_status").eq("id", existingDoc.id).single();
      return { success: true, documentId: existingDoc.id, approvalStatus: doc?.approval_status || "PENDING", versionNo: Number(versionNo), isNewVersion: true };
    }

    const stored = await storeDmsFile(file as File, folder!.workspace_id, folderId, `new-${Date.now()}`, formData.get("pageCount"));
    storedKey = stored.storageKey;

    const { data: documentId, error } = await supabaseAdmin.rpc("fn_dms_create_document", {
      p_actor: actor.id,
      p_base: actor.base,
      p_folder: folderId,
      p_doc_type: docTypeId,
      p_title: String(formData.get("title") || ""),
      p_storage_key: stored.storageKey,
      p_file_name: stored.fileName,
      p_size: stored.size,
      p_checksum: stored.checksum,
      p_mime: stored.mimeType,
      p_ocr_text: String(formData.get("ocrText") || "") || null,
      p_field_values: fieldValues,
      p_master_record_ids: masterRecordIds,
      p_page_count: stored.pageCount,
      p_reference_number: rawRefNo || null,
    });
    if (error) throw error;
    storedKey = null;

    if (parsedDocPerms.length > 0) {
      await supabaseAdmin.rpc("fn_dms_set_document_permissions", {
        p_actor: actor.id,
        p_base: actor.base,
        p_document: documentId,
        p_grants: parsedDocPerms,
      });
    }

    const { data: doc } = await supabaseAdmin.from("dms_documents").select("approval_status, title").eq("id", documentId).single();
    const docTitle = doc?.title || String(formData.get("title") || "Document");
    const actorNames = await namesFor([actor.id]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    await notifyDmsEvent({
      folderId,
      documentId: documentId as string,
      actorId: actor.id,
      actorName,
      eventCode: "DMS_DOCUMENT_UPLOADED",
      entityCode: docTitle,
      title: `Document Indexed: ${docTitle}`,
      message: `${actorName} indexed "${docTitle}" into folder.`,
    });
    return { success: true, documentId: documentId as string, approvalStatus: doc?.approval_status || "PENDING" };
  } catch (err: any) {
    if (storedKey) await removeStoredFiles([storedKey]);
    return { success: false, error: dmsError(err, "Could not add the document.") };
  }
}

export async function updateDocumentAction(params: { documentId: string; title?: string; referenceNumber?: string | null; fieldValues?: Record<string, unknown> }): Promise<Result> {
  try {
    const actor = await dmsActor();
    if (params.referenceNumber && params.referenceNumber.trim().length > 100) {
      return { success: false, error: "Document reference number cannot exceed 100 characters." };
    }
    const { error } = await supabaseAdmin.rpc("fn_dms_update_document", {
      p_actor: actor.id,
      p_base: actor.base,
      p_document: params.documentId,
      p_title: params.title ?? null,
      p_field_values: params.fieldValues ?? null,
      p_reference_number: params.referenceNumber !== undefined ? (params.referenceNumber ?? "") : null,
    });
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not save the document.") };
  }
}

/** Check out (LOCK) or release (UNLOCK) a document. */
export async function lockUnlockDocumentAction(params: {
  documentId: string;
  action: "LOCK" | "UNLOCK";
  durationHours?: number;
}): Promise<{ success: boolean; error?: string; lockedUntil?: string }> {
  try {
    const actor = await dmsActor();
    if (params.action === "LOCK") {
      const { data, error } = await supabaseAdmin.rpc("fn_dms_checkout", {
        p_actor: actor.id,
        p_base: actor.base,
        p_document: params.documentId,
        p_hours: params.durationHours || 8,
      });
      if (error) throw error;
      return { success: true, lockedUntil: data as string };
    }
    const { error } = await supabaseAdmin.rpc("fn_dms_release_lock", { p_actor: actor.id, p_base: actor.base, p_document: params.documentId });
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not change the check-out.") };
  }
}

/** Check in a new version. FormData: documentId, file, changeNote (or whatChanged + remark). */
export async function uploadDocumentVersionAction(formData: FormData): Promise<Result<{ versionNo: number }>> {
  let storedKey: string | null = null;
  try {
    const actor = await dmsActor();
    const documentId = String(formData.get("documentId") || "");
    if (!isUuid(documentId)) return { success: false, error: "Document not found." };
    const whatChanged = String(formData.get("whatChanged") || "").trim();
    const remark = String(formData.get("remark") || "").trim();
    const rawChangeNote = String(formData.get("changeNote") || "").trim();
    const changeNote = whatChanged && remark ? `Changed: ${whatChanged} | Remark: ${remark}` : rawChangeNote;
    if (!changeNote) return { success: false, error: "Enter both what changed in the document and a remark." };
    const rights = await documentRights(actor, documentId);
    if (!rights.edit && !rights.upload) return { success: false, error: "You cannot add a version to this document." };

    const { data: doc } = await supabaseAdmin.from("dms_documents").select("workspace_id, folder_id, current_version_no").eq("id", documentId).single();
    const stored = await storeDmsFile(formData.get("file") as File, doc!.workspace_id, doc!.folder_id, documentId, formData.get("pageCount"));
    storedKey = stored.storageKey;
    const { data: versionNo, error } = await supabaseAdmin.rpc("fn_dms_add_version", {
      p_actor: actor.id,
      p_base: actor.base,
      p_document: documentId,
      p_storage_key: stored.storageKey,
      p_file_name: stored.fileName,
      p_size: stored.size,
      p_checksum: stored.checksum,
      p_mime: stored.mimeType,
      p_change_note: changeNote,
      p_ocr_text: null,
      p_page_count: stored.pageCount,
    });
    if (error) throw error;
    storedKey = null;
    await supabaseAdmin.rpc("fn_dms_audit", {
      p_actor: actor.id,
      p_action: "DOCUMENT_VERSION_ADDED",
      p_entity_type: "DOCUMENT",
      p_entity_id: documentId,
      p_details: {
        version_no: versionNo,
        what_changed: whatChanged || changeNote,
        remark: remark || null,
        previous_version_locked: doc?.current_version_no || null,
      },
    });
    const [{ data: docInfo }, actorNames] = await Promise.all([
      supabaseAdmin.from("dms_documents").select("title").eq("id", documentId).maybeSingle(),
      namesFor([actor.id]),
    ]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    await notifyDmsEvent({
      folderId: doc?.folder_id || undefined,
      documentId,
      actorId: actor.id,
      actorName,
      eventCode: "DMS_DOCUMENT_VERSION_ADDED",
      entityCode: docInfo?.title || "Document",
      title: `New Document Version (v${versionNo}): ${docInfo?.title || "Document"}`,
      message: `${actorName} uploaded v${versionNo} of "${docInfo?.title || "document"}".`,
      link: doc?.folder_id ? `/design/dms?folder=${encodeURIComponent(doc.folder_id)}` : "/design/dms",
    });
    return { success: true, versionNo: versionNo as number };
  } catch (err: any) {
    if (storedKey) await removeStoredFiles([storedKey]);
    return { success: false, error: dmsError(err, "Could not upload the new version.") };
  }
}

// ---------- recycle bin ----------

export async function deleteDocumentAction(documentId: string): Promise<Result> {
  try {
    const actor = await dmsActor();
    const { data: meta } = await supabaseAdmin
      .from("dms_documents")
      .select("title, folder_id")
      .eq("id", documentId)
      .maybeSingle();
    const { error } = await supabaseAdmin.rpc("fn_dms_delete_document", { p_actor: actor.id, p_base: actor.base, p_document: documentId });
    if (error) throw error;

    const actorNames = await namesFor([actor.id]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    await notifyDmsEvent({
      folderId: meta?.folder_id || undefined,
      documentId,
      actorId: actor.id,
      actorName,
      eventCode: "DMS_DOCUMENT_DELETED",
      entityCode: meta?.title || "Document",
      title: `Document Deleted: ${meta?.title || "Document"}`,
      message: `${actorName} moved "${meta?.title || "document"}" to Recycle Bin and auto-revoked orphaned share links.`,
      link: meta?.folder_id ? `/design/dms?folder=${encodeURIComponent(meta.folder_id)}` : "/design/dms",
    });

    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not delete the document.") };
  }
}

/** Moves a document to another folder (dMACQ Change Category), checking rights, lock, and duplicate filename. */
export async function moveDocumentAction(params: { documentId: string; targetFolderId: string }): Promise<Result> {
  try {
    const actor = await dmsActor();
    const { documentId, targetFolderId } = params;
    if (!isUuid(documentId) || !isUuid(targetFolderId)) {
      return { success: false, error: "Invalid document or destination folder." };
    }
    const dr = await documentRights(actor, documentId);
    if (!dr.edit) return { success: false, error: "You do not have permission to move this document." };
    const fr = await folderRights(actor, targetFolderId);
    if (!fr.upload) return { success: false, error: "You cannot move documents into the destination folder." };

    const { data: doc, error: dErr } = await supabaseAdmin
      .from("dms_documents")
      .select("id, folder_id, doc_type_id, original_file_name")
      .eq("id", documentId)
      .is("deleted_at", null)
      .single();
    if (dErr || !doc) return { success: false, error: "Document not found." };
    if (doc.folder_id === targetFolderId) return { success: false, error: "Document is already in that folder." };

    // Enforce active lock check (cannot move a document checked out by someone else)
    const { data: lockRow } = await supabaseAdmin
      .from("dms_document_locks")
      .select("locked_by, expires_at")
      .eq("document_id", documentId)
      .maybeSingle();
    if (lockRow && new Date(lockRow.expires_at).getTime() > Date.now() && lockRow.locked_by && lockRow.locked_by !== actor.id) {
      return { success: false, error: "This document is currently checked out by another user." };
    }

    // Enforce target folder allowed doc-types if configured
    const { data: allowedTypes } = await supabaseAdmin
      .from("dms_folder_doc_types")
      .select("doc_type_id")
      .eq("folder_id", targetFolderId);
    if ((allowedTypes || []).length > 0 && !allowedTypes!.some((t: any) => t.doc_type_id === doc.doc_type_id)) {
      return { success: false, error: "The destination folder does not allow this document type." };
    }

    const { data: dup } = await supabaseAdmin
      .from("dms_documents")
      .select("id")
      .eq("folder_id", targetFolderId)
      .ilike("original_file_name", doc.original_file_name)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    if (dup) {
      return { success: false, error: `Destination folder already has "${doc.original_file_name}".` };
    }

    const { error: uErr } = await supabaseAdmin
      .from("dms_documents")
      .update({ folder_id: targetFolderId, updated_at: new Date().toISOString() })
      .eq("id", documentId);
    if (uErr) throw uErr;

    await supabaseAdmin.rpc("fn_dms_audit", {
      p_actor: actor.id,
      p_action: "DOCUMENT_MOVED",
      p_entity_type: "DOCUMENT",
      p_entity_id: documentId,
      p_details: { from_folder: doc.folder_id, to_folder: targetFolderId },
    });
    const [{ data: movedDocMeta }, { data: targetMeta }, actorNames] = await Promise.all([
      supabaseAdmin.from("dms_documents").select("title").eq("id", documentId).maybeSingle(),
      supabaseAdmin.from("dms_folders").select("name").eq("id", targetFolderId).maybeSingle(),
      namesFor([actor.id]),
    ]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    await notifyDmsEvent({
      folderId: targetFolderId,
      secondaryFolderId: doc.folder_id,
      documentId,
      actorId: actor.id,
      actorName,
      eventCode: "DMS_DOCUMENT_MOVED",
      entityCode: movedDocMeta?.title || "Document",
      title: `Document Moved: ${movedDocMeta?.title || "Document"}`,
      message: `${actorName} moved "${movedDocMeta?.title || "document"}" into "${targetMeta?.name || "destination folder"}".`,
      link: `/design/dms?folder=${encodeURIComponent(targetFolderId)}`,
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not move the document.") };
  }
}

/** Deletes multiple documents to the recycle bin (dMACQ Bulk Delete). */
export async function bulkDeleteDocumentsAction(documentIds: string[]): Promise<Result<{ deleted: number; failed: number }>> {
  try {
    const actor = await dmsActor();
    const ids = Array.from(new Set((documentIds || []).filter(isUuid)));
    if (!ids.length) return { success: false, error: "Select at least one document." };
    let deleted = 0;
    let failed = 0;
    for (const id of ids) {
      const { error } = await supabaseAdmin.rpc("fn_dms_delete_document", { p_actor: actor.id, p_base: actor.base, p_document: id });
      if (error) failed++;
      else deleted++;
    }
    return { success: true, deleted, failed };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Bulk delete failed.") };
  }
}

export async function fetchRecycleBinAction(workspaceId?: string): Promise<Result<{ items: DmsRecycleItem[] }>> {
  try {
    const actor = await dmsActor();
    const wsId = await resolveWorkspaceId(workspaceId);
    if (!wsId) return { success: true, items: [] };
    const { data: rows, error } = await supabaseAdmin
      .from("dms_documents")
      .select("id, title, original_file_name, folder_id, deleted_at, deleted_by, dms_folders!dms_documents_folder_id_fkey ( name )")
      .eq("workspace_id", wsId)
      .not("deleted_at", "is", null)
      .is("purged_at", null)
      .order("deleted_at", { ascending: false })
      .limit(500);
    if (error) throw error;
    const rights = await documentRightsMany(actor, (rows || []).map((r: any) => r.id));
    const visible = (rows || []).filter((r: any) => rights.get(r.id)?.restore || rights.get(r.id)?.purge);
    const names = await namesFor(visible.map((r: any) => r.deleted_by));
    return {
      success: true,
      items: visible.map((r: any) => {
        const f = Array.isArray(r.dms_folders) ? r.dms_folders[0] : r.dms_folders;
        return {
          documentId: r.id,
          title: r.title,
          fileName: r.original_file_name,
          folderName: f?.name || "",
          deletedAt: r.deleted_at,
          deletedByName: names.get(r.deleted_by) || "",
          canRestore: !!rights.get(r.id)?.restore,
          canPurge: !!rights.get(r.id)?.purge,
        };
      }),
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load the recycle bin.") };
  }
}

export async function restoreDocumentAction(documentId: string): Promise<Result> {
  try {
    const actor = await dmsActor();
    const { error } = await supabaseAdmin.rpc("fn_dms_restore_document", { p_actor: actor.id, p_base: actor.base, p_document: documentId });
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not restore the document.") };
  }
}

export async function purgeDocumentAction(documentId: string, reason: string): Promise<Result> {
  try {
    const actor = await dmsActor();
    const { data: keys, error } = await supabaseAdmin.rpc("fn_dms_purge_document", {
      p_actor: actor.id,
      p_base: actor.base,
      p_document: documentId,
      p_reason: reason,
    });
    if (error) throw error;
    await removeStoredFiles((keys as string[]) || []);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not purge the document.") };
  }
}

// ---------- QC ----------

export async function fetchQcQueueAction(
  workspaceId?: string
): Promise<Result<{ items: DmsQcItem[]; qaFolders: DmsQaFolderItem[] }>> {
  try {
    const actor = await dmsActor();
    const wsId = await resolveWorkspaceId(workspaceId);
    if (!wsId) return { success: true, items: [], qaFolders: [] };

    const [{ data: rows, error }, { data: pendingFoldersRaw, error: qfErr }] = await Promise.all([
      supabaseAdmin
        .from("dms_documents")
        .select("id, title, folder_id, current_version_no, workspace_id, dms_folders!dms_documents_folder_id_fkey ( name )")
        .eq("workspace_id", wsId)
        .eq("approval_status", "PENDING")
        .is("deleted_at", null)
        .order("updated_at", { ascending: true })
        .limit(500),
      supabaseAdmin.rpc("fn_dms_qa_pending_folders", {
        p_user: actor.id,
        p_base: actor.base,
        p_workspace: wsId,
      }),
    ]);
    if (error) throw error;
    if (qfErr) throw qfErr;

    const rights = await documentRightsMany(actor, (rows || []).map((r: any) => r.id));
    const mine = (rows || []).filter((r: any) => rights.get(r.id)?.qc);
    const pendingCountByFolder = new Map<string, number>();
    for (const r of rows || []) {
      pendingCountByFolder.set(r.folder_id, (pendingCountByFolder.get(r.folder_id) || 0) + 1);
    }

    const { data: versions } = await supabaseAdmin
      .from("dms_document_versions")
      .select("document_id, version_no, uploaded_by, created_at")
      .in("document_id", mine.map((r: any) => r.id).concat(["00000000-0000-0000-0000-000000000000"]));
    const current = new Map(
      (versions || [])
        .filter((v: any) => mine.some((r: any) => r.id === v.document_id && r.current_version_no === v.version_no))
        .map((v: any) => [v.document_id, v])
    );

    const qaFoldersRows = (pendingFoldersRaw as any[]) || [];
    const nameIds = [
      ...[...current.values()].map((v: any) => v.uploaded_by),
      ...qaFoldersRows.flatMap((f: any) => [f.qa_assignee_id, f.created_by]),
    ];
    const names = await namesFor(nameIds);

    return {
      success: true,
      items: mine.map((r: any) => {
        const v: any = current.get(r.id);
        const f = Array.isArray(r.dms_folders) ? r.dms_folders[0] : r.dms_folders;
        return {
          documentId: r.id,
          title: r.title,
          folderId: r.folder_id,
          folderName: f?.name || "",
          versionNo: r.current_version_no,
          uploadedByName: names.get(v?.uploaded_by) || "",
          uploadedAt: v?.created_at || "",
          ownUpload: v?.uploaded_by === actor.id,
        };
      }),
      qaFolders: qaFoldersRows.map((f: any) => ({
        folderId: f.id,
        name: f.name,
        path: f.path || f.name,
        approvalRequired: !!f.approval_required,
        qaAssigneeId: f.qa_assignee_id || null,
        qaAssigneeName: f.qa_assignee_id ? names.get(f.qa_assignee_id) || "Assigned Reviewer" : "Unassigned",
        qaStatus: f.qa_status || "PENDING",
        pendingDocCount: pendingCountByFolder.get(f.id) || 0,
        createdByName: names.get(f.created_by) || "",
        updatedAt: f.updated_at || f.created_at || "",
      })),
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load the QC queue.") };
  }
}

export async function submitFolderQaDecisionAction(params: {
  folderId: string;
  decision: "COMPLETED" | "REJECTED";
  comment?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await dmsActor();
    if (!isUuid(params.folderId)) return { success: false, error: "Invalid folder ID." };
    const fr = await folderRights(actor, params.folderId);
    if (!fr.admin && !fr.manage && !fr.qc) {
      return { success: false, error: "Forbidden: You are not authorized to perform QA verification on this folder." };
    }

    const { data: folder, error: fErr } = await supabaseAdmin
      .from("dms_folders")
      .select("id, workspace_id, name, qa_status")
      .eq("id", params.folderId)
      .is("deleted_at", null)
      .maybeSingle();
    if (fErr || !folder) return { success: false, error: "Folder not found." };

    if (params.decision === "COMPLETED") {
      const { count: pendingDocs } = await supabaseAdmin
        .from("dms_documents")
        .select("id", { count: "exact", head: true })
        .eq("folder_id", params.folderId)
        .eq("approval_status", "PENDING")
        .is("deleted_at", null);

      if ((pendingDocs || 0) > 0) {
        return {
          success: false,
          error: `This folder still has ${pendingDocs} pending document(s). Approve or reject those documents before completing folder QA.`,
        };
      }
    }

    const now = new Date().toISOString();
    const { error: uErr } = await supabaseAdmin
      .from("dms_folders")
      .update(
        params.decision === "COMPLETED"
          ? { qa_status: "COMPLETED", qa_completed_at: now, qa_completed_by: actor.id, updated_at: now }
          : { qa_status: "PENDING", qa_completed_at: null, qa_completed_by: null, updated_at: now }
      )
      .eq("id", params.folderId);
    if (uErr) throw uErr;

    await supabaseAdmin.from("dms_activity_log").insert({
      workspace_id: folder.workspace_id,
      folder_id: params.folderId,
      actor_id: actor.id,
      actor_email: actor.email || null,
      action: params.decision === "COMPLETED" ? "FOLDER_QA_APPROVED" : "FOLDER_QA_RETURNED",
      details: { folderName: folder.name, comment: params.comment || null },
    });

    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not update folder QA status.") };
  }
}

export async function fetchDmsQaReviewersAction(): Promise<
  Result<{ reviewers: { id: string; fullName: string; email: string }[] }>
> {
  try {
    await dmsActor();
    const designUsers = await getDesignModuleUsers({ includeInactive: false });
    return {
      success: true,
      reviewers: designUsers.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
      })),
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load QA reviewers.") };
  }
}

export async function submitQcDecisionAction(params: {
  documentId: string;
  versionNo: number;
  status: "APPROVED" | "REJECTED";
  decisionComment?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await dmsActor();
    const { error } = await supabaseAdmin.rpc("fn_dms_qc_decide", {
      p_actor: actor.id,
      p_base: actor.base,
      p_document: params.documentId,
      p_version: params.versionNo,
      p_status: params.status,
      p_comment: params.decisionComment || null,
    });
    if (error) throw error;
    const { data: docMeta } = await supabaseAdmin
      .from("dms_documents")
      .select("title, folder_id, created_by")
      .eq("id", params.documentId)
      .maybeSingle();
    const actorNames = await namesFor([actor.id]);
    const actorName = actorNames.get(actor.id) || actor.email || "User";
    await notifyDmsEvent({
      folderId: docMeta?.folder_id || undefined,
      documentId: params.documentId,
      actorId: actor.id,
      actorName,
      eventCode: params.status === "APPROVED" ? "DMS_QC_APPROVED" : "DMS_QC_REJECTED",
      entityCode: docMeta?.title || "Document",
      title: `DMS QC ${params.status === "APPROVED" ? "Approved" : "Rejected"}: ${docMeta?.title || "Document"}`,
      message: `${actorName} marked "${docMeta?.title || "document"}" as ${params.status}${params.decisionComment ? ` — ${params.decisionComment}` : ""}.`,
      extraUserIds: docMeta?.created_by ? [docMeta.created_by] : [],
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not record the QC decision.") };
  }
}

// ---------- folder access ----------

export async function fetchFolderPermissionsAction(folderId: string): Promise<{
  success: boolean;
  inheritPermissions?: boolean;
  canManage?: boolean;
  permissions?: DmsFolderPermissionItem[];
  groups?: { id: string; name: string }[];
  departments?: { id: string; code: string; name: string }[];
  shareSettings?: DmsShareSettings["folder"];
  error?: string;
}> {
  try {
    const actor = await dmsActor();
    if (!isUuid(folderId)) return { success: false, error: "Folder not found." };
    const fr = await folderRights(actor, folderId);
    if (!fr.view) return { success: false, error: "You don't have access to this folder." };
    const [{ data: folder }, { data: perms, error }, shareSettings] = await Promise.all([
      supabaseAdmin.from("dms_folders").select("inherit_permissions, workspace_id").eq("id", folderId).single(),
      supabaseAdmin.from("dms_folder_permissions").select("*").eq("folder_id", folderId).order("created_at", { ascending: true }),
      readDmsShareSettings(),
    ]);
    if (error) throw error;
    const [{ data: groups }, { data: departments }] = await Promise.all([
      supabaseAdmin
        .from("dms_groups")
        .select("id, name")
        .eq("workspace_id", folder?.workspace_id)
        .is("deleted_at", null)
        .or("is_active.is.null,is_active.eq.true")
        .order("name"),
      supabaseAdmin
        .from("design_departments")
        .select("id, code, name")
        .eq("is_deleted", false)
        .eq("is_active", true)
        .order("sort_order")
        .order("name"),
    ]);
    const deptMap = new Map<string, string>((departments || []).map((d: any) => [d.id, d.name]));
    return {
      success: true,
      inheritPermissions: folder?.inherit_permissions !== false,
      canManage: !!(fr.admin || fr.manage),
      groups: groups || [],
      departments: (departments || []).map((d: any) => ({ id: d.id, code: d.code || "", name: d.name })),
      shareSettings: shareSettings.folder,
      permissions: (perms || []).map((p: any) => ({
        id: p.id,
        folderId: p.folder_id,
        userId: p.user_id,
        groupId: p.group_id,
        departmentId: p.department_id,
        departmentName: p.department_id ? deptMap.get(p.department_id) : undefined,
        userEmail: p.user_email || undefined,
        userName: p.user_name || undefined,
        roleCode: p.role_code,
        canView: !!p.can_view,
        canUpload: !!p.can_upload,
        canDownload: !!p.can_download,
        canDelete: !!p.can_delete,
        canManage: !!p.can_manage,
        canQc: !!p.can_qc,
      })),
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load folder access.") };
  }
}

export async function saveFolderPermissionsAction(params: {
  folderId: string;
  inheritPermissions: boolean;
  permissions: Array<{
    id?: string;
    userId?: string | null;
    groupId?: string | null;
    departmentId?: string | null;
    userEmail?: string;
    userName?: string;
    roleCode?: string | null;
    canView: boolean;
    canUpload: boolean;
    canDownload: boolean;
    canDelete: boolean;
    canManage: boolean;
    canQc?: boolean;
  }>;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await dmsActor();
    const shareSettings = await readDmsShareSettings();
    const rows = params.permissions || [];
    for (const p of rows) {
      if ((isUuid(p.userId) || p.userEmail) && !shareSettings.folder.userWise) {
        return { success: false, error: "User-wise folder sharing is currently disabled in Share Settings." };
      }
      if (isUuid(p.groupId) && !shareSettings.folder.groupWise) {
        return { success: false, error: "Group-wise folder sharing is currently disabled in Share Settings." };
      }
      if (isUuid(p.departmentId) && !shareSettings.folder.departmentWise) {
        return { success: false, error: "Department-wise folder sharing is currently disabled in Share Settings." };
      }
    }

    const grants = rows.map((p) => ({
      user_id: isUuid(p.userId) ? p.userId : null,
      group_id: isUuid(p.groupId) ? p.groupId : null,
      department_id: isUuid(p.departmentId) ? p.departmentId : null,
      user_email: p.userEmail || null,
      user_name: p.userName || null,
      // A role row only applies when it names no person, group, or department
      role_code: !isUuid(p.userId) && !isUuid(p.groupId) && !isUuid(p.departmentId) && !p.userEmail ? p.roleCode || null : null,
      can_view: !!p.canView,
      can_upload: !!p.canUpload,
      can_download: !!p.canDownload,
      can_delete: !!p.canDelete,
      can_manage: !!p.canManage,
      can_qc: !!p.canQc,
    }));
    const { error } = await supabaseAdmin.rpc("fn_dms_set_folder_permissions", {
      p_actor: actor.id,
      p_base: actor.base,
      p_folder: params.folderId,
      p_inherit: params.inheritPermissions,
      p_grants: grants,
    });
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not save folder access.") };
  }
}

export interface DmsDocTypePermissionRow {
  groupId: string;
  groupName: string;
  docTypeId: string;
  docTypeCode: string;
  docTypeName: string;
  canAdd: boolean;
  canView: boolean;
  canPrint: boolean;
  canEditFields: boolean;
  canDelete: boolean;
  canDownload: boolean;
  canEmail: boolean;
  isPrivateView: boolean;
}

export async function fetchDocTypePermissionsAction(workspaceId?: string): Promise<{
  success: boolean;
  groups?: { id: string; code: string; name: string }[];
  docTypes?: { id: string; code: string; name: string }[];
  rows?: DmsDocTypePermissionRow[];
  error?: string;
}> {
  try {
    const actor = await dmsActor();
    if (!actor.base.admin) return { success: false, error: "Only Design administrators can manage document-type rights." };
    const wsId = await resolveWorkspaceId(workspaceId);
    if (!wsId) return { success: false, error: "Workspace not found." };

    let { data: groups } = await supabaseAdmin
      .from("dms_groups")
      .select("id, code, name")
      .eq("workspace_id", wsId)
      .is("deleted_at", null)
      .order("name");
    if (!groups || groups.length === 0) {
      const defaults = [
        { workspace_id: wsId, code: "USERS", name: "Users", description: "Standard DMS users", is_system: true },
        { workspace_id: wsId, code: "QC_APPROVERS", name: "QC Approvers", description: "Quality control reviewers", is_system: true },
        { workspace_id: wsId, code: "DEAL_MANAGERS", name: "Deal Managers", description: "Workspace managers", is_system: true },
      ];
      await supabaseAdmin.from("dms_groups").insert(defaults);
      const res = await supabaseAdmin.from("dms_groups").select("id, code, name").eq("workspace_id", wsId).is("deleted_at", null).order("name");
      groups = res.data || [];
    }

    const [{ data: docTypes }, { data: perms }] = await Promise.all([
      supabaseAdmin.from("dms_doc_types").select("id, code, name").is("deleted_at", null).order("name"),
      supabaseAdmin.from("dms_doc_type_permissions").select("*").in("group_id", (groups || []).map((g: any) => g.id)),
    ]);

    const dtMap = new Map<string, any>((docTypes || []).map((d: any) => [d.id, d]));
    const gMap = new Map<string, any>((groups || []).map((g: any) => [g.id, g]));
    const rows: DmsDocTypePermissionRow[] = (perms || []).map((p: any) => ({
      groupId: p.group_id,
      groupName: gMap.get(p.group_id)?.name || "",
      docTypeId: p.doc_type_id,
      docTypeCode: dtMap.get(p.doc_type_id)?.code || "",
      docTypeName: dtMap.get(p.doc_type_id)?.name || "",
      canAdd: !!p.can_add,
      canView: !!p.can_view,
      canPrint: !!p.can_print,
      canEditFields: !!p.can_edit_fields,
      canDelete: !!p.can_delete,
      canDownload: !!p.can_download,
      canEmail: !!p.can_email,
      isPrivateView: !!p.is_private_view,
    }));

    return { success: true, groups: groups || [], docTypes: docTypes || [], rows };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load document-type rights.") };
  }
}

export async function saveDocTypePermissionAction(params: {
  groupId: string;
  docTypeId: string;
  canAdd: boolean;
  canView: boolean;
  canPrint: boolean;
  canEditFields: boolean;
  canDelete: boolean;
  canDownload: boolean;
  canEmail: boolean;
  isPrivateView: boolean;
}): Promise<Result> {
  try {
    const actor = await dmsActor();
    if (!actor.base.admin) return { success: false, error: "Only Design administrators can change document-type rights." };
    if (!isUuid(params.groupId) || !isUuid(params.docTypeId)) return { success: false, error: "Invalid group or document type." };
    const { error } = await supabaseAdmin.from("dms_doc_type_permissions").upsert(
      {
        group_id: params.groupId,
        doc_type_id: params.docTypeId,
        can_add: !!params.canAdd,
        can_view: !!params.canView,
        can_print: !!params.canPrint,
        can_edit_fields: !!params.canEditFields,
        can_delete: !!params.canDelete,
        can_download: !!params.canDownload,
        can_email: !!params.canEmail,
        is_private_view: !!params.isPrivateView,
      },
      { onConflict: "group_id,doc_type_id" }
    );
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not save document-type rights.") };
  }
}

export interface DmsEligiblePrincipal {
  key: string;
  kind: "USER" | "GROUP" | "DEPARTMENT" | "ROLE";
  userId?: string;
  groupId?: string;
  departmentId?: string;
  roleCode?: string;
  label: string;
  email?: string;
}

export interface DmsDocumentPermissionItem {
  userId?: string;
  groupId?: string;
  departmentId?: string;
  roleCode?: string;
  label: string;
  email?: string;
  canView: boolean;
  canEdit: boolean;
  canDownload: boolean;
  canManage: boolean;
  canDelete: boolean;
}

const DESIGN_ROLES = [
  { code: "DESIGN_ADMIN", label: "Design Admin" },
  { code: "DESIGN_ARCHITECT", label: "Architect" },
  { code: "DESIGN_ENGINEER", label: "Engineer" },
  { code: "DESIGN_REVIEWER", label: "Reviewer / QC" },
  { code: "DESIGN_VIEWER", label: "Viewer" },
];

export async function fetchFolderEligiblePrincipalsAction(folderId: string): Promise<
  Result<{ principals: DmsEligiblePrincipal[]; restricted: boolean; shareSettings?: DmsShareSettings["document"] }>
> {
  try {
    const actor = await dmsActor();
    if (!isUuid(folderId)) return { success: false, error: "Invalid folder." };
    const fr = await folderRights(actor, folderId);
    if (!fr.view) return { success: false, error: "Access denied." };

    const { data: folder } = await supabaseAdmin
      .from("dms_folders")
      .select("id, workspace_id, parent_id, inherit_permissions")
      .eq("id", folderId)
      .is("deleted_at", null)
      .single();
    if (!folder) return { success: false, error: "Folder not found." };

    const [{ data: allFolders }, shareSettings, { data: groups }, { data: departments }] = await Promise.all([
      supabaseAdmin
        .from("dms_folders")
        .select("id, parent_id, inherit_permissions")
        .eq("workspace_id", folder.workspace_id)
        .is("deleted_at", null),
      readDmsShareSettings(),
      supabaseAdmin
        .from("dms_groups")
        .select("id, name")
        .eq("workspace_id", folder.workspace_id)
        .is("deleted_at", null)
        .or("is_active.is.null,is_active.eq.true")
        .order("name"),
      supabaseAdmin
        .from("design_departments")
        .select("id, code, name")
        .eq("is_deleted", false)
        .eq("is_active", true)
        .order("sort_order")
        .order("name"),
    ]);
    const groupMap = new Map<string, string>((groups || []).map((g: any) => [g.id, g.name]));
    const deptMap = new Map<string, string>((departments || []).map((d: any) => [d.id, d.name]));

    const byId = new Map<string, any>((allFolders || []).map((f: any) => [f.id, f]));
    const chain: string[] = [];
    const visited = new Set<string>();
    let cur: any = folder;
    let stopInherit = false;
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      chain.push(cur.id);
      if (cur.inherit_permissions === false) {
        stopInherit = true;
        break;
      }
      cur = cur.parent_id ? byId.get(cur.parent_id) : null;
    }

    const [{ data: fPerms }, designModuleUsers] = await Promise.all([
      chain.length
        ? supabaseAdmin.from("dms_folder_permissions").select("*").in("folder_id", chain).eq("can_view", true)
        : Promise.resolve({ data: [] as any[] }),
      getDesignModuleUsers(),
    ]);

    const uMap = new Map<string, { id: string; full_name: string; email: string }>(
      designModuleUsers.map((u) => [u.id, { id: u.id, full_name: u.fullName, email: u.email }])
    );
    const roleByUser = new Map<string, string>(
      designModuleUsers.map((u) => [u.id, String(u.roleCode || "").toUpperCase()])
    );

    const restricted = stopInherit || (fPerms || []).length > 0;
    const out = new Map<string, DmsEligiblePrincipal>();

    if (!restricted) {
      if (shareSettings.document.groupWise) {
        for (const g of groups || []) {
          out.set(`GROUP:${g.id}`, { key: `GROUP:${g.id}`, kind: "GROUP", groupId: g.id, label: `Group: ${g.name}` });
        }
      }
      if (shareSettings.document.departmentWise) {
        for (const d of departments || []) {
          out.set(`DEPT:${d.id}`, { key: `DEPT:${d.id}`, kind: "DEPARTMENT", departmentId: d.id, label: `Dept: ${d.name}` });
        }
      }
      for (const r of DESIGN_ROLES) {
        out.set(`ROLE:${r.code}`, { key: `ROLE:${r.code}`, kind: "ROLE", roleCode: r.code, label: `Role: ${r.label}` });
      }
      if (shareSettings.document.userWise) {
        for (const du of designModuleUsers) {
          out.set(`USER:${du.id}`, {
            key: `USER:${du.id}`,
            kind: "USER",
            userId: du.id,
            label: du.fullName || du.email || du.id,
            email: du.email,
          });
        }
      }
    } else {
      const allowedRoles = new Set<string>();
      for (const p of fPerms || []) {
        if (p.user_id && shareSettings.document.userWise) {
          const u = uMap.get(p.user_id);
          if (u) {
            out.set(`USER:${p.user_id}`, {
              key: `USER:${p.user_id}`,
              kind: "USER",
              userId: p.user_id,
              label: u.full_name || p.user_name || p.user_email || p.user_id,
              email: u.email || p.user_email || undefined,
            });
          }
        } else if (p.group_id && shareSettings.document.groupWise) {
          const gName = groupMap.get(p.group_id);
          if (gName) {
            out.set(`GROUP:${p.group_id}`, {
              key: `GROUP:${p.group_id}`,
              kind: "GROUP",
              groupId: p.group_id,
              label: `Group: ${gName}`,
            });
          }
        } else if (p.department_id && shareSettings.document.departmentWise) {
          const dName = deptMap.get(p.department_id);
          if (dName) {
            out.set(`DEPT:${p.department_id}`, {
              key: `DEPT:${p.department_id}`,
              kind: "DEPARTMENT",
              departmentId: p.department_id,
              label: `Dept: ${dName}`,
            });
          }
        } else if (p.role_code) {
          const rc = String(p.role_code).toUpperCase();
          allowedRoles.add(rc);
          const roleMeta = DESIGN_ROLES.find((r) => r.code === rc);
          out.set(`ROLE:${rc}`, {
            key: `ROLE:${rc}`,
            kind: "ROLE",
            roleCode: rc,
            label: `Role: ${roleMeta?.label || rc}`,
          });
        }
      }
      if (allowedRoles.size > 0 && shareSettings.document.userWise) {
        for (const [uid, rc] of roleByUser.entries()) {
          if (allowedRoles.has(rc)) {
            const u = uMap.get(uid);
            if (u && !out.has(`USER:${uid}`)) {
              out.set(`USER:${uid}`, {
                key: `USER:${uid}`,
                kind: "USER",
                userId: uid,
                label: u.full_name || u.email || uid,
                email: u.email,
              });
            }
          }
        }
      }
    }

    return { success: true, principals: Array.from(out.values()), restricted, shareSettings: shareSettings.document };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load folder-eligible users.") };
  }
}

export async function fetchDocumentPermissionsAction(documentId: string): Promise<
  Result<{ grants: DmsDocumentPermissionItem[] }>
> {
  try {
    const actor = await dmsActor();
    if (!isUuid(documentId)) return { success: false, error: "Invalid document." };
    const dr = await documentRights(actor, documentId);
    if (!dr.view) return { success: false, error: "Access denied." };

    const { data, error } = await supabaseAdmin
      .from("dms_document_permissions")
      .select("*")
      .eq("document_id", documentId)
      .order("created_at", { ascending: true });
    if (error) throw error;

    const uids = (data || []).map((r: any) => r.user_id).filter(Boolean);
    const gids = (data || []).map((r: any) => r.group_id).filter(Boolean);
    const dids = (data || []).map((r: any) => r.department_id).filter(Boolean);

    const [{ data: users }, { data: groups }, { data: depts }] = await Promise.all([
      uids.length ? supabaseAdmin.from("user_master").select("id, full_name, email").in("id", uids) : Promise.resolve({ data: [] as any[] }),
      gids.length ? supabaseAdmin.from("dms_groups").select("id, name").in("id", gids) : Promise.resolve({ data: [] as any[] }),
      dids.length ? supabaseAdmin.from("design_departments").select("id, name").in("id", dids) : Promise.resolve({ data: [] as any[] }),
    ]);

    const uMap = new Map<string, any>((users || []).map((u: any) => [u.id, u]));
    const gMap = new Map<string, any>((groups || []).map((g: any) => [g.id, g]));
    const dMap = new Map<string, any>((depts || []).map((d: any) => [d.id, d]));

    return {
      success: true,
      grants: (data || []).map((r: any) => {
        const u = r.user_id ? uMap.get(r.user_id) : null;
        const g = r.group_id ? gMap.get(r.group_id) : null;
        const dep = r.department_id ? dMap.get(r.department_id) : null;
        const roleMeta = r.role_code ? DESIGN_ROLES.find((d) => d.code === String(r.role_code).toUpperCase()) : null;
        const label = r.user_id
          ? u?.full_name || u?.email || r.user_id
          : r.group_id
          ? `Group: ${g?.name || r.group_id}`
          : r.department_id
          ? `Dept: ${dep?.name || r.department_id}`
          : `Role: ${roleMeta?.label || r.role_code}`;
        return {
          userId: r.user_id || undefined,
          groupId: r.group_id || undefined,
          departmentId: r.department_id || undefined,
          roleCode: r.role_code || undefined,
          label,
          email: u?.email || undefined,
          canView: !!r.can_view,
          canEdit: !!r.can_edit,
          canDownload: !!r.can_download,
          canManage: !!r.can_manage,
          canDelete: !!r.can_delete,
        };
      }),
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load document permissions.") };
  }
}

export async function saveDocumentPermissionsAction(params: {
  documentId: string;
  grants: {
    userId?: string;
    groupId?: string;
    departmentId?: string;
    roleCode?: string;
    canView: boolean;
    canEdit: boolean;
    canDownload: boolean;
    canManage: boolean;
    canDelete: boolean;
  }[];
}): Promise<Result> {
  try {
    const actor = await dmsActor();
    if (!isUuid(params.documentId)) return { success: false, error: "Invalid document." };
    const shareSettings = await readDmsShareSettings();
    if (!shareSettings.allowDocumentRestriction && (params.grants || []).length > 0) {
      return { success: false, error: "Document-level permission restrictions are disabled in Share Settings." };
    }
    for (const g of params.grants || []) {
      if (isUuid(g.userId) && !shareSettings.document.userWise) {
        return { success: false, error: "User-wise document sharing is disabled in Share Settings." };
      }
      if (isUuid(g.groupId) && !shareSettings.document.groupWise) {
        return { success: false, error: "Group-wise document sharing is disabled in Share Settings." };
      }
      if (isUuid(g.departmentId) && !shareSettings.document.departmentWise) {
        return { success: false, error: "Department-wise document sharing is disabled in Share Settings." };
      }
    }

    const payload = (params.grants || []).map((g) => ({
      user_id: isUuid(g.userId) ? g.userId : null,
      group_id: isUuid(g.groupId) ? g.groupId : null,
      department_id: isUuid(g.departmentId) ? g.departmentId : null,
      role_code: !isUuid(g.userId) && !isUuid(g.groupId) && !isUuid(g.departmentId) && g.roleCode ? String(g.roleCode).toUpperCase() : null,
      can_view: !!g.canView,
      can_edit: !!g.canEdit,
      can_download: !!g.canDownload,
      can_manage: !!g.canManage,
      can_delete: !!g.canDelete,
    }));
    const { error } = await supabaseAdmin.rpc("fn_dms_set_document_permissions", {
      p_actor: actor.id,
      p_base: actor.base,
      p_document: params.documentId,
      p_grants: payload,
    });
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not save document permissions.") };
  }
}
