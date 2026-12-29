import test from "node:test";
import assert from "node:assert/strict";
import { logActivityShortcutFor } from "../../lib/liaison/log-activity-shortcut";

test("the shortcut shows on ordinary Liaison pages, with nothing filled in", () => {
  for (const path of ["/liaison", "/liaison/milestones", "/liaison/timeline", "/liaison/settings/rbac", "/liaison/org-structure"]) {
    assert.deepEqual(logActivityShortcutFor(path), { projectId: null, caseId: null, onRecord: false }, path);
  }
});

test("a milestone or project page fills itself in", () => {
  assert.deepEqual(logActivityShortcutFor("/liaison/cases/c1"), { projectId: null, caseId: "c1", onRecord: true });
  assert.deepEqual(logActivityShortcutFor("/liaison/projects/p1"), { projectId: "p1", caseId: null, onRecord: false });
});

test("the Daily tracker, full-page forms and other modules do not have it", () => {
  for (const path of ["/liaison/daily-tracker", "/liaison/daily-tracker/t1/extend", "/liaison/milestones/new", "/liaison/milestones/c1/edit", "/liaison/projects/p1/schedule", "/tasks"]) {
    assert.equal(logActivityShortcutFor(path), null, path);
  }
});
