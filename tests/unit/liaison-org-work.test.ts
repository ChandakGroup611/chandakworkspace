import test from "node:test";
import assert from "node:assert/strict";
import { countWork, milestoneState, workOf, type WorkMilestone } from "../../lib/liaison/org-work";

const today = "2026-12-29";
const done = new Set(["signed off"]);
const stage = (id: string, ownerId: string | null, end: string | null, status = "In progress") => ({ id, name: `Stage ${id}`, status, start: null, end, ownerId });
const milestone = (id: string, ownerId: string | null, start: string | null, end: string | null, status = "Open", stages: WorkMilestone["stages"] = []): WorkMilestone => ({ id, no: id, title: `Milestone ${id}`, project: "Sample", status, ownerId, start, end, closedOn: null, stages });

const all = [
  milestone("late", "a", "2026-10-01", "2026-12-20", "Open", [stage("1", null, "2026-12-10"), stage("2", "b", "2027-01-10"), stage("3", "b", "2026-12-01", "Done")]),
  milestone("next", "a", "2027-02-01", "2027-03-01"),
  milestone("shut", "a", "2026-09-01", "2026-10-01", "Signed off", [stage("4", "b", "2026-09-20")]),
];

test("a milestone is late, current, upcoming or closed", () => {
  assert.deepEqual(all.map((m) => milestoneState(m, today, done)), ["late", "upcoming", "closed"]);
  assert.equal(milestoneState(milestone("x", "a", "2026-12-01", today), today, done), "current");
  assert.equal(milestoneState(milestone("x", "a", null, null), today, done), "current");
});

test("open work counts each milestone and stage for one owner, and nothing in a closed milestone", () => {
  const work = countWork(all, today, done);
  assert.deepEqual(work.get("a"), { milestones: 2, stages: 1, late: 2, current: { name: "Stage 1", milestone: "Milestone late" } });
  assert.deepEqual(work.get("b"), { milestones: 0, stages: 1, late: 0, current: { name: "Stage 2", milestone: "Milestone late" } });
});

test("a person's milestones include those where only a stage is theirs", () => {
  const rows = workOf("b", all, today, done);
  assert.deepEqual(rows.map((m) => [m.id, m.stages.map((s) => s.id).join()]), [["late", "2,3"], ["shut", "4"]]);
  assert.deepEqual(workOf("a", all, today, done).map((m) => m.id), ["late", "next", "shut"]);
});
