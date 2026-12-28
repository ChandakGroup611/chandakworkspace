#!/usr/bin/env node
/** Liaison L1 and L2: who approves, who stands in, and which steps the day limits need. */
import assert from "node:assert/strict";

const { pickApprovalLevels, mergeSameApprover, stepsForTier } = await import("../../lib/liaison/approval-levels.ts");
const { resolveLiaisonExtensionGovernance } = await import("../../lib/liaison/schedule-rules.ts");

const pick = (chain, over = {}) => {
  const { l1, l2 } = pickApprovalLevels({
    requesterId: "me",
    chain: { l1Id: null, l2Id: null, l3Id: null, ...chain },
    canApprove: new Set(["me", "a", "b", "c", "mgr", "boss"]),
    managers: [],
    management: ["boss"],
    ...over,
  });
  return [l1.id, l1.standIn, l2.id, l2.standIn];
};
assert.deepEqual(pick({ l1Id: "a", l2Id: "b" }), ["a", false, "b", false]);
assert.deepEqual(pick({ l1Id: "a", l3Id: "c" }), ["a", false, "c", true]);
assert.deepEqual(pick({ l1Id: "a" }), ["a", false, "boss", true]);
assert.deepEqual(pick({}), ["boss", true, "boss", true]);
assert.deepEqual(pick({}, { managers: ["mgr"] }), ["mgr", true, "boss", true]);
assert.deepEqual(pick({ l1Id: "no-access", l2Id: "b" }), ["boss", true, "b", false]);
assert.deepEqual(pick({ l1Id: "me", l2Id: "me" }), ["boss", true, "boss", true], "nobody approves their own request");
assert.deepEqual(pick({}, { management: ["me"] }), [null, true, null, true], "nobody else to ask");

const step = (seq, approver_type, approver_id) => ({ seq, approver_type, approver_id, step_label: `S${seq}` });
const two = [step(1, "LIAISON_MANAGER", "a"), step(2, "LIAISON_MANAGEMENT", "a")];
assert.deepEqual(mergeSameApprover(two), [{ seq: 1, approver_type: "LIAISON_MANAGEMENT", approver_id: "a", step_label: "S1 + S2" }]);
assert.equal(mergeSameApprover([step(1, "LIAISON_MANAGER", null), step(2, "LIAISON_MANAGEMENT", null)]).length, 2);
assert.deepEqual(stepsForTier(two, "MANAGER").map((s) => s.seq), [1]);
assert.equal(stepsForTier(two, "MANAGEMENT").length, 2);
assert.equal(stepsForTier([two[1]], "MANAGER").length, 1, "a Management-only workflow still needs an approver");

for (const [days, tier, asks] of [[2, "SELF", false], [3, "MANAGER", true], [10, "MANAGER", true], [11, "MANAGEMENT", true]]) {
  const g = resolveLiaisonExtensionGovernance(days, undefined, true);
  assert.deepEqual([g.tier, g.requiresWorkflow], [tier, asks], `${days} days`);
}

console.log("PASS: Liaison L1 and L2 approvals");
