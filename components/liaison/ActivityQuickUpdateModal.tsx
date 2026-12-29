"use client";

import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Loader2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getOpenActivitiesForQuickUpdate,
  saveQuickActivityBatchUpdates,
  type OpenActivityForQuickUpdate,
} from "@/lib/actions/liaison-daily";
import { isLeaveSession, LEAVE_SESSION_TEXT } from "@/lib/liaison/session-notes";

const STATUS_OPTS = [
  "Not started",
  "Open",
  "In progress",
  "Waiting on authority",
  "On hold",
  "Done",
] as const;

interface QuickRowState extends OpenActivityForQuickUpdate {
  checked: boolean;
  nextStatus: string;
  first_half: string;
  second_half: string;
  full_day: string;
  error?: string;
}

export function ActivityQuickUpdateModal({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<QuickRowState[]>([]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    getOpenActivitiesForQuickUpdate().then((res) => {
      setLoading(false);
      if (!res.success) {
        toast.error(res.error || "Could not load open activities.");
        return;
      }
      setRows(
        res.data.map((r) => ({
          ...r,
          checked: false,
          nextStatus: r.status || "Open",
          first_half: "",
          second_half: "",
          full_day: "",
        }))
      );
    });
  }, [open]);

  const updateRow = (id: string, patch: Partial<QuickRowState>) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch, error: undefined } : r))
    );
  };

  const selected = rows.filter((r) => r.checked);

  const handleSave = async () => {
    if (selected.length === 0) {
      toast.error("Select at least one open activity to update.");
      return;
    }

    let firstBadId: string | null = null;
    const nextRows = rows.map((r) => {
      if (!r.checked) return r;
      const h1 = r.first_half.trim();
      const h2 = r.second_half.trim();
      const fd = r.full_day.trim();
      if (!h1 && !h2 && !fd) {
        if (!firstBadId) firstBadId = `qu-h1-${r.id}`;
        return { ...r, error: "Fill at least 1st Half, 2nd Half, or Full Day." };
      }
      if ((h1 || h2) && fd) {
        if (!firstBadId) firstBadId = `qu-fd-${r.id}`;
        return { ...r, error: "Cannot save both Half-day and Full Day together." };
      }
      return { ...r, error: undefined };
    });

    if (firstBadId) {
      setRows(nextRows);
      setTimeout(() => {
        const el = document.getElementById(firstBadId!);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus();
      }, 30);
      return;
    }

    setSaving(true);
    const res = await saveQuickActivityBatchUpdates(
      selected.map((r) => ({
        id: r.id,
        status: r.nextStatus,
        first_half: r.first_half,
        second_half: r.second_half,
        full_day: r.full_day,
      }))
    );
    setSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not save quick updates.");
      return;
    }
    toast.success(`Updated ${res.data.saved} open ${res.data.saved === 1 ? "activity" : "activities"}.`);
    for (const note of res.data.status_notes) toast.info(note, { autoClose: 8000 });
    if (res.data.failed.length) toast.error(`Not saved: ${res.data.failed.join(" ")}`, { autoClose: false });
    onOpenChange(false);
    onSaved?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Quick Update — Open Activities</DialogTitle>
          <p className="text-[12px] text-muted">
            Select open activities below and fill at least one of <strong>1st Half</strong>, <strong>2nd Half</strong>, or <strong>Full Day</strong>.
          </p>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading open activities…
          </div>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-muted">
            No open activities found.
          </p>
        ) : (
          <div className="space-y-2.5">
            {rows.map((r) => (
              <div
                key={r.id}
                className={`rounded-xl border p-3 transition-colors ${
                  r.error
                    ? "border-danger bg-danger-soft/20"
                    : r.checked
                    ? "border-primary bg-accent-soft/25"
                    : "border-border bg-surface"
                }`}
              >
                <label className="flex cursor-pointer flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={r.checked}
                    onChange={(e) => updateRow(r.id, { checked: e.target.checked })}
                    className="h-4 w-4 accent-primary"
                  />
                  <span className="text-[13px] font-semibold text-foreground">
                    {r.project_name}
                    {r.case_no ? ` · ${r.case_no}` : ""}
                    {r.stage_label ? ` · ${r.stage_label}` : ""}
                  </span>
                  <span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-muted">
                    {r.activity_type}
                  </span>
                  <span className="rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-text">
                    {r.status}
                  </span>
                </label>

                {r.checked && (
                  <div className="mt-3 space-y-2.5 border-t border-border pt-2.5">
                    <div className="max-w-xs">
                      <label className="mb-1 block text-[11.5px] font-semibold text-foreground">
                        Status <span className="text-danger-text">*</span>
                      </label>
                      <select
                        value={r.nextStatus}
                        onChange={(e) => updateRow(r.id, { nextStatus: e.target.value })}
                        className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] focus:border-primary focus:outline-none"
                      >
                        {STATUS_OPTS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                        {!STATUS_OPTS.includes(r.nextStatus as (typeof STATUS_OPTS)[number]) && (
                          <option value={r.nextStatus}>{r.nextStatus}</option>
                        )}
                      </select>
                    </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {(() => {
                          const isLeave1 = isLeaveSession(null, r.first_half);
                          const isLeave2 = isLeaveSession(null, r.second_half);
                          const isLeave3 = isLeaveSession(null, r.full_day);
                          const has1 = isLeave1 || Boolean(r.first_half.trim());
                          const has2 = isLeave2 || Boolean(r.second_half.trim());
                          const has3 = isLeave3 || Boolean(r.full_day.trim());
                          const hasHalf = has1 || has2;
                          const freezeFull = hasHalf && !has3;
                          const freezeHalf = has3 && !hasHalf;
                          return (
                            <>
                              <div className={freezeHalf ? "opacity-50" : ""}>
                                <label htmlFor={`qu-h1-${r.id}`} className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-foreground">
                                  <span>1st Half</span>
                                  {freezeHalf && <span className="text-[10px] font-semibold text-warning-text">Frozen</span>}
                                </label>
                                <label className={`mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold ${isLeave1 ? "text-warning-text" : "text-muted"} ${freezeHalf ? "cursor-not-allowed" : "cursor-pointer"}`}>
                                  <input
                                    type="checkbox"
                                    className="h-3.5 w-3.5 accent-primary"
                                    checked={isLeave1}
                                    disabled={freezeHalf}
                                    onChange={(e) => updateRow(r.id, { first_half: e.target.checked ? LEAVE_SESSION_TEXT.h1 : "" })}
                                  />
                                  <span>Leave</span>
                                </label>
                                <textarea
                                  id={`qu-h1-${r.id}`}
                                  rows={2}
                                  disabled={freezeHalf}
                                  readOnly={isLeave1}
                                  value={r.first_half}
                                  onChange={(e) => { if (!isLeave1) updateRow(r.id, { first_half: e.target.value }); }}
                                  placeholder="Morning update"
                                  className={`w-full rounded-md border px-2.5 py-1.5 text-[13px] focus:outline-none disabled:bg-sunken disabled:cursor-not-allowed ${
                                    isLeave1 ? "border-warning-border bg-warning-soft/60 font-semibold text-warning-text" : r.error ? "border-danger bg-surface" : "border-border bg-surface focus:border-primary"
                                  }`}
                                />
                              </div>
                              <div className={freezeHalf ? "opacity-50" : ""}>
                                <label htmlFor={`qu-h2-${r.id}`} className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-foreground">
                                  <span>2nd Half</span>
                                  {freezeHalf && <span className="text-[10px] font-semibold text-warning-text">Frozen</span>}
                                </label>
                                <label className={`mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold ${isLeave2 ? "text-warning-text" : "text-muted"} ${freezeHalf ? "cursor-not-allowed" : "cursor-pointer"}`}>
                                  <input
                                    type="checkbox"
                                    className="h-3.5 w-3.5 accent-primary"
                                    checked={isLeave2}
                                    disabled={freezeHalf}
                                    onChange={(e) => updateRow(r.id, { second_half: e.target.checked ? LEAVE_SESSION_TEXT.h2 : "" })}
                                  />
                                  <span>Leave</span>
                                </label>
                                <textarea
                                  id={`qu-h2-${r.id}`}
                                  rows={2}
                                  disabled={freezeHalf}
                                  readOnly={isLeave2}
                                  value={r.second_half}
                                  onChange={(e) => { if (!isLeave2) updateRow(r.id, { second_half: e.target.value }); }}
                                  placeholder="Afternoon update"
                                  className={`w-full rounded-md border px-2.5 py-1.5 text-[13px] focus:outline-none disabled:bg-sunken disabled:cursor-not-allowed ${
                                    isLeave2 ? "border-warning-border bg-warning-soft/60 font-semibold text-warning-text" : r.error ? "border-danger bg-surface" : "border-border bg-surface focus:border-primary"
                                  }`}
                                />
                              </div>
                              <div className={freezeFull ? "opacity-50" : ""}>
                                <label htmlFor={`qu-fd-${r.id}`} className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-foreground">
                                  <span>Full Day</span>
                                  {freezeFull && <span className="text-[10px] font-semibold text-warning-text">Frozen</span>}
                                </label>
                                <label className={`mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold ${isLeave3 ? "text-warning-text" : "text-muted"} ${freezeFull ? "cursor-not-allowed" : "cursor-pointer"}`}>
                                  <input
                                    type="checkbox"
                                    className="h-3.5 w-3.5 accent-primary"
                                    checked={isLeave3}
                                    disabled={freezeFull}
                                    onChange={(e) => updateRow(r.id, { full_day: e.target.checked ? LEAVE_SESSION_TEXT.fd : "" })}
                                  />
                                  <span>Leave</span>
                                </label>
                                <textarea
                                  id={`qu-fd-${r.id}`}
                                  rows={2}
                                  disabled={freezeFull}
                                  readOnly={isLeave3}
                                  value={r.full_day}
                                  onChange={(e) => { if (!isLeave3) updateRow(r.id, { full_day: e.target.value }); }}
                                  placeholder="Full day update"
                                  className={`w-full rounded-md border px-2.5 py-1.5 text-[13px] focus:outline-none disabled:bg-sunken disabled:cursor-not-allowed ${
                                    isLeave3 ? "border-warning-border bg-warning-soft/60 font-semibold text-warning-text" : r.error ? "border-danger bg-surface" : "border-border bg-surface focus:border-primary"
                                  }`}
                                />
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    {r.error && (
                      <p className="text-[11.5px] font-semibold text-danger-text">{r.error}</p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 sm:justify-between">
          <span className="text-[12px] text-muted">{selected.length} open selected</span>
          <div className="flex items-center gap-2">
            <AppButton type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </AppButton>
            <AppButton
              type="button"
              variant="primary"
              size="sm"
              isLoading={saving}
              disabled={selected.length === 0}
              onClick={handleSave}
            >
              Save updates ({selected.length})
            </AppButton>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
