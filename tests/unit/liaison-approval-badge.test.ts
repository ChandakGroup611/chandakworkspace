import test from "node:test";
import assert from "node:assert/strict";
import { getMilestoneApprovalBadge } from "../../lib/liaison/milestone-metrics";

const label = (row: Partial<Parameters<typeof getMilestoneApprovalBadge>[0]>) =>
  getMilestoneApprovalBadge({ status: "Not Started", ...row })?.label ?? null;

test("a milestone not sent for approval shows no approval badge", () => {
  assert.equal(label({ approval_status: "DRAFT" }), null);
  assert.equal(label({ approval_status: null }), null);
});

test("the approval badge follows the approval step", () => {
  assert.equal(label({ approval_status: "PENDING", approval_level: 1 }), "Waiting for L1 approval");
  assert.equal(label({ approval_status: "PENDING", approval_level: 2 }), "Waiting for L2 approval");
  assert.equal(label({ approval_status: "APPROVED" }), "Approved");
  assert.equal(label({ approval_status: "DRAFT", approval_sent_back: true }), "Sent back");
});

test("a finished milestone shows only its status", () => {
  assert.equal(label({ status: "Done", approval_status: "DRAFT" }), null);
  assert.equal(label({ status: "Done", approval_status: "APPROVED" }), null);
});
