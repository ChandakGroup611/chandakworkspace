"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  EyeOff,
  FolderInput,
  FolderPlus,
  History,
  Link2,
  Lock,
  Pencil,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Unlock,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "react-toastify";
import {
  deleteDocumentAction,
  fetchDocumentDetailAction,
  fetchDocumentPermissionsAction,
  fetchFolderEligiblePrincipalsAction,
  lockUnlockDocumentAction,
  moveDocumentAction,
  saveDocumentPermissionsAction,
  submitQcDecisionAction,
  updateDocumentAction,
  uploadDocumentVersionAction,
  type DmsActivityItem,
  type DmsDocumentPermissionItem,
  type DmsDocumentSummary,
  type DmsEligiblePrincipal,
  type DmsVersionItem,
} from "@/lib/actions/dms-core";
import {
  fetchDocumentFolderTagsAction,
  fetchDocumentLinksAction,
  fetchFavouriteIdsAction,
  linkDocumentAction,
  setDocumentFolderTagAction,
  setDocumentPrivateAction,
  toggleFavouriteAction,
  unlinkDocumentAction,
  type DmsDocumentLinkItem,
} from "@/lib/actions/dms-extras";
import { DmsDocumentTags } from "./DmsMastersView";
import { DmsDocumentShares, DmsShareDialog } from "./DmsShares";
import { formatSizeWithPages } from "@/lib/dms/format";

export function formatBytes(n: number) {
  if (!n) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const when = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      })
    : "–";

const ACTION_LABEL: Record<string, string> = {
  DOCUMENT_ADDED: "Document uploaded",
  DOCUMENT_EDITED: "Details updated",
  DOCUMENT_VERSION_ADDED: "New version checked in",
  DOCUMENT_CHECKED_OUT: "Checked out for editing",
  DOCUMENT_LOCK_RELEASED: "Check-out released",
  DOCUMENT_QC_APPROVED: "Approved (QC)",
  DOCUMENT_QC_REJECTED: "Rejected (QC)",
  DOCUMENT_DELETED: "Moved to recycle bin",
  DOCUMENT_MOVED: "Moved to another folder",
  DOCUMENT_RESTORED: "Restored from recycle bin",
  DOCUMENT_VIEWED: "Previewed document",
  DOCUMENT_DOWNLOADED: "Downloaded file",
  DOCUMENT_SHARED: "Shared externally",
  DOCUMENT_PERMISSIONS_UPDATED: "Access permissions updated",
  DOCUMENT_TAGGED: "Folder tag updated",
};

const ACTION_CATEGORY: Record<string, "CHANGES" | "QC" | "ACCESS" | "OTHER"> = {
  DOCUMENT_ADDED: "CHANGES",
  DOCUMENT_EDITED: "CHANGES",
  DOCUMENT_VERSION_ADDED: "CHANGES",
  DOCUMENT_MOVED: "CHANGES",
  DOCUMENT_DELETED: "CHANGES",
  DOCUMENT_RESTORED: "CHANGES",
  DOCUMENT_QC_APPROVED: "QC",
  DOCUMENT_QC_REJECTED: "QC",
  DOCUMENT_CHECKED_OUT: "ACCESS",
  DOCUMENT_LOCK_RELEASED: "ACCESS",
  DOCUMENT_SHARED: "ACCESS",
  DOCUMENT_PERMISSIONS_UPDATED: "ACCESS",
  DOCUMENT_DOWNLOADED: "OTHER",
  DOCUMENT_VIEWED: "OTHER",
};

function shortFolderName(pathOrName: string): string {
  const parts = String(pathOrName || "")
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : pathOrName;
}

function initials(name?: string | null): string {
  const clean = String(name || "").trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function actorDisplayName(a: DmsActivityItem): string {
  if (a.actorName && a.actorName.trim()) return a.actorName.trim();
  if (a.actorEmail && a.actorEmail.trim()) {
    return a.actorEmail
      .split("@")[0]
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return "System";
}

function formatAuditDetails(a: DmsActivityItem): string | null {
  const d = a.details || {};
  const parts: string[] = [];
  if (d.version_no) parts.push(`Version v${d.version_no}`);
  if (d.file_name) parts.push(String(d.file_name));
  if (d.comment) parts.push(`Remark: ${String(d.comment)}`);
  if (d.note && !d.comment) parts.push(`Note: ${String(d.note)}`);
  if (d.change_note) parts.push(`Changes: ${String(d.change_note)}`);
  if (d.from_folder && d.to_folder) parts.push(`${String(d.from_folder)} → ${String(d.to_folder)}`);
  if (Array.isArray(d.changed_fields) && d.changed_fields.length > 0) {
    parts.push(`Updated fields: ${d.changed_fields.join(", ")}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

interface Props {
  documentId: string;
  folders?: { id: string; name: string }[];
  folderDocs?: { id: string; title: string }[];
  initialTab?: "details" | "versions" | "activity";
  initialEditing?: boolean;
  /** called after any change, with the refreshed summary (or null when the document left the folder) */
  onChanged: (doc: DmsDocumentSummary | null) => void;
}

/** Enterprise panel for one document: metadata-first Details, Versions, Check-in modal, QC, and Name-resolved Audit History. */
export function DmsDocumentPanel({
  documentId,
  folders = [],
  folderDocs = [],
  initialTab = "details",
  initialEditing = false,
  onChanged,
}: Props) {
  const [doc, setDoc] = useState<DmsDocumentSummary | null>(null);
  const [folderName, setFolderName] = useState<string>("");
  const [versions, setVersions] = useState<DmsVersionItem[]>([]);
  const [fields, setFields] = useState<{ id: string; label: string; value: string; groupName?: string }[]>([]);
  const [activity, setActivity] = useState<DmsActivityItem[]>([]);
  const [tab, setTab] = useState<"details" | "versions" | "activity">(initialTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Check-in new version modal
  const [showCheckinModal, setShowCheckinModal] = useState(false);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [whatChanged, setWhatChanged] = useState("");
  const [remark, setRemark] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Other interactive state
  const [qcComment, setQcComment] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [sharesKey, setSharesKey] = useState(0);
  const [moveTargetId, setMoveTargetId] = useState("");
  const [isFav, setIsFav] = useState(false);
  const [taggedFolders, setTaggedFolders] = useState<string[]>([]);
  const [docLinks, setDocLinks] = useState<DmsDocumentLinkItem[]>([]);
  const [linkSearch, setLinkSearch] = useState("");
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkNote, setLinkNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editReferenceNumber, setEditReferenceNumber] = useState("");
  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [eligiblePrincipals, setEligiblePrincipals] = useState<DmsEligiblePrincipal[]>([]);
  const [docGrants, setDocGrants] = useState<DmsDocumentPermissionItem[]>([]);
  const [pickPrincipalKey, setPickPrincipalKey] = useState("");
  const [showAccessEditor, setShowAccessEditor] = useState(false);
  const [auditFilter, setAuditFilter] = useState<"ALL" | "CHANGES" | "QC" | "ACCESS">("ALL");

  const load = useCallback(async () => {
    const [res, favs, fTags, dLinks] = await Promise.all([
      fetchDocumentDetailAction(documentId),
      fetchFavouriteIdsAction(),
      fetchDocumentFolderTagsAction(documentId),
      fetchDocumentLinksAction(documentId),
    ]);
    if (!res.success) {
      setError(res.error);
      return null;
    }
    setError(null);
    setDoc(res.document);
    setFolderName(res.folderName || "");
    setVersions(res.versions);
    setFields(res.fields);
    setActivity(res.activity);
    if (favs.success) setIsFav(favs.ids.includes(documentId));
    if (fTags.success) setTaggedFolders(fTags.folderIds);
    if (dLinks.success) setDocLinks(dLinks.links);
    const [elig, perms] = await Promise.all([
      fetchFolderEligiblePrincipalsAction(res.document.folderId),
      fetchDocumentPermissionsAction(documentId),
    ]);
    if (elig.success) setEligiblePrincipals(elig.principals);
    if (perms.success) setDocGrants(perms.grants);
    return res.document;
  }, [documentId]);

  useEffect(() => {
    setNewFile(null);
    setWhatChanged("");
    setRemark("");
    setQcComment("");
    setConfirmDelete(false);
    setShowCheckinModal(false);
    setTab(initialTab);
    setEditing(initialEditing);
    load();
  }, [load, initialTab, initialEditing]);

  useEffect(() => {
    if (editing && doc) {
      setEditTitle(doc.title || "");
      setEditReferenceNumber(doc.referenceNumber || "");
      const fv: Record<string, string> = {};
      for (const f of fields) fv[f.id] = f.value || "";
      setEditFields(fv);
    }
  }, [editing, doc, fields]);

  const run = async (fn: () => Promise<{ success: boolean; error?: string }>, ok: string, leaves = false) => {
    setBusy(true);
    try {
      const res = await fn();
      if (!res.success) {
        toast.error(res.error || "That didn't work.");
        return false;
      }
      toast.success(ok);
      if (leaves) onChanged(null);
      else onChanged(await load());
      return true;
    } finally {
      setBusy(false);
    }
  };

  const filteredFolderDocs = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    return folderDocs
      .filter((d) => d.id !== documentId)
      .filter((d) => (!q ? true : d.title.toLowerCase().includes(q)));
  }, [folderDocs, linkSearch, documentId]);

  const filteredActivity = useMemo(() => {
    if (auditFilter === "ALL") return activity;
    return activity.filter((a) => (ACTION_CATEGORY[a.action] || "OTHER") === auditFilter);
  }, [activity, auditFilter]);

  const exportAuditCsv = () => {
    if (!doc) return;
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [
      ["Timestamp", "Action", "User", "Details"].map(esc).join(","),
      ...filteredActivity.map((a) =>
        [
          when(a.createdAt),
          ACTION_LABEL[a.action] || a.action,
          actorDisplayName(a),
          formatAuditDetails(a) || "",
        ]
          .map(esc)
          .join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${doc.title.replace(/[^a-zA-Z0-9_-]/g, "_")}-audit.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (error) {
    return (
      <div className="rounded-xl border border-danger-border bg-danger-soft p-4 text-xs text-danger-text">
        {error}
      </div>
    );
  }
  if (!doc) {
    return (
      <div className="flex justify-center py-8">
        <ChandakLoader size="sm" subtitle="Loading document details…" />
      </div>
    );
  }

  const r = doc.rights || ({} as NonNullable<DmsDocumentSummary["rights"]>);
  const canWrite = !!(r.edit || r.upload);
  const lockedByOther = doc.isLocked && !doc.lockedByMe;
  const current = versions.find((v) => v.versionNo === doc.currentVersionNo);
  const awaitingQc = doc.approvalStatus === "PENDING" && current?.qcStatus === "UNAPPROVED";
  const ownUpload = !!current?.uploadedByMe;

  const groupedFields = (() => {
    const map = new Map<string, typeof fields>();
    for (const f of fields) {
      const gn = f.groupName || "Index fields";
      const arr = map.get(gn) || [];
      arr.push(f);
      map.set(gn, arr);
    }
    return Array.from(map.entries());
  })();

  return (
    <div className="flex flex-col text-xs space-y-4">
      {/* 1. UNIFIED STATUS & PRIMARY ACTION BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
              doc.approvalStatus === "APPROVED"
                ? "bg-success-soft text-success-text"
                : doc.approvalStatus === "REJECTED"
                ? "bg-danger-soft text-danger-text"
                : "bg-info-soft text-info-text"
            }`}
          >
            {doc.approvalStatus === "PENDING"
              ? "Waiting for QC"
              : doc.approvalStatus === "APPROVED"
              ? "Approved"
              : "Rejected"}
          </span>
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-accent-soft text-primary">
            v{doc.currentVersionNo} Live
          </span>
          <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-sunken border border-border text-muted-foreground">
            {doc.docTypeName || doc.docTypeCode}
          </span>
          {current?.qcStatus === "REJECTED" && current.qcComment && (
            <span className="text-xs text-danger-text font-medium ml-1">
              Rejected by {current.qcByName}: {current.qcComment}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              const res = await toggleFavouriteAction(doc.id);
              if (res.success) {
                setIsFav(res.isFavourite);
                onChanged(doc);
                toast.success(res.isFavourite ? "Added to Favourites" : "Removed from Favourites");
              } else toast.error(res.error);
            }}
            title={isFav ? "Remove from Favourites" : "Mark Favourite"}
            aria-label={isFav ? "Remove from Favourites" : "Mark Favourite"}
            className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border cursor-pointer transition-colors ${
              isFav
                ? "border-warning-border bg-warning-soft text-warning-text"
                : "border-border bg-surface text-muted-foreground hover:text-warning-text hover:bg-sunken"
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isFav ? "fill-current" : ""}`} />
          </button>

          {r.download && (
            <a
              href={`/api/proxy-attachment/${doc.id}?download=1`}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text font-semibold hover:opacity-90 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" /> Download
            </a>
          )}
          {r.edit && !lockedByOther && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditTitle(doc.title);
                setEditReferenceNumber(doc.referenceNumber || "");
                setEditFields(Object.fromEntries(fields.map((f) => [f.id, f.value || ""])));
                setEditing((v) => !v);
                setTab("details");
              }}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5" /> {editing ? "Close edit" : "Edit details"}
            </button>
          )}
          {canWrite && !lockedByOther && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowCheckinModal(true)}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" /> Check in v{doc.currentVersionNo + 1}
            </button>
          )}
          {canWrite && !doc.isLocked && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(
                  () => lockUnlockDocumentAction({ documentId: doc.id, action: "LOCK" }),
                  "Checked out to you for 8 hours."
                )
              }
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" /> Check out
            </button>
          )}
          {r.email && (
            <button
              type="button"
              disabled={doc.approvalStatus !== "APPROVED"}
              onClick={() => setSharing(true)}
              title={
                doc.approvalStatus === "APPROVED"
                  ? "Send a secure link to someone outside the company"
                  : "Approve QC first to share outside the company"
              }
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="h-3.5 w-3.5" /> {doc.approvalStatus === "APPROVED" ? "Share" : "Share (QC pending)"}
            </button>
          )}
          {(r.own || r.admin) && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(
                  () => setDocumentPrivateAction({ documentId: doc.id, isPrivate: !(doc as any).isPrivate }),
                  "Visibility updated"
                )
              }
              className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border font-semibold cursor-pointer whitespace-nowrap ${
                (doc as any).isPrivate
                  ? "border-warning-border bg-warning-soft text-warning-text"
                  : "border-border bg-surface text-foreground hover:bg-sunken"
              }`}
              title="Private view: visible only to the uploader and admins"
            >
              <EyeOff className="h-3.5 w-3.5" />
              {(doc as any).isPrivate ? "Private" : "Private view"}
            </button>
          )}
          {r.delete && !lockedByOther && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-danger-border bg-surface hover:bg-danger-soft text-danger-text font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          )}
        </div>
      </div>

      {/* 2. CONTEXTUAL CHECKOUT BANNER (replaces ugly inline file input) */}
      {doc.isLocked && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-border bg-warning-soft px-4 py-2.5 text-warning-text">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              <strong>
                {doc.lockedByMe
                  ? "Checked out by you"
                  : `Checked out by ${doc.lockedByName || "another user"}`}
              </strong>{" "}
              — editing is locked for others until you check in{" "}
              <strong>v{doc.currentVersionNo + 1}</strong> or release check-out.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canWrite && !lockedByOther && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCheckinModal(true)}
                className="h-7 px-2.5 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text font-semibold text-xs hover:opacity-90 cursor-pointer"
              >
                Upload v{doc.currentVersionNo + 1}
              </button>
            )}
            {(doc.lockedByMe || r.admin) && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(
                    () => lockUnlockDocumentAction({ documentId: doc.id, action: "UNLOCK" }),
                    "Check-out released."
                  )
                }
                className="h-7 inline-flex items-center gap-1 px-2.5 rounded-lg border border-warning-border bg-surface text-foreground font-semibold text-xs hover:bg-sunken cursor-pointer"
              >
                <Unlock className="h-3 w-3" /> {doc.lockedByMe ? "Release" : "Force release"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Confirm delete bar */}
      {confirmDelete && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-danger-border bg-danger-soft text-danger-text">
          <span>Move this document to the recycle bin? You can restore it later from Recycle bin.</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => deleteDocumentAction(doc.id), "Moved to the recycle bin.", true)}
              className="h-8 px-3 rounded-lg bg-danger text-white font-semibold disabled:opacity-50 cursor-pointer"
            >
              Move to bin
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="h-8 px-3 rounded-lg border border-border bg-surface text-foreground font-semibold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* QC decision card (only when awaiting QC) */}
      {r.qc && awaitingQc && (
        <div className="rounded-xl border border-info-border bg-info-soft p-3.5 space-y-2.5">
          <div className="font-semibold text-info-text">QC decision required on v{doc.currentVersionNo}</div>
          {ownUpload && !r.admin ? (
            <p className="text-xs text-muted-foreground">
              You uploaded this version, so another QC approver has to decide.
            </p>
          ) : (
            <>
              <textarea
                value={qcComment}
                onChange={(e) => setQcComment(e.target.value)}
                rows={2}
                placeholder="Comment (required to reject)"
                className="w-full rounded-lg bg-surface border border-border px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () =>
                        submitQcDecisionAction({
                          documentId: doc.id,
                          versionNo: doc.currentVersionNo,
                          status: "APPROVED",
                          decisionComment: qcComment,
                        }),
                      "Approved."
                    )
                  }
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-success text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                </button>
                <button
                  type="button"
                  disabled={busy || qcComment.trim().length < 5}
                  onClick={() =>
                    run(
                      () =>
                        submitQcDecisionAction({
                          documentId: doc.id,
                          versionNo: doc.currentVersionNo,
                          status: "REJECTED",
                          decisionComment: qcComment,
                        }),
                      "Rejected. The uploader can check in a corrected version."
                    )
                  }
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-danger-border bg-surface text-danger-text font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {sharing && (
        <DmsShareDialog
          inline
          documents={[{ id: doc.id, title: doc.title }]}
          onClose={() => setSharing(false)}
          onCreated={() => setSharesKey((k) => k + 1)}
        />
      )}

      {/* 3. TABS */}
      <div className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="flex border-b border-border bg-surface px-2 overflow-x-auto">
          {(
            [
              { id: "details" as const, label: "Details", count: null },
              { id: "versions" as const, label: "Versions", count: versions.length },
              { id: "activity" as const, label: "Audit history", count: activity.length },
            ]
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{t.label}</span>
                {t.count !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                      active ? "bg-accent-soft text-primary" : "bg-sunken text-muted-foreground"
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-4">
          {/* TAB 1: DETAILS — 2-COLUMN ENTERPRISE LAYOUT (METADATA FIRST) */}
          {tab === "details" && (
            <div className="space-y-4">
              {editing && r.edit && !lockedByOther && (
                <div className="rounded-xl border border-primary/40 bg-accent-soft/30 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-foreground">Edit document details</h3>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                      aria-label="Close edit"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">Title *</span>
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">Document reference number</span>
                      <input
                        value={editReferenceNumber}
                        maxLength={100}
                        onChange={(e) => setEditReferenceNumber(e.target.value)}
                        placeholder="e.g. CHANDAK/STR/2026/001"
                        className="w-full h-9 rounded-lg border border-border bg-surface px-3 text-xs font-mono text-foreground"
                      />
                    </label>
                    {fields.map((f) => (
                      <label key={f.id} className="block space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">{f.label}</span>
                        <input
                          value={editFields[f.id] ?? ""}
                          onChange={(e) => setEditFields((prev) => ({ ...prev, [f.id]: e.target.value }))}
                          className="w-full h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy || !editTitle.trim()}
                      onClick={async () => {
                        const ok = await run(
                          () =>
                            updateDocumentAction({
                              documentId: doc.id,
                              title: editTitle.trim(),
                              referenceNumber: editReferenceNumber.trim(),
                              fieldValues: fields.length ? editFields : undefined,
                            }),
                          "Document details updated."
                        );
                        if (ok) setEditing(false);
                      }}
                      className="h-8 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      Save changes
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* LEFT COLUMN: Metadata + Index fields + Linked docs */}
                <div className="lg:col-span-7 space-y-4">
                  {/* Document Information Card */}
                  <div className="rounded-xl border border-border bg-surface overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-2.5 bg-sunken/60 border-b border-border">
                      <h3 className="text-xs font-semibold text-foreground">Document information</h3>
                      {r.edit && !lockedByOther && !editing && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditTitle(doc.title);
                            setEditReferenceNumber(doc.referenceNumber || "");
                            setEditFields(Object.fromEntries(fields.map((f) => [f.id, f.value || ""])));
                            setEditing(true);
                          }}
                          className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5">
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">Document type</div>
                        <div className="text-xs font-semibold text-foreground">{doc.docTypeName || doc.docTypeCode}</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">Reference number</div>
                        <div className="text-xs font-semibold text-foreground font-mono">
                          {doc.referenceNumber || <span className="font-sans font-normal text-muted-foreground">Not entered</span>}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">File</div>
                        <div className="text-xs font-medium text-foreground break-all">
                          {doc.originalFileName}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">Size &amp; pages</div>
                        <div className="text-xs font-semibold text-foreground tabular-nums">
                          {formatSizeWithPages(doc.fileSizeBytes, doc.pageCount)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">Primary folder</div>
                        <div className="text-xs font-semibold text-foreground">{folderName || "–"}</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">Uploaded by</div>
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <span className="h-5 w-5 rounded-full bg-accent-soft text-primary inline-grid place-items-center text-[10px] font-bold shrink-0">
                            {initials(doc.createdByName)}
                          </span>
                          <span>{doc.createdByName || "System"}</span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">Uploaded on</div>
                        <div className="text-xs text-foreground tabular-nums">{when(doc.createdAt)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-muted-foreground mb-0.5">Last updated</div>
                        <div className="text-xs text-foreground tabular-nums">{when(doc.updatedAt)}</div>
                      </div>
                    </div>
                  </div>

                  {/* Index Fields Card */}
                  {groupedFields.map(([groupName, groupFields]) => (
                    <div key={groupName} className="rounded-xl border border-border bg-surface overflow-hidden">
                      <div className="flex items-center justify-between px-4 py-2.5 bg-sunken/60 border-b border-border">
                        <h3 className="text-xs font-semibold text-foreground">{groupName}</h3>
                        <span className="px-2 py-0.5 rounded-full bg-surface border border-border text-[11px] font-medium text-muted-foreground">
                          Index fields
                        </span>
                      </div>
                      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                        {groupFields.map((f) => (
                          <div key={f.id}>
                            <div className="text-[11px] font-medium text-muted-foreground mb-0.5">{f.label}</div>
                            <div className="text-xs font-semibold text-foreground break-words">
                              {f.value || <span className="font-normal text-muted-foreground">Not entered</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}

                  {/* Linked Documents Card — Searchable Picker (no raw UUID required!) */}
                  <div className="rounded-xl border border-border bg-surface overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-2.5 bg-sunken/60 border-b border-border">
                      <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Link2 className="h-3.5 w-3.5 text-primary" /> Linked documents
                      </h3>
                      <span className="text-[11px] font-medium text-muted-foreground">{docLinks.length} linked</span>
                    </div>
                    <div className="p-4 space-y-3">
                      {docLinks.length > 0 ? (
                        <ul className="space-y-1.5">
                          {docLinks.map((lnk) => (
                            <li
                              key={lnk.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-sunken/30 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-foreground truncate">{lnk.targetTitle}</div>
                                {lnk.linkNote && (
                                  <div className="text-[11px] text-muted-foreground">{lnk.linkNote}</div>
                                )}
                              </div>
                              {r.edit && (
                                <button
                                  type="button"
                                  onClick={() => run(() => unlinkDocumentAction(lnk.id), "Link removed")}
                                  className="text-xs font-medium text-muted-foreground hover:text-danger-text shrink-0 cursor-pointer"
                                >
                                  Remove
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-muted-foreground">No linked documents yet.</p>
                      )}

                      {r.edit && (
                        <div className="space-y-2 pt-1">
                          {folderDocs.length > 1 ? (
                            <>
                              <div className="relative">
                                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                  type="text"
                                  value={linkSearch}
                                  onChange={(e) => setLinkSearch(e.target.value)}
                                  placeholder="Search documents in this folder…"
                                  className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-border bg-surface text-xs text-foreground"
                                />
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <select
                                  value={linkTargetId}
                                  onChange={(e) => setLinkTargetId(e.target.value)}
                                  aria-label="Target document"
                                  className="flex-1 min-w-[160px] h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                                >
                                  <option value="">Choose document to link…</option>
                                  {filteredFolderDocs.map((d) => (
                                    <option key={d.id} value={d.id}>
                                      {d.title}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  value={linkNote}
                                  onChange={(e) => setLinkNote(e.target.value)}
                                  placeholder="Relation (optional)"
                                  className="w-36 h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                                />
                                <button
                                  type="button"
                                  disabled={busy || !linkTargetId.trim()}
                                  onClick={async () => {
                                    const ok = await run(
                                      () =>
                                        linkDocumentAction({
                                          sourceDocumentId: doc.id,
                                          targetDocumentId: linkTargetId.trim(),
                                          linkNote,
                                        }),
                                      "Document linked"
                                    );
                                    if (ok) {
                                      setLinkTargetId("");
                                      setLinkNote("");
                                      setLinkSearch("");
                                    }
                                  }}
                                  className="h-8 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                >
                                  Link
                                </button>
                              </div>
                            </>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Add another document to this folder to link related files together.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* RIGHT COLUMN: Tags & folders + Access + Move + Recent Audit */}
                <div className="lg:col-span-5 space-y-4">
                  {/* Tags & Folder Category Tagging */}
                  <div className="rounded-xl border border-border bg-surface overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-2.5 bg-sunken/60 border-b border-border">
                      <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <FolderPlus className="h-3.5 w-3.5 text-primary" /> Tags &amp; folders
                      </h3>
                    </div>
                    <div className="p-4 space-y-3">
                      <DmsDocumentTags documentId={doc.id} />

                      {r.edit && folders.length > 1 && (
                        <div className="pt-2 border-t border-border space-y-2">
                          <div className="text-[11px] font-medium text-muted-foreground">Also show in folders</div>
                          <div className="flex flex-wrap gap-1.5">
                            {folders
                              .filter((f) => f.id !== doc.folderId)
                              .slice(0, 12)
                              .map((f) => {
                                const active = taggedFolders.includes(f.id);
                                const label = shortFolderName(f.name);
                                return (
                                  <button
                                    key={f.id}
                                    type="button"
                                    disabled={busy}
                                    title={f.name}
                                    onClick={() =>
                                      run(
                                        () =>
                                          setDocumentFolderTagAction({
                                            documentId: doc.id,
                                            folderId: f.id,
                                            tagged: !active,
                                          }),
                                        active ? `Removed from ${label}` : `Also shown in ${label}`
                                      )
                                    }
                                    className={`px-2.5 py-1 rounded-lg text-xs border transition-colors cursor-pointer ${
                                      active
                                        ? "border-primary bg-accent-soft text-primary font-semibold"
                                        : "border-border bg-surface text-muted-foreground hover:text-foreground hover:border-primary/40"
                                    }`}
                                  >
                                    {active ? "✓ " : "+ "}
                                    {label}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Who Can Access (plain-language wrapper around document RBAC) */}
                  {(r.manage || r.admin || r.own) && (
                    <div className="rounded-xl border border-border bg-surface overflow-hidden">
                      <div className="flex items-center justify-between px-4 py-2.5 bg-sunken/60 border-b border-border">
                        <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Who can access
                        </h3>
                        <span className="px-2 py-0.5 rounded-full bg-info-soft text-info-text text-[11px] font-semibold">
                          {docGrants.length === 0 ? "Folder default" : `${docGrants.length} custom`}
                        </span>
                      </div>
                      <div className="p-4 space-y-2.5">
                        <p className="text-xs text-muted-foreground">
                          {docGrants.length === 0
                            ? "Inherits access from its folder. Add overrides only to restrict this document."
                            : "Custom access rules are active for this document."}
                        </p>
                        {!showAccessEditor ? (
                          <button
                            type="button"
                            onClick={() => setShowAccessEditor(true)}
                            className="w-full h-8 rounded-lg border border-border bg-surface hover:bg-sunken text-xs font-semibold text-foreground cursor-pointer"
                          >
                            Manage access…
                          </button>
                        ) : (
                          <div className="space-y-2.5 pt-1">
                            <div className="flex items-center gap-1.5">
                              <select
                                aria-label="Add folder user, group, department or role"
                                value={pickPrincipalKey}
                                onChange={(e) => setPickPrincipalKey(e.target.value)}
                                className="flex-1 min-w-0 h-8 rounded-lg border border-border bg-surface px-2 text-xs text-foreground"
                              >
                                <option value="">Choose user, group, dept or role…</option>
                                {eligiblePrincipals
                                  .filter(
                                    (p) =>
                                      !docGrants.some((g) =>
                                        p.kind === "USER"
                                          ? g.userId === p.userId
                                          : p.kind === "GROUP"
                                          ? g.groupId === p.groupId
                                          : p.kind === "DEPARTMENT"
                                          ? g.departmentId === p.departmentId
                                          : !g.userId && !g.groupId && !g.departmentId && g.roleCode === p.roleCode
                                      )
                                  )
                                  .map((p) => (
                                    <option key={p.key} value={p.key}>
                                      {p.label}
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                disabled={busy || !pickPrincipalKey}
                                onClick={() => {
                                  const p = eligiblePrincipals.find((x) => x.key === pickPrincipalKey);
                                  if (!p) return;
                                  setDocGrants((prev) => [
                                    ...prev,
                                    {
                                      userId: p.userId,
                                      groupId: p.groupId,
                                      departmentId: p.departmentId,
                                      roleCode: p.roleCode,
                                      label: p.label,
                                      email: p.email,
                                      canView: true,
                                      canEdit: false,
                                      canDownload: true,
                                      canManage: false,
                                      canDelete: false,
                                    },
                                  ]);
                                  setPickPrincipalKey("");
                                }}
                                className="h-8 px-2.5 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                Add
                              </button>
                            </div>
                            {docGrants.length > 0 && (
                              <div className="space-y-1.5">
                                {docGrants.map((g, idx) => (
                                  <div
                                    key={`${g.userId || g.roleCode}-${idx}`}
                                    className="p-2 rounded-lg border border-border bg-sunken/30 space-y-1.5 text-xs"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold truncate">{g.label}</span>
                                      <button
                                        type="button"
                                        onClick={() => setDocGrants((prev) => prev.filter((_, i) => i !== idx))}
                                        className="text-danger-text hover:underline cursor-pointer"
                                      >
                                        Remove
                                      </button>
                                    </div>
                                    <div className="flex flex-wrap gap-2.5">
                                      {(
                                        [
                                          ["canView", "View"],
                                          ["canEdit", "Edit"],
                                          ["canDownload", "Download"],
                                          ["canManage", "Manage"],
                                          ["canDelete", "Delete"],
                                        ] as const
                                      ).map(([k, lbl]) => (
                                        <label key={k} className="inline-flex items-center gap-1 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={g[k]}
                                            onChange={(e) =>
                                              setDocGrants((prev) =>
                                                prev.map((row, i) =>
                                                  i === idx ? { ...row, [k]: e.target.checked } : row
                                                )
                                              )
                                            }
                                          />
                                          <span>{lbl}</span>
                                        </label>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setShowAccessEditor(false)}
                                className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer"
                              >
                                Close
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  const ok = await run(
                                    () => saveDocumentPermissionsAction({ documentId: doc.id, grants: docGrants }),
                                    "Access permissions saved."
                                  );
                                  if (ok) setShowAccessEditor(false);
                                }}
                                className="h-8 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                Save access
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Move to Folder Card */}
                  {r.edit && folders.length > 1 && (
                    <div className="rounded-xl border border-border bg-surface overflow-hidden">
                      <div className="px-4 py-2.5 bg-sunken/60 border-b border-border">
                        <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <FolderInput className="h-3.5 w-3.5 text-primary" /> Move to folder
                        </h3>
                      </div>
                      <div className="p-4 flex items-center gap-2">
                        <select
                          value={moveTargetId}
                          onChange={(e) => setMoveTargetId(e.target.value)}
                          aria-label="Destination folder"
                          className="flex-1 min-w-0 h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                        >
                          <option value="">Choose destination folder…</option>
                          {folders
                            .filter((f) => f.id !== doc.folderId)
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy || !moveTargetId}
                          onClick={() =>
                            run(
                              () => moveDocumentAction({ documentId: doc.id, targetFolderId: moveTargetId }),
                              "Moved to destination folder",
                              true
                            )
                          }
                          className="h-8 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          Move
                        </button>
                      </div>
                    </div>
                  )}

                  {/* External Shares */}
                  <DmsDocumentShares documentId={doc.id} refreshKey={sharesKey} />

                  {/* Recent Audit Preview (Full Names) */}
                  <div className="rounded-xl border border-border bg-surface overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-2.5 bg-sunken/60 border-b border-border">
                      <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <History className="h-3.5 w-3.5 text-primary" /> Recent activity
                      </h3>
                      <button
                        type="button"
                        onClick={() => setTab("activity")}
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                      >
                        View all ({activity.length})
                      </button>
                    </div>
                    <div className="p-4 space-y-2.5">
                      {activity.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No activity recorded yet.</p>
                      ) : (
                        activity.slice(0, 4).map((a, i) => (
                          <div key={i} className="flex items-start gap-2.5 text-xs">
                            <span className="h-6 w-6 rounded-full bg-accent-soft text-primary inline-grid place-items-center text-[10px] font-bold shrink-0 mt-0.5">
                              {initials(actorDisplayName(a))}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-foreground">
                                <span className="font-semibold">{actorDisplayName(a)}</span>{" "}
                                <span className="text-muted-foreground">
                                  {(ACTION_LABEL[a.action] || a.action.toLowerCase().replace(/_/g, " ")).toLowerCase()}
                                  {a.details?.version_no ? ` (v${a.details.version_no})` : ""}
                                </span>
                              </div>
                              <div className="text-[11px] text-muted-foreground tabular-nums">{when(a.createdAt)}</div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: VERSIONS */}
          {tab === "versions" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <p className="text-xs text-muted-foreground">
                  All versions are preserved permanently. Older versions remain locked and downloadable.
                </p>
                {canWrite && !lockedByOther && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowCheckinModal(true)}
                    className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" /> Upload new version (v{doc.currentVersionNo + 1})
                  </button>
                )}
              </div>

              {versions.map((v) => {
                const isLive = v.versionNo === doc.currentVersionNo;
                return (
                  <div
                    key={v.id}
                    className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                      isLive ? "border-primary bg-accent-soft/20" : "border-border bg-surface"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-foreground tabular-nums">v{v.versionNo}</span>
                        {isLive ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-success-soft text-success-text">
                            Live
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sunken text-muted-foreground border border-border">
                            <Lock className="h-2.5 w-2.5" /> Locked
                          </span>
                        )}
                        {v.qcStatus && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              v.qcStatus === "APPROVED"
                                ? "bg-success-soft text-success-text"
                                : v.qcStatus === "REJECTED"
                                ? "bg-danger-soft text-danger-text"
                                : "bg-info-soft text-info-text"
                            }`}
                          >
                            {v.qcStatus === "UNAPPROVED"
                              ? "QC pending"
                              : v.qcStatus === "APPROVED"
                              ? `Approved${v.qcByName ? ` by ${v.qcByName}` : ""}`
                              : `Rejected${v.qcByName ? ` by ${v.qcByName}` : ""}`}
                          </span>
                        )}
                        <span className="font-semibold text-foreground truncate">{v.fileName}</span>
                      </div>
                      {v.changeNote && <div className="text-xs text-foreground">{v.changeNote}</div>}
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-5 w-5 rounded-full bg-accent-soft text-primary inline-grid place-items-center text-[10px] font-bold">
                            {initials(v.uploadedByName)}
                          </span>
                          <span className="font-medium text-foreground">{v.uploadedByName || "Unknown"}</span>
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">{when(v.createdAt)}</span>
                        <span>·</span>
                        <span className="tabular-nums">{formatSizeWithPages(v.fileSizeBytes, v.pageCount)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={`/api/proxy-attachment/${v.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-border bg-surface text-foreground font-semibold hover:bg-sunken"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Preview
                      </a>
                      {r.download && (
                        <a
                          href={`/api/proxy-attachment/${v.id}?download=1`}
                          className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text font-semibold hover:opacity-90"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 3: INFORMATIVE AUDIT HISTORY TIMELINE (FULL NAMES, NEVER RAW EMAILS) */}
          {tab === "activity" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "ALL" as const, label: `All (${activity.length})` },
                      { id: "CHANGES" as const, label: "Changes" },
                      { id: "QC" as const, label: "QC & approvals" },
                      { id: "ACCESS" as const, label: "Access & shares" },
                    ]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAuditFilter(f.id)}
                      className={`h-7 px-3 rounded-full text-xs font-semibold cursor-pointer border transition-colors ${
                        auditFilter === f.id
                          ? "bg-theme-btn-primary text-theme-btn-primary-text border-transparent"
                          : "bg-surface text-muted-foreground border-border hover:text-foreground"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                {filteredActivity.length > 0 && (
                  <button
                    type="button"
                    onClick={exportAuditCsv}
                    className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-border bg-surface text-xs font-semibold text-foreground hover:bg-sunken cursor-pointer"
                  >
                    <Download className="h-3 w-3" /> Export CSV
                  </button>
                )}
              </div>

              {filteredActivity.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">No audit entries match this filter.</p>
              ) : (
                <div className="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-px before:bg-border">
                  {filteredActivity.map((a, i) => {
                    const name = actorDisplayName(a);
                    const detailLine = formatAuditDetails(a);
                    const cat = ACTION_CATEGORY[a.action] || "OTHER";
                    const dotClass =
                      cat === "QC"
                        ? "border-success-border bg-success-soft text-success-text"
                        : cat === "ACCESS"
                        ? "border-warning-border bg-warning-soft text-warning-text"
                        : cat === "CHANGES"
                        ? "border-primary bg-accent-soft text-primary"
                        : "border-border bg-sunken text-muted-foreground";
                    return (
                      <div key={i} className="relative">
                        <span
                          className={`absolute -left-6 top-2.5 h-5 w-5 rounded-full border-2 grid place-items-center ${dotClass}`}
                        >
                          <Clock className="h-2.5 w-2.5" />
                        </span>
                        <div className="rounded-xl border border-border bg-surface p-3 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              {ACTION_LABEL[a.action] || a.action.toLowerCase().replace(/_/g, " ")}
                            </span>
                            <span className="text-[11px] text-muted-foreground tabular-nums">{when(a.createdAt)}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                              <span className="h-5 w-5 rounded-full bg-accent-soft text-primary inline-grid place-items-center text-[10px] font-bold">
                                {initials(name)}
                              </span>
                              <span>{name}</span>
                            </span>
                            {a.details?.version_no && (
                              <span className="px-2 py-0.5 rounded-full bg-accent-soft text-primary text-[11px] font-semibold">
                                v{a.details.version_no}
                              </span>
                            )}
                          </div>
                          {detailLine && (
                            <div className="rounded-lg bg-sunken/60 px-2.5 py-1.5 text-xs text-muted-foreground">
                              {detailLine}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. STYLED CHECK-IN / UPLOAD NEW VERSION MODAL */}
      {showCheckinModal && (
        <div
          className="fixed inset-0 z-[95] bg-black/45 grid place-items-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setShowCheckinModal(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-elevated shadow-2xl overflow-hidden text-xs">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-surface">
              <h3 className="text-sm font-semibold text-foreground">
                Upload new version (v{doc.currentVersionNo + 1})
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCheckinModal(false)}
                aria-label="Close"
                className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-sunken cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-xl border-2 border-dashed border-border bg-sunken/40 hover:border-primary hover:bg-accent-soft/30 px-4 py-6 text-center transition-colors cursor-pointer"
              >
                <Upload className="h-6 w-6 mx-auto mb-1.5 text-primary" />
                {newFile ? (
                  <div>
                    <div className="font-semibold text-foreground truncate">{newFile.name}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">{formatBytes(newFile.size)}</div>
                  </div>
                ) : (
                  <div>
                    <div className="font-semibold text-foreground">Click to choose a file</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Locks v{doc.currentVersionNo} once checked in
                    </div>
                  </div>
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                aria-label="New version file"
                className="sr-only"
                onChange={(e) => setNewFile(e.target.files?.[0] || null)}
              />
              <label className="block space-y-1">
                <span className="font-semibold text-foreground">What changed in this version? *</span>
                <input
                  type="text"
                  value={whatChanged}
                  onChange={(e) => setWhatChanged(e.target.value)}
                  placeholder="e.g. Updated signatory page and annexure table"
                  className="w-full h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-foreground">Remark *</span>
                <textarea
                  rows={2}
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder="Context for reviewers and audit trail"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border bg-surface">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCheckinModal(false)}
                className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !newFile || !whatChanged.trim() || !remark.trim()}
                onClick={async () => {
                  const fd = new FormData();
                  fd.append("documentId", doc.id);
                  fd.append("file", newFile as File);
                  fd.append("whatChanged", whatChanged.trim());
                  fd.append("remark", remark.trim());
                  const ok = await run(async () => {
                    const res = await uploadDocumentVersionAction(fd);
                    return res.success ? { success: true } : res;
                  }, `Checked in v${doc.currentVersionNo + 1} (previous version locked).`);
                  if (ok) {
                    setNewFile(null);
                    setWhatChanged("");
                    setRemark("");
                    setShowCheckinModal(false);
                  }
                }}
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" /> Check in v{doc.currentVersionNo + 1}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
