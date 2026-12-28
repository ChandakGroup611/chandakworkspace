#!/usr/bin/env node
/** Liaison project access: only scope "all" covers every project; anything else covers just the projects it lists. */
import assert from "node:assert/strict";

const { liaisonProjectIds, coversLiaisonProject } = await import("../../lib/liaison/project-scope.ts");
const { MODULE_REGISTRY } = await import("../../lib/modules/registry.generated.ts");
const { getSupportedScopesForManifest, buildModuleDraftFromManifest } = await import("../../lib/permissions/dependency-rules.ts");

assert.equal(liaisonProjectIds({ type: "all" }), null);
assert.equal(liaisonProjectIds(null), null);
assert.deepEqual(liaisonProjectIds({ type: "projects", project_ids: ["a", "a", "b"] }), ["a", "b"]);
for (const scope of [{ type: "projects" }, { type: "projects", project_ids: [] }, { type: "assigned_only" }, { type: "none" }]) {
  assert.deepEqual(liaisonProjectIds(scope), [], `${JSON.stringify(scope)} must cover no project`);
}
assert.equal(coversLiaisonProject({ type: "projects", project_ids: ["a"] }, ["b"]), false);
assert.equal(coversLiaisonProject({ type: "projects", project_ids: ["a"] }, ["b", "a"]), true);
assert.equal(coversLiaisonProject({ type: "all" }, ["b"]), true);

const liaison = Object.values(MODULE_REGISTRY).find((m) => m.code === "LIAISON");
assert.deepEqual(getSupportedScopesForManifest(liaison), ["ALL", "PROJECTS", "NONE"]);
assert.deepEqual(buildModuleDraftFromManifest(liaison, []).draft.supportedScopes, ["ALL", "NONE"]);

console.log("PASS: Liaison project access");
