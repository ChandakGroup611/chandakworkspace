import test from "node:test";
import assert from "node:assert/strict";
import { ROLE_MESSAGES, canChangeRoleOf, whyRoleNotGiven, type RoleInfo } from "../../lib/users/role-rules";

const person = { id: "p", manager_id: "l1", level2_manager_id: "l2" };
const as = (id: string, isSuperAdmin = false) => ({ id, isSuperAdmin });
const role = (id: string, code: string, ...permissions: string[]): RoleInfo => ({ id, code, permissions });

test("only the Super Admin, L1 and L2 can change a role", () => {
  assert.ok(canChangeRoleOf(as("x", true), person));
  assert.ok(canChangeRoleOf(as("l1"), person));
  assert.ok(canChangeRoleOf(as("l2"), person));
  assert.ok(!canChangeRoleOf(as("other"), person));
  assert.ok(!canChangeRoleOf(as(""), { id: "p", manager_id: "", level2_manager_id: null }));
});

test("nobody changes their own role, even as their own manager", () => {
  assert.ok(!canChangeRoleOf(as("p"), person));
  assert.ok(!canChangeRoleOf(as("p"), { id: "p", manager_id: "p", level2_manager_id: "p" }));
});

test("an L1 or L2 can't give more access than their own", () => {
  const own = [role("lead", "LEAD", "A", "B")];
  assert.equal(whyRoleNotGiven(as("l1"), role("small", "SMALL", "A"), own), null);
  assert.equal(whyRoleNotGiven(as("l1"), own[0], own), null);
  assert.equal(whyRoleNotGiven(as("l1"), role("std", "ROLE_AGENT", "Z"), own), null);
  assert.equal(whyRoleNotGiven(as("l1"), role("big", "BIG", "A", "C"), own), ROLE_MESSAGES.above);
  assert.equal(whyRoleNotGiven(as("l1"), role("sa", "super_admin"), own), ROLE_MESSAGES.adminRole);
  assert.equal(whyRoleNotGiven(as("x", true), role("sa", "SUPER_ADMIN"), []), null);
});
