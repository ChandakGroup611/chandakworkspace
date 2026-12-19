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
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";
import { MetricStrip, type MetricItem } from "@/components/ui/MetricStrip";
import { AppButton } from "@/components/ui/AppButton";
import { formatCandidateWithDepartment } from "./DepartmentTeamSelector";
import { toast } from "react-toastify";
import {
  assignCoordinationTeamsAction,
  confirmDrawingReceivedAction,
  fetchCoordinationTeamCandidatesAction,
  deleteDesignTaskTrackerAction,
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
import { useConfirmDialog } from "@/components/ui/useConfirmDialog";
import { formatTenantDate } from "@/lib/utils/date-utils";

// "07 Dec 2026, 5:53 pm" (shared standard §3)
const fmtDate = (iso?: string | null) => (iso ? formatTenantDate(iso, { withTime: true }) : "—");

// Activity entries: readable names instead of system codes (shared standard §2)
const ACTION_LABEL: Record<string, string> = {
  CREATE: "Drawing registered",
  DESIGN_DRAWING_REGISTERED: "Drawing registered",
  UPLOAD: "Sheet uploaded",
  REVISION_UPLOADED: "Sheet uploaded",
  AUTO_TASK_DRAWING_UPLOADED: "Drawing uploaded",
  REVISED_DRAWING_RESUBMITTED: "Revised drawing resubmitted",
  APPROVAL_CODE_A: "Approved (Code A)",
  APPROVAL_CODE_B: "Approved with comments (Code B)",
  APPROVAL_CODE_C: "Returned for revision (Code C)",
  APPROVAL_CODE_D: "Rejected (Code D)",
  DRAWING_APPROVED_AND_TRANSFERRED: "Approved and handed over",
  TASK_CREATED_AND_HANDED_OVER: "Handed over to receiving team",
  DESIGN_TASK_CREATED: "Design task created",
  DEPARTMENT_TRANSFERRED: "Department transferred",
  TEAM_ASSIGNMENT_UPDATED: "People updated",
  TRACKING_STATUS_UPDATED: "Tracking status updated",
  AUTO_RECEIVED_ON_VIEW: "Received when opened",
  DESIGN_RECEIVED_CONFIRMED: "Drawing received",
  DRAWING_RECEIVED_CONFIRMED: "Drawing received",
  REVIEW_OUTCOME_RETURN_FOR_REVISION: "Returned for revision",
  RETURNED_FOR_REVISION: "Returned for revision",
  SCHEDULE_AND_HANDOVER_UPDATED: "Schedule updated",
  MONTHLY_APPROVAL_SCHEDULED: "Monthly schedule created",
  DESIGN_ACCEPTED: "Drawing coordination completed",
  COORDINATION_CLOSED: "Task closed",
  QUERY_RAISED: "Query raised",
  REVIEW_OUTCOME_ACCEPT: "Accepted",
  REVIEW_OUTCOME_QUERY_RAISED: "Query raised",
};
const sentence = (v: string) => {
  const t = v.replace(/_/g, " ").trim().toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : v;
};
const actionLabel = (code: string) => ACTION_LABEL[code] || sentence(code);
const OLD_DISPLAY: Record<string, string> = {
  "Design Received": "Drawing received",
  "Design Accepted": "Drawing coordination completed",
  "Design Received (Auto-marked on Receiver View)": "Drawing received (when the receiver opened it)",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  RETURNED: "Returned",
};
const displayValue = (v: string | null) => {
  if (v === null) return "—";
  if (OLD_DISPLAY[v]) return OLD_DISPLAY[v];
  // a raw status code (e.g. DRAWING_RECEIVED → DESIGN_ACCEPTED) reads as its name
  if (/^[A-Z][A-Z0-9_]+$/.test(v)) return statusLabel(v, sentence(v));
  return v;
};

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
    {
      id: string;
      fullName: string;
      email: string;
      designDepartmentId: string | null;
      designDepartmentName: string | null;
      coreDepartmentName?: string | null;
      displayDepartmentName?: string;
    }[]
  >([]);
  const teamCandidatesRequestRef = useRef(0);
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
    { generationNo: number; taskId: string; taskCode?: string | null; scheduledFor: string | null; revNo: number; createdAt: string }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [ask, confirmDialog] = useConfirmDialog();

  const handleDeleteTracker = async (t: DrawingTrackerRow, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const label = t.taskCode ? `${t.taskCode} (${t.drawingNumber})` : t.drawingNumber;
    const ok = await ask({
      title: `Delete design task ${label}?`,
      description:
        "Removes this design task from active lists. The underlying drawing remains in the drawing register.",
      confirmLabel: "Delete task",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await deleteDesignTaskTrackerAction({ trackerId: t.id });
      if (!res.success) {
        toast.error(res.error || "Could not delete design task.");
        return;
      }
      toast.success(`Design task ${label} deleted.`);
      if (selected?.id === t.id) {
        closeRecord();
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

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

  const loadTeamCandidates = useCallback(async (trackerId: string) => {
    const requestId = ++teamCandidatesRequestRef.current;
    const res = await fetchCoordinationTeamCandidatesAction(trackerId);
    if (requestId !== teamCandidatesRequestRef.current) return;
    if (!res.success) {
      setTeamCandidates([]);
      toast.error(res.error || "Could not load team members for this Design task.");
      return;
    }
    setTeamCandidates(res.teamCandidates || []);
  }, []);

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
    setCurrentUser(trRes.currentUser || null);
    if (mRes.success && mRes.data) {
      setMasters(mRes.data);
    }
    if (selected) {
      const updated = list.find((x) => x.id === selected.id) || null;
      setSelected(updated);
      if (updated) void loadTeamCandidates(updated.id);
      else {
        teamCandidatesRequestRef.current++;
        setTeamCandidates([]);
      }
    } else if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search);
      const qDrawing = qs.get("drawing");
      const qTask = qs.get("task");
      const deepMatch = list.find(
        (x) => (qDrawing && x.drawingId === qDrawing) || (qTask && (x.id === qTask || x.activeTaskId === qTask))
      );
      if (deepMatch) {
        setSelected(deepMatch);
        void loadTeamCandidates(deepMatch.id);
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
  }, [loadTeamCandidates, selected?.id]);

  useEffect(() => {
    void load();
  }, []);

  const closeRecord = useCallback(() => {
    teamCandidatesRequestRef.current++;
    setTeamCandidates([]);
    if (typeof window !== "undefined" && window.history.state?.designTask) {
      window.history.back();
      return;
    }
    setSelected(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("task");
      url.searchParams.delete("drawing");
      window.history.replaceState(null, "", url.toString());
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (selected) {
      document.title = `${selected.drawingNumber} · Design task · Chandak Workspace`;
      return () => {
        document.title = "Design tasks & drawing tracker · Chandak Workspace";
      };
    }
  }, [selected?.id, selected?.drawingNumber]);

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

  const loadDetail = useCallback(async (t: DrawingTrackerRow, openTab?: CenterTab, push = true) => {
    setSelected(t);
    setTeamCandidates([]);
    void loadTeamCandidates(t.id);
    // A design task has its own address (shared standard §1.1): Back, Refresh and sharing a link work.
    if (push && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.get("task") !== t.id) {
        url.searchParams.set("task", t.id);
        url.searchParams.delete("drawing");
        window.history.pushState({ designTask: t.id }, "", url.toString());
      }
    }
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
  }, [loadTeamCandidates, triggerReceiverViewReceipt]);

  const metrics: MetricItem[] = useMemo(() => {
    const myDeptId = currentUser?.designDepartmentId;
    const isAccept = (c: string) => c === "DESIGN_ACCEPTED" || c === "DRAWING_COORDINATION_COMPLETED" || c === "CLOSED";
    return [
      { id: "ALL", label: "All design tasks", value: trackers.length, tone: "neutral", active: scopeTab === "ALL", onClick: () => setScopeTab("ALL") },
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
        label: "Awaiting receipt",
        value: trackers.filter((t) => !t.isClosed && (t.coordinationStatusCode === "AWAITING_DRAWING_RECEIPT" || t.coordinationStatusCode === "AWAITING_RE_RECEIPT")).length,
        tone: "info",
        active: scopeTab === "RECEIPT",
        onClick: () => setScopeTab("RECEIPT"),
      },
      {
        id: "QUERY",
        label: "Query / returned",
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

  // Browser Back / Forward moves between the list and a task (shared standard §1.1)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPop = () => {
      const qTask = new URLSearchParams(window.location.search).get("task");
      if (!qTask) {
        setSelected(null);
        return;
      }
      const row = trackers.find((x) => x.id === qTask || x.activeTaskId === qTask);
      if (row) void loadDetail(row, undefined, false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [trackers, loadDetail]);

  const scrollToNextStep = () => {
    if (typeof document === "undefined") return;
    document.getElementById("design-task-next-step")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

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

  const matchesAuditFilter = useCallback(
    (a: UnifiedDesignAuditItem, tab: "ALL" | "FIELD" | "SENDER_SCOPE" | "RECEIVER_SCOPE" | "TEAM_DEPT" | "REVISIONS"): boolean => {
      if (tab === "ALL") return true;
      if (tab === "FIELD") {
        return a.source === "FIELD_AUDIT" && (a.oldDisplay ?? "—") !== (a.newDisplay ?? "—");
      }
      if (tab === "SENDER_SCOPE") {
        const senderMatchDept =
          Boolean(selected?.senderDepartmentId && a.actorDepartmentId === selected.senderDepartmentId) ||
          Boolean(selected?.senderDepartmentName && a.actorDepartmentName === selected.senderDepartmentName);
        const senderMatchUser = Boolean(
          a.actorId && ((selected?.senderTeamIds || []).includes(a.actorId) || selected?.designOwnerId === a.actorId)
        );
        const isSenderActivity =
          [
            "CREATE",
            "DESIGN_DRAWING_REGISTERED",
            "UPLOAD",
            "REVISION_UPLOADED",
            "AUTO_TASK_DRAWING_UPLOADED",
            "REVISED_DRAWING_RESUBMITTED",
            "DESIGN_TASK_CREATED",
          ].includes(a.action) ||
          ["sender_department_id", "sender_team_ids", "latest_rev_no", "drawing_number"].includes(a.fieldName || "");
        return senderMatchDept || senderMatchUser || isSenderActivity;
      }
      if (tab === "RECEIVER_SCOPE") {
        const recvMatchDept =
          Boolean(selected?.receivingDepartmentId && a.actorDepartmentId === selected.receivingDepartmentId) ||
          Boolean(selected?.receivingDepartmentName && a.actorDepartmentName === selected.receivingDepartmentName);
        const recvMatchUser = Boolean(a.actorId && (selected?.receiverTeamIds || []).includes(a.actorId));
        const isReceiverActivity =
          [
            "AUTO_RECEIVED_ON_VIEW",
            "DESIGN_RECEIVED_CONFIRMED",
            "DRAWING_RECEIVED_CONFIRMED",
            "DESIGN_ACCEPTED",
            "REVIEW_OUTCOME_ACCEPT",
            "RETURNED_FOR_REVISION",
            "QUERY_RAISED",
            "REVIEW_OUTCOME_QUERY_RAISED",
            "REVIEW_OUTCOME_RETURN_FOR_REVISION",
            "COORDINATION_CLOSED",
          ].includes(a.action) || ["receiver_team_ids", "receiving_department_id"].includes(a.fieldName || "");
        return recvMatchDept || recvMatchUser || isReceiverActivity;
      }
      if (tab === "TEAM_DEPT") {
        return (
          ["TEAM", "DEPARTMENT"].includes(a.entityType) ||
          [
            "sender_department_id",
            "receiving_department_id",
            "sender_team_ids",
            "receiver_team_ids",
            "current_responsible_user_id",
            "transfer_scope_note",
          ].includes(a.fieldName || "") ||
          ["TEAM_ASSIGNMENT_UPDATED", "DEPARTMENT_TRANSFERRED", "DRAWING_APPROVED_AND_TRANSFERRED", "TASK_CREATED_AND_HANDED_OVER"].includes(
            a.action
          )
        );
      }
      // Queries & revisions (strictly revisions, uploads, queries, returns — excludes plain Code A/B approval)
      return (
        a.entityType === "COMMENT" ||
        a.fieldName === "latest_rev_no" ||
        [
          "UPLOAD",
          "REVISION_UPLOADED",
          "AUTO_TASK_DRAWING_UPLOADED",
          "REVISED_DRAWING_RESUBMITTED",
          "RETURNED_FOR_REVISION",
          "QUERY_RAISED",
          "REVIEW_OUTCOME_QUERY_RAISED",
          "REVIEW_OUTCOME_RETURN_FOR_REVISION",
          "APPROVAL_CODE_C",
          "APPROVAL_CODE_D",
        ].includes(a.action)
      );
    },
    [
      selected?.senderDepartmentId,
      selected?.senderDepartmentName,
      selected?.senderTeamIds,
      selected?.designOwnerId,
      selected?.receivingDepartmentId,
      selected?.receivingDepartmentName,
      selected?.receiverTeamIds,
    ]
  );

  const auditFilterCounts = useMemo(
    () => ({
      ALL: fieldAuditLogs.length,
      FIELD: fieldAuditLogs.filter((a) => matchesAuditFilter(a, "FIELD")).length,
      SENDER_SCOPE: fieldAuditLogs.filter((a) => matchesAuditFilter(a, "SENDER_SCOPE")).length,
      RECEIVER_SCOPE: fieldAuditLogs.filter((a) => matchesAuditFilter(a, "RECEIVER_SCOPE")).length,
      TEAM_DEPT: fieldAuditLogs.filter((a) => matchesAuditFilter(a, "TEAM_DEPT")).length,
      REVISIONS: fieldAuditLogs.filter((a) => matchesAuditFilter(a, "REVISIONS")).length,
    }),
    [fieldAuditLogs, matchesAuditFilter]
  );

  // Filtered audit stream
  const displayedAuditLogs = useMemo(() => {
    return fieldAuditLogs.filter((a) => matchesAuditFilter(a, auditFilter));
  }, [fieldAuditLogs, auditFilter, matchesAuditFilter]);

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

    const senderIdSet = new Set(selected.senderTeamIds || []);
    const receiverIdSet = new Set(selected.receiverTeamIds || []);
    const deptUsersForSender = teamCandidates.filter(
      (u) => (!selected.senderDepartmentId || u.designDepartmentId === selected.senderDepartmentId || senderIdSet.has(u.id)) && !receiverIdSet.has(u.id)
    );
    const deptUsersForReceiver = teamCandidates.filter(
      (u) => (!selected.receivingDepartmentId || u.designDepartmentId === selected.receivingDepartmentId || receiverIdSet.has(u.id)) && !senderIdSet.has(u.id)
    );
    const transferTargetUsers = teamCandidates.filter(
      (u) => (!receivingDeptId || u.designDepartmentId === receivingDeptId) && !senderIdSet.has(u.id)
    );

    // The one next step for this task (shared standard §6): shown in the hero on laptops and in a
    // sticky bar on phones. Completing asks first.
    const primaryAction = isPendingApproval ? (
      <Link
        href="/design/approvals"
        className="inline-flex items-center justify-center gap-1.5 px-3 h-10 lg:h-9 rounded-lg bg-warning text-white text-[13px] font-semibold hover:opacity-90"
      >
        <ShieldCheck className="h-3.5 w-3.5" />
        <span>Go to approval queue</span>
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
      <AppButton size="sm" disabled={busy} onClick={scrollToNextStep}>
        <Upload className="h-3.5 w-3.5 mr-1" />
        Upload revision R{selected.currentRevNo + 1}
      </AppButton>
    ) : canReceiverAct ? (
      <AppButton
        size="sm"
        disabled={busy}
        onClick={async () => {
          const ok = await ask({
            title: `Accept R${selected.currentRevNo} and complete this task?`,
            description: `${selected.drawingNumber} will be marked "Drawing coordination completed" and the task closes. To ask for changes instead, raise a query.`,
            confirmLabel: "Accept and complete",
          });
          if (!ok) return;
          await runAction(
            () =>
              submitCoordinationReviewOutcomeAction({
                trackerId: selected.id,
                outcomeCode: "ACCEPT",
                revNo: selected.currentRevNo,
                remarks: remarks || "Drawing accepted by the receiving department",
              }),
            "Drawing accepted and coordination completed."
          );
        }}
      >
        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
        Accept and complete
      </AppButton>
    ) : null;

    return (
      <div className="space-y-4 text-[13.5px] pb-24 lg:pb-0">
        {confirmDialog}
        {/* Record page blueprint (shared standard §1.1): meta line, title, ≤2 chips, one primary action */}
        <span data-design-record hidden />
        <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-xs">
          <div className="h-1 w-full bg-gradient-to-r from-primary via-info to-success" />
          <div className="p-4 sm:px-5 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-2 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
                <button
                  type="button"
                  onClick={closeRecord}
                  className="inline-flex items-center gap-1 font-semibold text-foreground hover:text-primary cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Design tasks</span>
                </button>
                <span aria-hidden>·</span>
                <span className="font-mono">
                  {selected.taskCode ? `${selected.taskCode} · ` : ""}
                  {selected.drawingNumber}
                </span>
              </div>
              <h2 className="text-[22px] sm:text-[24px] font-bold leading-tight tracking-[-0.01em] text-heading break-words">
                {selected.drawingTitle}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded-full border text-xs font-semibold ${STAGE_BADGE[canonicalStatus(sc)] || STAGE_BADGE[sc] || "bg-sunken border-border"}`}>
                  {statusLabel(sc, selected.coordinationStatusName)}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full border text-xs font-semibold ${SLA_BADGE[selected.slaStatusCode] || SLA_BADGE.WITHIN_SLA}`}>
                  {selected.slaStatusName}
                </span>
                <span className="text-[12.5px] text-muted-foreground">
                  {[selected.projectName, selected.buildingName, selected.disciplineName, selected.referenceNumber ? `Ref: ${selected.referenceNumber}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            </div>

            <div className="hidden lg:flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href={`/design/drawings?id=${selected.drawingId}`}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-border bg-surface hover:bg-sunken text-[13px] font-semibold text-foreground"
                title="Open this drawing in the drawing register"
              >
                <Layers className="h-3.5 w-3.5 text-primary" />
                <span>Drawing register</span>
              </Link>
              {currentUser?.isAdmin && (
                <AppButton
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={(e) => void handleDeleteTracker(selected, e)}
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                >
                  Delete
                </AppButton>
              )}
              {primaryAction}
            </div>
          </div>

          {/* Fact strip (shared standard §1.1): who has it, status, due, sheet, next step */}
          <div className="grid grid-cols-2 gap-px border-t border-border bg-border lg:grid-cols-5 [&>div]:min-w-0">
            <div className="col-span-2 lg:col-span-1 flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-xs text-muted-foreground">With</span>
              <span className="text-[13.5px] font-semibold text-foreground truncate">
                {[selected.currentResponsibleUserName, selected.currentResponsibleDepartmentName || selected.receivingDepartmentName || selected.senderDepartmentName]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </span>
            </div>
            <div className="col-span-2 lg:col-span-1 flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-xs text-muted-foreground">Status</span>
              {isDesignTaskActive && !selected.isClosed && masterTaskStatuses.length > 0 ? (
                <select
                  aria-label="Status"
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
                  className="-ml-1 h-8 w-full cursor-pointer rounded-md border border-transparent bg-transparent px-1 text-[13.5px] font-semibold text-foreground outline-none hover:border-border focus:border-primary"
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
                <span className="text-[13.5px] font-semibold text-foreground truncate">
                  {statusLabel(sc, selected.coordinationStatusName)}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-xs text-muted-foreground">Due</span>
              <span className="text-[13.5px] font-semibold text-foreground truncate">{selected.slaDueAt ? fmtDate(selected.slaDueAt) : "—"}</span>
            </div>
            <div className="flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-xs text-muted-foreground">Sheet</span>
              <span className="text-[13.5px] font-semibold text-foreground truncate" title={activePreviewFile?.fileName || selected.primaryFileName || ""}>
                R{selected.currentRevNo}
                {activePreviewFile?.fileName || selected.primaryFileName ? ` · ${activePreviewFile?.fileName || selected.primaryFileName}` : ""}
              </span>
            </div>
            <div className="col-span-2 lg:col-span-1 flex flex-col gap-1 bg-surface px-4 py-2.5">
              <span className="text-xs text-muted-foreground">Next step</span>
              <span className="text-[13.5px] font-semibold text-primary break-words lg:truncate" title={selected.pendingAction || "Completed"}>
                {selected.pendingAction || "Completed"}
              </span>
            </div>
          </div>
        </div>

        {selected.taskSyncStatus === "FAILED" && (
          <div className="p-3 rounded-lg border border-danger-border bg-danger-soft text-danger-text flex flex-wrap items-center justify-between gap-2">
            <span>The linked task did not update: {selected.taskSyncError || "unknown error"}</span>
            <AppButton
              size="sm"
              disabled={busy}
              onClick={() => runAction(() => retryDrawingTaskSyncAction(selected.id), "Task synced successfully.")}
            >
              Try again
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
                <div className="flex items-center gap-2 min-w-0 max-w-full">
                  <FileText className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground truncate flex items-center gap-1.5">
                      <span className="truncate">
                        R{activeRevision?.revNo ?? selected.currentRevNo}: {activePreviewFile.fileName}
                      </span>
                    </div>
                    {activeRevision?.changeSummary && (
                      <div className="text-xs text-muted-foreground truncate">{activeRevision.changeSummary}</div>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setCenterTab("PREVIEW");
                      void triggerReceiverViewReceipt(selected);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-border bg-background hover:bg-sunken font-semibold text-foreground cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5 text-primary" />
                    <span>View</span>
                  </button>
                  <a
                    href={`/api/proxy-attachment/${activePreviewFile.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void triggerReceiverViewReceipt(selected)}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-border bg-background hover:bg-sunken font-semibold text-foreground"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-primary" />
                    <span>Open in new tab</span>
                  </a>
                  <a
                    href={`/api/proxy-attachment/${activePreviewFile.id}?download=1`}
                    download={activePreviewFile.fileName}
                    onClick={() => void triggerReceiverViewReceipt(selected)}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-border bg-background hover:bg-sunken font-semibold text-foreground"
                  >
                    <Download className="h-3.5 w-3.5 text-primary" />
                    <span>Download</span>
                  </a>
                </div>
              </div>
            )}

            {/* Your next step (shared standard §1.1): the main job on this task, visible without switching tabs */}
            {(canReceiverAct || canSenderRevise) && (
              <div id="design-task-next-step" className="bg-surface border border-border rounded-xl p-4 space-y-4 shadow-xs scroll-mt-20">

                    {/* Receiver Query / Send-Back / Acceptance Card */}
                    {canReceiverAct && (
                      <div className="p-4 rounded-lg border border-border bg-sunken/40 space-y-3">
                        <div className="font-semibold text-sm text-foreground">
                          Review R{selected.currentRevNo}: accept or raise a query
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Outcome</span>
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
                                <option value="QUERY_RAISED">Raise a query to the sender</option>
                              )}
                            </select>
                          </label>
                        </div>
                        <textarea
                          rows={3}
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          placeholder="What needs to change, or notes for acceptance…"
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
                                outcomeCode === "ACCEPT" ? "Drawing accepted." : "Sent to the sender."
                              )
                            }
                          >
                            <Send className="h-3.5 w-3.5 mr-1" />
                            <span>Send</span>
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
                            <span>Upload revision R{selected.currentRevNo + 1} and answer queries</span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {selected.reapprovalRequiredOnRevision
                              ? "Goes to the approver, then back to the receiving department"
                              : "Goes straight back to the receiving department"}
                          </span>
                        </div>

                        {openComments.length > 0 && (
                          <div className="space-y-2">
                            <div className="text-xs font-semibold text-warning-text">
                              Open queries to answer ({openComments.length})
                            </div>
                            {openComments.map((c) => (
                              <div key={c.id} className="p-2.5 rounded-lg border border-border bg-surface space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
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
                                  placeholder={`Your answer to query #${c.commentNumber} (required)`}
                                  className="w-full h-8 rounded border border-border bg-background px-2.5 text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Revised sheet (PDF or image) *</span>
                            <input
                              type="file"
                              accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.zip"
                              onChange={(e) => setRevFile(e.target.files?.[0] || null)}
                              className="w-full text-xs rounded-lg border border-border bg-surface p-1.5"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">CAD / DWG file (optional)</span>
                            <input
                              type="file"
                              accept=".dwg,.dxf,.zip"
                              onChange={(e) => setRevCadFile(e.target.files?.[0] || null)}
                              className="w-full text-xs rounded-lg border border-border bg-surface p-1.5"
                            />
                          </label>
                        </div>

                        <label className="block space-y-1">
                          <span className="font-semibold text-muted-foreground">What changed in R{selected.currentRevNo + 1}?</span>
                          <textarea
                            rows={2}
                            value={revSummary}
                            onChange={(e) => setRevSummary(e.target.value)}
                            placeholder="Summary of the changes"
                            className="w-full rounded-lg border border-border bg-surface p-2 text-xs"
                          />
                        </label>

                        <div className="flex justify-end">
                          <AppButton
                            size="sm"
                            disabled={busy}
                            onClick={async () => {
                              if (!revFile) return toast.info("Attach the revised sheet.");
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
                              await runAction(() => submitDrawingRevisionAction(fd), `Revision R${selected.currentRevNo + 1} uploaded.`);
                            }}
                          >
                            <Upload className="h-3.5 w-3.5 mr-1" />
                            <span>Submit R{selected.currentRevNo + 1}</span>
                          </AppButton>
                        </div>
                      </div>
                    )}
              </div>
            )}

            {/* Tabs: Activity first (shared standard §1.1) */}
            <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-xs">
              <div className="flex items-center gap-5 overflow-x-auto border-b border-border px-4 [&>*]:shrink-0">
                {(
                  [
                    { id: "AUDIT" as const, label: `Activity (${fieldAuditLogs.length})`, icon: History },
                    { id: "PREVIEW" as const, label: `Drawing & revisions (${revisions.length})`, icon: Eye },
                    { id: "SCHEDULE" as const, label: "Schedule", icon: CalendarClock },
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
                      className={`inline-flex items-center gap-1.5 h-11 -mb-px border-b-2 text-[13.5px] cursor-pointer transition-colors ${
                        active
                          ? "border-primary text-primary font-semibold"
                          : "border-transparent text-muted-foreground font-medium hover:text-foreground"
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
                    <div className="flex items-center gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5 [&>*]:shrink-0">
                      <div className="flex items-center gap-1.5">
                        {(
                          [
                            { id: "ALL" as const, label: `All (${auditFilterCounts.ALL})` },
                            { id: "FIELD" as const, label: `Changes (${auditFilterCounts.FIELD})` },
                            { id: "SENDER_SCOPE" as const, label: `Sent by (${auditFilterCounts.SENDER_SCOPE})` },
                            { id: "RECEIVER_SCOPE" as const, label: `Received by (${auditFilterCounts.RECEIVER_SCOPE})` },
                            { id: "TEAM_DEPT" as const, label: `Departments & teams (${auditFilterCounts.TEAM_DEPT})` },
                            { id: "REVISIONS" as const, label: `Queries & revisions (${auditFilterCounts.REVISIONS})` },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setAuditFilter(f.id)}
                            className={`px-2.5 h-7 rounded-md text-xs font-semibold border cursor-pointer ${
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
                      <p className="py-8 text-center text-muted-foreground">No matching activity in this filter yet.</p>
                    ) : (
                      <div className="space-y-2 max-h-[460px] lg:max-h-[520px] overflow-y-auto pr-1">
                        {displayedAuditLogs.map((a) => (
                          <div key={a.id} className="p-2.5 rounded-lg border border-border bg-sunken/30 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-foreground">{actionLabel(a.action)}</span>
                                {a.fieldLabel && (
                                  <span className="text-xs font-medium text-primary">· {a.fieldLabel}</span>
                                )}
                              </div>
                              <span className="font-mono text-xs text-muted-foreground">R{a.revisionNo}</span>
                            </div>

                            {(a.oldDisplay !== null || a.newDisplay !== null) && (
                              <div className="flex flex-wrap items-center gap-1.5 text-xs bg-surface border border-border rounded-md px-2.5 py-1.5">
                                {a.oldDisplay !== null && a.oldDisplay !== "—" ? (
                                  <>
                                    <span className="text-danger-text line-through break-all">{displayValue(a.oldDisplay)}</span>
                                    <span className="text-muted-foreground font-semibold">&rarr;</span>
                                    <span className="text-success-text font-semibold break-all">{displayValue(a.newDisplay)}</span>
                                  </>
                                ) : (
                                  <span className="text-foreground font-medium break-all">{displayValue(a.newDisplay)}</span>
                                )}
                              </div>
                            )}

                            {a.reason && (
                              <div className="text-xs text-foreground bg-surface px-2.5 py-1.5 rounded border border-border whitespace-pre-wrap">
                                {a.reason}
                              </div>
                            )}

                            <div className="text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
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
                      <div className="font-semibold text-foreground">All revisions ({revisions.length})</div>
                      <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                        {revisions.map((r) => (
                        <div key={r.id} className="p-3 rounded-lg border border-border bg-sunken/30 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-accent-soft text-primary font-mono font-semibold">
                                R{r.revNo}
                              </span>
                              {!r.isSuperseded && (
                                <span className="px-2 py-0.5 rounded-full bg-success-soft text-success-text text-xs font-semibold">
                                  Current
                                </span>
                              )}
                              {r.isGfc && (
                                <span className="px-2 py-0.5 rounded-full bg-primary text-primary-foreground text-xs font-semibold">
                                  GFC released
                                </span>
                              )}
                              <span className="font-medium text-foreground">{r.submittedByName || "—"}</span>
                            </div>
                            <span className="text-xs text-muted-foreground">{fmtDate(r.submittedAt)}</span>
                          </div>
                          {r.changeSummary && <div className="text-xs text-muted-foreground">{r.changeSummary}</div>}
                          <div className="flex flex-wrap gap-2">
                            {r.files.map((f) => (
                              <div key={f.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-surface text-xs">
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
                  </div>
                )}

                {centerTab === "SCHEDULE" && (
                  <div className="space-y-4">
                    {!selected.isClosed && (
                      <div className="space-y-3">
                        <div className="font-semibold text-sm text-foreground">SLA check and follow-up</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="font-semibold text-muted-foreground">Next check</span>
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
                            <span className="font-semibold text-muted-foreground">Next task created</span>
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
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
                          <span>
                            Next check: <strong>{fmtDate(selected.nextCheckAt)}</strong> · SLA due:{" "}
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
                            Save schedule
                          </AppButton>
                        </div>
                      </div>
                    )}

                    {generations.length > 0 && (
                      <div className="space-y-2 pt-3 border-t border-border">
                        <div className="font-semibold text-foreground">Task generations ({generations.length})</div>
                        <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
                          {generations.map((g) => (
                            <div key={g.generationNo} className="flex items-center justify-between text-xs p-2 rounded border border-border bg-sunken/30">
                              <span className="font-semibold">
                                {g.taskCode ? `${g.taskCode} · ` : ""}Task {g.generationNo} · R{g.revNo}
                              </span>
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
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
            {/* Sender & Receiver Teams Card */}
            <div className="bg-surface border border-border rounded-xl p-4 space-y-3 shadow-xs">
              <div className="font-semibold text-[15px] text-foreground flex items-center gap-1.5">
                <span>People</span>
              </div>

              {/* Sender Team */}
              <div className="space-y-1.5 pb-2.5 border-b border-border">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Sent by ({selected.senderTeamUsers.length})
                  </span>
                  {canEditSenderTeam && (
                    <button
                      type="button"
                      onClick={() => setEditingTeams(editingTeams === "SENDER" ? "NONE" : "SENDER")}
                      className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                    >
                      {editingTeams === "SENDER" ? "Close" : "Edit"}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.senderTeamUsers.length > 0 ? (
                    selected.senderTeamUsers.map((u) => (
                      <span key={u.id} className="px-2 py-0.5 rounded-full bg-sunken border border-border text-xs font-medium">
                        {u.fullName}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">{selected.designOwnerName || "Creator only"}</span>
                  )}
                </div>

                {editingTeams === "SENDER" && (
                  <div className="p-2.5 rounded-lg border border-border bg-sunken/40 space-y-2 mt-1">
                    <div className="max-h-28 overflow-y-auto space-y-1">
                      {deptUsersForSender.map((u) => (
                        <label key={u.id} className="flex items-center gap-2 text-xs cursor-pointer">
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
                          <span className="truncate">{formatCandidateWithDepartment(u)}</span>
                        </label>
                      ))}
                    </div>
                    <AppButton
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => assignCoordinationTeamsAction({ trackerId: selected.id, senderTeamIds: draftSenderTeam }),
                          "People updated."
                        )
                      }
                    >
                      Save
                    </AppButton>
                  </div>
                )}
              </div>

              {/* Receiver Team */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Received by ({selected.receiverTeamUsers.length})
                  </span>
                  {canEditReceiverTeam && (
                    <button
                      type="button"
                      onClick={() => setEditingTeams(editingTeams === "RECEIVER" ? "NONE" : "RECEIVER")}
                      className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                    >
                      {editingTeams === "RECEIVER" ? "Close" : selected.receiverTeamUsers.length ? "Edit" : "Choose people"}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.receiverTeamUsers.length > 0 ? (
                    selected.receiverTeamUsers.map((u) => (
                      <span
                        key={u.id}
                        className={`px-2 py-0.5 rounded-full border text-xs font-medium ${
                          u.id === selected.currentResponsibleUserId
                            ? "bg-accent-soft border-primary/40 text-primary font-semibold"
                            : "bg-sunken border-border text-foreground"
                        }`}
                      >
                        {u.fullName}
                        {u.id === selected.currentResponsibleUserId ? " (lead)" : ""}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-warning-text font-medium">
                      No one yet. {selected.receivingDepartmentName || "The receiving department"} can choose people
                    </span>
                  )}
                </div>

                {editingTeams === "RECEIVER" && (
                  <div className="p-2.5 rounded-lg border border-border bg-sunken/40 space-y-2 mt-1">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-muted-foreground">Lead</span>
                      <select
                        value={draftReceiverLead}
                        onChange={(e) => setDraftReceiverLead(e.target.value)}
                        className="w-full h-8 rounded border border-border bg-surface px-2 text-xs"
                      >
                        <option value="">Select lead…</option>
                        {deptUsersForReceiver.map((u) => (
                          <option key={u.id} value={u.id}>
                            {formatCandidateWithDepartment(u)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="max-h-28 overflow-y-auto space-y-1">
                      {deptUsersForReceiver.map((u) => (
                        <label key={u.id} className="flex items-center gap-2 text-xs cursor-pointer">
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
                          <span className="truncate">{formatCandidateWithDepartment(u)}</span>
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
                          "People updated."
                        )
                      }
                    >
                      Save
                    </AppButton>
                  </div>
                )}
              </div>
            </div>

            {/* Schedule */}
            <div className="bg-surface border border-border rounded-xl p-4 space-y-2 shadow-xs">
              <div className="font-semibold text-[15px] text-foreground pb-1">Schedule</div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">SLA</span>
                <span className="font-semibold text-foreground text-right">{selected.slaStatusName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Due</span>
                <span className="text-right">{fmtDate(selected.slaDueAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Next check</span>
                <span className="text-right">{fmtDate(selected.nextCheckAt)}</span>
              </div>
            </div>

            {/* Record */}
            <div className="bg-surface border border-border rounded-xl p-4 space-y-2 shadow-xs">
              <div className="font-semibold text-[15px] text-foreground pb-1">Record</div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Handed over</span>
                <span className="text-right">{fmtDate(selected.lastHandoverAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Received</span>
                <span className="text-right">
                  {fmtDate(selected.lastReceivedAt)}
                  {selected.autoReceivedOnViewAt ? <span className="block text-xs text-muted-foreground">when opened</span> : null}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Accepted</span>
                <span className="text-right">{fmtDate(selected.lastAcceptedAt || selected.closedAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Revisions</span>
                <span className="text-right">{selected.currentRevNo === 0 ? "Initial (R0)" : `R${selected.currentRevNo} · revised ${selected.currentRevNo === 1 ? "once" : `${selected.currentRevNo} times`}`}</span>
              </div>
            </div>

            {/* Department Scope & Transfer Card */}
            <div className="bg-surface border border-border rounded-xl p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[15px] text-foreground flex items-center gap-1.5">
                  <span>Departments</span>
                </span>
                {!selected.isClosed && currentUser?.canTransfer && (
                  <button
                    type="button"
                    onClick={() => setEditingTeams(editingTeams === "TRANSFER" ? "NONE" : "TRANSFER")}
                    className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                  >
                    {editingTeams === "TRANSFER" ? "Cancel" : "Transfer"}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2 rounded-lg bg-sunken/40 border border-border">
                  <div className="text-muted-foreground">From</div>
                  <div className="font-semibold text-foreground mt-0.5">{selected.senderDepartmentName || "—"}</div>
                </div>
                <div className="p-2 rounded-lg bg-accent-soft/40 border border-primary/25">
                  <div className="text-muted-foreground">To</div>
                  <div className="font-semibold text-primary mt-0.5">
                    {selected.receivingDepartmentName || "Not set yet"}
                  </div>
                </div>
              </div>

              {selected.transferScopeNote && (
                <div className="p-2 rounded-lg bg-sunken/40 border border-border text-xs">
                  <span className="font-semibold text-muted-foreground block">Note</span>
                  <span className="text-foreground">{selected.transferScopeNote}</span>
                </div>
              )}

              {editingTeams === "TRANSFER" && (
                <div className="p-3 rounded-lg border border-border bg-sunken/50 space-y-2.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-muted-foreground">Transfer to</span>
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
                    <span className="text-xs font-semibold text-muted-foreground">Reason</span>
                    <input
                      type="text"
                      value={transferScopeNote}
                      onChange={(e) => setTransferScopeNote(e.target.value)}
                      placeholder="Transfer reason or scope instructions…"
                      className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-muted-foreground">People (optional)</span>
                    <div className="max-h-24 overflow-y-auto rounded border border-border bg-surface p-1.5 space-y-1">
                      {transferTargetUsers.map((u) => (
                        <label key={u.id} className="flex items-center gap-2 text-xs cursor-pointer px-1">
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
                          <span className="truncate">{formatCandidateWithDepartment(u)}</span>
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
                        "Task transferred."
                      )
                    }
                  >
                    Transfer
                  </AppButton>
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Phones: the next step stays at the thumb, like Tasks and Tickets */}
        {(primaryAction || canReceiverAct) && (
          <div className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur px-4 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom))] flex gap-2 [&>*]:flex-1 [&>*]:justify-center [&>*]:h-11">
            {canReceiverAct && (
              <button
                type="button"
                onClick={scrollToNextStep}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface text-[14px] font-semibold text-foreground"
              >
                <MessageSquareWarning className="h-4 w-4 text-warning-text" />
                Raise query
              </button>
            )}
            {primaryAction}
          </div>
        )}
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
      {confirmDialog}
      <MetricStrip items={metrics} columns={6} />

      {/* Scope Tabs + List/Board Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1">
          {(
            [
              { id: "ALL" as const, label: "All tasks" },
              { id: "MY_DEPT" as const, label: currentUser?.designDepartmentName ? `My Dept (${currentUser.designDepartmentName})` : "My Dept Scope" },
              { id: "MY_TEAM" as const, label: "My team" },
              { id: "QUERY" as const, label: "Queries / returned" },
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
                <span className="px-1.5 py-0.5 rounded-full bg-sunken border border-border font-mono text-xs">
                  {col.items.length}
                </span>
              </div>
              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
                {col.items.length === 0 ? (
                  <div className="py-6 text-center text-xs text-muted-foreground">Empty</div>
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
                        <span className="px-1.5 py-0.5 rounded bg-accent-soft text-primary font-mono text-xs font-semibold">
                          R{t.currentRevNo}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-foreground line-clamp-2">{t.drawingTitle}</div>
                      <div className="text-xs text-muted-foreground flex items-center justify-between gap-1">
                        <span className="truncate">{t.receivingDepartmentName || "Approval Queue"}</span>
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <span className={`px-1.5 py-0.5 rounded-full border ${SLA_BADGE[t.slaStatusCode] || SLA_BADGE.WITHIN_SLA}`}>
                            {t.slaStatusName}
                          </span>
                          {currentUser?.isAdmin && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(e) => void handleDeleteTracker(t, e)}
                              aria-label={`Delete design task ${t.drawingNumber}`}
                              title="Delete design task"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-danger-border bg-danger-soft text-danger-text hover:brightness-95 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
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
              <thead className="bg-sunken border-b border-border text-xs text-muted-foreground theme-label">
                <tr>
                  <th className="py-2.5 px-3">Task &amp; Drawing</th>
                  <th className="py-2.5 px-3">Project &amp; Discipline</th>
                  <th className="py-2.5 px-3">Rev</th>
                  <th className="py-2.5 px-3">Status &amp; Next Step</th>
                  <th className="py-2.5 px-3">Dept Scope (Sender &rarr; Receiver)</th>
                  <th className="py-2.5 px-3">Receiver team</th>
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
                      No design tasks match the active filters.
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
                            <span className="px-1.5 py-0.5 rounded bg-sunken border border-border font-mono text-xs text-muted-foreground">
                              {t.taskCode}
                            </span>
                          )}
                          <span className="font-mono font-semibold text-foreground">{t.drawingNumber}</span>
                        </div>
                        <div className="text-xs text-muted-foreground truncate max-w-56">{t.drawingTitle}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-foreground">{t.projectName}</div>
                        <div className="text-xs text-muted-foreground">{t.disciplineName}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold">R{t.currentRevNo}</td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full border text-xs font-semibold ${STAGE_BADGE[t.coordinationStatusCode] || "bg-sunken border-border"}`}>
                          {statusLabel(t.coordinationStatusCode, t.coordinationStatusName)}
                        </span>
                        {t.pendingAction && (
                          <div className="text-xs text-primary mt-0.5">{t.pendingAction}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        <div className="font-medium text-foreground">
                          {t.senderDepartmentName || "Design"} &rarr;{" "}
                          <span className="text-primary">{t.receivingDepartmentName || "Pending Approval"}</span>
                        </div>
                        {t.transferScopeNote && (
                          <div className="text-xs text-muted-foreground truncate max-w-48">{t.transferScopeNote}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs">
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
                        <span className={`inline-block px-2 py-0.5 rounded-full border text-xs font-semibold ${SLA_BADGE[t.slaStatusCode] || SLA_BADGE.WITHIN_SLA}`}>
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
                              title="Open & view drawing (marks received for receiver dept)"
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
                          {currentUser?.isAdmin && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(e) => void handleDeleteTracker(t, e)}
                              aria-label={`Delete design task ${t.drawingNumber}`}
                              title="Delete design task"
                              className="px-2 py-1 rounded-lg border border-danger-border bg-danger-soft hover:brightness-95 text-danger-text font-semibold cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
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
