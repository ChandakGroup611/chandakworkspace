import assert from "node:assert/strict";
import test from "node:test";
import { buildTracker, type TrackerStageInput } from "../../lib/liaison/tracker";
import { stageStepColors, statusBadgeStyle, statusFill } from "../../components/liaison/statusColors";

const stage = (seq: number, status: string, end: string): TrackerStageInput => ({
  id: String(seq), seq, name: `Stage ${seq}`, status, is_milestone: false, planned_start: "2026-12-01", planned_end: end, actual_start: null, actual_end: null,
  owner_name: null, responsible_party: null, authority_name: null, approver_name: null, plan_status: null, depends_on_stage_ids: [],
});

test("a stage keeps its own status from the master, late or not", () => {
  const { steps } = buildTracker([stage(1, "Done", "2026-12-05"), stage(2, "Under Review", "2026-12-10"), stage(3, "Not Started", "2027-01-10")], "2026-12-30");
  assert.deepEqual(steps.map((s) => [s.kind, s.status]), [["done", "Done"], ["late", "Under Review"], ["todo", "Not Started"]]);
});

test("stage colours come from the status master; late only adds a red outline", () => {
  assert.equal(stageStepColors("todo", "Under Review").fill, statusFill("Under Review"));
  const late = stageStepColors("late", "Under Review").badge;
  assert.equal(late.backgroundColor, statusBadgeStyle("Under Review").backgroundColor);
  assert.equal(late.borderColor, "var(--status-behind)");
});
