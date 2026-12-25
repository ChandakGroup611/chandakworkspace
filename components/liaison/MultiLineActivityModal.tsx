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
  saveMultiLineActivities,
  type MultiActivityOptions,
} from "@/lib/actions/liaison-daily";
import { todayIST } from "@/lib/utils/date-utils";

const CATEGORIES = [
  "Authority visit",
  "Phone follow-up",
  "Email / letter",
  "Internal meeting",
  "Document submission",
  "Other",
] as const;

const STATUS_OPTS = [
  "Not started",
  "Open",
  "In progress",
  "Waiting on authority",
  "On hold",
  "Done",
] as const;

interface ActivityLine {
  uid: string;
  project_id: string;
  case_id: string;
  stage_id: string;
  category: string;
  status: string;
  first_half: string;
  second_half: string;
  full_day: string;
}

interface LineError {
  project_id?: string;
  category?: string;
  status?: string;
  session?: string;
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
  const [reopenTargetLineUid, setReopenTargetLineUid] = useState<string | null>(null);
  const [reopeningId, setReopeningId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActivityDate(todayIST());
    setErrors({});
    setReopenTargetLineUid(null);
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
        ? res.data.stages.find((s) => s.id === defaultStageId)
        : undefined;
      setLines([
        {
          uid: makeUid(),
          project_id: initMs?.project_id || initProj,
          case_id: initMs?.id || "",
          stage_id: initSt?.id || "",
          category: CATEGORIES[0],
          status: initSt?.status || initMs?.status || "Open",
          first_half: "",
          second_half: "",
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
          next.status = "Open";
          clearLineError(uid, "project_id");
        }
        if (patch.case_id !== undefined && patch.case_id !== l.case_id) {
          next.stage_id = "";
          const ms = opts.milestones.find((m) => m.id === patch.case_id);
          next.status = ms ? ms.status : "Open";
        }
        if (patch.stage_id !== undefined && patch.stage_id !== l.stage_id) {
          const st = opts.stages.find((s) => s.id === patch.stage_id);
          const ms = opts.milestones.find((m) => m.id === next.case_id);
          next.status = st ? st.status : ms ? ms.status : "Open";
        }
        if (patch.category !== undefined) clearLineError(uid, "category");
        if (patch.status !== undefined) clearLineError(uid, "status");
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
        category: CATEGORIES[0],
        status: "Open",
        first_half: "",
        second_half: "",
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

  const handleReopenMilestone = async (caseId: string) => {
    setReopeningId(caseId);
    const res = await reopenLiaisonMilestoneForActivity(caseId);
    setReopeningId(null);
    if (!res.success) {
      toast.error(res.error || "Could not reopen milestone.");
      return;
    }
    setOpts((prev) => ({
      ...prev,
      milestones: prev.milestones.map((m) =>
        m.id === caseId ? { ...m, status: "Open", is_closed: false } : m
      ),
    }));
    if (reopenTargetLineUid) {
      updateLine(reopenTargetLineUid, { case_id: caseId, stage_id: "", status: "Open" });
    }
    setReopenTargetLineUid(null);
    toast.success("Milestone reopened and selected.");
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
      if (!l.category) {
        le.category = "Category is required.";
        if (!firstBadElId) firstBadElId = `al-cat-${l.uid}`;
      }
      if (!l.status) {
        le.status = "Status is required.";
        if (!firstBadElId) firstBadElId = `al-st-${l.uid}`;
      }
      if (!l.first_half.trim() && !l.second_half.trim() && !l.full_day.trim()) {
        le.session = "Fill at least 1st Half, 2nd Half, or Full Day.";
        if (!firstBadElId) firstBadElId = `al-h1-${l.uid}`;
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
        category: l.category,
        status: l.status,
        first_half: l.first_half,
        second_half: l.second_half,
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

  const reopenLine = reopenTargetLineUid
    ? lines.find((l) => l.uid === reopenTargetLineUid) || null
    : null;
  const closedForReopen = reopenLine
    ? opts.milestones.filter((m) => m.project_id === reopenLine.project_id && m.is_closed)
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
                  Fill at least one of <strong>1st Half</strong>, <strong>2nd Half</strong>, or <strong>Full Day</strong> on each line.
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
                const closedCount = opts.milestones.filter(
                  (m) => m.project_id === l.project_id && m.is_closed
                ).length;
                const stageOpts = opts.stages.filter((s) => s.case_id === l.case_id);
                const pickedMs = opts.milestones.find((m) => m.id === l.case_id);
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

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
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
                          disabled={stageOpts.length === 0}
                          onChange={(e) => updateLine(l.uid, { stage_id: e.target.value })}
                          className={`${fieldBase} border-border focus:border-primary disabled:opacity-50`}
                        >
                          <option value="">{stageOpts.length ? "Select stage" : "No stages"}</option>
                          {stageOpts.map((s) => (
                            <option key={s.id} value={s.id}>{s.seq}. {s.name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor={`al-cat-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Category <span className="text-danger-text">*</span>
                        </label>
                        <select
                          id={`al-cat-${l.uid}`}
                          value={l.category}
                          onChange={(e) => updateLine(l.uid, { category: e.target.value })}
                          className={`${fieldBase} ${le.category ? "border-danger" : "border-border focus:border-primary"}`}
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                        {le.category && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.category}</p>}
                      </div>

                      <div>
                        <label htmlFor={`al-st-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Status <span className="text-danger-text">*</span>
                        </label>
                        <select
                          id={`al-st-${l.uid}`}
                          value={l.status}
                          onChange={(e) => updateLine(l.uid, { status: e.target.value })}
                          className={`${fieldBase} ${le.status ? "border-danger" : "border-border focus:border-primary"}`}
                        >
                          {STATUS_OPTS.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                          {!STATUS_OPTS.includes(l.status as (typeof STATUS_OPTS)[number]) && (
                            <option value={l.status}>{l.status}</option>
                          )}
                        </select>
                        {le.status && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.status}</p>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
                      <span>
                        {pickedMs
                          ? `Live status from ${l.stage_id ? "Stage" : pickedMs.case_no}: ${l.status}`
                          : "Project-level activity"}
                      </span>
                      {closedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setReopenTargetLineUid(l.uid)}
                          className="font-semibold text-warning-text underline cursor-pointer"
                        >
                          {closedCount} closed milestone{closedCount === 1 ? "" : "s"} hidden — Reopen?
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label htmlFor={`al-h1-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          1st Half <span className="text-danger-text">*</span>
                        </label>
                        <textarea
                          id={`al-h1-${l.uid}`}
                          rows={2}
                          value={l.first_half}
                          onChange={(e) => updateLine(l.uid, { first_half: e.target.value })}
                          placeholder="Morning work note"
                          className={`w-full rounded-md border bg-surface px-2.5 py-1.5 text-[13px] focus:outline-none ${
                            le.session ? "border-danger" : "border-border focus:border-primary"
                          }`}
                        />
                      </div>
                      <div>
                        <label htmlFor={`al-h2-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          2nd Half <span className="text-danger-text">*</span>
                        </label>
                        <textarea
                          id={`al-h2-${l.uid}`}
                          rows={2}
                          value={l.second_half}
                          onChange={(e) => updateLine(l.uid, { second_half: e.target.value })}
                          placeholder="Afternoon work note"
                          className={`w-full rounded-md border bg-surface px-2.5 py-1.5 text-[13px] focus:outline-none ${
                            le.session ? "border-danger" : "border-border focus:border-primary"
                          }`}
                        />
                      </div>
                      <div>
                        <label htmlFor={`al-fd-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Full Day <span className="text-danger-text">*</span>
                        </label>
                        <textarea
                          id={`al-fd-${l.uid}`}
                          rows={2}
                          value={l.full_day}
                          onChange={(e) => updateLine(l.uid, { full_day: e.target.value })}
                          placeholder="Full day work note"
                          className={`w-full rounded-md border bg-surface px-2.5 py-1.5 text-[13px] focus:outline-none ${
                            le.session ? "border-danger" : "border-border focus:border-primary"
                          }`}
                        />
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

      {/* Reopen Closed Milestone Dialog */}
      <Dialog open={Boolean(reopenTargetLineUid)} onOpenChange={(o) => !o && setReopenTargetLineUid(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reopen closed milestone</DialogTitle>
          </DialogHeader>
          <p className="text-[12.5px] text-muted">
            Closed milestones are hidden from activity selection. Reopen one to log activity on it:
          </p>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {closedForReopen.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface p-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-foreground">
                    {m.case_no} · {m.title}
                  </div>
                  <div className="text-[11px] text-muted">Status: {m.status}</div>
                </div>
                <AppButton
                  type="button"
                  size="sm"
                  variant="primary"
                  isLoading={reopeningId === m.id}
                  onClick={() => handleReopenMilestone(m.id)}
                >
                  Reopen &amp; select
                </AppButton>
              </div>
            ))}
          </div>
          <DialogFooter>
            <AppButton type="button" variant="outline" size="sm" onClick={() => setReopenTargetLineUid(null)}>
              Close
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
