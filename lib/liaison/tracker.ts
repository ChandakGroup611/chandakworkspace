/**
 * Milestone step tracker: pure helpers that turn a milestone's stages into what the tracker shows
 * (state of each step, whose move it is, days used against days planned, plan against actual).
 * No data access here, so the server page and client components share it.
 */

export type StepKind = "done" | "skipped" | "late" | "waiting" | "approval" | "active" | "todo";

export interface TrackerStageInput {
  id: string;
  seq: number;
  name: string;
  status: string;
  is_milestone: boolean;
  planned_start: string | null;
  planned_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  owner_name: string | null;
  responsible_party: string | null;
  authority_name: string | null;
  approver_name: string | null;
  plan_status: string | null;
  depends_on_stage_ids: string[];
}

export interface TrackerStep {
  id: string;
  seq: number;
  name: string;
  kind: StepKind;
  /** The stage's own status, as saved from the status master. */
  status: string;
  /** Short state for the chip, e.g. "With MHADA · 2 days", "Done · on time". */
  state: string;
  isKey: boolean;
  isCurrent: boolean;
  /** Who acts now: "Closed", "Approver · name", authority name, or the owner. */
  ball: string;
  ballIsAuthority: boolean;
  /** When a waiting step went to the authority (YYYY-MM-DD), if known. */
  since: string | null;
  /** Days used and days planned; null when the step has no plan dates. */
  usedDays: number | null;
  planDays: number | null;
  /** Days late: past planned end (open) or finished after it (closed). */
  lateDays: number;
  waitsOn: number[];
}

export interface TrackerSummary {
  steps: TrackerStep[];
  total: number;
  done: number;
  currentIndex: number;
  /** Steps that should be finished by today under the plan. */
  shouldBeDone: number;
  keyTotal: number;
  keyDone: number;
  nextKey: TrackerStep | null;
  /** How many days the current step is past its plan; pushes the forecast. */
  slipDays: number;
  plannedEnd: string | null;
  forecastEnd: string | null;
}

const DAY = 86_400_000;
const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
/** Whole days from a to b (YYYY-MM-DD). */
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / DAY);
export const addDays = (d: string, n: number) => new Date(toUtc(d) + n * DAY).toISOString().slice(0, 10);

const isClosed = (s: { status: string }) => s.status === "Done" || s.status === "Skipped";

/**
 * Builds the tracker from stages in order. `waitingSince` maps a stage id to the date it went to
 * "Waiting on authority" (from the audit log), so the chip can say for how long.
 */
export function buildTracker(stages: TrackerStageInput[], today: string, waitingSince: Record<string, string> = {}): TrackerSummary {
  const bySeqId = new Map(stages.map((s) => [s.id, s.seq]));
  const currentIndex = stages.findIndex((s) => !isClosed(s));
  const steps: TrackerStep[] = stages.map((s, i) => {
    const closed = isClosed(s);
    const isCurrent = i === currentIndex;
    // The saved status (from the status master) decides; being inside the planned window does not start a stage (28 Dec 2026).
    const savedStatus = String(s.status || "");
    const notStarted = /^not started$/i.test(savedStatus);
    const started = closed || !!s.actual_start || !notStarted;
    const planDays = s.planned_start && s.planned_end ? Math.max(0, daysBetween(s.planned_start, s.planned_end)) : null;
    const from = s.actual_start || s.planned_start;
    const to = closed ? s.actual_end || s.planned_end : today;
    const usedDays = started && from && to ? Math.max(0, daysBetween(from, to)) : started ? null : 0;
    const lateDays = s.planned_end
      ? closed
        ? s.actual_end
          ? Math.max(0, daysBetween(s.planned_end, s.actual_end))
          : 0
        : Math.max(0, daysBetween(s.planned_end, today))
      : 0;
    const waitsOn = s.depends_on_stage_ids.map((id) => bySeqId.get(id)).filter((n): n is number => typeof n === "number" && !isClosed(stages.find((x) => x.seq === n) || { status: "Done" }));
    const owner = s.owner_name || s.responsible_party || "Owner not set";
    let kind: StepKind;
    let state: string;
    let ball = owner;
    let ballIsAuthority = false;
    const since = s.status === "Waiting on authority" ? waitingSince[s.id] || null : null;
    if (s.status === "Skipped") {
      kind = "skipped";
      state = "Skipped";
      ball = "Closed";
    } else if (s.status === "Done") {
      kind = "done";
      state = lateDays ? `Done · ${lateDays} day${lateDays === 1 ? "" : "s"} late` : "Done · on time";
      ball = "Closed";
    } else if (s.plan_status === "Pending") {
      kind = "approval";
      state = "Needs approval";
      ball = `Approver · ${s.approver_name || "not set"}`;
    } else if (s.status === "Waiting on authority") {
      kind = "waiting";
      const n = since ? Math.max(0, daysBetween(since, today)) : null;
      const who = s.authority_name || "authority";
      state = n === null ? `With ${who}` : n === 0 ? `With ${who} · since today` : `With ${who} · ${n} day${n === 1 ? "" : "s"}`;
      ball = who;
      ballIsAuthority = true;
    } else if (isCurrent && lateDays > 0) {
      kind = "late";
      state = `${lateDays} day${lateDays === 1 ? "" : "s"} late`;
    } else if (/^in progress$/i.test(savedStatus)) {
      kind = "active";
      state = "In progress";
    } else if (waitsOn.length) {
      kind = "todo";
      state = `Waits on ${waitsOn.join(", ")}`;
    } else {
      kind = "todo";
      state = savedStatus || "Not Started";
    }
    // A waiting or approval step can also be past its plan: say so in the chip.
    if ((kind === "waiting" || kind === "approval") && isCurrent && lateDays > 0) state += ` · ${lateDays}d late`;
    return { id: s.id, seq: s.seq, name: s.name, kind, status: savedStatus || "Not Started", state, isKey: s.is_milestone, isCurrent, ball, ballIsAuthority, since, usedDays, planDays, lateDays, waitsOn };
  });

  const done = stages.filter(isClosed).length;
  const shouldBeDone = stages.filter((s) => s.planned_end && s.planned_end < today).length;
  const keys = steps.filter((s) => s.isKey);
  const ends = stages.map((s) => s.planned_end).filter((d): d is string => !!d).sort();
  const plannedEnd = ends.length ? ends[ends.length - 1] : null;
  const slipDays = currentIndex >= 0 ? steps[currentIndex].lateDays : 0;
  return {
    steps,
    total: stages.length,
    done,
    currentIndex,
    shouldBeDone,
    keyTotal: keys.length,
    keyDone: keys.filter((s) => s.kind === "done" || s.kind === "skipped").length,
    nextKey: keys.find((s) => s.kind !== "done" && s.kind !== "skipped") || null,
    slipDays,
    plannedEnd,
    forecastEnd: plannedEnd ? addDays(plannedEnd, slipDays) : null,
  };
}
