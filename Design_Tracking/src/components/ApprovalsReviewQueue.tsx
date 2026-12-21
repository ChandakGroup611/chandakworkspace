"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { DrawingItem } from "../types";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  History,
  Layers,
  Loader2,
  MessageSquare,
  PenTool,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "react-toastify";
import { DesignTrashConfirmModal } from "./DesignTrashConfirmModal";
import { DesignMultiSelectDropdown, DropdownOption } from "./DesignMultiSelectDropdown";
import {
  DepartmentTeamSelector,
  resolveCandidateDeptKey,
  type TeamCandidateItem,
} from "./DepartmentTeamSelector";
import { DesignMasterStore } from "../services/designMasterStore";
import { designDate } from "../utils/designDate";
import { statusLabel } from "../utils/coordinationStatus";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";
import { MetricStrip, type MetricItem } from "@/components/ui/MetricStrip";
import { AppPagination } from "@/components/ui/AppPagination";
import { AppButton } from "@/components/ui/AppButton";
import { AppTableContainer } from "@/components/ui/AppTable";
import { formatTenantDate } from "@/lib/utils/date-utils";
import {
  fetchDesignApprovalsQueueAction,
  fetchDrawingDetailAction,
  releaseDrawingGfcAction,
  reviewDrawingRevisionAction,
  submitDrawingRevisionAction,
  type ApprovalSlaCode,
  type DesignApprovalQueueRow,
  type ReviewCode,
} from "@/lib/actions/dmac-drawings";
import {
  fetchDrawingFieldAuditAction,
  recordReceiverDrawingViewedAction,
} from "@/lib/actions/drawing-coordination";
import type { UnifiedDesignAuditItem } from "@/lib/design/field-audit";

interface ApprovalsReviewQueueProps {
  drawings: DrawingItem[];
  onOpenReviewModal: (drawing: DrawingItem) => void;
  onOpenMarkupStudio?: (drawing: DrawingItem) => void;
  onRefreshDrawings?: () => Promise<void> | void;
  canDelete?: boolean;
}

type CenterTab = "REVIEW" | "DECISION" | "REVISIONS" | "AUDIT";
type Severity = "LOW" | "MEDIUM" | "HIGH" | "BLOCKER";
type Category = "DESIGN" | "COORDINATION" | "COMPLIANCE" | "DRAFTING";

const APPROVAL_CODES: { id: ReviewCode; label: string; desc: string; tone: string }[] = [
  { id: "A", label: "Approve (code A)", desc: "Approved cleanly. Creates Design Task for receiving dept.", tone: "border-success-border bg-success-soft text-success-text" },
  { id: "B", label: "Approve w/ comments (code B)", desc: "Approved with remarks & creates Design Task.", tone: "border-success-border bg-success-soft text-success-text" },
  { id: "C", label: "Request resubmit (code C)", desc: "Returned to designer for next revision (no task yet).", tone: "border-warning-border bg-warning-soft text-warning-text" },
  { id: "D", label: "Reject (code D)", desc: "Rejected; designer must re-upload corrected sheet.", tone: "border-danger-border bg-danger-soft text-danger-text" },
];

const STATUS_BADGE: Record<string, string> = {
  NOT_SUBMITTED: "bg-danger-soft text-danger-text border-danger-border",
  UNDER_REVIEW: "bg-warning-soft text-warning-text border-warning-border",
  RETURNED: "bg-danger-soft text-danger-text border-danger-border",
  APPROVED: "bg-info-soft text-info-text border-info-border",
  GFC: "bg-success-soft text-success-text border-success-border",
};

const SLA_BADGE: Record<ApprovalSlaCode, string> = {
  SCHEDULED: "bg-sunken text-muted-foreground border-border",
  MISSING_OVERDUE: "bg-danger-soft text-danger-text border-danger-border",
  WITHIN_SLA: "bg-success-soft text-success-text border-success-border",
  DUE_SOON: "bg-warning-soft text-warning-text border-warning-border",
  SLA_BREACHED: "bg-danger-soft text-danger-text border-danger-border",
  COMPLETED: "bg-success-soft text-success-text border-success-border",
};

function approvalStatusLabel(row: DesignApprovalQueueRow): string {
  if (!row.hasAttachment || row.currentStatus === "NOT_SUBMITTED") return "Drawing is Missing";
  if (row.currentStatus === "UNDER_REVIEW") return "Pending Approval";
  if (row.currentStatus === "RETURNED") return "Revision Requested";
  if (row.currentStatus === "APPROVED") return "Approved (Pending GFC)";
  if (row.currentStatus === "GFC") return "Approved (GFC)";
  return row.currentStatus;
}

function toLegacyDrawing(row: DesignApprovalQueueRow): DrawingItem {
  return {
    id: row.drawingId,
    projectId: row.projectId,
    code: row.drawingNumber,
    title: row.title,
    discipline: (row.disciplineName as any) || "Architectural",
    project: row.projectName,
    towerName: row.buildingName || undefined,
    revision: row.displayRev,
    status:
      row.currentStatus === "GFC"
        ? "Approved (GFC)"
        : row.currentStatus === "APPROVED"
        ? "Approved"
        : row.currentStatus === "RETURNED"
        ? "Revision Requested"
        : row.currentStatus === "UNDER_REVIEW"
        ? "Under Review"
        : "Not Submitted",
    consultant: row.consultantName || "",
    submittedDate: row.submittedAt || "",
    approvedDate: row.approvedAt || undefined,
    fileSize: "",
    subPackage: row.subPackage || undefined,
    referenceNumber: row.referenceNumber || undefined,
    drawingDate: row.drawingDate || undefined,
    drawingType: row.drawingType || undefined,
    dmacId: row.drawingId,
    plannedSubmissionDate: row.plannedSubmissionDate || undefined,
    plannedApprovalDate: row.plannedApprovalDate || undefined,
    coordinationStatusCode: row.taskCoordinationStatus || undefined,
    taskCode: row.taskCode || undefined,
  };
}

const fmtDateTime = (iso?: string | null) => (iso ? formatTenantDate(iso, { withTime: true }) : "—");

export const ApprovalsReviewQueue: React.FC<ApprovalsReviewQueueProps> = ({
  drawings,
  onOpenMarkupStudio,
  onRefreshDrawings,
  canDelete = false,
}) => {
  const [rows, setRows] = useState<DesignApprovalQueueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<DesignApprovalQueueRow | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [fieldAuditLogs, setFieldAuditLogs] = useState<UnifiedDesignAuditItem[]>([]);
  const [centerTab, setCenterTab] = useState<CenterTab>("REVIEW");

  // Filters & pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatusFilters, setSelectedStatusFilters] = useState<string[]>([]);
  const [selectedDisciplineFilters, setSelectedDisciplineFilters] = useState<string[]>([]);
  const [selectedProjectFilters, setSelectedProjectFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Trash modal
  const [trashTarget, setTrashTarget] = useState<DrawingItem | null>(null);
  const [trashing, setTrashing] = useState(false);

  // Approval decision state inside Detail Workspace
  const [code, setCode] = useState<ReviewCode | null>(null);
  const [remarks, setRemarks] = useState("");
  const [newComments, setNewComments] = useState<{ text: string; severity: Severity; category: Category }[]>([]);
  const [selectedSendingDeptIds, setSelectedSendingDeptIds] = useState<string[]>([]);
  const [selectedReceivingDeptIds, setSelectedReceivingDeptIds] = useState<string[]>([]);
  const [senderTeamIds, setSenderTeamIds] = useState<string[]>([]);
  const [receiverTeamIds, setReceiverTeamIds] = useState<string[]>([]);
  const [transferScopeNote, setTransferScopeNote] = useState("");
  const [reapprovalRequired, setReapprovalRequired] = useState(false);
  const [finalizeGfcOnApprove, setFinalizeGfcOnApprove] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Inline Attach / Resubmit Drawing form (when Drawing is Missing or Revision Requested)
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachCadFile, setAttachCadFile] = useState<File | null>(null);
  const [attachSummary, setAttachSummary] = useState("");
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [showPostGfcRevise, setShowPostGfcRevise] = useState(false);
  const attachSectionRef = useRef<HTMLDivElement>(null);
  const decisionSectionRef = useRef<HTMLDivElement>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selected?.drawingId || null;

  const loadQueue = useCallback(async () => {
    setLoading(true);
    const res = await fetchDesignApprovalsQueueAction();
    if (res.success) {
      setRows(res.rows);
      if (selectedIdRef.current) {
        const refreshed = res.rows.find((r) => r.drawingId === selectedIdRef.current) || null;
        setSelected(refreshed);
      }
    } else if (res.error) {
      toast.error(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, drawings.length]);

  const loadDetailForRow = useCallback(async (row: DesignApprovalQueueRow, pushUrl = true) => {
    setSelected(row);
    setCenterTab("REVIEW");
    setCode(null);
    setRemarks("");
    setNewComments([]);
    setAttachFile(null);
    setAttachCadFile(null);
    setAttachSummary("");
    setResponses({});
    setShowPostGfcRevise(false);

    if (pushUrl && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.get("drawing") !== row.drawingId) {
        url.searchParams.set("drawing", row.drawingId);
        window.history.pushState({ approvalDrawing: row.drawingId }, "", url.toString());
      }
    }

    setLoadingDetail(true);
    const [detRes, auditRes] = await Promise.all([
      fetchDrawingDetailAction(row.drawingId),
      fetchDrawingFieldAuditAction({ drawingId: row.drawingId }),
    ]);

    if (detRes.success) {
      setDetail(detRes.data);
      const tr = (detRes.data as any).tracker;
      const depts = ((detRes.data as any).departments || []) as { id: string; code: string; name: string }[];
      const candidates = ((detRes.data as any).teamCandidates || []) as TeamCandidateItem[];

      const initialRecvIds: string[] = Array.isArray(tr?.receiver_team_ids) ? tr.receiver_team_ids : [];
      const initialRecvSet = new Set(initialRecvIds);
      const rawSenderIds: string[] =
        Array.isArray(tr?.sender_team_ids) && tr.sender_team_ids.length > 0
          ? tr.sender_team_ids
          : detRes.data.drawing?.design_owner_id
          ? [detRes.data.drawing.design_owner_id]
          : [];
      const initialSendIds = rawSenderIds.filter((id) => !initialRecvSet.has(id));

      const matchedDisciplineDept = depts.find(
        (dp) =>
          dp.name.trim().toLowerCase() === (row.disciplineName || "").trim().toLowerCase() ||
          dp.code.trim().toLowerCase() === (row.disciplineName || "").trim().toLowerCase()
      );
      const sendDeptSet = new Set<string>();
      if (tr?.sender_department_id) {
        sendDeptSet.add(tr.sender_department_id);
      } else if (matchedDisciplineDept) {
        sendDeptSet.add(matchedDisciplineDept.id);
      }
      for (const uid of initialSendIds) {
        const cand = candidates.find((c) => c.id === uid);
        if (cand) sendDeptSet.add(resolveCandidateDeptKey(cand));
      }
      if (sendDeptSet.size === 0 && depts[0]?.id) {
        sendDeptSet.add(depts[0].id);
      }

      const recvDeptSet = new Set<string>();
      if (tr?.receiving_department_id) recvDeptSet.add(tr.receiving_department_id);
      for (const uid of initialRecvIds) {
        const cand = candidates.find((c) => c.id === uid);
        if (cand) recvDeptSet.add(resolveCandidateDeptKey(cand));
      }

      setSelectedSendingDeptIds(Array.from(sendDeptSet));
      setSelectedReceivingDeptIds(Array.from(recvDeptSet));
      setTransferScopeNote(tr?.transfer_scope_note || "");
      setSenderTeamIds(initialSendIds);
      setReceiverTeamIds(initialRecvIds);
      setReapprovalRequired(Boolean(tr?.reapproval_required_on_revision));

      if (tr && (tr.coordination_status_code === "AWAITING_DRAWING_RECEIPT" || tr.coordination_status_code === "AWAITING_RE_RECEIPT")) {
        recordReceiverDrawingViewedAction({ drawingId: row.drawingId, trackerId: tr.id })
          .then(async (vr) => {
            if (vr.success && vr.autoMarkedReceived) {
              toast.info(`${row.drawingNumber} viewed by Receiver — status marked Drawing Received.`);
              await loadQueue();
              await onRefreshDrawings?.();
            }
          })
          .catch(() => {});
      }
    } else {
      toast.error(detRes.error || "Could not load drawing detail.");
    }

    if (auditRes.success) {
      setFieldAuditLogs(auditRes.logs || []);
    }
    setLoadingDetail(false);
  }, [loadQueue, onRefreshDrawings]);

  useEffect(() => {
    if (typeof window === "undefined" || rows.length === 0) return;
    const paramId = new URLSearchParams(window.location.search).get("drawing");
    if (paramId && !selectedIdRef.current) {
      const found = rows.find((r) => r.drawingId === paramId || r.legacyDrawingId === paramId || r.drawingNumber === paramId);
      if (found) void loadDetailForRow(found, false);
    }
  }, [rows, loadDetailForRow]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPop = () => {
      const paramId = new URLSearchParams(window.location.search).get("drawing");
      if (!paramId) {
        setSelected(null);
      } else {
        const found = rows.find((r) => r.drawingId === paramId || r.drawingNumber === paramId);
        if (found) void loadDetailForRow(found, false);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [rows, loadDetailForRow]);

  const closeRecord = () => {
    setSelected(null);
    setDetail(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("drawing");
      window.history.replaceState(null, "", url.toString());
    }
  };

  const handleConfirmTrashDrawing = async (reason: string) => {
    if (!trashTarget) return;
    setTrashing(true);
    const res = await DesignMasterStore.deleteDrawing(trashTarget.id, reason);
    setTrashing(false);
    if (!res.success) {
      toast.error(res.error || "Could not move drawing to trash.");
      return;
    }
    const c = res.counts;
    const refTotal = c ? c.trackers + c.tasks + c.dmacTransmittals + c.designTransmittals + c.rfis + c.deliverables : 0;
    toast.success(
      refTotal > 0
        ? `Drawing moved to Trash along with ${refTotal} linked reference(s).`
        : "Drawing moved to Trash."
    );
    if (selected?.drawingId === trashTarget.id || selected?.legacyDrawingId === trashTarget.id) {
      closeRecord();
    }
    setTrashTarget(null);
    await loadQueue();
    await onRefreshDrawings?.();
  };

  const underReviewCount = rows.filter((r) => r.currentStatus === "UNDER_REVIEW").length;
  const missingCount = rows.filter((r) => !r.hasAttachment || r.currentStatus === "NOT_SUBMITTED").length;
  const revisionReqCount = rows.filter((r) => r.currentStatus === "RETURNED").length;
  const approvedCount = rows.filter((r) => r.currentStatus === "APPROVED" || r.currentStatus === "GFC").length;

  const disciplines = useMemo(() => {
    const fromMasters = (DesignMasterStore.getState().disciplines || []).map((d) => d.name);
    const fromRows = rows.map((r) => r.disciplineName);
    return Array.from(new Set([...fromMasters, ...fromRows])).filter(Boolean);
  }, [rows]);

  const uniqueProjects = useMemo(() => Array.from(new Set(rows.map((r) => r.projectName).filter(Boolean))), [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (selectedStatusFilters.length > 0) {
        const matches = selectedStatusFilters.some((st) => {
          if (st === "NOT_SUBMITTED") return !r.hasAttachment || r.currentStatus === "NOT_SUBMITTED";
          if (st === "APPROVED_ALL") return r.currentStatus === "APPROVED" || r.currentStatus === "GFC";
          return r.currentStatus === st;
        });
        if (!matches) return false;
      }
      if (selectedDisciplineFilters.length > 0 && !selectedDisciplineFilters.includes(r.disciplineName)) return false;
      if (selectedProjectFilters.length > 0 && !selectedProjectFilters.includes(r.projectName)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (r.drawingNumber || "").toLowerCase().includes(q) ||
          (r.title || "").toLowerCase().includes(q) ||
          (r.projectName || "").toLowerCase().includes(q) ||
          (r.consultantName || "").toLowerCase().includes(q) ||
          (r.taskCode || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [rows, selectedStatusFilters, selectedDisciplineFilters, selectedProjectFilters, searchQuery]);

  const statusOptions = useMemo<DropdownOption[]>(
    () => [
      { value: "UNDER_REVIEW", label: "Pending Approval", count: underReviewCount, colorDot: "var(--warning)", subtitle: "Uploaded & ready for A–D review" },
      { value: "NOT_SUBMITTED", label: "Drawing is Missing", count: missingCount, colorDot: "var(--danger)", subtitle: "Scheduled — attach drawing first" },
      { value: "RETURNED", label: "Revision Requested", count: revisionReqCount, colorDot: "var(--danger)", subtitle: "Returned for next revision" },
      { value: "APPROVED_ALL", label: "Approved / GFC", count: approvedCount, colorDot: "var(--success)", subtitle: "Task started in Design Tasks" },
    ],
    [underReviewCount, missingCount, revisionReqCount, approvedCount]
  );

  const disciplineOptions = useMemo<DropdownOption[]>(
    () =>
      disciplines.map((d) => {
        const cnt = rows.filter((r) => r.disciplineName === d).length;
        return { value: d, label: d, count: cnt, subtitle: `${cnt} drawing${cnt === 1 ? "" : "s"}` };
      }),
    [disciplines, rows]
  );

  const projectOptions = useMemo<DropdownOption[]>(
    () =>
      uniqueProjects.map((p) => {
        const cnt = rows.filter((r) => r.projectName === p).length;
        return { value: p, label: p, count: cnt, subtitle: `${cnt} sheet${cnt === 1 ? "" : "s"}` };
      }),
    [uniqueProjects, rows]
  );

  const totalActiveFilterCount = selectedStatusFilters.length + selectedDisciplineFilters.length + selectedProjectFilters.length;
  const pagedRows = useMemo(() => {
    if (pageSize <= 0) return filteredRows;
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page, pageSize]);

  const metricItems: MetricItem[] = [
    {
      id: "all",
      label: "All approvals",
      value: rows.length,
      tone: "neutral",
      icon: <Layers className="h-4 w-4" />,
      active: selectedStatusFilters.length === 0,
      onClick: () => { setPage(1); setSelectedStatusFilters([]); },
    },
    {
      id: "under-review",
      label: "Pending review",
      value: underReviewCount,
      sublabel: "Ready for Code A–D",
      tone: "warning",
      icon: <Clock className="h-4 w-4" />,
      active: selectedStatusFilters.includes("UNDER_REVIEW"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("UNDER_REVIEW") ? [] : ["UNDER_REVIEW"]);
      },
    },
    {
      id: "missing",
      label: "Drawing is Missing",
      value: missingCount,
      sublabel: "Attach sheet to approve",
      tone: "danger",
      icon: <AlertCircle className="h-4 w-4" />,
      active: selectedStatusFilters.includes("NOT_SUBMITTED"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("NOT_SUBMITTED") ? [] : ["NOT_SUBMITTED"]);
      },
    },
    {
      id: "returned",
      label: "Revision requested",
      value: revisionReqCount,
      sublabel: "Awaiting R1 resubmission",
      tone: "danger",
      icon: <RotateCcw className="h-4 w-4" />,
      active: selectedStatusFilters.includes("RETURNED"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("RETURNED") ? [] : ["RETURNED"]);
      },
    },
    {
      id: "approved",
      label: "Approved & task live",
      value: approvedCount,
      sublabel: "Handed off to Design Tasks",
      tone: "success",
      icon: <CheckCircle2 className="h-4 w-4" />,
      active: selectedStatusFilters.includes("APPROVED_ALL"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("APPROVED_ALL") ? [] : ["APPROVED_ALL"]);
      },
    },
  ];

  const handleOpenFileView = (row: DesignApprovalQueueRow, fileId: string | null) => {
    if (!fileId) return;
    if (row.trackerId && (row.taskCoordinationStatus === "AWAITING_DRAWING_RECEIPT" || row.taskCoordinationStatus === "AWAITING_RE_RECEIPT")) {
      recordReceiverDrawingViewedAction({ drawingId: row.drawingId, trackerId: row.trackerId })
        .then(async (vr) => {
          if (vr.success && vr.autoMarkedReceived) {
            toast.info(`${row.drawingNumber} viewed by Receiver — marked Drawing Received.`);
            await loadQueue();
            await onRefreshDrawings?.();
          }
        })
        .catch(() => {});
    }
    window.open(`/api/proxy-attachment/${fileId}`, "_blank", "noopener,noreferrer");
  };

  // Detail Workspace derived objects
  const revisions: any[] = useMemo(() => detail?.revisions || [], [detail]);
  const currentRev = revisions.find((r) => !r.is_superseded) || revisions[revisions.length - 1];
  const revFiles: any[] = useMemo(() => currentRev?.dmac_revision_files || [], [currentRev]);
  const previewableFile = useMemo(() => {
    const isPdfOrImg = (f: any) => {
      const n = String(f?.file_name || "").toLowerCase();
      const m = String(f?.mime_type || "").toLowerCase();
      return m === "application/pdf" || m.startsWith("image/") || /\.(pdf|png|jpe?g|webp|gif)$/i.test(n);
    };
    return revFiles.find((f) => f.file_role === "PRIMARY_PDF" && isPdfOrImg(f)) || revFiles.find(isPdfOrImg) || null;
  }, [revFiles]);
  const isImagePreview = Boolean(
    previewableFile &&
      (/\.(png|jpe?g|webp|gif)$/i.test(String(previewableFile.file_name || "")) ||
        String(previewableFile.mime_type || "").startsWith("image/"))
  );
  const comments: any[] = detail?.comments || [];
  const openOnCurrent = comments.filter((c) => currentRev && c.revision_id === currentRev.id && c.status === "OPEN");
  const dInfo: any = detail?.drawing || {};
  const tracker: any = detail?.tracker || null;

  const handleRecordDecision = async () => {
    if (!selected) return;
    if (!selected.hasAttachment) {
      return toast.error("Drawing is Missing — attach a drawing sheet before recording an approval decision.");
    }
    if (!code) {
      return toast.info("Select a review decision (Code A, B, C, or D).");
    }
    if (code !== "A" && !remarks.trim()) {
      return toast.info(`Remarks are required for Code ${code}.`);
    }
    const filledComments = newComments.filter((c) => c.text.trim());
    if ((code === "C" || code === "D") && filledComments.length === 0 && openOnCurrent.length === 0) {
      return toast.info("Add at least one comment so the designer knows what to revise.");
    }
    if ((code === "A" || code === "B") && (detail?.departments || []).length > 0 && selectedReceivingDeptIds.length === 0) {
      return toast.info("Select at least one Receiving department to generate the Design task upon approval.");
    }
    if (code === "A" || code === "B") {
      const sSet = new Set(senderTeamIds);
      if (receiverTeamIds.some((id) => sSet.has(id))) {
        return toast.error("The same person cannot be in both Sender team and Receiver team.");
      }
    }

    const primarySenderDeptId = selectedSendingDeptIds.find((id) => !id.startsWith("__")) || null;
    const primaryReceivingDeptId = selectedReceivingDeptIds.find((id) => !id.startsWith("__")) || null;

    setSubmitting(true);
    const res = await reviewDrawingRevisionAction({
      drawingId: selected.drawingId,
      revisionId: currentRev?.id,
      decisionCode: code,
      remarks,
      senderDepartmentId: code === "A" || code === "B" ? primarySenderDeptId : null,
      receivingDepartmentId: code === "A" || code === "B" ? primaryReceivingDeptId : null,
      senderTeamIds: code === "A" || code === "B" ? senderTeamIds : undefined,
      receiverTeamIds: code === "A" || code === "B" ? receiverTeamIds : undefined,
      receiverLeadUserId: code === "A" || code === "B" ? receiverTeamIds[0] || null : null,
      transferScopeNote: code === "A" || code === "B" ? transferScopeNote.trim() || null : null,
      reapprovalRequiredOnRevision: code === "A" || code === "B" ? reapprovalRequired : undefined,
      comments: filledComments.map((c) => ({ commentText: c.text, severity: c.severity, category: c.category })),
    });

    if (!res.success) {
      setSubmitting(false);
      return toast.error(res.error);
    }

    if (res.data?.status === "APPROVED" && (code === "A" || code === "B") && finalizeGfcOnApprove) {
      const gfcRes = await releaseDrawingGfcAction(selected.drawingId);
      if (gfcRes.success) {
        toast.success(`Approved (Code ${code}), GFC finalized, and Design Task created.`);
      } else {
        toast.warning(`Approved (Code ${code}) & Design Task created, but GFC release failed: ${gfcRes.error}`);
      }
    } else if (res.data?.status === "UNDER_REVIEW" && (res.data?.pendingSteps || 0) > 0) {
      toast.success(`Code ${code} recorded. Waiting for ${res.data.pendingSteps} more reviewer(s) at Stage ${res.data.nextStage}.`);
    } else if (res.data?.status === "APPROVED") {
      toast.success(`Drawing Approved (Code ${code}) — Design Task generated for Receiving Department.`);
    } else {
      toast.success(`Code ${code} recorded — drawing returned for next revision.`);
    }

    setSubmitting(false);
    await loadQueue();
    await loadDetailForRow({ ...selected }, false);
    await onRefreshDrawings?.();
  };

  const handleReleaseGfc = async () => {
    if (!selected) return;
    setSubmitting(true);
    const res = await releaseDrawingGfcAction(selected.drawingId);
    setSubmitting(false);
    if (!res.success) return toast.error(res.error);
    toast.success(`${res.data.revision} finalized for construction (GFC).`);
    await loadQueue();
    await loadDetailForRow({ ...selected }, false);
    await onRefreshDrawings?.();
  };

  const handleAttachOrResubmit = async () => {
    if (!selected) return;
    if (!attachFile) return toast.info("Select the drawing sheet file first.");
    const missingAnswers = openOnCurrent.filter((c) => !String(responses[c.id] || "").trim());
    if (missingAnswers.length > 0) {
      return toast.info(`Answer open comment #${missingAnswers.map((c) => c.comment_number).join(", #")} first.`);
    }

    const fd = new FormData();
    fd.append("drawingId", selected.drawingId);
    fd.append("file", attachFile);
    if (attachCadFile) fd.append("cadFile", attachCadFile);
    fd.append(
      "changeSummary",
      attachSummary.trim() || (!selected.hasAttachment ? "Drawing attached from Design Approvals" : "Revised drawing submitted for approval")
    );
    fd.append("responses", JSON.stringify(openOnCurrent.map((c) => ({ commentId: c.id, message: responses[c.id] }))));

    setSubmitting(true);
    const res = await submitDrawingRevisionAction(fd);
    setSubmitting(false);
    if (!res.success) return toast.error(res.error);
    toast.success(`${res.data.revision} uploaded — ready for Approve / Reject decision.`);
    await loadQueue();
    await loadDetailForRow({ ...selected, hasAttachment: true, currentStatus: "UNDER_REVIEW" }, false);
    await onRefreshDrawings?.();
  };

  // ==================== DETAIL APPROVAL WORKSPACE ====================
  if (selected) {
    const primaryActionBtn = !selected.hasAttachment ? (
      <AppButton
        size="sm"
        onClick={() => {
          setCenterTab("REVIEW");
          setTimeout(() => attachSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
        }}
      >
        <Upload className="h-3.5 w-3.5 mr-1" />
        Attach drawing (R0)
      </AppButton>
    ) : selected.currentStatus === "UNDER_REVIEW" ? (
      <AppButton
        size="sm"
        onClick={() => {
          setCenterTab("DECISION");
          setTimeout(() => decisionSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
        }}
      >
        <ShieldCheck className="h-3.5 w-3.5 mr-1" />
        Approve / review
      </AppButton>
    ) : selected.currentStatus === "APPROVED" ? (
      <AppButton size="sm" disabled={submitting} onClick={() => void handleReleaseGfc()}>
        <FileCheck2 className="h-3.5 w-3.5 mr-1" />
        Finalize GFC release
      </AppButton>
    ) : selected.currentStatus === "RETURNED" ? (
      <AppButton
        size="sm"
        onClick={() => {
          setCenterTab("REVISIONS");
          setTimeout(() => attachSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
        }}
      >
        <Upload className="h-3.5 w-3.5 mr-1" />
        Submit R{(selected.latestRevNo ?? 0) + 1}
      </AppButton>
    ) : selected.taskCode ? (
      <Link
        href={`/design/tasks?drawing=${encodeURIComponent(selected.drawingId)}`}
        className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90"
      >
        <FileCheck2 className="h-3.5 w-3.5" />
        <span>Open Design task ({selected.taskCode})</span>
      </Link>
    ) : null;

    const deptLabelMap = new Map<string, string>();
    for (const dp of (detail?.departments || []) as { id: string; name: string }[]) {
      deptLabelMap.set(dp.id, dp.name);
    }
    for (const cand of (detail?.teamCandidates || []) as TeamCandidateItem[]) {
      const k = resolveCandidateDeptKey(cand);
      if (!deptLabelMap.has(k)) {
        deptLabelMap.set(k, cand.coreDepartmentName || "Unassigned");
      }
    }
    const sendDeptLabels = selectedSendingDeptIds.map((id) => deptLabelMap.get(id) || id).join(", ") || "None";
    const recvDeptLabels = selectedReceivingDeptIds.map((id) => deptLabelMap.get(id) || id).join(", ") || "None";

    return (
      <div className="space-y-4 text-[13.5px] pb-16 lg:pb-0">
        <span data-design-record hidden />
        {/* Top Record Header Card + 5-Column Fact Strip */}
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
                  <span>Design approvals</span>
                </button>
                <span aria-hidden>·</span>
                <span className="font-mono">
                  {selected.drawingNumber} · {selected.displayRev}
                </span>
                {selected.plannedSubmissionDate && (
                  <>
                    <span aria-hidden>·</span>
                    <span>Track date {designDate(selected.plannedSubmissionDate)}</span>
                  </>
                )}
              </div>
              <h2 className="text-[20px] sm:text-[22px] font-bold leading-tight text-heading break-words">
                {selected.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded-full border text-xs font-semibold ${STATUS_BADGE[selected.currentStatus] || STATUS_BADGE.NOT_SUBMITTED}`}>
                  {approvalStatusLabel(selected)}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full border text-xs font-semibold ${SLA_BADGE[selected.approvalSlaCode]}`}>
                  {selected.approvalSlaLabel}
                </span>
                {selected.taskCode && (
                  <Link
                    href={`/design/tasks?drawing=${encodeURIComponent(selected.drawingId)}`}
                    className="px-2.5 py-0.5 rounded-full border border-info-border bg-info-soft text-info-text text-xs font-semibold hover:opacity-90"
                  >
                    {selected.taskCode} · {statusLabel(selected.taskCoordinationStatus || "", "Task created")}
                  </Link>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              {selected.hasAttachment && onOpenMarkupStudio && (
                <AppButton
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenMarkupStudio(toLegacyDrawing(selected))}
                >
                  <PenTool className="h-3.5 w-3.5 mr-1 text-primary" />
                  Markup &amp; compare
                </AppButton>
              )}
              {primaryActionBtn}
              {canDelete && (
                <AppButton
                  variant="outline"
                  size="sm"
                  onClick={() => setTrashTarget(toLegacyDrawing(selected))}
                  className="border-danger-border text-danger-text hover:bg-danger-soft"
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  Trash
                </AppButton>
              )}
            </div>
          </div>

          {/* 5-Column Fact Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 border-t border-border bg-sunken/30 text-xs">
            <div className="px-4 py-2.5 border-b lg:border-b-0 border-r border-border">
              <span className="text-muted-foreground block">Project &amp; building</span>
              <span className="font-semibold text-foreground">
                {[selected.projectName, selected.buildingName].filter(Boolean).join(" · ") || "—"}
              </span>
            </div>
            <div className="px-4 py-2.5 border-b lg:border-b-0 lg:border-r border-border">
              <span className="text-muted-foreground block">Discipline &amp; consultant</span>
              <span className="font-semibold text-foreground">
                {[selected.disciplineName, selected.consultantName].filter(Boolean).join(" · ") || "—"}
              </span>
            </div>
            <div className="px-4 py-2.5 border-b lg:border-b-0 border-r border-border">
              <span className="text-muted-foreground block">Track start date</span>
              <span className="font-mono font-semibold text-foreground">
                {selected.plannedSubmissionDate ? designDate(selected.plannedSubmissionDate) : "—"}
              </span>
            </div>
            <div className="px-4 py-2.5 border-b lg:border-b-0 lg:border-r border-border">
              <span className="text-muted-foreground block">Approval SLA target</span>
              <span className="font-mono font-semibold text-foreground">
                {selected.plannedApprovalDate ? designDate(selected.plannedApprovalDate) : "—"}
              </span>
            </div>
            <div className="px-4 py-2.5 col-span-2 lg:col-span-1">
              <span className="text-muted-foreground block">Owner &amp; floors</span>
              <span className="font-semibold text-foreground">
                {[
                  dInfo.design_owner_name || "Unassigned",
                  Array.isArray(dInfo.floors) && dInfo.floors.length > 0
                    ? dInfo.floors.map((fl: any) => fl.code).join(", ")
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          </div>
        </div>

        {loadingDetail ? (
          <div className="bg-surface border border-border rounded-xl p-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading approval workspace…" /></div>
          </div>
        ) : (
          <div className="bg-surface border border-border rounded-xl shadow-xs">
            {/* Section Tabs (Review first, then Approve) */}
            <div className="flex items-center gap-1 overflow-x-auto border-b border-border px-3 py-2 bg-sunken/30 rounded-t-xl">
              {[
                {
                  id: "REVIEW" as const,
                  label: selected.hasAttachment
                    ? "1. Drawing preview & specifications"
                    : "1. Attach sheet & specifications",
                  icon: Eye,
                  dot: false,
                },
                {
                  id: "DECISION" as const,
                  label: "2. Approval decision & handover",
                  icon: ShieldCheck,
                  dot: selected.hasAttachment && selected.currentStatus === "UNDER_REVIEW",
                },
                {
                  id: "REVISIONS" as const,
                  label: `3. Revisions & notes (${revisions.length})`,
                  icon: Layers,
                  dot: false,
                },
                {
                  id: "AUDIT" as const,
                  label: `4. Audit history (${fieldAuditLogs.length})`,
                  icon: History,
                  dot: false,
                },
              ].map((tb) => {
                const Icon = tb.icon;
                const active = centerTab === tb.id;
                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => setCenterTab(tb.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-sunken hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tb.label}</span>
                    {tb.dot && (
                      <span
                        className={`h-2 w-2 rounded-full ${active ? "bg-primary-foreground" : "bg-warning"}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="p-4 sm:p-5">
              {/* TAB 1 (DEFAULT): DRAWING PREVIEW & SPECIFICATIONS */}
              {centerTab === "REVIEW" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    {/* Left 8 Cols: Drawing Preview / Missing Upload */}
                    <div className="xl:col-span-8 space-y-4">
                      {!selected.hasAttachment || !currentRev ? (
                        <div
                          ref={attachSectionRef}
                          className="rounded-xl border border-danger-border bg-danger-soft/20 p-6 space-y-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <div className="h-10 w-10 rounded-lg bg-danger-soft text-danger-text border border-danger-border flex items-center justify-center shrink-0">
                                <AlertCircle className="h-5 w-5" />
                              </div>
                              <div>
                                <h3 className="text-sm font-bold text-danger-text">Drawing is Missing</h3>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  No sheet has been uploaded for this scheduled approval
                                  {selected.plannedSubmissionDate ? ` (Track date: ${designDate(selected.plannedSubmissionDate)})` : ""}.
                                  Attach the PDF / drawing sheet below to activate Approval Review.
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                            <label className="block space-y-1 text-xs">
                              <span className="font-semibold text-foreground">Drawing sheet (PDF / Image / DWG) *</span>
                              <input
                                type="file"
                                accept=".pdf,.dwg,.dxf,.zip,.png,.jpg,.jpeg,.tif,.tiff"
                                onChange={(e) => setAttachFile(e.target.files?.[0] || null)}
                                className="w-full rounded-lg border border-border bg-surface p-2 text-xs"
                              />
                            </label>
                            <label className="block space-y-1 text-xs">
                              <span className="font-semibold text-foreground">Companion CAD (.DWG / .DXF · optional)</span>
                              <input
                                type="file"
                                accept=".dwg,.dxf,.zip"
                                onChange={(e) => setAttachCadFile(e.target.files?.[0] || null)}
                                className="w-full rounded-lg border border-border bg-surface p-2 text-xs"
                              />
                            </label>
                          </div>
                          <div className="space-y-1 text-xs">
                            <label className="font-semibold text-foreground">Submission notes (optional)</label>
                            <input
                              type="text"
                              value={attachSummary}
                              onChange={(e) => setAttachSummary(e.target.value)}
                              placeholder="First issue / revision note"
                              className="w-full h-9 rounded-lg border border-border bg-surface px-3 text-xs"
                            />
                          </div>
                          <div className="flex justify-end">
                            <AppButton
                              size="sm"
                              isLoading={submitting}
                              disabled={!attachFile}
                              onClick={() => void handleAttachOrResubmit()}
                            >
                              <Upload className="h-3.5 w-3.5 mr-1" />
                              Attach Drawing &amp; Start Approval
                            </AppButton>
                          </div>
                        </div>
                      ) : (
                        <>
                          {previewableFile ? (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-foreground flex items-center gap-1.5 truncate">
                                  <FileText className="h-4 w-4 text-primary shrink-0" />
                                  <span className="truncate">{previewableFile.file_name}</span>
                                </span>
                                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenFileView(selected, previewableFile.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface hover:bg-sunken font-semibold text-foreground cursor-pointer"
                                  >
                                    <ExternalLink className="h-3 w-3 text-primary" />
                                    <span>View Drawing</span>
                                  </button>
                                  <a
                                    href={`/api/proxy-attachment/${previewableFile.id}?download=1`}
                                    download={previewableFile.file_name}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
                                  >
                                    <Download className="h-3 w-3" />
                                    <span>Download</span>
                                  </a>
                                </div>
                              </div>
                              <div className="border border-border rounded-lg overflow-hidden bg-sunken/30 h-[420px] xl:h-[520px] flex items-center justify-center">
                                {isImagePreview ? (
                                  <img
                                    src={`/api/proxy-attachment/${previewableFile.id}`}
                                    alt={previewableFile.file_name}
                                    className="w-full h-full object-contain"
                                  />
                                ) : (
                                  <iframe
                                    src={`/api/proxy-attachment/${previewableFile.id}`}
                                    title={previewableFile.file_name}
                                    className="w-full h-full border-0"
                                  />
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="p-6 rounded-lg border border-border bg-sunken/40 text-center space-y-2 text-xs">
                              <p className="font-semibold text-foreground">CAD / Binary Attachment ({revFiles[0]?.file_name})</p>
                              {revFiles[0]?.id && (
                                <a
                                  href={`/api/proxy-attachment/${revFiles[0].id}?download=1`}
                                  download={revFiles[0].file_name}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold"
                                >
                                  <Download className="h-3.5 w-3.5" /> Download file
                                </a>
                              )}
                            </div>
                          )}

                          {revFiles.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              {revFiles.map((f: any) => (
                                <div key={f.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border bg-background text-xs">
                                  <div className="min-w-0 flex items-center gap-2">
                                    <span className="px-1.5 py-0.5 rounded bg-accent-soft text-primary font-semibold shrink-0">
                                      {f.file_role === "CAD_DWG" ? "CAD" : "Sheet"}
                                    </span>
                                    <span className="truncate font-medium text-foreground">{f.file_name}</span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenFileView(selected, f.id)}
                                      className="text-primary hover:underline font-semibold cursor-pointer"
                                    >
                                      View
                                    </button>
                                    <a
                                      href={`/api/proxy-attachment/${f.id}?download=1`}
                                      download={f.file_name}
                                      className="text-primary hover:underline font-semibold"
                                    >
                                      Download
                                    </a>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* Right 4 Cols: Drawing Specifications & Track Dates + GFC Status */}
                    <div className="xl:col-span-4 space-y-4">
                      <div className="bg-sunken/30 border border-border rounded-xl p-4 space-y-2.5 text-xs">
                        <h3 className="text-sm font-semibold text-foreground">Drawing specifications &amp; track dates</h3>
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <span className="text-muted-foreground block">Project</span>
                            <span className="font-semibold text-foreground">{selected.projectName}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Building / discipline</span>
                            <span className="font-semibold text-foreground">
                              {[selected.buildingName, selected.disciplineName].filter(Boolean).join(" · ") || "—"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Track start date</span>
                            <span className="font-mono font-semibold text-foreground">
                              {selected.plannedSubmissionDate ? designDate(selected.plannedSubmissionDate) : "—"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Approval SLA target</span>
                            <span className="font-mono font-semibold text-foreground">
                              {selected.plannedApprovalDate ? designDate(selected.plannedApprovalDate) : "—"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Consultant</span>
                            <span className="font-semibold text-foreground">{selected.consultantName || "—"}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Reference no.</span>
                            <span className="font-mono font-semibold text-foreground">{selected.referenceNumber || "—"}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Design owner</span>
                            <span className="font-semibold text-foreground">{dInfo.design_owner_name || "—"}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Submitted</span>
                            <span className="font-semibold text-foreground">{selected.submittedAt ? designDate(selected.submittedAt) : "Not uploaded"}</span>
                          </div>
                        </div>
                        {Array.isArray(dInfo.floors) && dInfo.floors.length > 0 && (
                          <div className="pt-2 border-t border-border flex flex-wrap items-center gap-1">
                            <span className="text-muted-foreground mr-1">Floors:</span>
                            {dInfo.floors.map((fl: any) => (
                              <span key={fl.id} className="px-1.5 py-0.5 rounded bg-surface border border-border font-mono font-semibold">
                                {fl.code}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="bg-sunken/30 border border-border rounded-xl p-4 space-y-3 text-xs">
                        <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                          <FileCheck2 className="h-4 w-4 text-success-text" />
                          <span>GFC &amp; Design task status</span>
                        </h3>
                        {tracker ? (
                          <div className="p-3 rounded-lg bg-info-soft/40 border border-info-border space-y-1">
                            <div className="font-semibold text-foreground">
                              Design task: {tracker.task_code || selected.taskCode || "Created"}
                            </div>
                            <div className="text-muted-foreground">
                              Status:{" "}
                              <strong className="text-foreground">
                                {statusLabel(tracker.coordination_status_code, tracker.coordination_status_code)}
                              </strong>
                            </div>
                            <Link
                              href={`/design/tasks?drawing=${encodeURIComponent(selected.drawingId)}`}
                              className="inline-flex items-center gap-1 text-primary font-semibold hover:underline pt-1"
                            >
                              <span>Open in Design tasks</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </div>
                        ) : (
                          <div className="text-muted-foreground">
                            Design task will be created automatically once {selected.displayRev} is approved (Code A or Code B).
                          </div>
                        )}

                        {selected.currentStatus === "APPROVED" && (
                          <AppButton className="w-full" isLoading={submitting} onClick={() => void handleReleaseGfc()}>
                            Finalize GFC release
                          </AppButton>
                        )}
                        {selected.currentStatus === "GFC" && currentRev?.qr_code_token && (
                          <Link
                            href={`/design/verify/${currentRev.qr_code_token}`}
                            target="_blank"
                            className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-success-border bg-success-soft text-success-text font-semibold"
                          >
                            <QrCode className="h-4 w-4" />
                            <span>Open GFC verification certificate</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Review-First Proceed Footer */}
                  {selected.hasAttachment && selected.currentStatus === "UNDER_REVIEW" && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border text-xs">
                      <span className="text-muted-foreground">
                        Review checklist: Sheet attached · Track dates &amp; specifications verified
                      </span>
                      <AppButton size="sm" onClick={() => setCenterTab("DECISION")}>
                        <span>Proceed to Approval decision</span>
                        <ArrowRight className="h-3.5 w-3.5 ml-1" />
                      </AppButton>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: APPROVAL DECISION & HANDOVER (FULL WIDTH) */}
              {centerTab === "DECISION" && (
                <div ref={decisionSectionRef} className="space-y-4">
                  {!selected.hasAttachment ? (
                    <div className="p-4 rounded-xl bg-danger-soft/30 border border-danger-border flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="font-semibold text-danger-text">
                        Drawing is Missing — attach the sheet first before recording an approval decision.
                      </span>
                      <AppButton size="sm" variant="outline" onClick={() => setCenterTab("REVIEW")}>
                        <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                        Go to Drawing preview to attach sheet
                      </AppButton>
                    </div>
                  ) : selected.currentStatus === "UNDER_REVIEW" ? (
                    <>
                      {/* 4-Col Horizontal Decision Selector */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {APPROVAL_CODES.map((c) => {
                          const active = code === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setCode(c.id)}
                              className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                                active
                                  ? `${c.tone} ring-2 ring-primary font-semibold`
                                  : "border-border bg-background text-muted-foreground hover:bg-sunken hover:text-foreground"
                              }`}
                            >
                              <div className="text-xs font-semibold">{c.label}</div>
                              <div className="text-[11px] opacity-85 mt-0.5 font-normal">{c.desc}</div>
                            </button>
                          );
                        })}
                      </div>

                      {/* 2-Col Split: Remarks & Flags (5 cols) + Multi-Select Handover (7 cols) */}
                      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
                        <div className={`${code === "A" || code === "B" ? "xl:col-span-5" : "xl:col-span-12"} rounded-lg border border-border bg-sunken/30 p-4 space-y-4 text-xs`}>
                          <div className="space-y-1">
                            <label className="font-semibold text-foreground">
                              Remarks {code && code !== "A" ? <span className="text-danger-text">*</span> : null}
                            </label>
                            <textarea
                              rows={3}
                              value={remarks}
                              onChange={(e) => setRemarks(e.target.value)}
                              placeholder="Review decision summary…"
                              className="w-full rounded-lg border border-border bg-surface p-2.5 text-xs resize-none"
                            />
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-foreground flex items-center gap-1">
                                <MessageSquare className="h-3.5 w-3.5" />
                                Review comments {openOnCurrent.length > 0 ? `(${openOnCurrent.length} open)` : ""}
                              </span>
                              <button
                                type="button"
                                onClick={() => setNewComments((l) => [...l, { text: "", severity: "MEDIUM", category: "DESIGN" }])}
                                className="text-primary font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" /> Add comment
                              </button>
                            </div>
                            {newComments.map((c, i) => (
                              <div key={i} className="flex flex-wrap sm:flex-nowrap gap-1.5">
                                <input
                                  value={c.text}
                                  onChange={(e) => setNewComments((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                                  placeholder="Comment…"
                                  className="flex-1 min-w-[160px] rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
                                />
                                <select
                                  value={c.severity}
                                  onChange={(e) => setNewComments((l) => l.map((x, j) => (j === i ? { ...x, severity: e.target.value as Severity } : x)))}
                                  className="rounded border border-border bg-surface px-2 py-1.5 text-xs"
                                >
                                  <option value="LOW">Low</option>
                                  <option value="MEDIUM">Med</option>
                                  <option value="HIGH">High</option>
                                  <option value="BLOCKER">Blocker</option>
                                </select>
                                <button
                                  type="button"
                                  aria-label="Remove review comment"
                                  onClick={() => setNewComments((l) => l.filter((_, j) => j !== i))}
                                  className="px-2 py-1.5 rounded border border-danger-border text-danger-text hover:bg-danger-soft text-xs font-medium cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            ))}
                          </div>

                          {(code === "A" || code === "B") && (
                            <div className="space-y-2 pt-3 border-t border-border">
                              <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={reapprovalRequired} onChange={(e) => setReapprovalRequired(e.target.checked)} />
                                <span>Require re-approval on future revisions</span>
                              </label>
                              <label className="flex items-center gap-2 font-semibold text-success-text cursor-pointer">
                                <input type="checkbox" checked={finalizeGfcOnApprove} onChange={(e) => setFinalizeGfcOnApprove(e.target.checked)} />
                                <span>Also finalize GFC release immediately</span>
                              </label>
                            </div>
                          )}
                        </div>

                        {(code === "A" || code === "B") && (
                          <div className="xl:col-span-7">
                            <DepartmentTeamSelector
                              departments={(detail?.departments || []) as { id: string; code: string; name: string }[]}
                              teamCandidates={(detail?.teamCandidates || []) as TeamCandidateItem[]}
                              selectedSendingDeptIds={selectedSendingDeptIds}
                              onChangeSendingDeptIds={setSelectedSendingDeptIds}
                              selectedReceivingDeptIds={selectedReceivingDeptIds}
                              onChangeReceivingDeptIds={setSelectedReceivingDeptIds}
                              senderTeamIds={senderTeamIds}
                              onChangeSenderTeamIds={setSenderTeamIds}
                              receiverTeamIds={receiverTeamIds}
                              onChangeReceiverTeamIds={setReceiverTeamIds}
                              transferScopeNote={transferScopeNote}
                              onChangeTransferScopeNote={setTransferScopeNote}
                            />
                          </div>
                        )}
                      </div>

                      {/* Submit Footer */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border text-xs">
                        <div className="flex flex-wrap items-center gap-3">
                          <AppButton variant="outline" size="sm" onClick={() => setCenterTab("REVIEW")}>
                            <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                            Back to Drawing preview &amp; specs
                          </AppButton>
                          {(code === "A" || code === "B") && (
                            <span className="text-muted-foreground">
                              Handover: <strong className="text-foreground">{sendDeptLabels}</strong> ({senderTeamIds.length}) →{" "}
                              <strong className="text-foreground">{recvDeptLabels}</strong> ({receiverTeamIds.length})
                            </span>
                          )}
                        </div>
                        <AppButton isLoading={submitting} onClick={() => void handleRecordDecision()}>
                          Submit decision
                        </AppButton>
                      </div>
                    </>
                  ) : (
                    <div className="rounded-xl border border-border bg-sunken/30 p-5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-sm text-foreground">
                            Current status: {approvalStatusLabel(selected)}
                          </div>
                          <div className="text-muted-foreground mt-0.5">
                            {selected.currentStatus === "RETURNED"
                              ? "Returned for next revision. Upload the corrected sheet in Revisions & notes."
                              : tracker
                              ? `Handed over to Design task ${tracker.task_code || selected.taskCode || ""}.`
                              : "Review cycle recorded for the current revision."}
                          </div>
                        </div>
                        {selected.currentStatus === "APPROVED" ? (
                          <AppButton size="sm" isLoading={submitting} onClick={() => void handleReleaseGfc()}>
                            Finalize GFC release
                          </AppButton>
                        ) : selected.currentStatus === "RETURNED" ? (
                          <AppButton size="sm" onClick={() => setCenterTab("REVISIONS")}>
                            <Upload className="h-3.5 w-3.5 mr-1" />
                            Go to Revisions &amp; notes
                          </AppButton>
                        ) : selected.taskCode ? (
                          <Link
                            href={`/design/tasks?drawing=${encodeURIComponent(selected.drawingId)}`}
                            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
                            <span>Open Design task ({selected.taskCode})</span>
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: REVISIONS & NOTES */}
              {centerTab === "REVISIONS" && (
                  <div className="space-y-4">
                    {(selected.currentStatus === "RETURNED" || (selected.currentStatus === "GFC" && showPostGfcRevise)) && (
                      <div ref={attachSectionRef} className="p-4 rounded-xl border border-warning-border bg-warning-soft/20 space-y-3 text-xs">
                        <div className="font-semibold text-foreground">
                          Submit next revision (R{(currentRev?.rev_no ?? 0) + 1}) for Approval
                        </div>
                        {openOnCurrent.length > 0 && (
                          <div className="space-y-2">
                            <div className="font-semibold text-warning-text">Respond to open review comments:</div>
                            {openOnCurrent.map((c: any) => (
                              <div key={c.id} className="p-2.5 rounded-lg bg-surface border border-border space-y-1.5">
                                <div className="font-medium text-foreground">
                                  #{c.comment_number} · {c.severity} · {c.comment_text}
                                </div>
                                <input
                                  type="text"
                                  value={responses[c.id] || ""}
                                  onChange={(e) => setResponses((prev) => ({ ...prev, [c.id]: e.target.value }))}
                                  placeholder="How was this comment resolved?"
                                  className="w-full h-8 rounded border border-border bg-background px-2.5 text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="file"
                            accept=".pdf,.dwg,.dxf,.zip,.png,.jpg,.jpeg,.tif,.tiff"
                            onChange={(e) => setAttachFile(e.target.files?.[0] || null)}
                            className="rounded-lg border border-border bg-surface p-2 text-xs"
                          />
                          <input
                            type="file"
                            accept=".dwg,.dxf,.zip"
                            onChange={(e) => setAttachCadFile(e.target.files?.[0] || null)}
                            className="rounded-lg border border-border bg-surface p-2 text-xs"
                          />
                        </div>
                        <input
                          type="text"
                          value={attachSummary}
                          onChange={(e) => setAttachSummary(e.target.value)}
                          placeholder="Revision change summary"
                          className="w-full h-9 rounded-lg border border-border bg-surface px-3 text-xs"
                        />
                        <div className="flex justify-end">
                          <AppButton size="sm" isLoading={submitting} disabled={!attachFile} onClick={() => void handleAttachOrResubmit()}>
                            <Upload className="h-3.5 w-3.5 mr-1" /> Submit R{(currentRev?.rev_no ?? 0) + 1} for Approval
                          </AppButton>
                        </div>
                      </div>
                    )}

                    {selected.currentStatus === "GFC" && !showPostGfcRevise && (
                      <div className="flex justify-end">
                        <AppButton variant="outline" size="sm" onClick={() => setShowPostGfcRevise(true)}>
                          <Upload className="h-3.5 w-3.5 mr-1" /> Issue post-GFC revision
                        </AppButton>
                      </div>
                    )}

                    {revisions.length === 0 ? (
                      <div className="py-8 text-center text-xs text-muted-foreground">No revisions uploaded yet (Drawing is Missing).</div>
                    ) : (
                      revisions.map((r: any) => (
                        <div key={r.id} className="p-3.5 rounded-lg border border-border bg-sunken/30 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-accent-soft text-primary font-mono font-semibold">R{r.rev_no}</span>
                              {!r.is_superseded && (
                                <span className="px-2 py-0.5 rounded-full bg-info-soft text-info-text font-semibold">Current</span>
                              )}
                              {r.is_gfc && (
                                <span className="px-2 py-0.5 rounded-full bg-success-soft text-success-text font-semibold">GFC</span>
                              )}
                              <span className="font-medium text-foreground">{r.submitted_by_name || "Designer"}</span>
                            </div>
                            <span className="text-muted-foreground">{fmtDateTime(r.submitted_at)}</span>
                          </div>
                          {r.change_summary && <p className="text-muted-foreground">{r.change_summary}</p>}
                          {(r.dmac_review_steps || []).length > 0 && (
                            <div className="space-y-1 pt-1 border-t border-border/60">
                              {r.dmac_review_steps.map((s: any) => (
                                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-foreground">
                                    Step {s.step_order} ({s.role_type}): Code {s.decision_code || "Pending"}
                                  </span>
                                  <span className="text-muted-foreground">{s.remarks || "—"}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {centerTab === "AUDIT" && (
                  <div className="space-y-2 text-xs max-h-[420px] overflow-y-auto pr-1">
                    {fieldAuditLogs.length === 0 ? (
                      <div className="py-8 text-center text-muted-foreground">No audit entries logged yet.</div>
                    ) : (
                      fieldAuditLogs.map((a) => (
                        <div key={a.id} className="p-2.5 rounded-lg border border-border bg-sunken/30 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              {a.fieldLabel || a.action.replace(/_/g, " ")}
                              <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">R{a.revisionNo}</span>
                            </span>
                            <span className="text-muted-foreground">{fmtDateTime(a.createdAt)}</span>
                          </div>
                          {(a.oldDisplay !== null || a.newDisplay !== null) && (
                            <div className="text-muted-foreground">
                              {a.oldDisplay && a.oldDisplay !== "—" ? `${a.oldDisplay} → ` : ""}
                              <span className="text-foreground font-medium">{a.newDisplay || "—"}</span>
                            </div>
                          )}
                          {a.reason && <div className="text-[11px] text-muted-foreground">{a.reason}</div>}
                          {a.actorName && (
                            <div className="text-[11px] text-muted-foreground">
                              By {a.actorName}
                              {a.actorDepartmentName ? ` (${a.actorDepartmentName})` : ""}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
          </div>
        )}

        <DesignTrashConfirmModal
          drawing={trashTarget}
          busy={trashing}
          onClose={() => !trashing && setTrashTarget(null)}
          onConfirm={handleConfirmTrashDrawing}
        />
      </div>
    );
  }

  // ==================== MASTER QUEUE LIST VIEW ====================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Review and approve uploaded drawings first. Approved drawings automatically create Design Tasks.
        </p>
        <AppButton variant="outline" size="sm" onClick={() => void loadQueue()} isLoading={loading}>
          <RefreshCw className="h-3.5 w-3.5 mr-1" />
          Refresh queue
        </AppButton>
      </div>

      <MetricStrip items={metricItems} columns={5} />

      <UniversalFilterBar
        searchValue={searchQuery}
        onSearchChange={(val) => { setPage(1); setSearchQuery(val); }}
        searchPlaceholder="Search drawing code, title, project, consultant or task…"
        searchAriaLabel="Search approvals review queue"
        activeFilterCount={totalActiveFilterCount}
        onResetFilters={() => {
          setSelectedStatusFilters([]);
          setSelectedDisciplineFilters([]);
          setSelectedProjectFilters([]);
          setSearchQuery("");
          setPage(1);
        }}
        showingCount={filteredRows.length}
        totalCount={rows.length}
        countLabel="approvals"
        filters={
          <>
            <DesignMultiSelectDropdown
              label="Approval status"
              icon={<Clock className="h-3.5 w-3.5" />}
              options={statusOptions}
              selectedValues={selectedStatusFilters}
              onChange={(vals) => { setPage(1); setSelectedStatusFilters(vals); }}
              placeholder="All statuses"
              showSearch={false}
            />
            <DesignMultiSelectDropdown
              label="Discipline"
              icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              options={disciplineOptions}
              selectedValues={selectedDisciplineFilters}
              onChange={(vals) => { setPage(1); setSelectedDisciplineFilters(vals); }}
              placeholder={`All Disciplines (${disciplines.length})`}
            />
            <DesignMultiSelectDropdown
              label="Projects"
              icon={<Building className="h-3.5 w-3.5" />}
              options={projectOptions}
              selectedValues={selectedProjectFilters}
              onChange={(vals) => { setPage(1); setSelectedProjectFilters(vals); }}
              placeholder={`All Projects (${uniqueProjects.length})`}
            />
          </>
        }
      />

      <AppTableContainer>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-sunken/50 border-b border-border text-[11.5px] font-semibold text-muted-foreground">
              <th className="p-3">Drawing</th>
              <th className="p-3">Project · Discipline</th>
              <th className="p-3">Track Date &amp; SLA</th>
              <th className="p-3">Attachment</th>
              <th className="p-3">Approval Status</th>
              <th className="p-3">Design Task</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-10 text-center text-muted-foreground">
                  Loading Design Approvals…
                </td>
              </tr>
            ) : pagedRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-10 text-center text-muted-foreground">
                  No drawing approvals match the selected filters.
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => (
                <tr
                  key={row.drawingId}
                  onClick={() => void loadDetailForRow(row)}
                  className="hover:bg-sunken/30 transition-colors cursor-pointer"
                >
                  <td className="p-3 min-w-[210px]">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-foreground bg-sunken px-1.5 py-0.5 rounded border border-border">
                        {row.drawingNumber}
                      </span>
                      <span className="font-mono font-semibold text-primary bg-info-soft px-1.5 py-0.5 rounded">
                        {row.displayRev}
                      </span>
                    </div>
                    <div className="font-semibold text-foreground mt-1 line-clamp-1">{row.title}</div>
                  </td>

                  <td className="p-3 whitespace-nowrap">
                    <div className="font-medium text-foreground flex items-center gap-1">
                      <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span>{row.projectName}</span>
                    </div>
                    <div className="text-muted-foreground mt-0.5">
                      {[row.buildingName, row.disciplineName].filter(Boolean).join(" · ")}
                    </div>
                  </td>

                  <td className="p-3 whitespace-nowrap">
                    <div className="font-mono text-foreground">
                      {row.plannedSubmissionDate ? designDate(row.plannedSubmissionDate) : "—"}
                    </div>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold mt-1 ${SLA_BADGE[row.approvalSlaCode]}`}>
                      {row.approvalSlaLabel}
                    </span>
                  </td>

                  <td className="p-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {row.hasAttachment && row.primaryFileId ? (
                      <button
                        type="button"
                        onClick={() => handleOpenFileView(row, row.primaryFileId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground font-semibold cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5 text-primary" />
                        <span>View Drawing</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-danger-soft text-danger-text border border-danger-border font-semibold">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>Drawing is Missing</span>
                      </span>
                    )}
                  </td>

                  <td className="p-3 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-semibold ${STATUS_BADGE[row.currentStatus] || STATUS_BADGE.NOT_SUBMITTED}`}>
                      {approvalStatusLabel(row)}
                    </span>
                  </td>

                  <td className="p-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {row.taskCode ? (
                      <Link
                        href={`/design/tasks?drawing=${encodeURIComponent(row.drawingId)}`}
                        className="inline-flex flex-col text-xs hover:underline"
                      >
                        <span className="font-mono font-semibold text-primary">{row.taskCode}</span>
                        <span className="text-muted-foreground">
                          {statusLabel(row.taskCoordinationStatus || "", "Active")}
                        </span>
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Created after approval</span>
                    )}
                  </td>

                  <td className="p-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {row.hasAttachment && onOpenMarkupStudio && (
                        <AppButton
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenMarkupStudio(toLegacyDrawing(row))}
                        >
                          <PenTool className="h-3.5 w-3.5 text-primary" />
                        </AppButton>
                      )}
                      <AppButton
                        size="sm"
                        variant={row.hasAttachment ? "primary" : "outline"}
                        onClick={() => void loadDetailForRow(row)}
                      >
                        {!row.hasAttachment ? (
                          <>
                            <Upload className="h-3.5 w-3.5 mr-1" />
                            <span>Attach Drawing</span>
                          </>
                        ) : row.currentStatus === "UNDER_REVIEW" ? (
                          <span>Review / Approve</span>
                        ) : row.currentStatus === "APPROVED" ? (
                          <span>Finalize GFC</span>
                        ) : row.currentStatus === "RETURNED" ? (
                          <span>Submit Revision</span>
                        ) : (
                          <span>Open</span>
                        )}
                      </AppButton>
                      {canDelete && (
                        <AppButton
                          variant="ghost"
                          size="sm"
                          onClick={() => setTrashTarget(toLegacyDrawing(row))}
                          className="text-danger-text hover:bg-danger-soft"
                          aria-label={`Trash ${row.drawingNumber}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </AppButton>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </AppTableContainer>

      {filteredRows.length > 0 && (
        <div className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
          <AppPagination
            mode="paged"
            page={page}
            pageSize={pageSize}
            totalItems={filteredRows.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            label="approvals"
          />
        </div>
      )}

      <DesignTrashConfirmModal
        drawing={trashTarget}
        busy={trashing}
        onClose={() => !trashing && setTrashTarget(null)}
        onConfirm={handleConfirmTrashDrawing}
      />
    </div>
  );
};
