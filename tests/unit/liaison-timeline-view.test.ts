import test from "node:test";
import assert from "node:assert/strict";
import { extensionOf, finishedNote, inPeriod, periodFromParam, periodLabel, periodRange, periodToParam, shiftPeriod, timelineProjects, type Period } from "../../lib/liaison/timeline-view";

const today = "2026-12-29";
const dec: Period = { kind: "month", day: today };

test("month and week periods, and the steps before and after them", () => {
  assert.deepEqual(periodRange(dec), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(periodRange({ kind: "month", day: "2028-02-10" }), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(periodRange({ kind: "week", day: today }), { from: "2026-12-28", to: "2027-01-03" });
  assert.deepEqual(periodRange({ kind: "week", day: "2027-01-03" }), { from: "2026-12-28", to: "2027-01-03" });
  assert.equal(periodLabel(shiftPeriod(dec, 1)), "Jan 2027");
  assert.equal(periodLabel(shiftPeriod(shiftPeriod(dec, 1), -1)), "Dec 2026");
  assert.deepEqual(periodRange(shiftPeriod({ kind: "week", day: today }, -1)), { from: "2026-12-21", to: "2026-12-27" });
});

test("the period survives the address, and a broken one falls back to this month", () => {
  for (const p of [dec, { kind: "month", day: "2027-03-01" }, { kind: "week", day: "2026-12-28" }, { kind: "all", day: today }] as Period[]) {
    assert.deepEqual(periodRange(periodFromParam(periodToParam(p, today), today)), periodRange(p));
  }
  assert.equal(periodToParam(dec, today), "");
  for (const bad of ["2026-13", "w2026-02-31", "x", ""]) assert.deepEqual(periodFromParam(bad, today), dec);
});

test("late open work stays in this month; finished and future work does not", () => {
  const line = (start: string, end: string, closed = false, completedOn: string | null = null) => ({ start, end, closed, completedOn });
  assert.equal(inPeriod(line("2026-09-01", "2026-10-01"), dec, today), true);
  assert.equal(inPeriod(line("2026-09-01", "2026-10-01"), shiftPeriod(dec, 1), today), false);
  assert.equal(inPeriod(line("2026-09-01", "2026-10-01", true), dec, today), false);
  assert.equal(inPeriod(line("2026-09-01", "2026-10-01", true, "2026-12-05"), dec, today), true);
  assert.equal(inPeriod(line("2027-01-01", "2027-02-01"), dec, today), false);
  assert.equal(inPeriod(line("2026-12-31", "2027-02-01"), dec, today), true);
  assert.equal(inPeriod({ start: null, end: null, closed: false }, dec, today), true);
});

test("a project closes with its last milestone; one without milestones stays open", () => {
  const list = timelineProjects([{ id: "c", name: "C" }, { id: "b", name: "B" }, { id: "a", name: "A" }], [{ project_id: "a", closed: true }, { project_id: "b", closed: true }, { project_id: "b", closed: false }]);
  assert.deepEqual(list.map((p) => [p.name, p.closed]), [["A", true], ["B", false], ["C", false]]);
});

test("extended days come from the two dates, and only for a line that was extended", () => {
  assert.deepEqual(extensionOf({ original: "2026-12-10", end: "2026-12-22", days: 5 }), { originalEnd: "2026-12-10", days: 12 });
  assert.deepEqual(extensionOf({ original: null, end: "2026-12-22", days: 12 }), { originalEnd: "2026-12-10", days: 12 });
  assert.equal(extensionOf({ original: "2026-12-10", end: "2026-12-22", days: 0 }), null);
  assert.equal(extensionOf({ original: "2026-12-10", end: "2026-12-10", days: 3 }), null);
});

test("a finished line says when, and never makes a date up", () => {
  assert.equal(finishedNote("Done", "2026-12-05"), "Completed on 05 Dec 2026");
  assert.equal(finishedNote("Done", null), "Completed");
  assert.equal(finishedNote("Skipped", "2026-12-05"), "Skipped");
});
