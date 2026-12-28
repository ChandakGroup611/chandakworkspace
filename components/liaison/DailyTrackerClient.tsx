"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { CalendarClock, CheckCircle2, ExternalLink, Eye, Lock, MoreHorizontal, SlidersHorizontal, CopyCheck, Download, Info, ListChecks, Pencil, Plus, RotateCcw, Search, Send, Trash2, Zap } from "lucide-react";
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
  updateDailyTrackerStatus,
  type CarryForwardLogOption,
  type DailyTrackerData,
  type QuickOpenTaskOption,
} from "@/lib/actions/liaison-daily";
import {
  masterColorBadgeVariant,
  type LiaisonDailyWorkRow,
  type LiaisonSubtaskRow,
} from "@/lib/liaison/constants";
import { fieldClass, fmtDate } from "./bits";
import { WORK_ORIGIN_OPTIONS, WorkKindBadge, WorkLinkText } from "./WorkKind";
import * as Popover from "@radix-ui/react-popover";
import { DeleteTaskDialog } from "./DeleteTaskButton";
import { MultiLineActivityModal, type ActivityModalRecord } from "./MultiLineActivityModal";
import { parseSessionNotes } from "@/lib/liaison/session-notes";
import { ActivityQuickUpdateModal } from "./ActivityQuickUpdateModal";
import { MultiPick, joinIds, pass, splitIds } from "@/components/ui/MultiPick";
import { WORK_ORIGIN_LABEL, workLinkLabel, workLinkOf, type WorkLink, type WorkOrigin } from "@/lib/liaison/work-kind";

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

type SlaFilter = "" | "On time" | "Extended" | "Breached";
type EntryFilter = "" | "logged" | "not-logged";

/** Real daily logs have their own id; open tasks not logged yet on this day come as "task:<id>". */
const isNotLogged = (r: LiaisonDailyWorkRow) => r.id.startsWith("task:");

const SIGN_OFF: Record<string, { label: string; variant: "info" | "success" | "danger" }> = {
  Pending: { label: "Sent for sign-off", variant: "info" },
  Approved: { label: "Signed off", variant: "success" },
  Rejected: { label: "Sent back", variant: "danger" },
};

export function DailyTrackerClient({
  data,
  initial = {},
  canExport = false,
}: {
  data: DailyTrackerData;
  /** Filters read from the address, so a filtered view can be shared and survives Back and Refresh. */
  initial?: { q?: string; projectId?: string; ownerId?: string; statusId?: string; priorityId?: string; sla?: string; entry?: string; kind?: string; link?: string };
  canExport?: boolean;
}) {
  const [exporting, setExporting] = useState(false);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(initial.q || "");
  // project, person, status, priority and kind can each take several values (comma list in the URL)
  const [projectId, setProjectId] = useState<string[]>(splitIds(initial.projectId));
  const [ownerId, setOwnerId] = useState<string[]>(splitIds(initial.ownerId));
  const [statusId, setStatusId] = useState<string[]>(splitIds(initial.statusId));
  const [priorityId, setPriorityId] = useState<string[]>(splitIds(initial.priorityId));
  const [slaFilter, setSlaFilter] = useState<string[]>(() => splitIds(initial.sla).filter((x) => ["On time", "Extended", "Breached"].includes(x)));
  const [entryFilter, setEntryFilter] = useState<string[]>(() => splitIds(initial.entry).filter((x) => ["logged", "not-logged"].includes(x)));
  const [kind, setKind] = useState<string[]>(splitIds(initial.kind).filter((k) => WORK_ORIGIN_OPTIONS.some((o) => o.id === k)));
  const [link, setLink] = useState<string[]>(() => splitIds(initial.link).filter((x) => ["milestone", "project"].includes(x)));
  const isToday = data.selectedDate === data.today;

  // Keep the filters in the address (replace, so typing in search does not fill the Back history).
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = setTimeout(() => {
      const sp = new URLSearchParams();
      if (data.selectedDate !== data.today) sp.set("date", data.selectedDate);
      if (q.trim()) sp.set("q", q.trim());
      if (projectId.length) sp.set("projectId", joinIds(projectId));
      if (ownerId.length) sp.set("ownerId", joinIds(ownerId));
      if (statusId.length) sp.set("status", joinIds(statusId));
      if (priorityId.length) sp.set("priority", joinIds(priorityId));
      if (slaFilter.length) sp.set("sla", joinIds(slaFilter));
      if (entryFilter.length) sp.set("entry", joinIds(entryFilter));
      if (kind.length) sp.set("kind", joinIds(kind));
      if (link.length) sp.set("link", joinIds(link));
      const qs = sp.toString();
      // The filters run in the browser, so only the address changes: no reload of the day's data.
      window.history.replaceState(null, "", qs ? `/liaison/daily-tracker?${qs}` : "/liaison/daily-tracker");
    }, 300);
    return () => clearTimeout(t);
  }, [q, projectId, ownerId, statusId, priorityId, slaFilter, entryFilter, kind, link, data.selectedDate, data.today]);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [activityModalMode, setActivityModalMode] = useState<"create" | "edit" | "view">("create");
  const [activityModalRecord, setActivityModalRecord] = useState<ActivityModalRecord | null>(null);
  const [activityQuickOpen, setActivityQuickOpen] = useState(false);

  const toModalRecord = (r: LiaisonDailyWorkRow): ActivityModalRecord => ({
    id: r.id,
    log_date: r.log_date,
    project_id: r.project_id,
    case_id: r.case_id,
    stage_id: r.stage_id,
    status: r.status,
    activity_type: r.activity_type,
    notes: r.notes,
    first_half_log: r.first_half_log,
    second_half_log: r.second_half_log,
    due_date: r.due_date,
    user_name: r.user_name,
    can_edit: r.can_edit,
  });

  const openUnifiedView = (r: LiaisonDailyWorkRow) => {
    setActivityModalMode("view");
    setActivityModalRecord(toModalRecord(r));
    setLogModalOpen(true);
  };

  const openUnifiedEdit = (r: LiaisonDailyWorkRow) => {
    setActivityModalMode("edit");
    setActivityModalRecord(toModalRecord(r));
    setLogModalOpen(true);
  };

  const openUnifiedCreate = () => {
    setActivityModalMode("create");
    setActivityModalRecord(null);
    setLogModalOpen(true);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("new") === "1") {
      openUnifiedCreate();
      sp.delete("new");
      const qs = sp.toString();
      window.history.replaceState(null, "", qs ? `/liaison/daily-tracker?${qs}` : "/liaison/daily-tracker");
    }
  }, []);
  const activeFilters = [projectId.length, ownerId.length, statusId.length, priorityId.length, slaFilter.length, entryFilter.length, kind.length, link.length, q.trim()].filter(Boolean).length;
  function resetFilters() {
    setQ("");
    setProjectId([]);
    setOwnerId([]);
    setStatusId([]);
    setPriorityId([]);
    setSlaFilter([]);
    setEntryFilter([]);
    setKind([]);
    setLink([]);
  }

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

  // Legacy Edit state removed — Create, View, and Edit all use MultiLineActivityModal.

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return data.logs.filter((r) => {
      if (!pass(projectId, r.project_id)) return false;
      if (!pass(ownerId, r.user_id)) return false;
      if (!pass(statusId, r.status_id)) return false;
      if (!pass(priorityId, r.priority_id)) return false;
      if (!pass(slaFilter, r.sla_label)) return false;
      if (entryFilter.length > 0) {
        const notLog = isNotLogged(r);
        if (!((entryFilter.includes("logged") && !notLog) || (entryFilter.includes("not-logged") && notLog))) return false;
      }
      if (!pass(kind, r.origin)) return false;
      if (!pass(link, workLinkOf(r))) return false;
      if (query) {
        const hay = `${r.activity_title} ${r.task_no ? `t-${r.task_no}` : ""} ${r.project_name} ${r.sub_project_name || ""} ${r.case_title || ""} ${r.case_no || ""} ${r.stage_name || ""} ${r.user_name} ${WORK_ORIGIN_LABEL[r.origin]} ${workLinkLabel(r)}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [data.logs, q, projectId, ownerId, statusId, priorityId, slaFilter, entryFilter, kind, link]);

  // Tile figures follow every filter except SLA itself, so a tile still shows its number while it is the one selected.
  const metrics = useMemo(() => {
    const rows = data.logs.filter((r) => {
      if (!pass(projectId, r.project_id)) return false;
      if (!pass(ownerId, r.user_id)) return false;
      if (!pass(statusId, r.status_id)) return false;
      if (!pass(priorityId, r.priority_id)) return false;
      if (entryFilter.length > 0) {
        const notLog = isNotLogged(r);
        if (!((entryFilter.includes("logged") && !notLog) || (entryFilter.includes("not-logged") && notLog))) return false;
      }
      if (!pass(kind, r.origin)) return false;
      if (!pass(link, workLinkOf(r))) return false;
      const query = q.trim().toLowerCase();
      if (query) {
        const hay = `${r.activity_title} ${r.task_no ? `t-${r.task_no}` : ""} ${r.project_name} ${r.sub_project_name || ""} ${r.case_title || ""} ${r.case_no || ""} ${r.stage_name || ""} ${r.user_name} ${WORK_ORIGIN_LABEL[r.origin]} ${workLinkLabel(r)}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
    let onTime = 0;
    let extended = 0;
    let breached = 0;
    let notLogged = 0;
    for (const r of rows) {
      if (r.sla_label === "On time") onTime += 1;
      else if (r.sla_label === "Extended") extended += 1;
      else if (r.sla_label === "Breached") breached += 1;
      if (isNotLogged(r)) notLogged += 1;
    }
    return { total: rows.length, onTime, extended, breached, notLogged };
  }, [data.logs, q, projectId, ownerId, statusId, priorityId, entryFilter, kind, link]);

  function changeDate(nextDate: string) {
    if (!nextDate) return;
    // Keep the filters when moving between days.
    const sp = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
    if (nextDate === data.today) sp.delete("date");
    else sp.set("date", nextDate);
    const qs = sp.toString();
    router.push(qs ? `/liaison/daily-tracker?${qs}` : "/liaison/daily-tracker");
  }

  function handleStatusChange(row: LiaisonDailyWorkRow, nextStatusId: string) {
    start(async () => {
      const res = await updateDailyTrackerStatus(row.id, nextStatusId, data.selectedDate);
      if (!res.success) return void toast.error(res.error);
      toast.success("Status updated");
      router.refresh();
    });
  }

  // your own logs for this day that are not sent for sign-off yet
  const myDrafts = data.logs.filter((r) => !r.id.startsWith("task:") && r.user_id === data.me && r.approval_status === "Draft").length;

  async function handleSubmitDay() {
    const ok = await confirmAction({
      title: `Submit work sheet for ${fmtDate(data.selectedDate)}?`,
      description: data.signOffRequired
        ? `${myDrafts} of your logs for this day go to your manager for sign-off. After that they cannot be changed unless the manager sends them back.`
        : `${myDrafts} of your logs for this day become final. After that they cannot be changed.`,
      confirmLabel: "Submit day",
    });
    if (!ok) return;
    start(async () => {
      const res = await submitDailyWorkForApproval(data.selectedDate);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Submitted ${res.data.count} item${res.data.count === 1 ? "" : "s"}${res.data.request_id === "direct" ? "" : " for sign-off"}`);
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

  // whose open tasks Quick update shows: yours, or (for a manager) someone on the team
  const [quickWho, setQuickWho] = useState(data.me);
  async function openQuickUpdate(who: string = quickWho) {
    setQuickWho(who);
    setQuickOpen(true);
    setQuickLoading(true);
    setQuickTasks([]);
    const res = await getDailyTrackerQuickOptions(data.today, who);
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
      const res = await quickLogOpenTasksBatch(items, data.today);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Saved ${res.data.logged} task update${res.data.logged === 1 ? "" : "s"} for ${fmtDate(data.today)}`);
      for (const msg of res.data.skipped || []) toast.warning(msg);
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

  // Route Edit straight through the unified MultiLineActivityModal
  function openEditModal(row: LiaisonDailyWorkRow) {
    openUnifiedEdit(row);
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
      {!isToday && (
        <div className="flex items-start gap-2 rounded-xl border border-info-border bg-info-soft px-3.5 py-2.5 text-[13px] text-info-text">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            You are looking at {fmtDate(data.selectedDate)}. Work is always logged on today, so new entries and quick updates go to {fmtDate(data.today)}.{" "}
            <button type="button" onClick={() => changeDate(data.today)} className="font-semibold underline">Go to today</button>
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SlaTile
          label={isToday ? "Today's work" : `Work on ${fmtDate(data.selectedDate)}`}
          value={metrics.total}
          hint={metrics.notLogged ? `${metrics.total - metrics.notLogged} logged · ${metrics.notLogged} not logged yet` : "All logged"}
          tone="text-heading"
          active={slaFilter.length === 0}
          onClick={() => setSlaFilter([])}
        />
        <SlaTile label="On time" value={metrics.onTime} hint="Within the planned due date" tone="text-success-text" active={slaFilter.includes("On time")} onClick={() => setSlaFilter((prev) => (prev.includes("On time") ? prev.filter((x) => x !== "On time") : [...prev, "On time"]))} />
        <SlaTile label="Extended" value={metrics.extended} hint="Past the first due date, within the extension" tone="text-warning-text" active={slaFilter.includes("Extended")} onClick={() => setSlaFilter((prev) => (prev.includes("Extended") ? prev.filter((x) => x !== "Extended") : [...prev, "Extended"]))} />
        <SlaTile label="Late" value={metrics.breached} hint="Past the due date (SLA breached)" tone="text-danger-text" active={slaFilter.includes("Breached")} onClick={() => setSlaFilter((prev) => (prev.includes("Breached") ? prev.filter((x) => x !== "Breached") : [...prev, "Breached"]))} />
      </div>

      <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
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
                placeholder="Search project, milestone, owner…"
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
                leftIcon={<Download className="h-3.5 w-3.5" />}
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
              >
                Export to Excel
              </AppButton>
            )}
            {data.canCreate && (
              <>
                <AppButton
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setActivityQuickOpen(true)}
                  leftIcon={<Zap className="h-3.5 w-3.5" />}
                  title="Update multiple open activities at once"
                >
                  Quick update
                </AppButton>
                <AppButton
                  size="sm"
                  variant="primary"
                  onClick={openUnifiedCreate}
                  leftIcon={<Plus className="h-4 w-4" />}
                >
                  Log activity
                </AppButton>
              </>
            )}
          </div>
        </div>

        {/* Phones: filters fold behind one button, like the Tasks list (21 Dec 2026) */}
        <AppButton size="sm" variant="outline" className="w-full sm:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)} leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}>
          {filtersOpen ? "Hide filters" : `Filters${activeFilters ? ` · ${activeFilters}` : ""}`}
        </AppButton>
        <div className={`${filtersOpen ? "grid" : "hidden"} grid-cols-2 gap-1.5 sm:grid sm:grid-cols-4 xl:grid-cols-8`}>
          <MultiPick ariaLabel="Filter by project" allLabel="All projects" noun="projects" value={projectId} onChange={setProjectId} options={data.projects.map((p) => ({ id: p.id, label: p.name }))} />

          <MultiPick ariaLabel="Filter by user" allLabel="All users" noun="users" value={ownerId} onChange={setOwnerId} options={data.people.map((p) => ({ id: p.id, label: p.name }))} />

          <MultiPick ariaLabel="Filter by status" allLabel="All statuses" noun="statuses" value={statusId} onChange={setStatusId} options={data.statuses.map((x) => ({ id: x.id, label: x.name }))} />

          <MultiPick ariaLabel="Filter by priority" allLabel="All priorities" noun="priorities" value={priorityId} onChange={setPriorityId} options={data.priorities.map((x) => ({ id: x.id, label: x.name }))} />

          <MultiPick
            ariaLabel="Filter by SLA"
            allLabel="All SLA"
            noun="SLA statuses"
            value={slaFilter}
            onChange={setSlaFilter}
            options={[
              { id: "On time", label: "On time" },
              { id: "Extended", label: "Extended" },
              { id: "Breached", label: "Late" },
            ]}
          />

          <MultiPick ariaLabel="Filter by kind of work" allLabel="Any kind" noun="kinds" value={kind} onChange={setKind} options={WORK_ORIGIN_OPTIONS} />

          <MultiPick
            ariaLabel="Filter by what it is linked to"
            allLabel="Any link"
            noun="links"
            value={link}
            onChange={setLink}
            options={[
              { id: "milestone", label: "A milestone" },
              { id: "project", label: "Project only" },
            ]}
          />

          <MultiPick
            ariaLabel="Filter by log entry"
            allLabel="Logged or not"
            noun="log states"
            value={entryFilter}
            onChange={setEntryFilter}
            options={[
              { id: "logged", label: "Logged" },
              { id: "not-logged", label: "Not logged yet" },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
          <span>
            {filtered.length} of {data.logs.length} {data.logs.length === 1 ? "activity" : "activities"}
            {activeFilters ? ` · ${activeFilters} filter${activeFilters === 1 ? "" : "s"} on` : ""}
          </span>
          {activeFilters > 0 && (
            <AppButton size="sm" variant="ghost" onClick={resetFilters} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>
              Reset filters
            </AppButton>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface shadow-sm">
        {filtered.length === 0 ? (
          <EmptyState
            compact
            title={activeFilters ? "No activities match these filters" : `No activities for ${fmtDate(data.selectedDate)}`}
            action={
              activeFilters ? (
                <AppButton size="sm" variant="secondary" onClick={resetFilters} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>Reset filters</AppButton>
              ) : data.canCreate ? (
                <AppButton size="sm" onClick={openUnifiedCreate} leftIcon={<Plus className="h-4 w-4" />}>
                  Log activity
                </AppButton>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto rounded-xl md:block">
              <table className="w-full text-[12.5px]">
                <thead className="border-b border-border bg-sunken text-left text-[11.5px] font-semibold text-subtle">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">Project</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Milestone</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Stage</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Owner</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">1st Half</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">2nd Half</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Full Day</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Date / SLA</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((r) => {
                    const p = parseSessionNotes(r.notes, r.first_half_log, r.second_half_log);
                    const parentDeadlinePassed = Boolean(
                      (r.case_id || r.stage_id) && r.due_date && r.due_date.slice(0, 10) < data.today
                    );
                    return (
                      <tr key={r.id} className="align-top hover:bg-surface-hover">
                        <td className="px-3 py-2.5 font-semibold text-heading whitespace-nowrap">
                          {r.project_name}
                        </td>
                        <td className="max-w-[200px] break-words px-3 py-2.5 font-medium text-primary">
                          {r.case_title || r.case_no ? (
                            <Link
                              href={`/liaison/cases/${r.case_id}`}
                              className="hover:underline"
                              title={r.case_no || undefined}
                            >
                              {r.case_title || r.case_no}
                            </Link>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="max-w-[190px] break-words px-3 py-2.5 text-info-text">
                          {r.stage_name ? (
                            r.stage_name
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-foreground">
                          {r.user_name}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {r.stage_id ? (
                            <span className="inline-flex items-center rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-semibold text-info-text">
                              Stage: {r.status}
                            </span>
                          ) : r.case_id ? (
                            <span className="inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
                              Milestone: {r.status}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="max-w-[200px] break-words px-3 py-2.5">
                          {p.h1Note ? (
                            <div className="space-y-1">
                              {p.h1Cat && (
                                <span className="inline-flex items-center rounded-full bg-sunken px-2 py-0.5 text-xs font-semibold text-subtle">
                                  {p.h1Cat}
                                </span>
                              )}
                              <div className="whitespace-pre-line text-sm leading-snug text-foreground">
                                {p.h1Note}
                              </div>
                            </div>
                          ) : (
                            <span className="text-sm text-muted">—</span>
                          )}
                        </td>
                        <td className="max-w-[200px] break-words px-3 py-2.5">
                          {p.h2Note ? (
                            <div className="space-y-1">
                              {p.h2Cat && (
                                <span className="inline-flex items-center rounded-full bg-sunken px-2 py-0.5 text-xs font-semibold text-subtle">
                                  {p.h2Cat}
                                </span>
                              )}
                              <div className="whitespace-pre-line text-sm leading-snug text-foreground">
                                {p.h2Note}
                              </div>
                            </div>
                          ) : (
                            <span className="text-sm text-muted">—</span>
                          )}
                        </td>
                        <td className="max-w-[200px] break-words px-3 py-2.5">
                          {p.fdNote ? (
                            <div className="space-y-1">
                              {p.fdCat && (
                                <span className="inline-flex items-center rounded-full bg-sunken px-2 py-0.5 text-xs font-semibold text-subtle">
                                  {p.fdCat}
                                </span>
                              )}
                              <div className="whitespace-pre-line text-sm leading-snug text-foreground">
                                {p.fdNote}
                              </div>
                            </div>
                          ) : (
                            <span className="text-sm text-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="text-[12px] tabular-nums text-foreground">
                            {fmtDate(r.log_date)}
                          </div>
                          <div className="mt-0.5">
                            <SlaBadge label={r.sla_label} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <AppButton
                              size="sm"
                              variant="outline"
                              onClick={() => openUnifiedView(r)}
                              leftIcon={<Eye className="h-3.5 w-3.5" />}
                            >
                              View
                            </AppButton>
                            {parentDeadlinePassed ? (
                              <span
                                title={`Parent deadline passed (${fmtDate(r.due_date)}) — view only`}
                                className="inline-flex items-center gap-1 rounded-md border border-border bg-sunken px-2 py-1 text-[11px] font-semibold text-muted"
                              >
                                <Lock className="h-3 w-3" aria-hidden />
                                Locked
                              </span>
                            ) : (
                              <>
                                {r.can_edit && (isToday || !isNotLogged(r)) && (
                                  <AppButton
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openEditModal(r)}
                                    leftIcon={<Pencil className="h-3.5 w-3.5" />}
                                  >
                                    {isNotLogged(r) ? "Log" : "Edit"}
                                  </AppButton>
                                )}
                                {r.can_delete && !r.id.startsWith("task:") && (
                                  <AppButton
                                    size="icon"
                                    variant="outline"
                                    aria-label={`Delete ${r.activity_title}`}
                                    disabled={pending}
                                    onClick={() => handleDeleteRow(r)}
                                    className="h-8 w-8 border-border bg-surface text-danger-text hover:border-danger-border hover:bg-danger-soft/60"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </AppButton>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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
                        {r.task_id ? (
                          <Link href={`/liaison/tasks/${r.task_id}`} className="hover:text-primary hover:underline">{r.activity_title}</Link>
                        ) : (
                          r.activity_title
                        )}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <WorkKindBadge origin={r.origin} />
                        <EntryBadge row={r} />
                        <WorkLinkText row={r} className="text-[12px]" />
                      </div>
                      <p className="mt-0.5 text-[12px] text-muted">
                        {r.project_name}
                        {r.sub_project_name ? ` / ${r.sub_project_name}` : ""} · {r.user_name}
                      </p>
                      <HalfDayLog notes={r.notes} first={r.first_half_log} second={r.second_half_log} />
                    </div>
                    <SlaBadge label={r.sla_label} />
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
                    {r.can_edit && (isToday || !isNotLogged(r)) && (
                      <AppButton size="sm" variant="ghost" className="min-h-10" onClick={() => openEditModal(r)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                        {isNotLogged(r) ? "Log today" : "Edit"}
                      </AppButton>
                    )}
                    {r.can_delete && !r.id.startsWith("task:") && (
                      <AppButton
                        size="icon"
                        variant="outline"
                        aria-label={`Delete ${r.activity_title}`}
                        className="min-h-10 min-w-10 border-border bg-surface text-danger-text hover:border-danger-border hover:bg-danger-soft/60"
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
                    {r.task_id && <TaskMenu r={r} canEdit={data.canEditTask} canDelete={data.canDeleteTask} />}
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
              <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading sub-tasks…" /></div>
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
            <DialogTitle>Quick update: open tasks for {fmtDate(data.today)}</DialogTitle>
          </DialogHeader>
          {data.canUpdateOthers && (
            <label className="flex flex-wrap items-center gap-2 text-[13px] text-subtle">
              Whose open tasks
              <select value={quickWho} onChange={(e) => openQuickUpdate(e.target.value)} className={`${fieldClass} w-auto min-w-[200px]`} aria-label="Whose open tasks">
                <option value={data.me}>Mine</option>
                {data.people.filter((p) => p.id !== data.me).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          )}
          <p className="text-[12.5px] text-muted">
            Tick the tasks you worked on today, set their status, and write what you did in each half of the day. The task's project, milestone, stage, priority and dates are copied for you.
          </p>
          {quickLoading ? (
            <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading open tasks…" /></div>
          ) : quickTasks.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-muted">
              {quickWho === data.me ? "You have no open tasks to update." : "This person has no open tasks to update."}
              {quickWho === data.me && data.canUpdateOthers ? " Pick a person above to update their tasks." : ""}
            </p>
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
                              <AppBadge variant="info" className="text-[10.5px]">Already logged today · this updates it</AppBadge>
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
            <p className="py-6 text-center text-[13px] text-muted">
              Nothing to carry forward. Carry forward copies your own unfinished logs from your last work day, and skips tasks that are done or already logged today.
            </p>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[12.5px] text-muted">
                {carryRows.length} unfinished {carryRows.length === 1 ? "activity" : "activities"} from {carryDate ? fmtDate(carryDate) : "your last work day"}. Each copy keeps its project, milestone, stage, type, priority and dates.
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

      {/* Legacy Edit Dialog deleted — Edit & View now reuse MultiLineActivityModal directly. */}

      <MultiLineActivityModal
        open={logModalOpen}
        onOpenChange={setLogModalOpen}
        mode={activityModalMode}
        initialRecord={activityModalRecord}
        onSaved={() => router.refresh()}
        onSwitchToEdit={(rec) => {
          setActivityModalMode(rec.can_edit ? "edit" : "view");
          setActivityModalRecord(rec);
        }}
      />

      <ActivityQuickUpdateModal
        open={activityQuickOpen}
        onOpenChange={setActivityQuickOpen}
        onSaved={() => router.refresh()}
      />
    </div>
  );
}

function HalfDayLog({ notes, first, second }: { notes?: string | null; first: string | null; second: string | null }) {
  const p = parseSessionNotes(notes, first, second);
  if (!p.h1Note && !p.h2Note && !p.fdNote) return null;
  return (
    <dl className="mt-1.5 space-y-1 text-[12px] leading-snug">
      {p.h1Note && (
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0">
          <dt className="font-medium text-subtle break-words">1st half{p.h1Cat ? ` (${p.h1Cat})` : ""}:</dt>
          <dd className="min-w-0 break-words whitespace-pre-line text-foreground">{p.h1Note}</dd>
        </div>
      )}
      {p.h2Note && (
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0">
          <dt className="font-medium text-subtle break-words">2nd half{p.h2Cat ? ` (${p.h2Cat})` : ""}:</dt>
          <dd className="min-w-0 break-words whitespace-pre-line text-foreground">{p.h2Note}</dd>
        </div>
      )}
      {p.fdNote && (
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0">
          <dt className="font-medium text-subtle break-words">Full day{p.fdCat ? ` (${p.fdCat})` : ""}:</dt>
          <dd className="min-w-0 break-words whitespace-pre-line text-foreground">{p.fdNote}</dd>
        </div>
      )}
    </dl>
  );
}

function SlaTile({
  label,
  value,
  hint,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  hint: string;
  tone: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-xl border p-3.5 text-left shadow-sm transition-colors ${active ? "border-primary bg-primary/[0.04] ring-1 ring-primary/30" : "border-border bg-surface hover:border-border-active hover:bg-surface-hover"}`}
    >
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <p className={`mt-1 text-[22px] font-bold tabular-nums ${tone}`}>{value}</p>
      <p className="text-[11.5px] leading-snug text-muted">{hint}</p>
    </button>
  );
}

function SlaBadge({ label }: { label: string }) {
  const variant = label === "On time" ? "success" : label === "Extended" ? "warning" : "danger";
  return <AppBadge variant={variant}>{label === "Breached" ? "Late" : label}</AppBadge>;
}

/** Says whether this row is a real log for the day, an open task not logged yet, or a log sent for sign-off. */
function EntryBadge({ row }: { row: LiaisonDailyWorkRow }) {
  if (isNotLogged(row)) {
    return (
      <span title="An open task that runs on this day. Nothing is logged for it yet.">
        <AppBadge variant="neutral">Not logged yet</AppBadge>
      </span>
    );
  }
  const so = SIGN_OFF[row.approval_status];
  return so ? <AppBadge variant={so.variant}>{so.label}</AppBadge> : null;
}

/**
 * The task behind a row: open, edit or delete it from the list (21 Dec 2026). Delete first shows the
 * sub-tasks and waiting tasks to remove, in order, on the same screen. The menu opens in a portal so the
 * table's sideways scroll does not cut it off.
 */
function TaskMenu({ r, canEdit, canDelete }: { r: LiaisonDailyWorkRow; canEdit: boolean; canDelete: boolean }) {
  const [deleting, setDeleting] = useState(false);
  if (!r.task_id) return null;
  const no = r.task_no ? `T-${r.task_no}` : "task";
  const item = "flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13.5px] font-medium hover:bg-surface-hover";
  return (
    <>
      <Popover.Root>
        <Popover.Trigger asChild>
          <AppButton size="icon" variant="ghost" aria-label={`More actions for ${no}`}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </AppButton>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={4} className="z-[var(--z-popover)] min-w-[200px] rounded-lg border border-border bg-elevated p-1 shadow-lg outline-none">
            <Link href={`/liaison/tasks/${r.task_id}`} className={`${item} text-foreground`}>
              <ExternalLink className="h-4 w-4" aria-hidden /> Open {no}
            </Link>
            {canEdit && (
              <Link href={`/liaison/tasks/${r.task_id}/edit`} className={`${item} text-foreground`}>
                <Pencil className="h-4 w-4" aria-hidden /> Edit {no}
              </Link>
            )}
            {canDelete && r.task_no && (
              <Popover.Close asChild>
                <AppButton variant="ghost" size="sm" className={`${item} justify-start text-danger-text`} onClick={() => setDeleting(true)} leftIcon={<Trash2 className="h-4 w-4" />}>
                  Delete {no}
                </AppButton>
              </Popover.Close>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {deleting && r.task_no && <DeleteTaskDialog taskId={r.task_id} taskNo={r.task_no} title={r.activity_title} onClose={() => setDeleting(false)} />}
    </>
  );
}
