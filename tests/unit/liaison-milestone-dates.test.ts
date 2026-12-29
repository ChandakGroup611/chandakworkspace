import test from "node:test";
import assert from "node:assert/strict";
import { computeCascadeChain, datesAfterParents, diffIsoDays, planMilestoneDateChange, type BatchMilestoneItem } from "../../lib/liaison/schedule-batch";

const item = (id: string, start: string, end: string, parents: string[] = [], extra: Partial<BatchMilestoneItem> = {}): BatchMilestoneItem => ({
  id, case_no: id, title: `Sample ${id}`, status: "Open", owner_id: null, owner_name: "", dep_id: null,
  parent_case_id: parents[0] || null, parent_case_ids: parents,
  base_start: start, base_end: end, base_days: diffIsoDays(start, end), base_owner_id: null, base_owner_name: "",
  days: diffIsoDays(start, end), start, end, closed: false, added: false, removed: false, reordered: false, activity_count: 0, stages: [], ...extra,
});
const stage = (id: string, start: string, end: string, closed = false) => ({ id, seq: 1, name: id, status: closed ? "Done" : "Not started", planned_start: start, planned_end: end, days: diffIsoDays(start, end), closed });

// The case on the owner's screenshots: P16 ends 28 Apr 2028, P18 ends 11 Feb 2028, C follows P16.
const items = [
  item("P18", "2028-01-12", "2028-02-11"),
  item("P15", "2028-01-13", "2028-02-27"),
  item("P16", "2028-02-28", "2028-04-28", ["P15"]),
  item("C", "2028-04-29", "2028-05-29", ["P16"], { stages: [stage("s1", "2028-04-29", "2028-05-09", true), stage("s2", "2028-05-10", "2028-05-29")] }),
  item("Sibling", "2028-04-29", "2028-05-19", ["P16"]),
  item("Child", "2028-05-30", "2028-06-29", ["C"]),
  item("Next", "2028-06-30", "2028-07-30"),
];
const dates = (list: BatchMilestoneItem[]) => Object.fromEntries(list.map((x) => [x.id, `${x.start} ${x.end}`]));
const plan = (list: BatchMilestoneItem[], caseId: string, start: string, end: string, parentIds: string[]) => {
  const res = planMilestoneDateChange(list, { caseId, start, end, parentIds }, "2028-01-12");
  assert.ok(res.ok, res.ok ? "" : res.error);
  return res;
};

test("an earlier parent brings the milestone, its open stages and its sub-milestones forward", () => {
  const next = datesAfterParents("2028-02-11", 30);
  assert.deepEqual(next, { start: "2028-02-12", end: "2028-03-13" });
  const res = plan(items, "C", next.start, next.end, ["P18"]);
  assert.deepEqual(dates(res.moved), { C: "2028-02-12 2028-03-13", Child: "2028-03-14 2028-04-13", Next: "2028-04-14 2028-05-14" });
  assert.equal(res.moved[0].id, "C");
  assert.equal(res.moved[0].parents_changed, true);
  assert.deepEqual(res.moved[0].stages.map((s) => s.planned_start), ["2028-04-29", "2028-02-23"]); // done stage stays
});

test("a later parent that sits below the milestone does not get pushed by it", () => {
  const list = [item("A", "2028-01-01", "2028-01-31"), item("C", "2028-02-01", "2028-02-11", ["A"]), item("Child", "2028-02-15", "2028-02-20", ["C"]), item("P", "2028-02-12", "2028-04-28", ["A"]), item("Q", "2028-02-12", "2028-06-01", ["A"])];
  const res = plan(list, "C", "2028-04-29", "2028-05-09", ["P"]);
  assert.deepEqual(dates(res.moved), { C: "2028-04-29 2028-05-09", Child: "2028-05-13 2028-05-18" });
});

test("a parent without parents that came right after the milestone keeps its dates", () => {
  const list = [item("C", "2028-01-01", "2028-01-31"), item("P", "2028-02-01", "2028-03-01")];
  assert.deepEqual(dates(plan(list, "C", "2028-03-02", "2028-04-01", ["P"]).moved), { C: "2028-03-02 2028-04-01" });
});

test("more days, same parents: later milestones move by those days, siblings and closed ones stay", () => {
  const list = items.map((x) => (x.id === "Next" ? { ...x, status: "Closed", closed: true } : x));
  const res = plan(list, "C", "2028-04-29", "2028-06-03", ["P16"]);
  assert.deepEqual(dates(res.moved), { C: "2028-04-29 2028-06-03", Child: "2028-06-04 2028-07-04" });
  assert.equal(res.moved[0].parents_changed, false);
});

test("with two parents, only a move of the later end counts", () => {
  const list = [item("A", "2028-01-01", "2028-01-31"), item("B", "2028-01-01", "2028-03-31"), item("K", "2028-04-01", "2028-04-30", ["A", "B"])];
  assert.deepEqual(dates(plan(list, "A", "2028-01-01", "2028-02-20", []).moved), { A: "2028-01-01 2028-02-20" });
  assert.deepEqual(dates(plan(list, "A", "2028-01-01", "2028-04-10", []).moved), { A: "2028-01-01 2028-04-10", K: "2028-04-11 2028-05-10" });
});

test("the approver's recalculation gives the same dates, and other days move the followers", () => {
  const res = plan(items, "C", "2028-02-12", "2028-03-13", ["P18"]);
  const again = computeCascadeChain(computeCascadeChain(res.items, "2028-01-12").chain, "2028-01-12").chain;
  assert.deepEqual(dates(again), { ...dates(items), ...dates(res.moved) });
  const adjusted = computeCascadeChain(res.items, "2028-01-12", { caseId: "C", days: 40 }).chain;
  assert.equal(adjusted.find((x) => x.id === "Child")!.start, "2028-03-24");
});

test("dates before the parent ends, loops, and closed milestones are refused", () => {
  const bad = (caseId: string, start: string, end: string, parentIds: string[], list = items) => {
    const res = planMilestoneDateChange(list, { caseId, start, end, parentIds }, "2028-01-12");
    return res.ok ? "" : res.error;
  };
  assert.match(bad("C", "2028-02-10", "2028-03-13", ["P18"]), /on or after 11 Feb 2028/);
  assert.match(bad("C", "2028-07-01", "2028-07-31", ["Child"]), /circular/);
  assert.match(bad("C", "2028-07-01", "2028-06-30", []), /before the start/);
  assert.match(bad("C", "2028-07-01", "2028-07-31", ["gone"]), /not found/);
  assert.match(bad("C", "2028-07-01", "2028-07-31", [], items.map((x) => ({ ...x, closed: true }))), /closed/);
});
