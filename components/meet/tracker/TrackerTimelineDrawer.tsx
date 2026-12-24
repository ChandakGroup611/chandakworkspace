"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarClock, CheckCircle2, History, Loader2, MessageSquarePlus, Plus, Send } from "lucide-react";
import { toast } from "react-toastify";
import type {
  TrackerCategoryRow,
  TrackerImpactRow,
  TrackerItemKindRow,
  TrackerItemRow,
  TrackerSiteRow,
  TrackerStatusRow,
  TrackerSubItemRow,
  TrackerTargetModeRow,
  TrackerTeamRow,
  TrackerTimelineLogRow,
  TrackerUserOption,
} from "@/lib/actions/meet/tracker";
import {
  getTrackerItemTimelineAction,
  saveTrackerItemAction,
  saveTrackerSubItemAction,
} from "@/lib/actions/meet/tracker";
import { AppButton } from "@/components/ui/AppButton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { diffDays, fmtShortDate, getImpactBadgeTone, getStatusBadgeTone, todayIsoLocal } from "./tracker-ui-utils";

const fieldCls =
  "h-11 md:h-9 w-full rounded-md border border-border bg-surface px-3 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none";

const textareaCls =
  "w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none";

const EVENT_LABELS: Record<string, string> = {
  RAISED: "Raised",
  ASSIGNED: "Owner Assigned",
  TARGET_REVISED: "Target Date Revised",
  STATUS_CHANGED: "Status Updated",
  REMARK_ADDED: "Remark Logged",
  SUBITEM_ADDED: "Sub-Item Added",
  SUBITEM_COMPLETED: "Sub-Item Completed",
  SUBITEM_TARGET_REVISED: "Sub-Item Target Revised",
  ESCALATED: "Escalation Alert Sent",
  CLOSED: "Closed",
};

interface TrackerTimelineDialogProps {
  item: TrackerItemRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  onEditItem: (item: TrackerItemRow) => void;
  onAddSubItem: (item: TrackerItemRow) => void;
  onRefresh: () => Promise<void>;
}

export function TrackerTimelineDialog({
  item,
  open,
  onOpenChange,
  canManage,
  onEditItem,
  onAddSubItem,
  onRefresh,
}: TrackerTimelineDialogProps) {
  const [logs, setLogs] = useState<TrackerTimelineLogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [remarkText, setRemarkText] = useState("");
  const [savingRemark, setSavingRemark] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    let cancelled = false;
    setLoading(true);
    setRemarkText("");
    getTrackerItemTimelineAction(item.id)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.logs) {
          setLogs(res.logs);
        } else {
          toast.error(res.error || "Could not load timeline.");
        }
      })
      .catch((err) => {
        if (!cancelled) toast.error(err?.message || "Could not load timeline.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, item]);

  const totalSlippage = useMemo(() => {
    if (!item?.originalTargetDate || !item.currentTargetDate) return null;
    return diffDays(item.originalTargetDate, item.currentTargetDate);
  }, [item]);

  if (!item) return null;

  const impact = getImpactBadgeTone(item.impactCode, item.statusCode);
  const status = getStatusBadgeTone(item.statusCode);

  const handleQuickRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = remarkText.trim();
    if (!clean) return;
    setSavingRemark(true);
    try {
      const res = await saveTrackerItemAction({
        id: item.id,
        itemKind: item.itemKind,
        siteId: item.siteId,
        wingLabel: item.wingLabel,
        title: item.title,
        description: item.description,
        categoryId: item.categoryId,
        primaryTeamId: item.primaryTeamId,
        secondaryTeamId: item.secondaryTeamId,
        actionByLabel: item.actionByLabel,
        ownerId: item.ownerId,
        secondaryOwnerId: item.secondaryOwnerId,
        impactCode: item.impactCode,
        statusCode: item.statusCode,
        raisedOn: item.raisedOn,
        currentTargetDate: item.currentTargetDate,
        targetMode: item.targetMode,
        latestRemarks: clean,
        progressPercent: item.progressPercent,
      });
      if (!res.success) {
        toast.error(res.error || "Could not save remark.");
        return;
      }
      toast.success("Weekly remark saved to timeline");
      setRemarkText("");
      await onRefresh();
      const refreshed = await getTrackerItemTimelineAction(item.id);
      if (refreshed.success && refreshed.logs) setLogs(refreshed.logs);
    } finally {
      setSavingRemark(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-w-3xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] text-muted">{item.code}</span>
            <span className="rounded border border-border bg-sunken px-2 py-0.5 text-[11.5px] font-medium text-foreground">
              {item.siteName}
            </span>
            <span className={cn("rounded border px-2 py-0.5 text-[11.5px] font-medium", impact.pillClass)}>
              {impact.label}
            </span>
            <span className={cn("rounded border px-2 py-0.5 text-[11.5px] font-medium", status.pillClass)}>
              {status.label}
            </span>
          </div>
          <DialogTitle className="mt-1 text-[17px] leading-snug text-heading">{item.title}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Target Date Revision Chain */}
          <div className="rounded-lg border border-border bg-sunken/60 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="flex items-center gap-1.5 font-semibold text-heading">
                <CalendarClock className="h-4 w-4 text-accent-soft-text" aria-hidden />
                Target Date Revision Chain
              </span>
              {totalSlippage !== null && totalSlippage > 0 && (
                <span className="rounded border border-warning-border bg-warning-soft px-2 py-0.5 font-medium text-warning-text tabular-nums">
                  +{totalSlippage}d cumulative slippage ({item.targetRevisionsCount} revisions)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12.5px] tabular-nums">
              <div className="rounded border border-border bg-surface px-2.5 py-1">
                <span className="text-[11px] text-muted">Raised: </span>
                <span className="font-medium text-foreground">{fmtShortDate(item.raisedOn)}</span>
              </div>
              {item.revisedDates.map((d, idx) => (
                <React.Fragment key={`${d}-${idx}`}>
                  <ArrowRight className="h-3.5 w-3.5 text-muted" aria-hidden />
                  <div className="rounded border border-border bg-surface px-2.5 py-1 text-muted line-through">
                    {fmtShortDate(d)}
                  </div>
                </React.Fragment>
              ))}
              <ArrowRight className="h-3.5 w-3.5 text-muted" aria-hidden />
              <div className="rounded border border-primary/40 bg-accent-soft px-2.5 py-1 font-semibold text-accent-soft-text">
                {item.targetMode === "DATE" ? fmtShortDate(item.currentTargetDate) : item.targetMode}
              </div>
            </div>
          </div>

          {/* Ownership Summary */}
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-surface p-3 text-[12.5px] sm:grid-cols-3">
            <div>
              <div className="text-[11px] text-muted">Action Team</div>
              <div className="font-medium text-foreground">{item.actionByLabel || "Unassigned"}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Primary Owner</div>
              <div className="font-medium text-foreground">{item.ownerName || "Unassigned"}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Progress</div>
              <div className="font-medium text-foreground tabular-nums">{item.progressPercent}%</div>
            </div>
          </div>

          {/* Quick Remark Logger */}
          {canManage && (
            <form onSubmit={handleQuickRemark} className="space-y-2 rounded-lg border border-border bg-surface p-3">
              <label htmlFor="tracker-quick-remark" className="flex items-center gap-1.5 text-[12px] font-semibold text-heading">
                <MessageSquarePlus className="h-3.5 w-3.5 text-accent-soft-text" aria-hidden />
                Log Review Remark / Status Update
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="tracker-quick-remark"
                  name="remarkText"
                  type="text"
                  value={remarkText}
                  onChange={(e) => setRemarkText(e.target.value)}
                  placeholder="Enter latest site review update or blocker note..."
                  className={fieldCls}
                />
                <AppButton
                  type="submit"
                  size="md"
                  isLoading={savingRemark}
                  disabled={!remarkText.trim()}
                  leftIcon={<Send className="h-3.5 w-3.5" aria-hidden />}
                  className="min-h-11 md:min-h-9 shrink-0"
                >
                  Log Remark
                </AppButton>
              </div>
            </form>
          )}

          {/* Chronological Timeline Logs */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-heading">
                <History className="h-4 w-4 text-muted" aria-hidden />
                Chronological Audit & Timeline Tracker
              </h3>
              {canManage && item.itemKind === "RED_FLAG" && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="outline"
                  leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => onAddSubItem(item)}
                >
                  Add Sub-Item
                </AppButton>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-6 text-[13px] text-muted">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Loading timeline history...
              </div>
            ) : logs.length === 0 ? (
              <div className="rounded-lg border border-border bg-sunken/40 p-4 text-center text-[12.5px] text-muted">
                No timeline entries logged yet.
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {logs.map((log) => (
                  <div key={log.id} className="rounded-lg border border-border bg-surface p-2.5 text-[12.5px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-heading">
                          {EVENT_LABELS[log.eventType] || log.eventType}
                        </span>
                        {log.slippageDays !== null && log.slippageDays !== 0 && (
                          <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning-text tabular-nums">
                            {log.slippageDays > 0 ? `+${log.slippageDays}d slip` : `${log.slippageDays}d earlier`}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted tabular-nums">
                        {fmtShortDate(log.eventDate)} · {log.actorName}
                      </span>
                    </div>
                    {(log.oldValue || log.newValue) && (
                      <div className="mt-1 text-[12px] text-subtle">
                        {log.oldValue && <span className="line-through text-muted">{log.oldValue}</span>}
                        {log.oldValue && log.newValue && " → "}
                        {log.newValue && <span className="font-medium text-foreground">{log.newValue}</span>}
                      </div>
                    )}
                    {log.note && <div className="mt-1 text-[12px] text-muted">{log.note}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2">
          {canManage && (
            <AppButton
              type="button"
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
                onEditItem(item);
              }}
            >
              Edit Item & Dates
            </AppButton>
          )}
          <AppButton type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </AppButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface TrackerItemEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingItem: TrackerItemRow | null;
  defaultKind: "RED_FLAG" | "READINESS_MILESTONE";
  sites: TrackerSiteRow[];
  teams: TrackerTeamRow[];
  categories: TrackerCategoryRow[];
  impacts: TrackerImpactRow[];
  statuses: TrackerStatusRow[];
  targetModes?: TrackerTargetModeRow[];
  itemKinds?: TrackerItemKindRow[];
  users: TrackerUserOption[];
  onSaved: () => Promise<void>;
}

export function TrackerItemEditorDialog({
  open,
  onOpenChange,
  editingItem,
  defaultKind,
  sites,
  teams,
  categories,
  impacts,
  statuses,
  targetModes = [],
  itemKinds = [],
  users,
  onSaved,
}: TrackerItemEditorDialogProps) {
  const activeSites = useMemo(() => sites.filter((s) => s.isActive !== false), [sites]);
  const activeTeams = useMemo(() => teams.filter((t) => t.isActive !== false), [teams]);
  const activeCategories = useMemo(() => categories.filter((c) => c.isActive !== false), [categories]);
  const activeImpacts = useMemo(() => impacts.filter((i) => i.isActive !== false), [impacts]);
  const activeStatuses = useMemo(() => statuses.filter((s) => s.isActive !== false), [statuses]);
  const activeTargetModes = useMemo(() => {
    const active = targetModes.filter((tm) => tm.isActive !== false);
    if (active.length > 0) return active;
    return [
      { id: "DATE", code: "DATE", name: "Scheduled Target Date", requiresDate: true, sortOrder: 10, isActive: true },
      { id: "ACTION", code: "ACTION", name: "Action", requiresDate: false, sortOrder: 20, isActive: true },
      { id: "INFO_ACTION", code: "INFO_ACTION", name: "Info & Action", requiresDate: false, sortOrder: 30, isActive: true },
      { id: "TBD", code: "TBD", name: "TBD", requiresDate: false, sortOrder: 40, isActive: true },
    ];
  }, [targetModes]);
  const activeItemKinds = useMemo(() => {
    const active = itemKinds.filter((ik) => ik.isActive !== false);
    if (active.length > 0) return active;
    return [
      { id: "RED_FLAG", code: "RED_FLAG", name: "Critical Red Flag", sortOrder: 10, isActive: true },
      { id: "READINESS_MILESTONE", code: "READINESS_MILESTONE", name: "Project Readiness Milestone", sortOrder: 20, isActive: true },
    ];
  }, [itemKinds]);
  const [itemKind, setItemKind] = useState<"RED_FLAG" | "READINESS_MILESTONE">(defaultKind);
  const [siteId, setSiteId] = useState("");
  const [wingLabel, setWingLabel] = useState("");
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [primaryTeamId, setPrimaryTeamId] = useState("");
  const [secondaryTeamId, setSecondaryTeamId] = useState("");
  const [actionByLabel, setActionByLabel] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [impactCode, setImpactCode] = useState("MEDIUM");
  const [statusCode, setStatusCode] = useState("OPEN");
  const [raisedOn, setRaisedOn] = useState(todayIsoLocal());
  const [targetMode, setTargetMode] = useState<"DATE" | "ACTION" | "INFO_ACTION" | "TBD">("DATE");
  const [currentTargetDate, setCurrentTargetDate] = useState("");
  const [revisionReason, setRevisionReason] = useState("");
  const [latestRemarks, setLatestRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setItemKind(editingItem.itemKind);
      setSiteId(editingItem.siteId);
      setWingLabel(editingItem.wingLabel || "");
      setTitle(editingItem.title);
      setCategoryId(editingItem.categoryId || "");
      setPrimaryTeamId(editingItem.primaryTeamId || "");
      setSecondaryTeamId(editingItem.secondaryTeamId || "");
      setActionByLabel(editingItem.actionByLabel || "");
      setOwnerId(editingItem.ownerId || "");
      setImpactCode(editingItem.impactCode);
      setStatusCode(editingItem.statusCode);
      setRaisedOn(editingItem.raisedOn || todayIsoLocal());
      setTargetMode(editingItem.targetMode);
      setCurrentTargetDate(editingItem.currentTargetDate || "");
      setRevisionReason("");
      setLatestRemarks(editingItem.latestRemarks || "");
    } else {
      setItemKind(defaultKind);
      setSiteId(sites[0]?.id || "");
      setWingLabel("");
      setTitle("");
      setCategoryId(categories[0]?.id || "");
      setPrimaryTeamId(teams[0]?.id || "");
      setSecondaryTeamId("");
      setActionByLabel("");
      setOwnerId("");
      setImpactCode("MEDIUM");
      setStatusCode("OPEN");
      setRaisedOn(todayIsoLocal());
      setTargetMode("DATE");
      setCurrentTargetDate("");
      setRevisionReason("");
      setLatestRemarks("");
    }
  }, [open, editingItem, defaultKind, sites, categories, teams]);

  const selectedSiteWings = useMemo(
    () => sites.find((s) => s.id === siteId)?.wings || [],
    [sites, siteId]
  );

  const selectedTargetModeObj = useMemo(
    () => activeTargetModes.find((tm) => tm.code === targetMode),
    [activeTargetModes, targetMode]
  );
  const targetRequiresDate = selectedTargetModeObj ? selectedTargetModeObj.requiresDate : targetMode === "DATE";

  const targetChanged =
    !!editingItem &&
    targetRequiresDate &&
    !!currentTargetDate &&
    editingItem.currentTargetDate !== currentTargetDate;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteId) {
      toast.error("Please select a Site / Track.");
      return;
    }
    if (!title.trim()) {
      toast.error("Issue / Milestone title is required.");
      return;
    }
    if (targetChanged && !revisionReason.trim()) {
      toast.error("Provide a target revision reason when extending or moving the target date.");
      return;
    }
    setSaving(true);
    try {
      const res = await saveTrackerItemAction({
        id: editingItem?.id,
        itemKind,
        siteId,
        wingLabel: wingLabel.trim() || null,
        title: title.trim(),
        categoryId: categoryId || null,
        primaryTeamId: primaryTeamId || null,
        secondaryTeamId: secondaryTeamId || null,
        actionByLabel: actionByLabel.trim() || null,
        ownerId: ownerId || null,
        impactCode,
        statusCode,
        raisedOn: raisedOn || null,
        targetMode,
        currentTargetDate: targetMode === "DATE" ? currentTargetDate || null : null,
        revisionReason: revisionReason.trim() || null,
        latestRemarks: latestRemarks.trim() || null,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to save item.");
        return;
      }
      toast.success(editingItem ? "Tracker item updated" : "Tracker item raised");
      onOpenChange(false);
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editingItem ? `Edit ${editingItem.code}` : "Raise New Tracker Item"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Item Type</label>
              <select
                value={itemKind}
                onChange={(e) => setItemKind(e.target.value as "RED_FLAG" | "READINESS_MILESTONE")}
                className={fieldCls}
                disabled={!!editingItem}
              >
                {activeItemKinds.map((ik) => (
                  <option key={ik.id} value={ik.code}>
                    {ik.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Site / Cross-Site Track</label>
              <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className={fieldCls}>
                {activeSites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Wing / Tower / Label</label>
              <input
                type="text"
                list="tracker-site-wings-list"
                value={wingLabel}
                onChange={(e) => setWingLabel(e.target.value)}
                placeholder={selectedSiteWings.length > 0 ? `e.g. ${selectedSiteWings.join(", ")}` : "e.g. Tower C / Wing A"}
                className={fieldCls}
              />
              <datalist id="tracker-site-wings-list">
                {selectedSiteWings.map((w) => (
                  <option key={w} value={w} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Category</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={fieldCls}>
                <option value="">— Select Category —</option>
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted">Issue / Deliverable Description *</label>
            <textarea
              rows={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Describe the critical red flag or readiness deliverable..."
              className={textareaCls}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Primary Action Team</label>
              <select value={primaryTeamId} onChange={(e) => setPrimaryTeamId(e.target.value)} className={fieldCls}>
                <option value="">— Team —</option>
                {activeTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Secondary Team (Optional)</label>
              <select value={secondaryTeamId} onChange={(e) => setSecondaryTeamId(e.target.value)} className={fieldCls}>
                <option value="">— None —</option>
                {activeTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Action Owner</label>
              <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={fieldCls}>
                <option value="">— Default Team Lead —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Impact</label>
              <select value={impactCode} onChange={(e) => setImpactCode(e.target.value)} className={fieldCls}>
                {activeImpacts.map((imp) => (
                  <option key={imp.id} value={imp.code}>
                    {imp.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Status</label>
              <select value={statusCode} onChange={(e) => setStatusCode(e.target.value)} className={fieldCls}>
                {activeStatuses.map((st) => (
                  <option key={st.id} value={st.code}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Raised On</label>
              <input type="date" value={raisedOn} onChange={(e) => setRaisedOn(e.target.value)} className={fieldCls} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Target Mode</label>
              <select
                value={targetMode}
                onChange={(e) => setTargetMode(e.target.value as "DATE" | "ACTION" | "INFO_ACTION" | "TBD")}
                className={fieldCls}
              >
                {activeTargetModes.map((tm) => (
                  <option key={tm.id} value={tm.code}>
                    {tm.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Current Target Date</label>
              <input
                type="date"
                value={currentTargetDate}
                onChange={(e) => setCurrentTargetDate(e.target.value)}
                disabled={!targetRequiresDate}
                className={fieldCls}
              />
            </div>
          </div>

          {targetChanged && (
            <div className="rounded-lg border border-warning-border bg-warning-soft p-3">
              <label className="mb-1 block text-[12px] font-semibold text-warning-text">
                Revision Reason Required * (previous date {fmtShortDate(editingItem?.currentTargetDate)} will be archived &amp; crossed out)
              </label>
              <input
                type="text"
                value={revisionReason}
                onChange={(e) => setRevisionReason(e.target.value)}
                placeholder="Reason for target date shift (triggers automatic revision notification)..."
                className={fieldCls}
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted">Custom Action-By Override (optional)</label>
            <input
              type="text"
              value={actionByLabel}
              onChange={(e) => setActionByLabel(e.target.value)}
              placeholder="Leave blank to auto-derive from Primary / Secondary Team"
              className={fieldCls}
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted">Latest Remarks / Status Context</label>
            <textarea
              rows={2}
              value={latestRemarks}
              onChange={(e) => setLatestRemarks(e.target.value)}
              placeholder="Current weekly review status..."
              className={textareaCls}
            />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <AppButton type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </AppButton>
            <AppButton type="submit" isLoading={saving} leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden />}>
              {editingItem ? "Save Changes" : "Create Item"}
            </AppButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface TrackerSubItemEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parentItem: TrackerItemRow | null;
  editingSub: TrackerSubItemRow | null;
  sites?: TrackerSiteRow[];
  teams: TrackerTeamRow[];
  statuses?: TrackerStatusRow[];
  users: TrackerUserOption[];
  onSaved: () => Promise<void>;
}

export function TrackerSubItemEditorDialog({
  open,
  onOpenChange,
  parentItem,
  editingSub,
  sites = [],
  teams,
  statuses = [],
  users,
  onSaved,
}: TrackerSubItemEditorDialogProps) {
  const [wingGroup, setWingGroup] = useState("");
  const [title, setTitle] = useState("");
  const [teamId, setTeamId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [currentTargetDate, setCurrentTargetDate] = useState("");
  const [statusCode, setStatusCode] = useState("OPEN");
  const [revisionReason, setRevisionReason] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingSub) {
      setWingGroup(editingSub.wingGroup || "");
      setTitle(editingSub.title);
      setTeamId(editingSub.teamId || parentItem?.primaryTeamId || "");
      setOwnerId(editingSub.ownerId || "");
      setCurrentTargetDate(editingSub.currentTargetDate || "");
      setStatusCode(editingSub.statusCode || "OPEN");
      setRevisionReason("");
      setRemarks(editingSub.remarks || "");
    } else {
      setWingGroup("");
      setTitle("");
      setTeamId(parentItem?.primaryTeamId || "");
      setOwnerId(parentItem?.ownerId || "");
      setCurrentTargetDate(parentItem?.currentTargetDate || "");
      setStatusCode("OPEN");
      setRevisionReason("");
      setRemarks("");
    }
  }, [open, editingSub, parentItem]);

  if (!parentItem) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Sub-item description is required.");
      return;
    }
    setSaving(true);
    try {
      const res = await saveTrackerSubItemAction({
        id: editingSub?.id,
        itemId: parentItem.id,
        wingGroup: wingGroup.trim() || null,
        title: title.trim(),
        teamId: teamId || null,
        ownerId: ownerId || null,
        currentTargetDate: currentTargetDate || null,
        statusCode,
        revisionReason: revisionReason.trim() || null,
        remarks: remarks.trim() || null,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to save sub-item.");
        return;
      }
      toast.success(editingSub ? "Sub-item updated" : "Sub-item added");
      onOpenChange(false);
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editingSub ? `Edit Sub-Item #${editingSub.seqNo}` : `Add Sub-Item to ${parentItem.code}`}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted">Wing / Package Tag</label>
            <input
              type="text"
              list="tracker-sub-wings-list"
              value={wingGroup}
              onChange={(e) => setWingGroup(e.target.value)}
              placeholder="e.g. Wing C / Lobby / Podium"
              className={fieldCls}
            />
            <datalist id="tracker-sub-wings-list">
              {(sites.find((s) => s.id === parentItem.siteId)?.wings || []).map((w) => (
                <option key={w} value={w} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted">Sub-Item Deliverable *</label>
            <textarea
              rows={2}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Specific drawing, NOC, material, or execution point..."
              className={textareaCls}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Team</label>
              <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className={fieldCls}>
                <option value="">— Inherit Parent —</option>
                {teams.filter((t) => t.isActive !== false).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Owner</label>
              <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={fieldCls}>
                <option value="">— Unassigned —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Target Date</label>
              <input
                type="date"
                value={currentTargetDate}
                onChange={(e) => setCurrentTargetDate(e.target.value)}
                className={fieldCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Status</label>
              <select value={statusCode} onChange={(e) => setStatusCode(e.target.value)} className={fieldCls}>
                {(statuses.filter((s) => s.isActive !== false).length > 0
                  ? statuses.filter((s) => s.isActive !== false)
                  : [
                      { id: "OPEN", code: "OPEN", name: "Open" },
                      { id: "IN_PROGRESS", code: "IN_PROGRESS", name: "In Progress" },
                      { id: "COMPLETED", code: "COMPLETED", name: "Completed" },
                    ]
                ).map((st) => (
                  <option key={st.id} value={st.code}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {editingSub && currentTargetDate && editingSub.currentTargetDate !== currentTargetDate && (
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Revision Reason</label>
              <input
                type="text"
                value={revisionReason}
                onChange={(e) => setRevisionReason(e.target.value)}
                placeholder="Reason for shifting sub-item target date..."
                className={fieldCls}
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted">Remarks</label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional note..."
              className={fieldCls}
            />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <AppButton type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </AppButton>
            <AppButton type="submit" isLoading={saving}>
              Save Sub-Item
            </AppButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
