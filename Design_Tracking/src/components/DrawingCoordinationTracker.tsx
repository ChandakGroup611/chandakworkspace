"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  History,
  Kanban,
  Layers,
  List,
  MessageSquareWarning,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
  Users,
} from "lucide-react";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";
import { MetricStrip, type MetricItem } from "@/components/ui/MetricStrip";
import { AppButton } from "@/components/ui/AppButton";
import { toast } from "react-toastify";
import {
  assignCoordinationTeamsAction,
  confirmDrawingReceivedAction,
  fetchDrawingCoordinationDetailAction,
  fetchDrawingCoordinationTrackersAction,
  recordReceiverDrawingViewedAction,
  retryDrawingTaskSyncAction,
  submitCoordinationReviewOutcomeAction,
  transferDesignTaskDepartmentAction,
  updateCoordinationScheduleAction,
  updateDesignTaskTrackingStatusAction,
  type DrawingAuditTimelineRow,
  type DrawingTrackerRow,
} from "@/lib/actions/drawing-coordination";
import { submitDrawingRevisionAction } from "@/lib/actions/dmac-drawings";
import {
  fetchAllCoordinationMastersAction,
  type AllCoordinationMasters,
} from "@/lib/actions/drawing-coordination-masters";
import type { UnifiedDesignAuditItem } from "@/lib/design/field-audit";
import { STATUS_ALIAS, canonicalStatus, statusLabel } from "../utils/coordinationStatus";

const fmtDate = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      })
    : "—";

const SLA_BADGE: Record<string, string> = {
  WITHIN_SLA: "bg-success-soft text-success-text border-success-border",
  DUE_SOON: "bg-warning-soft text-warning-text border-warning-border",
  OVERDUE: "bg-warning-soft text-warning-text border-warning-border",
  SLA_BREACHED: "bg-danger-soft text-danger-text border-danger-border",
  RESOLVED: "bg-sunken text-muted-foreground border-border",
};

const STAGE_BADGE: Record<string, string> = {
  AWAITING_APPROVAL: "bg-warning-soft text-warning-text border-warning-border",
  REVISED_DRAWING_SUBMITTED: "bg-info-soft text-info-text border-info-border",
  AWAITING_DRAWING_RECEIPT: "bg-accent-soft text-primary border-primary/30",
  AWAITING_RE_RECEIPT: "bg-accent-soft text-primary border-primary/30",
  DRAWING_RECEIVED: "bg-info-soft text-info-text border-info-border",
  DESIGN_RECEIVED: "bg-info-soft text-info-text border-info-border",
  UNDER_REVIEW: "bg-info-soft text-info-text border-info-border",
  REVISION_IN_PROGRESS: "bg-warning-soft text-warning-text border-warning-border",
  AWAITING_FINAL_ACCEPTANCE: "bg-info-soft text-info-text border-info-border",
  QUERY_RAISED: "bg-warning-soft text-warning-text border-warning-border",
  RETURNED_FOR_REVISION: "bg-danger-soft text-danger-text border-danger-border",
  DESIGN_ACCEPTED: "bg-success-soft text-success-text border-success-border",
  DRAWING_COORDINATION_COMPLETED: "bg-success-soft text-success-text border-success-border",
  CLOSED: "bg-sunken text-muted-foreground border-border",
};

type ScopeTab =
  | "ALL"
  | "MY_DEPT"
  | "MY_TEAM"
  | "APPROVAL"
  | "RECEIPT"
  | "QUERY"
  | "ACCEPTED";

type CenterTab = "AUDIT" | "PREVIEW" | "QUERY_REVISION" | "SCHEDULE";

export const DrawingCoordinationTracker: React.FC = () => {
  const [trackers, setTrackers] = useState<DrawingTrackerRow[]>([]);
  const [departments, setDepartments] = useState<{ id: string; code: string; name: string }[]>([]);
  const [teamCandidates, setTeamCandidates] = useState<
    { id: string; fullName: string; email: string; designDepartmentId: string | null; designDepartmentName: string | null }[]
  >([]);
  const [currentUser, setCurrentUser] = useState<{
    id: string;
    fullName: string;
    designDepartmentId: string | null;
    designDepartmentName: string | null;
    isAdmin: boolean;
    canTransfer: boolean;
    canAccept: boolean;
  } | null>(null);
  const [masters, setMasters] = useState<AllCoordinationMasters | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Task-style List / Board view & Scope filters
  const [viewMode, setViewMode] = useState<"LIST" | "BOARD">("LIST");
  const [scopeTab, setScopeTab] = useState<ScopeTab>("ALL");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [slaFilter, setSlaFilter] = useState("ALL");

  // Selected Design Task Detail Workspace
  const [selected, setSelected] = useState<DrawingTrackerRow | null>(null);
  const [centerTab, setCenterTab] = useState<CenterTab>("AUDIT");
  const [auditFilter, setAuditFilter] = useState<"ALL" | "FIELD" | "SENDER_SCOPE" | "RECEIVER_SCOPE" | "TEAM_DEPT" | "REVISIONS">("ALL");
  const [, setLegacyAuditLogs] = useState<DrawingAuditTimelineRow[]>([]);
  const [fieldAuditLogs, setFieldAuditLogs] = useState<UnifiedDesignAuditItem[]>([]);
  const [revisions, setRevisions] = useState<
    {
      id: string;
      revNo: number;
      submittedByName: string | null;
      submittedAt: string;
      changeSummary: string | null;
      isSuperseded: boolean;
      isGfc: boolean;
      files: { id: string; fileRole: string; fileName: string; fileSizeBytes: number; mimeType: string }[];
    }[]
  >([]);
  const [openComments, setOpenComments] = useState<
    { id: string; revisionId: string; commentNumber: number; category: string; severity: string; commentText: string; authorEmail: string | null; createdAt: string }[]
  >([]);
  const [generations, setGenerations] = useState<
    { generationNo: number; taskId: string; scheduledFor: string | null; revNo: number; createdAt: string }[]
  >([]);
  const [busy, setBusy] = useState(false);

  // Action & Transfer form state
  const [remarks, setRemarks] = useState("");
  const [outcomeCode, setOutcomeCode] = useState("QUERY_RAISED");
  const [receivingDeptId, setReceivingDeptId] = useState("");
  const [transferScopeNote, setTransferScopeNote] = useState("");
  const [editingTeams, setEditingTeams] = useState<"NONE" | "SENDER" | "RECEIVER" | "TRANSFER">("NONE");
  const [draftSenderTeam, setDraftSenderTeam] = useState<string[]>([]);
  const [draftReceiverTeam, setDraftReceiverTeam] = useState<string[]>([]);
  const [draftReceiverLead, setDraftReceiverLead] = useState<string>("");
  const [nextCheckCode, setNextCheckCode] = useState("WEEKLY");
  const [nextCheckCustomDate, setNextCheckCustomDate] = useState("");
  const [nextCreationCode, setNextCreationCode] = useState("MONTHLY");
  const [nextCreationCustomDate, setNextCreationCustomDate] = useState("");

  // Revised drawing upload state
  const [revFile, setRevFile] = useState<File | null>(null);
  const [revCadFile, setRevCadFile] = useState<File | null>(null);
  const [revSummary, setRevSummary] = useState("");
  const [commentReplies, setCommentReplies] = useState<Record<string, string>>({});

  const autoViewedRef = useRef<Set<string>>(new Set());

  const load = useCallback(async (): Promise<DrawingTrackerRow[] | null> => {
    setLoading(true);
    setError("");
    const [trRes, mRes] = await Promise.all([
      fetchDrawingCoordinationTrackersAction(),
      fetchAllCoordinationMastersAction(false),
    ]);
    setLoading(false);
    if (!trRes.success) {
      setError(trRes.error || "Could not load Design Tasks & Drawing Tracker.");
      return null;
    }
    const list = trRes.trackers || [];
    setTrackers(list);
    setDepartments(trRes.departments || []);
    setTeamCandidates(trRes.teamCandidates || []);
    setCurrentUser(trRes.currentUser || null);
    if (mRes.success && mRes.data) {
      setMasters(mRes.data);
    }
    if (selected) {
      const updated = list.find((x) => x.id === selected.id) || null;
      setSelected(updated);
    } else if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search);
      const qDrawing = qs.get("drawing");
      const qTask = qs.get("task");
      const deepMatch = list.find(
        (x) => (qDrawing && x.drawingId === qDrawing) || (qTask && (x.id === qTask || x.activeTaskId === qTask))
      );
      if (deepMatch) {
        setSelected(deepMatch);
        setReceivingDeptId(deepMatch.receivingDepartmentId || "");
        setTransferScopeNote(deepMatch.transferScopeNote || "");
        setDraftSenderTeam(deepMatch.senderTeamIds || []);
        setDraftReceiverTeam(deepMatch.receiverTeamIds || []);
        setDraftReceiverLead(deepMatch.currentResponsibleUserId || deepMatch.receiverTeamIds?.[0] || "");
        void fetchDrawingCoordinationDetailAction(deepMatch.id).then((det) => {
          if (det.success) {
            setLegacyAuditLogs(det.auditLogs || []);
            setFieldAuditLogs(det.fieldAuditLogs || []);
            setRevisions(det.revisions || []);
            setOpenComments(det.openComments || []);
            setGenerations(det.generations || []);
          }
        });
      }
    }
    return list;
  }, [selected?.id]);

  useEffect(() => {
    void load();
  }, []);

  const triggerReceiverViewReceipt = useCallback(
    async (t: DrawingTrackerRow) => {
      const viewKey = `${t.id}:R${t.currentRevNo}`;
      if (
        t.isClosed ||
        (t.coordinationStatusCode !== "AWAITING_DRAWING_RECEIPT" && t.coordinationStatusCode !== "AWAITING_RE_RECEIPT") ||
        autoViewedRef.current.has(viewKey)
      ) {
        return;
      }
      autoViewedRef.current.add(viewKey);
      const vr = await recordReceiverDrawingViewedAction({ drawingId: t.drawingId, trackerId: t.id });
      if (vr.success && vr.autoMarkedReceived) {
        toast.info(`Drawing ${t.drawingNumber} viewed by Receiver — status changed to Drawing Received.`);
        const fresh = await load();
        const freshRow = fresh?.find((x) => x.id === t.id);
        if (freshRow) {
          setSelected(freshRow);
          const refreshedDet = await fetchDrawingCoordinationDetailAction(t.id);
          if (refreshedDet.success) setFieldAuditLogs(refreshedDet.fieldAuditLogs || []);
        }
      }
    },
    [load]
  );

  const loadDetail = useCallback(async (t: DrawingTrackerRow, openTab?: CenterTab) => {
    setSelected(t);
    if (openTab) setCenterTab(openTab);
    setReceivingDeptId(t.receivingDepartmentId || "");
    setTransferScopeNote(t.transferScopeNote || "");
    setDraftSenderTeam(t.senderTeamIds || []);
    setDraftReceiverTeam(t.receiverTeamIds || []);
    setDraftReceiverLead(t.currentResponsibleUserId || t.receiverTeamIds?.[0] || "");
    setNextCheckCode(t.nextCheckIntervalCode || "WEEKLY");
    setNextCreationCode(t.nextCreationIntervalCode || "MONTHLY");
    setRemarks("");
    setEditingTeams("NONE");
    setRevFile(null);
    setRevCadFile(null);
    setRevSummary("");
    setCommentReplies({});

    const res = await fetchDrawingCoordinationDetailAction(t.id);
    if (res.success) {
      setLegacyAuditLogs(res.auditLogs || []);
      setFieldAuditLogs(res.fieldAuditLogs || []);
      setRevisions(res.revisions || []);
      setOpenComments(res.openComments || []);
      setGenerations(res.generations || []);
    }

    // Only auto-mark Drawing Received when explicitly opening Preview / View Inline
    if (openTab === "PREVIEW") {
      await triggerReceiverViewReceipt(t);
    }
  }, [triggerReceiverViewReceipt]);

  const metrics: MetricItem[] = useMemo(() => {
    const myDeptId = currentUser?.designDepartmentId;
    const isAccept = (c: string) => c === "DESIGN_ACCEPTED" || c === "DRAWING_COORDINATION_COMPLETED" || c === "CLOSED";
    return [
      { id: "ALL", label: "All Design Tasks", value: trackers.length, tone: "neutral", active: scopeTab === "ALL", onClick: () => setScopeTab("ALL") },
      {
        id: "MY_DEPT",
        label: "My Dept Scope",
        value: myDeptId ? trackers.filter((t) => !t.isClosed && t.receivingDepartmentId === myDeptId).length : 0,
        tone: "accent",
        active: scopeTab === "MY_DEPT",
        onClick: () => setScopeTab("MY_DEPT"),
      },
      {
        id: "APPROVAL",
        label: "Pending Approval",
        value: trackers.filter((t) => !t.isClosed && (t.coordinationStatusCode === "AWAITING_APPROVAL" || t.coordinationStatusCode === "REVISED_DRAWING_SUBMITTED")).length,
        tone: "warning",
        active: scopeTab === "APPROVAL",
        onClick: () => setScopeTab("APPROVAL"),
      },
      {
        id: "RECEIPT",
        label: "Awaiting Receipt",
        value: trackers.filter((t) => !t.isClosed && (t.coordinationStatusCode === "AWAITING_DRAWING_RECEIPT" || t.coordinationStatusCode === "AWAITING_RE_RECEIPT")).length,
        tone: "info",
        active: scopeTab === "RECEIPT",
        onClick: () => setScopeTab("RECEIPT"),
      },
      {
        id: "QUERY",
        label: "Query / Returned",
        value: trackers.filter((t) => !t.isClosed && (t.coordinationStatusCode === "RETURNED_FOR_REVISION" || t.coordinationStatusCode === "QUERY_RAISED")).length,
        tone: "danger",
        active: scopeTab === "QUERY",
        onClick: () => setScopeTab("QUERY"),
      },
      {
        id: "ACCEPTED",
        label: "Accepted",
        value: trackers.filter((t) => t.isClosed || isAccept(t.coordinationStatusCode)).length,
        tone: "success",
        active: scopeTab === "ACCEPTED",
        onClick: () => setScopeTab("ACCEPTED"),
      },
    ];
  }, [trackers, currentUser?.designDepartmentId, scopeTab]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const myId = currentUser?.id;
    const myDeptId = currentUser?.designDepartmentId;
    return trackers.filter((t) => {
      if (scopeTab === "MY_DEPT") {
        if (!myDeptId || t.receivingDepartmentId !== myDeptId) return false;
      } else if (scopeTab === "MY_TEAM") {
        const inTeam =
          myId &&
          (t.designOwnerId === myId ||
            t.currentResponsibleUserId === myId ||
            t.senderTeamIds.includes(myId) ||
            t.receiverTeamIds.includes(myId));
        if (!inTeam) return false;
      } else if (scopeTab === "APPROVAL") {
        if (t.coordinationStatusCode !== "AWAITING_APPROVAL" && t.coordinationStatusCode !== "REVISED_DRAWING_SUBMITTED") return false;
      } else if (scopeTab === "RECEIPT") {
        if (t.coordinationStatusCode !== "AWAITING_DRAWING_RECEIPT" && t.coordinationStatusCode !== "AWAITING_RE_RECEIPT") return false;
      } else if (scopeTab === "QUERY") {
        if (t.coordinationStatusCode !== "RETURNED_FOR_REVISION" && t.coordinationStatusCode !== "QUERY_RAISED") return false;
      } else if (scopeTab === "ACCEPTED") {
        if (!t.isClosed && t.coordinationStatusCode !== "DESIGN_ACCEPTED" && t.coordinationStatusCode !== "DRAWING_COORDINATION_COMPLETED") return false;
      }

      if (statusFilter !== "ALL" && canonicalStatus(t.coordinationStatusCode) !== canonicalStatus(statusFilter)) return false;
      if (deptFilter !== "ALL" && t.receivingDepartmentId !== deptFilter) return false;
      if (slaFilter !== "ALL" && t.slaStatusCode !== slaFilter) return false;
      if (
        q &&
        !t.drawingNumber.toLowerCase().includes(q) &&
        !(t.taskCode || "").toLowerCase().includes(q) &&
        !(t.referenceNumber || "").toLowerCase().includes(q) &&
        !t.drawingTitle.toLowerCase().includes(q) &&
        !t.projectName.toLowerCase().includes(q) &&
        !(t.receivingDepartmentName || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [trackers, scopeTab, statusFilter, deptFilter, slaFilter, query, currentUser?.id, currentUser?.designDepartmentId]);

  const runAction = async (fn: () => Promise<{ success: boolean; error?: string }>, okMsg: string) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (!res.success) return toast.error(res.error || "Action failed.");
    toast.success(okMsg);
    setRemarks("");
    setEditingTeams("NONE");
    const selectedId = selected?.id;
    const freshList = await load();
    if (selectedId) {
      const freshSelected = freshList?.find((x) => x.id === selectedId) || selected;
      if (freshSelected) await loadDetail(freshSelected);
    }
  };

  // Filtered audit stream
  const displayedAuditLogs = useMemo(() => {
    if (auditFilter === "ALL") return fieldAuditLogs;
    if (auditFilter === "FIELD") return fieldAuditLogs.filter((a) => a.source === "FIELD_AUDIT");
    if (auditFilter === "SENDER_SCOPE") {
      return fieldAuditLogs.filter(
        (a) => Boolean(selected?.senderDepartmentName) && a.actorDepartmentName === selected?.senderDepartmentName
      );
    }
    if (auditFilter === "RECEIVER_SCOPE") {
      return fieldAuditLogs.filter(
        (a) => Boolean(selected?.receivingDepartmentName) && a.actorDepartmentName === selected?.receivingDepartmentName
      );
    }
    if (auditFilter === "TEAM_DEPT") {
      return fieldAuditLogs.filter((a) =>
        ["TEAM", "DEPARTMENT", "APPROVAL"].includes(a.entityType) ||
        a.action.includes("TEAM") ||
        a.action.includes("DEPARTMENT") ||
        a.action.includes("APPROVED")
      );
    }
    return fieldAuditLogs.filter((a) => a.entityType === "REVISION" || a.action.includes("REVISION") || a.action.includes("QUERY") || a.action.includes("RETURNED"));
  }, [fieldAuditLogs, auditFilter, selected?.senderDepartmentName, selected?.receivingDepartmentName]);

  if (selected) {
    const sc = selected.coordinationStatusCode;
    const isDesignTaskActive = !["PENDING_UPLOAD", "AWAITING_APPROVAL", "AWAITING_DRAWING_RECEIPT", "AWAITING_RE_RECEIPT"].includes(sc);
    const canConfirmReceipt = !selected.isClosed && (sc === "AWAITING_DRAWING_RECEIPT" || sc === "AWAITING_RE_RECEIPT");
    const canReceiverAct =
      !selected.isClosed &&
      ["DRAWING_RECEIVED", "DESIGN_RECEIVED", "UNDER_REVIEW", "QUERY_RAISED", "REVISION_IN_PROGRESS", "REVISED_DRAWING_SUBMITTED", "AWAITING_FINAL_ACCEPTANCE"].includes(sc);
    const canSenderRevise =
      !selected.isClosed &&
      ["RETURNED_FOR_REVISION", "QUERY_RAISED", "DRAWING_RECEIVED", "DESIGN_RECEIVED", "UNDER_REVIEW", "REVISION_IN_PROGRESS", "AWAITING_FINAL_ACCEPTANCE"].includes(sc);
    const isPendingApproval = !selected.isClosed && (sc === "AWAITING_APPROVAL" || sc === "REVISED_DRAWING_SUBMITTED");
    const effectiveStatusCode = sc === "DRAWING_RECEIVED" ? "DESIGN_RECEIVED" : sc;
    const masterTaskStatuses = (masters?.statuses || []).filter(
      (s) => s.isActive && !["PENDING_UPLOAD", "AWAITING_APPROVAL", "DRAWING_RECEIVED"].includes(s.code)
    );
    const canEditReceiverTeam =
      !selected.isClosed &&
      Boolean(
        currentUser?.isAdmin ||
          (currentUser?.designDepartmentId && selected.receivingDepartmentId === currentUser.designDepartmentId) ||
          selected.receiverTeamIds.includes(currentUser?.id || "")
      );
    const canEditSenderTeam =
      !selected.isClosed &&
      Boolean(
        currentUser?.isAdmin ||
          selected.designOwnerId === currentUser?.id ||
          selected.senderTeamIds.includes(currentUser?.id || "") ||
          (currentUser?.designDepartmentId && selected.senderDepartmentId === currentUser.designDepartmentId)
      );
    const activeRevision = revisions.find((r) => !r.isSuperseded) || revisions[0];
    const activePreviewFile =
      activeRevision?.files.find((f) => f.fileRole === "PRIMARY_PDF") || activeRevision?.files[0] || null;
    const isImgPreview =
      Boolean(activePreviewFile) &&
      (/\.(png|jpe?g|webp|gif)$/i.test(activePreviewFile!.fileName) || activePreviewFile!.mimeType.startsWith("image/"));

    const deptUsersForReceiver = teamCandidates.filter(
      (u) => !selected.receivingDepartmentId || !u.designDepartmentId || u.designDepartmentId === selected.receivingDepartmentId
    );
    const transferTargetUsers = teamCandidates.filter(
      (u) => !receivingDeptId || !u.designDepartmentId || u.designDepartmentId === receivingDeptId
    );

    return (
      <div className="space-y-4 text-xs">
        {/* Task-Style Top Accent Header + Status Pipeline Actions */}
        <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-xs">
          <div className="h-1 w-full bg-gradient-to-r from-primary via-info to-success" />
          <div className="p-4 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-border bg-background hover:bg-sunken text-foreground font-semibold cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Design Tasks</span>
                </button>
                {selected.taskCode && (
                  <span className="px-2 py-0.5 rounded bg-sunken border border-border font-mono font-semibold text-foreground">
                    {selected.taskCode}
                  </span>
                )}
                <span className="font-mono font-semibold text-sm text-foreground">{selected.drawingNumber}</span>
                <span className="px-2 py-0.5 rounded bg-accent-soft text-primary font-mono font-semibold">
                  Latest: R{selected.currentRevNo}
                </span>
                {selected.currentRevNo > 0 && (
                  <span className="px-2 py-0.5 rounded bg-sunken border border-border text-[11px] font-medium text-muted-foreground">
                    Revised {selected.currentRevNo}×
                  </span>
                )}
                <span className={`px-2.5 py-0.5 rounded-full border font-semibold ${STAGE_BADGE[sc] || "bg-sunken border-border"}`}>
                  {statusLabel(sc, selected.coordinationStatusName)}
                </span>
                <span className={`px-2 py-0.5 rounded-full border font-semibold ${SLA_BADGE[selected.slaStatusCode] || SLA_BADGE.WITHIN_SLA}`}>
                  {selected.slaStatusName}
                </span>
              </div>
              <h2 className="text-sm font-semibold text-foreground break-words">
                {selected.drawingTitle}
              </h2>
              <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
                <span>{selected.projectName}</span>
                {selected.buildingName && <span>&bull; {selected.buildingName}</span>}
                <span>&bull; {selected.disciplineName}</span>
                {selected.referenceNumber && <span>&bull; Ref: {selected.referenceNumber}</span>}
                {selected.autoReceivedOnViewAt && (
                  <span className="text-success-text font-medium">
                    &bull; Auto-Received on View ({fmtDate(selected.autoReceivedOnViewAt)})
                  </span>
                )}
              </div>
            </div>

            {/* Stage Pipeline Primary Action Controls (max 1 primary + 1 secondary link) */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href={`/design/drawings?id=${selected.drawingId}`}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
                title="Open this drawing in Design Register"
              >
                <Layers className="h-3.5 w-3.5 text-primary" />
                <span>Drawing Register</span>
              </Link>
              {isPendingApproval ? (
                <Link
                  href="/design/approvals"
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-warning text-white font-semibold hover:opacity-90"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Go to Approval Queue</span>
                </Link>
              ) : canConfirmReceipt ? (
                <AppButton
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () => confirmDrawingReceivedAction({ trackerId: selected.id, revNo: selected.currentRevNo, remarks }),
                      "Drawing marked received."
                    )
                  }
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                  Mark drawing received
                </AppButton>
              ) : sc === "RETURNED_FOR_REVISION" || sc === "QUERY_RAISED" ? (
                <AppButton
                  size="sm"
                  disabled={busy}
                  onClick={() => setCenterTab("QUERY_REVISION")}
                >
                  <Upload className="h-3.5 w-3.5 mr-1" />
                  Upload Revised (R{selected.currentRevNo + 1})
                </AppButton>
              ) : canReceiverAct ? (
                <AppButton
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () =>
                        submitCoordinationReviewOutcomeAction({
                          trackerId: selected.id,
                          outcomeCode: "ACCEPT",
                          revNo: selected.currentRevNo,
                          remarks: remarks || "Drawing accepted by the receiving department",
                        }),
                      "Drawing accepted and coordination completed."
                    )
                  }
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                  Accept &amp; Complete
                </AppButton>
              ) : null}
            </div>
          </div>

          {/* Workspace-Task-style Fact Strip */}
          <div className="grid grid-cols-2 gap-px border-t border-border bg-border sm:grid-cols-4 [&>div]:min-w-0">
            <div className="flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-[11px] text-muted-foreground">Responsible Dept</span>
              <span className="text-xs font-semibold text-foreground truncate">
                {selected.currentResponsibleDepartmentName || selected.receivingDepartmentName || selected.senderDepartmentName || "—"}
              </span>
            </div>
            <div className="flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-[11px] text-muted-foreground">Tracking Status</span>
              {isDesignTaskActive && !selected.isClosed && masterTaskStatuses.length > 0 ? (
                <select
                  aria-label="Tracking Status"
                  disabled={busy}
                  value={effectiveStatusCode}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    if (!nextCode || nextCode === sc) return;
                    const label = statusLabel(nextCode, masterTaskStatuses.find((s) => s.code === nextCode)?.name);
                    void runAction(
                      () => updateDesignTaskTrackingStatusAction({ trackerId: selected.id, statusCode: nextCode }),
                      `Tracking status updated to ${label}.`
                    );
                  }}
                  className="-ml-1 h-7 w-full cursor-pointer rounded-md border border-transparent bg-transparent px-1 text-xs font-semibold text-foreground outline-none hover:border-border focus:border-primary"
                >
                  {!masterTaskStatuses.some((s) => s.code === effectiveStatusCode) && (
                    <option value={effectiveStatusCode}>{statusLabel(sc, selected.coordinationStatusName)}</option>
                  )}
                  {masterTaskStatuses
                    .filter((s) => !(s.code === "DRAWING_COORDINATION_COMPLETED" && masterTaskStatuses.some((x) => x.code === "DESIGN_ACCEPTED")))
                    .map((s) => (
                      <option key={s.id} value={s.code}>
                        {statusLabel(s.code, s.name)}
                      </option>
                    ))}
                </select>
              ) : (
                <span className="text-xs font-semibold text-foreground truncate">
                  {statusLabel(sc, selected.coordinationStatusName)}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-[11px] text-muted-foreground">Latest Sheet</span>
              <span className="text-xs font-semibold text-foreground truncate">
                R{selected.currentRevNo} ({selected.currentRevNo === 0 ? "Initial" : `Revised ${selected.currentRevNo}×`})
              </span>
            </div>
            <div className="flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-[11px] text-muted-foreground">Next Action</span>
              <span className="text-xs font-semibold text-primary truncate" title={selected.pendingAction || "Completed"}>
                {selected.pendingAction || "Completed"}
              </span>
            </div>
          </div>
        </div>

        {selected.taskSyncStatus === "FAILED" && (
          <div className="p-3 rounded-lg border border-danger-border bg-danger-soft text-danger-text flex flex-wrap items-center justify-between gap-2">
            <span>Linked Task sync failed: {selected.taskSyncError || "Unknown error"}</span>
            <AppButton
              size="sm"
              disabled={busy}
              onClick={() => runAction(() => retryDrawingTaskSyncAction(selected.id), "Task synced successfully.")}
            >
              Retry Task Sync
            </AppButton>
          </div>
        )}

        {/* 12-Column Task Workspace Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Center Stage (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            {/* Attached Drawing Bar (View & Download right up top) */}
            {activePreviewFile && (
              <div className="bg-surface border border-border rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground truncate flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-accent-soft text-primary text-[10px] font-semibold shrink-0">
                        Latest Sheet
                      </span>
                      <span className="truncate">
                        R{activeRevision?.revNo ?? selected.currentRevNo}: {activePreviewFile.fileName}
                      </span>
                    </div>
                    {activeRevision?.changeSummary && (
                      <div className="text-[11px] text-muted-foreground truncate">{activeRevision.changeSummary}</div>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setCenterTab("PREVIEW");
                      void triggerReceiverViewReceipt(selected);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-border bg-background hover:bg-sunken font-semibold text-foreground cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5 text-primary" />
                    <span>View Inline</span>
                  </button>
                  <a
                    href={`/api/proxy-attachment/${activePreviewFile.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void triggerReceiverViewReceipt(selected)}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-border bg-background hover:bg-sunken font-semibold text-foreground"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-primary" />
                    <span>Open Tab</span>
                  </a>
                  <a
                    href={`/api/proxy-attachment/${activePreviewFile.id}?download=1`}
                    download={activePreviewFile.fileName}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-border bg-background hover:bg-sunken font-semibold text-foreground"
                  >
                    <Download className="h-3.5 w-3.5 text-primary" />
                    <span>Download</span>
                  </a>
                </div>
              </div>
            )}

            {/* Center Tabs matching Core Task Workspace */}
            <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-xs">
              <div className="flex flex-wrap items-center gap-1 border-b border-border bg-sunken/50 px-3 py-2">
                {(
                  [
                    { id: "AUDIT" as const, label: `Field Audit Log (${fieldAuditLogs.length})`, icon: History },
                    { id: "PREVIEW" as const, label: `Drawing & Revisions (${revisions.length})`, icon: Eye },
                    {
                      id: "QUERY_REVISION" as const,
                      label: `Query & Revise${openComments.length > 0 ? ` (${openComments.length} open)` : ""}`,
                      icon: MessageSquareWarning,
                    },
                    { id: "SCHEDULE" as const, label: "Schedule & SLA", icon: CalendarClock },
                  ] as const
                ).map((tb) => {
                  const Icon = tb.icon;
                  const active = centerTab === tb.id;
                  return (
                    <button
                      key={tb.id}
                      type="button"
                      onClick={() => {
                        setCenterTab(tb.id);
                        if (tb.id === "PREVIEW") {
                          void triggerReceiverViewReceipt(selected);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        active
                          ? "bg-surface text-primary border border-border shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{tb.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-4">
                {centerTab === "AUDIT" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-sm text-foreground">
                        Field-to-Field Audit Log &amp; Activity Stream
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            { id: "ALL" as const, label: "All" },
                            { id: "FIELD" as const, label: "Field Diffs" },
                            { id: "SENDER_SCOPE" as const, label: "Sender Scope" },
                            { id: "RECEIVER_SCOPE" as const, label: "Receiver Scope" },
                            { id: "TEAM_DEPT" as const, label: "Depts & Teams" },
                            { id: "REVISIONS" as const, label: "Queries & Revisions" },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setAuditFilter(f.id)}
                            className={`px-2.5 h-7 rounded-md text-[11px] font-semibold border cursor-pointer ${
                              auditFilter === f.id
                                ? "bg-accent-soft border-primary/40 text-primary"
                                : "bg-background border-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {displayedAuditLogs.length === 0 ? (
                      <p className="py-8 text-center text-muted-foreground">No field audit entries recorded for this filter yet.</p>
                    ) : (
                      <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                        {displayedAuditLogs.map((a) => (
                          <div key={a.id} className="p-3 rounded-lg border border-border bg-sunken/30 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-[10px] font-mono text-muted-foreground">
                                  {a.entityType}
                                </span>
                                <span className="font-semibold text-foreground">{a.action.replace(/_/g, " ")}</span>
                                {a.fieldLabel && (
                                  <span className="text-[11px] font-medium text-primary">· {a.fieldLabel}</span>
                                )}
                              </div>
                              <span className="font-mono text-[11px] text-muted-foreground">R{a.revisionNo}</span>
                            </div>

                            {(a.oldDisplay !== null || a.newDisplay !== null) && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] bg-surface border border-border rounded-md px-2.5 py-1.5">
                                <span className="text-danger-text line-through break-all">{a.oldDisplay ?? "—"}</span>
                                <span className="text-muted-foreground font-semibold">&rarr;</span>
                                <span className="text-success-text font-semibold break-all">{a.newDisplay ?? "—"}</span>
                              </div>
                            )}

                            {a.reason && (
                              <div className="text-[11px] text-foreground bg-surface px-2.5 py-1.5 rounded border border-border whitespace-pre-wrap">
                                {a.reason}
                              </div>
                            )}

                            <div className="text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-2">
                              <span>
                                By <strong className="text-foreground">{a.actorName}</strong>
                                {a.actorDepartmentName ? ` (${a.actorDepartmentName})` : ""}
                              </span>
                              <span>{fmtDate(a.createdAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {centerTab === "PREVIEW" && (
                  <div className="space-y-4">
                    {activePreviewFile ? (
                      <div className="border border-border rounded-lg overflow-hidden bg-sunken/30">
                        <div className="h-[440px] w-full flex items-center justify-center">
                          {isImgPreview ? (
                            <img
                              src={`/api/proxy-attachment/${activePreviewFile.id}`}
                              alt={activePreviewFile.fileName}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <iframe
                              src={`/api/proxy-attachment/${activePreviewFile.id}`}
                              title={activePreviewFile.fileName}
                              className="w-full h-full border-0"
                            />
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="py-8 text-center text-muted-foreground">No drawing sheet file attached yet.</div>
                    )}

                    <div className="space-y-2">
                      <div className="font-semibold text-foreground">All Revisions ({revisions.length})</div>
                      {revisions.map((r) => (
                        <div key={r.id} className="p-3 rounded-lg border border-border bg-sunken/30 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-accent-soft text-primary font-mono font-semibold">
                                R{r.revNo}
                              </span>
                              {!r.isSuperseded && (
                                <span className="px-2 py-0.5 rounded-full bg-success-soft text-success-text text-[10px] font-semibold">
                                  Current
                                </span>
                              )}
                              {r.isGfc && (
                                <span className="px-2 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold">
                                  GFC Released
                                </span>
                              )}
                              <span className="font-medium text-foreground">{r.submittedByName || "User"}</span>
                            </div>
                            <span className="text-[11px] text-muted-foreground">{fmtDate(r.submittedAt)}</span>
                          </div>
                          {r.changeSummary && <div className="text-[11px] text-muted-foreground">{r.changeSummary}</div>}
                          <div className="flex flex-wrap gap-2">
                            {r.files.map((f) => (
                              <div key={f.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-surface text-[11px]">
                                <span className="truncate max-w-[200px] font-medium">{f.fileName}</span>
                                <a
                                  href={`/api/proxy-attachment/${f.id}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary font-semibold hover:underline"
                                >
                                  View
                                </a>
                                <span className="text-muted-foreground">·</span>
                                <a
                                  href={`/api/proxy-attachment/${f.id}?download=1`}
                                  download={f.fileName}
                                  className="text-primary font-semibold hover:underline"
                                >
                                  Download
                                </a>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {centerTab === "QUERY_REVISION" && (
                  <div className="space-y-5">
                    {/* Receiver Query / Send-Back / Acceptance Card */}
                    {canSenderRevise && (
                <AppButton
                  size="sm"
                  variant={sc === "RETURNED_FOR_REVISION" || sc === "QUERY_RAISED" ? "primary" : "outline"}
                  disabled={busy}
                  onClick={() => setCenterTab("QUERY_REVISION")}
                >
                  <Upload className="h-3.5 w-3.5 mr-1" />
                  Upload Revised (R{selected.currentRevNo + 1})
                </AppButton>
              )}
              {canReceiverAct && (
                      <div className="p-4 rounded-lg border border-border bg-sunken/40 space-y-3">
                        <div className="font-semibold text-sm text-foreground">
                          Receiver Review, Query &amp; Send Back (R{selected.currentRevNo})
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Action / Outcome</span>
                            <select
                              value={outcomeCode}
                              onChange={(e) => setOutcomeCode(e.target.value)}
                              className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium"
                            >
                              {(masters?.outcomes || []).map((o) => (
                                <option key={o.id} value={o.code}>
                                  {o.name}
                                </option>
                              ))}
                              {!(masters?.outcomes || []).some((o) => o.code === "QUERY_RAISED") && (
                                <option value="QUERY_RAISED">Raise Query / Clarification to Sender</option>
                              )}
                            </select>
                          </label>
                        </div>
                        <textarea
                          rows={3}
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          placeholder="Enter exact query, design issue, change instructions, or acceptance notes…"
                          className="w-full rounded-lg border border-border bg-surface p-2.5 text-xs"
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          <AppButton
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () =>
                                  submitCoordinationReviewOutcomeAction({
                                    trackerId: selected.id,
                                    outcomeCode,
                                    revNo: selected.currentRevNo,
                                    remarks,
                                  }),
                                outcomeCode === "ACCEPT" ? "Drawing accepted." : "Query / Status sent to Sender."
                              )
                            }
                          >
                            <Send className="h-3.5 w-3.5 mr-1" />
                            <span>Submit Outcome</span>
                          </AppButton>
                        </div>
                      </div>
                    )}

                    {/* Sender Revision Upload & Query Response Form */}
                    {canSenderRevise && (
                      <div className="p-4 rounded-lg border border-primary/30 bg-accent-soft/20 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                            <Upload className="h-4 w-4 text-primary" />
                            <span>Upload Revised Document (R{selected.currentRevNo + 1}) &amp; Answer Queries</span>
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {selected.reapprovalRequiredOnRevision
                              ? "Will route via Approver before Receiver re-receipt"
                              : "Routes directly back to Receiver Department (Awaiting Re-Receipt)"}
                          </span>
                        </div>

                        {openComments.length > 0 && (
                          <div className="space-y-2">
                            <div className="text-[11px] font-semibold text-warning-text">
                              Open Queries / Comments to Answer ({openComments.length}):
                            </div>
                            {openComments.map((c) => (
                              <div key={c.id} className="p-2.5 rounded-lg border border-border bg-surface space-y-1.5">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-semibold text-foreground">
                                    #{c.commentNumber} · {c.category} ({c.severity})
                                  </span>
                                  <span className="text-muted-foreground">{c.authorEmail || "Reviewer"}</span>
                                </div>
                                <div className="text-xs text-foreground">{c.commentText}</div>
                                <input
                                  type="text"
                                  value={commentReplies[c.id] || ""}
                                  onChange={(e) => setCommentReplies((prev) => ({ ...prev, [c.id]: e.target.value }))}
                                  placeholder={`Response to query #${c.commentNumber} (required)…`}
                                  className="w-full h-8 rounded border border-border bg-background px-2.5 text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Revised Drawing Sheet (PDF/Image) *</span>
                            <input
                              type="file"
                              accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.zip"
                              onChange={(e) => setRevFile(e.target.files?.[0] || null)}
                              className="w-full text-xs rounded-lg border border-border bg-surface p-1.5"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Optional CAD / DWG Attachment</span>
                            <input
                              type="file"
                              accept=".dwg,.dxf,.zip"
                              onChange={(e) => setRevCadFile(e.target.files?.[0] || null)}
                              className="w-full text-xs rounded-lg border border-border bg-surface p-1.5"
                            />
                          </label>
                        </div>

                        <label className="block space-y-1">
                          <span className="font-semibold text-muted-foreground">What Changed in R{selected.currentRevNo + 1}?</span>
                          <textarea
                            rows={2}
                            value={revSummary}
                            onChange={(e) => setRevSummary(e.target.value)}
                            placeholder="Summarize changes made in this revision…"
                            className="w-full rounded-lg border border-border bg-surface p-2 text-xs"
                          />
                        </label>

                        <div className="flex justify-end">
                          <AppButton
                            size="sm"
                            disabled={busy}
                            onClick={async () => {
                              if (!revFile) return toast.info("Attach the revised sheet file.");
                              const missing = openComments.filter((c) => !String(commentReplies[c.id] || "").trim());
                              if (missing.length > 0) {
                                return toast.info(`Answer open query #${missing.map((m) => m.commentNumber).join(", #")} first.`);
                              }
                              const fd = new FormData();
                              fd.append("drawingId", selected.drawingId);
                              fd.append("file", revFile);
                              if (revCadFile) fd.append("cadFile", revCadFile);
                              fd.append("changeSummary", revSummary.trim() || `Revised R${selected.currentRevNo + 1}`);
                              fd.append(
                                "responses",
                                JSON.stringify(openComments.map((c) => ({ commentId: c.id, message: commentReplies[c.id] })))
                              );
                              await runAction(() => submitDrawingRevisionAction(fd), `Revised R${selected.currentRevNo + 1} uploaded cleanly.`);
                            }}
                          >
                            <Upload className="h-3.5 w-3.5 mr-1" />
                            <span>Submit R{selected.currentRevNo + 1}</span>
                          </AppButton>
                        </div>
                      </div>
                    )}

                    {!canReceiverAct && !canSenderRevise && (
                      <p className="py-6 text-center text-muted-foreground">
                        {selected.isClosed
                          ? "This Design Task has been Accepted and closed."
                          : "No pending query or revision action at the current stage."}
                      </p>
                    )}
                  </div>
                )}

                {centerTab === "SCHEDULE" && (
                  <div className="space-y-4">
                    {!selected.isClosed && (
                      <div className="space-y-3">
                        <div className="font-semibold text-sm text-foreground">SLA Check &amp; Follow-up Schedule</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Next Check Interval</span>
                            <select
                              value={nextCheckCode}
                              onChange={(e) => setNextCheckCode(e.target.value)}
                              className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs"
                            >
                              {(masters?.intervals || []).map((i) => (
                                <option key={i.id} value={i.code}>
                                  {i.name}
                                </option>
                              ))}
                            </select>
                            {nextCheckCode === "CUSTOM" && (
                              <input
                                type="date"
                                value={nextCheckCustomDate}
                                onChange={(e) => setNextCheckCustomDate(e.target.value)}
                                className="w-full rounded-lg border border-border bg-surface px-2 py-1 text-xs mt-1"
                              />
                            )}
                          </label>
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Next Task Creation</span>
                            <select
                              value={nextCreationCode}
                              onChange={(e) => setNextCreationCode(e.target.value)}
                              className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs"
                            >
                              {(masters?.intervals || []).map((i) => (
                                <option key={i.id} value={i.code}>
                                  {i.name}
                                </option>
                              ))}
                            </select>
                            {nextCreationCode === "CUSTOM" && (
                              <input
                                type="date"
                                value={nextCreationCustomDate}
                                onChange={(e) => setNextCreationCustomDate(e.target.value)}
                                className="w-full rounded-lg border border-border bg-surface px-2 py-1 text-xs mt-1"
                              />
                            )}
                          </label>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
                          <span>
                            Next Check: <strong>{fmtDate(selected.nextCheckAt)}</strong> &bull; SLA Due:{" "}
                            <strong>{fmtDate(selected.slaDueAt)}</strong>
                          </span>
                          <AppButton
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () =>
                                  updateCoordinationScheduleAction({
                                    trackerId: selected.id,
                                    receivingDepartmentId: selected.receivingDepartmentId,
                                    nextCheckCode,
                                    nextCheckCustomDate: nextCheckCustomDate || null,
                                    nextCreationCode,
                                    nextCreationCustomDate: nextCreationCustomDate || null,
                                  }),
                                "Schedule updated."
                              )
                            }
                          >
                            Save Schedule
                          </AppButton>
                        </div>
                      </div>
                    )}

                    {generations.length > 0 && (
                      <div className="space-y-2 pt-3 border-t border-border">
                        <div className="font-semibold text-foreground">Task Generations ({generations.length})</div>
                        <div className="space-y-1.5">
                          {generations.map((g) => (
                            <div key={g.generationNo} className="flex items-center justify-between text-[11px] p-2 rounded border border-border bg-sunken/30">
                              <span className="font-semibold">Gen #{g.generationNo} (R{g.revNo})</span>
                              <span className="text-muted-foreground">{fmtDate(g.createdAt)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Rail: Departments, Teams & Record Facts (4 cols) */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Department Scope & Transfer Card */}
            <div className="bg-surface border border-border rounded-xl p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                  <ArrowRightLeft className="h-4 w-4 text-primary" />
                  <span>Department Scope</span>
                </span>
                {!selected.isClosed && currentUser?.canTransfer && (
                  <button
                    type="button"
                    onClick={() => setEditingTeams(editingTeams === "TRANSFER" ? "NONE" : "TRANSFER")}
                    className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    {editingTeams === "TRANSFER" ? "Cancel" : "Transfer Dept"}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <div className="p-2 rounded-lg bg-sunken/40 border border-border">
                  <div className="text-muted-foreground">Sender Dept</div>
                  <div className="font-semibold text-foreground mt-0.5">{selected.senderDepartmentName || "Originator"}</div>
                </div>
                <div className="p-2 rounded-lg bg-accent-soft/40 border border-primary/25">
                  <div className="text-muted-foreground">Receiver / In-Scope Dept</div>
                  <div className="font-semibold text-primary mt-0.5">
                    {selected.receivingDepartmentName || "Pending Approval"}
                  </div>
                </div>
              </div>

              {selected.transferScopeNote && (
                <div className="p-2 rounded-lg bg-sunken/40 border border-border text-[11px]">
                  <span className="font-semibold text-muted-foreground block">Scope Note:</span>
                  <span className="text-foreground">{selected.transferScopeNote}</span>
                </div>
              )}

              {editingTeams === "TRANSFER" && (
                <div className="p-3 rounded-lg border border-border bg-sunken/50 space-y-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">Transfer to Department</span>
                    <select
                      value={receivingDeptId}
                      onChange={(e) => {
                        setReceivingDeptId(e.target.value);
                        setDraftReceiverTeam([]);
                        setDraftReceiverLead("");
                      }}
                      className="w-full h-9 rounded-lg border border-border bg-surface px-2 text-xs"
                    >
                      <option value="">Select department…</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">Scope / Reason Note</span>
                    <input
                      type="text"
                      value={transferScopeNote}
                      onChange={(e) => setTransferScopeNote(e.target.value)}
                      placeholder="Transfer reason or scope instructions…"
                      className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">Optional Receiver Team</span>
                    <div className="max-h-24 overflow-y-auto rounded border border-border bg-surface p-1.5 space-y-1">
                      {transferTargetUsers.map((u) => (
                        <label key={u.id} className="flex items-center gap-2 text-[11px] cursor-pointer px-1">
                          <input
                            type="checkbox"
                            checked={draftReceiverTeam.includes(u.id)}
                            onChange={(e) =>
                              setDraftReceiverTeam((prev) =>
                                e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)
                              )
                            }
                            className="h-3.5 w-3.5 rounded"
                          />
                          <span className="truncate">{u.fullName}</span>
                        </label>
                      ))}
                    </div>
                  </label>
                  <AppButton
                    size="sm"
                    disabled={busy || !receivingDeptId}
                    onClick={() =>
                      runAction(
                        () =>
                          transferDesignTaskDepartmentAction({
                            trackerId: selected.id,
                            receivingDepartmentId: receivingDeptId,
                            receiverTeamIds: draftReceiverTeam,
                            receiverLeadUserId: draftReceiverTeam[0] || null,
                            transferScopeNote: transferScopeNote.trim() || null,
                          }),
                        "Transferred Design Task to selected department."
                      )
                    }
                  >
                    Confirm Dept Transfer
                  </AppButton>
                </div>
              )}
            </div>

            {/* Sender & Receiver Teams Card */}
            <div className="bg-surface border border-border rounded-xl p-4 space-y-3 shadow-xs">
              <div className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                <Users className="h-4 w-4 text-primary" />
                <span>Sender &amp; Receiver Teams</span>
              </div>

              {/* Sender Team */}
              <div className="space-y-1.5 pb-2.5 border-b border-border">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Sender Team ({selected.senderTeamUsers.length})
                  </span>
                  {canEditSenderTeam && (
                    <button
                      type="button"
                      onClick={() => setEditingTeams(editingTeams === "SENDER" ? "NONE" : "SENDER")}
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      {editingTeams === "SENDER" ? "Close" : "Edit"}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.senderTeamUsers.length > 0 ? (
                    selected.senderTeamUsers.map((u) => (
                      <span key={u.id} className="px-2 py-0.5 rounded-full bg-sunken border border-border text-[11px] font-medium">
                        {u.fullName}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-muted-foreground">{selected.designOwnerName || "Creator only"}</span>
                  )}
                </div>

                {editingTeams === "SENDER" && (
                  <div className="p-2.5 rounded-lg border border-border bg-sunken/40 space-y-2 mt-1">
                    <div className="max-h-28 overflow-y-auto space-y-1">
                      {teamCandidates.map((u) => (
                        <label key={u.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftSenderTeam.includes(u.id)}
                            onChange={(e) =>
                              setDraftSenderTeam((prev) =>
                                e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)
                              )
                            }
                            className="h-3.5 w-3.5 rounded"
                          />
                          <span className="truncate">{u.fullName}</span>
                        </label>
                      ))}
                    </div>
                    <AppButton
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => assignCoordinationTeamsAction({ trackerId: selected.id, senderTeamIds: draftSenderTeam }),
                          "Sender Team updated."
                        )
                      }
                    >
                      Save Sender Team
                    </AppButton>
                  </div>
                )}
              </div>

              {/* Receiver Team */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Receiver Dept Team ({selected.receiverTeamUsers.length})
                  </span>
                  {canEditReceiverTeam && (
                    <button
                      type="button"
                      onClick={() => setEditingTeams(editingTeams === "RECEIVER" ? "NONE" : "RECEIVER")}
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      {editingTeams === "RECEIVER" ? "Close" : selected.receiverTeamUsers.length ? "Manage Team" : "Select Team"}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.receiverTeamUsers.length > 0 ? (
                    selected.receiverTeamUsers.map((u) => (
                      <span
                        key={u.id}
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                          u.id === selected.currentResponsibleUserId
                            ? "bg-accent-soft border-primary/40 text-primary font-semibold"
                            : "bg-sunken border-border text-foreground"
                        }`}
                      >
                        {u.fullName}
                        {u.id === selected.currentResponsibleUserId ? " (Lead)" : ""}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-warning-text font-medium">
                      Unassigned — {selected.receivingDepartmentName || "Receiver Dept"} can select team members
                    </span>
                  )}
                </div>

                {editingTeams === "RECEIVER" && (
                  <div className="p-2.5 rounded-lg border border-border bg-sunken/40 space-y-2 mt-1">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-muted-foreground">Primary Receiver Lead</span>
                      <select
                        value={draftReceiverLead}
                        onChange={(e) => setDraftReceiverLead(e.target.value)}
                        className="w-full h-8 rounded border border-border bg-surface px-2 text-xs"
                      >
                        <option value="">Select lead…</option>
                        {deptUsersForReceiver.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="max-h-28 overflow-y-auto space-y-1">
                      {deptUsersForReceiver.map((u) => (
                        <label key={u.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftReceiverTeam.includes(u.id)}
                            onChange={(e) =>
                              setDraftReceiverTeam((prev) =>
                                e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)
                              )
                            }
                            className="h-3.5 w-3.5 rounded"
                          />
                          <span className="truncate">{u.fullName}</span>
                        </label>
                      ))}
                    </div>
                    <AppButton
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            assignCoordinationTeamsAction({
                              trackerId: selected.id,
                              receiverTeamIds: draftReceiverTeam,
                              receiverLeadUserId: draftReceiverLead || draftReceiverTeam[0] || null,
                            }),
                          "Receiver Department Team saved."
                        )
                      }
                    >
                      Save Receiver Team
                    </AppButton>
                  </div>
                )}
              </div>
            </div>

            {/* Record Lifecycle Metadata */}
            <div className="bg-surface border border-border rounded-xl p-4 space-y-2 text-[11px] shadow-xs">
              <div className="font-semibold text-sm text-foreground pb-1 border-b border-border">Task Record</div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Latest Sheet</span>
                <span className="font-semibold text-foreground text-right">
                  R{selected.currentRevNo} ({selected.currentRevNo === 0 ? "Initial" : `Revised ${selected.currentRevNo}×`})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Pending Action</span>
                <span className="font-semibold text-primary text-right">{selected.pendingAction || "Completed"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Last Handover</span>
                <span>{fmtDate(selected.lastHandoverAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Marked Received</span>
                <span>{fmtDate(selected.lastReceivedAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Accepted At</span>
                <span>{fmtDate(selected.lastAcceptedAt || selected.closedAt)}</span>
              </div>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // Board Stage Buckets (Kanban View)
  const boardColumns: { id: string; title: string; items: DrawingTrackerRow[] }[] = [
    {
      id: "APPROVAL",
      title: "Pending Approval",
      items: filtered.filter((t) => !t.isClosed && (t.coordinationStatusCode === "AWAITING_APPROVAL" || t.coordinationStatusCode === "REVISED_DRAWING_SUBMITTED")),
    },
    {
      id: "SCOPE",
      title: "In Dept Scope (Awaiting Receipt)",
      items: filtered.filter((t) => !t.isClosed && (t.coordinationStatusCode === "AWAITING_DRAWING_RECEIPT" || t.coordinationStatusCode === "AWAITING_RE_RECEIPT")),
    },
    {
      id: "RECEIVED",
      title: "Design Task Active (Received / In Progress)",
      items: filtered.filter(
        (t) =>
          !t.isClosed &&
          ["DRAWING_RECEIVED", "DESIGN_RECEIVED", "UNDER_REVIEW", "REVISION_IN_PROGRESS", "AWAITING_FINAL_ACCEPTANCE"].includes(
            t.coordinationStatusCode
          )
      ),
    },
    {
      id: "QUERY",
      title: "Queries & Returned",
      items: filtered.filter((t) => !t.isClosed && (t.coordinationStatusCode === "RETURNED_FOR_REVISION" || t.coordinationStatusCode === "QUERY_RAISED")),
    },
    {
      id: "ACCEPTED",
      title: "Accepted",
      items: filtered.filter((t) => t.isClosed || t.coordinationStatusCode === "DESIGN_ACCEPTED" || t.coordinationStatusCode === "DRAWING_COORDINATION_COMPLETED"),
    },
  ];

  return (
    <div className="space-y-4 text-xs">
      <MetricStrip items={metrics} columns={6} />

      {/* Scope Tabs + List/Board Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1">
          {(
            [
              { id: "ALL" as const, label: "All Tasks" },
              { id: "MY_DEPT" as const, label: currentUser?.designDepartmentName ? `My Dept (${currentUser.designDepartmentName})` : "My Dept Scope" },
              { id: "MY_TEAM" as const, label: "My Team" },
              { id: "QUERY" as const, label: "Queries / Returned" },
              { id: "ACCEPTED" as const, label: "Accepted" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setScopeTab(tab.id)}
              className={`px-3 h-8 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                scopeTab === tab.id ? "bg-accent-soft text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center rounded-lg border border-border bg-surface p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => setViewMode("LIST")}
            className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-semibold cursor-pointer ${
              viewMode === "LIST" ? "bg-accent-soft text-primary" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>List</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("BOARD")}
            className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-semibold cursor-pointer ${
              viewMode === "BOARD" ? "bg-accent-soft text-primary" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Kanban className="h-3.5 w-3.5" />
            <span>Board</span>
          </button>
        </div>
      </div>

      <UniversalFilterBar
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search task code, drawing no, title, dept, project…"
        searchAriaLabel="Search design tasks"
        searchRight={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/design/drawings"
              className="inline-flex items-center gap-1.5 px-3 min-h-10 sm:h-9 rounded-[var(--radius-button)] border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
            >
              <Layers className="h-3.5 w-3.5 text-primary" />
              <span>Register</span>
            </Link>
            <Link
              href="/design/approvals"
              className="inline-flex items-center gap-1.5 px-3 min-h-10 sm:h-9 rounded-[var(--radius-button)] border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              <span>Approvals</span>
            </Link>
            <button
              type="button"
              onClick={() => load()}
              className="inline-flex items-center gap-1.5 px-3 min-h-10 sm:h-9 rounded-[var(--radius-button)] border border-border bg-surface hover:bg-sunken font-semibold cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        }
        filters={
          <>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-[var(--radius-input)] border border-border bg-surface px-2.5 min-h-10 sm:h-9 text-xs font-medium text-foreground"
            >
              <option value="ALL">All workflow statuses</option>
              {(masters?.statuses || []).filter((s) => !STATUS_ALIAS[s.code]).map((s) => (
                <option key={s.id} value={s.code}>
                  {statusLabel(s.code, s.name)}
                </option>
              ))}
            </select>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by receiving department"
              className="rounded-[var(--radius-input)] border border-border bg-surface px-2.5 min-h-10 sm:h-9 text-xs font-medium text-foreground"
            >
              <option value="ALL">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={slaFilter}
              onChange={(e) => setSlaFilter(e.target.value)}
              aria-label="Filter by SLA status"
              className="rounded-[var(--radius-input)] border border-border bg-surface px-2.5 min-h-10 sm:h-9 text-xs font-medium text-foreground"
            >
              <option value="ALL">All SLA statuses</option>
              {(masters?.slaStatuses || []).map((s) => (
                <option key={s.id} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </>
        }
        activeFilterCount={
          (query.trim() ? 1 : 0) +
          (statusFilter !== "ALL" ? 1 : 0) +
          (deptFilter !== "ALL" ? 1 : 0) +
          (slaFilter !== "ALL" ? 1 : 0)
        }
        onResetFilters={() => {
          setQuery("");
          setStatusFilter("ALL");
          setDeptFilter("ALL");
          setSlaFilter("ALL");
          setScopeTab("ALL");
        }}
        showingCount={filtered.length}
        totalCount={trackers.length}
        countLabel="design tasks"
      />

      {error && (
        <p className="p-3 rounded-lg border border-danger-border bg-danger-soft text-danger-text">{error}</p>
      )}

      {viewMode === "BOARD" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {boardColumns.map((col) => (
            <div key={col.id} className="bg-surface border border-border rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <span className="font-semibold text-foreground">{col.title}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-sunken border border-border font-mono text-[11px]">
                  {col.items.length}
                </span>
              </div>
              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
                {col.items.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-muted-foreground">Empty</div>
                ) : (
                  col.items.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => void loadDetail(t, "AUDIT")}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void loadDetail(t, "AUDIT");
                        }
                      }}
                      className="p-2.5 rounded-lg border border-border bg-background hover:bg-sunken hover:border-primary/40 cursor-pointer space-y-1.5 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-semibold text-foreground truncate">{t.drawingNumber}</span>
                        <span className="px-1.5 py-0.5 rounded bg-accent-soft text-primary font-mono text-[10px] font-semibold">
                          R{t.currentRevNo}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium text-foreground line-clamp-2">{t.drawingTitle}</div>
                      <div className="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                        <span className="truncate">{t.receivingDepartmentName || "Approval Queue"}</span>
                        <span className={`px-1.5 py-0.5 rounded-full border ${SLA_BADGE[t.slaStatusCode] || SLA_BADGE.WITHIN_SLA}`}>
                          {t.slaStatusName}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-sunken border-b border-border text-[11px] text-muted-foreground theme-label">
                <tr>
                  <th className="py-2.5 px-3">Task &amp; Drawing</th>
                  <th className="py-2.5 px-3">Project &amp; Discipline</th>
                  <th className="py-2.5 px-3">Rev</th>
                  <th className="py-2.5 px-3">Status &amp; Next Step</th>
                  <th className="py-2.5 px-3">Dept Scope (Sender &rarr; Receiver)</th>
                  <th className="py-2.5 px-3">Receiver Team</th>
                  <th className="py-2.5 px-3">SLA</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-muted-foreground">
                      Loading Design Tasks…
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-muted-foreground">
                      No Design Tasks match the active filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => void loadDetail(t, "AUDIT")}
                      className="hover:bg-sunken/40 cursor-pointer"
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          {t.taskCode && (
                            <span className="px-1.5 py-0.5 rounded bg-sunken border border-border font-mono text-[10px] text-muted-foreground">
                              {t.taskCode}
                            </span>
                          )}
                          <span className="font-mono font-semibold text-foreground">{t.drawingNumber}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-56">{t.drawingTitle}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-foreground">{t.projectName}</div>
                        <div className="text-[11px] text-muted-foreground">{t.disciplineName}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold">R{t.currentRevNo}</td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${STAGE_BADGE[t.coordinationStatusCode] || "bg-sunken border-border"}`}>
                          {statusLabel(t.coordinationStatusCode, t.coordinationStatusName)}
                        </span>
                        {t.pendingAction && (
                          <div className="text-[10px] text-primary mt-0.5">{t.pendingAction}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11px]">
                        <div className="font-medium text-foreground">
                          {t.senderDepartmentName || "Design"} &rarr;{" "}
                          <span className="text-primary">{t.receivingDepartmentName || "Pending Approval"}</span>
                        </div>
                        {t.transferScopeNote && (
                          <div className="text-[10px] text-muted-foreground truncate max-w-48">{t.transferScopeNote}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11px]">
                        {t.receiverTeamUsers.length > 0 ? (
                          <span className="font-medium text-foreground">
                            {t.receiverTeamUsers.slice(0, 2).map((u) => u.fullName).join(", ")}
                            {t.receiverTeamUsers.length > 2 ? ` +${t.receiverTeamUsers.length - 2}` : ""}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            {t.receivingDepartmentName ? "Dept Queue (Select)" : "—"}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${SLA_BADGE[t.slaStatusCode] || SLA_BADGE.WITHIN_SLA}`}>
                          {t.slaStatusName}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          {t.primaryFileId && (
                            <button
                              type="button"
                              onClick={() => void loadDetail(t, "PREVIEW")}
                              className="px-2 py-1 rounded-lg border border-border bg-surface hover:bg-sunken text-primary font-semibold cursor-pointer inline-flex items-center gap-1"
                              title="Open & View Drawing (marks Received for Receiver Dept)"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>View</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void loadDetail(t, "AUDIT")}
                            className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold cursor-pointer"
                          >
                            Open
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
