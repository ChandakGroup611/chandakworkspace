/**
 * Shared cascading date engine, working-day calendar math, and closed-item exclusion guards
 * for Liaison Project Schedule Batch Editing, Approval, and Any-vs-Any Version Comparison.
 * Zero DB dependencies — safe to use in both Server Actions and Client Components.
 */

export interface BatchStageItem {
  id: string;
  seq: number;
  name: string;
  status: string;
  planned_start: string | null;
  planned_end: string | null;
  days: number;
  closed: boolean;
  shifted?: boolean;
  stretched?: boolean;
}

export interface BatchMilestoneItem {
  /** Real UUID for existing milestones, or "new-<n>" for newly added lines. */
  id: string;
  case_no: string;
  title: string;
  status: string;
  owner_id: string | null;
  owner_name: string;
  /** Predecessor milestone ID in the linked schedule chain (derived from parent_case_id / order). */
  dep_id: string | null;
  /** Original parent_case_id from DB (preserved for sub-milestone visibility). */
  parent_case_id: string | null;
  /** Multiple parent milestone IDs; effective start floor = MAX(parent.end_date). */
  parent_case_ids?: string[];
  base_start: string | null;
  base_end: string | null;
  base_days: number;
  base_owner_id: string | null;
  base_owner_name: string;
  days: number;
  start: string | null;
  end: string | null;
  closed: boolean;
  added: boolean;
  removed: boolean;
  reordered: boolean;
  manual_start?: boolean;
  activity_count: number;
  stages: BatchStageItem[];
  base_stages?: BatchStageItem[];
  shift_days?: number;
  /** DRAFT, PENDING or APPROVED, as saved. */
  approval_status?: string;
  /**
   * Set only by a date change made on the milestone page: the milestones this one moves with.
   * It keeps its saved start unless their latest end moves, and then moves by the same days.
   */
  follow_ids?: string[];
  /** The parents were changed together with the dates, so both are written at the same time. */
  parents_changed?: boolean;
}

export interface WorkingCalendarInfo {
  weekly_off: number[];
  holidays: string[];
  holiday_names: Record<string, string>;
}

export interface ScheduleBatchPayload {
  kind: "SCHEDULE_BATCH_REVISION";
  project_id: string;
  project_name: string;
  base_version_no: number;
  target_version_no: number;
  base_start_date: string;
  trigger_case_id: string;
  trigger_case_no: string;
  trigger_case_title: string;
  trigger_requested_days: number;
  trigger_approved_days?: number;
  max_shift_days: number;
  open_impacted_count: number;
  closed_excluded_count: number;
  open_stages_shifted: number;
  reason: string;
  items: BatchMilestoneItem[];
  base_items: BatchMilestoneItem[];
}

export interface PendingScheduleBatchRow {
  id: string;
  request_no: string;
  project_id: string;
  project_name: string;
  requester_id: string;
  requester_name: string;
  title: string;
  reason: string | null;
  status: "Pending" | "Approved" | "Rejected" | "Cancelled";
  current_step_seq: number;
  total_steps: number;
  current_approver_id: string | null;
  can_act: boolean;
  created_at: string;
  payload: ScheduleBatchPayload;
  calendar: WorkingCalendarInfo;
  /** Live Liaison Approval Settings thresholds (core_module_settings). */
  self_extend_max_days?: number;
  manager_extend_max_days?: number;
  steps: {
    id: string;
    step_seq: number;
    step_label: string;
    approver_type: string;
    approver_name: string | null;
    decision: string;
  }[];
  /** Version snapshots keyed by version number (e.g. 1, 2, 3) for Any-vs-Any comparison. */
  version_map: Record<number, Record<string, { start: string | null; end: string | null; stages: BatchStageItem[] }>>;
  available_versions: number[];
}

const CLOSED_MILESTONE_STATUSES = new Set(["closed", "dropped", "completed"]);
const CLOSED_STAGE_STATUSES = new Set(["done", "closed", "skipped", "completed"]);

export function isClosedMilestoneStatus(status: string | null | undefined): boolean {
  return CLOSED_MILESTONE_STATUSES.has(String(status || "").trim().toLowerCase());
}

export function isClosedStageStatus(status: string | null | undefined): boolean {
  return CLOSED_STAGE_STATUSES.has(String(status || "").trim().toLowerCase());
}

export function addIsoDays(iso: string, n: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

export function diffIsoDays(a: string, b: string): number {
  return Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtShortDate(iso: string | null | undefined): string {
  if (!iso || iso.length < 10) return "—";
  const y = iso.slice(0, 4);
  const m = Number(iso.slice(5, 7)) - 1;
  const d = iso.slice(8, 10);
  return `${d} ${MONTHS[m] || ""} ${y}`;
}

export function computeWorkingStats(
  start: string | null,
  end: string | null,
  calendar: WorkingCalendarInfo
): { cal: number; work: number; weeklyOffDays: number; hols: number } {
  if (!start || !end || end < start) return { cal: 0, work: 0, weeklyOffDays: 0, hols: 0 };
  const offSet = new Set(calendar.weekly_off || [0]);
  const holSet = new Set(calendar.holidays || []);
  let cal = 0;
  let weeklyOffDays = 0;
  let hols = 0;
  // Cap loop to prevent runaway spans on bad dates
  const span = Math.min(2000, diffIsoDays(start, end) + 1);
  for (let i = 0; i < span; i++) {
    const d = addIsoDays(start, i);
    cal += 1;
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (offSet.has(dow)) weeklyOffDays += 1;
    else if (holSet.has(d)) hols += 1;
  }
  return { cal, work: Math.max(0, cal - weeklyOffDays - hols), weeklyOffDays, hols };
}

export function relinkBatchItems(items: BatchMilestoneItem[]): BatchMilestoneItem[] {
  let prevId: string | null = null;
  return items.map((it) => {
    if (it.removed) return { ...it };
    const next = { ...it, dep_id: prevId };
    prevId = it.id;
    return next;
  });
}

function cascadeStages(
  mStart: string,
  mDays: number,
  stages: BatchStageItem[],
  shiftDelta: number,
  milestoneClosed: boolean
): BatchStageItem[] {
  if (!stages.length) return [];
  let cursor = mStart;
  const out: BatchStageItem[] = stages.map((st) => {
    const stClosed = isClosedStageStatus(st.status) || st.closed;
    if (milestoneClosed || stClosed) {
      const start = st.planned_start || cursor;
      const end = st.planned_end || addIsoDays(start, Math.max(0, st.days));
      cursor = addIsoDays(end, 1);
      return {
        ...st,
        closed: true,
        planned_start: start,
        planned_end: end,
        shifted: false,
        stretched: false,
      };
    }
    // Keep each stage where it sits inside its milestone: move it by the same number of days the
    // milestone moved, and keep its length. Stages that run side by side stay side by side
    // (28 Dec 2026: chaining every stage after the previous one turned a 90-day milestone with
    // five parallel 90-day stages into a 15-month schedule).
    const dur = Math.max(0, Number(st.days) || 0);
    const start = st.planned_start ? addIsoDays(st.planned_start, shiftDelta) : mStart;
    const end = addIsoDays(start, dur);
    return {
      ...st,
      closed: false,
      planned_start: start,
      planned_end: end,
      days: dur,
      shifted: shiftDelta !== 0,
      stretched: false,
    };
  });

  if (!milestoneClosed && out.length) {
    // When the milestone got longer, stretch the open stage that finishes last up to the new end.
    const targetEnd = addIsoDays(mStart, Math.max(0, mDays));
    let lastIdx = -1;
    out.forEach((st, i) => {
      if (st.closed || !st.planned_end) return;
      if (lastIdx < 0 || (st.planned_end as string) >= (out[lastIdx].planned_end as string)) lastIdx = i;
    });
    if (lastIdx >= 0 && (out[lastIdx].planned_end as string) < targetEnd) {
      out[lastIdx].planned_end = targetEnd;
      out[lastIdx].days = Math.max(0, diffIsoDays(out[lastIdx].planned_start as string, targetEnd));
      out[lastIdx].stretched = true;
    }
  }
  return out;
}

/** The saved start, moved by as many days as the latest end of the followed milestones moved. */
function followedStart(baseStart: string, followIds: string[], done: Map<string, BatchMilestoneItem>): string {
  let before = "";
  let after = "";
  for (const id of followIds) {
    const it = done.get(id);
    if (!it?.end || !it.base_end) continue;
    if (it.base_end > before) before = it.base_end;
    if (it.end > after) after = it.end;
  }
  if (!before || before === after) return baseStart;
  return addIsoDays(after, Math.max(0, diffIsoDays(before, baseStart)));
}

/**
 * Computes the exact ripple-cascaded schedule across all milestones & open linked stages.
 * Closed milestones and closed stages are strictly excluded and kept frozen.
 */
export function computeCascadeChain(
  items: BatchMilestoneItem[],
  baseStartDate: string,
  triggerOverride?: { caseId: string; days: number }
): {
  chain: BatchMilestoneItem[];
  maxShiftDays: number;
  openImpactedCount: number;
  closedCount: number;
  openStagesShifted: number;
} {
  const byId = new Map<string, BatchMilestoneItem>();
  const chain: BatchMilestoneItem[] = [];
  let maxShiftDays = 0;
  let openImpactedCount = 0;
  let closedCount = 0;
  let openStagesShifted = 0;

  const relinked = relinkBatchItems(items);
  for (const raw of relinked) {
    const closed = isClosedMilestoneStatus(raw.status) || raw.closed;
    if (closed) {
      closedCount += 1;
      const frozen: BatchMilestoneItem = {
        ...raw,
        closed: true,
        start: raw.base_start || raw.start,
        end: raw.base_end || raw.end,
        days: raw.base_days || raw.days,
        shift_days: 0,
        stages: cascadeStages(raw.base_start || baseStartDate, raw.base_days || 1, raw.stages || [], 0, true),
      };
      byId.set(frozen.id, frozen);
      chain.push(frozen);
      continue;
    }
    if (raw.removed) {
      openImpactedCount += 1;
      chain.push({ ...raw, closed: false, start: null, end: null, shift_days: 0, stages: raw.stages || [] });
      continue;
    }

    const prev = raw.dep_id ? byId.get(raw.dep_id) : null;
    // Preserve existing milestone start date/gap when:
    //  - predecessor did not shift, OR
    //  - it shares the same parent_case_id (parallel sibling milestones, e.g. LC-003 & LC-004 under LC-002).
    const allParentIds = Array.isArray(raw.parent_case_ids) && raw.parent_case_ids.length
      ? raw.parent_case_ids
      : raw.parent_case_id
        ? [raw.parent_case_id]
        : [];
    const sameParentSibling = Boolean(
      prev &&
        allParentIds.length > 0 &&
        ((Array.isArray(prev.parent_case_ids) && prev.parent_case_ids.length
          ? prev.parent_case_ids
          : prev.parent_case_id
            ? [prev.parent_case_id]
            : []
        ).some((pid) => allParentIds.includes(pid)))
    );
    const maxParentEnd = allParentIds.reduce<string | null>((acc, pid) => {
      const pEnd = byId.get(pid)?.end || null;
      return pEnd && (!acc || pEnd > acc) ? pEnd : acc;
    }, null);
    const respectsParentFloor = !maxParentEnd || !raw.base_start || raw.base_start >= maxParentEnd;
    const keepExistingStart =
      prev &&
      raw.base_start &&
      !raw.added &&
      !raw.reordered &&
      respectsParentFloor &&
      (sameParentSibling ||
        (prev.end && raw.base_start >= prev.end && (prev.shift_days ?? 0) === 0));
    const start =
      raw.manual_start && raw.start
        ? raw.start
        : raw.follow_ids && raw.base_start
          ? followedStart(raw.base_start, raw.follow_ids, byId)
          : keepExistingStart
            ? (raw.base_start as string)
            : !respectsParentFloor && maxParentEnd
              ? addIsoDays(maxParentEnd, 1)
              : prev && prev.end
                ? addIsoDays(prev.end, 1)
                : raw.base_start || baseStartDate;
    const effectiveDays =
      triggerOverride && raw.id === triggerOverride.caseId
        ? Math.max(0, Number(triggerOverride.days) || 0)
        : Math.max(0, Number(raw.days) || 0);
    const end = addIsoDays(start, effectiveDays);
    const shiftDays = raw.base_end ? diffIsoDays(raw.base_end, end) : 0;
    const startShift = raw.base_start ? diffIsoDays(raw.base_start, start) : 0;
    if (!raw.added && shiftDays > maxShiftDays) maxShiftDays = shiftDays;

    const stages = cascadeStages(start, effectiveDays, raw.stages || [], startShift, false);
    const stShifted = stages.filter((s) => !s.closed && (s.shifted || s.stretched)).length;
    openStagesShifted += stShifted;

    const changed =
      raw.added ||
      raw.reordered ||
      Boolean(raw.manual_start && raw.base_start && start !== raw.base_start) ||
      effectiveDays !== raw.base_days ||
      shiftDays !== 0 ||
      raw.owner_id !== raw.base_owner_id;
    if (changed) openImpactedCount += 1;

    const computed: BatchMilestoneItem = {
      ...raw,
      closed: false,
      days: effectiveDays,
      start,
      end,
      shift_days: shiftDays,
      stages,
    };
    byId.set(computed.id, computed);
    chain.push(computed);
  }

  return { chain, maxShiftDays, openImpactedCount, closedCount, openStagesShifted };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function batchParentIds(item: Pick<BatchMilestoneItem, "parent_case_id" | "parent_case_ids">): string[] {
  if (item.parent_case_ids?.length) return item.parent_case_ids;
  return item.parent_case_id ? [item.parent_case_id] : [];
}

/** The latest end among the given milestones: a sub-milestone cannot start before it. */
export function latestEndOf(items: BatchMilestoneItem[], ids: string[]): { id: string; case_no: string; end: string } | null {
  let latest: { id: string; case_no: string; end: string } | null = null;
  for (const it of items) {
    if (ids.includes(it.id) && it.end && (!latest || it.end > latest.end)) latest = { id: it.id, case_no: it.case_no, end: it.end };
  }
  return latest;
}

export interface MilestoneDateChange {
  caseId: string;
  start: string;
  end: string;
  parentIds: string[];
}

export type MilestoneDatePlan =
  | { ok: false; error: string }
  | {
      ok: true;
      /** The schedule to submit: the changed milestone, and what each other milestone follows. */
      items: BatchMilestoneItem[];
      /** Every milestone whose dates change, the edited one first. */
      moved: BatchMilestoneItem[];
    };

/**
 * New dates (and parents) for one milestone, and what moves with it: its sub-milestones, and a
 * milestone without a parent that starts after the one above it ends. All others keep their dates.
 */
export function planMilestoneDateChange(items: BatchMilestoneItem[], change: MilestoneDateChange, baseStartDate: string): MilestoneDatePlan {
  const no = (error: string): MilestoneDatePlan => ({ ok: false, error });
  const target = items.find((x) => x.id === change.caseId);
  if (!target) return no("This milestone is no longer in the project. Reload the page and try again.");
  if (target.closed) return no(`${target.case_no} is closed, so its dates cannot be changed.`);
  if (!ISO_DAY.test(change.start)) return no("Choose a start date.");
  if (!ISO_DAY.test(change.end)) return no("Choose the end date.");
  if (change.end < change.start) return no("The end date cannot be before the start date.");
  const days = diffIsoDays(change.start, change.end);
  if (days > 2000) return no("Keep a milestone within 2000 days.");

  const byId = new Map(items.map((x) => [x.id, x]));
  const parentIds = Array.from(new Set(change.parentIds));
  if (parentIds.some((id) => !byId.has(id))) return no("One of the selected parent milestones was not found in this project.");
  const parentsOf = (id: string) => (id === target.id ? parentIds : batchParentIds(byId.get(id)!).filter((x) => byId.has(x)));

  const above = new Set<string>();
  const stack = [...parentIds];
  while (stack.length) {
    const id = stack.pop()!;
    if (above.has(id)) continue;
    above.add(id);
    stack.push(...parentsOf(id));
  }
  if (above.has(target.id)) return no("Selected parent milestones would create a circular sub-milestone loop.");
  const floor = latestEndOf(items, parentIds);
  if (floor && change.start < floor.end) {
    return no(`The start date must be on or after ${fmtShortDate(floor.end)}, when parent milestone ${floor.case_no} ends.`);
  }

  const beforeIds = batchParentIds(target);
  const linked = items.map((x, i): BatchMilestoneItem => {
    if (x.id === target.id) {
      return {
        ...x,
        start: change.start,
        days,
        manual_start: true,
        parent_case_id: parentIds[0] || null,
        parent_case_ids: parentIds,
        parents_changed: beforeIds.length !== parentIds.length || beforeIds.some((id) => !parentIds.includes(id)),
      };
    }
    const parents = parentsOf(x.id);
    if (parents.length) return { ...x, follow_ids: parents };
    const prev = items[i - 1];
    const inSequence = prev && !above.has(x.id) && x.base_start && prev.base_end && x.base_start >= prev.base_end;
    return { ...x, follow_ids: inSequence ? [prev.id] : [] };
  });

  // A milestone is worked out after the ones it follows; otherwise the order stays as it is.
  const ordered: BatchMilestoneItem[] = [];
  const placed = new Set<string>();
  let rest = linked;
  while (rest.length) {
    const at = rest.findIndex((x) => (x.id === target.id ? parentIds : x.follow_ids || []).every((id) => placed.has(id)));
    const next = rest[Math.max(0, at)];
    ordered.push(next);
    placed.add(next.id);
    rest = rest.filter((x) => x !== next);
  }

  const { chain } = computeCascadeChain(ordered, baseStartDate);
  const moved = chain.filter((x) => !x.closed && (x.start !== x.base_start || x.end !== x.base_end));
  // Something above the edited milestone can only move here through a loop in old data.
  const stuck = moved.find((x) => above.has(x.id));
  if (stuck) return no(`${stuck.case_no} is linked both before and after ${target.case_no}. Fix its parent milestones first.`);
  return { ok: true, items: ordered, moved: moved.sort((a, b) => Number(b.id === target.id) - Number(a.id === target.id)) };
}

/** Dates to suggest when the parents change: the day after the latest parent ends, for the same number of days. */
export function datesAfterParents(latestParentEnd: string, days: number): { start: string; end: string } {
  const start = addIsoDays(latestParentEnd, 1);
  return { start, end: addIsoDays(start, Math.max(0, days)) };
}
