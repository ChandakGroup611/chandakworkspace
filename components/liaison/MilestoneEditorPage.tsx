"use client";

import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronUp, Copy, Diamond, Download, Eye, FileText, GripVertical, Lock, Paperclip, Plus, ShieldCheck, Trash2, UserRound, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { extendLiaisonCaseTargetDate, saveLiaisonMilestone, submitLiaisonMilestonesForApproval, uploadLiaisonFile, type MilestoneDetail, type TemplateDetail } from "@/lib/actions/liaison";
import { DEFAULT_EXTENDED_SETTINGS, PRIORITIES, TASK_TYPES, type LiaisonExtendedSettings } from "@/lib/liaison/constants";
import {
  cascadeStageSchedules,
  computeInclusiveDurationDays,
  computeInclusiveEndDate,
  computeStartAfterDate,
  evaluateMilestoneBoundary,
  getDownstreamStageKeys,
  recalculateMilestoneEnvelope,
  resolveLiaisonExtensionGovernance,
  wouldCreateStageCycle,
} from "@/lib/liaison/schedule-rules";
import { batchParentIds, datesForNewParents, earliestStart, latestEndOf, planMilestoneDateChange, startForNewParents } from "@/lib/liaison/schedule-batch";
import { milestonePhase } from "@/lib/liaison/milestone-metrics";
import { describeChanges, type FieldChange } from "@/lib/liaison/change-reason";
import { useAutoReason } from "./useAutoReason";
import { changeMilestoneDates, type MilestoneScheduleData } from "@/lib/actions/liaison-schedule-batch";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";
import { Field, StatusBadge, fieldClass, fmtDate } from "./bits";
import { parseProjectPack, projectPackSummaryText } from "@/lib/liaison/project-pack";
import { ProjectPackApplyPanel } from "./ProjectPackApplyPanel";
import { buildBoundaryConfirmOptions, buildBoundaryRemarkText, buildParentFloorAlertOptions } from "./BoundaryConfirmContent";

type Opt = { id: string; name: string };
type ParentMilestoneOpt = { id: string; case_no: string; title: string; project_id: string; start_date: string | null; end_date: string | null };
type DocDraft = { key: string; id: string | null; name: string; status: string | null; files: { id: string; file_name: string }[]; pending: File[] };
type StageDraft = {
  key: string;
  id: string | null;
  name: string;
  owner_id: string;
  authority_id: string;
  task_type: string;
  planned_start: string;
  planned_end: string;
  duration_days: string;
  depends_on: string[];
  is_milestone: boolean;
  needs_approval: boolean;
  approver_id: string;
  documents: DocDraft[];
  docInput: string;
  // Read-only facts about a saved stage.
  status: string | null;
  plan_status: string | null;
  plan_note: string | null;
  pending_boundary_dates: Record<string, unknown> | null;
  task: { id: string; task_no: number; status: string } | null;
  locked: boolean;
  dates_locked: boolean;
};
type Draft = { title: string; description: string; project_id: string; sub_project_id: string; parent_case_id: string; parent_case_ids: string[]; liaison_type_id: string; owner_id: string; priority: string; is_core: boolean; start_date: string; end_date: string; stages: StageDraft[] };

let keySeed = 0;
const newKey = () => `n${Date.now().toString(36)}${(keySeed++).toString(36)}`;
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function openPendingFile(file: File, download: boolean) {
  const url = URL.createObjectURL(file);
  if (download) {
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function blankStage(owner = "", defaultStart = ""): StageDraft {
  return { key: newKey(), id: null, name: "", owner_id: owner, authority_id: "", task_type: "Other", planned_start: defaultStart, planned_end: "", duration_days: "", depends_on: [], is_milestone: false, needs_approval: false, approver_id: "", documents: [], docInput: "", status: null, plan_status: null, plan_note: null, pending_boundary_dates: null, task: null, locked: false, dates_locked: false };
}

function toDraft(m: MilestoneDetail | null, me: string, projects: Opt[], initialProject?: string): Draft {
  const defaultProject =
    initialProject && projects.some((p) => p.id === initialProject)
      ? initialProject
      : projects.length === 1
        ? projects[0].id
        : "";
  if (!m) return { title: "", description: "", project_id: defaultProject, sub_project_id: "", parent_case_id: "", parent_case_ids: [], liaison_type_id: "", owner_id: me, priority: "Medium", is_core: false, start_date: todayIST(), end_date: "", stages: [] };
  const initialParentIds = Array.isArray(m.parent_case_ids) && m.parent_case_ids.length
    ? m.parent_case_ids.map(String)
    : m.parent_case_id
      ? [String(m.parent_case_id)]
      : [];
  return {
    title: m.title,
    description: s(m.description),
    project_id: m.project_id,
    sub_project_id: s(m.sub_project_id),
    parent_case_id: initialParentIds[0] || "",
    parent_case_ids: initialParentIds,
    liaison_type_id: s(m.liaison_type_id),
    owner_id: s(m.owner_id),
    priority: m.priority,
    is_core: Boolean(m.is_core),
    start_date: s(m.start_date),
    end_date: s(m.end_date),
    stages: m.stages.map((x) => {
      const calcDur = x.duration_days ?? computeInclusiveDurationDays(x.planned_start, x.planned_end);
      return {
        key: x.key,
        id: x.id,
        name: x.name,
        owner_id: s(x.owner_id),
        authority_id: s(x.authority_id),
        task_type: x.task_type || "Other",
        planned_start: s(x.planned_start),
        planned_end: s(x.planned_end),
        duration_days: calcDur ? String(calcDur) : "",
        depends_on: x.depends_on_keys,
        is_milestone: x.is_milestone,
        needs_approval: x.needs_approval,
        approver_id: s(x.approver_id),
        documents: x.documents.map((d) => ({ key: d.id, id: d.id, name: d.name, status: d.status, files: d.files, pending: [] })),
        docInput: "",
        status: x.status,
        plan_status: x.plan_status,
        plan_note: x.plan_note,
        pending_boundary_dates: x.pending_boundary_dates || null,
        task: x.task,
        locked: x.locked,
        dates_locked: x.dates_locked,
      };
    }),
  };
}

function savedParentIds(m: MilestoneDetail): string[] {
  return batchParentIds({ parent_case_id: m.parent_case_id ?? null, parent_case_ids: m.parent_case_ids });
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${disabled ? "opacity-60" : "cursor-pointer"} ${checked ? "border-primary/40 bg-primary/[0.04]" : "border-border"}`}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-foreground">{label}</span>
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** What happens to a stage when the milestone is saved, in plain words. */
function stageOutcome(x: StageDraft, approverName: string | undefined): { text: string; tone: "success" | "warning" | "danger" | "info" | "neutral" } {
  if (x.locked) return { text: `Stage ${s(x.status).toLowerCase()}`, tone: "neutral" };
  if (x.task) return { text: "Saved", tone: "info" };
  if (x.needs_approval) {
    if (x.plan_status === "Pending") return { text: `Waiting for ${approverName || "approval"}`, tone: "warning" };
    if (x.plan_status === "Rejected") return { text: "Sent back", tone: "danger" };
    return { text: "Goes for approval", tone: "warning" };
  }
  return { text: "Starts on save", tone: "success" };
}

/** Create or change a milestone: its details, then its stages, each with who does it, dates, documents and approval. */
export function MilestoneEditorPage({
  milestone,
  me,
  initialProject,
  initialTemplate,
  canManageTemplates = false,
  projects,
  subProjects,
  parentMilestones = [],
  extensionPolicy,
  schedule = null,
  types,
  authorities,
  people,
  templates,
  returnTo,
}: {
  milestone: MilestoneDetail | null;
  returnTo?: string;
  me: string;
  initialProject?: string;
  initialTemplate?: string;
  canManageTemplates?: boolean;
  projects: Opt[];
  subProjects: { id: string; project_id: string; name: string }[];
  parentMilestones?: ParentMilestoneOpt[];
  extensionPolicy?: { settings: LiaisonExtendedSettings; hasCustomWorkflow: boolean };
  /** The project's schedule: what else moves when this milestone's dates change. */
  schedule?: MilestoneScheduleData | null;
  types: Opt[];
  authorities: Opt[];
  people: Opt[];
  templates: TemplateDetail[];
}) {
  const router = useRouter();
  const initialTpl = useMemo(
    () => (!milestone && initialTemplate ? templates.find((t) => t.id === initialTemplate) || null : null),
    [milestone, initialTemplate, templates]
  );
  const [d, setD] = useState<Draft>(() => toDraft(milestone, me, projects, initialProject));
  const [open, setOpen] = useState<string | null>(() => (milestone || initialTpl ? null : d.stages[0]?.key ?? null));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [confirmBoundaryExt, setConfirmBoundaryExt] = useState(false);
  const [baselineBounds, setBaselineBounds] = useState<{ start: string; end: string }>(() => ({
    start: milestone?.original_start_date || milestone?.start_date || todayIST(),
    end: milestone?.original_end_date || milestone?.end_date || "",
  }));
  const [templateId, setTemplateId] = useState(() => initialTpl?.id || "");
  const [ownerMode, setOwnerMode] = useState<"default" | "custom">("default");
  const [bulkOwnerId, setBulkOwnerId] = useState(() => me || "");
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [section, setSection] = useState<"details" | "stages">("details");
  const bad = (empty: boolean) => (tried && empty ? `${fieldClass.replace("border-border", "border-danger")} ring-1 ring-danger/30` : fieldClass);
  const personName = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const cancelHref = returnTo || (milestone ? `/liaison/cases/${milestone.id}` : "/liaison/milestones");

  const selectedParents = useMemo(() => {
    const ids = d.parent_case_ids.length ? d.parent_case_ids : d.parent_case_id ? [d.parent_case_id] : [];
    const list: ParentMilestoneOpt[] = [];
    for (const pid of ids) {
      const found = parentMilestones.find((pm) => pm.id === pid);
      if (found) list.push(found);
      else if (milestone?.parent_case && milestone.parent_case.id === pid) {
        list.push({ ...milestone.parent_case, project_id: d.project_id });
      } else {
        const inSchedule = schedule?.items.find((x) => x.id === pid);
        if (inSchedule) list.push({ id: pid, case_no: inSchedule.case_no, title: inSchedule.title, project_id: d.project_id, start_date: inSchedule.start, end_date: inSchedule.end });
      }
    }
    return list;
  }, [parentMilestones, d.parent_case_ids, d.parent_case_id, d.project_id, milestone?.parent_case, schedule]);
  const selectedParent = useMemo(() => {
    let latest: ParentMilestoneOpt | null = null;
    for (const pm of selectedParents) {
      if (pm.end_date && (!latest?.end_date || pm.end_date > latest.end_date)) {
        latest = pm;
      }
    }
    return latest || selectedParents[0] || null;
  }, [selectedParents]);
  // The day after the latest parent ends. Without parents there is no minimum.
  const parentMinStart = selectedParent?.end_date ? earliestStart(selectedParent.end_date, milestone?.start_date) : undefined;
  const projectParents = useMemo(
    () => parentMilestones.filter((pm) => pm.project_id === d.project_id && pm.id !== milestone?.id),
    [parentMilestones, d.project_id, milestone?.id]
  );
  // Free to change until it is sent for approval; locked while it waits; versions and day limits once approved.
  const phase = milestone ? milestonePhase(milestone.approval_status) : "open";
  const [extOpen, setExtOpen] = useState(false);
  const [extDays, setExtDays] = useState<number>(2);
  const [extReason, setExtReason] = useState("");
  const [extBusy, setExtBusy] = useState(false);

  // A saved milestone keeps its dates in `d` as saved, since its stages are placed inside them. New
  // dates are held here and saved through the linked schedule, which moves the stages and what follows.
  const [newDates, setNewDates] = useState<{ start: string; end: string } | null>(null);
  const canMoveDates = Boolean(
    milestone &&
      schedule &&
      !schedule.pendingRequestNo &&
      phase !== "waiting" &&
      milestone.start_date &&
      milestone.end_date &&
      d.project_id === milestone.project_id &&
      !isClosedCaseStatus(milestone.status)
  );
  const isDatesFrozen = Boolean(milestone?.id) && !canMoveDates;
  const startDate = newDates?.start ?? d.start_date;
  const endDate = newDates?.end ?? d.end_date;
  const milestoneMoved = Boolean(newDates && (newDates.start !== d.start_date || newDates.end !== d.end_date));
  const datePlan = useMemo(
    () =>
      milestone && schedule && newDates && milestoneMoved
        ? planMilestoneDateChange(schedule.items, { caseId: milestone.id, start: newDates.start, end: newDates.end, parentIds: d.parent_case_ids }, schedule.baseStartDate)
        : null,
    [milestone, schedule, newDates, milestoneMoved, d.parent_case_ids]
  );
  // Until the new dates are saved, stages are still checked against the parents they were planned with.
  const savedParentEnd = milestone && schedule ? (latestEndOf(schedule.items, savedParentIds(milestone))?.end ?? null) : null;
  const stageFloor = milestoneMoved && milestone ? (savedParentEnd ? earliestStart(savedParentEnd, milestone.start_date) : undefined) : parentMinStart;
  const stageFloorParent = milestoneMoved && milestone && schedule ? parentMilestones.find((pm) => pm.id === latestEndOf(schedule.items, savedParentIds(milestone))?.id) || selectedParent : selectedParent;
  /** A saved stage date that nobody changed is left alone, even when a parent was moved after it was planned. */
  const breaksFloor = (st: StageDraft) => {
    if (!stageFloor || st.locked) return false;
    const was = st.id ? milestone?.stages.find((x) => x.id === st.id) : undefined;
    if (was && (was.planned_start || "") === st.planned_start && (was.planned_end || "") === st.planned_end) return false;
    return Boolean((st.planned_start && st.planned_start < stageFloor) || (st.planned_end && st.planned_end < stageFloor));
  };
  // The start a new milestone had before any parent was picked, to go back to when all are removed.
  const startWithoutParents = useRef("");

  /** Picks parents. Their latest end sets the start: at once in a new milestone, as new dates to save in a saved one. */
  function chooseParents(nextIds: string[]) {
    const setParents = (more: Partial<Draft> = {}) => setD((p) => ({ ...p, ...more, parent_case_ids: nextIds, parent_case_id: nextIds[0] || "" }));
    if (!milestone) {
      const minOf = (ids: string[]) => {
        const last = projectParents.filter((x) => ids.includes(x.id) && x.end_date).map((x) => x.end_date as string).sort().pop();
        return last ? earliestStart(last) : null;
      };
      const previousMin = minOf(d.parent_case_ids);
      if (!previousMin) startWithoutParents.current = d.start_date;
      const start = startForNewParents({ start: d.start_date, previousMin, nextMin: minOf(nextIds), startWithoutParents: startWithoutParents.current });
      const days = computeInclusiveDurationDays(d.start_date, d.end_date);
      const end = start !== d.start_date && d.end_date ? addDaysYYYYMMDD(start, days ?? 14) || d.end_date : d.end_date;
      setBaselineBounds({ start: start || todayIST(), end: end || "" });
      setParents({ start_date: start, end_date: end });
      return;
    }
    if (!canMoveDates || !schedule) return setParents();
    const savedIds = savedParentIds(milestone);
    const sameAsSaved = savedIds.length === nextIds.length && savedIds.every((id) => nextIds.includes(id));
    const days = computeInclusiveDurationDays(startDate, endDate) ?? computeInclusiveDurationDays(d.start_date, d.end_date) ?? 0;
    const next = sameAsSaved
      ? null
      : datesForNewParents({ savedStart: d.start_date, savedParentEnd, nextParentEnd: latestEndOf(schedule.items, nextIds)?.end ?? null, days });
    setNewDates(next && (next.start !== d.start_date || next.end !== d.end_date) ? next : null);
    setParents();
  }
  const selectedNames = (ids: string[]) => ids.map((id) => parentMilestones.find((pm) => pm.id === id)?.case_no || "—").join(", ");
  const extSettings = useMemo(
    () => ({ ...(extensionPolicy?.settings || DEFAULT_EXTENDED_SETTINGS), ...(phase === "approved" ? {} : { require_extension_approval: false }) }),
    [extensionPolicy?.settings, phase]
  );
  const hasCustomExtFlow = Boolean(extensionPolicy?.hasCustomWorkflow);
  const extTargetPreview = useMemo(() => {
    const base = milestone?.end_date || d.end_date || todayIST();
    return addDaysYYYYMMDD(base, Math.max(1, Number(extDays) || 1)) || base;
  }, [milestone?.end_date, d.end_date, extDays]);
  const extGov = useMemo(
    () => resolveLiaisonExtensionGovernance(Math.max(1, Number(extDays) || 1), extSettings, hasCustomExtFlow),
    [extDays, extSettings, hasCustomExtFlow]
  );

  const setStage = (key: string, patch: Partial<StageDraft>) => setD((p) => ({ ...p, stages: p.stages.map((x) => (x.key === key ? { ...x, ...patch } : x)) }));
  const posOf = (key: string) => d.stages.findIndex((x) => x.key === key) + 1;

  // A saved stage whose dates moved needs a reason, as everywhere else in Liaison.
  const datesMoved = useMemo(() => {
    if (!milestone) return false;
    if (milestoneMoved) return true;
    const byId = new Map(milestone.stages.map((x) => [x.id, x]));
    return d.stages.some((x) => {
      const o = x.id ? byId.get(x.id) : null;
      return o && !x.locked && ((o.planned_start && o.planned_start !== x.planned_start && x.planned_start) || (o.planned_end && o.planned_end !== x.planned_end));
    }) || Boolean((milestone.start_date && milestone.start_date !== d.start_date) || (milestone.end_date && milestone.end_date !== d.end_date));
  }, [d.stages, d.start_date, d.end_date, milestone, milestoneMoved]);

  // What is different from the saved milestone, written into the reason by itself.
  const changes = useMemo(() => {
    if (!milestone) return "";
    const was = toDraft(milestone, me, projects, initialProject);
    const person = (id: string) => personName.get(id) || "";
    const nameIn = (list: Opt[], id: string) => list.find((x) => x.id === id)?.name || "";
    const out: FieldChange[] = [
      { label: "Name", from: was.title, to: d.title },
      { label: "Project", from: nameIn(projects, was.project_id), to: nameIn(projects, d.project_id) },
      { label: "Sub-project", from: nameIn(subProjects, was.sub_project_id), to: nameIn(subProjects, d.sub_project_id) },
      { label: "Parent milestone", from: selectedNames([...was.parent_case_ids].sort()), to: selectedNames([...d.parent_case_ids].sort()) },
      { label: "Liaison type", from: nameIn(types, was.liaison_type_id), to: nameIn(types, d.liaison_type_id) },
      { label: "Owner", from: person(was.owner_id), to: person(d.owner_id) },
      { label: "Start date", from: fmtDate(was.start_date), to: fmtDate(startDate) },
      { label: "End date", from: fmtDate(was.end_date), to: fmtDate(endDate) },
      { label: "Priority", from: was.priority, to: d.priority },
      { label: "Core milestone", from: was.is_core ? "Yes" : "No", to: d.is_core ? "Yes" : "No" },
      { label: "What it delivers", from: was.description, to: d.description, textOnly: true },
    ];
    const before = new Map(was.stages.map((x) => [x.id, x]));
    d.stages.forEach((x, i) => {
      const o = x.id ? before.get(x.id) : undefined;
      if (!o) {
        if (x.name.trim()) out.push({ label: `Stage ${i + 1} ${x.name.trim()} added`, from: "", to: "added", textOnly: true });
        return;
      }
      before.delete(x.id);
      if (x.locked) return;
      const at = `Stage ${i + 1} ${x.name.trim() || o.name}`;
      out.push(
        { label: `${at} name`, from: o.name, to: x.name },
        { label: `${at} owner`, from: person(o.owner_id), to: person(x.owner_id) },
        { label: `${at} authority`, from: nameIn(authorities, o.authority_id), to: nameIn(authorities, x.authority_id) },
        { label: `${at} start date`, from: fmtDate(o.planned_start), to: fmtDate(x.planned_start) },
        { label: `${at} due date`, from: fmtDate(o.planned_end), to: fmtDate(x.planned_end) },
        { label: `${at} approval`, from: o.needs_approval ? "Needed" : "Not needed", to: x.needs_approval ? "Needed" : "Not needed" }
      );
    });
    before.forEach((o) => out.push({ label: `Stage ${o.name} removed`, from: "", to: "removed", textOnly: true }));
    return describeChanges(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the lists come from the page and never change while it is open
  }, [milestone, d, startDate, endDate]);
  const [reason, setReason] = useAutoReason(changes);

  const summary = useMemo(() => {
    const live = d.stages.filter((x) => !x.locked);
    const target = d.stages.reduce((m, x) => (x.planned_end && x.planned_end > m ? x.planned_end : m), "");
    return {
      stages: d.stages.length,
      tasksNow: live.filter((x) => !x.task && !x.needs_approval).length,
      approvals: live.filter((x) => !x.task && x.needs_approval && x.plan_status !== "Pending").length,
      waiting: live.filter((x) => !x.task && x.needs_approval && x.plan_status === "Pending").length,
      documents: d.stages.reduce((n, x) => n + x.documents.length, 0),
      keyMilestones: d.stages.filter((x) => x.is_milestone).length,
      target,
    };
  }, [d.stages]);

  // A server refusal stays until the form changes; a form problem follows the fields live.
  const [errorAt, setErrorAt] = useState<{ d: Draft; reason: string } | null>(null);
  const serverError = error && errorAt && errorAt.d === d && errorAt.reason === reason ? error : null;
  const shownError = serverError ?? (tried ? (problems()[0]?.message ?? null) : null);

  const boundarySummary = useMemo(
    () =>
      evaluateMilestoneBoundary(
        d.start_date,
        d.end_date,
        d.stages.filter((x) => !x.locked)
      ),
    [d.start_date, d.end_date, d.stages]
  );
  const boundaryGovernance = useMemo(
    () => resolveLiaisonExtensionGovernance(boundarySummary.maxExtensionDays, extSettings, hasCustomExtFlow),
    [boundarySummary.maxExtensionDays, extSettings, hasCustomExtFlow]
  );

  /** Applies stage schedule changes, cascades downstream Start After links, and evaluates Rule 1 bounds. */
  async function applyStageScheduleUpdate(
    key: string,
    buildNextStages: (stages: StageDraft[]) => StageDraft[],
    mode: "manual" | "auto" = "manual"
  ) {
    const prevDraft = d;
    const rawNext = buildNextStages(d.stages);
    const cascaded = cascadeStageSchedules(
      rawNext.map((st) => ({
        ...st,
        duration_days: st.duration_days ? Number(st.duration_days) : null,
        depends_on_keys: st.depends_on,
      }))
    );
    const nextStages: StageDraft[] = cascaded.stages.map((st) => ({
      ...st,
      duration_days: st.duration_days ? String(st.duration_days) : st.planned_start && st.planned_end && st.planned_end >= st.planned_start ? String(computeInclusiveDurationDays(st.planned_start, st.planned_end) || "") : "",
    }));

    const check = evaluateMilestoneBoundary(
      prevDraft.start_date,
      prevDraft.end_date,
      nextStages.filter((x) => !x.locked)
    );

    // Parent milestone floor ALWAYS takes precedence over Sub-milestone stage dates.
    if (stageFloor) {
      const idxBad = nextStages.findIndex(breaksFloor);
      if (idxBad >= 0) {
        const badSt = nextStages[idxBad];
        const stageLabel = `Stage ${idxBad + 1}${badSt.name ? ` (${badSt.name})` : ""}`;
        const badDate = badSt.planned_start && badSt.planned_start < stageFloor ? badSt.planned_start : badSt.planned_end;
        await confirmAction(
          buildParentFloorAlertOptions({
            stageLabel,
            stageDate: badDate,
            parentLabel: stageFloorParent ? `${stageFloorParent.case_no} · ${stageFloorParent.title}` : "Parent milestone",
            parentEnd: stageFloorParent?.end_date || stageFloor,
            minStart: stageFloor,
          })
        );
        return;
      }
    }

    if (check.exceedsStart || check.exceedsEnd) {
      const gov = resolveLiaisonExtensionGovernance(check.maxExtensionDays, extSettings, hasCustomExtFlow);
      const env = recalculateMilestoneEnvelope({
        stages: nextStages,
        baselineStart: baselineBounds.start || prevDraft.start_date,
        baselineEnd: baselineBounds.end || prevDraft.end_date,
      });
      const editedIdx = nextStages.findIndex((st) => st.key === key);
      const editedStage = editedIdx >= 0 ? nextStages[editedIdx] : null;
      const stageLabel = editedIdx >= 0 ? `Stage ${editedIdx + 1}${editedStage?.name ? ` (${editedStage.name})` : ""}` : "Stage";
      const ok = await confirmAction(
        buildBoundaryConfirmOptions({
          exceedsStart: check.exceedsStart,
          exceedsEnd: check.exceedsEnd,
          stageLabel,
          stageStart: check.minStageStart || editedStage?.planned_start,
          stageEnd: check.maxStageEnd || editedStage?.planned_end,
          milestoneStart: prevDraft.start_date,
          milestoneEnd: prevDraft.end_date,
          nextMilestoneStart: env.start_date || check.minStageStart,
          nextMilestoneEnd: env.end_date || check.maxStageEnd,
          requiresWorkflow: gov.requiresWorkflow,
          reasonSummary: gov.reasonSummary,
        })
      );
      if (!ok) return;
      setConfirmBoundaryExt(true);
      if (!milestone) {
        const autoRemark = buildBoundaryRemarkText({
          exceedsStart: check.exceedsStart,
          exceedsEnd: check.exceedsEnd,
          stageLabel,
          milestoneStart: prevDraft.start_date,
          milestoneEnd: prevDraft.end_date,
          nextMilestoneStart: env.start_date || check.minStageStart,
          nextMilestoneEnd: env.end_date || check.maxStageEnd,
        });
        if (autoRemark) setReason(reason.trim() ? reason : autoRemark);
      }
      if (!gov.requiresWorkflow && (mode === "manual" || mode === "auto")) {
        setD((p) => ({
          ...p,
          start_date: env.start_date || p.start_date,
          end_date: env.end_date || p.end_date,
          stages: nextStages,
        }));
        return;
      }
      setD((p) => ({ ...p, stages: nextStages }));
      return;
    }

    // Boundary Shrinkage (Phase 3): if dates came back inside bounds and baseline exists, cleanly shrink Milestone envelope.
    const env = recalculateMilestoneEnvelope({
      stages: nextStages,
      baselineStart: baselineBounds.start || prevDraft.start_date,
      baselineEnd: baselineBounds.end || prevDraft.end_date,
    });
    const prevWasExpanded = Boolean(
      (baselineBounds.start && prevDraft.start_date < baselineBounds.start) ||
      (baselineBounds.end && prevDraft.end_date > baselineBounds.end)
    );
    setD((p) => ({
      ...p,
      start_date: prevWasExpanded && env.start_date ? env.start_date : p.start_date,
      end_date: prevWasExpanded && env.end_date ? env.end_date : p.end_date,
      stages: nextStages,
    }));
  }

  function problems(): { message: string; key?: string }[] {
    const out: { message: string; key?: string }[] = [];
    if (!d.title.trim()) out.push({ message: "Add a milestone name." });
    if (!d.project_id) out.push({ message: "Choose a project." });
    if (!startDate) out.push({ message: "Choose a start date." });
    if (parentMinStart && startDate && startDate < parentMinStart) {
      out.push({ message: `The start date must be on or after ${fmtDate(parentMinStart)}, because parent milestone ${selectedParent?.case_no} ends on ${fmtDate(selectedParent?.end_date)}.` });
    }
    if (!endDate) out.push({ message: "Choose the end date." });
    else if (startDate && endDate < startDate) out.push({ message: "The end date cannot be before the start date." });
    if (!out.length && datePlan && !datePlan.ok) out.push({ message: datePlan.error });
    d.stages.forEach((x, i) => {
      if (x.locked) return;
      const n = i + 1;
      if (!x.name.trim()) out.push({ key: x.key, message: `Stage ${n}: add a stage name.` });
      if (!x.owner_id) out.push({ key: x.key, message: `Stage ${n}: choose who does it.` });
      if (!x.planned_end) out.push({ key: x.key, message: `Stage ${n}: choose a due date or duration.` });
      if (x.planned_start && x.planned_end && x.planned_end < x.planned_start) out.push({ key: x.key, message: `Stage ${n}: the due date is before the start date.` });
      if (stageFloor && breaksFloor(x)) {
        out.push({ key: x.key, message: `Stage ${n}: its dates must be on or after ${fmtDate(stageFloor)}, the first day after the parent milestone.` });
      }
      if (x.needs_approval && !x.approver_id) out.push({ key: x.key, message: `Stage ${n}: choose whose approval it needs.` });
    });
    if (datesMoved && !reason.trim()) out.push({ message: "Give a reason for moving the dates." });
    return out;
  }

  async function save(send = false) {
    setError(null);
    setTried(true);
    const first = problems()[0];
    if (first) {
      if (first.key) {
        setOpen(first.key);
        setSection("stages");
      } else if (!/reason/i.test(first.message)) setSection(/stage/i.test(first.message) ? "stages" : "details");
      return; // shown from problems() below, so it clears as soon as the field is filled
    }
    let confirmed = confirmBoundaryExt;
    if ((boundarySummary.exceedsStart || boundarySummary.exceedsEnd) && !confirmed) {
      const ok = await confirmAction(
        buildBoundaryConfirmOptions({
          exceedsStart: boundarySummary.exceedsStart,
          exceedsEnd: boundarySummary.exceedsEnd,
          stageLabel: "Stage",
          stageStart: boundarySummary.minStageStart,
          stageEnd: boundarySummary.maxStageEnd,
          milestoneStart: d.start_date,
          milestoneEnd: d.end_date,
          nextMilestoneStart: boundarySummary.minStageStart,
          nextMilestoneEnd: boundarySummary.maxStageEnd,
          requiresWorkflow: boundaryGovernance.requiresWorkflow,
          reasonSummary: boundaryGovernance.reasonSummary,
        })
      );
      if (!ok) return;
      confirmed = true;
      setConfirmBoundaryExt(true);
    }
    setSaving(true);
    // New parents are saved together with the new dates, once those are applied or approved.
    const parentsNow = milestoneMoved && milestone ? savedParentIds(milestone) : d.parent_case_ids;
    const res = await saveLiaisonMilestone(
      {
        title: d.title,
        description: d.description,
        project_id: d.project_id,
        sub_project_id: d.sub_project_id || null,
        parent_case_id: parentsNow[0] || null,
        parent_case_ids: parentsNow,
        liaison_type_id: d.liaison_type_id || null,
        owner_id: d.owner_id || null,
        priority: d.priority,
        is_core: Boolean(d.is_core),
        // A saved milestone's own dates follow its stages, or the linked schedule below.
        start_date: milestone?.start_date || d.start_date,
        end_date: milestone?.end_date || d.end_date,
        reason,
        confirm_boundary_extension: confirmed,
        stages: d.stages.map((x) => ({
          id: x.id,
          key: x.key,
          name: x.name,
          owner_id: x.owner_id || null,
          authority_id: x.authority_id || null,
          task_type: x.task_type,
          planned_start: x.planned_start || null,
          planned_end: x.planned_end || null,
          duration_days: x.duration_days ? Number(x.duration_days) : null,
          depends_on_keys: x.depends_on.filter((k) => posOf(k) > 0 && posOf(k) < posOf(x.key)),
          is_milestone: x.is_milestone,
          needs_approval: x.needs_approval,
          approver_id: x.needs_approval ? x.approver_id || null : null,
          documents: x.documents.map((doc) => ({ id: doc.id, key: doc.key, name: doc.name })),
        })),
      },
      milestone?.id
    );
    if (!res.success) {
      setSaving(false);
      setErrorAt({ d, reason });
      return setError(res.error);
    }
    // Files chosen before saving are added now that each document has an id.
    let uploaded = 0;
    const failed: string[] = [];
    for (const st of d.stages) {
      for (const doc of st.documents) {
        const docId = res.data.document_ids[doc.key];
        for (const f of doc.pending) {
          if (!docId) {
            failed.push(f.name);
            continue;
          }
          const fd = new FormData();
          fd.set("case_id", res.data.id);
          fd.set("entity_type", "documents");
          fd.set("entity_id", docId);
          fd.set("file", f);
          const up = await uploadLiaisonFile(fd);
          if (up.success) uploaded += 1;
          else failed.push(`${f.name} (${up.error})`);
        }
      }
    }
    let dates: { outcome: "applied" | "sent"; requestNo: string | null; movedCount: number } | null = null;
    if (milestoneMoved && milestone && newDates) {
      const moved = await changeMilestoneDates({ caseId: milestone.id, start: newDates.start, end: newDates.end, parentIds: d.parent_case_ids, reason });
      if (moved.success) dates = moved.data;
      else toast.error(`The new dates were not saved: ${moved.error} Your other changes are saved.`, { autoClose: false });
    }
    // It goes for approval only as it is on the screen, so not when its new dates could not be saved.
    let sent = "";
    if (send && (!milestoneMoved || dates)) {
      const sending = await submitLiaisonMilestonesForApproval([res.data.id]);
      if (sending.success) sent = sending.data.message;
      else toast.error(`Saved, but not sent for approval: ${sending.error}`, { autoClose: false });
    }
    setSaving(false);
    if (uploaded) toast.success(`${uploaded} file${uploaded === 1 ? "" : "s"} uploaded`);
    if (failed.length) toast.error(`Not uploaded: ${failed.join(", ")}. Add them from the milestone's Documents list.`);
    const bits = [
      res.data.sent_for_approval ? `${res.data.sent_for_approval} sent for approval` : "",
      res.data.pending_boundary_requests ? `${res.data.pending_boundary_requests} boundary extension${res.data.pending_boundary_requests === 1 ? "" : "s"} awaiting approval` : "",
      dates?.outcome === "sent" ? `New dates sent for approval (${dates.requestNo})` : "",
      dates && dates.outcome !== "sent" && dates.movedCount > 1 ? `${dates.movedCount - 1} linked milestone${dates.movedCount === 2 ? "" : "s"} moved too` : "",
    ].filter(Boolean);
    toast.success(`${milestone ? "Milestone saved" : `Milestone ${res.data.case_no} created`}${bits.length ? `. ${bits.join(", ")}.` : ""}`);
    if (sent) toast.success(sent);
    router.push(returnTo || `/liaison/cases/${res.data.id}`);
    router.refresh();
  }

  /** Strict order: every stage after the first starts only once the one before it is finished. */
  const strictOrder = d.stages.length > 1 && d.stages.every((x, i) => i === 0 || x.depends_on.includes(d.stages[i - 1].key));
  function setStrictOrder(on: boolean) {
    setD((p) => {
      const updated = p.stages.map((x, i) => {
        if (x.locked || i === 0) return x;
        const prevKey = p.stages[i - 1].key;
        return { ...x, depends_on: on ? [prevKey] : x.depends_on.filter((k) => k !== prevKey) };
      });
      const cascaded = cascadeStageSchedules(
        updated.map((st) => ({ ...st, duration_days: st.duration_days ? Number(st.duration_days) : null, depends_on_keys: st.depends_on }))
      );
      return {
        ...p,
        stages: cascaded.stages.map((st) => ({
          ...st,
          duration_days: st.duration_days ? String(st.duration_days) : st.planned_start && st.planned_end ? String(computeInclusiveDurationDays(st.planned_start, st.planned_end) || "") : "",
        })),
      };
    });
  }

  /** Recomputes sequential start/end dates from milestone start_date and each stage's duration_days. */
  function recalcSequentialDates(stages: StageDraft[], baseStart: string): { stages: StageDraft[]; endDate: string } {
    let cursor = stageFloor && baseStart < stageFloor ? stageFloor : baseStart || todayIST();
    let maxEnd = cursor;
    const next = stages.map((st) => {
      if (st.locked || st.dates_locked) {
        if (st.planned_end && st.planned_end > maxEnd) maxEnd = st.planned_end;
        return st;
      }
      const dur = Math.max(1, Number(st.duration_days) || computeInclusiveDurationDays(st.planned_start, st.planned_end) || 1);
      const ps = cursor;
      const pe = computeInclusiveEndDate(ps, dur) || ps;
      cursor = addDaysYYYYMMDD(pe, 1) || pe;
      if (pe > maxEnd) maxEnd = pe;
      return { ...st, planned_start: ps, planned_end: pe, duration_days: String(dur) };
    });
    return { stages: next, endDate: maxEnd };
  }

  function moveStageTo(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= d.stages.length) return;
    setD((p) => {
      const next = [...p.stages];
      const [item] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, item);
      const { stages: dated, endDate } = recalcSequentialDates(next, p.start_date || todayIST());
      return { ...p, stages: dated, end_date: endDate || p.end_date };
    });
  }

  function addStageAfter(index: number) {
    const newOwner = ownerMode === "custom" && bulkOwnerId ? bulkOwnerId : d.stages[index]?.owner_id || d.owner_id;
    const st = blankStage(newOwner);
    st.duration_days = "1";
    setD((p) => {
      const next = [...p.stages];
      next.splice(index + 1, 0, st);
      const { stages: dated, endDate } = recalcSequentialDates(next, p.start_date || todayIST());
      return { ...p, stages: dated, end_date: endDate || p.end_date };
    });
    setOpen(st.key);
  }

  function applyOwnerMode(mode: "default" | "custom", customId?: string) {
    setOwnerMode(mode);
    const targetOwner = customId ?? bulkOwnerId;
    if (mode === "custom" && targetOwner) {
      setBulkOwnerId(targetOwner);
      setD((p) => ({
        ...p,
        stages: p.stages.map((st) => (st.locked ? st : { ...st, owner_id: targetOwner })),
      }));
    }
  }

  function addStage() {
    const prev = d.stages[d.stages.length - 1];
    const st = blankStage(prev?.owner_id || d.owner_id);
    if (d.stages.length === 0) {
      // Rule 3: Pre-fill first stage start date with Milestone start date (respecting Parent floor).
      const base = d.start_date || todayIST();
      st.planned_start = stageFloor && base < stageFloor ? stageFloor : base;
    } else if (prev && !prev.locked) {
      st.depends_on = [prev.key];
      if (prev.planned_end) {
        const chained = computeStartAfterDate([prev.planned_end]);
        st.planned_start = stageFloor && chained < stageFloor ? stageFloor : chained;
      }
    }
    setD((p) => ({ ...p, stages: [...p.stages, st] }));
    setOpen(st.key);
  }
  function copyStage(key: string) {
    const src = d.stages.find((x) => x.key === key);
    if (!src) return;
    const st: StageDraft = { ...src, key: newKey(), id: null, name: `${src.name} (copy)`, documents: src.documents.map((doc) => ({ ...doc, key: newKey(), id: null, status: null, files: [], pending: [] })), status: null, plan_status: null, plan_note: null, pending_boundary_dates: null, task: null, locked: false, dates_locked: false };
    setD((p) => {
      const i = p.stages.findIndex((x) => x.key === key);
      const out = [...p.stages];
      out.splice(i + 1, 0, st);
      return { ...p, stages: out };
    });
    setOpen(st.key);
  }
  function removeStage(key: string) {
    setD((p) => {
      const filtered = p.stages.filter((x) => x.key !== key).map((x) => ({ ...x, depends_on: x.depends_on.filter((k) => k !== key) }));
      if (!milestone) {
        const { stages: dated, endDate } = recalcSequentialDates(filtered, p.start_date || todayIST());
        return { ...p, stages: dated, end_date: endDate || p.end_date };
      }
      return { ...p, stages: filtered };
    });
  }
  function addDoc(key: string) {
    const st = d.stages.find((x) => x.key === key);
    const name = st?.docInput.trim();
    if (!st || !name) return;
    setStage(key, { documents: [...st.documents, { key: newKey(), id: null, name, status: null, files: [], pending: [] }], docInput: "" });
  }

  const orderedTemplates = useMemo(() => {
    if (!d.liaison_type_id) return templates;
    return [...templates].sort((a, b) => {
      const aMatch = a.liaison_type_id === d.liaison_type_id ? 0 : 1;
      const bMatch = b.liaison_type_id === d.liaison_type_id ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [templates, d.liaison_type_id]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) || null,
    [templates, templateId]
  );
  const selectedPack = useMemo(
    () => (!milestone && selectedTemplate ? parseProjectPack(selectedTemplate.description) : null),
    [milestone, selectedTemplate]
  );

  const subs = subProjects.filter((x) => x.project_id === d.project_id);

  return (
    <div className="pb-24 lg:pb-0">
      <div className="grid gap-4 lg:grid-cols-1">
        <div className="min-w-0 space-y-4">
          {shownError && <InlineAlert tone="danger">{shownError}</InlineAlert>}

          <div role="tablist" aria-label="Milestone sections" className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface px-2 shadow-sm sm:px-3">
            {(
              [
                ["details", "Milestone", null],
                ["stages", "Stages", d.stages.length],
              ] as const
            ).map(([id, label, count]) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSection(id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13.5px] font-medium ${active ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
                >
                  {label}
                  {count !== null && <span className="text-[12px] tabular-nums text-muted">({count})</span>}
                </button>
              );
            })}
          </div>

          {section === "details" && (
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-heading">Milestone</h2>
              <p className="text-[12px] text-muted">
                Fields marked <span className="text-danger-text">*</span> are required.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {!milestone && (
                <div className="rounded-lg border border-primary/25 bg-primary/[0.04] p-3.5 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-[13px] font-semibold text-heading">Use Pre Defined Template</span>
                  </div>
                  {orderedTemplates.length > 0 ? (
                    <Field
                      label="Choose a Pre Defined Template"
                      hint="Creates every milestone in the template, with its stages."
                    >
                      <select
                        className={fieldClass}
                        value={templateId}
                        onChange={(e) => setTemplateId(e.target.value)}
                      >
                        <option value="">Start from blank (add stages manually)</option>
                        {orderedTemplates.map((t) => {
                          return (
                            <option key={t.id} value={t.id}>
                              {t.name} ({projectPackSummaryText(t.description)})
                            </option>
                          );
                        })}
                      </select>
                    </Field>
                  ) : (
                    <p className="text-[12.5px] text-muted">
                      No active Pre Defined Templates yet.{" "}
                      {canManageTemplates ? (
                        <Link href="/liaison/pre-defined-templates" className="font-semibold text-primary hover:underline">
                          Create a template →
                        </Link>
                      ) : (
                        "Add stages below or ask your admin to save a template."
                      )}
                    </p>
                  )}
                </div>
              )}
              {selectedPack && selectedTemplate ? (
                <div className="sm:col-span-2 space-y-3">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Project" required>
                      <select
                        className={bad(!d.project_id)}
                        value={d.project_id}
                        onChange={(e) => setD((p) => ({ ...p, project_id: e.target.value, sub_project_id: "", parent_case_id: "", parent_case_ids: [] }))}
                      >
                        <option value="">Choose a project</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Sub-project">
                      <select
                        className={fieldClass}
                        value={d.sub_project_id}
                        disabled={!subs.length}
                        onChange={(e) => setD((p) => ({ ...p, sub_project_id: e.target.value }))}
                      >
                        <option value="">{subs.length ? "Whole project" : "No sub-projects"}</option>
                        {subs.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <ProjectPackApplyPanel
                    templateId={selectedTemplate.id}
                    templateName={selectedTemplate.name}
                    initialMilestones={selectedPack.milestones}
                    projectId={d.project_id}
                    subProjectId={d.sub_project_id || null}
                    initialStartDate={d.start_date || todayIST()}
                    people={people}
                    onClear={() => setTemplateId("")}
                  />
                </div>
              ) : (
                <>
              <Field label="Milestone name" required className="sm:col-span-2">
                <input className={bad(!d.title.trim())} aria-invalid={tried && !d.title.trim()} value={d.title} onChange={(e) => setD((p) => ({ ...p, title: e.target.value }))} placeholder="NOC from BMC for Tower A" />
              </Field>
              <Field label="Project" required>
                <select className={bad(!d.project_id)} aria-invalid={tried && !d.project_id} value={d.project_id} onChange={(e) => {
                  setNewDates(null);
                  setD((p) => ({ ...p, project_id: e.target.value, sub_project_id: "", parent_case_id: "", parent_case_ids: [] }));
                }}>
                  <option value="">Choose a project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Sub-project">
                <select className={fieldClass} value={d.sub_project_id} disabled={!subs.length} onChange={(e) => setD((p) => ({ ...p, sub_project_id: e.target.value }))}>
                  <option value="">{subs.length ? "Whole project" : "No sub-projects"}</option>
                  {subs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Parent milestones (optional)"
                hint={
                  selectedParent?.end_date
                    ? `${selectedParent.case_no} ends last, on ${fmtDate(selectedParent.end_date)}, so this milestone can start on ${fmtDate(parentMinStart)} at the earliest.`
                    : "Pick one or more parent milestones. This milestone then starts the day after the last one ends."
                }
                className="sm:col-span-2"
              >
                <div className="space-y-2 rounded-lg border border-border bg-surface p-2.5">
                  {selectedParents.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedParents.map((pm) => (
                        <span
                          key={pm.id}
                          className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[12px] font-medium text-primary"
                        >
                          {pm.case_no}
                          {pm.end_date ? ` (${fmtDate(pm.end_date)})` : ""}
                          <button
                            type="button"
                            aria-label={`Remove parent ${pm.case_no}`}
                            onClick={() => {
                              const nextIds = d.parent_case_ids.filter((id) => id !== pm.id);
                              chooseParents(nextIds);
                            }}
                            className="ml-0.5 rounded hover:bg-primary/20 p-0.5"
                          >
                            <X className="h-3 w-3" aria-hidden />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {projectParents.length === 0 ? (
                    <p className="text-[12px] text-muted">No other milestones in this project yet.</p>
                  ) : (
                    <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                      {projectParents.map((pm) => {
                        const checked = d.parent_case_ids.includes(pm.id);
                        return (
                          <label
                            key={pm.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[12.5px] transition-colors ${
                              checked ? "bg-primary/5 font-medium text-heading" : "hover:bg-surface-hover text-foreground"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const nextIds = e.target.checked
                                    ? Array.from(new Set([...d.parent_case_ids, pm.id]))
                                    : d.parent_case_ids.filter((id) => id !== pm.id);
                                  chooseParents(nextIds);
                                }}
                                className="h-3.5 w-3.5 shrink-0 rounded border-border accent-primary"
                              />
                              <span className="truncate">
                                <span className="font-semibold text-primary tabular-nums">{pm.case_no}</span> · {pm.title}
                              </span>
                            </span>
                            {pm.end_date && (
                              <span className="shrink-0 text-[11.5px] text-muted tabular-nums">
                                Ends {fmtDate(pm.end_date)}
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Field>
              <Field label="Milestone owner" hint="Answers for the whole milestone.">
                <select className={fieldClass} value={d.owner_id} onChange={(e) => setD((p) => ({ ...p, owner_id: e.target.value }))}>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Liaison type">
                <select className={fieldClass} value={d.liaison_type_id} onChange={(e) => setD((p) => ({ ...p, liaison_type_id: e.target.value }))}>
                  <option value="">No type</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid gap-4 sm:col-span-2 sm:grid-cols-4">
                <Field
                  label={isDatesFrozen ? "Start date (Frozen)" : "Start date"}
                  required
                  hint={parentMinStart ? `Earliest ${fmtDate(parentMinStart)} (after ${selectedParent?.case_no})` : isDatesFrozen ? "Managed in linked schedule" : undefined}
                >
                  <input
                    id="milestone-start-date"
                    name="start_date"
                    type="date"
                    min={parentMinStart}
                    disabled={isDatesFrozen}
                    className={`${bad(!startDate || Boolean(parentMinStart && startDate < parentMinStart))} ${isDatesFrozen ? "cursor-not-allowed bg-sunken text-muted" : ""}`}
                    aria-invalid={tried && (!startDate || Boolean(parentMinStart && startDate < parentMinStart))}
                    value={startDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      const currentDays = computeInclusiveDurationDays(startDate, endDate);
                      const nextEnd = nextStart && currentDays !== null && currentDays > 0
                        ? addDaysYYYYMMDD(nextStart, currentDays) || endDate
                        : endDate;
                      if (milestone) return setNewDates({ start: nextStart, end: nextEnd });
                      setBaselineBounds((b) => ({
                        start: nextStart || b.start,
                        end: nextEnd || b.end,
                      }));
                      setD((p) => ({ ...p, start_date: nextStart, end_date: nextEnd }));
                    }}
                  />
                </Field>
                <Field
                  label={isDatesFrozen ? "Days (Frozen)" : "Days"}
                  hint="Calendar days from start to end"
                >
                  <input
                    id="milestone-duration-days"
                    name="duration_days"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    disabled={isDatesFrozen || !startDate}
                    placeholder="e.g. 15"
                    className={`${fieldClass} tabular-nums ${isDatesFrozen || !startDate ? "cursor-not-allowed bg-sunken text-muted" : ""}`}
                    value={
                      startDate && endDate && endDate >= startDate
                        ? String(computeInclusiveDurationDays(startDate, endDate) ?? "")
                        : ""
                    }
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        if (milestone) setNewDates({ start: startDate, end: "" });
                        else setD((p) => ({ ...p, end_date: "" }));
                        return;
                      }
                      const parsed = Number(raw);
                      if (!Number.isFinite(parsed) || parsed < 0 || !startDate) return;
                      const days = Math.floor(parsed);
                      const nextEnd = addDaysYYYYMMDD(startDate, days) || "";
                      if (milestone) return setNewDates({ start: startDate, end: nextEnd });
                      setBaselineBounds((b) => ({ ...b, end: nextEnd || b.end }));
                      setD((p) => ({ ...p, end_date: nextEnd }));
                    }}
                  />
                </Field>
                <Field
                  label={isDatesFrozen ? "End / Due date (Frozen)" : "End date"}
                  required
                  hint={isDatesFrozen ? "Use linked schedule below to move" : "Auto-updates when Days changes."}
                >
                  <input
                    id="milestone-end-date"
                    name="end_date"
                    type="date"
                    min={startDate || undefined}
                    disabled={isDatesFrozen}
                    className={`${bad(!endDate)} ${isDatesFrozen ? "cursor-not-allowed bg-sunken text-muted" : ""}`}
                    aria-invalid={tried && !endDate}
                    value={endDate}
                    onChange={(e) => {
                      const nextEnd = e.target.value;
                      if (milestone) return setNewDates({ start: startDate, end: nextEnd });
                      setBaselineBounds((b) => ({ ...b, end: nextEnd || b.end }));
                      setD((p) => ({ ...p, end_date: nextEnd }));
                    }}
                  />
                </Field>
                <Field label="Priority">
                  <select className={fieldClass} value={d.priority} onChange={(e) => setD((p) => ({ ...p, priority: e.target.value }))}>
                    {PRIORITIES.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Toggle
                  checked={d.is_core}
                  onChange={(v) => setD((p) => ({ ...p, is_core: v }))}
                  label="Core Milestone"
                  hint="Captured in predefined templates and shown under Core milestones on the Mail Dashboard."
                />
              </div>
              {canMoveDates && milestone && (
                <div className="space-y-2 rounded-lg border border-border bg-sunken/50 px-3 py-2.5 text-[12.5px] sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-foreground">
                      {!milestoneMoved ? (
                        "Linked milestones and open stages move with these dates."
                      ) : (
                        <>
                          Saved dates: <span className="tabular-nums">{fmtDate(d.start_date)} to {fmtDate(d.end_date)}</span>.{" "}
                          {datePlan?.ok && phase === "approved" && "The new dates follow the approval day limits."}
                        </>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-3">
                      {milestoneMoved && (
                        <button
                          type="button"
                          className="font-medium text-primary hover:underline"
                          onClick={() => {
                            const ids = savedParentIds(milestone);
                            setNewDates(null);
                            setD((p) => ({ ...p, parent_case_ids: ids, parent_case_id: ids[0] || "" }));
                          }}
                        >
                          Undo date change
                        </button>
                      )}
                      <Link href={`/liaison/projects/${milestone.project_id}/schedule`} className="font-medium text-primary hover:underline">
                        Open linked schedule
                      </Link>
                    </span>
                  </div>
                  {datePlan?.ok && datePlan.moved.length > 1 && (
                    <div>
                      <p className="font-medium text-heading">
                        {datePlan.moved.length - 1} linked milestone{datePlan.moved.length === 2 ? "" : "s"} will move too
                      </p>
                      <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                        {datePlan.moved.slice(1).map((x) => (
                          <li key={x.id} className="flex flex-wrap justify-between gap-x-3">
                            <span className="min-w-0">
                              <span className="font-semibold text-primary">{x.case_no}</span> · {x.title}
                            </span>
                            <span className="tabular-nums text-muted">
                              {fmtDate(x.base_start)} to {fmtDate(x.base_end)} → <span className="font-medium text-foreground">{fmtDate(x.start)} to {fmtDate(x.end)}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {datePlan && !datePlan.ok && <p className="font-medium text-danger-text">{datePlan.error}</p>}
                </div>
              )}
              {isDatesFrozen && milestone && d.project_id && !isClosedCaseStatus(milestone.status) && (
                <div className="sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-sunken/50 px-3 py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-muted">
                      <Lock className="h-3.5 w-3.5" aria-hidden />
                      {phase === "waiting"
                        ? "This milestone is waiting for approval. Its dates can change once it is decided."
                        : schedule?.pendingRequestNo
                        ? `Schedule revision ${schedule.pendingRequestNo} is waiting for approval. Dates can change once it is decided.`
                        : d.project_id !== milestone.project_id
                          ? "Save the project change first, then change the dates."
                          : "Dates are managed in the linked schedule."}
                    </span>
                    <Link
                      href={`/liaison/projects/${d.project_id}/schedule`}
                      className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:opacity-95"
                    >
                      Extend / edit linked schedule…
                    </Link>
                  </div>
                </div>
              )}
              <Field label="What it delivers" className="sm:col-span-2">
                <textarea className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[84px] py-2`} value={d.description} onChange={(e) => setD((p) => ({ ...p, description: e.target.value }))} placeholder="Signed NOC from BMC, needed before the plinth inspection" />
              </Field>
                </>
              )}
            </div>
          </section>

          )}

          {section === "details" && !selectedPack && (
            <div className="flex justify-end">
              <AppButton variant="secondary" onClick={() => setSection("stages")}>
                Next: stages
              </AppButton>
            </div>
          )}

          {section === "stages" && (
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
            <div className="mb-3">
              <h2 className="text-[15px] font-semibold text-heading">Stages</h2>
              <p className="text-[12.5px] text-muted">Each stage is done by the person you choose. A stage that needs approval goes to the approver first, and can start once approved.</p>
              {milestoneMoved && (
                <p className="mt-2 rounded-lg border border-border bg-sunken/50 px-3 py-2 text-[12.5px] text-foreground">
                  Stage dates below are the saved ones. Open stages move with the milestone&apos;s new dates.
                </p>
              )}
            </div>
            {d.stages.length > 1 && (
              <label className="mb-3 flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-sunken/50 p-3">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={strictOrder} onChange={(e) => setStrictOrder(e.target.checked)} />
                <span>
                  <span className="block text-[13.5px] font-medium text-heading">Strict order</span>
                  <span className="block text-[12.5px] text-muted">Each stage can be started or finished only after the stage before it is done or skipped. Anyone who tries early sees a popup that stops them.</span>
                </span>
              </label>
            )}
            {d.stages.length === 0 && (
              <div className="rounded-lg border border-border bg-sunken/50 p-3.5">
                <p className="text-[13px] text-subtle">
                  No stages yet. Add your own stages for this milestone. You can also save now and add stages later.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <AppButton variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={addStage}>
                    Add stage manually
                  </AppButton>
                </div>
              </div>
            )}
            {d.stages.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-sunken/40 px-3 py-2 text-[12.5px]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-subtle">Stage owners:</span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
                    <input type="radio" name="milestone-owner-mode" checked={ownerMode === "default"} onChange={() => applyOwnerMode("default")} className="accent-primary" />
                    Set stage by stage
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
                    <input type="radio" name="milestone-owner-mode" checked={ownerMode === "custom"} onChange={() => applyOwnerMode("custom")} className="accent-primary" />
                    Change all to:
                  </label>
                  <select
                    aria-label="Bulk stage owner"
                    disabled={ownerMode !== "custom"}
                    value={bulkOwnerId}
                    onChange={(e) => applyOwnerMode("custom", e.target.value)}
                    className="h-8 rounded-md border border-border bg-surface px-2 text-[12.5px] text-foreground disabled:opacity-50"
                  >
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <span className="text-[11.5px] text-muted">Drag ⋮⋮ or pick Seq # to reorder — dates recalculate automatically.</span>
              </div>
            )}
            <ol className="space-y-2.5">
              {d.stages.map((x, i) => {
                const isOpen = open === x.key;
                const deps = x.depends_on.map((k) => posOf(k)).filter((n) => n > 0 && n < i + 1).sort((a, b) => a - b);
                const outcome = stageOutcome(x, x.approver_id ? personName.get(x.approver_id) : undefined);
                const invalid = tried && !x.locked && (!x.name.trim() || !x.owner_id || !x.planned_end || (x.needs_approval && !x.approver_id));
                return (
                  <React.Fragment key={x.key}>
                  <li
                    draggable={!isOpen && !x.locked}
                    onDragStart={() => setDragIdx(i)}
                    onDragEnd={() => { setDragIdx(null); setDragOverIdx(null); }}
                    onDragOver={(e) => { e.preventDefault(); if (dragIdx !== null && dragIdx !== i) setDragOverIdx(i); }}
                    onDragLeave={() => setDragOverIdx(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverIdx(null);
                      if (dragIdx !== null && dragIdx !== i) moveStageTo(dragIdx, i);
                      setDragIdx(null);
                    }}
                    className={`rounded-xl border transition-colors ${dragOverIdx === i ? "border-2 border-primary bg-primary/[0.03]" : invalid ? "border-danger" : isOpen ? "border-primary/40 shadow-sm" : "border-border"} ${dragIdx === i ? "opacity-50" : ""} bg-surface`}
                  >
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:flex-nowrap sm:gap-3 sm:px-4">
                      <div className="flex flex-wrap items-center gap-1 sm:shrink-0">
                        {!x.locked && (
                          <span className="hidden cursor-grab text-muted hover:text-foreground sm:inline-flex" title="Drag to reorder" aria-hidden>
                            <GripVertical className="h-4 w-4" />
                          </span>
                        )}
                        <select
                          aria-label={`Sequence position for stage ${i + 1}`}
                          disabled={x.locked}
                          value={i}
                          onChange={(e) => moveStageTo(i, Number(e.target.value))}
                          className="h-7 rounded-md border border-border bg-sunken px-1.5 text-[12px] font-semibold tabular-nums text-foreground"
                        >
                          {d.stages.map((_, pos) => (
                            <option key={pos} value={pos}>#{pos + 1}</option>
                          ))}
                        </select>
                      </div>
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(isOpen ? null : x.key)} aria-expanded={isOpen}>
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[14px] font-semibold text-foreground">{x.name || <span className="font-normal text-muted">Unnamed stage</span>}</span>
                          <AppBadge variant={outcome.tone}>{outcome.text}</AppBadge>
                          {x.is_milestone && (
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent-soft-text">
                              <Diamond className="h-3 w-3" aria-hidden /> Key milestone
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] text-muted">
                          <span className="tabular-nums">{x.planned_start ? fmtDate(x.planned_start) : "—"} → {x.planned_end ? fmtDate(x.planned_end) : "No due date"}</span>
                          {x.duration_days && <span className="tabular-nums">({x.duration_days}d)</span>}
                          {deps.length > 0 && <span>After stage {deps.join(", ")}</span>}
                          {x.documents.length > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <FileText className="h-3.5 w-3.5" aria-hidden />
                              {x.documents.length} doc{x.documents.length === 1 ? "" : "s"}
                            </span>
                          )}
                          {x.needs_approval && (
                            <span className="inline-flex items-center gap-1 text-warning-text">
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {x.approver_id ? personName.get(x.approver_id) : "Approval"}
                            </span>
                          )}
                        </span>
                      </button>
                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <UserRound className="hidden h-3.5 w-3.5 text-muted sm:inline" aria-hidden />
                        <select
                          aria-label={`Owner for stage ${i + 1}`}
                          disabled={x.locked}
                          value={x.owner_id}
                          onChange={(e) => setStage(x.key, { owner_id: e.target.value })}
                          className="h-7 max-w-[140px] rounded-md border border-border bg-surface px-1.5 text-[12px] text-foreground"
                        >
                          <option value="">No owner</option>
                          {people.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      </div>
                      <span className="flex flex-wrap items-center gap-0.5 sm:shrink-0">
                        <AppButton size="icon" variant="ghost" aria-label={`Move stage ${i + 1} up`} disabled={i === 0} onClick={() => moveStageTo(i, i - 1)}>
                          <ArrowUp className="h-4 w-4" />
                        </AppButton>
                        <AppButton size="icon" variant="ghost" aria-label={`Move stage ${i + 1} down`} disabled={i === d.stages.length - 1} onClick={() => moveStageTo(i, i + 1)}>
                          <ArrowDown className="h-4 w-4" />
                        </AppButton>
                        <AppButton size="icon" variant="ghost" aria-label={isOpen ? `Close stage ${i + 1}` : `Edit stage ${i + 1}`} onClick={() => setOpen(isOpen ? null : x.key)}>
                          {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </AppButton>
                      </span>
                    </div>

                    {isOpen && x.locked && (
                      <div className="flex items-center gap-2 border-t border-border px-4 py-3 text-[13px] text-muted">
                        <Lock className="h-4 w-4" aria-hidden /> This stage is {s(x.status).toLowerCase()}, so it stays as it is. You can still move it up or down.
                      </div>
                    )}

                    {isOpen && !x.locked && (
                      <div className="space-y-4 border-t border-border px-3 py-4 sm:px-4">
                        {x.plan_status === "Rejected" && x.plan_note && <InlineAlert tone="danger">Sent back: {x.plan_note}. Saving sends it for approval again.</InlineAlert>}
                        <div className="grid gap-4 sm:grid-cols-2">
                          <Field label="Stage name" required className="sm:col-span-2">
                            <input className={bad(!x.name.trim())} aria-invalid={tried && !x.name.trim()} value={x.name} onChange={(e) => setStage(x.key, { name: e.target.value })} placeholder="Submit NOC application to BMC" autoFocus={!x.name} />
                          </Field>
                          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
                            <Field label="Who does it" required>
                              <select className={bad(!x.owner_id)} aria-invalid={tried && !x.owner_id} value={x.owner_id} onChange={(e) => setStage(x.key, { owner_id: e.target.value })}>
                                <option value="">Choose a person</option>
                                {people.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="Work type">
                              <select className={fieldClass} value={x.task_type} onChange={(e) => setStage(x.key, { task_type: e.target.value })}>
                                {TASK_TYPES.map((t) => (
                                  <option key={t}>{t}</option>
                                ))}
                              </select>
                            </Field>
                            <Field label="Authority">
                              <select className={fieldClass} value={x.authority_id} onChange={(e) => setStage(x.key, { authority_id: e.target.value })}>
                                <option value="">No authority</option>
                                {authorities.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          </div>
                          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
                              <Field label="Start date" hint={x.depends_on.length ? "Auto-chained (predecessor end + 1d)" : i === 0 ? "Pre-filled from milestone start" : undefined}>
                              <input
                                type="date"
                                min={stageFloor}
                                className={fieldClass}
                                value={x.planned_start}
                                disabled={x.dates_locked || x.depends_on.length > 0}
                                onChange={(e) => {
                                  const nextStart = e.target.value;
                                  void applyStageScheduleUpdate(x.key, (stages) =>
                                    stages.map((st) => {
                                      if (st.key !== x.key) return st;
                                      const dur = st.duration_days !== "" ? Math.floor(Number(st.duration_days)) : null;
                                      const nextEnd = nextStart && dur !== null && dur >= 0 ? computeInclusiveEndDate(nextStart, dur) : st.planned_end;
                                      const calcDur = nextStart && nextEnd && nextEnd >= nextStart ? computeInclusiveDurationDays(nextStart, nextEnd) : null;
                                      return { ...st, planned_start: nextStart, planned_end: nextEnd, duration_days: calcDur !== null ? String(calcDur) : st.duration_days };
                                    })
                                  );
                                }}
                              />
                            </Field>
                            <Field label="Duration (days)" hint="End = Start + Days (next-day count)">
                              <input
                                type="number"
                                min={0}
                                step={1}
                                className={fieldClass}
                                value={x.duration_days}
                                disabled={x.dates_locked}
                                placeholder="e.g. 15"
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const dur = raw !== "" ? Math.floor(Number(raw)) : -1;
                                  void applyStageScheduleUpdate(x.key, (stages) =>
                                    stages.map((st) => {
                                      if (st.key !== x.key) return st;
                                      const baseStart = st.planned_start || (i === 0 ? d.start_date : "") || todayIST();
                                      if (dur >= 0) {
                                        return {
                                          ...st,
                                          planned_start: baseStart,
                                          duration_days: String(dur),
                                          planned_end: computeInclusiveEndDate(baseStart, dur),
                                        };
                                      }
                                      return { ...st, duration_days: raw };
                                    })
                                  );
                                }}
                              />
                            </Field>
                            <Field label="Due date" required hint={x.dates_locked ? "Extended via Extend button." : undefined}>
                              <input
                                type="date"
                                min={x.planned_start || stageFloor}
                                className={bad(!x.planned_end)}
                                aria-invalid={tried && !x.planned_end}
                                value={x.planned_end}
                                disabled={x.dates_locked}
                                onChange={(e) => {
                                  const nextEnd = e.target.value;
                                  void applyStageScheduleUpdate(x.key, (stages) =>
                                    stages.map((st) => {
                                      if (st.key !== x.key) return st;
                                      const baseStart = st.planned_start || (i === 0 ? d.start_date : "");
                                      const computedDur = baseStart && nextEnd && nextEnd >= baseStart ? computeInclusiveDurationDays(baseStart, nextEnd) : null;
                                      return { ...st, planned_start: baseStart || st.planned_start, planned_end: nextEnd, duration_days: computedDur !== null ? String(computedDur) : st.duration_days };
                                    })
                                  );
                                }}
                              />
                            </Field>
                          </div>
                          {((x.planned_start && d.start_date && x.planned_start < d.start_date) || (x.planned_end && d.end_date && x.planned_end > d.end_date)) && (
                            <div className="sm:col-span-2">
                              <InlineAlert tone="warning">
                                {boundaryGovernance.requiresWorkflow ? (
                                  <>
                                    <strong>Milestone date change awaits approval:</strong>{" "}
                                    {x.planned_start && d.start_date && x.planned_start < d.start_date
                                      ? `Milestone Start requested ${fmtDate(d.start_date)} → ${fmtDate(x.planned_start)}. `
                                      : ""}
                                    {x.planned_end && d.end_date && x.planned_end > d.end_date
                                      ? `Milestone End will extend ${fmtDate(d.end_date)} → ${fmtDate(x.planned_end)} after approval. `
                                      : ""}
                                    ({boundaryGovernance.reasonSummary})
                                  </>
                                ) : (
                                  <>
                                    <strong>Milestone boundary will sync automatically:</strong>{" "}
                                    {x.planned_start && d.start_date && x.planned_start < d.start_date
                                      ? `Milestone Start ${fmtDate(d.start_date)} → ${fmtDate(x.planned_start)}. `
                                      : ""}
                                    {x.planned_end && d.end_date && x.planned_end > d.end_date
                                      ? `Milestone End ${fmtDate(d.end_date)} → ${fmtDate(x.planned_end)}.`
                                      : ""}
                                  </>
                                )}
                              </InlineAlert>
                            </div>
                          )}
                          {x.pending_boundary_dates && (
                            <div className="sm:col-span-2">
                              <InlineAlert tone="warning">
                                Boundary extension request is currently Pending approval ({String(x.pending_boundary_dates.requested_start || "")} to {String(x.pending_boundary_dates.requested_end || "")}).
                              </InlineAlert>
                            </div>
                          )}
                        </div>

                        {i > 0 && (
                          <fieldset className="space-y-2">
                            <legend className="text-[12px] font-medium text-subtle">Starts after</legend>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {d.stages.slice(0, i).map((o, k) => {
                                const stageNodes = d.stages.map((st) => ({ key: st.key, depends_on_keys: st.depends_on }));
                                const downstreamSet = getDownstreamStageKeys(stageNodes, x.key);
                                const wouldCycle = !x.depends_on.includes(o.key) && (downstreamSet.has(o.key) || wouldCreateStageCycle(stageNodes, x.key, [...x.depends_on, o.key]));
                                return (
                                  <label key={o.key} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-[13.5px] ${wouldCycle ? "cursor-not-allowed opacity-50 border-border" : x.depends_on.includes(o.key) ? "cursor-pointer border-primary/40 bg-primary/[0.04]" : "cursor-pointer border-border"}`}>
                                    <input
                                      type="checkbox"
                                      className="h-4 w-4 accent-primary"
                                      disabled={wouldCycle || x.dates_locked}
                                      checked={x.depends_on.includes(o.key)}
                                      onChange={(e) => {
                                        const nextDeps = e.target.checked ? [...x.depends_on, o.key] : x.depends_on.filter((y) => y !== o.key);
                                        void applyStageScheduleUpdate(
                                          x.key,
                                          (stages) => stages.map((st) => (st.key === x.key ? { ...st, depends_on: nextDeps } : st)),
                                          "auto"
                                        );
                                      }}
                                    />
                                    <span className="min-w-0 truncate">
                                      <span className="tabular-nums text-muted">{k + 1}.</span> {o.name || "Unnamed stage"}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>
                        )}

                        <fieldset className="space-y-2">
                          <legend className="text-[12px] font-medium text-subtle">Documents for this stage</legend>
                          <p className="text-[12px] text-muted">Add each paper by name, then attach its file if you have it. They go on the milestone's document list.</p>
                          {x.documents.length > 0 && (
                            <ul className="space-y-1.5">
                              {x.documents.map((doc) => {
                                const setDoc = (patch: Partial<DocDraft>) => setStage(x.key, { documents: x.documents.map((y) => (y.key === doc.key ? { ...y, ...patch } : y)) });
                                return (
                                  <li key={doc.key} className="rounded-lg border border-border px-3 py-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                                      <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-foreground">
                                        {doc.name}
                                        {doc.status && <span className="ml-1.5 text-[12px] font-normal text-muted">· {doc.status.toLowerCase()}</span>}
                                      </span>
                                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-medium text-foreground hover:bg-sunken">
                                        <Paperclip className="h-3.5 w-3.5" aria-hidden /> Attach file
                                        <input
                                          type="file"
                                          multiple
                                          className="sr-only"
                                          onChange={(e) => {
                                            const picked = Array.from(e.target.files || []);
                                            e.target.value = "";
                                            const big = picked.filter((f) => f.size > 25 * 1024 * 1024);
                                            if (big.length) toast.error(`Keep each file under 25 MB: ${big.map((f) => f.name).join(", ")}`);
                                            const okFiles = picked.filter((f) => f.size > 0 && f.size <= 25 * 1024 * 1024);
                                            if (okFiles.length) setDoc({ pending: [...doc.pending, ...okFiles] });
                                          }}
                                        />
                                      </label>
                                      <button type="button" className="rounded-md p-1.5 text-muted hover:bg-sunken hover:text-foreground" aria-label={`Remove ${doc.name}`} onClick={() => setStage(x.key, { documents: x.documents.filter((y) => y.key !== doc.key) })}>
                                        <X className="h-4 w-4" />
                                      </button>
                                    </div>
                                    {(doc.files.length > 0 || doc.pending.length > 0) && (
                                      <ul className="mt-1.5 space-y-1 pl-6">
                                        {doc.files.map((f) => (
                                          <li key={f.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                                            <span className="inline-flex min-w-0 items-center gap-1 text-subtle">
                                              <Paperclip className="h-3 w-3 shrink-0" aria-hidden />
                                              <span className="truncate">{f.file_name}</span>
                                            </span>
                                            <a href={`/api/liaison/files/${f.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 font-medium text-primary hover:underline">
                                              <Eye className="h-3 w-3" /> View
                                            </a>
                                            <a href={`/api/liaison/files/${f.id}?download=1`} className="inline-flex min-h-8 items-center gap-1 font-medium text-primary hover:underline">
                                              <Download className="h-3 w-3" /> Download
                                            </a>
                                          </li>
                                        ))}
                                        {doc.pending.map((f, k) => (
                                          <li key={`${f.name}-${k}`} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                                            <span className="inline-flex min-w-0 items-center gap-1 text-foreground">
                                              <Paperclip className="h-3 w-3 shrink-0" aria-hidden />
                                              <span className="truncate">{f.name}</span>
                                              <span className="text-muted">· not saved yet</span>
                                            </span>
                                            <button type="button" onClick={() => openPendingFile(f, false)} className="inline-flex min-h-8 items-center gap-1 font-medium text-primary hover:underline">
                                              <Eye className="h-3 w-3" /> View
                                            </button>
                                            <button type="button" onClick={() => openPendingFile(f, true)} className="inline-flex min-h-8 items-center gap-1 font-medium text-primary hover:underline">
                                              <Download className="h-3 w-3" /> Download
                                            </button>
                                            <button type="button" className="inline-flex min-h-8 items-center gap-1 text-muted hover:text-danger-text" aria-label={`Remove ${f.name}`} onClick={() => setDoc({ pending: doc.pending.filter((_, j) => j !== k) })}>
                                              <X className="h-3 w-3" /> Remove
                                            </button>
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                          <div className="flex gap-2">
                            <input
                              className={fieldClass}
                              aria-label="Document name"
                              value={x.docInput}
                              onChange={(e) => setStage(x.key, { docInput: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addDoc(x.key);
                                }
                              }}
                              placeholder="Society NOC"
                            />
                            <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => addDoc(x.key)} disabled={!x.docInput.trim()}>
                              Add
                            </AppButton>
                          </div>
                        </fieldset>

                        <div className="grid gap-2 sm:grid-cols-2">
                          <Toggle checked={x.is_milestone} onChange={(v) => setStage(x.key, { is_milestone: v })} label="Key milestone" hint="A moment management follows on the dashboard." />
                          <Toggle checked={x.needs_approval} onChange={(v) => setStage(x.key, { needs_approval: v })} label="Needs approval" hint="The approver approves before the stage starts, and signs it off when done." />
                        </div>
                        {x.needs_approval && (
                          <Field label="Whose approval" required hint="Their role needs “Approve milestone stages”.">
                            <select className={bad(!x.approver_id)} aria-invalid={tried && !x.approver_id} value={x.approver_id} onChange={(e) => setStage(x.key, { approver_id: e.target.value })}>
                              <option value="">Choose the approver</option>
                              {people.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </Field>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                          <AppButton size="sm" variant="ghost" leftIcon={<Copy className="h-4 w-4" />} onClick={() => copyStage(x.key)}>
                            Copy stage
                          </AppButton>
                          <AppButton size="sm" variant="ghost" leftIcon={<Trash2 className="h-4 w-4" />} disabled={Boolean(x.task)} onClick={() => removeStage(x.key)}>
                            Remove stage
                          </AppButton>
                          <AppButton size="sm" variant="secondary" leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setOpen(null)}>
                            Done
                          </AppButton>
                        </div>
                      </div>
                    )}
                  </li>
                  <div className="flex justify-center py-0.5">
                    <button
                      type="button"
                      onClick={() => addStageAfter(i)}
                      className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-[11.5px] font-semibold text-primary transition-colors hover:bg-primary/10"
                    >
                      <Plus className="h-3 w-3" aria-hidden /> Add stage after #{i + 1}
                    </button>
                  </div>
                  </React.Fragment>
                );
              })}
            </ol>
            {d.stages.length > 0 && (
              <AppButton className="mt-3" variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={addStage}>
                Add stage
              </AppButton>
            )}
          </section>
          )}

          {(changes || datesMoved || confirmBoundaryExt) && (
            <section className="rounded-xl border border-warning-border/70 bg-surface p-4 shadow-sm sm:p-5">
              <Field
                label="Reason for the change"
                required={datesMoved}
                hint="Filled by itself with what you changed. You can add to it. It is kept in the milestone's history."
              >
                <textarea
                  rows={Math.min(6, Math.max(2, Math.ceil(reason.length / 110)))}
                  className={`${bad(datesMoved && !reason.trim()).replace("h-10", "").replace("sm:h-9", "")} py-2`}
                  aria-invalid={tried && datesMoved && !reason.trim()}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
            </section>
          )}
        </div>

        {!selectedPack && (
          <div className="hidden flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm lg:flex">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12.5px]">
              {milestone && (
                <>
                  <StatusBadge status={milestone.status} />
                  {phase === "approved" && (
                    <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                      v{milestone.current_version_no || 1}
                    </span>
                  )}
                  {phase === "waiting" && (
                    <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-text">
                      Waiting for L{milestone.approval_level === 2 ? 2 : 1} approval
                    </span>
                  )}
                </>
              )}
              <span className="text-muted">
                {phase === "approved"
                  ? "Date changes and extensions follow the approval day limits."
                  : phase === "waiting"
                    ? "It can be changed once it is decided."
                    : "Everything can be changed until it is sent for approval."}
              </span>
              {d.stages.length > 0 && (boundarySummary.exceedsStart || boundarySummary.exceedsEnd) && (
                <span className="font-medium text-warning-text">
                  {boundaryGovernance.requiresWorkflow
                    ? "Boundary change will go for approval."
                    : "Milestone boundary adjusted from stage dates."}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <AppButton variant="secondary" onClick={() => router.push(cancelHref)}>
                Cancel
              </AppButton>
              <AppButton variant={phase === "open" && milestone ? "outline" : "primary"} onClick={() => save()} isLoading={saving} disabled={phase === "waiting"}>
                {milestone ? "Save" : "Create milestone"}
              </AppButton>
              {phase === "open" && milestone && (
                <AppButton variant="primary" onClick={() => save(true)} isLoading={saving}>
                  Send for approval
                </AppButton>
              )}
            </div>
          </div>
        )}
      </div>

      {milestone && milestone.versions && milestone.versions.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken/40 px-4 py-3">
            <h2 className="text-[14.5px] font-semibold text-heading">
              Milestone version history ({milestone.case_no})
            </h2>
            <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11.5px] font-semibold text-primary">
              Current: v{milestone.current_version_no || milestone.versions[0]?.version_no || 1} (Active)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-border bg-sunken/60 text-[11.5px] font-semibold text-muted">
                  <th className="px-4 py-2">Version</th>
                  <th className="px-3 py-2">Start → End</th>
                  <th className="px-3 py-2">Days (Req / Appr)</th>
                  <th className="px-3 py-2">Approved by</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-4 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {milestone.versions.map((v, idx) => {
                  const isActive = idx === 0;
                  const isBaseline = v.version_no === 1;
                  return (
                    <tr key={v.id} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            isActive
                              ? "border-primary/30 bg-primary/10 text-primary"
                              : "border-info-border bg-info-soft text-info-text"
                          }`}
                        >
                          v{v.version_no}{isBaseline ? " Baseline" : isActive ? " (Current)" : ""}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-foreground">
                        {v.start_date ? fmtDate(v.start_date) : "—"} → <strong>{v.target_date || v.end_date ? fmtDate(String(v.target_date || v.end_date)) : "—"}</strong>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-subtle">
                        {v.requested_days != null || v.approved_days != null
                          ? `${v.requested_days != null ? `+${v.requested_days}d` : "—"} / ${v.approved_days != null ? `+${v.approved_days}d` : "—"}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-subtle">
                        {v.approved_by_name || "System"} · {fmtDate(String(v.approved_at || v.created_at).slice(0, 10))}
                      </td>
                      <td className="px-3 py-2.5 text-subtle">{v.reason || "—"}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            isActive
                              ? "border-success/40 bg-success/10 text-success-text"
                              : "border-border bg-sunken text-muted"
                          }`}
                        >
                          {isActive ? "Active" : isBaseline ? "Frozen" : "Superseded"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!selectedPack && (
      <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-border bg-surface px-4 py-3 lg:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}>
        <AppButton variant="secondary" className="flex-1" onClick={() => router.push(cancelHref)}>
          Cancel
        </AppButton>
        <AppButton variant={phase === "open" && milestone ? "outline" : "primary"} className="flex-1" onClick={() => save()} isLoading={saving} disabled={phase === "waiting"}>
          {milestone ? "Save" : "Create milestone"}
        </AppButton>
        {phase === "open" && milestone && (
          <AppButton variant="primary" className="flex-1" onClick={() => save(true)} isLoading={saving}>
            Send for approval
          </AppButton>
        )}
      </div>
      )}
    </div>
  );
}
