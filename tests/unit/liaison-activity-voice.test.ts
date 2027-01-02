import test from "node:test";
import assert from "node:assert/strict";
import { parseActivitySpeech, splitActivityText, type ActivityVoiceLists } from "../../lib/liaison/activity-voice";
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
  assert.equal(r.sessions.h1?.people, "Mr Kadam");
  assert.deepEqual([...(r.department_ids || [])].sort(), ["d1", "d2"]);
  assert.equal(r.sessions.h1?.category, "Authority visit");
  assert.equal(r.sessions.h2?.category, "Internal meeting");
  assert.equal(r.sessions.h2?.note, "Discuss drawings");
});

test("two possible matches are never guessed", () => {
  const r = say("first half authority visit for NOC milestone met Patil sir");
  assert.equal(r.case_id, undefined);
  assert.equal(r.sessions.h1?.people, "Patil sir");
  assert.equal(r.unclear.length, 1);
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

test("authority people are read into their own part of the day, several with commas", () => {
  const r = say("first half authority visit tree NOC milestone authority person Anil Kadam and Suresh Patil status done");
  assert.equal(r.case_id, "m2");
  assert.equal(r.status, "Done");
  assert.equal(r.sessions.h1?.people, "Anil Kadam, Suresh Patil");
  const typed = say("First half authority visit, authority person Mr. Rao, Neha Shah, collected the letter. Second half phone call with Mr Joshi");
  assert.equal(typed.sessions.h1?.people, "Mr. Rao, Neha Shah");
  assert.equal(typed.sessions.h1?.note, "Collected the letter");
  assert.equal(typed.sessions.h2?.people, "Mr Joshi");
});

test("one field on its own fills only that field and asks nothing", () => {
  const status = say("status done", { case_id: "m1" });
  assert.equal(status.status, "Done");
  assert.deepEqual(status.unclear, []);
  assert.deepEqual(say("project Lake View").filled, ["Project"]);
  assert.deepEqual(say("department legal").department_ids, ["d1"]);
  assert.equal(say("GP-2 full day document submission").case_id, "m2");
  assert.equal(say("date 26/12/2026").date, "2026-12-26");
});

test("next activity and copy line make more lines", () => {
  const parts = splitActivityText("First half authority visit fire NOC milestone. Next activity second half phone call tree NOC milestone, copy line milestone GP-1");
  assert.deepEqual(parts.map((p) => p.copy), [false, false, true]);
  assert.equal(parts[1].text, "second half phone call tree NOC milestone");
});

test("pasted lines, blocks and an Excel table become activities", () => {
  assert.equal(splitActivityText("- First half authority visit fire NOC\n- Second half phone call tree NOC").length, 2);
  const block = splitActivityText("Date: 28-12-2026\nProject: Green Park\nMilestone: Tree NOC\n1st half: Authority visit, met Mr Kadam\nStatus: In progress\nDate: 28-12-2026\nMilestone: Provisional Fire NOC\nFull day: Document submission, file given");
  assert.equal(block.length, 2);
  const one = say(block[0].text);
  assert.equal(one.date, "2026-12-28");
  assert.equal(one.case_id, "m2");
  assert.equal(one.status, "In progress");
  assert.equal(one.sessions.h1?.category, "Authority visit");
  assert.equal(one.sessions.h1?.note, "Met Mr Kadam");
  const table = splitActivityText("Date\tProject\tMilestone\tCategory\tFull day\tStatus\n28-12-2026\tGreen Park\tTree NOC\tInternal meeting\tDrawings checked\tDone\n28-12-2026\tLake View\tCommencement certificate\tPhone follow-up\tOfficer called\tOpen");
  assert.equal(table.length, 2);
  const row = say(table[1].text);
  assert.equal(row.project_id, "p2");
  assert.equal(row.case_id, "m4");
  assert.deepEqual(row.sessions.fd, { category: "Phone follow-up", note: "Officer called" });
  assert.equal(row.status, "Open");
});

test("trained Hinglish, Mumbai Liaison authority phrases, lunch sessions, and status synonyms", () => {
  const s1 = say("kal before lunch sra visit for fire noc milestone, met Mr Kadam, mark as completed");
  assert.equal(s1.date, "2026-12-28");
  assert.equal(s1.case_id, "m1");
  assert.equal(s1.status, "Done");
  assert.equal(s1.sessions.h1?.category, "Authority visit");
  assert.equal(s1.sessions.h1?.people, "Mr Kadam");

  const s2 = say("parso after lunch spoke to officer for tree noc milestone, status ongoing");
  assert.equal(s2.date, "2026-12-27");
  assert.equal(s2.case_id, "m2");
  assert.equal(s2.status, "In progress");
  assert.equal(s2.sessions.h2?.category, "Phone follow-up");

  const s3 = say("aaj pura din file inwarded for commencement certificate milestone");
  assert.equal(s3.date, "2026-12-29");
  assert.equal(s3.case_id, "m4");
  assert.equal(s3.sessions.fd?.category, "Document submission");

  const s4 = say("today h1 hod meeting with legal department, h2 sent reminder letter for tree noc milestone");
  assert.equal(s4.sessions.h1?.category, "Internal meeting");
  assert.deepEqual(s4.department_ids, ["d1"]);
  assert.equal(s4.sessions.h2?.category, "Email / letter");

  const s5 = say("yesterday h1 chhutti");
  assert.deepEqual(s5.sessions.h1, { category: "Leave", note: "1st Half Leave" });
});

test("trained Marathi (Devanagari and Romanized) phrases", () => {
  const m1 = say("आज सकाळी अधिकारी भेट fire noc milestone, status चालू आहे");
  assert.equal(m1.date, "2026-12-29");
  assert.equal(m1.case_id, "m1");
  assert.equal(m1.status, "In progress");
  assert.equal(m1.sessions.h1?.category, "Authority visit");

  const m2 = say("काल दुपारी फोन केला tree noc milestone, status पूर्ण झाले");
  assert.equal(m2.date, "2026-12-28");
  assert.equal(m2.case_id, "m2");
  assert.equal(m2.status, "Done");
  assert.equal(m2.sessions.h2?.category, "Phone follow-up");

  const m3 = say("परवा पूर्ण दिवस कागदपत्रे सादर commencement certificate milestone");
  assert.equal(m3.date, "2026-12-27");
  assert.equal(m3.case_id, "m4");
  assert.equal(m3.sessions.fd?.category, "Document submission");

  const m4 = say("kaal sakali baithak with legal department, dusrya ardhya mail pathavla tree noc milestone");
  assert.equal(m4.date, "2026-12-28");
  assert.equal(m4.sessions.h1?.category, "Internal meeting");
  assert.deepEqual(m4.department_ids, ["d1"]);
  assert.equal(m4.sessions.h2?.category, "Email / letter");

  assert.deepEqual(say("आज रजा full day").sessions.fd, { category: "Leave", note: "Full Day Leave" });
  assert.deepEqual(say("aaj sakali rajevar").sessions.h1, { category: "Leave", note: "1st Half Leave" });
});
