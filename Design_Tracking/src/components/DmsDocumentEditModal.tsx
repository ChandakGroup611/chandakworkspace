"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Loader2,
  RotateCcw,
  UploadCloud,
  X,
} from "lucide-react";
import {
  fetchDocumentDetailAction,
  updateDocumentAction,
  uploadDocumentVersionAction,
  type DmsDocumentSummary,
} from "@/lib/actions/dms-core";
import { Dms3dFileIcon } from "./Dms3dIcons";
import { formatBytes } from "./DmsDocumentPanel";

export interface DmsEditableField {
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
}

interface DraftDocState {
  doc: DmsDocumentSummary;
  loading: boolean;
  loadError: string | null;
  title: string;
  origTitle: string;
  referenceNumber: string;
  origReferenceNumber: string;
  fields: DmsEditableField[];
  fieldValues: Record<string, string | number | boolean>;
  origFieldValues: Record<string, string | number | boolean>;
  newFile: File | null;
  whatChanged: string;
  remark: string;
}

function initFieldValue(f: DmsEditableField): string | number | boolean {
  const dt = (f.dataType || "TEXT").toUpperCase();
  if (dt === "BOOLEAN") {
    return typeof f.rawBoolean === "boolean"
      ? f.rawBoolean
      : f.value === "Yes" || f.value === "true";
  }
  if (dt === "DATE") {
    return f.value ? String(f.value).slice(0, 10) : "";
  }
  return f.value ?? "";
}

function isMetadataDirty(d: DraftDocState): boolean {
  if (d.title.trim() !== d.origTitle.trim()) return true;
  if (d.referenceNumber.trim() !== d.origReferenceNumber.trim()) return true;
  for (const f of d.fields) {
    if (String(d.fieldValues[f.id] ?? "") !== String(d.origFieldValues[f.id] ?? "")) {
      return true;
    }
  }
  return false;
}

interface DmsDocumentEditModalProps {
  open: boolean;
  documents: DmsDocumentSummary[];
  folderName?: string;
  onClose: () => void;
  onSaved: () => void;
}

export function DmsDocumentEditModal({
  open,
  documents,
  folderName,
  onClose,
  onSaved,
}: DmsDocumentEditModalProps) {
  const [drafts, setDrafts] = useState<DraftDocState[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || documents.length === 0) return;
    let alive = true;

    const initial: DraftDocState[] = documents.map((doc) => ({
      doc,
      loading: true,
      loadError: null,
      title: doc.title,
      origTitle: doc.title,
      referenceNumber: doc.referenceNumber || "",
      origReferenceNumber: doc.referenceNumber || "",
      fields: [],
      fieldValues: {},
      origFieldValues: {},
      newFile: null,
      whatChanged: "",
      remark: "",
    }));
    setDrafts(initial);
    setActiveId(documents[0].id);

    Promise.all(
      documents.map(async (doc) => {
        const res = await fetchDocumentDetailAction(doc.id);
        return { docId: doc.id, res };
      })
    ).then((results) => {
      if (!alive) return;
      setDrafts((prev) =>
        prev.map((d) => {
          const match = results.find((r) => r.docId === d.doc.id);
          if (!match) return d;
          if (!match.res.success) {
            return { ...d, loading: false, loadError: match.res.error || "Could not load details." };
          }
          const fields = match.res.fields || [];
          const vals: Record<string, string | number | boolean> = {};
          for (const f of fields) vals[f.id] = initFieldValue(f);
          return {
            ...d,
            doc: match.res.document,
            loading: false,
            title: match.res.document.title,
            origTitle: match.res.document.title,
            referenceNumber: match.res.document.referenceNumber || "",
            origReferenceNumber: match.res.document.referenceNumber || "",
            fields,
            fieldValues: vals,
            origFieldValues: { ...vals },
          };
        })
      );
    });

    return () => {
      alive = false;
    };
  }, [open, documents]);

  const activeDraft = useMemo(
    () => drafts.find((d) => d.doc.id === activeId) || drafts[0] || null,
    [drafts, activeId]
  );

  const groupedFields = useMemo(() => {
    if (!activeDraft) return [];
    const groups = new Map<string, DmsEditableField[]>();
    for (const f of activeDraft.fields) {
      const g = f.groupName || "Document index fields";
      const list = groups.get(g) || [];
      list.push(f);
      groups.set(g, list);
    }
    return Array.from(groups.entries());
  }, [activeDraft]);

  const summary = useMemo(() => {
    let newVersions = 0;
    let metaOnly = 0;
    for (const d of drafts) {
      if (d.newFile) newVersions++;
      else if (isMetadataDirty(d)) metaOnly++;
    }
    return { newVersions, metaOnly };
  }, [drafts]);

  if (!open || documents.length === 0) return null;

  const isMulti = drafts.length > 1;

  const patchDraft = (docId: string, fn: (d: DraftDocState) => DraftDocState) => {
    setDrafts((prev) => prev.map((d) => (d.doc.id === docId ? fn(d) : d)));
  };

  const handleSaveAll = async () => {
    const missingMeta = drafts.find((d) => !d.title.trim());
    if (missingMeta) {
      setActiveId(missingMeta.doc.id);
      toast.error(`Title is required for "${missingMeta.doc.originalFileName}".`);
      return;
    }

    const missingVersionNote = drafts.find(
      (d) => d.newFile && (!d.whatChanged.trim() || !d.remark.trim())
    );
    if (missingVersionNote) {
      setActiveId(missingVersionNote.doc.id);
      toast.error(`Fill "What changed *" and "Remark *" for "${missingVersionNote.title}".`);
      return;
    }

    const toSaveMeta = drafts.filter((d) => !d.loading && isMetadataDirty(d));
    const toUploadVer = drafts.filter((d) => Boolean(d.newFile));
    if (toSaveMeta.length === 0 && toUploadVer.length === 0) {
      toast.info("No changes to save.");
      return;
    }

    setSaving(true);
    let metaSaved = 0;
    let versionsCreated = 0;
    const errors: string[] = [];

    for (const d of toSaveMeta) {
      const payloadValues: Record<string, unknown> = {};
      for (const f of d.fields) {
        const val = d.fieldValues[f.id];
        payloadValues[f.id] = val === "" ? null : val;
      }
      const res = await updateDocumentAction({
        documentId: d.doc.id,
        title: d.title.trim(),
        referenceNumber: d.referenceNumber.trim(),
        fieldValues: d.fields.length ? payloadValues : undefined,
      });
      if (res.success) metaSaved++;
      else errors.push(`${d.title}: ${res.error || "Could not update details."}`);
    }

    for (const d of toUploadVer) {
      const fd = new FormData();
      fd.append("documentId", d.doc.id);
      fd.append("file", d.newFile as File);
      fd.append("whatChanged", d.whatChanged.trim());
      fd.append("remark", d.remark.trim());
      const res = await uploadDocumentVersionAction(fd);
      if (res.success) versionsCreated++;
      else errors.push(`${d.title}: ${res.error || "Could not upload new version."}`);
    }

    setSaving(false);

    if (errors.length > 0) {
      toast.error(errors[0]);
      return;
    }

    const parts: string[] = [];
    if (metaSaved > 0) parts.push(`${metaSaved} document detail${metaSaved === 1 ? "" : "s"} updated`);
    if (versionsCreated > 0) parts.push(`${versionsCreated} new version${versionsCreated === 1 ? "" : "s"} uploaded`);
    toast.success(`Saved: ${parts.join(" · ")}.`);
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--overlay)] flex items-center justify-center p-2 sm:p-4">
      <div className="fixed inset-0" role="presentation" onClick={saving ? undefined : onClose} />
      <div
        role="dialog"
        aria-label={isMulti ? "Edit selected DMS documents" : "Edit DMS document"}
        className={`relative z-10 w-full ${
          isMulti ? "max-w-5xl" : "max-w-3xl"
        } max-h-[calc(100dvh-1.5rem)] rounded-2xl border border-border bg-surface shadow-xl flex flex-col overflow-hidden`}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-border bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground truncate">
              {isMulti ? `Edit selected documents (${drafts.length})` : "Edit document"}
            </h3>
            <p className="text-[11px] text-muted-foreground truncate">
              {folderName ? `Folder: ${folderName} · ` : ""}
              Only documents with a replacement file create a new version
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-sunken border border-border text-[11px] font-semibold text-muted-foreground">
              {summary.newVersions} new version{summary.newVersions === 1 ? "" : "s"} · {summary.metaOnly} edited
            </span>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-sunken hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className={`flex-1 min-h-0 flex flex-col ${isMulti ? "md:flex-row" : ""} overflow-hidden`}>
          {/* Left queue when multiple documents are selected */}
          {isMulti && (
            <aside className="md:w-72 shrink-0 border-b md:border-b-0 md:border-r border-border bg-sunken/30 overflow-y-auto max-h-44 md:max-h-none p-2.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                Selected documents ({drafts.length})
              </div>
              {drafts.map((d) => {
                const isSelected = d.doc.id === activeDraft?.doc.id;
                const dirtyMeta = isMetadataDirty(d);
                const hasVer = Boolean(d.newFile);
                return (
                  <button
                    key={d.doc.id}
                    type="button"
                    onClick={() => setActiveId(d.doc.id)}
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                      hasVer
                        ? "border-warning bg-warning-soft/50"
                        : dirtyMeta
                        ? "border-info bg-info-soft/40"
                        : isSelected
                        ? "border-primary bg-accent-soft/60"
                        : "border-border bg-surface hover:bg-sunken/50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Dms3dFileIcon fileName={d.doc.originalFileName} className="h-5 w-5 shrink-0" />
                      <span className="text-xs font-semibold text-foreground truncate">{d.title || d.doc.originalFileName}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-[10px] font-mono text-muted-foreground">
                        {d.doc.docTypeCode}
                      </span>
                      {hasVer ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-warning-soft text-warning-text border border-warning-border text-[10px] font-semibold">
                          New v{d.doc.currentVersionNo + 1} (locks v{d.doc.currentVersionNo})
                        </span>
                      ) : dirtyMeta ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-info-soft text-info-text border border-info-border text-[10px] font-semibold">
                          Edited (stays v{d.doc.currentVersionNo})
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-full bg-sunken text-muted-foreground text-[10px] font-medium">
                          v{d.doc.currentVersionNo} unchanged
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </aside>
          )}

          {/* Right active document editor */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {!activeDraft ? null : activeDraft.loading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span>Loading document fields…</span>
              </div>
            ) : activeDraft.loadError ? (
              <div className="p-4 rounded-xl border border-danger-border bg-danger-soft text-danger-text text-xs">
                {activeDraft.loadError}
              </div>
            ) : (
              <>
                {/* File & Versioning Section */}
                <div
                  className={`p-3.5 rounded-xl border space-y-3 ${
                    activeDraft.newFile
                      ? "border-warning bg-warning-soft/30"
                      : "border-border bg-surface"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      Document file &amp; version
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        activeDraft.newFile
                          ? "bg-warning-soft text-warning-text border border-warning-border"
                          : "bg-success-soft text-success-text border border-success-border"
                      }`}
                    >
                      {activeDraft.newFile
                        ? `Version bump: v${activeDraft.doc.currentVersionNo} → v${activeDraft.doc.currentVersionNo + 1}`
                        : `Current: v${activeDraft.doc.currentVersionNo} Live`}
                    </span>
                  </div>

                  {/* Current file bar */}
                  <div className="p-2.5 rounded-lg border border-border bg-sunken/50 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Dms3dFileIcon fileName={activeDraft.doc.originalFileName} className="h-6 w-6 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-foreground truncate" title={activeDraft.doc.originalFileName}>
                          {activeDraft.doc.originalFileName}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          v{activeDraft.doc.currentVersionNo} · {formatBytes(activeDraft.doc.fileSizeBytes)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={`/api/proxy-attachment/${encodeURIComponent(activeDraft.doc.id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-border bg-surface text-xs font-semibold text-info-text hover:bg-info-soft"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>View</span>
                      </a>
                      <a
                        href={`/api/proxy-attachment/${encodeURIComponent(activeDraft.doc.id)}?download=1`}
                        className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-border bg-surface text-xs font-semibold text-success-text hover:bg-success-soft"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </a>
                    </div>
                  </div>

                  {/* Staged replacement file bar */}
                  {activeDraft.newFile ? (
                    <div className="space-y-3">
                      <div className="p-2.5 rounded-lg border border-success-border bg-success-soft/50 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 className="h-4 w-4 text-success-text shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-foreground truncate" title={activeDraft.newFile.name}>
                              {activeDraft.newFile.name}
                            </div>
                            <div className="text-[11px] text-success-text">
                              Ready to publish as v{activeDraft.doc.currentVersionNo + 1} (locks v{activeDraft.doc.currentVersionNo}) · {formatBytes(activeDraft.newFile.size)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const url = URL.createObjectURL(activeDraft.newFile as File);
                              window.open(url, "_blank", "noopener,noreferrer");
                            }}
                            className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-border bg-surface text-xs font-semibold text-info-text hover:bg-info-soft cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const f = activeDraft.newFile as File;
                              const url = URL.createObjectURL(f);
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = f.name;
                              document.body.appendChild(a);
                              a.click();
                              document.body.removeChild(a);
                              setTimeout(() => URL.revokeObjectURL(url), 5000);
                            }}
                            className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-border bg-surface text-xs font-semibold text-success-text hover:bg-success-soft cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              patchDraft(activeDraft.doc.id, (d) => ({
                                ...d,
                                newFile: null,
                                whatChanged: "",
                                remark: "",
                              }))
                            }
                            className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-warning-border bg-surface text-xs font-semibold text-warning-text hover:bg-warning-soft cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Undo</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-foreground">
                            What changed in document? <span className="text-danger-text">*</span>
                          </span>
                          <input
                            type="text"
                            value={activeDraft.whatChanged}
                            onChange={(e) =>
                              patchDraft(activeDraft.doc.id, (d) => ({ ...d, whatChanged: e.target.value }))
                            }
                            placeholder="Describe what changed in this version"
                            className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-foreground">
                            Remark <span className="text-danger-text">*</span>
                          </span>
                          <input
                            type="text"
                            value={activeDraft.remark}
                            onChange={(e) =>
                              patchDraft(activeDraft.doc.id, (d) => ({ ...d, remark: e.target.value }))
                            }
                            placeholder="Add remark for version log"
                            className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary"
                          />
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) {
                          patchDraft(activeDraft.doc.id, (d) => ({ ...d, newFile: f }));
                        }
                      }}
                      onClick={() => {
                        const input = document.getElementById(`dms-edit-replace-${activeDraft.doc.id}`) as HTMLInputElement | null;
                        input?.click();
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).click();
                        }
                      }}
                      className="p-4 border-2 border-border rounded-xl bg-sunken/30 text-center hover:border-primary transition-colors cursor-pointer space-y-1"
                    >
                      <input
                        id={`dms-edit-replace-${activeDraft.doc.id}`}
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            patchDraft(activeDraft.doc.id, (d) => ({ ...d, newFile: f }));
                          }
                          e.target.value = "";
                        }}
                      />
                      <UploadCloud className="h-5 w-5 mx-auto text-primary" />
                      <div className="text-xs font-semibold text-foreground">
                        Click or drag to re-upload a new version of this document
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Only this document bumps to v{activeDraft.doc.currentVersionNo + 1}. Other selected documents stay untouched.
                      </div>
                    </div>
                  )}
                </div>

                {/* Metadata & Manual Index Fields */}
                <div className="p-3.5 rounded-xl border border-border bg-surface space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-primary" />
                      <span>Document details &amp; index fields</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-accent-soft text-primary text-[10px] font-semibold">
                      {activeDraft.doc.docTypeCode}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-foreground">
                        Document title <span className="text-danger-text">*</span>
                      </span>
                      <input
                        type="text"
                        value={activeDraft.title}
                        onChange={(e) =>
                          patchDraft(activeDraft.doc.id, (d) => ({ ...d, title: e.target.value }))
                        }
                        className="w-full rounded-md border border-border bg-surface p-2 text-xs text-foreground focus:outline-none focus:border-primary"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-foreground">
                        Document reference number
                      </span>
                      <input
                        type="text"
                        maxLength={100}
                        value={activeDraft.referenceNumber}
                        onChange={(e) =>
                          patchDraft(activeDraft.doc.id, (d) => ({ ...d, referenceNumber: e.target.value }))
                        }
                        placeholder="Optional reference number"
                        className="w-full rounded-md border border-border bg-surface p-2 text-xs font-mono text-foreground focus:outline-none focus:border-primary"
                      />
                    </label>
                  </div>

                  {groupedFields.map(([groupName, groupFields]) => (
                    <div key={groupName} className="pt-2 border-t border-border/70 space-y-2.5">
                      <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                        {groupName}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {groupFields.map((field) => {
                          const dt = (field.dataType || "TEXT").toUpperCase();
                          const val = activeDraft.fieldValues[field.id];
                          return (
                            <div key={field.id} className={dt === "TEXTAREA" ? "sm:col-span-2" : ""}>
                              <label className="text-xs font-medium text-foreground flex items-center gap-1">
                                <span>{field.label}</span>
                                {field.isRequired && <span className="text-danger-text">*</span>}
                              </label>
                              {dt === "DROPDOWN" && field.dropdownOptions && field.dropdownOptions.length > 0 ? (
                                <select
                                  value={String(val ?? "")}
                                  onChange={(e) =>
                                    patchDraft(activeDraft.doc.id, (d) => ({
                                      ...d,
                                      fieldValues: { ...d.fieldValues, [field.id]: e.target.value },
                                    }))
                                  }
                                  className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground focus:outline-none focus:border-primary"
                                >
                                  <option value="">— Select —</option>
                                  {field.dropdownOptions.map((opt) => (
                                    <option key={opt} value={opt}>{opt}</option>
                                  ))}
                                </select>
                              ) : dt === "DATE" ? (
                                <input
                                  type="date"
                                  value={String(val ?? "")}
                                  onChange={(e) =>
                                    patchDraft(activeDraft.doc.id, (d) => ({
                                      ...d,
                                      fieldValues: { ...d.fieldValues, [field.id]: e.target.value },
                                    }))
                                  }
                                  className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground focus:outline-none focus:border-primary"
                                />
                              ) : dt === "NUMBER" ? (
                                <input
                                  type="number"
                                  step="any"
                                  value={val === undefined || val === null ? "" : String(val)}
                                  placeholder={field.placeholder || "0"}
                                  onChange={(e) =>
                                    patchDraft(activeDraft.doc.id, (d) => ({
                                      ...d,
                                      fieldValues: {
                                        ...d.fieldValues,
                                        [field.id]: e.target.value === "" ? "" : Number(e.target.value),
                                      },
                                    }))
                                  }
                                  className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground focus:outline-none focus:border-primary"
                                />
                              ) : dt === "TEXTAREA" ? (
                                <textarea
                                  rows={2}
                                  value={String(val ?? "")}
                                  placeholder={field.placeholder || "Enter description…"}
                                  onChange={(e) =>
                                    patchDraft(activeDraft.doc.id, (d) => ({
                                      ...d,
                                      fieldValues: { ...d.fieldValues, [field.id]: e.target.value },
                                    }))
                                  }
                                  className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground focus:outline-none focus:border-primary"
                                />
                              ) : dt === "BOOLEAN" ? (
                                <label className="mt-2 inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(val)}
                                    onChange={(e) =>
                                      patchDraft(activeDraft.doc.id, (d) => ({
                                        ...d,
                                        fieldValues: { ...d.fieldValues, [field.id]: e.target.checked },
                                      }))
                                    }
                                    className="h-3.5 w-3.5 accent-primary"
                                  />
                                  <span>{field.placeholder || "Yes"}</span>
                                </label>
                              ) : (
                                <input
                                  type="text"
                                  value={String(val ?? "")}
                                  placeholder={field.placeholder || "Enter value…"}
                                  onChange={(e) =>
                                    patchDraft(activeDraft.doc.id, (d) => ({
                                      ...d,
                                      fieldValues: { ...d.fieldValues, [field.id]: e.target.value },
                                    }))
                                  }
                                  className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground focus:outline-none focus:border-primary"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-border bg-sunken/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-xs text-muted-foreground">
            {summary.newVersions || summary.metaOnly ? (
              <>
                Ready: <strong className="text-foreground">{summary.metaOnly}</strong> metadata update{summary.metaOnly === 1 ? "" : "s"} ·{" "}
                <strong className="text-foreground">{summary.newVersions}</strong> new version{summary.newVersions === 1 ? "" : "s"}
              </>
            ) : (
              "Edit fields or replace a file on any selected document."
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold text-foreground hover:bg-sunken cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving || (summary.newVersions === 0 && summary.metaOnly === 0)}
              className="px-3.5 py-1.5 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save changes</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
