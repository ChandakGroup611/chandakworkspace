import test from "node:test";
import assert from "node:assert/strict";
import { buildPeriodReport, countText, emailedPeriod, finishedStatuses, planLabel } from "../../lib/liaison/period-report";
import { layoutDoc, wrapText, type Shape } from "../../lib/liaison/export/layout";
import { APP_THEME, safeFileName, type ExportDoc } from "../../lib/liaison/export/doc";
import type { SnapshotDailyActivity, SnapshotStage, SnapshotTimeline } from "../../lib/liaison/report-schedules";

const stage = (id: string, v: Partial<SnapshotStage>): SnapshotStage => ({ id, seq: 1, name: id, responsible_party: null, planned_start: null, planned_end: null, actual_end: null, status: "Not started", is_milestone: false, task_statuses: [], ...v });
const ms = (id: string, v: Partial<SnapshotTimeline>): SnapshotTimeline => ({ id, case_no: id, title: id, project_name: "Kanheri", owner_name: "A", holidays: [], status: "In Progress", route: null, start_date: null, target_date: null, stages: [], ...v });
const act = (id: string, log_date: string, project_name = "Kanheri"): SnapshotDailyActivity => ({ id, log_date, project_name, case_no: "", case_title: "", case_status: null, stage_name: null, stage_status: null, user_name: "A", h1_kind: null, h1_note: null, h2_kind: null, h2_note: null, fd_kind: null, fd_note: null, extended_due: null });
const finished = finishedStatuses([{ name: "Approved by MCGM", category: "Done" }, { name: "Withdrawn", category: "Dropped" }]);
const base = { project: "Kanheri", activities: [], finished, asOf: "2026-12-29" };
const week = { kind: "week" as const, day: "2026-12-29" };
const ids = (l: { id: string }[]) => l.map((x) => x.id);

test("finished statuses follow the master's category, whatever the name", () => {
  assert.ok(finished("approved by mcgm") && finished("Withdrawn") && finished("Closed") && finished("Skipped"));
  assert.ok(!finished("In Progress"));
});

test("completed, late and coming up for a running week", () => {
  const r = buildPeriodReport({
    ...base,
    period: week,
    timelines: [
      ms("done", { status: "Approved by MCGM", start_date: "2026-12-01", target_date: "2026-12-26", closed_on: "2026-12-28" }),
      ms("before", { status: "Closed", start_date: "2026-12-01", target_date: "2026-12-10", closed_on: "2026-12-20" }),
      ms("late", { start_date: "2026-12-01", target_date: "2026-12-27" }),
      ms("today", { start_date: "2026-12-01", target_date: "2026-12-29" }),
      ms("next", { start_date: "2027-01-05", target_date: "2027-03-05" }),
      ms("dropped", { status: "Withdrawn", start_date: "2026-12-01", target_date: "2026-12-02" }),
      ms("undated", { status: "Closed", start_date: "2026-12-01", target_date: "2026-12-02" }),
      ms("other", { project_name: "Meru", start_date: "2026-12-01", target_date: "2026-12-02" }),
    ],
  });
  assert.deepEqual(ids(r.completed), ["done"]);
  assert.equal(r.completed[0].late_days, 2);
  assert.deepEqual(ids(r.late), ["late"]);
  assert.equal(r.late[0].late_days, 2);
  assert.deepEqual(r.upcoming.map((l) => [l.id, l.what]), [["today", "Due"], ["next", "Starts"]]);
  assert.equal(r.next_to, "2027-01-10");
});

test("a past month is judged on its own last day", () => {
  const r = buildPeriodReport({
    ...base,
    period: { kind: "month", day: "2026-11-15" },
    timelines: [ms("m", { status: "Closed", start_date: "2026-11-01", target_date: "2026-11-20", closed_on: "2026-12-05" })],
    activities: [act("a", "2026-11-30"), act("b", "2026-12-01"), act("c", "2026-11-02"), act("d", "2026-11-02", "Meru")],
  });
  assert.equal(r.until, "2026-11-30");
  assert.deepEqual(ids(r.completed), []);
  assert.equal(r.late[0].late_days, 10);
  assert.deepEqual(ids(r.activities), ["c", "a"]);
});

test("a period that has not started calls nothing late", () => {
  const r = buildPeriodReport({ ...base, period: { kind: "month", day: "2027-02-01" }, timelines: [ms("m", { start_date: "2026-11-01", target_date: "2026-11-20" })] });
  assert.equal(r.late.length, 0);
  assert.equal(r.completed.length, 0);
});

test("open stages of a closed milestone are not work any more, finished stages count", () => {
  const stages = [stage("s1", { status: "Done", planned_end: "2026-12-29", actual_end: "2026-12-28" }), stage("s2", { planned_end: "2026-12-10" })];
  const closed = buildPeriodReport({ ...base, period: week, timelines: [ms("m", { status: "Closed", target_date: "2026-12-29", closed_on: "2026-12-29", stages })] });
  assert.deepEqual(ids(closed.completed), ["s1", "m"]);
  assert.equal(closed.late.length, 0);
  assert.equal(countText(closed.completed), "1 milestone, 1 stage");
  const open = buildPeriodReport({ ...base, period: week, timelines: [ms("m", { target_date: "2027-06-01", stages })] });
  assert.deepEqual(ids(open.late), ["s2"]);
});

test("the period an email covers", () => {
  assert.deepEqual(emailedPeriod("weekly", "2026-12-28"), { kind: "week", day: "2026-12-21" });
  assert.deepEqual(emailedPeriod("weekly", "2027-01-01"), { kind: "week", day: "2027-01-01" });
  assert.deepEqual(emailedPeriod("monthly", "2027-01-01"), { kind: "month", day: "2026-12-31" });
  assert.deepEqual(emailedPeriod("monthly", "2026-12-31"), { kind: "month", day: "2026-12-31" });
  assert.equal(emailedPeriod("daily", "2026-12-28").day, "2026-12-28");
});

const measure = (t: string, size: number) => t.length * size * 0.5;
const doc = (rows: number, long = "Short"): ExportDoc => ({
  fileName: "x", title: "Title", lines: ["One"], footer: "Foot", cards: [{ value: "1", label: "A" }], theme: APP_THEME,
  sections: [{ title: "T", columns: [{ header: "H", width: 3 }, { header: "Bar", width: 1 }], ticks: [{ label: "Dec", pct: 0 }], today: { pct: 50 }, rows: Array.from({ length: rows }, (_, i) => ({ cells: [`Row${i} ${long}`, { bars: [{ from: 90, to: 140, color: "#000000" }] }] })), empty: "Nothing" }],
});
const texts = (pages: Shape[][]) => pages.flat().flatMap((s) => (s.t === "text" ? [s.text] : []));

test("every row is drawn once, inside the page", () => {
  const pages = layoutDoc(doc(120), { w: 842, h: 595 }, measure);
  assert.ok(pages.length > 1);
  const all = texts(pages);
  for (let i = 0; i < 120; i += 1) assert.equal(all.filter((t) => t.startsWith(`Row${i} `)).length, 1);
  assert.ok(all.includes(`Page 1 of ${pages.length}`));
  for (const s of pages.flat()) {
    if (s.t === "rect") assert.ok(s.x >= 0 && s.x + s.w <= 842.01 && s.y + s.h <= 595.01);
    if (s.t === "text") assert.ok(s.y + s.size <= 595);
  }
});

test("a row longer than a page goes on over the next pages without losing words", () => {
  const words = Array.from({ length: 6000 }, (_, i) => `w${i}`).join(" ");
  const got = texts(layoutDoc(doc(1, words), { w: 842, h: 595 }, measure)).join(" ").split(" ").filter((w) => /^w\d+$/.test(w));
  assert.equal(got.length, 6000);
  assert.deepEqual(wrapText("abcdefghij", 20, 10, false, measure), ["abcd", "efgh", "ij"]);
});

test("file names are safe and keep Hindi letters", () => {
  assert.equal(safeFileName(["weekly-report", "Kanheri / Phase 2", "2026-12-28"]), "weekly-report-kanheri-phase-2-2026-12-28");
  assert.equal(safeFileName(["कन्हेरी"]), "कन्हेरी");
});

test("a draft milestone is reported and labelled", () => {
  assert.deepEqual([null, "APPROVED", "DRAFT", "PENDING", "REJECTED"].map(planLabel), [null, null, "Draft plan", "Waiting for approval", "Plan not approved"]);
  const r = buildPeriodReport({ ...base, period: week, timelines: [ms("d", { plan: planLabel("DRAFT"), start_date: "2026-12-01", target_date: "2026-12-27" })] });
  assert.deepEqual(r.late.map((l) => [l.id, l.plan]), [["d", "Draft plan"]]);
});
