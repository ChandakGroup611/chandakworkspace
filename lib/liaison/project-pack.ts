export const PROJECT_PACK_PREFIX = "PROJECT_PACK_V1::";

export interface PackStageDraft {
  key: string;
  name: string;
  responsible_party: string;
  authority_id: string | null;
  owner_id: string | null;
  owner_name?: string | null;
  duration_days: number;
  needs_approval?: boolean;
  approver_id?: string | null;
}

export interface PackMilestoneDraft {
  key: string;
  title: string;
  liaison_type_id: string | null;
  priority: string;
  owner_id: string | null;
  default_owner_id: string | null;
  duration_days: number;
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

export function effectiveMilestoneDays(m: Pick<PackMilestoneDraft, "duration_days" | "stages">): number {
  if (m.stages && m.stages.length > 0) {
    return m.stages.reduce((acc, s) => acc + Math.max(1, Number(s.duration_days) || 1), 0);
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
  let mCursor = 0;
  return milestones.map((m) => {
    const days = effectiveMilestoneDays(m);
    const mStart = addDaysIso(startIso, mCursor);
    const mEnd = addDaysIso(mStart, days - 1);
    mCursor += days;

    let sCursor = 0;
    const scheduledStages: ScheduledPackStage[] = (m.stages || []).map((s) => {
      const sd = Math.max(1, Number(s.duration_days) || 1);
      const ss = addDaysIso(mStart, sCursor);
      const se = addDaysIso(ss, sd - 1);
      sCursor += sd;
      return {
        ...s,
        duration_days: sd,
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
  });
}
