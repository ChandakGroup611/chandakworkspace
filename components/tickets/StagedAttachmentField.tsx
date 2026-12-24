"use client";

import React, { useState } from "react";
import { toast } from "react-toastify";
import { Paperclip, Eye, Download, Pencil, Check, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { validateFileSecurity } from "@/lib/security/file-guard";

interface StagedAttachmentFieldProps {
  label: string;
  emptyPrompt: string;
  file: File | null;
  onChange: (file: File | null) => void;
}

/**
 * Unified staged file dropzone with View, Download, Edit (rename), and Remove
 * controls (shared by ERP, Infra, and Others ticket/requirement forms).
 */
export function StagedAttachmentField({
  label,
  emptyPrompt,
  file,
  onChange,
}: StagedAttachmentFieldProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState("");

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      toast.error("File name cannot be empty.");
      return;
    }
    const sec = validateFileSecurity(trimmed, file?.size);
    if (!sec.safe) {
      toast.error(sec.error || "Invalid file name.");
      return;
    }
    if (file) {
      const renamed = new File([file], trimmed, {
        type: file.type,
        lastModified: file.lastModified,
      });
      onChange(renamed);
    }
    setIsEditing(false);
    toast.success("File name updated");
  };

  return (
    <div className="flex-1 space-y-2">
      <label className="text-sm font-bold text-muted">{label}</label>
      <div className="relative group border-2 border-dashed rounded-2xl p-4 transition-all border-border hover:border-theme-btn-primary/30 bg-elevated/50">
        {!file ? (
          <>
            <input
              type="file"
              className="absolute inset-0 opacity-0 cursor-pointer z-10"
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                if (picked) {
                  const sec = validateFileSecurity(picked.name, picked.size);
                  if (!sec.safe) {
                    toast.error(sec.error || "File is not permitted.");
                    e.target.value = "";
                    return;
                  }
                }
                setIsEditing(false);
                onChange(picked);
              }}
            />
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-surface shadow-sm">
                <Paperclip className="h-4 w-4 text-theme-icon" />
              </div>
              <div>
                <p className="text-xs font-medium text-foreground">{emptyPrompt}</p>
                <p className="text-xs text-muted tracking-tight">
                  Supports all safe document &amp; file formats (up to 100 MB)
                </p>
              </div>
            </div>
          </>
        ) : isEditing ? (
          <div className="flex flex-wrap items-center gap-2 z-20">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setIsEditing(false);
                }
              }}
              className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              aria-label="Edit attachment name"
              autoFocus
            />
            <AppButton
              variant="primary"
              size="sm"
              type="button"
              onClick={commitRename}
              className="h-8 px-2.5 text-xs"
            >
              <Check className="h-3.5 w-3.5" /> Save
            </AppButton>
            <AppButton
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => setIsEditing(false)}
              className="h-8 px-2 text-xs"
            >
              Cancel
            </AppButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2 rounded-lg bg-surface shadow-sm shrink-0">
                <Paperclip className="h-4 w-4 text-theme-icon" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate text-foreground" title={file.name}>
                  {file.name}
                </p>
                <p className="text-xs text-muted">
                  {(file.size / 1024).toFixed(1)} KB • ready to upload
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0 z-20">
              <AppButton
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => {
                  const url = URL.createObjectURL(file);
                  window.open(url, "_blank", "noopener,noreferrer");
                }}
                className="px-2.5 py-1 text-xs text-accent hover:bg-accent-soft flex items-center gap-1 font-semibold"
                title="View document"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>View</span>
              </AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => {
                  const url = URL.createObjectURL(file);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = file.name;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                className="px-2.5 py-1 text-xs text-theme-icon hover:bg-accent-soft flex items-center gap-1 font-semibold"
                title="Download document"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => {
                  setDraftName(file.name);
                  setIsEditing(true);
                }}
                className="px-2.5 py-1 text-xs text-muted hover:text-foreground flex items-center gap-1 font-semibold"
                title="Edit file name"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </AppButton>
              <AppButton
                aria-label="Remove file"
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  onChange(null);
                }}
                className="px-2.5 py-1 text-xs hover:bg-danger/10 text-danger flex items-center gap-1 font-semibold transition-colors"
                title="Remove file"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remove</span>
              </AppButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
