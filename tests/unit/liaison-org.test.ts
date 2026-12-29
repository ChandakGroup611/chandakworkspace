import test from "node:test";
import assert from "node:assert/strict";
import { buildTree, canChangeManagers, canEditDescription, canViewAs, cleanDescription, currentManagers, makesLoop, visiblePeople, type OrgRow } from "../../lib/liaison/org-rules";
import { TEAM_WIDTH, teamLayout, wholeLayout, type ChartLayout } from "../../lib/liaison/org-layout";

const row = (id: string, managerId: string | null, active = true): OrgRow => ({ id, name: `Sample ${id}`, title: null, description: null, photo: null, managerId, active, hasAccess: true });
// a leads b and c; b leads d; d leads e; x stands alone
const rows = [row("a", null), row("b", "a"), row("c", "a"), row("d", "b"), row("e", "d"), row("x", null)];
const admin = { id: "a", isSuperAdmin: true };

test("a person sees the managers above and their own team, and nobody else", () => {
  const seen = visiblePeople({ id: "d", isSuperAdmin: false }, rows);
  assert.deepEqual(seen.map((p) => `${p.id}:${p.side}`).sort(), ["a:above", "b:above", "d:team", "e:team"]);
  assert.ok(seen.every((p) => p.savedManagerId === null));
  assert.equal(visiblePeople(admin, rows).length, 6);
  assert.deepEqual(visiblePeople({ id: "gone", isSuperAdmin: false }, rows), []);
});

test("only a Super Admin changes managers and edits other descriptions", () => {
  const member = { id: "d", isSuperAdmin: false };
  assert.equal(canChangeManagers(admin), true);
  assert.equal(canChangeManagers(member), false);
  assert.equal(canViewAs(admin), true);
  assert.equal(canViewAs(member), false);
  assert.equal(canEditDescription(member, "d"), true);
  assert.equal(canEditDescription(member, "e"), false);
  assert.equal(canEditDescription(admin, "e"), true);
});

test("when a manager leaves, their team has no manager and is not lost", () => {
  const people = visiblePeople(admin, rows.map((r) => (r.id === "b" ? { ...r, active: false } : r)));
  assert.equal(people.length, 5);
  assert.equal(people.find((p) => p.id === "d")!.managerId, null);
  assert.equal(people.find((p) => p.id === "d")!.savedManagerId, "b");
  assert.deepEqual(buildTree(people).tops.map((p) => p.id), ["a", "d", "x"]);
});

test("a loop in old data hides nobody", () => {
  const old = [row("a", null), row("p", "q"), row("q", "r"), row("r", "p"), row("s", "p")];
  const managers = currentManagers(old);
  const tree = buildTree(old.map((r) => ({ id: r.id, managerId: managers.get(r.id) ?? null })));
  const reached = tree.tops.flatMap((t) => [t.id, ...tree.teamIds(t.id)]);
  assert.deepEqual(reached.sort(), ["a", "p", "q", "r", "s"]);
});

test("a loop is spotted before it is made", () => {
  const tree = buildTree(visiblePeople(admin, rows));
  assert.equal(makesLoop(tree, "b", "b"), true);
  assert.equal(makesLoop(tree, "b", "e"), true);
  assert.equal(makesLoop(tree, "e", "c"), false);
  assert.equal(makesLoop(tree, "b", null), false);
});

test("descriptions stop at 70 characters", () => {
  assert.deepEqual(cleanDescription("  Runs   files "), { ok: true, value: "Runs files" });
  assert.deepEqual(cleanDescription("   "), { ok: true, value: null });
  assert.equal(cleanDescription("x".repeat(70)).ok, true);
  assert.equal(cleanDescription("x".repeat(71)).ok, false);
});

const overlaps = ({ cards }: ChartLayout) => cards.some((a, i) => cards.slice(i + 1).some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));

test("cards never overlap, and the team chart never gets wider", () => {
  for (const n of [1, 2, 3, 4, 9, 40]) {
    const team = teamLayout("top", Array.from({ length: n }, (_, i) => `r${i}`), "what");
    assert.equal(team.width, TEAM_WIDTH);
    assert.equal(overlaps(team), false);
    assert.ok(team.cards.every((c) => c.x >= 0 && c.x + c.w <= team.width && c.y + c.h <= team.height));
  }
  for (const n of [1, 2, 9, 60, 200]) {
    const people = Array.from({ length: n }, (_, i) => ({ id: String(i), managerId: i ? String(Math.floor((i - 1) / 4)) : null }));
    for (const mode of ["names", "what"] as const) {
      const whole = wholeLayout("0", buildTree(people).reports, () => true, mode);
      assert.equal(whole.cards.length, n);
      assert.equal(overlaps(whole), false);
      assert.ok(whole.cards.every((c) => c.x >= 0 && c.x + c.w <= whole.width && c.y + c.h <= whole.height));
    }
  }
});
