import test from "node:test";
import assert from "node:assert/strict";
import { milestonePhase } from "../../lib/liaison/milestone-metrics";
import { describeChanges, mergeAutoReason } from "../../lib/liaison/change-reason";
import { allPeople, cleanPeople, peopleText, readPeople } from "../../lib/liaison/authority-people";

test("a milestone is open until it is sent, then waits, then is approved", () => {
  assert.equal(milestonePhase("DRAFT"), "open");
  assert.equal(milestonePhase("REJECTED"), "open");
  assert.equal(milestonePhase("PENDING"), "waiting");
  assert.equal(milestonePhase("APPROVED"), "approved");
});

test("the reason names every changed field, from what to what", () => {
  assert.equal(
    describeChanges([
      { label: "Start date", from: "1 Jan 2027", to: "5 Jan 2027" },
      { label: "Owner", from: "A", to: "A" },
      { label: "End date", from: "", to: "9 Jan 2027" },
      { label: "Remarks", from: "x", to: "y", textOnly: true },
    ]),
    "Start date changed from 1 Jan 2027 to 5 Jan 2027; End date changed from none to 9 Jan 2027; Remarks changed"
  );
});

test("the written reason follows the changes and keeps what the person added", () => {
  assert.equal(mergeAutoReason("", "", "Owner changed"), "Owner changed");
  assert.equal(mergeAutoReason("Owner changed. Told by phone", "Owner changed", "Title changed"), "Title changed. Told by phone");
  assert.equal(mergeAutoReason("My own reason", "Owner changed", "Title changed"), "My own reason");
});

test("authority people are kept for each part of the day", () => {
  assert.equal(cleanPeople(" Mr Kadam ,, mr kadam;Mr  Patil "), "Mr Kadam, Mr Patil");
  const p = readPeople({ h1: "Mr Kadam", h2: "Mr Patil, Mr Kadam", fd: null });
  assert.equal(p.fd, "");
  assert.deepEqual(allPeople(p), ["Mr Kadam", "Mr Patil"]);
  assert.equal(peopleText(p), "1st half: Mr Kadam; 2nd half: Mr Patil, Mr Kadam");
  assert.equal(peopleText({ h1: "A", h2: "a", fd: "" }), "A");
  assert.deepEqual(readPeople("junk"), { h1: "", h2: "", fd: "" });
});
