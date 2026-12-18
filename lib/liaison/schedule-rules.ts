/**
 * Pure date calculation, dependency chaining, cycle prevention, Sub-Milestone
 * boundary validation, and tiered extension governance helpers for Liaison Tracker.
 *
 * Shared between client forms (MilestoneEditorPage / CaseClient) and server actions
 * (lib/actions/liaison.ts / lib/actions/liaison-daily.ts) so UI and backend never diverge.
 */

import {
  DEFAULT_EXTENDED_SETTINGS,
  diffCalendarDays,
  type LiaisonExtendedSettings,
  type WorkflowApproverType,
} from "./constants";

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function addCalendarDays(iso: string, delta: number): string {
  if (!ISO_DAY_RE.test(String(iso || "").slice(0, 10))) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/**
 * Stage end date calculated from the next calendar day of Start Date: `Start Date + durationDays`.
 * Example: 17 Dec + 15 days => 01 Jan (Dec 18..Jan 1 = 15 days); 01 Dec + 15 days => 16 Dec.
 */
export function computeInclusiveEndDate(startDate: string, durationDays: number | null | undefined): string {
  if (!ISO_DAY_RE.test(String(startDate || "").slice(0, 10))) return "";
  const days = Number(durationDays);
  if (!Number.isFinite(days) || days < 0) return "";
  return addCalendarDays(startDate, Math.floor(days));
}

/** Calendar day duration counted from the day after startDate (`endDate - startDate`). Example: 17 Dec..01 Jan = 15. */
export function computeInclusiveDurationDays(startDate: string | null | undefined, endDate: string | null | undefined): number | null {
  if (!startDate || !endDate || !ISO_DAY_RE.test(startDate.slice(0, 10)) || !ISO_DAY_RE.test(endDate.slice(0, 10))) {
    return null;
  }
  const diff = diffCalendarDays(startDate, endDate);
  if (diff < 0) return null;
  return diff;
}

/** Auto-chaining Start Date when "Start After" is selected: Predecessor.endDate + 1 calendar day. */
export function computeStartAfterDate(predecessorEndDates: (string | null | undefined)[]): string {
  const valid = predecessorEndDates
    .filter((d): d is string => Boolean(d && ISO_DAY_RE.test(d.slice(0, 10))))
    .map((d) => d.slice(0, 10));
  if (!valid.length) return "";
  const latestEnd = valid.reduce((max, cur) => (cur > max ? cur : max));
  return addCalendarDays(latestEnd, 1);
}

export interface StageDateNode {
  key: string;
  planned_start: string | null | undefined;
  planned_end: string | null | undefined;
  duration_days?: number | null;
  depends_on_keys: string[];
  locked?: boolean;
  status?: string | null;
}

/** Prevents selecting self or creating a circular dependency with downstream stages. */
export function wouldCreateStageCycle(
  stages: Pick<StageDateNode, "key" | "depends_on_keys">[],
  targetKey: string,
  candidateDependsOn: string[]
): boolean {
  if (candidateDependsOn.includes(targetKey)) return true;
  const graph = new Map<string, string[]>(
    stages.map((s) => [s.key, s.key === targetKey ? candidateDependsOn : s.depends_on_keys || []])
  );
  const visited = new Set<string>();
  const stack = [...candidateDependsOn];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === targetKey) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const nextDep of graph.get(cur) || []) {
      stack.push(nextDep);
    }
  }
  return false;
}

/** Returns keys of downstream stages that directly or transitively depend on `targetKey`. */
export function getDownstreamStageKeys(
  stages: Pick<StageDateNode, "key" | "depends_on_keys">[],
  targetKey: string
): Set<string> {
  const blocked = new Set<string>();
  let added = true;
  while (added) {
    added = false;
    for (const st of stages) {
      if (blocked.has(st.key) || st.key === targetKey) continue;
      if ((st.depends_on_keys || []).some((k) => k === targetKey || blocked.has(k))) {
        blocked.add(st.key);
        added = true;
      }
    }
  }
  return blocked;
}

/**
 * Re-computes dependent stage dates in topological passes whenever a predecessor end date changes:
 * - Stages with `depends_on_keys` get `planned_start = MAX(predecessor.end) + 1 day`
 * - If `duration_days >= 0` (or preserving existing span when previously scheduled),
 *   `planned_end = planned_start + durationDays`.
 */
export function cascadeStageSchedules<T extends StageDateNode>(
  stages: T[]
): { stages: T[]; changedKeys: string[] } {
  const working = stages.map((s) => ({ ...s, depends_on_keys: [...(s.depends_on_keys || [])] }));
  const byKey = new Map(working.map((s) => [s.key, s]));
  const changedSet = new Set<string>();

  for (let pass = 0; pass < working.length; pass++) {
    let anyChanged = false;
    for (const st of working) {
      if (st.locked || st.status === "Done" || st.status === "Skipped") continue;
      if (!st.depends_on_keys.length) continue;

      const predEnds = st.depends_on_keys
        .map((k) => byKey.get(k))
        .filter((p): p is T => Boolean(p && p.status !== "Skipped"))
        .map((p) => p.planned_end)
        .filter((d): d is string => Boolean(d && ISO_DAY_RE.test(d.slice(0, 10))));

      if (!predEnds.length) continue;
      const nextStart = computeStartAfterDate(predEnds);
      if (!nextStart) continue;

      const hasExplicitDur = st.duration_days !== null && st.duration_days !== undefined && Number(st.duration_days) >= 0;
      const effectiveDuration = hasExplicitDur
        ? Math.floor(Number(st.duration_days))
        : computeInclusiveDurationDays(st.planned_start, st.planned_end);

      const nextEnd =
        effectiveDuration !== null && effectiveDuration !== undefined && effectiveDuration >= 0
          ? computeInclusiveEndDate(nextStart, effectiveDuration)
          : st.planned_end;

      if (st.planned_start !== nextStart || (nextEnd && st.planned_end !== nextEnd)) {
        st.planned_start = nextStart;
        if (nextEnd) st.planned_end = nextEnd;
        changedSet.add(st.key);
        anyChanged = true;
      }
    }
    if (!anyChanged) break;
  }

  return { stages: working, changedKeys: Array.from(changedSet) };
}

export interface BoundaryCheckResult {
  minStageStart: string | null;
  maxStageEnd: string | null;
  exceedsStart: boolean;
  exceedsEnd: boolean;
  startDeltaDays: number;
  endDeltaDays: number;
  maxExtensionDays: number;
}

export function evaluateMilestoneBoundary(
  milestoneStart: string | null | undefined,
  milestoneEnd: string | null | undefined,
  stages: Pick<StageDateNode, "planned_start" | "planned_end" | "status">[]
): BoundaryCheckResult {
  const active = stages.filter((s) => s.status !== "Skipped");
  const starts = active
    .map((s) => s.planned_start)
    .filter((d): d is string => Boolean(d && ISO_DAY_RE.test(d.slice(0, 10))))
    .sort();
  const ends = active
    .map((s) => s.planned_end)
    .filter((d): d is string => Boolean(d && ISO_DAY_RE.test(d.slice(0, 10))))
    .sort();

  const minStageStart = starts[0] || null;
  const maxStageEnd = ends.length ? ends[ends.length - 1] : null;
  const mStart = milestoneStart && ISO_DAY_RE.test(milestoneStart.slice(0, 10)) ? milestoneStart.slice(0, 10) : null;
  const mEnd = milestoneEnd && ISO_DAY_RE.test(milestoneEnd.slice(0, 10)) ? milestoneEnd.slice(0, 10) : null;

  const exceedsStart = Boolean(minStageStart && mStart && minStageStart < mStart);
  const exceedsEnd = Boolean(maxStageEnd && mEnd && maxStageEnd > mEnd);
  const startDeltaDays = exceedsStart && minStageStart && mStart ? Math.max(0, diffCalendarDays(minStageStart, mStart)) : 0;
  const endDeltaDays = exceedsEnd && maxStageEnd && mEnd ? Math.max(0, diffCalendarDays(mEnd, maxStageEnd)) : 0;

  return {
    minStageStart,
    maxStageEnd,
    exceedsStart,
    exceedsEnd,
    startDeltaDays,
    endDeltaDays,
    maxExtensionDays: Math.max(startDeltaDays, endDeltaDays),
  };
}

/**
 * Cleanly recalculates Milestone start/end on Boundary Shrinkage or Expansion:
 * - Never shrinks past the Milestone's baseline (`baselineStart` / `baselineEnd`) unless
 *   the baseline was itself empty, while cleanly shrinking extended bounds back when stages shorten.
 */
export function recalculateMilestoneEnvelope(args: {
  stages: Pick<StageDateNode, "planned_start" | "planned_end" | "status">[];
  baselineStart: string | null | undefined;
  baselineEnd: string | null | undefined;
}): { start_date: string | null; end_date: string | null } {
  const b = evaluateMilestoneBoundary(args.baselineStart, args.baselineEnd, args.stages);
  const baseStart = args.baselineStart && ISO_DAY_RE.test(args.baselineStart.slice(0, 10)) ? args.baselineStart.slice(0, 10) : null;
  const baseEnd = args.baselineEnd && ISO_DAY_RE.test(args.baselineEnd.slice(0, 10)) ? args.baselineEnd.slice(0, 10) : null;

  let nextStart = baseStart;
  if (b.minStageStart && (!nextStart || b.minStageStart < nextStart)) {
    nextStart = b.minStageStart;
  }
  let nextEnd = baseEnd;
  if (b.maxStageEnd && (!nextEnd || b.maxStageEnd > nextEnd)) {
    nextEnd = b.maxStageEnd;
  }
  return { start_date: nextStart, end_date: nextEnd };
}

export type ExtensionTier = "SELF" | "MANAGER" | "MANAGEMENT";

export interface ExtensionGovernanceResolution {
  requiresWorkflow: boolean;
  tier: ExtensionTier;
  approverType: WorkflowApproverType | null;
  useCustomWorkflow: boolean;
  reasonSummary: string;
}

/**
 * Resolves approval routing for a date extension (`deltaDays`):
 * - Within `self_extend_max_days` (default <= 2d): Self / auto-approved UNLESS
 *   `always_follow_custom_workflow && hasCustomWorkflow && !require_extension_approval` is configured to force flow.
 * - Between `self_extend_max_days + 1` and `manager_extend_max_days` (3–10d): Liaison Manager tier (or active custom workflow).
 * - Above `manager_extend_max_days` (>10d): Management tier (or active custom workflow).
 */
export function resolveLiaisonExtensionGovernance(
  deltaDays: number,
  settings?: Partial<LiaisonExtendedSettings> | null,
  hasCustomWorkflow = false
): ExtensionGovernanceResolution {
  const s = { ...DEFAULT_EXTENDED_SETTINGS, ...(settings || {}) };
  const days = Math.max(0, Math.round(deltaDays));
  const selfMax = Math.max(0, Number(s.self_extend_max_days ?? 2));
  const mgrMax = Math.max(selfMax + 1, Number(s.manager_extend_max_days ?? 10));

  let tier: ExtensionTier = "SELF";
  if (days > mgrMax) tier = "MANAGEMENT";
  else if (days > selfMax) tier = "MANAGER";

  if (!s.require_extension_approval) {
    return {
      requiresWorkflow: false,
      tier: "SELF",
      approverType: null,
      useCustomWorkflow: false,
      reasonSummary: `Direct update applied (extension approval disabled in settings; ${days}d).`,
    };
  }

  if (tier === "SELF") {
    if ((s.follow_custom_workflow ?? true) && s.follow_custom_workflow_for_all_days && hasCustomWorkflow) {
      return {
        requiresWorkflow: true,
        tier: "SELF",
        approverType: "LIAISON_MANAGER",
        useCustomWorkflow: true,
        reasonSummary: `${days}d extension routed through active custom approval workflow.`,
      };
    }
    return {
      requiresWorkflow: false,
      tier: "SELF",
      approverType: null,
      useCustomWorkflow: false,
      reasonSummary: `Self-approved (${days}d ≤ ${selfMax}d limit).`,
    };
  }

  const approverType: WorkflowApproverType =
    tier === "MANAGEMENT" ? "LIAISON_MANAGEMENT" : "LIAISON_MANAGER";
  const useCustom = Boolean(hasCustomWorkflow && (s.follow_custom_workflow ?? true));

  return {
    requiresWorkflow: true,
    tier,
    approverType,
    useCustomWorkflow: useCustom,
    reasonSummary:
      tier === "MANAGEMENT"
        ? `Requires Management approval (${days}d > ${mgrMax}d).`
        : `Requires Liaison Manager approval (${days}d > ${selfMax}d and ≤ ${mgrMax}d).`,
  };
}
