export const PROJECT_PACK_PREFIX = "PROJECT_PACK_V1::";

export interface PackStageDraft {
  key: string;
  name: string;
  responsible_party: string;
  authority_id: string | null;
  owner_id: string | null;
  owner_name?: string | null;
  duration_days: number;
  /** Offset in days from the parent milestone's start_date (0 = parallel start). */
  start_offset_days?: number;
  needs_approval?: boolean;
  approver_id?: string | null;
}

export interface PackMilestoneDraft {
  key: string;
  title: string;
  liaison_type_id: string | null;
  priority: string;
  /** True when the milestone is flagged as a Core Milestone (similar to IMP). */
  is_core?: boolean;
  owner_id: string | null;
  default_owner_id: string | null;
  duration_days: number;
  /** Optional explicit dependency keys referencing other milestones in this pack. */
  parent_keys?: string[];
  /** Gap in days after MAX(parent.planned_end) when parent_keys is non-empty. */
  gap_days?: number;
  /** Offset in days from project start date when parent_keys is empty. */
  start_offset_days?: number;
  stages: PackStageDraft[];
}

export interface ProjectPackPayload {
  kind: "project_pack";
  source_project_name?: string;
  milestones: PackMilestoneDraft[];
}

export function isProjectPackDescription(description?: string | null): boolean {
  return typeof description === "string" && description.startsWith(PROJECT_PACK_PREFIX);
}

export function parseProjectPack(description?: string | null): ProjectPackPayload | null {
  if (!isProjectPackDescription(description)) return null;
  try {
    const raw = JSON.parse((description as string).slice(PROJECT_PACK_PREFIX.length));
    if (!raw || raw.kind !== "project_pack" || !Array.isArray(raw.milestones)) return null;
    return raw as ProjectPackPayload;
  } catch {
    return null;
  }
}

export function serializeProjectPack(payload: ProjectPackPayload): string {
  return `${PROJECT_PACK_PREFIX}${JSON.stringify(payload)}`;
}

export function projectPackSummaryText(description?: string | null): string | null {
  const pack = parseProjectPack(description);
  if (!pack) return null;
  const mCount = pack.milestones.length;
  const sCount = pack.milestones.reduce((acc, m) => acc + (m.stages?.length || 0), 0);
  return `${mCount} milestone${mCount === 1 ? "" : "s"} · ${sCount} stage${sCount === 1 ? "" : "s"}`;
}

export function addDaysIso(iso: string, days: number): string {
  const base = (iso || "").slice(0, 10);
  const d = new Date(`${base}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return base;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Exclusive day difference (end - start). */
export function diffDaysIso(startIso?: string | null, endIso?: string | null): number {
  if (!startIso || !endIso) return 0;
  const msA = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const msB = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(msA) || Number.isNaN(msB)) return 0;
  return Math.round((msB - msA) / 86400000);
}

/**
 * Computes the effective calendar span of a milestone in exclusive days.
 * Never blindly sums parallel stages:
 * - If stages carry `start_offset_days`, span = max(offset + duration) - min(offset).
 * - For legacy templates without `start_offset_days`, safely fall back to max(stage duration).
 */
export function effectiveMilestoneDays(m: Pick<PackMilestoneDraft, "duration_days" | "stages">): number {
  const stages = m.stages || [];
  if (stages.length > 0) {
    const hasOffsets = stages.some((s) => typeof s.start_offset_days === "number" && Number.isFinite(s.start_offset_days));
    if (hasOffsets) {
      let minStart = Infinity;
      let maxEnd = -Infinity;
      for (const s of stages) {
        const off = Math.max(0, Number(s.start_offset_days) || 0);
        const dur = Math.max(1, Number(s.duration_days) || 1);
        if (off < minStart) minStart = off;
        if (off + dur > maxEnd) maxEnd = off + dur;
      }
      if (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd > minStart) {
        return Math.max(1, maxEnd - minStart);
      }
    }
    return Math.max(1, ...stages.map((s) => Math.max(1, Number(s.duration_days) || 1)));
  }
  return Math.max(1, Number(m.duration_days) || 1);
}

export interface ScheduledPackStage extends PackStageDraft {
  planned_start: string;
  planned_end: string;
  duration_days: number;
}

export interface ScheduledPackMilestone extends PackMilestoneDraft {
  planned_start: string;
  planned_end: string;
  effective_days: number;
  scheduled_stages: ScheduledPackStage[];
}

export function schedulePackMilestones(
  startIso: string,
  milestones: PackMilestoneDraft[]
): ScheduledPackMilestone[] {
  const hasExplicitDeps = milestones.some((m) => Array.isArray(m.parent_keys));
  const validKeys = new Set(milestones.map((m) => m.key));

  const scheduleOne = (m: PackMilestoneDraft, mStart: string): ScheduledPackMilestone => {
    const days = effectiveMilestoneDays(m);
    const mEnd = addDaysIso(mStart, days);
    const stages = m.stages || [];
    const scheduledStages: ScheduledPackStage[] = stages.map((s) => {
      const sd = Math.max(1, Number(s.duration_days) || 1);
      const offset =
        typeof s.start_offset_days === "number" && Number.isFinite(s.start_offset_days)
          ? Math.max(0, s.start_offset_days)
          : 0;
      const ss = addDaysIso(mStart, offset);
      const se = addDaysIso(ss, sd);
      return {
        ...s,
        duration_days: sd,
        start_offset_days: offset,
        planned_start: ss,
        planned_end: se,
      };
    });

    return {
      ...m,
      planned_start: mStart,
      planned_end: mEnd,
      effective_days: days,
      scheduled_stages: scheduledStages,
    };
  };

  if (!hasExplicitDeps) {
    let mCursor = 0;
    return milestones.map((m) => {
      const mStart = addDaysIso(startIso, mCursor);
      const out = scheduleOne(m, mStart);
      mCursor += out.effective_days;
      return out;
    });
  }

  const byKey = new Map(milestones.map((m) => [m.key, m]));
  const computed = new Map<string, ScheduledPackMilestone>();
  const visiting = new Set<string>();

  const resolve = (key: string): ScheduledPackMilestone => {
    const cached = computed.get(key);
    if (cached) return cached;
    const m = byKey.get(key)!;
    visiting.add(key);

    const validParents = (m.parent_keys || []).filter((pk) => pk !== key && validKeys.has(pk) && !visiting.has(pk));
    let mStart: string;
    if (validParents.length > 0) {
      let maxParentEnd = "";
      for (const pk of validParents) {
        const ps = resolve(pk);
        if (!maxParentEnd || ps.planned_end > maxParentEnd) {
          maxParentEnd = ps.planned_end;
        }
      }
      const gap = Math.max(0, Number(m.gap_days) || 0);
      mStart = addDaysIso(maxParentEnd || startIso, gap);
    } else {
      const offset = Math.max(0, Number(m.start_offset_days) || 0);
      mStart = addDaysIso(startIso, offset);
    }

    visiting.delete(key);
    const out = scheduleOne(m, mStart);
    computed.set(key, out);
    return out;
  };

  return milestones.map((m) => resolve(m.key));
}
