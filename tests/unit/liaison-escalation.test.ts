import test from "node:test";
import assert from "node:assert/strict";
import { canReadEscalation, escalationLink, escalationMarks, escalationRights, escalatedLabel } from "../../lib/liaison/escalation-rules";

const open = { raised_by: "asker", assigned_to: "boss", status: "Open" as const };

test("the manager asked replies and resolves; the person who asked replies and withdraws", () => {
  assert.deepEqual(escalationRights(open, "boss", false), { can_reply: true, can_resolve: true, can_withdraw: false });
  assert.deepEqual(escalationRights(open, "asker", false), { can_reply: true, can_resolve: false, can_withdraw: true });
  assert.deepEqual(escalationRights(open, "other", false), { can_reply: false, can_resolve: false, can_withdraw: false });
});

test("a Liaison manager answers for others but never resolves their own", () => {
  assert.equal(escalationRights(open, "admin", true).can_resolve, true);
  assert.equal(escalationRights(open, "asker", true).can_resolve, false);
});

test("nothing can be done once it is resolved or withdrawn", () => {
  for (const status of ["Resolved", "Withdrawn"] as const) {
    assert.deepEqual(escalationRights({ ...open, status }, "boss", true), { can_reply: false, can_resolve: false, can_withdraw: false });
  }
});

test("only people on it, the line's owners and Liaison managers read the text", () => {
  assert.equal(canReadEscalation(open, ["owner", null], "owner", false), true);
  assert.equal(canReadEscalation(open, ["owner", null], "other", false), false);
  assert.equal(canReadEscalation(open, [], "other", true), true);
});

test("marks go on the stage when a stage is escalated, else on the milestone", () => {
  const marks = escalationMarks([
    { case_id: "c", stage_id: null, level: "L2" },
    { case_id: "c", stage_id: null, level: "L1" },
    { case_id: "c", stage_id: "s", level: "L1" },
  ]);
  assert.deepEqual(marks, { c: ["L1", "L2"], s: ["L1"] });
  assert.equal(escalatedLabel(marks.c), "Escalated to L1 and L2");
  assert.equal(escalationLink("a&b"), "/liaison/timeline?escalate=a%26b");
});
