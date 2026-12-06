"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  Flag,
  History,
  ListChecks,
  MessageSquarePlus,
  PauseCircle,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  UserCheck,
} from "lucide-react";
import { toast } from "react-toastify";
import type {
  TrackerCategoryRow,
  TrackerImpactRow,
  TrackerItemRow,
  TrackerSiteRow,
  TrackerStatusRow,
  TrackerSubItemRow,
  TrackerTeamRow,
  TrackerTimelineLogRow,
  TrackerUserOption,
} from "@/lib/actions/meet/tracker";
import {
  deleteTrackerItemAction,
  getTrackerItemDetailAction,
  saveTrackerSubItemAction,
  updateTrackerWorkflowAction,
} from "@/lib/actions/meet/tracker";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppButton } from "@/components/ui/AppButton";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { cn } from "@/lib/utils";
import {
  diffDays,
  fmtShortDate,
  getImpactBadgeTone,
  getStatusBadgeTone,
  getTargetModeLabel,
  isItemClosed,
  isItemOverdue,
  todayIsoLocal,
} from "./tracker-ui-utils";
import { TrackerItemEditorDialog, TrackerSubItemEditorDialog } from "./TrackerTimelineDrawer";

const fieldCls =
  "h-11 md:h-9 w-full min-w-0 rounded-md border border-border bg-surface px-3 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none";

const textareaCls =
  "w-full min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none";

const EVENT_LABELS: Record<string, string> = {
  RAISED: "Raised",
  ASSIGNED: "Assignment Updated",
  TARGET_REVISED: "Target Date Revised",
  STATUS_CHANGED: "Status Changed",
  PROGRESS_UPDATED: "Progress Updated",
  REMARK_ADDED: "Remark Added",
  SUBITEM_ADDED: "Sub-Item Added",
  SUBITEM_COMPLETED: "Sub-Item Completed",
  SUBITEM_TARGET_REVISED: "Sub-Item Target Revised",
  ESCALATED: "Escalation Sent",
  CLOSED: "Closed",
};

interface TrackerItemDetailClientProps {
  initialItem: TrackerItemRow;
  initialLogs: TrackerTimelineLogRow[];
  canManage: boolean;
  canWork: boolean;
  canAdmin: boolean;
  sites: TrackerSiteRow[];
  teams: TrackerTeamRow[];
  categories: TrackerCategoryRow[];
  impacts: TrackerImpactRow[];
  statuses: TrackerStatusRow[];
  users: TrackerUserOption[];
}

export function TrackerItemDetailClient({
  initialItem,
  initialLogs,
  canManage,
  canWork,
  canAdmin,
  sites,
  teams,
  categories,
  impacts,
  statuses,
  users,
}: TrackerItemDetailClientProps) {
  const router = useRouter();
  const [item, setItem] = useState<TrackerItemRow>(initialItem);
  const [logs, setLogs] = useState<TrackerTimelineLogRow[]>(initialLogs);
  const [busy, setBusy] = useState(false);

  // Assignment panel state
  const [ownerId, setOwnerId] = useState(initialItem.ownerId || "");
  const [secondaryOwnerId, setSecondaryOwnerId] = useState(initialItem.secondaryOwnerId || "");
  const [primaryTeamId, setPrimaryTeamId] = useState(initialItem.primaryTeamId || "");
  const [secondaryTeamId, setSecondaryTeamId] = useState(initialItem.secondaryTeamId || "");

  // Target & progress state
  const [targetMode, setTargetMode] = useState<TrackerItemRow["targetMode"]>(initialItem.targetMode);
  const [targetDate, setTargetDate] = useState(initialItem.currentTargetDate || "");
  const [revisionReason, setRevisionReason] = useState("");
  const [progress, setProgress] = useState<number>(initialItem.progressPercent);

  // Remark composer state
  const [remarkDraft, setRemarkDraft] = useState("");
  const [statusSelect, setStatusSelect] = useState(initialItem.statusCode);

  // Modals
  const [editOpen, setEditOpen] = useState(false);
  const [subModal, setSubModal] = useState<{ open: boolean; sub: TrackerSubItemRow | null }>({
    open: false,
    sub: null,
  });

  const todayIso = useMemo(() => todayIsoLocal(), []);
  const closed = isItemClosed(item);
  const overdue = isItemOverdue(item, todayIso);
  const impactTone = getImpactBadgeTone(item.impactCode, item.statusCode);
  const statusTone = getStatusBadgeTone(item.statusCode);
  const totalSlippage =
    item.originalTargetDate && item.currentTargetDate
      ? diffDays(item.originalTargetDate, item.currentTargetDate)
      : null;

  const siteInfo = useMemo(() => sites.find((s) => s.id === item.siteId) || null, [sites, item.siteId]);
  const impactRule = useMemo(() => impacts.find((i) => i.code === item.impactCode) || null, [impacts, item.impactCode]);

  const reloadDetail = async () => {
    const res = await getTrackerItemDetailAction(item.id);
    if (!res.success || !res.item) {
      toast.error(res.error || "Could not reload record.");
      return;
    }
    setItem(res.item);
    setLogs(res.logs || []);
    setOwnerId(res.item.ownerId || "");
    setSecondaryOwnerId(res.item.secondaryOwnerId || "");
    setPrimaryTeamId(res.item.primaryTeamId || "");
    setSecondaryTeamId(res.item.secondaryTeamId || "");
    setTargetMode(res.item.targetMode);
    setTargetDate(res.item.currentTargetDate || "");
    setRevisionReason("");
    setProgress(res.item.progressPercent);
    setStatusSelect(res.item.statusCode);
  };

  const runWorkflow = async (
    payload: Parameters<typeof updateTrackerWorkflowAction>[0],
    successMsg: string
  ) => {
    setBusy(true);
    try {
      const res = await updateTrackerWorkflowAction(payload);
      if (!res.success) {
        toast.error(res.error || "Update failed.");
        return;
      }
      toast.success(successMsg);
      await reloadDetail();
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleStatusTransition = async (nextStatusCode: string, label: string) => {
    await runWorkflow(
      {
        itemId: item.id,
        statusCode: nextStatusCode,
        remark: remarkDraft.trim() || undefined,
      },
      label
    );
    if (remarkDraft.trim()) setRemarkDraft("");
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    await runWorkflow(
      {
        itemId: item.id,
        ownerId: ownerId || null,
        secondaryOwnerId: secondaryOwnerId || null,
        primaryTeamId: primaryTeamId || null,
        secondaryTeamId: secondaryTeamId || null,
      },
      "Owner & team assignment updated"
    );
  };

  const handleSaveScheduleAndProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    const dateChanged =
      targetMode === "DATE" &&
      !!targetDate &&
      !!item.currentTargetDate &&
      targetDate !== item.currentTargetDate;
    if (dateChanged && !revisionReason.trim()) {
      toast.error("Please enter a reason for shifting the target date.");
      return;
    }
    await runWorkflow(
      {
        itemId: item.id,
        targetMode,
        currentTargetDate: targetMode === "DATE" ? targetDate || null : null,
        revisionReason: revisionReason.trim() || undefined,
        progressPercent: progress,
      },
      "Schedule & progress updated"
    );
  };

  const handleAddRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = remarkDraft.trim();
    if (!clean && statusSelect === item.statusCode) return;
    await runWorkflow(
      {
        itemId: item.id,
        statusCode: statusSelect !== item.statusCode ? statusSelect : undefined,
        remark: clean || undefined,
      },
      statusSelect !== item.statusCode ? "Status & remark saved" : "Remark logged to audit history"
    );
    setRemarkDraft("");
  };

  const handleToggleSub = async (sub: TrackerSubItemRow) => {
    const nextStatus = sub.statusCode === "COMPLETED" ? "OPEN" : "COMPLETED";
    setBusy(true);
    try {
      const res = await saveTrackerSubItemAction({
        id: sub.id,
        itemId: item.id,
        wingGroup: sub.wingGroup,
        title: sub.title,
        ownerId: sub.ownerId,
        teamId: sub.teamId,
        currentTargetDate: sub.currentTargetDate,
        statusCode: nextStatus,
        remarks: sub.remarks,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to update sub-item.");
        return;
      }
      toast.success(nextStatus === "COMPLETED" ? `Sub-item #${sub.seqNo} completed` : `Sub-item #${sub.seqNo} reopened`);
      await reloadDetail();
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    const ok = await confirmAction({
      title: `Delete ${item.code}?`,
      description: `Move "${item.title.slice(0, 80)}" to deleted archive.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await deleteTrackerItemAction(item.id);
      if (!res.success) {
        toast.error(res.error || "Could not delete item.");
        return;
      }
      toast.success(`${item.code} deleted`);
      router.push("/meet/tracker");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        title={item.title}
        description={`${item.siteName}${item.wingLabel ? ` · ${item.wingLabel}` : ""}${item.categoryName ? ` · ${item.categoryName}` : ""}`}
        icon={<Flag className="h-5 w-5" aria-hidden />}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md border border-border bg-sunken px-2 py-0.5 font-mono text-[12px] font-semibold text-foreground">
              {item.code}
            </span>
            <span className={cn("inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-medium", impactTone.pillClass)}>
              <span className="h-2 w-2 rounded-full bg-current" aria-hidden />
              {impactTone.label}
            </span>
            <span className={cn("inline-flex items-center rounded-md border px-2 py-0.5 text-[12px] font-medium", statusTone.pillClass)}>
              {statusTone.label}
            </span>
          </div>
        }
        breadcrumbs={[
          { label: "Chandak Meet", href: "/meet" },
          { label: "Task Tracker", href: "/meet/tracker" },
          { label: item.code },
        ]}
        actions={
          <>
            <Link
              href="/meet/tracker"
              className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              Back to Tracker
            </Link>
            <Link
              href="/meet/tracker/report"
              className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              Detailed Report
            </Link>
            {canManage && (
              <AppButton
                type="button"
                variant="outline"
                size="md"
                leftIcon={<Edit3 className="h-4 w-4" aria-hidden />}
                onClick={() => setEditOpen(true)}
                className="min-h-11 md:min-h-9"
              >
                Edit Details
              </AppButton>
            )}
            {canAdmin && (
              <AppButton
                type="button"
                variant="ghost"
                size="md"
                className="min-h-11 md:min-h-9 text-danger-text hover:bg-danger-soft"
                onClick={handleDelete}
                disabled={busy}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </AppButton>
            )}
          </>
        }
      />

      {/* Status-Based Workflow Action Strip */}
      {canWork && (
        <section className="flex w-full min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
          <div className="space-y-0.5">
            <div className="text-[12px] font-semibold text-muted">Status Workflow</div>
            <div className="text-[13.5px] font-medium text-heading">
              Current Stage: <span className="font-semibold">{statusTone.label}</span>
              {item.progressPercent > 0 ? ` · ${item.progressPercent}% complete` : ""}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(item.statusCode === "OPEN" || item.statusCode === "ON_HOLD") && (
              <AppButton
                type="button"
                size="md"
                variant="primary"
                disabled={busy}
                leftIcon={<Play className="h-4 w-4" aria-hidden />}
                onClick={() => handleStatusTransition("IN_PROGRESS", "Moved to In Progress")}
                className="min-h-11 md:min-h-9"
              >
                Start Progress
              </AppButton>
            )}
            {(item.statusCode === "OPEN" || item.statusCode === "IN_PROGRESS") && (
              <AppButton
                type="button"
                size="md"
                variant="outline"
                disabled={busy}
                leftIcon={<PauseCircle className="h-4 w-4" aria-hidden />}
                onClick={() => handleStatusTransition("ON_HOLD", "Marked On Hold")}
                className="min-h-11 md:min-h-9"
              >
                Put On Hold
              </AppButton>
            )}
            {(item.statusCode === "OPEN" || item.statusCode === "IN_PROGRESS" || item.statusCode === "ON_HOLD") && (
              <AppButton
                type="button"
                size="md"
                variant="secondary"
                disabled={busy}
                leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
                onClick={() => handleStatusTransition("COMPLETED", "Marked Completed")}
                className="min-h-11 md:min-h-9"
              >
                Mark Completed
              </AppButton>
            )}
            {!closed && (
              <AppButton
                type="button"
                size="md"
                variant={item.statusCode === "COMPLETED" ? "primary" : "outline"}
                disabled={busy}
                leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
                onClick={() => handleStatusTransition("CLOSED", "Closed record cleanly")}
                className="min-h-11 md:min-h-9"
              >
                Close Flag
              </AppButton>
            )}
            {closed && (
              <AppButton
                type="button"
                size="md"
                variant="outline"
                disabled={busy}
                leftIcon={<RotateCcw className="h-4 w-4" aria-hidden />}
                onClick={() => handleStatusTransition("IN_PROGRESS", "Reopened to In Progress")}
                className="min-h-11 md:min-h-9"
              >
                Reopen
              </AppButton>
            )}
          </div>
        </section>
      )}

      {/* Target Date Revision Chain Banner */}
      <section className="w-full min-w-0 rounded-xl border border-border bg-sunken/60 p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
          <span className="flex items-center gap-1.5 font-semibold text-heading">
            <CalendarClock className="h-4 w-4 text-accent-soft-text" aria-hidden />
            Target Date Timeline &amp; Slippage Audit
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {totalSlippage !== null && totalSlippage > 0 && (
              <span className="rounded border border-warning-border bg-warning-soft px-2 py-0.5 text-[11.5px] font-medium text-warning-text tabular-nums">
                +{totalSlippage}d cumulative slippage ({item.targetRevisionsCount} revisions)
              </span>
            )}
            {overdue && !closed && (
              <span className="inline-flex items-center gap-1 rounded border border-danger-border bg-danger-soft px-2 py-0.5 text-[11.5px] font-semibold text-danger-text tabular-nums">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden />
                {Math.abs(diffDays(item.currentTargetDate, todayIso) || 0)}d Overdue
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12.5px] tabular-nums">
          <div className="rounded-md border border-border bg-surface px-2.5 py-1">
            <span className="text-[11px] text-muted">Raised: </span>
            <span className="font-medium text-foreground">{fmtShortDate(item.raisedOn)}</span>
          </div>
          {item.revisedDates.map((d, idx) => (
            <React.Fragment key={`${d}-${idx}`}>
              <ArrowRight className="h-3.5 w-3.5 text-muted" aria-hidden />
              <div className="rounded-md border border-border bg-surface px-2.5 py-1 text-muted line-through">
                {fmtShortDate(d)}
              </div>
            </React.Fragment>
          ))}
          <ArrowRight className="h-3.5 w-3.5 text-muted" aria-hidden />
          <div className="rounded-md border border-primary/40 bg-accent-soft px-2.5 py-1 font-semibold text-accent-soft-text">
            {item.targetMode === "DATE" && item.currentTargetDate
              ? fmtShortDate(item.currentTargetDate)
              : getTargetModeLabel(item.targetMode) || "TBD"}
          </div>
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <div className="grid w-full min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Left Main Execution Column */}
        <div className="min-w-0 space-y-5">
          {/* Context / Description + Progress & Schedule Form */}
          <section className="w-full min-w-0 space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
            {item.description && (
              <div className="space-y-1 border-b border-border pb-3">
                <h2 className="text-[13px] font-semibold text-heading">Scope &amp; Context</h2>
                <p className="whitespace-pre-wrap text-[13.5px] text-subtle">{item.description}</p>
              </div>
            )}

            <form onSubmit={handleSaveScheduleAndProgress} className="space-y-3">
              <h2 className="text-[14px] font-semibold text-heading">Schedule Target &amp; Progress</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="detail-target-mode" className="mb-1 block text-[12px] font-medium text-muted">
                    Target Mode
                  </label>
                  <select
                    id="detail-target-mode"
                    name="targetMode"
                    disabled={!canWork || busy}
                    value={targetMode}
                    onChange={(e) => setTargetMode(e.target.value as TrackerItemRow["targetMode"])}
                    className={fieldCls}
                  >
                    <option value="DATE">Scheduled Target Date</option>
                    <option value="ACTION">Action</option>
                    <option value="INFO_ACTION">Info &amp; Action</option>
                    <option value="TBD">TBD</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="detail-target-date" className="mb-1 block text-[12px] font-medium text-muted">
                    Target Date
                  </label>
                  <input
                    id="detail-target-date"
                    name="targetDate"
                    type="date"
                    disabled={!canWork || busy || targetMode !== "DATE"}
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className={fieldCls}
                  />
                </div>

                <div>
                  <label htmlFor="detail-progress" className="mb-1 block text-[12px] font-medium text-muted">
                    Completion ({progress}%)
                  </label>
                  <div className="flex h-11 md:h-9 items-center gap-2.5">
                    <input
                      id="detail-progress"
                      name="progress"
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      disabled={!canWork || busy}
                      value={progress}
                      onChange={(e) => setProgress(Number(e.target.value))}
                      className="w-full accent-[var(--color-primary,#4f46e5)]"
                    />
                    <span className="w-10 text-right text-[13px] font-semibold text-foreground tabular-nums">
                      {progress}%
                    </span>
                  </div>
                </div>
              </div>

              {targetMode === "DATE" && targetDate && item.currentTargetDate && targetDate !== item.currentTargetDate && (
                <div className="rounded-lg border border-warning-border bg-warning-soft p-3">
                  <label htmlFor="detail-rev-reason" className="mb-1 block text-[12px] font-semibold text-warning-text">
                    Revision Reason Required * (previous date {fmtShortDate(item.currentTargetDate)} will be logged &amp; struck through)
                  </label>
                  <input
                    id="detail-rev-reason"
                    name="revisionReason"
                    type="text"
                    value={revisionReason}
                    onChange={(e) => setRevisionReason(e.target.value)}
                    placeholder="Reason for target date shift..."
                    className={fieldCls}
                  />
                </div>
              )}

              {canWork && (
                <div className="flex justify-end">
                  <AppButton type="submit" variant="outline" size="md" isLoading={busy} className="min-h-11 md:min-h-9">
                    Save Schedule &amp; Progress
                  </AppButton>
                </div>
              )}
            </form>
          </section>

          {/* Sub-Items Tracker */}
          {item.itemKind === "RED_FLAG" && (
            <section className="w-full min-w-0 space-y-3 rounded-xl border border-border bg-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
                  <ListChecks className="h-4 w-4 text-accent-soft-text" aria-hidden />
                  Action Sub-Items ({item.subItems.filter((s) => s.statusCode === "COMPLETED").length}/{item.subItems.length} completed)
                </h2>
                {canWork && (
                  <AppButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden />}
                    onClick={() => setSubModal({ open: true, sub: null })}
                    className="min-h-10 sm:min-h-8"
                  >
                    Add Sub-Item
                  </AppButton>
                )}
              </div>

              {item.subItems.length === 0 ? (
                <p className="rounded-lg border border-border bg-sunken/40 p-4 text-center text-[13px] text-muted">
                  No numbered sub-items logged under this Red Flag yet.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {item.subItems.map((sub) => {
                    const done = sub.statusCode === "COMPLETED" || sub.statusCode === "CLOSED";
                    const subLate = !done && !!sub.currentTargetDate && sub.currentTargetDate.slice(0, 10) < todayIso;
                    return (
                      <div key={sub.id} className="flex flex-wrap items-start justify-between gap-2.5 p-3 text-[13px]">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          {canWork ? (
                            <AppButton
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={busy}
                              title={done ? "Reopen Sub-Item" : "Mark Completed"}
                              onClick={() => handleToggleSub(sub)}
                              className={cn("mt-0.5 h-8 w-8 sm:h-6 sm:w-6", done ? "text-success-text" : "text-muted")}
                            >
                              <CheckCircle2 className="h-4 w-4" aria-hidden />
                            </AppButton>
                          ) : (
                            <span className="mt-0.5 font-mono text-[12px] text-muted">#{sub.seqNo}</span>
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11.5px] text-muted">#{sub.seqNo}</span>
                              {sub.wingGroup && (
                                <span className="rounded border border-border bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-subtle">
                                  {sub.wingGroup}
                                </span>
                              )}
                              <span className={cn("break-words font-medium", done ? "line-through text-muted" : "text-foreground")}>
                                {sub.title}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
                              {sub.ownerName && <span>Owner: {sub.ownerName}</span>}
                              {sub.remarks && <span>· {sub.remarks}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[12px] tabular-nums">
                          {sub.revisedDatesHistory.map((r, i) => (
                            <span key={`${r.date}-${i}`} className="line-through text-muted">
                              {fmtShortDate(r.date)}
                            </span>
                          ))}
                          <span className={cn("font-medium", done ? "text-success-text" : subLate ? "text-danger-text" : "text-foreground")}>
                            {fmtShortDate(sub.currentTargetDate)}
                          </span>
                          {canWork && (
                            <AppButton
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              title="Edit Sub-Item"
                              onClick={() => setSubModal({ open: true, sub })}
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden />
                            </AppButton>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Remark Composer & Full Chronological Audit History */}
          <section className="w-full min-w-0 space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <History className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Remarks &amp; Chronological Audit History ({logs.length})
            </h2>

            {canWork && (
              <form onSubmit={handleAddRemark} className="space-y-3 rounded-lg border border-border bg-sunken/50 p-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
                  <div>
                    <label htmlFor="detail-remark-status" className="mb-1 block text-[11.5px] font-medium text-muted">
                      Status
                    </label>
                    <select
                      id="detail-remark-status"
                      name="statusCode"
                      value={statusSelect}
                      onChange={(e) => setStatusSelect(e.target.value)}
                      disabled={busy}
                      className={fieldCls}
                    >
                      {statuses.map((st) => (
                        <option key={st.id} value={st.code}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="detail-remark-text" className="mb-1 block text-[11.5px] font-medium text-muted">
                      Review Remark / Progress Update
                    </label>
                    <textarea
                      id="detail-remark-text"
                      name="remark"
                      rows={2}
                      value={remarkDraft}
                      onChange={(e) => setRemarkDraft(e.target.value)}
                      placeholder="Log field progress, blocker note, or closure comment..."
                      className={textareaCls}
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <AppButton
                    type="submit"
                    size="md"
                    isLoading={busy}
                    disabled={!remarkDraft.trim() && statusSelect === item.statusCode}
                    leftIcon={<Send className="h-3.5 w-3.5" aria-hidden />}
                    className="min-h-11 md:min-h-9"
                  >
                    {statusSelect !== item.statusCode ? "Save Status & Remark" : "Post Remark"}
                  </AppButton>
                </div>
              </form>
            )}

            {logs.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-muted">No audit history entries logged yet.</p>
            ) : (
              <ol className="space-y-2.5 border-l-2 border-border pl-4">
                {logs.map((log) => (
                  <li key={log.id} className="rounded-lg border border-border bg-surface p-3 text-[12.5px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 font-semibold text-heading">
                          <MessageSquarePlus className="h-3.5 w-3.5 text-muted" aria-hidden />
                          {EVENT_LABELS[log.eventType] || log.eventType}
                        </span>
                        {log.slippageDays !== null && log.slippageDays !== 0 && (
                          <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning-text tabular-nums">
                            {log.slippageDays > 0 ? `+${log.slippageDays}d slip` : `${log.slippageDays}d earlier`}
                          </span>
                        )}
                      </div>
                      <span className="text-[11.5px] text-muted tabular-nums">
                        {fmtShortDate(log.eventDate)} · {log.actorName}
                      </span>
                    </div>

                    {(log.oldValue || log.newValue) && (
                      <div className="mt-1.5 break-words text-[12.5px] text-subtle">
                        {log.oldValue && <span className="line-through text-muted">{log.oldValue}</span>}
                        {log.oldValue && log.newValue && " → "}
                        {log.newValue && <span className="font-medium text-foreground">{log.newValue}</span>}
                      </div>
                    )}

                    {log.note && <div className="mt-1 break-words text-[12px] text-muted">{log.note}</div>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {/* Right Ownership & SLA Metadata Sidebar */}
        <aside className="min-w-0 space-y-5">
          {/* Owner & Team Assignment Panel */}
          <form onSubmit={handleSaveAssignment} className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <UserCheck className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Owner &amp; Team Assignment
            </h2>

            <div>
              <label htmlFor="assign-owner" className="mb-1 block text-[12px] font-medium text-muted">
                Primary Owner (Actionable User)
              </label>
              <select
                id="assign-owner"
                name="ownerId"
                disabled={!canManage || busy}
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                className={fieldCls}
              >
                <option value="">— Unassigned —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="assign-secondary-owner" className="mb-1 block text-[12px] font-medium text-muted">
                Secondary / Co-Owner
              </label>
              <select
                id="assign-secondary-owner"
                name="secondaryOwnerId"
                disabled={!canManage || busy}
                value={secondaryOwnerId}
                onChange={(e) => setSecondaryOwnerId(e.target.value)}
                className={fieldCls}
              >
                <option value="">— None —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="assign-primary-team" className="mb-1 block text-[12px] font-medium text-muted">
                Primary Action Team
              </label>
              <select
                id="assign-primary-team"
                name="primaryTeamId"
                disabled={!canManage || busy}
                value={primaryTeamId}
                onChange={(e) => setPrimaryTeamId(e.target.value)}
                className={fieldCls}
              >
                <option value="">— Unassigned —</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="assign-secondary-team" className="mb-1 block text-[12px] font-medium text-muted">
                Secondary Team
              </label>
              <select
                id="assign-secondary-team"
                name="secondaryTeamId"
                disabled={!canManage || busy}
                value={secondaryTeamId}
                onChange={(e) => setSecondaryTeamId(e.target.value)}
                className={fieldCls}
              >
                <option value="">— None —</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            {canManage && (
              <AppButton type="submit" size="md" className="min-h-11 md:min-h-9 w-full" isLoading={busy}>
                Save Assignment
              </AppButton>
            )}
          </form>

          {/* Site Governance & Impact SLA Card */}
          <section className="space-y-3 rounded-xl border border-border bg-surface p-4 text-[12.5px]">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <Building2 className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Site &amp; SLA Context
            </h2>

            <div className="space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-muted">Site / Track</span>
                <span className="text-right font-medium text-foreground">{item.siteName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Site Head</span>
                <span className="text-right font-medium text-foreground">{siteInfo?.siteHeadName || "Unassigned"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Coordinator</span>
                <span className="text-right font-medium text-foreground">{siteInfo?.coordinatorName || "Unassigned"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Category</span>
                <span className="text-right font-medium text-foreground">{item.categoryName || "General"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Raised On</span>
                <span className="text-right font-medium text-foreground tabular-nums">{fmtShortDate(item.raisedOn)}</span>
              </div>
              {item.remarksAsOf && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted">Remarks As Of</span>
                  <span className="text-right font-medium text-foreground tabular-nums">{fmtShortDate(item.remarksAsOf)}</span>
                </div>
              )}
            </div>

            {impactRule && (
              <div className="rounded-lg border border-border bg-sunken/50 p-2.5">
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-heading">
                  <ShieldAlert className="h-3.5 w-3.5 text-muted" aria-hidden />
                  SLA Rules ({impactRule.name})
                </div>
                <div className="text-[11.5px] text-muted">
                  Reminder: {impactRule.remindBeforeDays}d before · Escalate: +{impactRule.escalateAfterDays}d overdue · Escalation Level: L{item.escalationLevel}
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>

      <TrackerItemEditorDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        editingItem={item}
        defaultKind={item.itemKind}
        sites={sites}
        teams={teams}
        categories={categories}
        impacts={impacts}
        statuses={statuses}
        users={users}
        onSaved={reloadDetail}
      />

      <TrackerSubItemEditorDialog
        open={subModal.open}
        onOpenChange={(open) => setSubModal((prev) => ({ ...prev, open }))}
        parentItem={item}
        editingSub={subModal.sub}
        teams={teams}
        users={users}
        onSaved={reloadDetail}
      />
    </div>
  );
}
