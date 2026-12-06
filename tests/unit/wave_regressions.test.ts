import test from "node:test";
import assert from "node:assert/strict";
import { moduleOfPath, MODULE_HOME, isDeepLink } from "../../lib/module-gate";
import {
  toISTDateString,
  countWorkingDaysIST,
  formatTenantDate,
  formatTenantCurrency,
} from "../../lib/utils/date-utils";
import {
  getDefaultTenantConfig,
  isValidIanaTimeZone,
  isSafeWebhookUrl,
  signWebhookPayload,
  verifyWebhookSignature,
} from "../../lib/config/tenant";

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

test("tenant helpers validate timezones, block SSRF webhook targets, and verify HMAC signatures", () => {
  const def = getDefaultTenantConfig();
  assert.equal(def.timezone, "Asia/Kolkata");
  assert.equal(def.currency, "INR");

  assert.equal(isValidIanaTimeZone("America/New_York"), true);
  assert.equal(isValidIanaTimeZone("Invalid/Zone_99"), false);

  assert.equal(isSafeWebhookUrl("https://erp.partner.com/hooks/events"), true);
  assert.equal(isSafeWebhookUrl("http://127.0.0.1:8080/hook"), false);
  assert.equal(isSafeWebhookUrl("http://169.254.169.254/latest/meta-data"), false);
  assert.equal(isSafeWebhookUrl("https://localhost/internal"), false);
  assert.equal(isSafeWebhookUrl("http://10.0.0.5/webhook"), false);
  assert.equal(isSafeWebhookUrl("ftp://files.partner.com/hook"), false);

  const secret = "whsec_test_1234567890";
  const ts = "1796579100";
  const body = JSON.stringify({ eventType: "drawing.gfc_released", id: "evt-1" });
  const sig = signWebhookPayload(secret, ts, body);

  assert.equal(verifyWebhookSignature(secret, ts, body, `v1=${sig}`), true);
  assert.equal(verifyWebhookSignature(secret, ts, `${body} `, `v1=${sig}`), false);
  assert.equal(verifyWebhookSignature("wrong_secret", ts, body, `v1=${sig}`), false);
});

test("tenant date & currency helpers adapt cleanly to non-IST timezones and locales", () => {
  // 2026-12-07T02:00:00Z is Dec 7 in IST (+05:30) and Dec 6 in New York (-05:00)
  assert.equal(toISTDateString("2026-12-07T02:00:00.000Z", "Asia/Kolkata"), "2026-12-07");
  assert.equal(toISTDateString("2026-12-07T02:00:00.000Z", "America/New_York"), "2026-12-06");

  const formattedDate = formatTenantDate("2026-12-07T12:00:00.000Z", {
    locale: "en-US",
    timeZone: "UTC",
  });
  assert.ok(formattedDate.includes("2026"));

  const usd = formatTenantCurrency(1250.5, "USD", "en-US");
  assert.ok(usd.includes("$") && usd.includes("1,250.50"));
});
