"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  AlertTriangle,
  ArrowRightLeft,
  Clock,
  Download,
  FileText,
  Folder,
  History,
  Info,
  Palette,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { EnterpriseDrawerShell } from "@/components/ui/enterprise/EnterpriseDrawerShell";
import {
  DMS_FOLDER_COLORS,
  Dms3dFolderIcon,
} from "./Dms3dIcons";
import {
  updateFolderAction,
  deleteFolderAction,
  type DmsFolderNode,
} from "@/lib/actions/dms-core";
import {
  fetchFolderInfoAndAuditAction,
  preflightFolderDeleteAction,
  transferDocumentsBulkAction,
  transferFolderAction,
  type FolderDeletePreflight,
  type FolderInfoAndAudit,
} from "@/lib/actions/dms-enterprise";
import { formatBytes } from "./DmsDocumentPanel";

// ---------------------------------------------------------------------------
// 1. Folder Edit (Name + Color) Modal
// ---------------------------------------------------------------------------

export function DmsFolderEditModal({
  folder,
  onClose,
  onSaved,
}: {
  folder: DmsFolderNode;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(folder.name);
  const [colorToken, setColorToken] = useState<string>(folder.colorToken || "");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return toast.error("Folder name is required.");
    setSaving(true);
    const res = await updateFolderAction({
      folderId: folder.id,
      name: clean,
      colorToken: colorToken || null,
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not update folder.");
      return;
    }
    const childCount = res.propagatedChildren || 0;
    toast.success(
      childCount > 0
        ? `Folder updated (propagated hierarchy across ${childCount} subfolder(s)).`
        : "Folder updated."
    );
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-60 bg-[var(--overlay)] flex items-center justify-center p-4">
      <div className="bg-surface border border-border rounded-xl shadow-lg max-w-md w-full overflow-hidden max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Dms3dFolderIcon folderName={name || folder.name} colorToken={colorToken || null} className="h-5 w-5 shrink-0" />
            <h3 className="text-sm font-semibold text-foreground truncate">Edit folder &amp; color</h3>
          </div>
          <AppButton type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X className="h-4 w-4" />
          </AppButton>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">
              Folder name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Renaming updates this folder path across all nested subfolders automatically.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Palette className="h-3.5 w-3.5" /> Folder color
              </span>
              {colorToken && (
                <AppButton type="button" variant="link" size="sm" onClick={() => setColorToken("")}>
                  Auto default
                </AppButton>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {DMS_FOLDER_COLORS.map((c) => {
                const selected = colorToken === c.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setColorToken(c.key)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                      selected
                        ? "border-primary bg-accent-soft text-foreground font-semibold"
                        : "border-border bg-background text-muted-foreground hover:bg-sunken"
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full shrink-0 border border-border"
                      style={{ backgroundColor: c.token }}
                    />
                    <span className="truncate">{c.label.split(" ")[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
            <AppButton type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </AppButton>
            <AppButton type="submit" size="sm" isLoading={saving} disabled={!name.trim()}>
              Save changes
            </AppButton>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Folder Delete with Dependency Preflight Inspector
// ---------------------------------------------------------------------------

export function DmsDeleteFolderDependencyModal({
  folder,
  onClose,
  onDeleted,
  onOpenBin,
  onOpenTransfer,
}: {
  folder: DmsFolderNode;
  onClose: () => void;
  onDeleted: () => void;
  onOpenBin: () => void;
  onOpenTransfer: (folder: DmsFolderNode) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [preflight, setPreflight] = useState<FolderDeletePreflight | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true);
    preflightFolderDeleteAction(folder.id).then((res) => {
      if (!live) return;
      setLoading(false);
      if (res.success) setPreflight(res.preflight);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [folder.id]);

  const handleConfirmDelete = async () => {
    setDeleting(true);
    const res = await deleteFolderAction(folder.id);
    setDeleting(false);
    if (!res.success) {
      toast.error(res.error || "Could not delete folder.");
      return;
    }
    toast.success(`Folder "${folder.name}" deleted.`);
    onDeleted();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-60 bg-[var(--overlay)] flex items-center justify-center p-4">
      <div className="bg-surface border border-border rounded-xl shadow-lg max-w-lg w-full overflow-hidden max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Trash2 className="h-4 w-4 text-danger-text shrink-0" />
            <h3 className="text-sm font-semibold text-foreground truncate">
              Delete folder &mdash; Dependency Check
            </h3>
          </div>
          <AppButton type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X className="h-4 w-4" />
          </AppButton>
        </div>

        <div className="p-4 space-y-4 text-xs">
          {loading ? (
            <p className="py-6 text-center text-muted-foreground">Scanning folder dependencies…</p>
          ) : error ? (
            <div className="rounded-lg border border-danger-border bg-danger-soft p-3 text-danger-text">
              {error}
            </div>
          ) : preflight ? (
            <>
              <div className="rounded-lg border border-border bg-sunken/50 p-3 flex items-center gap-3">
                <Dms3dFolderIcon folderName={preflight.folderName} colorToken={folder.colorToken} className="h-7 w-7 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-foreground truncate">{preflight.folderName}</div>
                  <div className="text-xs text-muted-foreground truncate">{preflight.displayPath}</div>
                </div>
              </div>

              {preflight.blockingReasons.length > 0 ? (
                <div className="rounded-lg border border-warning-border bg-warning-soft p-3 space-y-2 text-warning-text">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Deletion blocked until child items are cleared or transferred:
                  </div>
                  <ul className="list-disc pl-5 space-y-1">
                    {preflight.blockingReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="rounded-lg border border-success-border bg-success-soft p-3 text-success-text font-medium">
                  Zero blocking child folders or documents remain. Safe to delete.
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="rounded-lg border border-border bg-background p-2.5">
                  <div className="text-xs text-muted-foreground">Child subfolders</div>
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {preflight.dependencies.activeSubfoldersCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5">
                  <div className="text-xs text-muted-foreground">Active documents</div>
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {preflight.dependencies.activeDocumentsCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5">
                  <div className="text-xs text-muted-foreground">Recycle bin docs</div>
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {preflight.dependencies.recycleBinCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5">
                  <div className="text-xs text-muted-foreground">Active share links</div>
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {preflight.dependencies.activeShareCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5">
                  <div className="text-xs text-muted-foreground">Permission grants</div>
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {preflight.dependencies.permissionGrantCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5">
                  <div className="text-xs text-muted-foreground">Doc-type links</div>
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {preflight.dependencies.docTypeLinkCount}
                  </div>
                </div>
              </div>

              {preflight.dependencies.activeSubfolders.length > 0 && (
                <div className="space-y-1">
                  <div className="font-semibold text-muted-foreground">Nested subfolders</div>
                  <div className="max-h-24 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border">
                    {preflight.dependencies.activeSubfolders.map((sf) => (
                      <div key={sf.id} className="px-2.5 py-1.5 text-xs flex items-center gap-2">
                        <Folder className="h-3 w-3 text-muted-foreground shrink-0" />
                        <span className="truncate">{sf.displayPath}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {preflight.dependencies.activeDocuments.length > 0 && (
                <div className="space-y-1">
                  <div className="font-semibold text-muted-foreground">Documents inside</div>
                  <div className="max-h-24 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border">
                    {preflight.dependencies.activeDocuments.map((doc) => (
                      <div key={doc.id} className="px-2.5 py-1.5 text-xs flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0 truncate">
                          <FileText className="h-3 w-3 text-muted-foreground shrink-0" />
                          <span className="truncate">{doc.title}</span>
                        </span>
                        <span className="text-xs font-mono text-muted-foreground shrink-0">{doc.approvalStatus}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
            <div className="flex flex-wrap gap-2">
              {preflight && preflight.dependencies.recycleBinCount > 0 && (
                <AppButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenBin();
                  }}
                >
                  Open recycle bin
                </AppButton>
              )}
              {preflight &&
                !preflight.isRoot &&
                (preflight.dependencies.activeSubfoldersCount > 0 || preflight.dependencies.activeDocumentsCount > 0) && (
                  <AppButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenTransfer(folder);
                    }}
                    leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                  >
                    Transfer items
                  </AppButton>
                )}
            </div>

            <div className="flex flex-wrap gap-2">
              <AppButton type="button" variant="secondary" size="sm" onClick={onClose}>
                Close
              </AppButton>
              <AppButton
                type="button"
                variant="destructive"
                size="sm"
                disabled={!preflight?.canDelete || deleting}
                isLoading={deleting}
                onClick={handleConfirmDelete}
              >
                Delete folder
              </AppButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Transfer Folder OR Documents Dialog
// ---------------------------------------------------------------------------

export function DmsTransferDialog({
  mode,
  sourceFolder,
  documentIds = [],
  documentLabels = [],
  flatFolders,
  onClose,
  onCompleted,
}: {
  mode: "FOLDER" | "DOCUMENTS";
  sourceFolder?: DmsFolderNode | null;
  documentIds?: string[];
  documentLabels?: string[];
  flatFolders: { id: string; name: string; path?: string; canOpen: boolean }[];
  onClose: () => void;
  onCompleted: () => void;
}) {
  const [targetId, setTargetId] = useState("");
  const [permissionMode, setPermissionMode] = useState<"INHERIT_TARGET" | "KEEP_EXISTING">("INHERIT_TARGET");
  const [busy, setBusy] = useState(false);

  const destinationOptions = useMemo(() => {
    return flatFolders.filter((f) => {
      if (!f.canOpen) return false;
      if (mode === "FOLDER" && sourceFolder) {
        if (f.id === sourceFolder.id) return false;
        if (f.id === sourceFolder.parentId) return false;
        if (f.path && sourceFolder.path && f.path.startsWith(`${sourceFolder.path}.`)) return false;
      }
      return true;
    });
  }, [flatFolders, mode, sourceFolder]);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId) return toast.error("Select a destination folder.");
    setBusy(true);
    if (mode === "FOLDER" && sourceFolder) {
      const res = await transferFolderAction({
        folderId: sourceFolder.id,
        targetParentId: targetId,
        permissionMode,
      });
      setBusy(false);
      if (!res.success) return toast.error(res.error || "Could not transfer folder.");
      toast.success(
        `Folder transferred (${res.propagatedSubfolders} subfolder(s), ${res.documentsMoved} document(s) moved).`
      );
      onCompleted();
      onClose();
      return;
    }

    const res = await transferDocumentsBulkAction({
      documentIds,
      targetFolderId: targetId,
    });
    setBusy(false);
    if (!res.success) return toast.error(res.error || "Could not transfer documents.");
    if (res.skipped > 0 && res.errors.length > 0) {
      toast.warning(`Moved ${res.moved} document(s); skipped ${res.skipped}: ${res.errors[0]}`);
    } else {
      toast.success(`Transferred ${res.moved} document(s) cleanly.`);
    }
    onCompleted();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-60 bg-[var(--overlay)] flex items-center justify-center p-4">
      <div className="bg-surface border border-border rounded-xl shadow-lg max-w-md w-full overflow-hidden max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">
              {mode === "FOLDER" ? "Transfer Folder Hierarchy" : `Transfer ${documentIds.length} Document(s)`}
            </h3>
          </div>
          <AppButton type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X className="h-4 w-4" />
          </AppButton>
        </div>

        <form onSubmit={handleTransfer} className="p-4 space-y-4 text-xs">
          <div className="rounded-lg border border-border bg-sunken/50 p-3 space-y-1">
            <div className="text-xs font-semibold text-muted-foreground">
              {mode === "FOLDER" ? "Source folder (with all subfolders & docs)" : "Selected documents"}
            </div>
            {mode === "FOLDER" && sourceFolder ? (
              <div className="font-semibold text-foreground">{sourceFolder.displayPath || sourceFolder.name}</div>
            ) : (
              <div className="max-h-24 overflow-y-auto space-y-0.5 text-foreground">
                {documentLabels.slice(0, 8).map((lbl, i) => (
                  <div key={i} className="truncate font-medium">
                    &bull; {lbl}
                  </div>
                ))}
                {documentLabels.length > 8 && (
                  <div className="text-muted-foreground">…and {documentLabels.length - 8} more</div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">
              Destination folder *
            </label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              required
              className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">Select destination folder…</option>
              {destinationOptions.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          {mode === "FOLDER" && (
            <div className="space-y-2 rounded-lg border border-border p-3 bg-background">
              <div className="font-semibold text-foreground">Folder permission handling</div>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="permTransferMode"
                  checked={permissionMode === "INHERIT_TARGET"}
                  onChange={() => setPermissionMode("INHERIT_TARGET")}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-medium block text-foreground">Inherit destination access (recommended)</span>
                  <span className="text-xs text-muted-foreground">
                    Aligns transferred folder visibility with the new parent hierarchy.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="permTransferMode"
                  checked={permissionMode === "KEEP_EXISTING"}
                  onChange={() => setPermissionMode("KEEP_EXISTING")}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-medium block text-foreground">Preserve existing folder grants</span>
                  <span className="text-xs text-muted-foreground">
                    Keeps custom user/group grants attached to the moved folder.
                  </span>
                </span>
              </label>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-border">
            <AppButton type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </AppButton>
            <AppButton type="submit" size="sm" isLoading={busy} disabled={!targetId}>
              Confirm transfer
            </AppButton>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Folder Info Details & Folder Audit Log Drawer
// ---------------------------------------------------------------------------

const ACTION_BADGE_LABELS: Record<string, string> = {
  FOLDER_OPENED: "Opened",
  FOLDER_CREATED: "Created",
  FOLDER_RENAMED: "Renamed",
  FOLDER_UPDATED: "Updated",
  FOLDER_TRANSFERRED: "Transferred",
  FOLDER_DELETED: "Deleted",
  DOCUMENT_CREATED: "Doc Added",
  DOCUMENT_VERSION_ADDED: "New Version",
  DOCUMENT_UPDATED: "Doc Edited",
  DOCUMENT_MOVED: "Doc Moved",
  DOCUMENT_DELETED: "Doc Deleted",
  DOCUMENT_RESTORED: "Restored",
  DOCUMENT_PURGED: "Purged",
  QC_APPROVED: "QC Approved",
  QC_REJECTED: "QC Rejected",
  SHARE_CREATED: "Shared",
  SHARE_REVOKED: "Share Revoked",
};

export function DmsFolderInfoAuditDrawer({
  folderId,
  onClose,
}: {
  folderId: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"INFO" | "AUDIT">("INFO");
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<FolderInfoAndAudit | null>(null);
  const [error, setError] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const [auditFilter, setAuditFilter] = useState<"ALL" | "OPENS" | "CHANGES">("ALL");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    fetchFolderInfoAndAuditAction(folderId).then((res) => {
      if (!live) return;
      setLoading(false);
      if (res.success) setData(res.data);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [folderId, retryTick]);

  const filteredLogs = useMemo(() => {
    const entries = data?.auditEntries || [];
    if (auditFilter === "OPENS") return entries.filter((e) => e.action === "FOLDER_OPENED");
    if (auditFilter === "CHANGES") return entries.filter((e) => e.action !== "FOLDER_OPENED");
    return entries;
  }, [data?.auditEntries, auditFilter]);

  const exportAuditCsv = () => {
    if (!data) return;
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [
      ["Timestamp", "Action", "Entity Type", "Actor", "Actor Email", "Details"].map(esc).join(","),
      ...filteredLogs.map((e) =>
        [
          e.createdAt,
          ACTION_BADGE_LABELS[e.action] || e.action,
          e.entityType,
          e.actorName,
          e.actorEmail || "",
          JSON.stringify(e.details || {}),
        ]
          .map(esc)
          .join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.folder.name.replace(/[^a-zA-Z0-9_-]/g, "_")}-audit.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <EnterpriseDrawerShell
      title={
        <div className="flex items-center gap-2 min-w-0">
          {data ? (
            <Dms3dFolderIcon folderName={data.folder.name} colorToken={data.folder.colorToken} className="h-5 w-5 shrink-0" />
          ) : (
            <Info className="h-4 w-4 text-primary shrink-0" />
          )}
          <span className="truncate">{data?.folder.name || "Folder Details & Audit"}</span>
        </div>
      }
      subtitle={data?.folder.displayPath || "Folder dossier and activity stream"}
      onClose={onClose}
      size="md"
    >
      {loading ? (
        <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading folder details &amp; activity log…" /></div>
      ) : error ? (
        <div className="rounded-lg border border-danger-border bg-danger-soft p-3 text-xs text-danger-text flex items-center justify-between gap-3">
          <span>{error}</span>
          <AppButton size="sm" variant="outline" onClick={() => setRetryTick((t) => t + 1)}>
            Retry
          </AppButton>
        </div>
      ) : data ? (
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border bg-sunken p-1 gap-1">
              <AppButton
                size="sm"
                variant={tab === "INFO" ? "primary" : "ghost"}
                onClick={() => setTab("INFO")}
                leftIcon={<Info className="h-3.5 w-3.5" />}
              >
                Folder info
              </AppButton>
              <AppButton
                size="sm"
                variant={tab === "AUDIT" ? "primary" : "ghost"}
                onClick={() => setTab("AUDIT")}
                leftIcon={<History className="h-3.5 w-3.5" />}
              >
                Audit Log ({data.auditEntries.length})
              </AppButton>
            </div>
            {tab === "AUDIT" && filteredLogs.length > 0 && (
              <AppButton size="sm" variant="outline" onClick={exportAuditCsv} leftIcon={<Download className="h-3.5 w-3.5" />}>
                CSV
              </AppButton>
            )}
          </div>

          {tab === "INFO" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-xs text-muted-foreground">Documents (subtree)</div>
                  <div className="text-base font-semibold text-foreground tabular-nums">
                    {data.metrics.totalDocuments}
                  </div>
                  <div className="text-xs text-muted-foreground">Direct: {data.metrics.directDocuments}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-xs text-muted-foreground">Subfolders</div>
                  <div className="text-base font-semibold text-foreground tabular-nums">
                    {data.metrics.totalSubfolders}
                  </div>
                  <div className="text-xs text-muted-foreground">Direct: {data.metrics.directSubfolders}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-xs text-muted-foreground">Storage used</div>
                  <div className="text-base font-semibold text-foreground tabular-nums">
                    {formatBytes(data.metrics.totalStorageBytes)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    In bin: {data.metrics.recycleBinDocuments}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-surface divide-y divide-border">
                <div className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">Full hierarchy path</span>
                  <span className="font-medium text-foreground text-right">{data.folder.displayPath}</span>
                </div>
                <div className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">Created by</span>
                  <span className="font-medium text-foreground">{data.folder.createdByName}</span>
                </div>
                <div className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">Created at</span>
                  <span className="font-mono text-xs text-foreground">
                    {new Date(data.folder.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">Last updated</span>
                  <span className="font-mono text-xs text-foreground">
                    {new Date(data.folder.updatedAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">Access inheritance</span>
                  <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                    {data.folder.inheritPermissions ? "Inherits Parent + Grants" : "Restricted (Custom ACL)"} ({data.metrics.permissionGrants})
                  </span>
                </div>
                <div className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">QC workflow</span>
                  <span className="font-medium text-foreground">
                    {data.folder.approvalRequired
                      ? `${data.folder.qaStatus}${data.folder.qaAssigneeName ? ` (${data.folder.qaAssigneeName})` : ""}`
                      : "Not required"}
                  </span>
                </div>
                <div className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">QC breakdown</span>
                  <span className="font-mono text-xs text-foreground">
                    {data.metrics.approvedDocuments} Approved · {data.metrics.pendingQcDocuments} Pending · {data.metrics.rejectedDocuments} Rejected
                  </span>
                </div>
                {data.metrics.linkedDocTypes.length > 0 && (
                  <div className="flex flex-col gap-1 px-3 py-2">
                    <span className="text-muted-foreground">Restricted document types</span>
                    <div className="flex flex-wrap gap-1">
                      {data.metrics.linkedDocTypes.map((dt) => (
                        <span key={dt} className="rounded bg-sunken border border-border px-1.5 py-0.5 text-xs text-foreground">
                          {dt}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["ALL", "All activity"],
                    ["CHANGES", "Changes, uploads & moves"],
                    ["OPENS", "Folder opens"],
                  ] as const
                ).map(([k, lbl]) => (
                  <AppButton
                    key={k}
                    size="sm"
                    variant={auditFilter === k ? "primary" : "outline"}
                    onClick={() => setAuditFilter(k)}
                  >
                    {lbl}
                  </AppButton>
                ))}
              </div>

              {filteredLogs.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">No recorded activity matches this filter yet.</p>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border bg-surface">
                  {filteredLogs.map((entry) => {
                    const detailTitle =
                      entry.details?.title ||
                      entry.details?.new_name ||
                      entry.details?.folder_name ||
                      entry.details?.name ||
                      "";
                    return (
                      <div key={entry.id} className="p-2.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            <Clock className="h-3 w-3 text-primary" />
                            {ACTION_BADGE_LABELS[entry.action] || entry.action}
                            {detailTitle ? <span className="font-normal text-muted-foreground">· {String(detailTitle)}</span> : null}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {new Date(entry.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>
                            By <strong className="text-foreground">{entry.actorName}</strong>
                            {entry.actorEmail ? ` (${entry.actorEmail})` : ""}
                          </span>
                          <span className="font-mono text-xs">{entry.entityType}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}
    </EnterpriseDrawerShell>
  );
}
