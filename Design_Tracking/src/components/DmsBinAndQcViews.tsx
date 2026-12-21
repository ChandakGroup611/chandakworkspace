"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import {
  fetchQcQueueAction,
  fetchRecycleBinAction,
  purgeDocumentAction,
  restoreDocumentAction,
  submitFolderQaDecisionAction,
  submitQcDecisionAction,
  type DmsQaFolderItem,
  type DmsQcItem,
  type DmsRecycleItem,
} from "@/lib/actions/dms-core";
import { bulkApproveQcAction } from "@/lib/actions/dms-extras";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");

/** Deleted documents the person can restore or purge. */
export function DmsRecycleBinView({ workspaceId, onRestored }: { workspaceId: string; onRestored?: () => void }) {
  const [items, setItems] = useState<DmsRecycleItem[] | null>(null);
  const [purging, setPurging] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchRecycleBinAction(workspaceId);
    if (res.success) setItems(res.items);
    else {
      toast.error(res.error);
      setItems([]);
    }
  }, [workspaceId]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => Promise<{ success: boolean; error?: string }>, ok: string) => {
    setBusy(true);
    try {
      const res = await fn();
      if (!res.success) return toast.error(res.error);
      toast.success(ok);
      setPurging(null);
      setReason("");
      await load();
      onRestored?.();
    } finally {
      setBusy(false);
    }
  };

  if (!items) return <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading the recycle bin…" /></div>;
  if (!items.length) return <p className="py-12 text-center text-xs text-muted-foreground">The recycle bin is empty.</p>;

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-xs">
        <thead className="bg-surface/50 border-b border-border text-muted-foreground font-semibold text-xs">
          <tr>
            <th className="py-2.5 px-3">Document</th>
            <th className="py-2.5 px-3">Folder</th>
            <th className="py-2.5 px-3">Deleted</th>
            <th className="py-2.5 px-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((i) => (
            <React.Fragment key={i.documentId}>
              <tr>
                <td className="py-2.5 px-3">
                  <div className="font-semibold text-foreground">{i.title}</div>
                  <div className="text-xs text-muted-foreground font-mono">{i.fileName}</div>
                </td>
                <td className="py-2.5 px-3">{i.folderName}</td>
                <td className="py-2.5 px-3">
                  {when(i.deletedAt)}
                  <div className="text-xs text-muted-foreground">{i.deletedByName}</div>
                </td>
                <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                  {i.canRestore && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => act(() => restoreDocumentAction(i.documentId), "Restored to its folder.")}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border font-semibold disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Restore
                    </button>
                  )}
                  {i.canPurge && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setReason("");
                        setPurging(purging === i.documentId ? null : i.documentId);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border text-danger-text font-semibold disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Purge
                    </button>
                  )}
                </td>
              </tr>
              {purging === i.documentId && (
                <tr>
                  <td colSpan={4} className="px-3 pb-3">
                    <div className="p-2.5 rounded-lg border border-border bg-danger-soft/40 space-y-2">
                      <p>Purging deletes every version of this file for good. It cannot be undone. The audit trail keeps a record.</p>
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Reason for purging"
                        className="w-full rounded-lg bg-surface border border-border px-2.5 py-1.5"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy || reason.trim().length < 5}
                          onClick={() => act(() => purgeDocumentAction(i.documentId, reason), "Purged.")}
                          className="px-3 py-1 rounded-lg bg-danger text-white font-semibold disabled:opacity-50"
                        >
                          Purge for good
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setPurging(null);
                            setReason("");
                          }}
                          className="px-3 py-1 rounded-lg border border-border bg-surface text-foreground font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Documents waiting for approval, oldest first, with inline Approve / Reject / Bulk Approve. */
export function DmsQcQueueView({
  workspaceId,
  folderId,
  folderName,
  onOpen,
  onOpenFolder,
  onChanged,
}: {
  workspaceId: string;
  folderId?: string;
  folderName?: string;
  onOpen: (item: DmsQcItem) => void;
  onOpenFolder?: (folderId: string) => void;
  onChanged?: () => void;
}) {
  const [items, setItems] = useState<DmsQcItem[] | null>(null);
  const [qaFolders, setQaFolders] = useState<DmsQaFolderItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkComment, setBulkComment] = useState("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [scopeFolderOnly, setScopeFolderOnly] = useState<boolean>(!!folderId);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setScopeFolderOnly(!!folderId);
  }, [folderId]);

  const load = useCallback(() => {
    fetchQcQueueAction(workspaceId).then((res) => {
      if (res.success) {
        setItems(res.items);
        setQaFolders(res.qaFolders || []);
      } else {
        toast.error(res.error);
        setItems([]);
        setQaFolders([]);
      }
    });
  }, [workspaceId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!items) return <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading document &amp; folder approval queue…" /></div>;

  const visibleItems = scopeFolderOnly && folderId ? items.filter((x) => x.folderId === folderId) : items;
  const visibleQaFolders = scopeFolderOnly && folderId ? qaFolders.filter((f) => f.folderId === folderId) : qaFolders;

  return (
    <div className="space-y-4">
      {visibleQaFolders.length > 0 && (
        <div className="rounded-lg border border-border bg-surface/40 overflow-hidden">
          <div className="px-3 py-2 border-b border-border bg-sunken/50 flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">
              Folders Pending QA Sign-Off ({visibleQaFolders.length})
            </span>
            <span className="text-xs text-muted-foreground">
              Folders marked for QC verification awaiting completion
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface/50 border-b border-border text-muted-foreground font-semibold text-xs">
                <tr>
                  <th className="py-2 px-3">Folder</th>
                  <th className="py-2 px-3">QA assignee</th>
                  <th className="py-2 px-3">Pending docs</th>
                  <th className="py-2 px-3">Updated</th>
                  <th className="py-2 px-3 text-right">Folder QA action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleQaFolders.map((f) => (
                  <tr key={f.folderId} className="hover:bg-surface/60">
                    <td className="py-2 px-3">
                      <div className="font-semibold text-foreground">{f.name}</div>
                      <div className="text-xs text-muted-foreground font-mono truncate max-w-xs">{f.path}</div>
                    </td>
                    <td className="py-2 px-3">{f.qaAssigneeName}</td>
                    <td className="py-2 px-3 tabular-nums">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${f.pendingDocCount > 0 ? "bg-warning-soft text-warning-text" : "bg-info-soft text-info-text"}`}>
                        {f.pendingDocCount} pending
                      </span>
                    </td>
                    <td className="py-2 px-3 text-muted-foreground">{when(f.updatedAt)}</td>
                    <td className="py-2 px-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busy || f.pendingDocCount > 0}
                        title={f.pendingDocCount > 0 ? "Approve pending documents inside folder first" : "Mark folder QA verification completed"}
                        onClick={async () => {
                          setBusy(true);
                          const res = await submitFolderQaDecisionAction({ folderId: f.folderId, decision: "COMPLETED" });
                          setBusy(false);
                          if (res.success) {
                            toast.success(`Folder "${f.name}" QA completed.`);
                            load();
                            onChanged?.();
                          } else {
                            toast.error(res.error);
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-theme-btn-primary text-theme-btn-primary-text hover:opacity-90 text-xs font-semibold disabled:opacity-50"
                      >
                        Approve folder QA
                      </button>
                      {onOpenFolder && (
                        <button
                          type="button"
                          onClick={() => onOpenFolder(f.folderId)}
                          className="px-2.5 py-1 rounded border border-border bg-surface text-xs font-medium hover:bg-sunken"
                        >
                          Open
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {folderId && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setScopeFolderOnly(true);
                setSelected(new Set());
              }}
              className={`px-2.5 py-1 rounded-md border font-semibold ${
                scopeFolderOnly ? "bg-accent-soft border-primary text-primary" : "border-border bg-surface text-foreground"
              }`}
            >
              This folder{folderName ? ` (${folderName})` : ""}
            </button>
            <button
              type="button"
              onClick={() => {
                setScopeFolderOnly(false);
                setSelected(new Set());
              }}
              className={`px-2.5 py-1 rounded-md border font-semibold ${
                !scopeFolderOnly ? "bg-accent-soft border-primary text-primary" : "border-border bg-surface text-foreground"
              }`}
            >
              All folders ({items.length})
            </button>
          </div>
          <span className="text-xs text-muted-foreground">{visibleItems.length} pending approval</span>
        </div>
      )}

      {!visibleItems.length ? (
        <p className="py-12 text-center text-xs text-muted-foreground">
          {scopeFolderOnly && folderId ? "No documents waiting for approval in this folder." : "Nothing is waiting for approval."}
        </p>
      ) : (
      <>
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-accent-soft/40 p-2.5 text-xs">
          <span className="font-semibold">{selected.size} selected</span>
          <input
            value={bulkComment}
            onChange={(e) => setBulkComment(e.target.value)}
            placeholder="Bulk approval comment (optional)"
            className="flex-1 min-w-[180px] rounded border border-border bg-surface px-2.5 py-1 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await bulkApproveQcAction(Array.from(selected), bulkComment);
              setBusy(false);
              if (res.success) {
                toast.success(`Approved ${res.approved} document(s)${res.skipped ? ` (${res.skipped} skipped)` : ""}`);
                setSelected(new Set());
                setBulkComment("");
                load();
                onChanged?.();
              } else toast.error(res.error);
            }}
            className="px-3 py-1 rounded bg-primary text-primary-foreground font-semibold disabled:opacity-50"
          >
            Bulk approve
          </button>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-xs">
          <thead className="bg-surface/50 border-b border-border text-muted-foreground font-semibold text-xs">
            <tr>
              <th className="py-2.5 px-3 w-8">
                <input
                  type="checkbox"
                  aria-label="Select all approval items"
                  checked={visibleItems.length > 0 && selected.size === visibleItems.length}
                  onChange={(e) => {
                    if (e.target.checked) setSelected(new Set(visibleItems.map((x) => x.documentId)));
                    else setSelected(new Set());
                  }}
                />
              </th>
              <th className="py-2.5 px-3">Document</th>
              <th className="py-2.5 px-3">Folder</th>
              <th className="py-2.5 px-3">Uploaded</th>
              <th className="py-2.5 px-3 text-right">Approval decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visibleItems.map((i) => (
              <React.Fragment key={i.documentId}>
                <tr onClick={() => onOpen(i)} className="hover:bg-surface/50 cursor-pointer">
                  <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${i.title}`}
                      checked={selected.has(i.documentId)}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(i.documentId);
                          else next.delete(i.documentId);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="font-semibold text-foreground">{i.title}</span>
                    <span className="ml-1.5 font-mono text-xs text-muted-foreground">v{i.versionNo}</span>
                    {i.ownUpload && <span className="ml-1.5 text-xs text-muted-foreground">(your upload)</span>}
                  </td>
                  <td className="py-2.5 px-3">{i.folderName}</td>
                  <td className="py-2.5 px-3">
                    {when(i.uploadedAt)}
                    <div className="text-xs text-muted-foreground">{i.uploadedByName}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const res = await submitQcDecisionAction({
                            documentId: i.documentId,
                            versionNo: i.versionNo,
                            status: "APPROVED",
                            decisionComment: "Approved",
                          });
                          setBusy(false);
                          if (res.success) {
                            toast.success(`Approved "${i.title}"`);
                            setSelected((prev) => {
                              const next = new Set(prev);
                              next.delete(i.documentId);
                              return next;
                            });
                            load();
                            onChanged?.();
                          } else toast.error(res.error);
                        }}
                        className="px-2.5 py-1 rounded bg-success text-primary-foreground hover:opacity-90 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setRejectingId((cur) => (cur === i.documentId ? null : i.documentId));
                          setRejectReason("");
                        }}
                        className="px-2.5 py-1 rounded border border-danger-border/60 text-danger-text text-xs font-semibold hover:bg-danger-soft/40 disabled:opacity-50 cursor-pointer"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpen(i)}
                        className="px-2.5 py-1 rounded border border-border bg-surface text-xs font-medium hover:bg-sunken cursor-pointer"
                      >
                        Details
                      </button>
                    </div>
                  </td>
                </tr>
                {rejectingId === i.documentId && (
                  <tr className="bg-danger-soft/20">
                    <td colSpan={5} className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Rejection reason (minimum 5 characters)…"
                          className="flex-1 min-w-[200px] rounded border border-border bg-surface px-2.5 py-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy || rejectReason.trim().length < 5}
                          onClick={async () => {
                            setBusy(true);
                            const res = await submitQcDecisionAction({
                              documentId: i.documentId,
                              versionNo: i.versionNo,
                              status: "REJECTED",
                              decisionComment: rejectReason.trim(),
                            });
                            setBusy(false);
                            if (res.success) {
                              toast.success(`Rejected "${i.title}"`);
                              setRejectingId(null);
                              setRejectReason("");
                              setSelected((prev) => {
                                const next = new Set(prev);
                                next.delete(i.documentId);
                                return next;
                              });
                              load();
                              onChanged?.();
                            } else toast.error(res.error);
                          }}
                          className="px-3 py-1 rounded bg-danger-solid hover:opacity-90 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Confirm reject
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingId(null)}
                          className="px-2.5 py-1 rounded border border-border bg-surface text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      </>
      )}
    </div>
  );
}
