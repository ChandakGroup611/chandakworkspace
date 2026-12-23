"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { CalendarClock, CheckCircle2, CopyCheck, Download, ListChecks, Pencil, Plus, Search, Send, Trash2, Zap } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import {
  addDailyTaskSubtask,
  carryForwardYesterdayLogs,
  deleteDailyActivity,
  getDailyTrackerQuickOptions,
  listDailyTaskSubtasks,
  quickLogOpenTasksBatch,
  submitDailyWorkForApproval,
  toggleDailyTaskSubtask,
  updateDailyActivity,
  updateDailyTrackerStatus,
  type CarryForwardLogOption,
  type DailyTrackerData,
  type QuickOpenTaskOption,
} from "@/lib/actions/liaison-daily";
import {
  TASK_TYPES,
  masterColorBadgeVariant,
  type LiaisonDailyWorkRow,
  type LiaisonSubtaskRow,
} from "@/lib/liaison/constants";
import { fieldClass, fmtDate } from "./bits";

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function DailyTrackerClient({
  data,
  initialProjectId = "",
  initialOwnerId = "",
  initialSla = "",
  canExport = false,
}: {
  data: DailyTrackerData;
  initialProjectId?: string;
  initialOwnerId?: string;
  initialSla?: string;
  canExport?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [exporting, setExporting] = useState(false);
  const [q, setQ] = useState("");
  const [projectId, setProjectId] = useState(initialProjectId);
  const [ownerId, setOwnerId] = useState(initialOwnerId);
  const [statusId, setStatusId] = useState("");
  const [priorityId, setPriorityId] = useState("");
  const [slaFilter, setSlaFilter] = useState(initialSla);

  // Sub-tasks modal for an individual parent task
  const [subModalRow, setSubModalRow] = useState<LiaisonDailyWorkRow | null>(null);
  const [subtasks, setSubtasks] = useState<LiaisonSubtaskRow[]>([]);
  const [subLoading, setSubLoading] = useState(false);
  const [subTitle, setSubTitle] = useState("");
  const [subOwnerId, setSubOwnerId] = useState("");

  // Smart quick-update open tasks modal
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickTasks, setQuickTasks] = useState<QuickOpenTaskOption[]>([]);
  const [quickEdits, setQuickEdits] = useState<
    Record<string, { selected: boolean; status_id: string; first_half_log: string; second_half_log: string }>
  >({});

  // Carry-forward from previous work day modal
  const [carryOpen, setCarryOpen] = useState(false);
  const [carryLoading, setCarryLoading] = useState(false);
  const [carryDate, setCarryDate] = useState<string | null>(null);
  const [carryRows, setCarryRows] = useState<CarryForwardLogOption[]>([]);
  const [carrySelected, setCarrySelected] = useState<Record<string, boolean>>({});

  // Full daily activity editor for logged rows
  const [editRow, setEditRow] = useState<LiaisonDailyWorkRow | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editType, setEditType] = useState("Other");
  const [editPriorityId, setEditPriorityId] = useState("");
  const [editStatusId, setEditStatusId] = useState("");
  const [editStartDate, setEditStartDate] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [noteFirst, setNoteFirst] = useState("");
  const [noteSecond, setNoteSecond] = useState("");

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return data.logs.filter((r) => {
      if (projectId && r.project_id !== projectId) return false;
      if (ownerId && r.user_id !== ownerId) return false;
      if (statusId && r.status_id !== statusId) return false;
      if (priorityId && r.priority_id !== priorityId) return false;
      if (slaFilter && r.sla_label !== slaFilter) return false;
      if (query) {
        const hay = `${r.activity_title} ${r.task_no ? `t-${r.task_no}` : ""} ${r.project_name} ${r.sub_project_name || ""} ${r.case_no || ""} ${r.user_name}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [data.logs, q, projectId, ownerId, statusId, priorityId, slaFilter]);

  const metrics = useMemo(() => {
    let onTime = 0;
    let extended = 0;
    let breached = 0;
    for (const r of filtered) {
      if (r.sla_label === "On time") onTime += 1;
      else if (r.sla_label === "Extended") extended += 1;
      else breached += 1;
    }
    return { total: filtered.length, onTime, extended, breached };
  }, [filtered]);

  function changeDate(nextDate: string) {
    if (!nextDate) return;
    router.push(`/liaison/daily-tracker?date=${nextDate}`);
  }

  function handleStatusChange(row: LiaisonDailyWorkRow, nextStatusId: string) {
    start(async () => {
      const res = await updateDailyTrackerStatus(row.id, nextStatusId, data.selectedDate);
      if (!res.success) return void toast.error(res.error);
      toast.success("Status updated");
      router.refresh();
    });
  }

  async function handleSubmitDay() {
    const ok = await confirmAction({
      title: `Submit work sheet for ${fmtDate(data.selectedDate)}?`,
      description: "Your day's logs will be submitted to the configured manager approval workflow.",
      confirmLabel: "Submit day",
    });
    if (!ok) return;
    start(async () => {
      const res = await submitDailyWorkForApproval(data.selectedDate);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Submitted ${res.data.count} item${res.data.count === 1 ? "" : "s"} for sign-off`);
      router.refresh();
    });
  }

  async function openSubtasks(row: LiaisonDailyWorkRow) {
    if (!row.task_id) return;
    setSubModalRow(row);
    setSubTitle("");
    const scoped = data.people.filter((p) => !p.projectIds || p.projectIds.includes(row.project_id));
    setSubOwnerId(scoped.find((p) => p.id === row.user_id)?.id || scoped[0]?.id || "");
    setSubLoading(true);
    const res = await listDailyTaskSubtasks(row.task_id);
    setSubLoading(false);
    if (!res.success) return void toast.error(res.error);
    setSubtasks(res.data);
  }

  function createSubtask(e: React.FormEvent) {
    e.preventDefault();
    if (!subModalRow?.task_id || !subTitle.trim()) return;
    start(async () => {
      const res = await addDailyTaskSubtask(subModalRow.task_id!, subTitle.trim(), subOwnerId || subModalRow.user_id);
      if (!res.success) return void toast.error(res.error);
      setSubTitle("");
      const listRes = await listDailyTaskSubtasks(subModalRow.task_id!);
      if (listRes.success) setSubtasks(listRes.data);
      toast.success("Sub-task added");
      router.refresh();
    });
  }

  function toggleSub(sub: LiaisonSubtaskRow) {
    start(async () => {
      const res = await toggleDailyTaskSubtask(sub.id);
      if (!res.success) return void toast.error(res.error);
      if (subModalRow?.task_id) {
        const listRes = await listDailyTaskSubtasks(subModalRow.task_id);
        if (listRes.success) setSubtasks(listRes.data);
      }
      router.refresh();
    });
  }

  const scopedSubPeople = subModalRow
    ? data.people.filter((p) => !p.projectIds || p.projectIds.includes(subModalRow.project_id))
    : [];

  async function openQuickUpdate() {
    setQuickOpen(true);
    setQuickLoading(true);
    const res = await getDailyTrackerQuickOptions(data.selectedDate);
    setQuickLoading(false);
    if (!res.success) return void toast.error(res.error);
    setQuickTasks(res.data.openTasks);
    const map: Record<string, { selected: boolean; status_id: string; first_half_log: string; second_half_log: string }> = {};
    for (const t of res.data.openTasks) {
      map[t.task_id] = {
        selected: false,
        status_id: t.status_id || data.statuses[0]?.id || "",
        first_half_log: t.existing_first_half || "",
        second_half_log: t.existing_second_half || "",
      };
    }
    setQuickEdits(map);
  }

  function saveQuickUpdates() {
    const items = quickTasks
      .filter((t) => quickEdits[t.task_id]?.selected)
      .map((t) => ({
        task_id: t.task_id,
        status_id: quickEdits[t.task_id]?.status_id || t.status_id,
        first_half_log: quickEdits[t.task_id]?.first_half_log || "",
        second_half_log: quickEdits[t.task_id]?.second_half_log || "",
      }));
    if (!items.length) return void toast.error("Select at least one open task.");
    start(async () => {
      const res = await quickLogOpenTasksBatch(items, data.selectedDate);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Saved ${res.data.logged} task update${res.data.logged === 1 ? "" : "s"} for ${fmtDate(data.selectedDate)}`);
      setQuickOpen(false);
      router.refresh();
    });
  }

  async function openCarryForward() {
    setCarryOpen(true);
    setCarryLoading(true);
    const res = await getDailyTrackerQuickOptions();
    setCarryLoading(false);
    if (!res.success) return void toast.error(res.error);
    setCarryDate(res.data.carrySourceDate);
    setCarryRows(res.data.carryForwardLogs);
    const sel: Record<string, boolean> = {};
    for (const r of res.data.carryForwardLogs) sel[r.log_id] = true;
    setCarrySelected(sel);
  }

  function saveCarryForward() {
    const ids = carryRows.filter((r) => carrySelected[r.log_id]).map((r) => r.log_id);
    if (!ids.length) return void toast.error("Select at least one activity to carry forward.");
    start(async () => {
      const res = await carryForwardYesterdayLogs(ids);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Carried forward ${res.data.copied} activit${res.data.copied === 1 ? "y" : "ies"} to today`);
      setCarryOpen(false);
      router.refresh();
    });
  }

  function openEditModal(row: LiaisonDailyWorkRow) {
    setEditRow(row);
    setEditTitle(row.activity_title);
    setEditType(row.activity_type || "Other");
    setEditPriorityId(row.priority_id || "");
    setEditStatusId(row.status_id || "");
    setEditStartDate(row.start_date);
    setEditDueDate(row.due_date);
    setEditNotes(row.notes || "");
    setNoteFirst(row.first_half_log || "");
    setNoteSecond(row.second_half_log || "");
  }

  function saveEditedActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!editRow) return;
    start(async () => {
      const res = await updateDailyActivity(editRow.id, {
        activity_title: editTitle,
        activity_type: editType,
        priority_id: editPriorityId || null,
        status_id: editStatusId || null,
        start_date: editStartDate,
        due_date: editDueDate,
        notes: editNotes,
        first_half_log: noteFirst,
        second_half_log: noteSecond,
        log_date: data.selectedDate,
      });
      if (!res.success) return void toast.error(res.error);
      toast.success("Activity updated");
      setEditRow(null);
      router.refresh();
    });
  }

  async function handleDeleteRow(row: LiaisonDailyWorkRow) {
    const ok = await confirmAction({
      title: `Delete "${row.activity_title}"?`,
      description: row.task_id
        ? "Removes today's daily activity log. The linked milestone/project task stays intact."
        : "Removes this daily work log from Daily tracker.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    start(async () => {
      const res = await deleteDailyActivity(row.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Activity deleted");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Active on {fmtDate(data.selectedDate)}</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-heading">{metrics.total}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">On time</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-success-text">{metrics.onTime}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Extended</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-warning-text">{metrics.extended}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">SLA breached</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-danger-text">{metrics.breached}</p>
        </div>
      </div>

      <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="inline-flex w-full items-center justify-between gap-1 rounded-md border border-border bg-sunken px-2 py-1 sm:w-auto sm:justify-start">
              <AppButton size="sm" variant="ghost" onClick={() => changeDate(addDaysIso(data.selectedDate, -1))}>
                Prev
              </AppButton>
              <label className="inline-flex items-center px-1 text-[13px] font-medium text-foreground">
                <input
                  type="date"
                  value={data.selectedDate}
                  onChange={(e) => changeDate(e.target.value)}
                  aria-label="Work date"
                  className="bg-transparent text-[13px] font-medium focus:outline-none"
                />
              </label>
              <AppButton size="sm" variant="ghost" onClick={() => changeDate(addDaysIso(data.selectedDate, 1))}>
                Next
              </AppButton>
              {data.selectedDate !== data.today && (
                <AppButton size="sm" variant="secondary" onClick={() => changeDate(data.today)}>
                  Today
                </AppButton>
              )}
            </div>

            <label className="relative block w-full sm:w-64">
              <span className="sr-only">Search activities</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search activity or T-no..."
                className={`${fieldClass} pl-8`}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canExport && filtered.length > 0 && (
              <AppButton
                size="sm"
                variant="secondary"
                isLoading={exporting}
                onClick={async () => {
                  setExporting(true);
                  try {
                    const { downloadWorkbook } = await import("./excel");
                    await downloadWorkbook(`liaison-daily-tracker-${data.selectedDate}.xlsx`, [
                      {
                        name: "Daily Tracker",
                        columns: [
                          { header: "Work Date", key: "work_date", width: 14 },
                          { header: "Activity", key: "activity_title", width: 32 },
                          { header: "Project", key: "project_name", width: 20 },
                          { header: "Sub-project", key: "sub_project_name", width: 18 },
                          { header: "Owner", key: "user_name", width: 20 },
                          { header: "Priority", key: "priority", width: 12 },
                          { header: "Status", key: "status", width: 14 },
                          { header: "Start Date", key: "start_date", width: 14 },
                          { header: "Due Date", key: "due_date", width: 14 },
                          { header: "Days Taken", key: "tat_days", width: 12 },
                          { header: "Plan Days", key: "plan_days", width: 12 },
                          { header: "SLA", key: "sla_label", width: 12 },
                          { header: "Extended Days", key: "extended_days", width: 14 },
                          { header: "First Half Log", key: "first_half_log", width: 28 },
                          { header: "Second Half Log", key: "second_half_log", width: 28 },
                        ],
                        rows: filtered.map((r) => ({
                          work_date: data.selectedDate,
                          activity_title: r.activity_title,
                          project_name: r.project_name || "",
                          sub_project_name: r.sub_project_name || "",
                          user_name: r.user_name || "",
                          priority: r.priority || "",
                          status: r.status || "",
                          start_date: r.start_date || "",
                          due_date: r.due_date || "",
                          tat_days: r.tat_days ?? 0,
                          plan_days: r.plan_days ?? 0,
                          sla_label: r.sla_label || "",
                          extended_days: r.extended_days ?? 0,
                          first_half_log: r.first_half_log || "",
                          second_half_log: r.second_half_log || "",
                        })),
                      },
                    ]);
                    toast.success(`Exported ${filtered.length} activit${filtered.length === 1 ? "y" : "ies"} to Excel.`);
                  } catch {
                    toast.error("Couldn't build the Excel file. Try again.");
                  } finally {
                    setExporting(false);
                  }
                }}
                leftIcon={<Download className="h-3.5 w-3.5" />}
              >
                Export to Excel
              </AppButton>
            )}
            {data.canCreate && (
              <>
                <AppButton size="sm" variant="outline" disabled={pending} onClick={openQuickUpdate} leftIcon={<Zap className="h-3.5 w-3.5" />}>
                  Quick-update tasks
                </AppButton>
                <AppButton size="sm" variant="outline" disabled={pending} onClick={openCarryForward} leftIcon={<CopyCheck className="h-3.5 w-3.5" />}>
                  Carry forward
                </AppButton>
                <AppButton size="sm" variant="secondary" disabled={pending} onClick={handleSubmitDay} leftIcon={<Send className="h-3.5 w-3.5" />}>
                  Submit day
                </AppButton>
                <Link href="/liaison/daily-tracker/new">
                  <AppButton size="sm" variant="primary" leftIcon={<Plus className="h-4 w-4" />}>
                    Log activity
                  </AppButton>
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Filter by project" className={fieldClass}>
            <option value="">All projects</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} aria-label="Filter by user" className={fieldClass}>
            <option value="">All users</option>
            {data.people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select value={statusId} onChange={(e) => setStatusId(e.target.value)} aria-label="Filter by status" className={fieldClass}>
            <option value="">All statuses</option>
            {data.statuses.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select value={priorityId} onChange={(e) => setPriorityId(e.target.value)} aria-label="Filter by priority" className={fieldClass}>
            <option value="">All priorities</option>
            {data.priorities.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select value={slaFilter} onChange={(e) => setSlaFilter(e.target.value)} aria-label="Filter by SLA health" className={`${fieldClass} col-span-2 sm:col-span-1`}>
            <option value="">All SLA</option>
            <option value="On time">On time</option>
            <option value="Extended">Extended</option>
            <option value="Breached">Breached</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface shadow-sm">
        {filtered.length === 0 ? (
          <EmptyState
            compact
            title={`No activities logged for ${fmtDate(data.selectedDate)}`}
            action={
              data.canCreate ? (
                <Link href="/liaison/daily-tracker/new">
                  <AppButton size="sm" leftIcon={<Plus className="h-4 w-4" />}>Log activity</AppButton>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-[13.5px]">
                <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                  <tr>
                    <th className="px-4 py-2.5">Activity</th>
                    <th className="px-4 py-2.5">Project</th>
                    <th className="px-4 py-2.5">Owner</th>
                    <th className="px-4 py-2.5">Priority</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Start → Due</th>
                    <th className="px-4 py-2.5">TAT / SLA</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-hover">
                      <td className="max-w-[300px] px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.task_no && r.task_id ? (
                            <Link href={`/liaison/tasks/${r.task_id}`} className="font-mono text-[12px] font-semibold text-primary hover:underline">
                              T-{r.task_no}
                            </Link>
                          ) : null}
                          {r.task_id ? (
                            <Link href={`/liaison/tasks/${r.task_id}`} className="font-medium text-heading hover:text-primary hover:underline">
                              {r.activity_title}
                            </Link>
                          ) : (
                            <span className="font-medium text-heading">{r.activity_title}</span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                          <span>{r.activity_type}</span>
                          {r.case_no && r.case_id && (
                            <Link href={`/liaison/cases/${r.case_id}`} className="text-primary hover:underline">
                              {r.case_no}{r.stage_seq ? ` · Step ${r.stage_seq}` : ""}
                            </Link>
                          )}
                          {r.task_id && (
                            <button
                              type="button"
                              onClick={() => openSubtasks(r)}
                              className="inline-flex items-center gap-1 rounded border border-border bg-sunken px-1.5 py-0.5 text-[11.5px] font-medium text-foreground hover:border-primary"
                            >
                              <ListChecks className="h-3 w-3 text-muted" />
                              {r.subtask_done_count}/{r.subtask_count} sub-tasks
                            </button>
                          )}
                        </div>
                        <HalfDayLog first={r.first_half_log} second={r.second_half_log} />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-foreground">{r.project_name}</div>
                        {r.sub_project_name && <div className="text-[12px] text-muted">{r.sub_project_name}</div>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{r.user_name}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <AppBadge variant={masterColorBadgeVariant(r.priority_color)} withDot>
                          {r.priority}
                        </AppBadge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {r.can_edit && data.statuses.length > 0 ? (
                          <select
                            aria-label={`Status for ${r.activity_title}`}
                            disabled={pending}
                            value={r.status_id || ""}
                            onChange={(e) => handleStatusChange(r, e.target.value)}
                            className="h-8 rounded-md border border-border bg-surface px-2 text-[12.5px] font-medium text-foreground focus:border-primary focus:outline-none"
                          >
                            {data.statuses.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                        ) : (
                          <AppBadge variant={masterColorBadgeVariant(r.status_color)} withDot>
                            {r.status}
                          </AppBadge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="tabular-nums text-foreground">
                          {fmtDate(r.start_date)} → {fmtDate(r.due_date)}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                          {r.extended_days > 0 && (
                            <span
                              title={
                                r.original_end_date
                                  ? `Original due: ${fmtDate(r.original_end_date)} · Extended ${r.extension_count || 1}x (+${r.extended_days}d)`
                                  : `Extended +${r.extended_days}d`
                              }
                              className="rounded bg-warning/15 px-1.5 py-0.5 font-medium text-warning-text"
                            >
                              +{r.extended_days}d ext
                            </span>
                          )}
                          {r.has_pending_extension && <AppBadge variant="warning">Ext pending</AppBadge>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="tabular-nums text-[12.5px] text-foreground">
                          {r.tat_days}d / {r.plan_days}d
                        </div>
                        <AppBadge
                          variant={r.sla_label === "On time" ? "success" : r.sla_label === "Extended" ? "warning" : "danger"}
                        >
                          {r.sla_label}
                        </AppBadge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {r.can_edit && (
                            <AppButton
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditModal(r)}
                              leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            >
                              {r.id.startsWith("task:") ? "Log / Edit" : "Edit"}
                            </AppButton>
                          )}
                          {r.can_delete && !r.id.startsWith("task:") && (
                            <AppButton
                              size="icon"
                              variant="ghost"
                              aria-label={`Delete ${r.activity_title}`}
                              disabled={pending}
                              onClick={() => handleDeleteRow(r)}
                              className="text-danger-text hover:bg-danger/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </AppButton>
                          )}
                          {r.task_id && r.status_category !== "Done" && r.can_edit && (
                            <Link href={`/liaison/daily-tracker/${r.task_id}/extend`}>
                              <AppButton size="sm" variant="outline" leftIcon={<CalendarClock className="h-3.5 w-3.5" />}>
                                Extend
                              </AppButton>
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {filtered.map((r) => (
                <li key={r.id} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-heading">
                        {r.task_no ? <span className="mr-1.5 font-mono text-[12px] text-primary">T-{r.task_no}</span> : null}
                        {r.activity_title}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted">
                        {r.project_name}
                        {r.sub_project_name ? ` / ${r.sub_project_name}` : ""} · {r.user_name}
                      </p>
                      <HalfDayLog first={r.first_half_log} second={r.second_half_log} />
                    </div>
                    <AppBadge variant={r.sla_label === "On time" ? "success" : r.sla_label === "Extended" ? "warning" : "danger"}>
                      {r.sla_label}
                    </AppBadge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                    <AppBadge variant={masterColorBadgeVariant(r.priority_color)} withDot>{r.priority}</AppBadge>
                    <span className="tabular-nums text-subtle">
                      {fmtDate(r.start_date)} → {fmtDate(r.due_date)}
                    </span>
                    {r.extended_days > 0 && <AppBadge variant="warning">+{r.extended_days}d ext</AppBadge>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {r.can_edit && data.statuses.length > 0 && (
                      <select
                        aria-label={`Status for ${r.activity_title}`}
                        disabled={pending}
                        value={r.status_id || ""}
                        onChange={(e) => handleStatusChange(r, e.target.value)}
                        className="h-10 min-w-[140px] flex-1 rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium text-foreground"
                      >
                        {data.statuses.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    )}
                    {r.task_id && (
                      <AppButton size="sm" variant="secondary" className="min-h-10" onClick={() => openSubtasks(r)} leftIcon={<ListChecks className="h-3.5 w-3.5" />}>
                        Sub-tasks ({r.subtask_done_count}/{r.subtask_count})
                      </AppButton>
                    )}
                    {r.can_edit && (
                      <AppButton size="sm" variant="ghost" className="min-h-10" onClick={() => openEditModal(r)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                        {r.id.startsWith("task:") ? "Log / Edit" : "Edit"}
                      </AppButton>
                    )}
                    {r.can_delete && !r.id.startsWith("task:") && (
                      <AppButton
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${r.activity_title}`}
                        className="min-h-10 text-danger-text hover:bg-danger/10"
                        disabled={pending}
                        onClick={() => handleDeleteRow(r)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </AppButton>
                    )}
                    {r.task_id && r.status_category !== "Done" && r.can_edit && (
                      <Link href={`/liaison/daily-tracker/${r.task_id}/extend`}>
                        <AppButton size="sm" variant="outline" className="min-h-10" leftIcon={<CalendarClock className="h-3.5 w-3.5" />}>
                          Extend
                        </AppButton>
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <Dialog open={subModalRow !== null} onOpenChange={(o) => !o && setSubModalRow(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Sub-tasks · {subModalRow?.task_no ? `T-${subModalRow.task_no} ` : ""}{subModalRow?.activity_title}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {subLoading ? (
              <p className="py-4 text-center text-[13px] text-muted">Loading sub-tasks...</p>
            ) : subtasks.length === 0 ? (
              <p className="py-2 text-[13px] text-muted">No sub-tasks added yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {subtasks.map((st) => {
                  const done = st.status === "Done";
                  return (
                    <li key={st.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => toggleSub(st)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <CheckCircle2 className={`h-4 w-4 shrink-0 ${done ? "text-success-text" : "text-muted"}`} />
                        <span className={`truncate text-[13.5px] ${done ? "text-muted line-through" : "font-medium text-foreground"}`}>
                          {st.title}
                        </span>
                      </button>
                      <span className="shrink-0 text-[12px] text-muted">{st.owner_name}</span>
                    </li>
                  );
                })}
              </ul>
            )}

            {subModalRow?.can_edit && (
              <form onSubmit={createSubtask} className="space-y-2 border-t border-border pt-3">
                <div className="grid gap-2 sm:grid-cols-12">
                  <input
                    className={`${fieldClass} sm:col-span-7`}
                    value={subTitle}
                    onChange={(e) => setSubTitle(e.target.value)}
                    placeholder="Add sub-task title..."
                  />
                  <select
                    className={`${fieldClass} sm:col-span-5`}
                    value={subOwnerId}
                    onChange={(e) => setSubOwnerId(e.target.value)}
                    aria-label="Sub-task owner"
                  >
                    {scopedSubPeople.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end">
                  <AppButton type="submit" size="sm" isLoading={pending} disabled={!subTitle.trim()} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                    Add sub-task
                  </AppButton>
                </div>
              </form>
            )}
          </div>
          <DialogFooter>
            <AppButton type="button" variant="secondary" onClick={() => setSubModalRow(null)}>Close</AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quick-update open assigned tasks (preserves all task columns: Project, Sub-project, Milestone, Stage, Priority, Dates) */}
      <Dialog open={quickOpen} onOpenChange={(o) => !o && setQuickOpen(false)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Quick-update my open tasks ({fmtDate(data.today)})</DialogTitle>
          </DialogHeader>
          <p className="text-[12.5px] text-muted">
            Select tasks you worked on today, update their status, and record 1st/2nd half notes. All existing task fields (Project, Sub-project, Milestone, Stage, Priority, Dates) are saved automatically.
          </p>
          {quickLoading ? (
            <p className="py-6 text-center text-[13px] text-muted">Loading open tasks...</p>
          ) : quickTasks.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted">All open tasks assigned to you are already logged for today, or none are open.</p>
          ) : (
            <div className="space-y-3">
              {quickTasks.map((t) => {
                const ed = quickEdits[t.task_id] || { selected: false, status_id: t.status_id || "", first_half_log: "", second_half_log: "" };
                const patch = (next: Partial<typeof ed>) =>
                  setQuickEdits((p) => ({
                    ...p,
                    [t.task_id]: { ...ed, selected: next.selected ?? true, ...next },
                  }));
                return (
                  <div key={t.task_id} className={`rounded-xl border p-3 ${ed.selected ? "border-primary/50 bg-primary/[0.03]" : "border-border bg-surface"}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 accent-primary"
                          checked={ed.selected}
                          onChange={(e) => setQuickEdits((p) => ({ ...p, [t.task_id]: { ...ed, selected: e.target.checked } }))}
                        />
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-heading flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[12px] text-primary">T-{t.task_no}</span>
                            <span>{t.title}</span>
                            {t.already_logged && (
                              <AppBadge variant="info" className="text-[10.5px]">Logged · merge update</AppBadge>
                            )}
                          </p>
                          <p className="mt-0.5 text-[12px] text-muted">
                            {t.project_name}
                            {t.sub_project_name ? ` / ${t.sub_project_name}` : ""}
                            {t.case_no ? ` · ${t.case_no}` : ""}
                            {t.stage_seq ? ` (Step ${t.stage_seq})` : ""}
                            {` · ${t.task_type} · ${t.priority} · ${fmtDate(t.start_date)} → ${fmtDate(t.due_date)}`}
                          </p>
                        </div>
                      </label>
                      <select
                        aria-label={`Status for T-${t.task_no}`}
                        value={ed.status_id}
                        onChange={(e) => patch({ status_id: e.target.value })}
                        className="h-9 rounded-md border border-border bg-surface px-2.5 text-[12.5px] font-medium text-foreground"
                      >
                        {data.statuses.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      <input
                        className={fieldClass}
                        value={ed.first_half_log}
                        onChange={(e) => patch({ first_half_log: e.target.value })}
                        placeholder="1st half remark (morning)"
                      />
                      <input
                        className={fieldClass}
                        value={ed.second_half_log}
                        onChange={(e) => patch({ second_half_log: e.target.value })}
                        placeholder="2nd half remark (afternoon)"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <DialogFooter className="gap-2">
            <AppButton type="button" variant="secondary" onClick={() => setQuickOpen(false)}>Cancel</AppButton>
            <AppButton
              type="button"
              variant="primary"
              isLoading={pending}
              disabled={quickLoading || !quickTasks.some((t) => quickEdits[t.task_id]?.selected)}
              onClick={saveQuickUpdates}
            >
              Save selected updates
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Carry forward previous work day logs (all columns preserved) */}
      <Dialog open={carryOpen} onOpenChange={(o) => !o && setCarryOpen(false)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Carry forward ongoing activities to today</DialogTitle>
          </DialogHeader>
          {carryLoading ? (
            <p className="py-6 text-center text-[13px] text-muted">Checking previous logs...</p>
          ) : carryRows.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted">No unlogged open activities found from your previous work day.</p>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[12.5px] text-muted">
                Found {carryRows.length} open item{carryRows.length === 1 ? "" : "s"} from {carryDate ? fmtDate(carryDate) : "previous day"}. Every column (Project, Sub-project, Milestone, Stage, Type, Priority, Dates) stays preserved.
              </p>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {carryRows.map((r) => (
                  <li key={r.log_id} className="p-3">
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 accent-primary"
                        checked={Boolean(carrySelected[r.log_id])}
                        onChange={(e) => setCarrySelected((p) => ({ ...p, [r.log_id]: e.target.checked }))}
                      />
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-heading">
                          {r.task_no ? <span className="mr-1.5 font-mono text-[12px] text-primary">T-{r.task_no}</span> : null}
                          {r.activity_title}
                        </p>
                        <p className="mt-0.5 text-[12px] text-muted">
                          {r.project_name}
                          {r.sub_project_name ? ` / ${r.sub_project_name}` : ""}
                          {r.case_no ? ` · ${r.case_no}` : ""}
                          {r.stage_seq ? ` (Step ${r.stage_seq})` : ""}
                          {` · ${r.activity_type} · ${r.priority} · ${r.status}`}
                        </p>
                      </div>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter className="gap-2">
            <AppButton type="button" variant="secondary" onClick={() => setCarryOpen(false)}>Cancel</AppButton>
            <AppButton
              type="button"
              variant="primary"
              isLoading={pending}
              disabled={carryLoading || !carryRows.some((r) => carrySelected[r.log_id])}
              onClick={saveCarryForward}
            >
              Copy selected to today
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit activity details + 1st/2nd half log on a logged row */}
      <Dialog open={editRow !== null} onOpenChange={(o) => !o && setEditRow(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Edit activity · {editRow?.task_no ? `T-${editRow.task_no} ` : ""}{editRow?.activity_title}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveEditedActivity} className="space-y-3">
            <label className="block space-y-1 text-[12.5px]">
              <span className="font-medium text-subtle">Activity title *</span>
              <input
                required
                className={fieldClass}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Activity title"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1 text-[12.5px]">
                <span className="font-medium text-subtle">Type</span>
                <select className={fieldClass} value={editType} onChange={(e) => setEditType(e.target.value)}>
                  {TASK_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              {data.priorities.length > 0 && (
                <label className="block space-y-1 text-[12.5px]">
                  <span className="font-medium text-subtle">Priority</span>
                  <select className={fieldClass} value={editPriorityId} onChange={(e) => setEditPriorityId(e.target.value)}>
                    {data.priorities.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {data.statuses.length > 0 && (
                <label className="block space-y-1 text-[12.5px]">
                  <span className="font-medium text-subtle">Status</span>
                  <select className={fieldClass} value={editStatusId} onChange={(e) => setEditStatusId(e.target.value)}>
                    {data.statuses.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!editRow?.task_id ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-[12.5px]">
                  <span className="font-medium text-subtle">Start date</span>
                  <input type="date" className={fieldClass} value={editStartDate} onChange={(e) => setEditStartDate(e.target.value)} />
                </label>
                <label className="block space-y-1 text-[12.5px]">
                  <span className="font-medium text-subtle">Due date</span>
                  <input type="date" min={editStartDate || undefined} className={fieldClass} value={editDueDate} onChange={(e) => setEditDueDate(e.target.value)} />
                </label>
              </div>
            ) : (
              <p className="text-[12px] text-muted">
                Schedule ({fmtDate(editStartDate)} → {fmtDate(editDueDate)}) is linked to T-{editRow.task_no}; use Extend to request a due date change.
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-[12.5px]">
                <span className="font-medium text-subtle">1st half of the day</span>
                <textarea
                  className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[72px] py-2`}
                  value={noteFirst}
                  maxLength={2000}
                  onChange={(e) => setNoteFirst(e.target.value)}
                  placeholder="Morning work done..."
                />
              </label>
              <label className="block space-y-1 text-[12.5px]">
                <span className="font-medium text-subtle">2nd half of the day</span>
                <textarea
                  className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[72px] py-2`}
                  value={noteSecond}
                  maxLength={2000}
                  onChange={(e) => setNoteSecond(e.target.value)}
                  placeholder="Afternoon work done..."
                />
              </label>
            </div>
            <label className="block space-y-1 text-[12.5px]">
              <span className="font-medium text-subtle">Notes / remarks</span>
              <textarea
                className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[60px] py-2`}
                value={editNotes}
                maxLength={2000}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Additional remarks..."
              />
            </label>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="secondary" onClick={() => setEditRow(null)}>Cancel</AppButton>
              <AppButton type="submit" variant="primary" isLoading={pending}>Save changes</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function HalfDayLog({ first, second }: { first: string | null; second: string | null }) {
  if (!first && !second) return null;
  return (
    <dl className="mt-1.5 space-y-0.5 text-[12px] leading-snug">
      {first && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 font-medium text-subtle">1st half:</dt>
          <dd className="whitespace-pre-line text-foreground">{first}</dd>
        </div>
      )}
      {second && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 font-medium text-subtle">2nd half:</dt>
          <dd className="whitespace-pre-line text-foreground">{second}</dd>
        </div>
      )}
    </dl>
  );
}
