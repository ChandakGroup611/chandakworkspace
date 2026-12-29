/**
 * What a person is working on, for the Org structure page: the milestones they own, and the stages
 * they own (a stage without an owner belongs to its milestone's owner). Dates are yyyy-mm-dd.
 */
import { isClosedMilestoneStatus, isClosedStageStatus } from "./schedule-batch";

export interface WorkStage {
  id: string;
  name: string;
  status: string;
  start: string | null;
  end: string | null;
  ownerId: string | null;
}

export interface WorkMilestone {
  id: string;
  no: string;
  title: string;
  project: string;
  status: string;
  ownerId: string | null;
  start: string | null;
  end: string | null;
  closedOn: string | null;
  stages: WorkStage[];
}

export type MilestoneState = "late" | "current" | "upcoming" | "closed";

/** `done`: names in the status master's Done category, in lower case. */
export function milestoneState(m: Pick<WorkMilestone, "status" | "start" | "end">, today: string, done: ReadonlySet<string>): MilestoneState {
  if (isClosedMilestoneStatus(m.status) || done.has(m.status.trim().toLowerCase())) return "closed";
  if (m.end && m.end < today) return "late";
  return m.start && m.start > today ? "upcoming" : "current";
}

export const isStageDone = (status: string, done: ReadonlySet<string>) => isClosedStageStatus(status) || done.has(status.trim().toLowerCase());
export const stageOwner = (s: WorkStage, m: WorkMilestone) => s.ownerId || m.ownerId;

export interface WorkCount {
  /** Open milestones the person owns. */
  milestones: number;
  /** Open stages the person owns, in open milestones. */
  stages: number;
  /** How many of those are past their end date. */
  late: number;
  current: { name: string; milestone: string } | null;
}

/** Everyone's open work in one pass. Each milestone and stage counts for one person only. */
export function countWork(milestones: WorkMilestone[], today: string, done: ReadonlySet<string>): Map<string, WorkCount> {
  const out = new Map<string, WorkCount & { due: string }>();
  const of = (id: string) => {
    let w = out.get(id);
    if (!w) out.set(id, (w = { milestones: 0, stages: 0, late: 0, current: null, due: "9999" }));
    return w;
  };
  const first = (w: WorkCount & { due: string }, due: string | null, name: string, milestone: string) => {
    if (w.current && (due || "9999") >= w.due) return;
    w.current = { name, milestone };
    w.due = due || "9999";
  };
  for (const m of milestones) {
    const state = milestoneState(m, today, done);
    if (state === "closed") continue;
    if (m.ownerId) {
      const w = of(m.ownerId);
      w.milestones += 1;
      if (state === "late") w.late += 1;
      first(w, m.end, m.title, m.project);
    }
    for (const s of m.stages) {
      const owner = stageOwner(s, m);
      if (!owner || isStageDone(s.status, done)) continue;
      const w = of(owner);
      w.stages += 1;
      if (s.end && s.end < today) w.late += 1;
      first(w, s.end, s.name, m.title);
    }
  }
  return new Map(Array.from(out, ([id, { due: _due, ...w }]) => [id, w]));
}

/** The milestones a person owns or has a stage in, each with only their own stages. First due first; closed ones newest first. */
export function workOf(personId: string, milestones: WorkMilestone[], today: string, done: ReadonlySet<string>): (WorkMilestone & { state: MilestoneState })[] {
  return milestones
    .map((m) => ({ ...m, stages: m.stages.filter((s) => stageOwner(s, m) === personId), state: milestoneState(m, today, done) }))
    .filter((m) => m.ownerId === personId || m.stages.length)
    .sort((a, b) =>
      a.state === "closed" && b.state === "closed"
        ? (b.closedOn || b.end || "").localeCompare(a.closedOn || a.end || "")
        : Number(a.state === "closed") - Number(b.state === "closed") || (a.end || "9999").localeCompare(b.end || "9999") || a.title.localeCompare(b.title)
    );
}
