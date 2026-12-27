"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileSpreadsheet,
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
} from "lucide-react";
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
  deleteTrackerItemAction,
  getTrackerItemDetailAction,
  saveTrackerSubItemAction,
  updateTrackerWorkflowAction,
} from "@/lib/actions/meet/tracker";
import { AppButton } from "@/components/ui/AppButton";
import { AppCard } from "@/components/ui/AppCard";
import { AppTabs } from "@/components/ui/AppTabs";
import { StatusBadge } from "@/components/ui/data";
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
  "w-full min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring";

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
  targetModes?: TrackerTargetModeRow[];
  itemKinds?: TrackerItemKindRow[];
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
  targetModes = [],
  itemKinds = [],
  users,
}: TrackerItemDetailClientProps) {
  const router = useRouter();
  const [item, setItem] = useState<TrackerItemRow>(initialItem);
  const [logs, setLogs] = useState<TrackerTimelineLogRow[]>(initialLogs);
  const [busy, setBusy] = useState(false);

  // Composer / workflow state (mirrors TaskExecutionController "Post an update")
  const [pendingStatus, setPendingStatus] = useState<string>(initialItem.statusCode);
  const [pendingTeamId, setPendingTeamId] = useState<string>(initialItem.primaryTeamId || "");
  const [remarkDraft, setRemarkDraft] = useState("");
  const [progress, setProgress] = useState<number>(initialItem.progressPercent);
  const [isHistoryCollapsed, setIsHistoryCollapsed] = useState(false);

  // Tabbed bottom panel state
  const [activeTab, setActiveTab] = useState<"subitems" | "schedule" | "history">(
    initialItem.itemKind === "RED_FLAG" ? "subitems" : "history"
  );

  // Schedule edit state
  const [targetMode, setTargetMode] = useState<TrackerItemRow["targetMode"]>(initialItem.targetMode);
  const [targetDate, setTargetDate] = useState(initialItem.currentTargetDate || "");
  const [revisionReason, setRevisionReason] = useState("");

  // Sidebar People edit state
  const [editingField, setEditingField] = useState<null | "owner" | "coowner" | "team" | "secteam">(null);
  const [ownerId, setOwnerId] = useState(initialItem.ownerId || "");
  const [secondaryOwnerId, setSecondaryOwnerId] = useState(initialItem.secondaryOwnerId || "");
  const [primaryTeamId, setPrimaryTeamId] = useState(initialItem.primaryTeamId || "");
  const [secondaryTeamId, setSecondaryTeamId] = useState(initialItem.secondaryTeamId || "");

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
  const siteInfo = useMemo(() => sites.find((s) => s.id === item.siteId) || null, [sites, item.siteId]);
  const impactRule = useMemo(() => impacts.find((i) => i.code === item.impactCode) || null, [impacts, item.impactCode]);
  const activeStatuses = useMemo(() => statuses.filter((s) => s.isActive !== false), [statuses]);
  const activeTeams = useMemo(() => teams.filter((t) => t.isActive !== false), [teams]);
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

  // Compute TaskExecutionController-style Schedule Hero Meter
  const scheduleSummary = useMemo(() => {
    if (item.targetMode !== "DATE" || !item.currentTargetDate) return null;
    const total = Math.max(1, diffDays(item.raisedOn, item.currentTargetDate) ?? 1);
    const elapsed = Math.max(0, diffDays(item.raisedOn, todayIso) ?? 0);
    const pct = closed ? 100 : Math.min(100, Math.max(5, Math.round((elapsed / total) * 100)));
    const deltaDays = diffDays(todayIso, item.currentTargetDate) ?? 0;
    if (closed) {
      return { total, pct: 100, tone: "done" as const, label: "Completed" };
    }
    if (deltaDays < 0) {
      return { total, pct: 100, tone: "late" as const, label: `${Math.abs(deltaDays)}d overdue` };
    }
    if (deltaDays <= 3) {
      return { total, pct, tone: "soon" as const, label: deltaDays === 0 ? "Due today" : `${deltaDays}d left` };
    }
    return { total, pct, tone: "ok" as const, label: `${deltaDays}d left` };
  }, [item.targetMode, item.currentTargetDate, item.raisedOn, todayIso, closed]);

  const remarkLogs = useMemo(
    () =>
      logs.filter(
        (l) =>
          l.eventType === "REMARK_ADDED" ||
          l.eventType === "STATUS_CHANGED" ||
          l.eventType === "CLOSED" ||
          l.eventType === "RAISED"
      ),
    [logs]
  );

  const reloadDetail = async () => {
    const res = await getTrackerItemDetailAction(item.id);
    if (!res.success || !res.item) {
      toast.error(res.error || "Could not reload record.");
      return;
    }
    setItem(res.item);
    setLogs(res.logs || []);
    setPendingStatus(res.item.statusCode);
    setPendingTeamId(res.item.primaryTeamId || "");
    setOwnerId(res.item.ownerId || "");
    setSecondaryOwnerId(res.item.secondaryOwnerId || "");
    setPrimaryTeamId(res.item.primaryTeamId || "");
    setSecondaryTeamId(res.item.secondaryTeamId || "");
    setTargetMode(res.item.targetMode);
    setTargetDate(res.item.currentTargetDate || "");
    setProgress(res.item.progressPercent);
    setRevisionReason("");
    setEditingField(null);
  };

  const runWorkflow = async (
    payload: Parameters<typeof updateTrackerWorkflowAction>[0],
    successMsg: string
  ) => {
    setBusy(true);
    try {
      const res = await updateTrackerWorkflowAction(payload);
      if (!res.success) {
        toast.error(res.error || "Action failed.");
        return false;
      }
      toast.success(successMsg);
      await reloadDetail();
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const handleStatusTransition = async (nextStatus: string, label: string) => {
    await runWorkflow({ itemId: item.id, statusCode: nextStatus }, label);
  };

  const hasComposerChanges =
    pendingStatus !== item.statusCode ||
    pendingTeamId !== (item.primaryTeamId || "") ||
    progress !== item.progressPercent ||
    remarkDraft.trim().length > 0;

  const handlePostUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasComposerChanges) return;
    const ok = await runWorkflow(
      {
        itemId: item.id,
        statusCode: pendingStatus !== item.statusCode ? pendingStatus : undefined,
        primaryTeamId: pendingTeamId !== (item.primaryTeamId || "") ? pendingTeamId || null : undefined,
        progressPercent: progress !== item.progressPercent ? progress : undefined,
        remark: remarkDraft.trim() || undefined,
      },
      "Update saved"
    );
    if (ok) {
      setRemarkDraft("");
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const dateChanged =
      targetMode === "DATE" &&
      Boolean(targetDate) &&
      Boolean(item.currentTargetDate) &&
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
      "Schedule updated"
    );
  };

  const peopleDirty =
    ownerId !== (item.ownerId || "") ||
    secondaryOwnerId !== (item.secondaryOwnerId || "") ||
    primaryTeamId !== (item.primaryTeamId || "") ||
    secondaryTeamId !== (item.secondaryTeamId || "");

  const handleSavePeople = async () => {
    if (!peopleDirty) {
      setEditingField(null);
      return;
    }
    await runWorkflow(
      {
        itemId: item.id,
        ownerId: ownerId || null,
        secondaryOwnerId: secondaryOwnerId || null,
        primaryTeamId: primaryTeamId || null,
        secondaryTeamId: secondaryTeamId || null,
      },
      "Owner & team assignment saved"
    );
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

  const scheduleToneCell =
    scheduleSummary?.tone === "late"
      ? "bg-danger-soft/50"
      : scheduleSummary?.tone === "soon"
        ? "bg-warning-soft/50"
        : scheduleSummary?.tone === "done"
          ? "bg-success-soft/50"
          : "bg-surface";

  const scheduleToneText =
    scheduleSummary?.tone === "late"
      ? "text-danger-text"
      : scheduleSummary?.tone === "soon"
        ? "text-warning-text"
        : scheduleSummary?.tone === "done"
          ? "text-success-text"
          : "text-foreground";

  const scheduleToneBar =
    scheduleSummary?.tone === "late"
      ? "bg-danger"
      : scheduleSummary?.tone === "soon"
        ? "bg-warning"
        : scheduleSummary?.tone === "done"
          ? "bg-success"
          : "bg-primary";

  return (
    <div className="w-full min-w-0 space-y-5">
      {/* 1. Unified Hero Summary Card (matches /tasks/[taskId] TaskExecutionController) */}
      <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-xs">
        <div aria-hidden className="h-1 bg-gradient-to-r from-primary via-accent to-success" />
        <div className="space-y-4 p-4 sm:p-5">
          {/* Top navigation & workflow stage actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Tracker navigation" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <Link
                href="/meet/tracker"
                className="inline-flex items-center gap-1.5 font-medium text-accent-soft-text hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                Back to Task Tracker
              </Link>
              <span aria-hidden className="text-muted">/</span>
              <Link
                href="/meet/tracker/report"
                className="inline-flex items-center gap-1 font-medium text-muted transition-colors hover:text-foreground"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
                Detailed Report
              </Link>
            </nav>

            <div className="flex flex-wrap items-center gap-2">
              {canWork && (item.statusCode === "OPEN" || item.statusCode === "ON_HOLD") && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  leftIcon={<Play className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => handleStatusTransition("IN_PROGRESS", "Moved to In Progress")}
                  className="min-h-10 md:min-h-8"
                >
                  Start progress
                </AppButton>
              )}
              {canWork && (item.statusCode === "OPEN" || item.statusCode === "IN_PROGRESS") && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  leftIcon={<PauseCircle className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => handleStatusTransition("ON_HOLD", "Marked On Hold")}
                  className="min-h-10 md:min-h-8"
                >
                  Put on hold
                </AppButton>
              )}
              {canWork && (item.statusCode === "OPEN" || item.statusCode === "IN_PROGRESS" || item.statusCode === "ON_HOLD") && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => handleStatusTransition("COMPLETED", "Marked Completed")}
                  className="min-h-10 md:min-h-8"
                >
                  Mark completed
                </AppButton>
              )}
              {canWork && !closed && (
                <AppButton
                  type="button"
                  size="sm"
                  variant={item.statusCode === "COMPLETED" ? "primary" : "outline"}
                  disabled={busy}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => handleStatusTransition("CLOSED", "Closed record cleanly")}
                  className="min-h-10 md:min-h-8"
                >
                  Close flag
                </AppButton>
              )}
              {canWork && closed && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => handleStatusTransition("OPEN", "Reopened tracker item")}
                  className="min-h-10 md:min-h-8"
                >
                  Reopen
                </AppButton>
              )}
              {canManage && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  leftIcon={<Edit3 className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => setEditOpen(true)}
                  className="min-h-10 md:min-h-8"
                >
                  Edit details
                </AppButton>
              )}
              {canAdmin && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  title="Delete record"
                  onClick={handleDelete}
                  className="min-h-10 md:min-h-8 text-danger-text hover:bg-danger-soft"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </AppButton>
              )}
            </div>
          </div>

          {/* Hero body */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[12px] font-semibold text-accent-soft-text">
                {item.code}
              </span>
              <StatusBadge status={statusTone.label} />
              <span className="text-[12.5px] text-muted">
                {item.siteName}
                {item.wingLabel ? ` · ${item.wingLabel}` : ""}
                {item.categoryName ? ` · ${item.categoryName}` : ""}
              </span>
            </div>

            <h1 className="w-full whitespace-normal break-words text-[21px] font-bold leading-snug tracking-[-0.015em] text-heading sm:text-[26px]">
              {item.title}
            </h1>

            {item.latestRemarks && (
              <p className="text-[13.5px] leading-relaxed text-subtle">{item.latestRemarks}</p>
            )}
          </div>
        </div>

        {/* 5-Cell Fact Strip (matches TaskExecutionController factStrip) */}
        <div className="grid grid-cols-2 gap-px border-t border-border bg-border sm:grid-cols-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="flex flex-col gap-1.5 bg-surface px-4 py-3 sm:px-5">
            <span className="text-[12px] text-muted">Owner</span>
            {item.ownerName ? (
              <span className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-foreground">
                <span
                  aria-hidden
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10.5px] font-semibold text-accent-soft-text"
                >
                  {item.ownerName.substring(0, 2).toUpperCase()}
                </span>
                <span className="truncate">{item.ownerName}</span>
              </span>
            ) : (
              <span className="text-[14px] font-semibold text-muted">Unassigned</span>
            )}
          </div>

          <div className="flex flex-col gap-1.5 bg-surface px-4 py-3 sm:px-5">
            <span className="text-[12px] text-muted">Impact</span>
            <div className="flex h-6 items-center">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-semibold",
                  impactTone.pillClass
                )}
              >
                <span className="h-2 w-2 rounded-full bg-current" aria-hidden />
                {impactTone.label}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 bg-surface px-4 py-3 sm:px-5">
            <span className="text-[12px] text-muted">Target Date</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {item.targetMode === "DATE" && item.currentTargetDate ? (
                <span className={cn("text-[14px] font-semibold tabular-nums", overdue ? "text-danger-text" : "text-foreground")}>
                  {fmtShortDate(item.currentTargetDate)}
                </span>
              ) : (
                <span className="text-[14px] font-semibold text-foreground">{getTargetModeLabel(item.targetMode) || "Not set"}</span>
              )}
              {item.targetRevisionsCount > 0 && (
                <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10.5px] font-medium text-warning-text tabular-nums">
                  Rev ×{item.targetRevisionsCount}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 bg-surface px-4 py-3 sm:px-5">
            <span className="text-[12px] text-muted">Action Team</span>
            <span className={cn("truncate text-[14px] font-semibold", item.actionByLabel ? "text-foreground" : "text-muted")}>
              {item.actionByLabel || "Not set"}
            </span>
          </div>

          <div className={cn("col-span-2 flex flex-col justify-center gap-2 px-4 py-3 sm:col-span-4 sm:px-5 lg:col-span-1", scheduleToneCell)}>
            {scheduleSummary ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-muted">
                    Schedule · {scheduleSummary.total} {scheduleSummary.total === 1 ? "day" : "days"}
                  </span>
                  <span className={cn("text-[12.5px] font-bold tabular-nums", scheduleToneText)}>
                    {scheduleSummary.label}
                  </span>
                </div>
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
                  role="img"
                  aria-label={`Schedule: ${scheduleSummary.label}`}
                >
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-700", scheduleToneBar)}
                    style={{ width: `${scheduleSummary.pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11.5px] text-muted tabular-nums">
                  <span>Raised {fmtShortDate(item.raisedOn)}</span>
                  <span>Due {fmtShortDate(item.currentTargetDate)}</span>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
                <span>Completion · {item.progressPercent}%</span>
                <span className="tabular-nums">Raised {fmtShortDate(item.raisedOn)}</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Two-Column Layout matching /tasks/[taskId] */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-5">
        {/* Main Left Column */}
        <div className="min-w-0 space-y-4">
          {/* Card 1: Post an update + Collapsible Remark History */}
          <AppCard className="overflow-hidden border border-border p-0 shadow-xs">
            <form onSubmit={handlePostUpdate}>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border bg-surface px-4 py-3 sm:px-5">
                <h2 className="text-[15px] font-semibold text-heading">Post an update</h2>

                <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-4">
                  <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                    <label htmlFor="detail-update-status" className="text-[12px] text-muted">
                      Status
                    </label>
                    <select
                      id="detail-update-status"
                      name="status"
                      disabled={!canWork || busy}
                      value={pendingStatus}
                      onChange={(e) => setPendingStatus(e.target.value)}
                      className="h-11 md:h-[var(--control-h,36px)] w-full sm:w-40 rounded-md border border-border bg-surface px-3 text-[16px] md:text-[13.5px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                    >
                      {activeStatuses.map((st) => (
                        <option key={st.id} value={st.code}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                    <label htmlFor="detail-update-team" className="text-[12px] text-muted">
                      Action Team
                    </label>
                    <select
                      id="detail-update-team"
                      name="team"
                      disabled={!canManage || busy}
                      value={pendingTeamId}
                      onChange={(e) => setPendingTeamId(e.target.value)}
                      className="h-11 md:h-[var(--control-h,36px)] w-full sm:w-44 rounded-md border border-border bg-surface px-3 text-[16px] md:text-[13.5px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                    >
                      <option value="">— No team —</option>
                      {activeTeams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="space-y-4 p-4 sm:p-5">
                {pendingStatus !== item.statusCode && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning-border bg-warning-soft p-3 text-[13px] text-warning-text"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                      <span>
                        Status change to{" "}
                        <strong className="font-semibold">
                          {statuses.find((s) => s.code === pendingStatus)?.name || pendingStatus}
                        </strong>{" "}
                        isn&apos;t saved yet. Select <strong className="font-semibold">Save changes</strong>.
                      </span>
                    </div>
                    <AppButton
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => setPendingStatus(item.statusCode)}
                    >
                      Undo
                    </AppButton>
                  </div>
                )}

                {canWork && (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="detail-remark-box" className="mb-1.5 block text-[12px] font-medium text-muted">
                        Add progress remark / blocker note
                      </label>
                      <textarea
                        id="detail-remark-box"
                        name="remark"
                        rows={3}
                        value={remarkDraft}
                        onChange={(e) => setRemarkDraft(e.target.value)}
                        placeholder="Write progress update, site remark, dependency note, or closure comment..."
                        className={textareaCls}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-[200px] flex-1 items-center gap-3">
                        <label htmlFor="detail-progress-inline" className="shrink-0 text-[12px] font-medium text-muted">
                          Completion
                        </label>
                        <input
                          id="detail-progress-inline"
                          name="progressInline"
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          disabled={busy}
                          value={progress}
                          onChange={(e) => setProgress(Number(e.target.value))}
                          className="w-full max-w-[180px] accent-primary"
                        />
                        <span className="text-[12.5px] font-semibold text-foreground tabular-nums">{progress}%</span>
                      </div>

                      <AppButton
                        type="submit"
                        variant="primary"
                        size="md"
                        isLoading={busy}
                        disabled={!hasComposerChanges}
                        leftIcon={<Send className="h-3.5 w-3.5" aria-hidden />}
                        className="min-h-11 md:min-h-9"
                      >
                        Save changes
                      </AppButton>
                    </div>
                  </div>
                )}

                {/* Collapsible Remark & Status History inside sunken box */}
                <div className="overflow-hidden rounded-xl border border-border bg-sunken/40">
                  <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2.5">
                    <span className="flex items-center gap-2 text-[13px] font-semibold text-heading">
                      <MessageSquarePlus className="h-4 w-4 text-muted" aria-hidden />
                      Remark &amp; Status History
                      <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-muted tabular-nums">
                        {remarkLogs.length}
                      </span>
                    </span>
                    <AppButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsHistoryCollapsed((prev) => !prev)}
                      className="h-7 gap-1 px-2 text-[12px] text-muted"
                    >
                      {isHistoryCollapsed ? "Expand" : "Collapse"}
                      {isHistoryCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                    </AppButton>
                  </div>

                  {!isHistoryCollapsed && (
                    <div className="divide-y divide-border p-3.5">
                      {remarkLogs.length === 0 ? (
                        <p className="py-3 text-center text-[12.5px] text-muted">
                          No remarks or status transitions logged yet.
                        </p>
                      ) : (
                        remarkLogs.map((log) => (
                          <div key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                              <span className="font-semibold text-foreground">{log.actorName}</span>
                              <span className="text-muted tabular-nums">
                                {EVENT_LABELS[log.eventType] || log.eventType} · {fmtShortDate(log.eventDate)}
                              </span>
                            </div>
                            {(log.oldValue || log.newValue) && (
                              <div className="mt-1 text-[12.5px] text-subtle">
                                {log.oldValue && <span className="line-through text-muted">{log.oldValue}</span>}
                                {log.oldValue && log.newValue && " → "}
                                {log.newValue && <span className="font-medium text-foreground">{log.newValue}</span>}
                              </div>
                            )}
                            {log.note && <p className="mt-1 whitespace-pre-wrap break-words text-[12.5px] text-foreground">{log.note}</p>}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            </form>
          </AppCard>

          {/* Card 2: Unified Tabs Card (Sub-Items / Schedule & Revisions / Audit History) */}
          <AppCard className="overflow-hidden border border-border p-0 shadow-xs">
            <div className="border-b border-border bg-surface px-4 sm:px-5">
              <AppTabs
                variant="underline"
                aria-label="Record details tabs"
                value={activeTab}
                onValueChange={(v) => setActiveTab(v as typeof activeTab)}
                items={[
                  ...(item.itemKind === "RED_FLAG"
                    ? [{ id: "subitems", label: "Sub-Items", count: item.subItems.length }]
                    : []),
                  { id: "schedule", label: "Schedule & Revisions", count: item.targetRevisionsCount },
                  { id: "history", label: "Audit History", count: logs.length },
                ]}
              />
            </div>

            <div className="p-4 sm:p-5">
              {/* Sub-Items Panel */}
              {activeTab === "subitems" && item.itemKind === "RED_FLAG" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-heading">
                      <ListChecks className="h-4 w-4 text-accent-soft-text" aria-hidden />
                      {item.subItems.filter((s) => s.statusCode === "COMPLETED").length} / {item.subItems.length} completed
                    </div>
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
                      No sub-items added under this Red Flag yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-border rounded-lg border border-border">
                      {item.subItems.map((sub) => {
                        const done = sub.statusCode === "COMPLETED";
                        const subOverdue =
                          !done && Boolean(sub.currentTargetDate) && sub.currentTargetDate!.slice(0, 10) < todayIso;
                        return (
                          <div key={sub.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-[13px]">
                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
                              {canWork ? (
                                <AppButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  title={done ? "Reopen Sub-Item" : "Mark Completed"}
                                  onClick={() => handleToggleSub(sub)}
                                  className={cn("h-8 w-8 shrink-0", done ? "text-success-text" : "text-muted")}
                                >
                                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                                </AppButton>
                              ) : (
                                <span className="mt-1 font-mono text-[12px] text-muted">#{sub.seqNo}</span>
                              )}

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-[11.5px] text-muted">#{sub.seqNo}</span>
                                  {sub.wingGroup && (
                                    <span className="rounded border border-border bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-subtle">
                                      {sub.wingGroup}
                                    </span>
                                  )}
                                  <span className={cn("font-medium", done ? "line-through text-muted" : "text-foreground")}>
                                    {sub.title}
                                  </span>
                                </div>
                                {(sub.ownerName || sub.remarks) && (
                                  <div className="mt-0.5 text-[12px] text-muted">
                                    {sub.ownerName ? `Owner: ${sub.ownerName}` : ""}
                                    {sub.ownerName && sub.remarks ? " · " : ""}
                                    {sub.remarks || ""}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[12px] tabular-nums">
                              {sub.revisedDatesHistory.map((r, i) => (
                                <span key={`${r.date}-${i}`} className="line-through text-muted">
                                  {fmtShortDate(r.date)}
                                </span>
                              ))}
                              <span
                                className={cn(
                                  "font-medium",
                                  done ? "text-success-text" : subOverdue ? "text-danger-text" : "text-foreground"
                                )}
                              >
                                {fmtShortDate(sub.currentTargetDate)}
                              </span>
                              {canWork && (
                                <AppButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => setSubModal({ open: true, sub })}
                                  title="Edit Sub-Item"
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
                </div>
              )}

              {/* Schedule & Target Revisions Panel */}
              {activeTab === "schedule" && (
                <form onSubmit={handleSaveSchedule} className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                        {activeTargetModes.map((tm) => (
                          <option key={tm.id} value={tm.code}>
                            {tm.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="detail-target-date" className="mb-1 block text-[12px] font-medium text-muted">
                        Current Target Date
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

                  {item.revisedDates.length > 0 && (
                    <div className="rounded-lg border border-border bg-sunken/40 p-3 text-[12.5px]">
                      <div className="mb-1 font-medium text-heading">Prior Superseded Target Dates</div>
                      <div className="flex flex-wrap gap-2">
                        {item.revisedDates.map((d, idx) => (
                          <span key={`${d}-${idx}`} className="rounded border border-border bg-surface px-2 py-0.5 line-through text-muted tabular-nums">
                            {fmtShortDate(d)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {canWork && (
                    <div className="flex justify-end">
                      <AppButton type="submit" variant="primary" size="md" isLoading={busy} className="min-h-11 md:min-h-9">
                        Save Schedule Revision
                      </AppButton>
                    </div>
                  )}
                </form>
              )}

              {/* Complete Audit Timeline Panel */}
              {activeTab === "history" && (
                <div>
                  {logs.length === 0 ? (
                    <p className="py-6 text-center text-[13px] text-muted">No audit history entries logged yet.</p>
                  ) : (
                    <ol className="space-y-2.5 border-l-2 border-border pl-4">
                      {logs.map((log) => (
                        <li key={log.id} className="rounded-lg border border-border bg-sunken/30 p-3 text-[12.5px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1 font-semibold text-heading">
                                <History className="h-3.5 w-3.5 text-muted" aria-hidden />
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
                </div>
              )}
            </div>
          </AppCard>
        </div>

        {/* Sticky Right Sidebar (exact TaskExecutionController "People" + Metadata style) */}
        <aside aria-label="Tracker people and SLA" className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4">
          <section aria-label="People" className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">People</h3>
              {canManage && editingField && (
                <AppButton type="button" variant="ghost" size="sm" onClick={() => setEditingField(null)} className="h-6 px-2 text-[11.5px]">
                  Done
                </AppButton>
              )}
            </div>

            <div className="divide-y divide-border">
              {/* Primary Owner */}
              <div className="space-y-1.5 py-2.5">
                <div className="flex min-h-[28px] items-center justify-between gap-2">
                  <span className="text-[12.5px] text-muted">Primary owner</span>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13.5px] font-medium text-foreground">
                      {users.find((u) => u.id === ownerId)?.fullName || <span className="text-muted">Unassigned</span>}
                    </span>
                    {canManage && (
                      <AppButton
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={() => setEditingField((f) => (f === "owner" ? null : "owner"))}
                        className="text-[12.5px]"
                      >
                        Edit
                      </AppButton>
                    )}
                  </div>
                </div>
                {editingField === "owner" && canManage && (
                  <select
                    aria-label="Primary owner"
                    disabled={busy}
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                    className={fieldCls}
                  >
                    <option value="">— Unassigned —</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>{u.fullName}</option>
                    ))}
                  </select>
                )}
              </div>

              {/* Secondary Owner */}
              <div className="space-y-1.5 py-2.5">
                <div className="flex min-h-[28px] items-center justify-between gap-2">
                  <span className="text-[12.5px] text-muted">Co-owner</span>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13.5px] font-medium text-foreground">
                      {users.find((u) => u.id === secondaryOwnerId)?.fullName || <span className="text-muted">None</span>}
                    </span>
                    {canManage && (
                      <AppButton
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={() => setEditingField((f) => (f === "coowner" ? null : "coowner"))}
                        className="text-[12.5px]"
                      >
                        Edit
                      </AppButton>
                    )}
                  </div>
                </div>
                {editingField === "coowner" && canManage && (
                  <select
                    aria-label="Co-owner"
                    disabled={busy}
                    value={secondaryOwnerId}
                    onChange={(e) => setSecondaryOwnerId(e.target.value)}
                    className={fieldCls}
                  >
                    <option value="">— None —</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>{u.fullName}</option>
                    ))}
                  </select>
                )}
              </div>

              {/* Primary Action Team */}
              <div className="space-y-1.5 py-2.5">
                <div className="flex min-h-[28px] items-center justify-between gap-2">
                  <span className="text-[12.5px] text-muted">Primary team</span>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13.5px] font-medium text-foreground">
                      {teams.find((t) => t.id === primaryTeamId)?.name || <span className="text-muted">Unassigned</span>}
                    </span>
                    {canManage && (
                      <AppButton
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={() => setEditingField((f) => (f === "team" ? null : "team"))}
                        className="text-[12.5px]"
                      >
                        Edit
                      </AppButton>
                    )}
                  </div>
                </div>
                {editingField === "team" && canManage && (
                  <select
                    aria-label="Primary team"
                    disabled={busy}
                    value={primaryTeamId}
                    onChange={(e) => setPrimaryTeamId(e.target.value)}
                    className={fieldCls}
                  >
                    <option value="">— Unassigned —</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                )}
              </div>

              {/* Secondary Action Team */}
              <div className="space-y-1.5 py-2.5">
                <div className="flex min-h-[28px] items-center justify-between gap-2">
                  <span className="text-[12.5px] text-muted">Secondary team</span>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13.5px] font-medium text-foreground">
                      {teams.find((t) => t.id === secondaryTeamId)?.name || <span className="text-muted">None</span>}
                    </span>
                    {canManage && (
                      <AppButton
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={() => setEditingField((f) => (f === "secteam" ? null : "secteam"))}
                        className="text-[12.5px]"
                      >
                        Edit
                      </AppButton>
                    )}
                  </div>
                </div>
                {editingField === "secteam" && canManage && (
                  <select
                    aria-label="Secondary team"
                    disabled={busy}
                    value={secondaryTeamId}
                    onChange={(e) => setSecondaryTeamId(e.target.value)}
                    className={fieldCls}
                  >
                    <option value="">— None —</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex min-h-[42px] items-center justify-between gap-2 py-2 text-[12.5px]">
                <span className="text-muted">Site head</span>
                <span className="truncate font-medium text-foreground">{siteInfo?.siteHeadName || "Unassigned"}</span>
              </div>

              <div className="flex min-h-[42px] items-center justify-between gap-2 py-2 text-[12.5px]">
                <span className="text-muted">Coordinator</span>
                <span className="truncate font-medium text-foreground">{siteInfo?.coordinatorName || "Unassigned"}</span>
              </div>
            </div>

            {canManage && peopleDirty && (
              <div className="mt-2 flex items-center gap-2 border-t border-border pt-3">
                <AppButton type="button" size="sm" variant="primary" isLoading={busy} onClick={handleSavePeople} className="flex-1">
                  Save assignment
                </AppButton>
                <AppButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setOwnerId(item.ownerId || "");
                    setSecondaryOwnerId(item.secondaryOwnerId || "");
                    setPrimaryTeamId(item.primaryTeamId || "");
                    setSecondaryTeamId(item.secondaryTeamId || "");
                    setEditingField(null);
                  }}
                >
                  Undo
                </AppButton>
              </div>
            )}
          </section>

          {/* Details & SLA Context Card */}
          <section aria-label="Record details" className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
            <h3 className="mb-1 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">
              Details &amp; SLA
            </h3>
            <div className="divide-y divide-border text-[12.5px]">
              <div className="flex min-h-[40px] items-center justify-between gap-2 py-2">
                <span className="text-muted">Site / Track</span>
                <span className="truncate font-medium text-foreground">{item.siteName}</span>
              </div>
              <div className="flex min-h-[40px] items-center justify-between gap-2 py-2">
                <span className="text-muted">Category</span>
                <span className="truncate font-medium text-foreground">{item.categoryName || "General"}</span>
              </div>
              <div className="flex min-h-[40px] items-center justify-between gap-2 py-2">
                <span className="text-muted">Raised on</span>
                <span className="font-medium text-foreground tabular-nums">{fmtShortDate(item.raisedOn)}</span>
              </div>
              {item.remarksAsOf && (
                <div className="flex min-h-[40px] items-center justify-between gap-2 py-2">
                  <span className="text-muted">Remarks as of</span>
                  <span className="font-medium text-foreground tabular-nums">{fmtShortDate(item.remarksAsOf)}</span>
                </div>
              )}
              {impactRule && (
                <div className="py-2.5">
                  <div className="flex items-center gap-1.5 font-medium text-heading">
                    <ShieldAlert className="h-3.5 w-3.5 text-muted" aria-hidden />
                    SLA Rule ({impactRule.name})
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-muted tabular-nums">
                    Remind {impactRule.remindBeforeDays}d before · Escalate +{impactRule.escalateAfterDays}d overdue · L{item.escalationLevel}
                  </div>
                </div>
              )}
            </div>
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
        targetModes={targetModes}
        itemKinds={itemKinds}
        users={users}
        onSaved={reloadDetail}
      />

      <TrackerSubItemEditorDialog
        open={subModal.open}
        onOpenChange={(open) => setSubModal((prev) => ({ ...prev, open }))}
        parentItem={item}
        editingSub={subModal.sub}
        sites={sites}
        teams={teams}
        statuses={statuses}
        users={users}
        onSaved={reloadDetail}
      />
    </div>
  );
}
