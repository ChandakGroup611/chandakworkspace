import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as ExcelJS from "exceljs";
import { classifyConsultantScore, isGfcReleasedStatus } from "../../lib/design/audit-metrics";
import { computeNextDate } from "../../lib/dmac/schedule-dates";
import { resolveDesignProjectScopeFromModuleScope } from "../../lib/permissions/design-project-scope";

test("monthly drawing schedules preserve the task-creation day after month-end clamping", () => {
  const createdAt = "2026-01-31T12:00:00.000Z";
  const february = computeNextDate(createdAt, "MONTHLY", 30, null, createdAt);
  const march = computeNextDate(february, "MONTHLY", 30, null, createdAt);

  assert.equal(february, "2026-02-28T12:00:00.000Z");
  assert.equal(march, "2026-03-31T12:00:00.000Z");

  const leapYearAnchor = "2024-01-31T12:00:00.000Z";
  const leapFebruary = computeNextDate(leapYearAnchor, "MONTHLY", 30, null, leapYearAnchor);
  assert.equal(leapFebruary, "2024-02-29T12:00:00.000Z");
  assert.equal(computeNextDate(leapFebruary, "MONTHLY", 30, null, leapYearAnchor), "2024-03-31T12:00:00.000Z");
});

test("GFC readiness excludes approved drawings that are pending GFC", () => {
  assert.equal(isGfcReleasedStatus("APPROVED"), false);
  assert.equal(isGfcReleasedStatus("Approved"), false);
  assert.equal(isGfcReleasedStatus("GFC"), true);
  assert.equal(isGfcReleasedStatus("GFC_RELEASED"), true);
  assert.equal(isGfcReleasedStatus("Approved (GFC)"), true);
  assert.equal(isGfcReleasedStatus("Site Handed Over"), true);
  assert.equal(isGfcReleasedStatus("COMPLETED"), false);
  assert.equal(isGfcReleasedStatus("CLOSED"), false);
});

test("consultants without expected or submitted drawings are not rated as critical", () => {
  assert.equal(classifyConsultantScore(0, false), "NO_DATA");
  assert.equal(classifyConsultantScore(0, true), "CRITICAL");
  assert.equal(classifyConsultantScore(45, true), "NEEDS_ATTENTION");
  assert.equal(classifyConsultantScore(65, true), "ON_TRACK");
  assert.equal(classifyConsultantScore(85, true), "EXEMPLARY");
});

test("Design project scope follows the module grant and fails closed when absent or revoked", () => {
  assert.deepEqual(resolveDesignProjectScopeFromModuleScope(null), { all: false, projectIds: [] });
  assert.deepEqual(resolveDesignProjectScopeFromModuleScope({ type: "none" }), { all: false, projectIds: [] });
  assert.deepEqual(resolveDesignProjectScopeFromModuleScope({ type: "projects", project_ids: ["p1", "p1", "p2"] }), {
    all: false,
    projectIds: ["p1", "p2"],
  });
  assert.deepEqual(resolveDesignProjectScopeFromModuleScope({ type: "all" }), { all: true, projectIds: null });
});

test("DMS group reads and creation match the group table schema", () => {
  const migration = readFileSync(
    resolve(process.cwd(), "supabase/migrations/20261008000000_dmac_enterprise_core.sql"),
    "utf8"
  );
  const groupTable = migration.match(/CREATE TABLE IF NOT EXISTS dms_groups \(([\s\S]*?)\n\);/)?.[1] || "";
  const actions = readFileSync(resolve(process.cwd(), "lib/actions/dms-groups.ts"), "utf8");
  const createAction =
    actions.match(/export async function createDmsGroupAction[\s\S]*?(?=\nexport async function )/)?.[0] || "";
  const groupInsert = createAction.match(/\.from\("dms_groups"\)[\s\S]*?\.insert\(\{([\s\S]*?)\}\)/)?.[1] || "";
  const groupSelects = Array.from(actions.matchAll(/\.from\("dms_groups"\)\s*\.select\("([^"]+)"\)/g));

  assert.ok(groupTable);
  assert.ok(groupInsert);
  assert.doesNotMatch(groupTable, /created_by/);
  assert.doesNotMatch(groupInsert, /created_by:/);
  assert.ok(groupSelects.length > 0);
  assert.ok(groupSelects.every((match) => !match[1].split(",").includes("created_by")));
});

test("ExcelJS still writes and reads migration workbooks with the unzipper override", async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Import").addRow(["Subject", "Status"]);
  const buffer = await workbook.xlsx.writeBuffer();

  const parsed = new ExcelJS.Workbook();
  await parsed.xlsx.load(buffer);
  const row = parsed.getWorksheet("Import")?.getRow(1);
  assert.equal(row?.getCell(1).value, "Subject");
  assert.equal(row?.getCell(2).value, "Status");
});
