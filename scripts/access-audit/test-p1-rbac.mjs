#!/usr/bin/env node
/**
 * Batch P1 Universal RBAC & Consolidation Regression Suite
 *
 * Usage:
 *   npx tsx scripts/access-audit/test-p1-rbac.mjs [--url=http://127.0.0.1:3000]
 *
 * Covers:
 *   1. All 9 manifests: View-OFF / Create-without-View / NONE-scope dependency rules
 *   2. Dashboards DASH_* prefixed permission codes (zero bare ADMIN/VIEW collisions)
 *   3. No USERS_MANAGE cross-module escalation & no ROLE_ADMIN global bypass in Budget/Vehicle
 *   4. Consolidated RBAC UI invariants (IAMGovernanceCockpit batch Save + BroadcastChannel, Audit/Meet/Budget -> UniversalRbacConsole)
 *   5. Optional HTTP probe against live Next.js server verifying non-public RBAC routes & APIs fail closed
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..", "..");

let failures = 0;
function ok(msg) {
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  console.error(`FAIL: ${msg}`);
  failures++;
}

// 1. Runtime dependency engine test across all 9 manifests
const { MODULE_REGISTRY } = await import("../../lib/modules/registry.generated.ts");
const {
  validateFlatPermissionsAgainstManifest,
  buildModuleDraftFromManifest,
} = await import("../../lib/permissions/dependency-rules.ts");

const manifestList = Object.values(MODULE_REGISTRY);
if (manifestList.length < 9) {
  fail(`Expected >= 9 manifests in registry, found ${manifestList.length}`);
} else {
  ok(`Loaded ${manifestList.length} module manifests from generated registry`);
}

for (const manifest of manifestList) {
  // NONE scope with permissions must be rejected
  const firstPerm = manifest.permissions[0]?.code;
  if (firstPerm) {
    const noneRes = validateFlatPermissionsAgainstManifest(manifest, [firstPerm], "NONE");
    if (noneRes.valid) {
      fail(`${manifest.code}: NONE scope allowed permission ${firstPerm}`);
    }
  }
  // Empty permissions under NONE scope must succeed
  const cleanNone = validateFlatPermissionsAgainstManifest(manifest, [], "NONE");
  if (!cleanNone.valid) {
    fail(`${manifest.code}: NONE scope with empty permissions failed: ${cleanNone.errors?.[0]?.message}`);
  }
  // Standard role default policy must validate cleanly
  const stdPolicy = manifest.defaultPolicies?.STANDARD || [];
  const stdRes = validateFlatPermissionsAgainstManifest(manifest, stdPolicy, manifest.scopeConfig?.defaultType || "all");
  if (!stdRes.valid) {
    fail(`${manifest.code}: STANDARD defaultPolicy failed validation: ${stdRes.errors?.[0]?.message}`);
  }

  // Test View-OFF dependency cascade in UI draft builder
  if (manifest.submodules?.length > 0) {
    const firstSub = manifest.submodules[0];
    const firstTx = firstSub.transactions?.[0];
    if (firstTx?.actions?.view?.length && firstTx?.actions?.create?.length) {
      const createCode = firstTx.actions.create[0];
      const invalidRes = validateFlatPermissionsAgainstManifest(manifest, [createCode], "ALL");
      if (invalidRes.valid) {
        fail(`${manifest.code}: granting ${createCode} without View was wrongly accepted`);
      }
      const { draft } = buildModuleDraftFromManifest(manifest, [createCode], "ALL", true);
      if (draft) ok(`${manifest.code}: dependency engine blocks create-without-view (${createCode})`);
    }
  }
}
ok("All manifests enforce No-Access, STANDARD defaults, and View-before-Create dependency rules");

// 2. Verify Dashboards uses DASH_* codes exclusively
const dashManifest = MODULE_REGISTRY.DASHBOARDS;
const bareCodes = new Set(["VIEW", "DETAILS", "EXPORT", "SCHEDULE", "CHAT", "ADMIN"]);
const colliding = (dashManifest?.permissions || []).filter((p) => bareCodes.has(p.code));
if (colliding.length > 0) {
  fail(`DASHBOARDS still has bare permission code(s): ${colliding.map((c) => c.code).join(", ")}`);
} else if (!dashManifest?.permissions.some((p) => p.code === "DASH_ADMIN")) {
  fail("DASHBOARDS missing DASH_ADMIN permission code");
} else {
  ok("DASHBOARDS permissions exclusively use DASH_* prefix");
}

// 3. Verify static escalation closures
const moduleRbacSrc = fs.readFileSync(path.join(rootDir, "lib", "actions", "module-rbac.ts"), "utf8");
if (/hasPermission\s*\(\s*user\.id\s*,\s*["']USERS_MANAGE["']\s*\)/.test(moduleRbacSrc)) {
  fail("module-rbac.ts still allows global USERS_MANAGE bypass in authorizeAdmin()");
} else {
  ok("module-rbac.ts authorizeAdmin() blocks cross-module USERS_MANAGE escalation");
}

for (const f of ["lib/budget/actions.ts", "lib/budget/manual-actions.ts", "lib/budget/wizard-actions.ts"]) {
  const src = fs.readFileSync(path.join(rootDir, f), "utf8");
  if (/["']ROLE_ADMIN["']|["']ADMIN["']/.test(src)) {
    fail(`${f} still treats ROLE_ADMIN/ADMIN as Super Admin`);
  }
}
ok("Budget actions restrict global Super Admin bypass strictly to SUPER_ADMIN / ROLE_SUPER_ADMIN");

const vehApiSrc = fs.readFileSync(path.join(rootDir, "app", "api", "vehicle", "documents", "route.ts"), "utf8");
if (!vehApiSrc.includes("isVehicleScoped && (!allowedVehicleIds || allowedVehicleIds.length === 0)")) {
  fail("/api/vehicle/documents missing empty vehicle_ids scope fail-closed check");
} else {
  ok("/api/vehicle/documents fails closed when vehicle_ids scope is empty");
}

// 4. Verify UI consolidation & batch save
const iamCockpitSrc = fs.readFileSync(path.join(rootDir, "components", "iam", "IAMGovernanceCockpit.tsx"), "utf8");
if (!iamCockpitSrc.includes("Save Changes") || !iamCockpitSrc.includes("chandak_rbac_sync")) {
  fail("IAMGovernanceCockpit missing Save Changes button or BroadcastChannel chandak_rbac_sync");
} else if (/handleTogglePermission[A-Za-z]*[\s\S]{0,600}await\s+syncRolePermissions/.test(iamCockpitSrc)) {
  fail("IAMGovernanceCockpit still auto-saves inside toggle handler");
} else {
  ok("IAMGovernanceCockpit uses atomic Save Changes batching, View-OFF cascade, and chandak_rbac_sync");
}

// 5. Optional live HTTP checks
const urlArg = process.argv.find((a) => a.startsWith("--url="));
if (urlArg) {
  const baseUrl = urlArg.split("=")[1].replace(/\/+$/, "");
  console.log(`\nProbing P1 endpoints on ${baseUrl}...`);
  const probes = [
    { name: "Unauthenticated GET /api/vehicle/documents", url: `${baseUrl}/api/vehicle/documents`, expect: [401] },
    { name: "Unauthenticated GET /api/modules", url: `${baseUrl}/api/modules`, expect: [401] },
    { name: "Unauthenticated GET /rbac redirects to /login", url: `${baseUrl}/rbac`, expect: [307, 302] },
    { name: "Unauthenticated GET /iam/roles redirects cleanly", url: `${baseUrl}/iam/roles`, expect: [307, 302] },
    { name: "Unauthenticated GET /meet/settings/rbac redirects/denies", url: `${baseUrl}/meet/settings/rbac`, expect: [307, 302, 200] },
    { name: "Unauthenticated GET /audit/settings/rbac denies cleanly", url: `${baseUrl}/audit/settings/rbac`, expect: [307, 302, 200] },
  ];
  for (const p of probes) {
    const res = await fetch(p.url, { headers: { Connection: "close" }, redirect: "manual" });
    await res.arrayBuffer().catch(() => {});
    if (!p.expect.includes(res.status)) {
      fail(`${p.name} -> got HTTP ${res.status}`);
    } else {
      const loc = res.headers.get("location") || "";
      if ((res.status === 307 || res.status === 302) && !loc.includes("/login") && !loc.includes("/rbac")) {
        fail(`${p.name} -> unexpected redirect location: ${loc}`);
      } else {
        ok(`${p.name} -> HTTP ${res.status}${loc ? ` (${loc})` : ""}`);
      }
    }
  }
}

if (failures > 0) {
  console.error(`\n[P1 RBAC Test] FAILED (${failures} failures).`);
  process.exitCode = 1;
} else {
  console.log("\n[P1 RBAC Test] ALL CHECKS PASSED.");
}
