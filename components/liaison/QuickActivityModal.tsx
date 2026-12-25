"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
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
  getQuickActivityOptions,
  saveQuickTwoModeActivity,
  type QuickActivityOptions,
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

const STATUS_OPTIONS = [
  { value: "In progress", label: "In progress" },
  { value: "Waiting on authority", label: "Waiting on authority" },
  { value: "On hold", label: "On hold" },
  { value: "Done", label: "Completed / Done" },
] as const;

const SESSIONS = [
  { value: "1st half", label: "1st half (Morning)" },
  { value: "2nd half", label: "2nd half (Afternoon)" },
  { value: "Full day", label: "Full day" },
] as const;

export function QuickActivityModal({
  open,
  onOpenChange,
  defaultMode = "task",
  projectId,
  caseId,
  caseNo,
  stageId,
  taskId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultMode?: "task" | "general";
  projectId?: string | null;
  caseId?: string | null;
  caseNo?: string | null;
  stageId?: string | null;
  taskId?: string | null;
  onSaved?: () => void;
}) {
  const [mode, setMode] = useState<"task" | "general">(defaultMode);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [opts, setOpts] = useState<QuickActivityOptions>({ projects: [], milestones: [], tasks: [] });

  const [activityDate, setActivityDate] = useState(() => todayIST());
  const [session, setSession] = useState<"1st half" | "2nd half" | "Full day">("1st half");
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [status, setStatus] = useState<string>("In progress");
  const [note, setNote] = useState("");
  const [markDone, setMarkDone] = useState(false);

  const [pickedProjectId, setPickedProjectId] = useState<string>(projectId || "");
  const [pickedCaseId, setPickedCaseId] = useState<string>(caseId || "");
  const [pickedTaskId, setPickedTaskId] = useState<string>(taskId || "");

  useEffect(() => {
    if (!open) return;
    setMode(defaultMode);
    setActivityDate(todayIST());
    setSession("1st half");
    setCategory(CATEGORIES[0]);
    setStatus("In progress");
    setNote("");
    setMarkDone(false);
    setPickedProjectId(projectId || "");
    setPickedCaseId(caseId || "");
    setPickedTaskId(taskId || "");

    setLoading(true);
    void (async () => {
      try {
        const res = await getQuickActivityOptions(projectId || null);
        if (!res.success) {
          toast.error(res.error);
          return;
        }
        setOpts(res.data);
        if (!projectId && res.data.projects.length > 0) {
          setPickedProjectId(res.data.projects[0].id);
        }
        const matchedTask =
          (taskId && res.data.tasks.find((t) => t.id === taskId)) ||
          (stageId && res.data.tasks.find((t) => t.stage_id === stageId)) ||
          (caseId && res.data.tasks.find((t) => t.case_id === caseId)) ||
          res.data.tasks[0] ||
          null;
        if (matchedTask) setPickedTaskId(matchedTask.id);
        else if (defaultMode === "task") setMode("general");
      } catch {
        toast.error("Could not load tasks for activity logging.");
      } finally {
        setLoading(false);
      }
    })();
  }, [open, defaultMode, projectId, caseId, stageId, taskId]);

  const filteredMilestones = useMemo(
    () => (pickedProjectId ? opts.milestones.filter((m) => m.project_id === pickedProjectId) : opts.milestones),
    [opts.milestones, pickedProjectId]
  );

  const filteredTasks = useMemo(() => {
    let list = opts.tasks;
    if (mode === "general" && pickedCaseId) list = list.filter((t) => t.case_id === pickedCaseId);
    else if (mode === "general" && pickedProjectId) list = list.filter((t) => t.project_id === pickedProjectId);
    else if (mode === "task" && caseId) {
      const caseTasks = list.filter((t) => t.case_id === caseId);
      if (caseTasks.length > 0) return caseTasks;
    }
    return list;
  }, [opts.tasks, mode, pickedCaseId, pickedProjectId, caseId]);

  async function handleSave() {
    if (!note.trim()) return void toast.error("Enter what was done before saving.");
    if (mode === "task" && !pickedTaskId) return void toast.error("Choose a linked task (or switch to General Activity).");
    if (mode === "general" && !pickedProjectId) return void toast.error("Choose a project.");

    setSaving(true);
    try {
      const res = await saveQuickTwoModeActivity({
        mode,
        activity_date: activityDate,
        session,
        category,
        status,
        note,
        mark_done: mode === "task" ? markDone || status === "Done" : false,
        project_id: pickedProjectId || null,
        case_id: pickedCaseId || caseId || null,
        stage_id: stageId || null,
        task_id: pickedTaskId || null,
      });
      if (!res.success) return void toast.error(res.error);
      toast.success(
        mode === "task"
          ? `Logged ${session} activity (${res.data.updated_task_status || status}).`
          : `Logged ${session} General Activity.`
      );
      onOpenChange(false);
      onSaved?.();
    } catch {
      toast.error("Failed to save daily activity.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log Daily Activity</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading tasks &amp; projects…
          </div>
        ) : (
          <div className="space-y-4 py-1">
            {/* 2-Mode Toggle */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode("task")}
                className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                  mode === "task"
                    ? "border-primary bg-primary/10"
                    : "border-border bg-surface hover:bg-surface-hover"
                }`}
              >
                <p className={`text-[13.5px] font-semibold ${mode === "task" ? "text-primary" : "text-heading"}`}>
                  Task-Based Activity
                </p>
                <p className="text-[11.5px] text-muted">Work done to complete a specific Task</p>
              </button>
              <button
                type="button"
                onClick={() => setMode("general")}
                className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                  mode === "general"
                    ? "border-primary bg-primary/10"
                    : "border-border bg-surface hover:bg-surface-hover"
                }`}
              >
                <p className={`text-[13.5px] font-semibold ${mode === "general" ? "text-primary" : "text-heading"}`}>
                  General Activity
                </p>
                <p className="text-[11.5px] text-muted">Standalone call, visit, meeting, or follow-up</p>
              </button>
            </div>

            {mode === "task" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-foreground">
                    1. Activity date *
                  </label>
                  <input
                    type="date"
                    value={activityDate}
                    onChange={(e) => setActivityDate(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-foreground">
                    2. Linked Task *
                  </label>
                  <select
                    value={pickedTaskId}
                    onChange={(e) => setPickedTaskId(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                  >
                    <option value="">Choose a task…</option>
                    {filteredTasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        T-{t.task_no} · {t.title} ({t.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-foreground">
                    3. Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-foreground">
                    4. Status *
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-foreground">
                      1. Project (optional)
                    </label>
                    <select
                      value={pickedProjectId}
                      onChange={(e) => {
                        setPickedProjectId(e.target.value);
                        setPickedCaseId("");
                        setPickedTaskId("");
                      }}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                    >
                      <option value="">Choose project…</option>
                      {opts.projects.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-foreground">
                      2. Milestone (optional)
                    </label>
                    <select
                      value={pickedCaseId}
                      onChange={(e) => {
                        setPickedCaseId(e.target.value);
                        setPickedTaskId("");
                      }}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                    >
                      <option value="">None</option>
                      {filteredMilestones.map((m) => (
                        <option key={m.id} value={m.id}>{m.case_no} · {m.title}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-foreground">
                      3. Task (optional)
                    </label>
                    <select
                      value={pickedTaskId}
                      onChange={(e) => setPickedTaskId(e.target.value)}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                    >
                      <option value="">None</option>
                      {filteredTasks.map((t) => (
                        <option key={t.id} value={t.id}>T-{t.task_no} · {t.title}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-foreground">
                      4. Category *
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-foreground">
                      5. Activity date *
                    </label>
                    <input
                      type="date"
                      value={activityDate}
                      onChange={(e) => setActivityDate(e.target.value)}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-foreground">
                      6. Status *
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Option 1: Session (1st half / 2nd half / Full day) aligned side-by-side with note */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr] sm:items-start">
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-foreground">
                  Session (1st / 2nd half) *
                </label>
                <select
                  value={session}
                  onChange={(e) => setSession(e.target.value as "1st half" | "2nd half" | "Full day")}
                  className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px]"
                >
                  {SESSIONS.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-foreground">
                  {mode === "task" ? "What did you do to complete this task? *" : "Activity note / follow-up details *"}
                </label>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Submitted revised layout drawing to BMC desk and collected inward stamp."
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[13px]"
                />
              </div>
            </div>

            {mode === "task" && (
              <label className="inline-flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-[12.5px] font-semibold text-success-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={markDone || status === "Done"}
                  onChange={(e) => {
                    setMarkDone(e.target.checked);
                    if (e.target.checked) setStatus("Done");
                  }}
                  className="h-4 w-4 rounded border-border accent-success"
                />
                <span>Mark this Task as Done in the same click</span>
              </label>
            )}
          </div>
        )}

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
          <Link
            href={`/liaison/daily-tracker${projectId ? `?projectId=${encodeURIComponent(projectId)}${caseNo ? `&q=${encodeURIComponent(caseNo)}` : ""}` : ""}`}
            className="text-[12.5px] font-semibold text-primary hover:underline"
          >
            View all Daily Tracker logs ›
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <AppButton type="button" variant="secondary" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancel
            </AppButton>
            <AppButton type="button" variant="primary" isLoading={saving} disabled={loading} onClick={handleSave}>
              Save Daily Activity
            </AppButton>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
