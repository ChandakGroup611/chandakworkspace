"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Folder,
  RefreshCw,
  Search,
} from "lucide-react";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import {
  fetchFolderDocumentsAction,
  fetchFolderTreeAction,
  type DmsDocumentSummary,
  type DmsFolderNode,
} from "@/lib/actions/dms-core";
import {
  transferDocumentsBulkAction,
  transferFolderAction,
} from "@/lib/actions/dms-enterprise";
import { Dms3dFileIcon, Dms3dFolderIcon } from "./Dms3dIcons";
import { formatSizeWithPages } from "@/lib/dms/format";

interface FlatFolder {
  id: string;
  parentId: string | null;
  name: string;
  displayPath: string;
  path: string;
  colorToken?: string | null;
  documentCount: number;
  canOpen: boolean;
  canManage: boolean;
  canUpload: boolean;
  canCreateFolder: boolean;
}

export function DmsTransferView({ workspaceId = "CHANDAK_CORP" }: { workspaceId?: string }) {
  const [tab, setTab] = useState<"FOLDERS" | "DOCUMENTS">("FOLDERS");
  const [loadingTree, setLoadingTree] = useState(true);
  const [flatFolders, setFlatFolders] = useState<FlatFolder[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  // Folder transfer state
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [targetFolderParentId, setTargetFolderParentId] = useState<string>("");
  const [permissionMode, setPermissionMode] = useState<"INHERIT_TARGET" | "KEEP_EXISTING">("INHERIT_TARGET");
  const [submittingFolder, setSubmittingFolder] = useState(false);

  // Document transfer state
  const [sourceDocFolderId, setSourceDocFolderId] = useState<string>("");
  const [sourceDocuments, setSourceDocuments] = useState<DmsDocumentSummary[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
  const [targetDocFolderId, setTargetDocFolderId] = useState<string>("");
  const [submittingDocs, setSubmittingDocs] = useState(false);

  const loadTree = useCallback(async () => {
    setLoadingTree(true);
    const res = await fetchFolderTreeAction(workspaceId);
    setLoadingTree(false);
    if (!res.success || !res.folders) {
      toast.error(res.error || "Could not load folders.");
      return;
    }

    const list: FlatFolder[] = [];
    const walk = (nodes: DmsFolderNode[], prefix = "") => {
      for (const n of nodes) {
        const displayPath = prefix ? `${prefix} / ${n.name}` : n.name;
        list.push({
          id: n.id,
          parentId: n.parentId,
          name: n.name,
          displayPath,
          path: n.path,
          colorToken: n.colorToken,
          documentCount: n.documentCount || 0,
          canOpen: n.canOpen !== false,
          canManage: Boolean(n.rights?.admin || n.rights?.manage),
          canUpload: Boolean(n.rights?.upload || n.rights?.admin),
          canCreateFolder: Boolean(n.rights?.create_folder || n.rights?.admin),
        });
        if (n.children?.length) walk(n.children, displayPath);
      }
    };
    walk(res.folders);
    setFlatFolders(list);
    if (!sourceDocFolderId) {
      const firstOpen = list.find((f) => f.canOpen && f.documentCount > 0) || list.find((f) => f.canOpen);
      if (firstOpen) setSourceDocFolderId(firstOpen.id);
    }
  }, [workspaceId, sourceDocFolderId]);

  useEffect(() => {
    loadTree();
  }, [loadTree]);

  const loadSourceDocs = useCallback(async () => {
    if (!sourceDocFolderId) {
      setSourceDocuments([]);
      return;
    }
    setLoadingDocs(true);
    const res = await fetchFolderDocumentsAction({ folderId: sourceDocFolderId, limit: 200 });
    setLoadingDocs(false);
    if (res.success && res.documents) {
      setSourceDocuments(res.documents);
    } else {
      setSourceDocuments([]);
    }
    setSelectedDocIds(new Set());
  }, [sourceDocFolderId]);

  useEffect(() => {
    if (tab === "DOCUMENTS") {
      loadSourceDocs();
    }
  }, [tab, loadSourceDocs]);

  const transferableFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return flatFolders.filter((f) => {
      if (!f.parentId || !f.canManage) return false;
      if (!q) return true;
      return f.name.toLowerCase().includes(q) || f.displayPath.toLowerCase().includes(q);
    });
  }, [flatFolders, searchQuery]);

  const selectedSourceFolder = useMemo(
    () => flatFolders.find((f) => f.id === selectedFolderId) || null,
    [flatFolders, selectedFolderId]
  );

  const destinationParents = useMemo(() => {
    return flatFolders.filter((f) => {
      if (!f.canOpen || !f.canCreateFolder) return false;
      if (selectedSourceFolder) {
        if (f.id === selectedSourceFolder.id) return false;
        if (f.id === selectedSourceFolder.parentId) return false;
        if (f.path.startsWith(`${selectedSourceFolder.path}.`)) return false;
      }
      return true;
    });
  }, [flatFolders, selectedSourceFolder]);

  const docDestinationOptions = useMemo(() => {
    return flatFolders.filter((f) => f.canOpen && f.canUpload && f.id !== sourceDocFolderId);
  }, [flatFolders, sourceDocFolderId]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sourceDocuments.filter((d) => {
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.originalFileName.toLowerCase().includes(q) ||
        (d.referenceNumber || "").toLowerCase().includes(q)
      );
    });
  }, [sourceDocuments, searchQuery]);

  const lockedSelectedCount = useMemo(() => {
    return filteredDocs.filter((d) => selectedDocIds.has(d.id) && d.isLocked && !d.lockedByMe).length;
  }, [filteredDocs, selectedDocIds]);

  const handleFolderTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolderId || !targetFolderParentId) {
      toast.error("Select both source folder and destination parent.");
      return;
    }
    setSubmittingFolder(true);
    const res = await transferFolderAction({
      folderId: selectedFolderId,
      targetParentId: targetFolderParentId,
      permissionMode,
    });
    setSubmittingFolder(false);
    if (!res.success) {
      toast.error(res.error || "Folder transfer failed.");
      return;
    }
    toast.success(
      `Transferred folder (${res.propagatedSubfolders} subfolder(s), ${res.documentsMoved} document(s)).`
    );
    setSelectedFolderId("");
    setTargetFolderParentId("");
    await loadTree();
  };

  const handleDocumentTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedDocIds.size === 0 || !targetDocFolderId) {
      toast.error("Select documents and a destination folder.");
      return;
    }
    setSubmittingDocs(true);
    const res = await transferDocumentsBulkAction({
      documentIds: Array.from(selectedDocIds),
      targetFolderId: targetDocFolderId,
    });
    setSubmittingDocs(false);
    if (!res.success) {
      toast.error(res.error || "Document transfer failed.");
      return;
    }
    if (res.skipped > 0 && res.errors.length > 0) {
      toast.warning(`Moved ${res.moved} document(s); skipped ${res.skipped}: ${res.errors[0]}`);
    } else {
      toast.success(`Transferred ${res.moved} document(s).`);
    }
    setTargetDocFolderId("");
    await loadSourceDocs();
    await loadTree();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-border bg-sunken p-1 gap-1">
          <AppButton
            size="sm"
            variant={tab === "FOLDERS" ? "primary" : "ghost"}
            onClick={() => setTab("FOLDERS")}
            leftIcon={<Folder className="h-3.5 w-3.5" />}
          >
            Transfer folders
          </AppButton>
          <AppButton
            size="sm"
            variant={tab === "DOCUMENTS" ? "primary" : "ghost"}
            onClick={() => setTab("DOCUMENTS")}
            leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
          >
            Transfer documents
          </AppButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AppButton
            size="sm"
            variant="outline"
            onClick={loadTree}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh
          </AppButton>
          <Link
            href="/design/dms"
            className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-sunken"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to DMS folders</span>
          </Link>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={tab === "FOLDERS" ? "Filter folders…" : "Filter documents…"}
          className="h-9 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-foreground"
        />
      </div>

      {tab === "FOLDERS" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <AppCard className="lg:col-span-7">
            <AppCardHeader>
              <AppCardTitle>1. Select Source Folder ({transferableFolders.length} eligible)</AppCardTitle>
            </AppCardHeader>
            <AppCardContent className="max-h-[460px] overflow-y-auto divide-y divide-border p-0">
              {loadingTree ? (
                <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading folder hierarchy…" /></div>
              ) : transferableFolders.length === 0 ? (
                <p className="p-6 text-center text-xs text-muted-foreground">
                  No subfolders available to transfer under your current permissions.
                </p>
              ) : (
                transferableFolders.map((f) => {
                  const selected = selectedFolderId === f.id;
                  return (
                    <div
                      key={f.id}
                      onClick={() => {
                        setSelectedFolderId(f.id);
                        setTargetFolderParentId("");
                      }}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer text-xs ${
                        selected ? "bg-accent-soft text-primary" : "hover:bg-sunken/50"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Dms3dFolderIcon folderName={f.name} colorToken={f.colorToken} open={selected} className="h-5 w-5 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground truncate">{f.name}</div>
                          <div className="text-xs text-muted-foreground truncate">{f.displayPath}</div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-xs text-muted-foreground">
                        {f.documentCount} docs
                      </span>
                    </div>
                  );
                })
              )}
            </AppCardContent>
          </AppCard>

          <AppCard className="lg:col-span-5">
            <AppCardHeader>
              <AppCardTitle>2. Destination &amp; Access Rules</AppCardTitle>
            </AppCardHeader>
            <AppCardContent>
              <form onSubmit={handleFolderTransfer} className="space-y-4 text-xs">
                <div className="rounded-lg border border-border bg-sunken/50 p-3">
                  <div className="text-xs text-muted-foreground font-medium">Selected source</div>
                  <div className="font-semibold text-foreground mt-0.5 truncate">
                    {selectedSourceFolder ? selectedSourceFolder.displayPath : "Choose a folder on the left"}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Destination parent folder *
                  </label>
                  <select
                    value={targetFolderParentId}
                    onChange={(e) => setTargetFolderParentId(e.target.value)}
                    disabled={!selectedSourceFolder}
                    required
                    className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground disabled:opacity-50"
                  >
                    <option value="">Select destination parent…</option>
                    {destinationParents.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.displayPath}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2 rounded-lg border border-border p-3 bg-background">
                  <div className="font-semibold text-foreground">Permission behavior</div>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="transferViewPermMode"
                      checked={permissionMode === "INHERIT_TARGET"}
                      onChange={() => setPermissionMode("INHERIT_TARGET")}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-medium text-foreground block">Inherit destination ACL (recommended)</span>
                      <span className="text-xs text-muted-foreground">
                        Realigns access rules with the new parent folder automatically.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="transferViewPermMode"
                      checked={permissionMode === "KEEP_EXISTING"}
                      onChange={() => setPermissionMode("KEEP_EXISTING")}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-medium text-foreground block">Keep custom grants</span>
                      <span className="text-xs text-muted-foreground">
                        Preserves folder-level explicit user/group grants after move.
                      </span>
                    </span>
                  </label>
                </div>

                <AppButton
                  type="submit"
                  className="w-full"
                  isLoading={submittingFolder}
                  disabled={!selectedFolderId || !targetFolderParentId}
                  leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                >
                  Transfer Folder &amp; Subtree
                </AppButton>
              </form>
            </AppCardContent>
          </AppCard>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <AppCard className="lg:col-span-7">
            <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <AppCardTitle>1. Select Documents ({selectedDocIds.size} picked)</AppCardTitle>
              <select
                aria-label="Source folder"
                value={sourceDocFolderId}
                onChange={(e) => setSourceDocFolderId(e.target.value)}
                className="h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground max-w-[260px]"
              >
                {flatFolders
                  .filter((f) => f.canOpen)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.displayPath} ({f.documentCount})
                    </option>
                  ))}
              </select>
            </AppCardHeader>
            <AppCardContent className="max-h-[460px] overflow-y-auto divide-y divide-border p-0">
              {loadingDocs ? (
                <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading documents…" /></div>
              ) : filteredDocs.length === 0 ? (
                <p className="p-6 text-center text-xs text-muted-foreground">No documents found in this folder.</p>
              ) : (
                filteredDocs.map((d) => {
                  const checked = selectedDocIds.has(d.id);
                  const canMove = Boolean(d.rights?.edit && (!d.isLocked || d.lockedByMe));
                  return (
                    <label
                      key={d.id}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs ${
                        canMove ? "cursor-pointer hover:bg-sunken/50" : "opacity-60"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={!canMove}
                          checked={checked}
                          onChange={(e) => {
                            setSelectedDocIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(d.id);
                              else next.delete(d.id);
                              return next;
                            });
                          }}
                        />
                        <Dms3dFileIcon fileName={d.originalFileName} className="h-5 w-5 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground truncate">{d.title}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {d.docTypeCode} · v{d.currentVersionNo} · {formatSizeWithPages(d.fileSizeBytes, d.pageCount)}
                          </div>
                        </div>
                      </div>
                      {d.isLocked && !d.lockedByMe ? (
                        <span className="shrink-0 text-xs text-warning-text font-medium">Checked out</span>
                      ) : d.approvalStatus === "APPROVED" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success-text shrink-0" />
                      ) : null}
                    </label>
                  );
                })
              )}
            </AppCardContent>
          </AppCard>

          <AppCard className="lg:col-span-5">
            <AppCardHeader>
              <AppCardTitle>2. Target Destination Folder</AppCardTitle>
            </AppCardHeader>
            <AppCardContent>
              <form onSubmit={handleDocumentTransfer} className="space-y-4 text-xs">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Destination folder *
                  </label>
                  <select
                    value={targetDocFolderId}
                    onChange={(e) => setTargetDocFolderId(e.target.value)}
                    required
                    className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                  >
                    <option value="">Select destination folder…</option>
                    {docDestinationOptions.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.displayPath}
                      </option>
                    ))}
                  </select>
                </div>

                {lockedSelectedCount > 0 && (
                  <div className="rounded-lg border border-warning-border bg-warning-soft p-2.5 text-warning-text flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{lockedSelectedCount} checked-out document(s) will be skipped automatically.</span>
                  </div>
                )}

                <AppButton
                  type="submit"
                  className="w-full"
                  isLoading={submittingDocs}
                  disabled={selectedDocIds.size === 0 || !targetDocFolderId}
                  leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                >
                  Transfer {selectedDocIds.size} Document(s)
                </AppButton>
              </form>
            </AppCardContent>
          </AppCard>
        </div>
      )}
    </div>
  );
}
