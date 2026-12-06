"use client";

import React, { useState } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { DrawingItem } from "../types";

/**
 * Super-Admin confirmation modal before soft-deleting a Design drawing and cascading
 * all downstream references (trackers, tasks, transmittals, RFIs, deliverables) to /design/trash.
 */
export function DesignTrashConfirmModal({
  drawing,
  busy,
  onClose,
  onConfirm,
}: {
  drawing: DrawingItem | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}) {
  const [reason, setReason] = useState("");
  if (!drawing) return null;

  return (
    <div
      className="fixed inset-0 z-70 bg-[var(--overlay)] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface border border-border rounded-lg shadow-lg max-w-md w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2 text-danger-text">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <h3 className="text-sm font-semibold text-foreground">Move Drawing to Trash?</h3>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1 rounded hover:bg-sunken text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onConfirm(reason.trim() || "Trashed by Super Admin");
          }}
          className="p-4 space-y-3 text-xs"
        >
          <div className="p-2.5 rounded-md bg-sunken border border-border space-y-1">
            <div className="font-mono font-semibold text-foreground">{drawing.code}</div>
            <div className="text-foreground">{drawing.title}</div>
            <div className="text-[11px] text-muted-foreground">
              {drawing.project} · Status: {drawing.status} · {drawing.revision}
            </div>
          </div>

          <p className="text-muted-foreground leading-relaxed">
            Super Admin action: moving this drawing to <span className="font-semibold text-foreground">Design Trash</span> will also move all linked coordination trackers, synced tasks, transmittals, RFIs, and deliverable matches into Trash. You can restore or permanently purge the full batch anytime from <span className="font-semibold text-foreground">Drawing trash</span>.
          </p>

          <div>
            <label className="font-semibold text-foreground block mb-1">Reason for moving to trash *</label>
            <textarea
              required
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Duplicate GFC issue / superseded set replaced…"
              className="w-full text-xs rounded-lg border border-border bg-surface p-2 text-foreground focus:outline-hidden focus:ring-1 focus:ring-danger-border"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !reason.trim()}
              className="h-9 px-3.5 rounded-lg bg-danger-soft border border-danger-border text-danger-text text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{busy ? "Moving to Trash…" : "Move to Trash"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
