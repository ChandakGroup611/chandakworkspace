import test from "node:test";
import assert from "node:assert/strict";
import { parseActivitySpeech, type ActivityVoiceLists } from "../../lib/liaison/activity-voice";
import { ACTIVITY_CATEGORIES } from "../../lib/liaison/constants";
import { renameSessionCategory } from "../../lib/liaison/session-notes";

const lists: ActivityVoiceLists = {
  today: "2026-12-29",
  projects: [{ id: "p1", name: "Green Park" }, { id: "p2", name: "Lake View" }],
  milestones: [
    { id: "m1", project_id: "p1", case_no: "GP-1", title: "Provisional Fire NOC", is_closed: false },
    { id: "m2", project_id: "p1", case_no: "GP-2", title: "Tree NOC", is_closed: false },
    { id: "m3", project_id: "p1", case_no: "GP-3", title: "Final Fire NOC", is_closed: true },
    { id: "m4", project_id: "p2", case_no: "LV-1", title: "Commencement certificate", is_closed: false },
  ],
  stages: [
    { id: "s1", case_id: "m1", seq: 1, name: "File submission", is_closed: false },
    { id: "s2", case_id: "m1", seq: 2, name: "Site inspection", is_closed: false },
  ],
  statuses: ["Open", "In progress", "On hold", "Done"],
  categories: [...ACTIVITY_CATEGORIES],
  contacts: [{ id: "c1", name: "Mr. Anil Kadam" }, { id: "c2", name: "Suresh Patil" }, { id: "c3", name: "Meena Patil" }],
  departments: [{ id: "d1", name: "Legal" }, { id: "d2", name: "Accounts" }],
  project_id: "p1",
};
const say = (t: string, more: Partial<ActivityVoiceLists> = {}) => parseActivitySpeech(t, { ...lists, ...more });

test("the example in the plan fills every field, with and without commas", () => {
  for (const t of [
    "Today first half, authority visit for the fire NOC milestone, met the officer, status in progress",
    "today first half authority visit for the fire N O C milestone met the officer status in progress",
  ]) {
    const r = say(t);
    assert.equal(r.date, "2026-12-29", t);
    assert.equal(r.project_id, "p1");
    assert.equal(r.case_id, "m1");
    assert.equal(r.status, "In progress");
    assert.deepEqual(r.sessions, { h1: { category: "Authority visit", note: "Met the officer" } });
    assert.deepEqual(r.unclear, []);
  }
});

test("both halves, a stage, a person and departments", () => {
  const r = say("yesterday morning visited site for provisional fire noc milestone site inspection stage with Mr Kadam, second half internal meeting with legal and accounts department to discuss drawings");
  assert.equal(r.date, "2026-12-28");
  assert.equal(r.case_id, "m1");
  assert.equal(r.stage_id, "s2");
  assert.equal(r.authority_contact_id, "c1");
  assert.deepEqual([...(r.department_ids || [])].sort(), ["d1", "d2"]);
  assert.equal(r.sessions.h1?.category, "Authority visit");
  assert.equal(r.sessions.h2?.category, "Internal meeting");
  assert.equal(r.sessions.h2?.note, "Discuss drawings");
});

test("two possible matches are never guessed", () => {
  const r = say("first half authority visit for NOC milestone met Patil sir");
  assert.equal(r.case_id, undefined);
  assert.equal(r.authority_contact_id, undefined);
  assert.equal(r.unclear.length, 2);
});

test("a milestone of another project brings its project, a closed one is not picked", () => {
  const r = say("full day document submission for the commencement certificate milestone");
  assert.equal(r.project_id, "p2");
  assert.equal(r.case_id, "m4");
  assert.equal(r.sessions.fd?.category, "Document submission");
  assert.ok(r.sessions.fd?.note);
  assert.equal(say("first half authority visit final fire noc milestone").case_id, undefined);
});

test("leave, dates, and nothing invented when the session is missing", () => {
  assert.deepEqual(say("today second half on leave").sessions, { h2: { category: "Leave", note: "2nd Half Leave" } });
  assert.deepEqual(say("27th December full day leave").sessions, { fd: { category: "Leave", note: "Full Day Leave" } });
  assert.equal(say("on 27th December full day leave").date, "2026-12-27");
  assert.equal(say("31 December first half called the officer").date, "2025-12-31");
  const r = say("met the officer");
  assert.deepEqual(r.sessions, {});
  assert.equal(r.unclear.length, 1);
  assert.deepEqual(say("   ").filled, []);
});

test("a category added to the master works, one that is not there is not used", () => {
  assert.equal(say("first half site inspection done by officer", { categories: ["Site inspection", "Leave"], stages: [] }).sessions.h1?.category, "Site inspection");
  assert.equal(say("first half called the officer", { categories: ["Leave"] }).sessions.h1?.category, "");
});

test("renaming a category changes only the saved labels", () => {
  assert.equal(
    renameSessionCategory("[1st Half · Other] Other work | [2nd Half · Email / letter] Sent", "Other", "General"),
    "[1st Half · General] Other work | [2nd Half · Email / letter] Sent"
  );
  assert.equal(renameSessionCategory(null, "Other", "General"), "");
});
