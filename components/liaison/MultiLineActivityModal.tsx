"use client";

import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getMultiActivityOptions,
  reopenLiaisonMilestoneForActivity,
  reopenLiaisonStageForActivity,
  saveMultiLineActivities,
  type MultiActivityOptions,
} from "@/lib/actions/liaison-daily";
import { CASE_STATUSES, STAGE_STATUSES } from "@/lib/liaison/constants";
import { todayIST } from "@/lib/utils/date-utils";

const CATEGORIES = [
  "Authority visit",
  "Phone follow-up",
  "Email / letter",
  "Internal meeting",
  "Document submission",
  "Other",
] as const;

interface ActivityLine {
  uid: string;
  project_id: string;
  case_id: string;
  stage_id: string;
  status: string;
  first_half_category: string;
  first_half: string;
  second_half_category: string;
  second_half: string;
  full_day_category: string;
  full_day: string;
}

interface LineError {
  project_id?: string;
  status?: string;
  session?: string;
  cat1?: string;
  cat2?: string;
  cat3?: string;
}

let uidSeq = 1;
const makeUid = () => `al-${Date.now()}-${uidSeq++}`;

export function MultiLineActivityModal({
  open,
  onOpenChange,
  defaultProjectId,
  defaultCaseId,
  defaultStageId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultProjectId?: string | null;
  defaultCaseId?: string | null;
  defaultStageId?: string | null;
  onSaved?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [opts, setOpts] = useState<MultiActivityOptions>({ projects: [], milestones: [], stages: [] });
  const [activityDate, setActivityDate] = useState(() => todayIST());
  const [lines, setLines] = useState<ActivityLine[]>([]);
  const [errors, setErrors] = useState<Record<string, LineError>>({});
  const [reopenCtx, setReopenCtx] = useState<{ lineUid: string; kind: "milestone" | "stage" } | null>(null);
  const [reopeningId, setReopeningId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActivityDate(todayIST());
    setErrors({});
    setReopenCtx(null);
    setLoading(true);
    getMultiActivityOptions().then((res) => {
      setLoading(false);
      if (!res.success) {
        toast.error(res.error || "Could not load projects.");
        return;
      }
      setOpts(res.data);
      const initProj = defaultProjectId || res.data.projects[0]?.id || "";
      const initMs = defaultCaseId
        ? res.data.milestones.find((m) => m.id === defaultCaseId && !m.is_closed)
        : undefined;
      const initSt = defaultStageId
        ? res.data.stages.find((s) => s.id === defaultStageId && !s.is_closed)
        : undefined;
      setLines([
        {
          uid: makeUid(),
          project_id: initMs?.project_id || initProj,
          case_id: initMs?.id || "",
          stage_id: initSt?.id || "",
          status: initSt?.status || initMs?.status || "",
          first_half_category: "",
          first_half: "",
          second_half_category: "",
          second_half: "",
          full_day_category: "",
          full_day: "",
        },
      ]);
    });
  }, [open, defaultProjectId, defaultCaseId, defaultStageId]);

  const clearLineError = (uid: string, field: keyof LineError) => {
    setErrors((prev) => {
      const curr = prev[uid];
      if (!curr || !curr[field]) return prev;
      const next = { ...curr };
      delete next[field];
      return { ...prev, [uid]: next };
    });
  };

  const updateLine = (uid: string, patch: Partial<ActivityLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.uid !== uid) return l;
        const next = { ...l, ...patch };
        if (patch.project_id !== undefined && patch.project_id !== l.project_id) {
          next.case_id = "";
          next.stage_id = "";
          next.status = "";
          clearLineError(uid, "project_id");
        }
        if (patch.case_id !== undefined && patch.case_id !== l.case_id) {
          next.stage_id = "";
          const ms = opts.milestones.find((m) => m.id === patch.case_id);
          next.status = ms ? ms.status : "";
          clearLineError(uid, "status");
        }
        if (patch.stage_id !== undefined && patch.stage_id !== l.stage_id) {
          const st = opts.stages.find((s) => s.id === patch.stage_id);
          const ms = opts.milestones.find((m) => m.id === next.case_id);
          next.status = st ? st.status : ms ? ms.status : "";
          clearLineError(uid, "status");
        }
        if (patch.status !== undefined) clearLineError(uid, "status");
        if (patch.first_half_category !== undefined) clearLineError(uid, "cat1");
        if (patch.second_half_category !== undefined) clearLineError(uid, "cat2");
        if (patch.full_day_category !== undefined) clearLineError(uid, "cat3");
        if (
          patch.first_half !== undefined ||
          patch.second_half !== undefined ||
          patch.full_day !== undefined
        ) {
          clearLineError(uid, "session");
        }
        return next;
      })
    );
  };

  const addLine = () => {
    const last = lines[lines.length - 1];
    setLines((prev) => [
      ...prev,
      {
        uid: makeUid(),
        project_id: last?.project_id || opts.projects[0]?.id || "",
        case_id: "",
        stage_id: "",
        status: "",
        first_half_category: "",
        first_half: "",
        second_half_category: "",
        second_half: "",
        full_day_category: "",
        full_day: "",
      },
    ]);
  };

  const copyLine = (uid: string) => {
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.uid === uid);
      if (idx < 0) return prev;
      const next = [...prev];
      next.splice(idx + 1, 0, { ...prev[idx], uid: makeUid() });
      return next;
    });
  };

  const removeLine = (uid: string) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((l) => l.uid !== uid));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  };

  const handleReopen = async (id: string) => {
    if (!reopenCtx) return;
    setReopeningId(id);
    if (reopenCtx.kind === "milestone") {
      const res = await reopenLiaisonMilestoneForActivity(id);
      setReopeningId(null);
      if (!res.success) return void toast.error(res.error || "Could not reopen milestone.");
      setOpts((prev) => ({
        ...prev,
        milestones: prev.milestones.map((m) =>
          m.id === id ? { ...m, status: "Open", is_closed: false } : m
        ),
      }));
      updateLine(reopenCtx.lineUid, { case_id: id, stage_id: "", status: "Open" });
      toast.success("Milestone reopened and selected.");
    } else {
      const res = await reopenLiaisonStageForActivity(id);
      setReopeningId(null);
      if (!res.success) return void toast.error(res.error || "Could not reopen stage.");
      setOpts((prev) => ({
        ...prev,
        stages: prev.stages.map((s) =>
          s.id === id ? { ...s, status: "In progress", is_closed: false } : s
        ),
      }));
      updateLine(reopenCtx.lineUid, { stage_id: id, status: "In progress" });
      toast.success("Stage reopened and selected.");
    }
    setReopenCtx(null);
  };

  const handleSave = async () => {
    const nextErrs: Record<string, LineError> = {};
    let firstBadElId: string | null = null;

    for (const l of lines) {
      const le: LineError = {};
      if (!l.project_id) {
        le.project_id = "Project is required.";
        if (!firstBadElId) firstBadElId = `al-proj-${l.uid}`;
      }
      if ((l.stage_id || l.case_id) && !l.status) {
        le.status = l.stage_id ? "Stage status is required." : "Milestone status is required.";
        if (!firstBadElId) firstBadElId = `al-st-${l.uid}`;
      }
      const h1 = l.first_half.trim();
      const h2 = l.second_half.trim();
      const fd = l.full_day.trim();
      if (!h1 && !h2 && !fd) {
        le.session = "Fill at least 1st Half, 2nd Half, or Full Day.";
        if (!firstBadElId) firstBadElId = `al-h1-${l.uid}`;
      }
      if (h1 && !l.first_half_category) {
        le.cat1 = "Select 1st Half Category.";
        if (!firstBadElId) firstBadElId = `al-c1-${l.uid}`;
      }
      if (h2 && !l.second_half_category) {
        le.cat2 = "Select 2nd Half Category.";
        if (!firstBadElId) firstBadElId = `al-c2-${l.uid}`;
      }
      if (fd && !l.full_day_category) {
        le.cat3 = "Select Full Day Category.";
        if (!firstBadElId) firstBadElId = `al-c3-${l.uid}`;
      }
      if (Object.keys(le).length > 0) nextErrs[l.uid] = le;
    }

    if (Object.keys(nextErrs).length > 0) {
      setErrors(nextErrs);
      if (firstBadElId) {
        setTimeout(() => {
          const el = document.getElementById(firstBadElId!);
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
          el?.focus();
        }, 30);
      }
      return;
    }

    setSaving(true);
    const res = await saveMultiLineActivities({
      activity_date: activityDate,
      lines: lines.map((l) => ({
        project_id: l.project_id,
        case_id: l.case_id || null,
        stage_id: l.stage_id || null,
        status: l.stage_id || l.case_id ? l.status : null,
        first_half_category: l.first_half_category,
        first_half: l.first_half,
        second_half_category: l.second_half_category,
        second_half: l.second_half,
        full_day_category: l.full_day_category,
        full_day: l.full_day,
      })),
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not save activities.");
      return;
    }
    toast.success(`Saved ${res.data.saved} ${res.data.saved === 1 ? "activity" : "activities"}.`);
    onOpenChange(false);
    onSaved?.();
  };

  const reopenLine = reopenCtx ? lines.find((l) => l.uid === reopenCtx.lineUid) || null : null;
  const closedMilestonesForModal = reopenLine
    ? opts.milestones.filter((m) => m.project_id === reopenLine.project_id && m.is_closed)
    : [];
  const closedStagesForModal = reopenLine
    ? opts.stages.filter((s) => s.case_id === reopenLine.case_id && s.is_closed)
    : [];

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl overflow-y-auto">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <div>
                <DialogTitle>Log Daily Activities</DialogTitle>
                <p className="text-[12px] text-muted">
                  All boxes start blank. Fill at least one session (Category + Note). Status applies to Milestone / Stage only.
                </p>
              </div>
              <label className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                <span>Activity date <span className="text-danger-text">*</span></span>
                <input
                  type="date"
                  value={activityDate}
                  onChange={(e) => setActivityDate(e.target.value)}
                  className="h-9 rounded-md border border-border bg-surface px-2.5 text-[13px]"
                />
              </label>
            </div>
          </DialogHeader>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading projects and milestones…
            </div>
          ) : (
            <div className="space-y-3">
              {lines.map((l, idx) => {
                const le = errors[l.uid] || {};
                const openMilestones = opts.milestones.filter(
                  (m) => m.project_id === l.project_id && !m.is_closed
                );
                const closedMilestones = opts.milestones.filter(
                  (m) => m.project_id === l.project_id && m.is_closed
                );
                const openStages = opts.stages.filter((s) => s.case_id === l.case_id && !s.is_closed);
                const closedStages = opts.stages.filter((s) => s.case_id === l.case_id && s.is_closed);
                const hasStatusTarget = Boolean(l.stage_id || l.case_id);
                const fieldBase =
                  "h-9 w-full rounded-md border bg-surface px-2.5 text-[13px] text-foreground focus:outline-none";

                return (
                  <div
                    key={l.uid}
                    className={`rounded-xl border p-3 space-y-2.5 ${
                      Object.keys(le).length > 0
                        ? "border-danger bg-danger-soft/20"
                        : "border-border bg-sunken/30"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                      <span className="text-[12.5px] font-bold text-foreground">
                        Activity #{idx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <AppButton
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => copyLine(l.uid)}
                          leftIcon={<Copy className="h-3.5 w-3.5" />}
                        >
                          Copy line
                        </AppButton>
                        <AppButton
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={lines.length <= 1}
                          onClick={() => removeLine(l.uid)}
                          className="text-danger-text border-danger/30 hover:bg-danger-soft"
                          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        >
                          Delete
                        </AppButton>
                      </div>
                    </div>

                    <div className={`grid grid-cols-1 gap-2.5 sm:grid-cols-2 ${hasStatusTarget ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
                      <div>
                        <label htmlFor={`al-proj-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Project <span className="text-danger-text">*</span>
                        </label>
                        <select
                          id={`al-proj-${l.uid}`}
                          value={l.project_id}
                          onChange={(e) => updateLine(l.uid, { project_id: e.target.value })}
                          className={`${fieldBase} ${le.project_id ? "border-danger" : "border-border focus:border-primary"}`}
                        >
                          <option value="">Select project</option>
                          {opts.projects.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        {le.project_id && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.project_id}</p>}
                      </div>

                      <div>
                        <label htmlFor={`al-ms-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Milestone
                        </label>
                        <select
                          id={`al-ms-${l.uid}`}
                          value={l.case_id}
                          onChange={(e) => updateLine(l.uid, { case_id: e.target.value })}
                          className={`${fieldBase} border-border focus:border-primary`}
                        >
                          <option value="">Select milestone</option>
                          {openMilestones.map((m) => (
                            <option key={m.id} value={m.id}>{m.case_no} · {m.title}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor={`al-sg-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Stage
                        </label>
                        <select
                          id={`al-sg-${l.uid}`}
                          value={l.stage_id}
                          disabled={!l.case_id || openStages.length === 0}
                          onChange={(e) => updateLine(l.uid, { stage_id: e.target.value })}
                          className={`${fieldBase} border-border focus:border-primary disabled:opacity-50`}
                        >
                          <option value="">{openStages.length ? "Select stage" : "No open stages"}</option>
                          {openStages.map((s) => (
                            <option key={s.id} value={s.id}>{s.seq}. {s.name}</option>
                          ))}
                        </select>
                      </div>

                      {hasStatusTarget && (
                        <div>
                          <label htmlFor={`al-st-${l.uid}`} className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-foreground">
                            <span>{l.stage_id ? "Stage Status" : "Milestone Status"} <span className="text-danger-text">*</span></span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                l.stage_id
                                  ? "bg-info-soft text-info-text"
                                  : "bg-accent-soft text-primary"
                              }`}
                            >
                              {l.stage_id ? "Stage" : "Milestone"}
                            </span>
                          </label>
                          <select
                            id={`al-st-${l.uid}`}
                            value={l.status}
                            onChange={(e) => updateLine(l.uid, { status: e.target.value })}
                            className={`${fieldBase} ${
                              le.status
                                ? "border-danger"
                                : l.stage_id
                                ? "border-info bg-info-soft/40"
                                : "border-primary/50 bg-accent-soft/40"
                            }`}
                          >
                            {(l.stage_id ? STAGE_STATUSES : CASE_STATUSES).map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                            {!(l.stage_id ? (STAGE_STATUSES as readonly string[]) : (CASE_STATUSES as readonly string[])).includes(l.status) && l.status && (
                              <option value={l.status}>{l.status}</option>
                            )}
                          </select>
                          {le.status && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.status}</p>}
                        </div>
                      )}
                    </div>

                    {(closedMilestones.length > 0 || closedStages.length > 0) && (
                      <div className="flex flex-wrap gap-2">
                        {closedMilestones.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-2.5 py-1.5 text-[11.5px] text-warning-text">
                            <span>
                              {closedMilestones.length} closed milestone{closedMilestones.length === 1 ? "" : "s"} hidden
                            </span>
                            <button
                              type="button"
                              onClick={() => setReopenCtx({ lineUid: l.uid, kind: "milestone" })}
                              className="font-bold underline cursor-pointer"
                            >
                              Reopen milestone
                            </button>
                          </div>
                        )}
                        {closedStages.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-2.5 py-1.5 text-[11.5px] text-warning-text">
                            <span>
                              {closedStages.length} closed stage{closedStages.length === 1 ? "" : "s"} hidden
                            </span>
                            <button
                              type="button"
                              onClick={() => setReopenCtx({ lineUid: l.uid, kind: "stage" })}
                              className="font-bold underline cursor-pointer"
                            >
                              Reopen stage
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3 Independent Session Blocks — separate Category per session, all start completely blank */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className={`space-y-2 rounded-lg border p-2.5 bg-surface ${le.session || le.cat1 ? "border-danger" : "border-border"}`}>
                        <div className="text-[12px] font-bold text-primary">1st Half</div>
                        <div>
                          <label htmlFor={`al-c1-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            1st Half Category
                          </label>
                          <select
                            id={`al-c1-${l.uid}`}
                            value={l.first_half_category}
                            onChange={(e) => updateLine(l.uid, { first_half_category: e.target.value })}
                            className={`${fieldBase} ${le.cat1 ? "border-danger" : "border-border focus:border-primary"}`}
                          >
                            <option value="">Select category</option>
                            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                          {le.cat1 && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.cat1}</p>}
                        </div>
                        <div>
                          <label htmlFor={`al-h1-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            1st Half Note
                          </label>
                          <textarea
                            id={`al-h1-${l.uid}`}
                            rows={2}
                            value={l.first_half}
                            onChange={(e) => updateLine(l.uid, { first_half: e.target.value })}
                            placeholder="Morning activity"
                            className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-[13px] focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className={`space-y-2 rounded-lg border p-2.5 bg-surface ${le.session || le.cat2 ? "border-danger" : "border-border"}`}>
                        <div className="text-[12px] font-bold text-primary">2nd Half</div>
                        <div>
                          <label htmlFor={`al-c2-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            2nd Half Category
                          </label>
                          <select
                            id={`al-c2-${l.uid}`}
                            value={l.second_half_category}
                            onChange={(e) => updateLine(l.uid, { second_half_category: e.target.value })}
                            className={`${fieldBase} ${le.cat2 ? "border-danger" : "border-border focus:border-primary"}`}
                          >
                            <option value="">Select category</option>
                            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                          {le.cat2 && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.cat2}</p>}
                        </div>
                        <div>
                          <label htmlFor={`al-h2-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            2nd Half Note
                          </label>
                          <textarea
                            id={`al-h2-${l.uid}`}
                            rows={2}
                            value={l.second_half}
                            onChange={(e) => updateLine(l.uid, { second_half: e.target.value })}
                            placeholder="Afternoon activity"
                            className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-[13px] focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className={`space-y-2 rounded-lg border p-2.5 bg-surface ${le.session || le.cat3 ? "border-danger" : "border-border"}`}>
                        <div className="text-[12px] font-bold text-primary">Full Day</div>
                        <div>
                          <label htmlFor={`al-c3-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            Full Day Category
                          </label>
                          <select
                            id={`al-c3-${l.uid}`}
                            value={l.full_day_category}
                            onChange={(e) => updateLine(l.uid, { full_day_category: e.target.value })}
                            className={`${fieldBase} ${le.cat3 ? "border-danger" : "border-border focus:border-primary"}`}
                          >
                            <option value="">Select category</option>
                            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                          {le.cat3 && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.cat3}</p>}
                        </div>
                        <div>
                          <label htmlFor={`al-fd-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            Full Day Note
                          </label>
                          <textarea
                            id={`al-fd-${l.uid}`}
                            rows={2}
                            value={l.full_day}
                            onChange={(e) => updateLine(l.uid, { full_day: e.target.value })}
                            placeholder="Full day activity"
                            className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-[13px] focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                    {le.session && (
                      <p className="text-[11.5px] font-semibold text-danger-text">{le.session}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 sm:justify-between">
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              onClick={addLine}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Add activity line
            </AppButton>
            <div className="flex items-center gap-2">
              <AppButton type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </AppButton>
              <AppButton type="button" variant="primary" size="sm" isLoading={saving} onClick={handleSave}>
                Save {lines.length} {lines.length === 1 ? "activity" : "activities"}
              </AppButton>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reopen Closed Milestone or Stage Dialog */}
      <Dialog open={Boolean(reopenCtx)} onOpenChange={(o) => !o && setReopenCtx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {reopenCtx?.kind === "stage" ? "Reopen closed stage" : "Reopen closed milestone"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-[12.5px] text-muted">
            Closed {reopenCtx?.kind === "stage" ? "stages" : "milestones"} are hidden from selection. Reopen one to log activity on it:
          </p>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {(reopenCtx?.kind === "stage" ? closedStagesForModal : closedMilestonesForModal).map((item: any) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface p-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-foreground">
                    {item.case_no ? `${item.case_no} · ${item.title}` : `${item.seq}. ${item.name}`}
                  </div>
                  <div className="text-[11px] text-muted">Status: {item.status}</div>
                </div>
                <AppButton
                  type="button"
                  size="sm"
                  variant="primary"
                  isLoading={reopeningId === item.id}
                  onClick={() => handleReopen(item.id)}
                >
                  Reopen &amp; select
                </AppButton>
              </div>
            ))}
          </div>
          <DialogFooter>
            <AppButton type="button" variant="outline" size="sm" onClick={() => setReopenCtx(null)}>
              Close
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
