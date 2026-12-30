import test from "node:test";
import assert from "node:assert/strict";
import { getMilestoneApprovalBadge, isMilestoneBehindPlan, isMilestoneOpen } from "../../lib/liaison/milestone-metrics";

const label = (row: Partial<Parameters<typeof getMilestoneApprovalBadge>[0]>) =>
  getMilestoneApprovalBadge({ status: "Not Started", ...row })?.label ?? null;

test("a milestone with no waiting change shows no approval badge", () => {
  assert.equal(label({}), null);
  assert.equal(label({ change_approval_level: null }), null);
});

test("a waiting change shows the approval step", () => {
  assert.equal(label({ change_approval_level: 1 }), "Waiting for L1 approval");
  assert.equal(label({ change_approval_level: 2 }), "Waiting for L2 approval");
});

test("a finished milestone shows only its status", () => {
  assert.equal(label({ status: "Done", change_approval_level: 1 }), null);
});

test("a milestone counts without approval", () => {
  for (const approval_status of ["DRAFT", "PENDING", "APPROVED", null]) {
    const row = { status: "Not Started", approval_status, end_date: "2026-05-19" };
    assert.equal(isMilestoneOpen(row), true);
    assert.equal(isMilestoneBehindPlan(row, "2026-12-30"), true);
    assert.equal(isMilestoneBehindPlan({ ...row, status: "Done" }, "2026-12-30"), false);
  }
});
