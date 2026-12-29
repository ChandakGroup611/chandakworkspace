import test from "node:test";
import assert from "node:assert/strict";
import { formatSessionNotes, splitActivitySessions } from "../../lib/liaison/session-notes";
import { weeklyDrift } from "../../lib/liaison/drift-trend";
import { statusBadgeStyle, statusFill, statusMasterCss } from "../../components/liaison/statusColors";

const none = { h1Cat: "", h1Note: "", h2Cat: "", h2Note: "", fdCat: "", fdNote: "" };
const saved = (parts: Partial<typeof none>) => {
  const f = formatSessionNotes({ ...none, ...parts });
  return splitActivitySessions({ notes: f.combined, first_half_log: f.firstHalfLog, second_half_log: f.secondHalfLog, activity_type: f.primaryCat });
};

test("each half of an activity keeps its own category", () => {
  const s = saved({ h1Cat: "Site visit", h1Note: "Met officer", h2Cat: "Documentation", h2Note: "Filed papers" });
  assert.deepEqual([s.h1_kind, s.h1_note, s.h2_kind, s.h2_note, s.fd_note], ["Site visit", "Met officer", "Documentation", "Filed papers", null]);
});

test("a full-day activity is a full day, not two halves", () => {
  const s = saved({ fdCat: "Leave", fdNote: "Sick leave" });
  assert.deepEqual([s.fd_kind, s.fd_note, s.h1_note, s.h2_note], ["Leave", "Sick leave", null, null]);
  const old = splitActivitySessions({ notes: "Sick leave", first_half_log: "Sick leave", second_half_log: "Sick leave", activity_type: "Leave" });
  assert.deepEqual([old.fd_kind, old.fd_note, old.h1_note], ["Leave", "Sick leave", null]);
});

test("an activity with only a title shows it as a full day", () => {
  assert.equal(splitActivitySessions({ activity_title: "Called BMC", activity_type: "Call" }).fd_note, "Called BMC");
});

test("the drift of past weeks comes from the versions approved by then", () => {
  const v = (version_no: number, end_date: string, day: string) => ({ case_id: "A", version_no, end_date, approved_at: `${day}T06:00:00Z` });
  const out = weeklyDrift([v(1, "2026-12-31", "2026-11-01"), v(2, "2027-01-10", "2026-12-10"), v(3, "2027-01-20", "2026-12-28")], "2026-12-29", 20);
  assert.deepEqual(out.map((x) => x.days), [0, 0, 0, 10, 10, 20]);
  assert.equal(out[5].label, "Now");
});

test("status colours come from the master, by name whatever its case, with a fallback", () => {
  const css = statusMasterCss([{ name: "Under Review", color: "indigo" }, { name: "}</style><script>", color: "rose" }, { name: "Odd", color: "red;}" }]);
  assert.match(css, /--lst-under-review:#7c3aed/);
  assert.doesNotMatch(css, /<|odd/);
  assert.equal(statusFill("under review"), "var(--lst-under-review, var(--status-not-started))");
  assert.equal(statusBadgeStyle("ON HOLD").color, "var(--lst-on-hold-text, var(--status-on-hold-text))");
});
