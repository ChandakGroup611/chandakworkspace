"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { DrawingItem } from "../types";
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  FileText,
  Plus,
  Trash2,
  Upload,
  QrCode,
  History,
  Loader2,
  Eye,
  Download,
  ExternalLink,
  Layers,
  Building2,
  UserCheck,
  Calendar,
  PenTool,
  Send,
  FileCheck2,
  RotateCcw,
} from "lucide-react";
import { toast } from "react-toastify";
import { TransactionFormLayout } from "./DesignTransactionLayout";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { designDate } from "../utils/designDate";
import {
  fetchDrawingDetailAction,
  reviewDrawingRevisionAction,
  releaseDrawingGfcAction,
  submitDrawingRevisionAction,
  type ReviewCode,
} from "@/lib/actions/dmac-drawings";
import { recordReceiverDrawingViewedAction } from "@/lib/actions/drawing-coordination";

interface ReviewApprovalModalProps {
  drawing: DrawingItem | null;
  isOpen: boolean;
  onClose: () => void;
  /** Called after a review, resubmission or GFC release was saved on the server. */
  onReviewRecorded: () => void;
  onOpenMarkupStudio?: (drawing: DrawingItem) => void;
}

type Severity = "LOW" | "MEDIUM" | "HIGH" | "BLOCKER";
type Category = "DESIGN" | "COORDINATION" | "COMPLIANCE" | "DRAFTING";

const CODES: { id: ReviewCode; label: string; desc: string; tone: string }[] = [
  { id: "A", label: "Approve (code A)", desc: "Approved cleanly with no comments. Ready for Final GFC Release.", tone: "border-success-border bg-success-soft text-success-text" },
  { id: "B", label: "Approve w/ comments (code B)", desc: "Approved with minor remarks to carry into the next issue.", tone: "border-success-border bg-success-soft text-success-text" },
  { id: "C", label: "Request resubmit (code C)", desc: "Returned to design team with comments; next revision required.", tone: "border-warning-border bg-warning-soft text-warning-text" },
  { id: "D", label: "Reject (code D)", desc: "Rejected / not acceptable; designer must re-upload corrected revision.", tone: "border-danger-border bg-danger-soft text-danger-text" },
];

const STATUS_LABEL: Record<string, string> = {
  NOT_SUBMITTED: "Not submitted",
  UNDER_REVIEW: "Pending review decision",
  RETURNED: "Returned / Resubmit required",
  APPROVED: "Approved · Ready for Final GFC",
  GFC: "Approval complete (GFC Released)",
};

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export const ReviewApprovalModal: React.FC<ReviewApprovalModalProps> = ({ drawing, isOpen, onClose, onReviewRecorded, onOpenMarkupStudio }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showSheetPreview, setShowSheetPreview] = useState(true);

  // Review form
  const [code, setCode] = useState<ReviewCode | null>(null);
  const [codeError, setCodeError] = useState(false);
  const [finalizeGfcOnApprove, setFinalizeGfcOnApprove] = useState(false);
  const codePickerRef = useRef<HTMLDivElement>(null);
  const [remarks, setRemarks] = useState("");
  const [newComments, setNewComments] = useState<{ text: string; severity: Severity; category: Category }[]>([]);

  // Resubmission form
  const [file, setFile] = useState<File | null>(null);
  const [cadFile, setCadFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [cadPreviewUrl, setCadPreviewUrl] = useState<string | null>(null);
  const [changeSummary, setChangeSummary] = useState("");
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [showPostGfcRevise, setShowPostGfcRevise] = useState(false);

  const drawingId = drawing?.id || null;
  // Department Transfer / Scope & Sender-Receiver Team state (for Approval handoff)
  const [receivingDeptId, setReceivingDeptId] = useState<string>("");
  const [transferScopeNote, setTransferScopeNote] = useState<string>("");
  const [senderTeamIds, setSenderTeamIds] = useState<string[]>([]);
  const [receiverTeamIds, setReceiverTeamIds] = useState<string[]>([]);
  const [reapprovalRequired, setReapprovalRequired] = useState<boolean>(false);

  const loadedDrawingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!file) {
      setFilePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFilePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!cadFile) {
      setCadPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(cadFile);
    setCadPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cadFile]);

  const load = useCallback(async () => {
    if (!drawingId) return;
    setLoading(true);
    setLoadError(null);
    const res = await fetchDrawingDetailAction(drawingId);
    if (res.success) {
      setDetail(res.data);
      const tr = (res.data as any).tracker;
      const depts = ((res.data as any).departments || []) as { id: string; code: string; name: string }[];
      setReceivingDeptId(tr?.receiving_department_id || depts[0]?.id || "");
      setTransferScopeNote(tr?.transfer_scope_note || "");
      setSenderTeamIds(
        Array.isArray(tr?.sender_team_ids) && tr.sender_team_ids.length > 0
          ? tr.sender_team_ids
          : res.data.drawing?.design_owner_id
          ? [res.data.drawing.design_owner_id]
          : []
      );
      setReceiverTeamIds(Array.isArray(tr?.receiver_team_ids) ? tr.receiver_team_ids : []);
      setReapprovalRequired(Boolean(tr?.reapproval_required_on_revision));
      if (tr && (tr.coordination_status_code === "AWAITING_DRAWING_RECEIPT" || tr.coordination_status_code === "AWAITING_RE_RECEIPT")) {
        recordReceiverDrawingViewedAction({ drawingId, trackerId: tr.id })
          .then((vr) => {
            if (vr.success && vr.autoMarkedReceived) {
              toast.info("Drawing opened by Receiving Department — status automatically marked Received.");
              onReviewRecorded();
            }
          })
          .catch(() => {});
      }
    } else {
      setLoadError(res.error);
    }
    setLoading(false);
  }, [drawingId, onReviewRecorded]);

  useEffect(() => {
    if (!drawingId) {
      loadedDrawingIdRef.current = null;
      return;
    }
    const isNewDrawing = loadedDrawingIdRef.current !== drawingId;
    loadedDrawingIdRef.current = drawingId;
    if (isNewDrawing) {
      setCode(null);
      setCodeError(false);
      setFinalizeGfcOnApprove(false);
      setRemarks("");
      setNewComments([]);
      setFile(null);
      setCadFile(null);
      setChangeSummary("");
      setResponses({});
      setShowPostGfcRevise(false);
    }
    void load();
  }, [drawingId, load]);

  const status: string = detail?.drawing?.current_status || "";
  const dInfo: any = detail?.drawing || {};
  const revisions: any[] = useMemo(() => detail?.revisions || [], [detail]);
  const current = revisions.find((r) => !r.is_superseded) || revisions[revisions.length - 1];
  const revFiles: any[] = useMemo(() => current?.dmac_revision_files || [], [current]);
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
  const openOnCurrent = comments.filter((c) => current && c.revision_id === current.id && c.status === "OPEN");

  if (!isOpen || !drawing) return null;

  const done = async (message: string) => {
    toast.success(message);
    onReviewRecorded();
    onClose();
  };

  const handleRecordDecision = async () => {
    if (!code) {
      setCodeError(true);
      codePickerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return toast.info("Pick a review decision (Approve, Approve w/ Comments, Request Resubmit, or Reject).");
    }
    if (code !== "A" && !remarks.trim()) return toast.info(`Remarks are required for code ${code}.`);
    const filled = newComments.filter((c) => c.text.trim());
    if ((code === "C" || code === "D") && filled.length === 0 && openOnCurrent.length === 0) {
      return toast.info("Add at least one comment so the designer knows what to change.");
    }
    if ((code === "A" || code === "B") && ((detail?.departments || []).length > 0) && !receivingDeptId) {
      return toast.info("Select the Receiving Department scope to transfer this Design Task upon approval.");
    }
    setSubmitting(true);
    const res = await reviewDrawingRevisionAction({
      drawingId: drawing.id,
      revisionId: current?.id,
      decisionCode: code,
      remarks,
      receivingDepartmentId: code === "A" || code === "B" ? receivingDeptId || null : null,
      senderTeamIds: code === "A" || code === "B" ? senderTeamIds : undefined,
      receiverTeamIds: code === "A" || code === "B" ? receiverTeamIds : undefined,
      receiverLeadUserId: code === "A" || code === "B" ? receiverTeamIds[0] || null : null,
      transferScopeNote: code === "A" || code === "B" ? transferScopeNote.trim() || null : null,
      reapprovalRequiredOnRevision: code === "A" || code === "B" ? reapprovalRequired : undefined,
      comments: filled.map((c) => ({ commentText: c.text, severity: c.severity, category: c.category })),
    });
    if (!res.success) {
      setSubmitting(false);
      return toast.error(res.error);
    }

    const waiting = res.data?.status === "UNDER_REVIEW" && (res.data?.pendingSteps || 0) > 0;
    const taskSynced = res.data?.status === "APPROVED" && res.data?.taskSyncStatus === "SYNCED";
    const taskFailed = res.data?.status === "APPROVED" && res.data?.taskSyncStatus === "FAILED";

    if (res.data?.status === "APPROVED" && (code === "A" || code === "B") && finalizeGfcOnApprove) {
      const gfcRes = await releaseDrawingGfcAction(drawing.id);
      setSubmitting(false);
      onReviewRecorded();
      if (gfcRes.success) {
        toast.success(
          taskSynced
            ? `Code ${code} approved, GFC finalized (${gfcRes.data.revision}), and Design Tracking task generated.`
            : `Code ${code} approved and GFC finalized (${gfcRes.data.revision}).`
        );
      } else {
        toast.warning(`Approved (Code ${code}), but Final GFC release failed: ${gfcRes.error}`);
      }
      await load();
      return;
    }

    setSubmitting(false);
    if (taskFailed) {
      toast.warning(`Code ${code} recorded on R${current?.rev_no ?? ""}, but task generation failed: ${res.data?.taskSyncError || "Retry from Drawing Coordination Tracker."}`);
      onReviewRecorded();
      await load();
      return;
    }
    toast.success(
      waiting
        ? `Code ${code} recorded on R${current?.rev_no ?? ""}. Waiting for ${res.data!.pendingSteps} more reviewer(s) (stage ${res.data!.nextStage}).`
        : taskSynced
        ? `Approved (Code ${code}) on R${current?.rev_no ?? ""}. Design Tracking task generated — click Finalize GFC below to complete approval.`
        : res.data?.status === "RETURNED"
        ? `Code ${code} recorded — drawing returned for next revision.`
        : `Approved (Code ${code}) on R${current?.rev_no ?? ""}.`
    );
    onReviewRecorded();
    await load();
  };

  const handleRelease = async () => {
    setSubmitting(true);
    const res = await releaseDrawingGfcAction(drawing.id);
    setSubmitting(false);
    if (!res.success) return toast.error(res.error);
    toast.success(`${res.data.revision} finalized for construction (GFC). Approval cycle complete!`);
    onReviewRecorded();
    await load();
  };

  const handleResubmit = async () => {
    if (!file) return toast.info("Attach the revised sheet (PDF).");
    const missing = openOnCurrent.filter((c) => !String(responses[c.id] || "").trim());
    if (missing.length) return toast.info(`Answer comment #${missing.map((c) => c.comment_number).join(", #")} first.`);
    const fd = new FormData();
    fd.append("drawingId", drawing.id);
    fd.append("file", file);
    if (cadFile) fd.append("cadFile", cadFile);
    fd.append("changeSummary", changeSummary);
    fd.append("responses", JSON.stringify(openOnCurrent.map((c) => ({ commentId: c.id, message: responses[c.id] }))));
    setSubmitting(true);
    const res = await submitDrawingRevisionAction(fd);
    setSubmitting(false);
    if (!res.success) return toast.error(res.error);
    toast.success(`${res.data.revision} submitted — ready for Approve / Reject decision.`);
    setFile(null);
    setCadFile(null);
    setChangeSummary("");
    setResponses({});
    setShowPostGfcRevise(false);
    onReviewRecorded();
    await load();
  };

  const primaryAction =
    status === "UNDER_REVIEW"
      ? {
          label:
            finalizeGfcOnApprove && (code === "A" || code === "B")
              ? "Approve & Finalize GFC"
              : code === "A"
              ? "Approve Drawing (Code A)"
              : code === "B"
              ? "Approve with Comments (Code B)"
              : code === "C"
              ? "Request Resubmission (Code C)"
              : code === "D"
              ? "Reject Drawing (Code D)"
              : "Record review decision",
          run: handleRecordDecision,
        }
      : status === "APPROVED"
      ? { label: "Finalize approval & issue GFC", run: handleRelease }
      : status === "RETURNED" || status === "NOT_SUBMITTED" || (status === "GFC" && showPostGfcRevise)
      ? { label: status === "NOT_SUBMITTED" ? "Submit R0 for review" : `Submit R${(current?.rev_no ?? -1) + 1} for Approval`, run: handleResubmit }
      : { label: "Done / close", run: async () => { onClose(); } };

  return (
    <TransactionFormLayout
      title={`Drawing review: ${drawing.code}`}
      badge={drawing.discipline}
      category="Drawing Control"
      icon={ShieldCheck}
      iconBg="bg-primary/15 text-primary border-primary/25"
      description={`Review codes A–D, comment responses and release for construction for ${drawing.project}.`}
      breadcrumbs={[{ label: "Drawing register", onClick: onClose }, { label: `Review: ${drawing.code}` }]}
      onBack={onClose}
      backLabel="Back to Drawing Register"
      onSave={primaryAction && !loading && !loadError ? (e?: React.FormEvent) => { e?.preventDefault(); void primaryAction.run(); } : undefined}
      saveLabel={primaryAction?.label}
      saveIcon={status === "RETURNED" || status === "NOT_SUBMITTED" ? Upload : status === "APPROVED" ? QrCode : ShieldCheck}
      isSubmitting={submitting}
    >
      <div className="space-y-6 max-w-7xl mx-auto w-full">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground p-6">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading the review record…
          </div>
        ) : loadError ? (
          <div className="p-4 rounded-lg border border-danger-border bg-danger-soft text-danger-text text-xs flex gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" /> {loadError}
          </div>
        ) : (
          <>
            {/* End-to-End 4-Stage Approval Stepper */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              {[
                {
                  step: 1,
                  label: "1. Sheet Submitted",
                  sub: status === "NOT_SUBMITTED" ? "Awaiting R0 upload" : `R${current?.rev_no ?? 0} uploaded`,
                  done: status !== "NOT_SUBMITTED",
                  active: status === "NOT_SUBMITTED",
                },
                {
                  step: 2,
                  label: "2. Review Decision",
                  sub:
                    status === "UNDER_REVIEW"
                      ? "Approve / Resubmit / Reject"
                      : status === "RETURNED"
                      ? "Returned · Upload next rev"
                      : status === "APPROVED" || status === "GFC"
                      ? "Passed (Code A/B)"
                      : "Waiting",
                  done: status === "APPROVED" || status === "GFC",
                  active: status === "UNDER_REVIEW" || status === "RETURNED",
                  warn: status === "RETURNED",
                },
                {
                  step: 3,
                  label: "3. Final GFC & Task Sync",
                  sub:
                    status === "APPROVED"
                      ? "Ready to issue GFC"
                      : status === "GFC"
                      ? "GFC Stamped"
                      : "Pending approval",
                  done: status === "GFC",
                  active: status === "APPROVED",
                },
                {
                  step: 4,
                  label: "4. Approval Complete",
                  sub: status === "GFC" ? "QR & Site Dispatch ready" : "Not finalized",
                  done: status === "GFC",
                  active: status === "GFC",
                },
              ].map((st) => (
                <div
                  key={st.step}
                  className={`p-2.5 rounded-lg border ${
                    st.done
                      ? "bg-success-soft/60 border-success-border text-success-text"
                      : (st as any).warn
                      ? "bg-warning-soft/70 border-warning-border text-warning-text"
                      : st.active
                      ? "bg-accent-soft border-primary/50 text-foreground"
                      : "bg-surface border-border text-muted-foreground"
                  }`}
                >
                  <div className="font-semibold flex items-center justify-between gap-1">
                    <span>{st.label}</span>
                    {st.done && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  </div>
                  <div className="text-xs opacity-85 mt-0.5">{st.sub}</div>
                </div>
              ))}
            </div>

            {/* Complete Drawing Details & Attached Sheets Card */}
            <AppCard className="border-border shadow-xs">
              <AppCardHeader className="bg-surface/50 border-b border-border pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-accent-soft text-primary font-mono text-xs font-semibold">
                        {dInfo.drawing_number || drawing.code}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-sunken border border-border font-mono text-xs font-semibold text-foreground">
                        {dInfo.display_rev || drawing.revision || "R0"}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          status === "APPROVED" || status === "GFC"
                            ? "bg-success-soft text-success-text border-success-border"
                            : status === "RETURNED"
                            ? "bg-danger-soft text-danger-text border-danger-border"
                            : "bg-warning-soft text-warning-text border-warning-border"
                        }`}
                      >
                        {STATUS_LABEL[status] || status || drawing.status}
                      </span>
                      {dInfo.is_overdue && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-danger-soft text-danger-text border border-danger-border">
                          Overdue ({dInfo.days_in_current_state}d)
                        </span>
                      )}
                    </div>
                    <AppCardTitle className="text-base font-semibold text-foreground break-words">
                      {dInfo.title || drawing.title}
                    </AppCardTitle>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onOpenMarkupStudio && (
                      <button
                        type="button"
                        onClick={() => onOpenMarkupStudio(drawing)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-sunken text-xs font-semibold text-foreground cursor-pointer"
                        title="Open interactive vector markup studio & revision compare"
                      >
                        <PenTool className="h-3.5 w-3.5 text-primary" />
                        <span>Markup &amp; Compare</span>
                      </button>
                    )}
                    {previewableFile && (
                      <button
                        type="button"
                        onClick={() => setShowSheetPreview((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-sunken text-xs font-semibold text-foreground cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5 text-primary" />
                        <span>{showSheetPreview ? "Hide Sheet Preview" : "Show Sheet Preview"}</span>
                      </button>
                    )}
                  </div>
                </div>
              </AppCardHeader>

              <AppCardContent className="p-5 space-y-4 text-xs">
                {/* Project, Building, Floors & Discipline Classification */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Fact
                    label="Target Project"
                    icon={<Building2 className="h-3.5 w-3.5 text-primary" />}
                    value={`${dInfo.project_name || drawing.project}${dInfo.project_code ? ` (${dInfo.project_code})` : ""}`}
                  />
                  <Fact
                    label="Building / Tower (Sub-project)"
                    icon={<Layers className="h-3.5 w-3.5 text-primary" />}
                    value={
                      dInfo.building_name || drawing.towerName
                        ? `${dInfo.building_name || drawing.towerName}${dInfo.building_code && dInfo.building_code !== "GEN" ? ` (${dInfo.building_code})` : ""}`
                        : "General / site-wide"
                    }
                  />
                  <Fact
                    label="Package / Engineering Discipline"
                    value={`${dInfo.department_name || drawing.discipline}${dInfo.department_code ? ` (${dInfo.department_code})` : ""}`}
                  />
                  <Fact
                    label="Sub-package"
                    value={dInfo.sub_package || drawing.subPackage || "–"}
                  />
                  <Fact
                    label="Consultant / Firm Author"
                    icon={<UserCheck className="h-3.5 w-3.5 text-primary" />}
                    value={dInfo.consultant_name || drawing.consultant || "–"}
                  />
                  <Fact
                    label="Reference Number"
                    value={<span className="font-mono">{dInfo.reference_number || drawing.referenceNumber || "–"}</span>}
                  />
                  <Fact
                    label="Drawing Type"
                    value={dInfo.drawing_type || drawing.drawingType || "–"}
                  />
                  <Fact
                    label="Current Holder & SLA"
                    value={`${
                      dInfo.current_holder === "ENGINEERING"
                        ? "Engineering"
                        : dInfo.current_holder === "DESIGN"
                        ? "Design"
                        : "Closed / None"
                    } · ${dInfo.days_in_current_state ?? 0} working day(s)`}
                  />
                </div>

                {/* Dates, Submitter & Floors Covered */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Fact
                    label="Drawing Date"
                    icon={<Calendar className="h-3.5 w-3.5 text-muted-foreground" />}
                    value={dInfo.drawing_date ? designDate(dInfo.drawing_date) : drawing.drawingDate ? designDate(drawing.drawingDate) : "–"}
                  />
                  <Fact
                    label="Planned Submission"
                    value={dInfo.planned_submission_date ? designDate(dInfo.planned_submission_date) : "–"}
                  />
                  <Fact
                    label="Planned Approval"
                    value={dInfo.planned_approval_date ? designDate(dInfo.planned_approval_date) : "–"}
                  />
                  <Fact
                    label="Submitted By"
                    value={
                      current?.submitted_by_name
                        ? `${current.submitted_by_name}${current.submitted_at ? ` · ${designDate(current.submitted_at)}` : ""}`
                        : dInfo.design_owner_name || "–"
                    }
                  />
                </div>

                {/* Floors Covered */}
                {Array.isArray(dInfo.floors) && dInfo.floors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-xs font-semibold text-muted-foreground mr-1">Floors covered:</span>
                    {dInfo.floors.map((fl: any) => (
                      <span
                        key={fl.id}
                        className="px-2 py-0.5 rounded bg-sunken border border-border font-mono text-xs font-semibold text-foreground"
                        title={fl.name}
                      >
                        {fl.code}
                      </span>
                    ))}
                  </div>
                )}

                {/* Submission Change Summary / Markup Notes */}
                {(current?.change_summary || drawing.description) && (
                  <div className="p-3 rounded-lg bg-sunken/50 border border-border space-y-1">
                    <span className="text-xs font-semibold text-muted-foreground block">
                      Submission Summary & Notes ({dInfo.display_rev || `R${current?.rev_no ?? 0}`})
                    </span>
                    <p className="text-xs text-foreground whitespace-pre-wrap">
                      {current?.change_summary || drawing.description}
                    </p>
                  </div>
                )}

                {/* Attached Files with explicit View & Download (Zero Blind Uploads) */}
                {revFiles.length > 0 && (
                  <div className="pt-2 border-t border-border space-y-2">
                    <span className="text-xs font-semibold text-muted-foreground block">
                      Attached Drawing Files ({dInfo.display_rev || `R${current?.rev_no ?? 0}`})
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {revFiles.map((f: any) => {
                        const sizeStr = formatBytes(f.file_size_bytes);
                        return (
                          <div
                            key={f.id}
                            className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-border bg-surface"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-accent-soft text-primary text-xs font-semibold shrink-0">
                                  {f.file_role === "CAD_DWG" ? "CAD" : "Sheet"}
                                </span>
                                <span className="font-semibold text-foreground truncate" title={f.file_name}>
                                  {f.file_name}
                                </span>
                              </div>
                              {sizeStr && (
                                <span className="text-xs font-mono text-muted-foreground">{sizeStr}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <a
                                href={`/api/proxy-attachment/${f.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-border bg-background hover:bg-sunken text-xs font-semibold text-foreground"
                              >
                                <Eye className="h-3 w-3 text-primary" /> View
                              </a>
                              <a
                                href={`/api/proxy-attachment/${f.id}?download=1`}
                                download={f.file_name}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90 text-xs font-semibold"
                              >
                                <Download className="h-3 w-3" /> Download
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </AppCardContent>
            </AppCard>

            {/* Split Workspace: Inline Sheet Preview (left) + Approval Decision & History (right) */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {previewableFile && showSheetPreview && (
                <div className="xl:col-span-6 space-y-4">
                  <AppCard className="border-border shadow-xs overflow-hidden">
                    <AppCardHeader className="bg-surface/50 border-b border-border py-2.5 px-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <AppCardTitle className="text-xs font-semibold flex items-center gap-2 min-w-0">
                          <FileText className="h-4 w-4 text-primary shrink-0" />
                          <span className="truncate">{previewableFile.file_name}</span>
                        </AppCardTitle>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={`/api/proxy-attachment/${previewableFile.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-surface hover:bg-sunken text-xs font-semibold text-foreground"
                          >
                            <ExternalLink className="h-3 w-3" /> Open full tab
                          </a>
                          <a
                            href={`/api/proxy-attachment/${previewableFile.id}?download=1`}
                            download={previewableFile.file_name}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-surface hover:bg-sunken text-xs font-semibold text-foreground"
                          >
                            <Download className="h-3 w-3" /> Download
                          </a>
                        </div>
                      </div>
                    </AppCardHeader>
                    <div className="bg-sunken/30 h-[400px] sm:h-[500px] xl:h-[680px] w-full flex items-center justify-center">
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
                  </AppCard>
                </div>
              )}

              <div className={previewableFile && showSheetPreview ? "xl:col-span-6 space-y-6" : "xl:col-span-12 space-y-6"}>
            {!previewableFile && status === "NOT_SUBMITTED" && (
              <div className="p-4 rounded-xl border border-danger-border bg-danger-soft/30 flex items-center gap-3 text-xs">
                <AlertCircle className="h-5 w-5 text-danger-text shrink-0" />
                <div>
                  <div className="font-bold text-danger-text">Drawing is Missing</div>
                  <div className="text-muted-foreground">No drawing sheet is attached yet. Upload R0 below to submit this drawing for Approval.</div>
                </div>
              </div>
            )}
            {status === "UNDER_REVIEW" && (
              <AppCard className="border-border shadow-xs">
                <AppCardHeader className="bg-surface/50 border-b border-border pb-3">
                  <AppCardTitle className="text-sm font-semibold">Approval &amp; review decision (R{current?.rev_no})</AppCardTitle>
                </AppCardHeader>
                <AppCardContent className="p-5 space-y-5">
                  <div
                    ref={codePickerRef}
                    className={`space-y-2.5 rounded-lg transition-colors ${
                      codeError && !code ? "p-3 border border-danger-border bg-danger-soft/30 ring-2 ring-danger/40" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-foreground">
                        Review code <span className="text-danger-text">*</span>
                        <span className="ml-1.5 font-normal text-muted-foreground">(Select one decision A–D)</span>
                      </label>
                      {codeError && !code && (
                        <span className="text-xs font-semibold text-danger-text flex items-center gap-1">
                          <AlertCircle className="h-3.5 w-3.5" /> Select a review code to continue
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {CODES.map((c) => {
                        const selected = code === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setCode(c.id);
                              setCodeError(false);
                            }}
                            className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                              selected
                                ? `${c.tone} ring-2 ring-primary font-semibold`
                                : "border-border bg-background text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold">{c.label}</span>
                              {selected && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                            </div>
                            <div className="text-xs opacity-80 mt-1 font-normal">{c.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      Remarks {code && code !== "A" ? <span className="text-danger-text">(required)</span> : null}
                    </label>
                    <textarea
                      rows={3}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Summary of the review for the record"
                      className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary resize-none"
                    />
                  </div>

                  {(code === "A" || code === "B") && (
                    <div className="space-y-3 rounded-lg border border-border bg-sunken/50 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                        <span className="font-semibold text-foreground">
                          Department Transfer, Scope &amp; Team Handoff
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Receiver Team is optional if Sender only knows the Department
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="font-semibold text-muted-foreground">
                            Transfer to department (in-scope) <span className="text-danger-text">*</span>
                          </span>
                          <select
                            value={receivingDeptId}
                            onChange={(e) => {
                              setReceivingDeptId(e.target.value);
                              setReceiverTeamIds([]);
                            }}
                            className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                          >
                            <option value="">Select department…</option>
                            {((detail?.departments || []) as { id: string; name: string }[]).map((dept) => (
                              <option key={dept.id} value={dept.id}>
                                {dept.name}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block space-y-1">
                          <span className="font-semibold text-muted-foreground">Scope / handoff note</span>
                          <input
                            type="text"
                            value={transferScopeNote}
                            onChange={(e) => setTransferScopeNote(e.target.value)}
                            placeholder="e.g. Structural reinforcement check & site GFC prep"
                            className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <span className="font-semibold text-muted-foreground block">
                            Sender Team ({senderTeamIds.length} selected)
                          </span>
                          <div className="max-h-28 overflow-y-auto rounded-lg border border-border bg-surface p-2 space-y-1">
                            {((detail?.teamCandidates || []) as { id: string; fullName: string; designDepartmentName: string | null }[]).map((u) => {
                              const checked = senderTeamIds.includes(u.id);
                              return (
                                <label key={u.id} className="flex items-center gap-2 text-xs cursor-pointer hover:bg-sunken px-1.5 py-0.5 rounded">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setSenderTeamIds((prev) =>
                                        e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)
                                      )
                                    }
                                    className="h-3.5 w-3.5 rounded"
                                  />
                                  <span className="truncate text-foreground">{u.fullName}</span>
                                  {u.designDepartmentName && (
                                    <span className="ml-auto text-xs text-muted-foreground shrink-0">{u.designDepartmentName}</span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="font-semibold text-muted-foreground block">
                            Receiver Team (Optional — {receiverTeamIds.length} selected)
                          </span>
                          <div className="max-h-28 overflow-y-auto rounded-lg border border-border bg-surface p-2 space-y-1">
                            {((detail?.teamCandidates || []) as { id: string; fullName: string; designDepartmentId: string | null; designDepartmentName: string | null }[])
                              .filter((u) => !receivingDeptId || !u.designDepartmentId || u.designDepartmentId === receivingDeptId)
                              .map((u) => {
                                const checked = receiverTeamIds.includes(u.id);
                                return (
                                  <label key={u.id} className="flex items-center gap-2 text-xs cursor-pointer hover:bg-sunken px-1.5 py-0.5 rounded">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) =>
                                        setReceiverTeamIds((prev) =>
                                          e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)
                                        )
                                      }
                                      className="h-3.5 w-3.5 rounded"
                                    />
                                    <span className="truncate text-foreground">{u.fullName}</span>
                                    {u.designDepartmentName && (
                                      <span className="ml-auto text-xs text-muted-foreground shrink-0">{u.designDepartmentName}</span>
                                    )}
                                  </label>
                                );
                              })}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 pt-1">
                        <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={reapprovalRequired}
                            onChange={(e) => setReapprovalRequired(e.target.checked)}
                            className="h-4 w-4 rounded"
                          />
                          <span>Require re-approval on revised drawing after Receiver raises query / return</span>
                        </label>
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-success-border bg-success-soft/40 text-xs font-semibold text-success-text cursor-pointer">
                          <input
                            type="checkbox"
                            checked={finalizeGfcOnApprove}
                            onChange={(e) => setFinalizeGfcOnApprove(e.target.checked)}
                            className="h-4 w-4 rounded"
                          />
                          <span>Also finalize GFC release &amp; QR pass immediately upon approval (complete cycle in 1 click)</span>
                        </label>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">
                        Comments {openOnCurrent.length ? `(${openOnCurrent.length} already marked up)` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewComments((l) => [...l, { text: "", severity: "MEDIUM", category: "DESIGN" }])}
                        className="text-xs font-semibold text-primary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add comment
                      </button>
                    </div>
                    {openOnCurrent.map((c) => (
                      <div key={c.id} className="text-xs p-2.5 rounded-lg bg-sunken border border-border">
                        <span className="font-mono font-semibold">#{c.comment_number}</span> · {c.severity} · {c.comment_text}
                      </div>
                    ))}
                    {newComments.map((c, i) => (
                      <div key={i} className="flex flex-col sm:flex-row gap-2">
                        <input
                          value={c.text}
                          onChange={(e) => setNewComments((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                          placeholder="What needs to change"
                          className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                        />
                        <select
                          value={c.category}
                          onChange={(e) => setNewComments((l) => l.map((x, j) => (j === i ? { ...x, category: e.target.value as Category } : x)))}
                          className="rounded-lg border border-border bg-background px-2 py-2 text-xs"
                        >
                          <option value="DESIGN">Design</option>
                          <option value="COORDINATION">Coordination</option>
                          <option value="COMPLIANCE">Compliance</option>
                          <option value="DRAFTING">Drafting</option>
                        </select>
                        <select
                          value={c.severity}
                          onChange={(e) => setNewComments((l) => l.map((x, j) => (j === i ? { ...x, severity: e.target.value as Severity } : x)))}
                          className="rounded-lg border border-border bg-background px-2 py-2 text-xs"
                        >
                          <option value="LOW">Low</option>
                          <option value="MEDIUM">Medium</option>
                          <option value="HIGH">High</option>
                          <option value="BLOCKER">Blocker</option>
                        </select>
                        <button
                          type="button"
                          aria-label="Remove comment"
                          onClick={() => setNewComments((l) => l.filter((_, j) => j !== i))}
                          className="px-2 text-muted-foreground hover:text-danger-text cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </AppCardContent>
              </AppCard>
            )}

            {status === "APPROVED" && (
              <AppCard className="border-success-border bg-success-soft/40 shadow-xs">
                <AppCardContent className="p-5 space-y-3 text-xs">
                  <div className="flex items-start gap-3 text-success-text">
                    <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="text-sm font-semibold">
                        Revision R{current?.rev_no} Approved — Ready for Final GFC Completion
                      </div>
                      <p className="text-muted-foreground">
                        Technical review passed and Design Tracking coordination is linked. Click{" "}
                        <strong>Finalize Approval &amp; Issue GFC</strong> below to complete the approval cycle,
                        generate the verified site QR certificate, and mark earlier GFC releases as superseded.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleRelease()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>Finalize Approval &amp; Issue GFC</span>
                    </button>
                    <Link
                      href="/design/tracker"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
                    >
                      <FileCheck2 className="h-3.5 w-3.5 text-primary" />
                      <span>Open drawing tracker</span>
                    </Link>
                  </div>
                </AppCardContent>
              </AppCard>
            )}

            {status === "GFC" && (
              <AppCard className="border-success-border bg-success-soft/40 shadow-xs">
                <AppCardContent className="p-5 space-y-4 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 text-success-text">
                      <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="text-sm font-semibold">
                          Approval Cycle Complete — R{current?.rev_no ?? 0} Certified GFC
                        </div>
                        <p className="text-muted-foreground">
                          Final approval has been issued and locked for construction
                          {current?.gfc_released_at ? ` on ${designDate(current.gfc_released_at)}` : ""}.
                          Next step: dispatch to contractors/site via Transmittals or track coordination progress.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {current?.qr_code_token && (
                      <a
                        href={`/verify-drawing/${current.qr_code_token}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text font-semibold"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span>Open site QR verification pass</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <Link
                      href="/design/transmittals"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
                    >
                      <Send className="h-3.5 w-3.5 text-primary" />
                      <span>Issue site transmittal</span>
                    </Link>
                    <Link
                      href="/design/tracker"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
                    >
                      <FileCheck2 className="h-3.5 w-3.5 text-primary" />
                      <span>Open drawing tracker</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => setShowPostGfcRevise((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface hover:bg-sunken font-semibold text-foreground cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-warning-text" />
                      <span>{showPostGfcRevise ? "Cancel New Revision" : `Issue Superseding Revision (R${(current?.rev_no ?? 0) + 1})`}</span>
                    </button>
                  </div>
                </AppCardContent>
              </AppCard>
            )}

            {(status === "RETURNED" || status === "NOT_SUBMITTED" || (status === "GFC" && showPostGfcRevise)) && (
              <AppCard className="border-border shadow-xs">
                <AppCardHeader className="bg-surface/50 border-b border-border pb-3">
                  <AppCardTitle className="text-sm font-semibold">
                    {status === "NOT_SUBMITTED"
                      ? "Submit R0 for Approval"
                      : status === "RETURNED"
                      ? `Returned for Resubmission · Upload R${(current?.rev_no ?? -1) + 1}`
                      : `Submit Superseding Revision R${(current?.rev_no ?? -1) + 1}`}
                  </AppCardTitle>
                </AppCardHeader>
                <AppCardContent className="p-5 space-y-4 text-xs">
                  {status === "RETURNED" && (() => {
                    const retStep = (current?.dmac_review_steps || []).find((s: any) => s.decision_code === "C" || s.decision_code === "D");
                    return (
                      <div className="p-3 rounded-lg border border-warning-border bg-warning-soft/50 text-warning-text space-y-1">
                        <div className="font-semibold">
                          R{current?.rev_no ?? 0} was {retStep?.decision_code === "D" ? "Rejected (Code D)" : "Returned for Resubmit (Code C)"}
                        </div>
                        {retStep?.remarks && <div className="text-foreground">Reviewer remarks: {retStep.remarks}</div>}
                        <div className="text-xs">
                          Answer any open reviewer comments and upload the revised drawing below to send R{(current?.rev_no ?? -1) + 1} back for Approve / Reject decision.
                        </div>
                      </div>
                    );
                  })()}
                  {openOnCurrent.length > 0 && (
                    <div className="space-y-2">
                      <span className="font-semibold text-foreground">Answer each open comment on R{current?.rev_no}</span>
                      {openOnCurrent.map((c) => (
                        <div key={c.id} className="space-y-1">
                          <div className="p-2.5 rounded-lg bg-sunken border border-border">
                            <span className="font-mono font-semibold">#{c.comment_number}</span> · {c.severity} · {c.comment_text}
                          </div>
                          <input
                            value={responses[c.id] || ""}
                            onChange={(e) => setResponses((r) => ({ ...r, [c.id]: e.target.value }))}
                            placeholder="How this comment was addressed"
                            className="w-full rounded-lg border border-border bg-background px-3 py-2"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <span className="font-semibold text-foreground block">Revised sheet (PDF) *</span>
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                    {file && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                        <span className="font-mono text-foreground truncate max-w-[220px]">{file.name}</span>
                        <span>({formatBytes(file.size)})</span>
                        {filePreviewUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() => window.open(filePreviewUrl, "_blank", "noopener,noreferrer")}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-background hover:bg-surface-hover text-foreground font-medium"
                            >
                              <Eye className="h-3 w-3" /> View
                            </button>
                            <a
                              href={filePreviewUrl}
                              download={file.name}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-background hover:bg-surface-hover text-foreground font-medium"
                            >
                              <Download className="h-3 w-3" /> Download
                            </a>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setFile(null)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-danger-text hover:bg-danger-soft"
                          aria-label="Clear revised sheet"
                        >
                          <Trash2 className="h-3 w-3" /> Clear
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <span className="font-semibold text-foreground block">CAD file (optional)</span>
                    <input type="file" accept=".dwg,.dxf,.zip" onChange={(e) => setCadFile(e.target.files?.[0] || null)} />
                    {cadFile && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                        <span className="font-mono text-foreground truncate max-w-[220px]">{cadFile.name}</span>
                        <span>({formatBytes(cadFile.size)})</span>
                        {cadPreviewUrl && (
                          <a
                            href={cadPreviewUrl}
                            download={cadFile.name}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-background hover:bg-surface-hover text-foreground font-medium"
                          >
                            <Download className="h-3 w-3" /> Download
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setCadFile(null)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-danger-text hover:bg-danger-soft"
                          aria-label="Clear CAD file"
                        >
                          <Trash2 className="h-3 w-3" /> Clear
                        </button>
                      </div>
                    )}
                  </div>
                  <label className="block space-y-1">
                    <span className="font-semibold text-foreground">What changed</span>
                    <textarea
                      rows={2}
                      value={changeSummary}
                      onChange={(e) => setChangeSummary(e.target.value)}
                      className="w-full rounded-lg border border-border bg-background p-3 resize-none"
                    />
                  </label>
                </AppCardContent>
              </AppCard>
            )}

            <AppCard className="border-border shadow-xs">
              <AppCardHeader className="bg-surface/50 border-b border-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <AppCardTitle className="text-sm font-semibold flex items-center gap-2">
                    <History className="h-4 w-4 text-primary" /> Revision history
                  </AppCardTitle>
                  {revisions.length > 0 && (
                    <a
                      href={`/api/design/comment-sheet/${encodeURIComponent(drawing.id)}`}
                      className="text-xs font-semibold text-primary hover:underline"
                      title="Download every comment and the designer's answers as Excel"
                    >
                      Comment response sheet (Excel)
                    </a>
                  )}
                </div>
              </AppCardHeader>
              <AppCardContent className="p-5 space-y-2 text-xs">
                {revisions.length === 0 && <span className="text-muted-foreground">Nothing submitted yet.</span>}
                {[...revisions].reverse().map((r) => {
                  const step = (r.dmac_review_steps || []).find((s: any) => s.decided_at);
                  const revComments = comments.filter((c) => c.revision_id === r.id);
                  return (
                    <div key={r.id} className="p-3 rounded-lg border border-border space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold">R{r.rev_no}</span>
                        {r.is_gfc && <span className="text-success-text font-semibold">GFC</span>}
                        {r.is_superseded && <span className="text-muted-foreground">superseded</span>}
                        <span className="text-muted-foreground">
                          {r.submitted_by_name ? `${r.submitted_by_name}, ` : ""}
                          {r.submitted_at ? designDate(r.submitted_at) : ""}
                        </span>
                        {step && (
                          <span className="font-semibold">
                            Code {step.decision_code}
                            {step.remarks ? `: ${step.remarks}` : ""}
                          </span>
                        )}
                      </div>
                      {r.change_summary && <div className="text-muted-foreground">{r.change_summary}</div>}
                      {revComments.length > 0 && (
                        <div className="text-muted-foreground">
                          {revComments.length} comment{revComments.length === 1 ? "" : "s"},{" "}
                          {revComments.filter((c) => c.status === "OPEN").length} open
                        </div>
                      )}
                    </div>
                  );
                })}
              </AppCardContent>
            </AppCard>
              </div>
            </div>
          </>
        )}
      </div>
    </TransactionFormLayout>
  );
};

function Fact({ label, value, icon }: { label: string; value: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="p-3 rounded-lg bg-muted/20 border border-border space-y-1 min-w-0">
      <span className="text-muted-foreground text-xs flex items-center gap-1.5">
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <div className="font-semibold text-foreground break-words">{value}</div>
    </div>
  );
}
