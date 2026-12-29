import test from "node:test";
import assert from "node:assert/strict";
import { computeCascadeChain, datesAfterParents, datesForNewParents, diffIsoDays, earliestStart, parentRuleError, planMilestoneDateChange, startForNewParents, type BatchMilestoneItem } from "../../lib/liaison/schedule-batch";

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
  assert.deepEqual(dates(res.moved), { C: "2028-02-12 2028-03-13", Child: "2028-03-14 2028-04-13" }); // Next has no parent, so it stays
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
  assert.match(bad("C", "2028-02-10", "2028-03-13", ["P18"]), /on or after 12 Feb 2028/);
  assert.match(bad("C", "2028-07-01", "2028-07-31", ["Child"]), /circular/);
  assert.match(bad("C", "2028-07-01", "2028-06-30", []), /before the start/);
  assert.match(bad("C", "2028-07-01", "2028-07-31", ["gone"]), /not found/);
  assert.match(bad("C", "2028-07-01", "2028-07-31", [], items.map((x) => ({ ...x, closed: true }))), /closed/);
});

test("removing a parent: only another latest end moves the start, and no parents means no change", () => {
  const saved = { savedStart: "2028-04-10", savedParentEnd: "2028-03-31", days: 30 };
  assert.deepEqual(datesForNewParents({ ...saved, nextParentEnd: "2028-03-31" }), { start: "2028-04-10", end: "2028-05-10" });
  assert.deepEqual(datesForNewParents({ ...saved, nextParentEnd: "2028-01-31" }), { start: "2028-02-01", end: "2028-03-02" });
  assert.deepEqual(datesForNewParents({ ...saved, nextParentEnd: null }), { start: "2028-04-10", end: "2028-05-10" });
});

test("a new milestone's start follows the ticked parents both ways, but keeps a later date typed by hand", () => {
  const v = { startWithoutParents: "2028-01-01" };
  assert.equal(startForNewParents({ ...v, start: "2028-01-01", previousMin: null, nextMin: "2028-04-01" }), "2028-04-01");
  assert.equal(startForNewParents({ ...v, start: "2028-04-01", previousMin: "2028-04-01", nextMin: "2028-02-01" }), "2028-02-01");
  assert.equal(startForNewParents({ ...v, start: "2028-04-01", previousMin: "2028-04-01", nextMin: null }), "2028-01-01");
  assert.equal(startForNewParents({ ...v, start: "2028-05-15", previousMin: "2028-04-01", nextMin: "2028-02-01" }), "2028-05-15");
});

test("the earliest start is the day after the parent ends; a start saved on that very day may stay", () => {
  assert.equal(earliestStart("2028-02-29"), "2028-03-01");
  assert.equal(earliestStart("2028-02-29", "2028-02-29"), "2028-02-29");
  const list = [item("A", "2028-01-01", "2028-01-31"), item("K", "2028-01-31", "2028-02-20", ["A"])];
  assert.deepEqual(dates(plan(list, "K", "2028-01-31", "2028-02-25", ["A"]).moved), { K: "2028-01-31 2028-02-25" });
  assert.deepEqual(dates(plan(list, "A", "2028-01-01", "2028-02-10", []).moved), { A: "2028-01-01 2028-02-10", K: "2028-02-11 2028-03-02" });
});

test("linked schedule: more days move only sub-milestones, wherever they are in the list", () => {
  const list = [item("Child", "2028-02-01", "2028-02-20", ["A"]), item("A", "2028-01-01", "2028-01-31"), item("B", "2028-01-01", "2028-01-31"), item("C", "2028-03-15", "2028-03-31")];
  const same = computeCascadeChain(list, "2028-01-01");
  assert.equal(same.openImpactedCount, 0);
  assert.deepEqual(dates(same.chain), dates(list));
  const more = (id: string) => computeCascadeChain(list.map((x) => (x.id === id ? { ...x, days: x.days + 10 } : x)), "2028-01-01").chain;
  assert.deepEqual(dates(more("B")), { ...dates(list), B: "2028-01-01 2028-02-10" });
  assert.deepEqual(dates(more("A")), { ...dates(list), A: "2028-01-01 2028-02-10", Child: "2028-02-11 2028-03-01" });
  assert.deepEqual(more("A").map((x) => x.id), list.map((x) => x.id));
});

test("linked schedule: a line moved or added by hand starts after the one above it, and after its parents", () => {
  const list = [item("A", "2028-01-01", "2028-01-31"), item("P", "2028-01-01", "2028-05-31"), item("M", "2028-06-10", "2028-06-20", ["P"], { reordered: true }), item("N", "2028-02-01", "2028-02-10", [], { added: true, base_start: null, base_end: null })];
  assert.deepEqual(dates(computeCascadeChain(list, "2028-01-01").chain), { ...dates(list.slice(0, 2)), M: "2028-06-01 2028-06-11", N: "2028-06-12 2028-06-21" });
});

test("the parent rule names the milestone that breaks it, and leaves old untouched dates alone", () => {
  const old = [item("A", "2028-01-01", "2028-01-31"), item("K", "2028-01-20", "2028-02-20", ["A"])];
  assert.equal(parentRuleError(computeCascadeChain(old, "2028-01-01").chain), null);
  const early = old.map((x) => (x.id === "K" ? { ...x, start: "2028-01-25", manual_start: true } : x));
  assert.match(parentRuleError(computeCascadeChain(early, "2028-01-01").chain) || "", /K can start on 01 Feb 2028/);
});

test("linked schedule: a milestone with the status Done keeps its dates, like a closed one", () => {
  const list = [item("A", "2028-01-01", "2028-01-31"), item("K", "2028-02-01", "2028-02-20", ["A"], { status: "Done" }), item("L", "2028-02-21", "2028-02-29", ["K"])];
  const res = computeCascadeChain(list.map((x) => (x.id === "A" ? { ...x, days: x.days + 10 } : x)), "2028-01-01");
  assert.equal(res.closedCount, 1);
  assert.deepEqual(dates(res.chain), { ...dates(list), A: "2028-01-01 2028-02-10" });
});
