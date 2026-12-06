import test from "node:test";
import assert from "node:assert/strict";
import { moduleOfPath, MODULE_HOME, isDeepLink } from "../../lib/module-gate";
import { toISTDateString, countWorkingDaysIST } from "../../lib/utils/date-utils";

test("moduleOfPath treats Chandak Messenger and shared routes as default cross-module routes", () => {
  assert.equal(moduleOfPath("/messenger"), null);
  assert.equal(moduleOfPath("/messenger/conv-123"), null);
  assert.equal(moduleOfPath("/settings/access-matrix"), null);
  assert.equal(moduleOfPath("/profile"), null);
  assert.equal(moduleOfPath("/masters/module-users"), null);
});

test("moduleOfPath resolves all 8 assignable modules accurately", () => {
  assert.equal(moduleOfPath("/"), "TASK_WORKFLOW");
  assert.equal(moduleOfPath("/workspaces/tasks"), "TASK_WORKFLOW");
  assert.equal(moduleOfPath("/vehicle"), "VEHICLE_DESK");
  assert.equal(moduleOfPath("/design/matrix"), "DESIGN_TRACKING");
  assert.equal(moduleOfPath("/dashboards"), "DASHBOARDS");
  assert.equal(moduleOfPath("/meet/tracker"), "CHANDAK_MEET");
  assert.equal(moduleOfPath("/budget"), "ORG_BUDGET");
  assert.equal(moduleOfPath("/audit"), "AUDIT_LENS");
  assert.equal(moduleOfPath("/amc/contracts"), "AMC");
});

test("isDeepLink treats MODULE_HOME homes as non-deep links and nested item URLs as deep links", () => {
  assert.equal(isDeepLink(MODULE_HOME.TASK_WORKFLOW), false);
  assert.equal(isDeepLink(MODULE_HOME.DESIGN_TRACKING), false);
  assert.equal(isDeepLink("/tasks/task-123"), true);
  assert.equal(isDeepLink("/design/register"), true);
});

test("IST date helpers convert UTC timestamps cleanly and skip Sundays and configured holidays", () => {
  // 2026-12-06T20:00:00Z is already 2026-12-07 01:30 AM IST
  assert.equal(toISTDateString("2026-12-06T20:00:00.000Z"), "2026-12-07");
  // Inclusive Mon Dec 7 to Fri Dec 11 = 5 days minus 1 holiday (Wed Dec 9) = 4; Sun Dec 6 to Fri Dec 11 also = 4
  const holidays = new Set(["2026-12-09"]);
  assert.equal(countWorkingDaysIST("2026-12-07", "2026-12-11", holidays), 4);
  assert.equal(countWorkingDaysIST("2026-12-06", "2026-12-11", holidays), 4);
});
