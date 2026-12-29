#!/usr/bin/env node
/**
 * CI Gate: Permanent Enterprise RBAC & Permission Governance Verifier
 *
 * Enforces:
 * 1. All module manifests conform to hierarchical RBAC & dependency standards.
 * 2. Zero permission fallback leaks (e.g., TRAVELER default, DMS "any" / view:true,
 *    TASK_WORKFLOW -> AMC leakage, View auto-expansion on Create/Edit/Delete).
 * 3. Critical server actions and API routes do not bypass caller RBAC/auth.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

let failures = 0;

function fail(scope, message) {
  console.error(`❌ [${scope}] ${message}`);
  failures++;
}

function readRel(relPath) {
  const full = path.join(rootDir, relPath);
  if (!fs.existsSync(full)) {
    fail("FILES", `Missing expected governance file: ${relPath}`);
    return "";
  }
  return fs.readFileSync(full, "utf8");
}

function assertAbsent(relPath, pattern, description) {
  const src = readRel(relPath);
  if (!src) return;
  if (typeof pattern === "string" ? src.includes(pattern) : pattern.test(src)) {
    fail(relPath, `RBAC regression detected — ${description}`);
  }
}

function assertPresent(relPath, pattern, description) {
  const src = readRel(relPath);
  if (!src) return;
  const ok = typeof pattern === "string" ? src.includes(pattern) : pattern.test(src);
  if (!ok) {
    fail(relPath, `Missing required safeguard — ${description}`);
  }
}

// 1. Manifest hierarchy & completeness check (9 modules)
const manifestsDir = path.join(rootDir, "lib", "modules", "manifests");
const manifestFiles = fs.existsSync(manifestsDir)
  ? fs.readdirSync(manifestsDir).filter((f) => f.endsWith(".manifest.ts")).sort()
  : [];

if (manifestFiles.length < 9) {
  fail("MANIFESTS", `Expected at least 9 module manifests, found ${manifestFiles.length}.`);
}

for (const file of manifestFiles) {
  const rel = path.join("lib", "modules", "manifests", file);
  assertPresent(rel, /submodules\s*:/, "Manifest must declare hierarchical submodules[]");
  assertPresent(rel, /code:\s*["']STANDARD["']/, "Manifest must declare STANDARD system role");
  assertPresent(rel, /defaultPolicies\s*:/, "Manifest must declare defaultPolicies");
}

// 2. Central dependency rules & no-implicit-VIEW-expansion guarantees
assertPresent(
  "lib/permissions/dependency-rules.ts",
  /validateFlatPermissionsAgainstManifest/,
  "Shared RBAC dependency engine must export validateFlatPermissionsAgainstManifest"
);
assertAbsent(
  "lib/permissions/index.ts",
  /endsWith\(["']_CREATE["']\)|\.endsWith\(["']_DELETE["']\)/,
  "Central permission expansion must not auto-grant _VIEW from CREATE/DELETE"
);
assertAbsent(
  "components/providers/PermissionsProvider.tsx",
  /endsWith\(["']_CREATE["']\)|\.endsWith\(["']_DELETE["']\)/,
  "Client permission expansion must not auto-grant _VIEW from CREATE/DELETE"
);
assertPresent(
  "components/providers/PermissionsProvider.tsx",
  /user_permission_versions/,
  "Client PermissionsProvider must subscribe to user_permission_versions for live revocation"
);

// 3. Zero privilege fallback / cross-module bypass checks
assertAbsent("hooks/useFleetPermissions.ts", /return\s+["']TRAVELER["']/, "useFleetPermissions must not default unassigned users to TRAVELER");
assertAbsent("hooks/useFleetPermissions.ts", /["']ROLE_ADMIN["']/, "useFleetPermissions must not treat ROLE_ADMIN as Super Admin");
assertAbsent("lib/dms/access.ts", /requireDesign\(["']any["']\)/, "dmsActor must not fall back to requireDesign('any')");
assertAbsent("lib/dms/access.ts", /\bview:\s*true\b/, "dmsActor must not hardcode view: true");
assertAbsent("lib/dms/access.ts", /\bexport:\s*true\b/, "dmsActor must not hardcode export: true");
assertAbsent("lib/actions/vehicle.ts", /ANTIGRAVITY_TEST_RUNNER/, "vehicle actions must not contain test-runner bypass");
assertAbsent("lib/actions/tickets.ts", /isUnassigned\s*=/, "ticket mutations must not allow unowned edits on unassigned tickets");
assertAbsent("app/api/copilot/poc-stream/route.ts", /poc-authenticated-test-caller/, "copilot poc-stream must require authenticated user");
assertAbsent("lib/budget/actions.ts", /supabaseAdmin\.rpc\(\s*["']budget_delete_project["']/, "budget deleteProject must not fall back to supabaseAdmin RPC");
assertAbsent("lib/budget/masters-actions.ts", /supabaseAdmin\.rpc\(\s*["']budget_delete_project["']/, "budget deleteProjectMaster must not fall back to supabaseAdmin RPC");
assertAbsent("app/amc/layout.tsx", /TASK_WORKFLOW/, "AMC layout must not inherit TASK_WORKFLOW entitlement");
assertAbsent("components/layout/MobileBottomNav.tsx", /modCode\s*===\s*["']AMC["']\s*&&\s*assignedModules\.includes\(\s*["']TASK_WORKFLOW["']\s*\)/, "MobileBottomNav must not inherit TASK_WORKFLOW entitlement for AMC");

// 4. Required API, table allowlist & DMS QA safeguards
assertPresent("app/api/revalidate-iam/route.ts", /401|403/, "revalidate-iam route must require authentication & permission");
assertPresent("app/api/masters/scopes/route.ts", /401|403/, "masters/scopes route must require authentication & permission");
assertPresent("app/api/sla/route.ts", /status:\s*403/, "SLA API must enforce 403 for callers lacking SLA_VIEW");
assertPresent("app/api/search/route.ts", /executeGlobalSearch/, "Global search route must delegate to executeGlobalSearch");
assertPresent("lib/repositories/search.ts", /getVisibleTasks/, "Global search repository must use scoped task repositories");
assertPresent("lib/repositories/search.ts", /hasModuleAccess/, "Global search repository must enforce per-module entitlement");
assertPresent("lib/actions/amc.ts", /isAmcTable/, "AMC actions must validate table name via allowlist");
assertPresent("lib/actions/masters.ts", /ALLOWED_MASTER_TABLES/, "Masters actions must validate table name via allowlist");
assertPresent("lib/actions/dms-core.ts", /fn_dms_qa_pending_folders/, "DMS QC queue must include fn_dms_qa_pending_folders");
assertPresent("Design_Tracking/src/components/DmsBinAndQcViews.tsx", /submitFolderQaDecisionAction/, "DMS QC queue UI must support folder QA verification decisions");

// 5. Verify no unguarded Admin fallback in permission matrix engine or guard
assertPresent(
  "lib/actions/module-rbac.ts",
  /saveUniversalModuleRbacBatchAction/,
  "Universal batch RBAC save action must exist"
);
assertPresent(
  "components/rbac/UniversalRbacConsole.tsx",
  /saveUniversalModuleRbacBatchAction/,
  "Universal RBAC console must save atomically via saveUniversalModuleRbacBatchAction"
);

// 6. Batch P0 security, storage proxy, direct-access & internal hook hardening checks
assertAbsent(
  "lib/auth/direct-access.ts",
  /adios-enterprise-secure-access-secret-2026|NEXT_PUBLIC_SUPABASE_ANON_KEY/,
  "direct-access token signing must never fall back to hardcoded strings or NEXT_PUBLIC_* keys"
);
assertPresent(
  "lib/auth/direct-access.ts",
  /sanitizeInternalPath/,
  "direct-access must sanitize redirect targets against open redirects"
);
assertPresent(
  "app/api/proxy-attachment/[id]/route.ts",
  /canAccessAttachmentTarget|canUserViewVehicles/,
  "proxy-attachment must enforce record-level authorization checks"
);
assertAbsent(
  "app/api/proxy-attachment/[id]/route.ts",
  /Cache-Control['"],\s*['"]public,/,
  "proxy-attachment must never serve authenticated documents with Cache-Control: public"
);
assertPresent(
  "lib/actions/attachments.ts",
  /canAccessAttachmentTarget/,
  "attachments server actions must enforce record-level authorization"
);
assertPresent(
  "app/api/mentions/route.ts",
  /status:\s*401|status:\s*403/,
  "mentions API must authenticate caller and validate record access"
);
assertPresent(
  "app/api/webhooks/event-worker/route.ts",
  /timingSafeEqual/,
  "event-worker webhook must verify signed bearer secret with timingSafeEqual"
);
assertPresent(
  "app/api/perf/route.ts",
  /SUPER_ADMIN/,
  "perf telemetry ingestion must restrict writes to authenticated Super Admins"
);
assertPresent(
  "app/api/migration/upload/route.ts",
  /DATA_MIGRATION_CREATE|DATA_MIGRATION_MANAGE/,
  "migration upload API must check RBAC migration permissions via lib/permissions"
);
assertPresent(
  "lib/actions/dependencies.ts",
  /requireAuthenticatedUserId/,
  "workspace/task dependency actions must verify authenticated caller and permissions"
);
assertPresent(
  "lib/actions/reports.ts",
  /requireReportCaller/,
  "report export actions must derive identity from server session rather than client userId"
);
assertPresent(
  "lib/actions/userPerformance.ts",
  /subordinateUserIds/,
  "user performance report action must verify self, HR/management perm, or subordinate scope"
);
assertPresent(
  "lib/actions/approvals.ts",
  /getVisibleRequirements|getVisibleTasks/,
  "approvals inbox action must use scoped repositories rather than org-wide service-role reads"
);
assertAbsent(
  "lib/actions/drawing-coordination.ts",
  /processDueDrawingCoordinationTasksAndSlaAction/,
  "internal/cron DMAC coordination functions must live in lib/dmac/coordination-internal.ts, not exported as Public Server Actions"
);
assertPresent(
  "lib/dmac/coordination-internal.ts",
  /processDueDrawingCoordinationTasksAndSlaAction/,
  "coordination-internal module must host internal DMAC coordination helpers"
);
assertPresent(
  "lib/actions/module-switcher.ts",
  /USERS_VIEW|IAM_VIEW|SUPER_ADMIN/,
  "module-switcher must restrict cross-user module lookups"
);
assertPresent(
  "lib/actions/users.ts",
  /USERS_VIEW|IAM_VIEW|SUPER_ADMIN/,
  "users dashboard actions must restrict cross-user lookups"
);
assertPresent(
  "lib/actions/iam.ts",
  /requireIamCaller|authError|!user/,
  "IAM helpers must verify authenticated caller"
);
assertPresent(
  "lib/actions/meet/masters.ts",
  /requireMeet\(["']MEET_VIEW["']\)/,
  "getMeetSettings must enforce MEET_VIEW"
);

// 7. Batch P1 RBAC collision, privilege escalation & UI consolidation invariants
assertAbsent(
  "lib/modules/manifests/dashboards.manifest.ts",
  /code:\s*["'](VIEW|DETAILS|EXPORT|SCHEDULE|CHAT|ADMIN)["']/,
  "DASHBOARDS manifest permissions must be DASH_* prefixed to prevent cross-module collision"
);
assertPresent(
  "lib/modules/manifests/dashboards.manifest.ts",
  /code:\s*["']DASH_ADMIN["']/,
  "DASHBOARDS manifest must declare DASH_ADMIN"
);
assertAbsent(
  "lib/actions/module-rbac.ts",
  /hasPermission\s*\(\s*user\.id\s*,\s*["']USERS_MANAGE["']\s*\)/,
  "authorizeAdmin must never allow global USERS_MANAGE to bypass per-module RBAC admin checks"
);
assertAbsent(
  "app/rbac/page.tsx",
  /["']USERS_MANAGE["']|["']ADMIN["']/,
  "/rbac page must never grant global access via USERS_MANAGE or bare ADMIN"
);
assertAbsent(
  "lib/budget/actions.ts",
  /["']ROLE_ADMIN["']|["']ADMIN["']/,
  "budget actions must never treat legacy ROLE_ADMIN/ADMIN as Super Admin"
);
assertAbsent(
  "lib/budget/manual-actions.ts",
  /["']ROLE_ADMIN["']|["']ADMIN["']/,
  "budget manual-actions must never treat legacy ROLE_ADMIN/ADMIN as Super Admin"
);
assertAbsent(
  "lib/budget/wizard-actions.ts",
  /["']ROLE_ADMIN["']|["']ADMIN["']/,
  "budget wizard-actions must never treat legacy ROLE_ADMIN/ADMIN as Super Admin"
);
assertAbsent(
  "lib/actions/vehicleRbac.ts",
  /globalRole\?\.code\s*===\s*["']ROLE_ADMIN["']/,
  "vehicleRbac must never treat ROLE_ADMIN as Super Admin"
);
assertAbsent(
  "lib/actions/module-switcher.ts",
  /fleet_role:\s*["']FLEET_STAFF["']|design_role:\s*["']DESIGN_COORDINATOR["']/,
  "assignUserModules must never auto-grant FLEET_STAFF or DESIGN_COORDINATOR write roles"
);
assertPresent(
  "lib/actions/designTracking.ts",
  /uma\.role_code\s*===\s*["']STANDARD["']/,
  "designTracking access list must honor canonical STANDARD role"
);
assertPresent(
  "app/api/vehicle/documents/route.ts",
  /isVehicleScoped\s*&&\s*\(!allowedVehicleIds\s*\|\|\s*allowedVehicleIds\.length\s*===\s*0\)/,
  "vehicle documents API must fail closed when vehicle_ids scope is empty"
);
assertPresent(
  "components/iam/IAMGovernanceCockpit.tsx",
  /Save Changes/,
  "IAMGovernanceCockpit must batch permission changes under Save Changes (zero per-click auto-save)"
);
assertPresent(
  "components/iam/IAMGovernanceCockpit.tsx",
  /chandak_rbac_sync/,
  "IAMGovernanceCockpit must broadcast chandak_rbac_sync on save"
);
assertPresent(
  "app/audit/settings/rbac/page.tsx",
  /UniversalRbacConsole/,
  "Audit RBAC page must use UniversalRbacConsole"
);
assertPresent(
  "app/meet/settings/rbac/page.tsx",
  /UniversalRbacConsole/,
  "Meet RBAC page must use UniversalRbacConsole"
);
assertPresent(
  "app/iam/roles/page.tsx",
  /redirect\(["']\/rbac["']\)/,
  "Legacy /iam/roles route must redirect to /rbac"
);

// 8. Batch P2 RLS, DB bloat & query bound invariants
assertPresent(
  "supabase/migrations/20261206000000_p2_rls_hardening.sql",
  /p2_backup_service_only/,
  "P2 RLS hardening migration must lock backup_* tables"
);
assertPresent(
  "supabase/migrations/20261206010000_p2_performance_indexes.sql",
  /idx_p2_task_comments_task_deleted_created/,
  "P2 performance index migration must index task_comments"
);
assertAbsent(
  "lib/actions/vehicle.ts",
  /return base64DataUrl;/,
  "vehicle.ts must not fall back to storing raw base64 blobs in DB"
);
assertPresent(
  "lib/repositories/requirements.ts",
  /canAccessRequirementRecord/,
  "getRequirementById must check record-level access directly without loading 1000 rows"
);

// 9. Batch P4: Dead code stay-removed guard, Archive migration, and universal app/api/** auth coverage
const retiredMustStayDeleted = [
  "app/meet/settings/rbac/MeetRbacClient.tsx",
  "lib/actions/meet/rbac.ts",
  "app/requirements/[id]/page.tsx.backup",
  "app/requirements/[id]/page_backup.tsx",
  "components/layout/DeploymentVersionBanner.tsx",
  "components/dashboard/panels",
  "components/amc/AMCAllocationModal.tsx",
  "components/amc/AMCContractsListTab.tsx",
  "components/amc/AMCOverviewTab.tsx",
  "components/amc/AMCExecutiveDashboard.tsx",
  "components/amc/AMCReportsHistoryTab.tsx",
  "components/amc/AMCSubscriptionsListTab.tsx",
];
for (const retired of retiredMustStayDeleted) {
  if (fs.existsSync(path.join(rootDir, retired))) {
    fail("CLEANUP", `Retired P4 artifact reappeared: ${retired}`);
  }
}

assertPresent(
  "supabase/migrations/20261206020000_p4_archive_obsolete_objects.sql",
  /CREATE SCHEMA IF NOT EXISTS archive/,
  "P4 archive migration must isolate obsolete backup/deprecated tables in archive schema"
);

// Scan every route handler under app/api/**/route.ts to ensure none are accidentally unguarded
const PUBLIC_OR_SIGNED_API_ROUTES = new Set([
  "app/api/version/route.ts",
  "app/api/build-info/route.ts",
  "app/api/health/route.ts", // public readiness probe (DB ping only, no tenant/PII data)
  "app/api/share/[token]/file/[itemId]/route.ts", // signed HMAC share session cookie + DB token
  "app/api/log-http-error/route.ts", // anonymous/authenticated telemetry logger with payload bounds
  "app/api/cron/audit-auto-run/route.ts",
  "app/api/cron/dmac-sla/route.ts",
  "app/api/cron/fleet-compliance-audit/route.ts",
  "app/api/cron/meet-jobs/route.ts",
  "app/api/cron/process-email-queue/route.ts",
  "app/api/cron/tat-escalation/route.ts",
  "app/api/webhooks/event-worker/route.ts", // bearer CRON_SECRET / SUPABASE_SERVICE_ROLE_KEY verified
  "app/api/scim/v2/Users/route.ts", // SHA-256 hashed SCIM 2.0 bearer token verified against public.scim_tokens
  "app/api/scim/v2/Users/[id]/route.ts", // SHA-256 hashed SCIM 2.0 bearer token verified against public.scim_tokens
  "app/api/scim/v2/Groups/route.ts", // SHA-256 hashed SCIM 2.0 bearer token verified against public.scim_tokens
  "app/api/scim/v2/ServiceProviderConfig/route.ts", // SHA-256 hashed SCIM 2.0 bearer token verified against public.scim_tokens
  "app/api/auth/saml/metadata/route.ts", // Public SAML 2.0 SP Metadata XML endpoint (zero private keys/PII)
  "app/api/auth/saml/status/route.ts", // Public non-secret login UI SSO capability flags
  "app/api/auth/saml/login/route.ts", // SP-initiated SAML AuthnRequest redirect with HMAC-signed RelayState
  "app/api/auth/saml/acs/route.ts", // Signed SAML 2.0 ACS POST callback verified via sealed Entra X.509 cert + XMLDSig
]);

function walkApiRoutes(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkApiRoutes(full, out);
    else if (entry.name === "route.ts") out.push(path.relative(rootDir, full).replace(/\\/g, "/"));
  }
  return out;
}

const apiRoutes = walkApiRoutes(path.join(rootDir, "app", "api"));
const AUTH_GUARD_RE = /getUser\s*\(|getCachedUser|getAuthenticatedUser|requireAudit|requireDesign|dmsActor|requireMeet|requireEmailAdmin|hasPermission|hasAnyPermission|fetchComplianceWorkspaces|fetchVehiclePortalDetailsAction|verifyCron|CRON_SECRET/;
for (const relRoute of apiRoutes) {
  if (PUBLIC_OR_SIGNED_API_ROUTES.has(relRoute)) continue;
  const src = readRel(relRoute);
  if (!AUTH_GUARD_RE.test(src)) {
    fail(relRoute, "API route lacks recognized server auth/permission guard and is not in PUBLIC_OR_SIGNED_API_ROUTES allowlist");
  }
}

// 10. Universal User Scope & Zero Cross-Scope Visibility Guards
assertPresent(
  "lib/permissions/module-users.ts",
  /export async function assertUsersHaveModuleAccess/,
  "module-users must export authoritative assertUsersHaveModuleAccess write validator"
);
assertAbsent(
  "lib/actions/workspaces.ts",
  /loadWorkspaceStakeholders\s*\(/,
  "fetchWorkspaceStakeholders must never union parent/ancestor workspace members upward"
);
assertAbsent(
  "lib/actions/tasks.ts",
  /ensureUsersInWorkspacePreservingRole/,
  "task assignee/watcher mutations must never silently auto-enroll out-of-scope users into workspaces"
);
assertAbsent(
  "app/workspaces/WorkspacesClient.tsx",
  /isSuperAdmin\s*\|\|\s*hasPermission\(['"]WORKSPACES_MANAGE['"]\)\s*\|\|\s*!parentWorkspace/,
  "Sub-workspace user picker must never bypass parent workspace filtering for Super Admin or fall back to allUsers"
);
assertAbsent(
  "app/requirements/[id]/page.tsx",
  /\.from\(['"]user_master['"]\)[^\n]*is_active/,
  "Requirement detail must use TASK_WORKFLOW scoped users instead of global user_master queries"
);
assertAbsent(
  "components/tickets/TicketRealtimeChat.tsx",
  /\.from\(['"]user_master['"]\)[^\n]*(department_id|role_id)/,
  "Ticket chat @mentions must use TASK_WORKFLOW scoped users instead of raw user_master queries"
);
assertAbsent(
  "lib/actions/masters.ts",
  /\.from\(["']user_master["']\)/,
  "fetchMastersByScope must use TASK_WORKFLOW scoped users instead of global user_master queries"
);
assertAbsent(
  "lib/actions/module-rbac.ts",
  /\.from\(["']workspaces["']\)\.select\(["']id,\s*name["']\)/,
  "module-rbac scope target lookup must select workspaces.workspace_name (workspaces.name does not exist)"
);
assertPresent(
  "lib/actions/module-rbac.ts",
  /\.from\(["']user_master["']\)[\s\S]{0,160}\.in\(["']id["']/,
  "module-rbac must scope user_master queries strictly to assigned user_module_access IDs"
);
assertAbsent(
  "lib/actions/module-rbac.ts",
  /\.from\(["']user_module_access["']\)\s*\.insert\(/,
  "module-rbac batch save must never silently onboard unassigned users into a module"
);
assertAbsent(
  "components/rbac/UserAccessAssignmentPanel.tsx",
  /filterMode\s*===\s*["']unassigned["']/,
  "UserAccessAssignmentPanel must never display an unassigned company-directory filter mode inside module RBAC"
);
assertAbsent(
  "app/budget/_components/admin.tsx",
  /Add a Chandak Workspace user/,
  "Budget AccessSettings must never list unassigned company users inside module RBAC"
);
assertAbsent(
  "lib/actions/designTracking.ts",
  /isGlobalAdmin\s*\|\|\s*usersWithModuleAccess\.has\(u\.id\)/,
  "fetchDesignWorkspaceUsersAction must never resurrect unassigned users via legacy tables or global roles"
);
assertAbsent(
  "lib/actions/vehicleRbac.ts",
  /isGlobalAdmin\s*\|\|\s*usersWithModuleAccess\.has\(u\.id\)/,
  "fetchFleetWorkspaceUsersAction must never resurrect unassigned users via legacy tables or global roles"
);
assertAbsent(
  "lib/actions/audit.ts",
  /\.from\(["']user_module_access["']\)\.insert\(/,
  "saveAuditUserAccessAction must never silently onboard unassigned users into AUDIT_LENS"
);

// 11. Email Recipient Policy (active user_master + @chandakgroup.com + Microsoft 365 account guard)
assertPresent(
  "lib/email/recipient-policy.ts",
  /CORPORATE_EMAIL_DOMAIN\s*=\s*["']@chandakgroup\.com["']/,
  "recipient-policy must enforce @chandakgroup.com corporate email domain"
);
assertPresent(
  "lib/email/recipient-policy.ts",
  /export async function evaluateEmailRecipients/,
  "recipient-policy must export evaluateEmailRecipients"
);
assertPresent(
  "lib/actions/notification-engine.ts",
  /evaluateEmailRecipients/,
  "notification-engine must filter email recipients via evaluateEmailRecipients"
);
assertPresent(
  "lib/actions/notification-engine.ts",
  /\.from\(["']user_master["']\)[\s\S]{0,180}\.eq\(["']is_active["'],\s*true\)[\s\S]{0,80}\.eq\(["']is_deleted["'],\s*false\)/,
  "notification-engine must filter recipients by is_active = true and is_deleted = false"
);
assertPresent(
  "lib/actions/notifications.ts",
  /evaluateEmailRecipients/,
  "notifications triggerExternalNotification must enforce evaluateEmailRecipients"
);
assertPresent(
  "lib/actions/email-queue.ts",
  /evaluateEmailRecipients/,
  "email-queue dispatcher must enforce evaluateEmailRecipients before SMTP delivery"
);
assertPresent(
  "lib/liaison/report-schedules.ts",
  /evaluateEmailRecipients/,
  "liaison scheduled report mailer must enforce evaluateEmailRecipients"
);

// 12. Liaison Daily Tracker, Global Status/Priority Masters & Performance Scope Guardrails
assertPresent(
  "lib/actions/liaison-daily.ts",
  /getModuleScopedUsers\(["']LIAISON["']/,
  "liaison-daily actions must resolve users strictly through LIAISON module scope"
);
assertAbsent(
  "lib/actions/liaison-daily.ts",
  /\.from\(["'](workspaces|sub_workspaces|tasks|subtasks)["']\)/,
  "liaison-daily must never query TASK_WORKFLOW workspaces or tasks tables"
);
assertAbsent(
  "lib/actions/liaison-daily.ts",
  /\.from\(["']user_master["']\)(?![^\n]*\.eq\(["']id["'],\s*user\.id\))/,
  "liaison-daily must never query global user_master pickers outside signed-in self lookup"
);
assertPresent(
  "lib/actions/liaison-daily.ts",
  /if\s*\(\s*!input\.extendOptIn\s*\)/,
  "requestLiaisonDateExtension must enforce explicit extendOptIn checkbox"
);
assertPresent(
  "lib/modules/manifests/liaison.manifest.ts",
  /LIAISON_DAILY_TRACKER_VIEW[\s\S]*LIAISON_PERFORMANCE_VIEW/,
  "liaison manifest must register LIAISON_DAILY_TRACKER_VIEW and LIAISON_PERFORMANCE_VIEW"
);
assertPresent(
  "app/share/[token]/page.tsx",
  /SNAPSHOT_PREFIX[\s\S]{0,200}readSnapshot\(token\)[\s\S]{0,200}LiaisonReportSnapshot/,
  "Liaison snapshot route must serve read-only LiaisonReportSnapshot via readSnapshot(token) (owner-approved no-login 30-day token)"
);
assertPresent(
  "lib/liaison/report-schedules.ts",
  /getModuleScopedUsers\(["']LIAISON["'][\s\S]{0,200}isCorporateEmailDomain/,
  "Liaison summary email builder must filter officers to scoped @chandakgroup.com users"
);

// 12b. Liaison Access and Roles mirrors the sidebar: one row per page, same label, own view permission
{
  const sidebar = readRel("components/layout/Sidebar.tsx");
  const nav = sidebar.slice(sidebar.indexOf("const liaisonNavGroups"), sidebar.indexOf("const auditNavGroups"));
  const pages = [...nav.matchAll(/label: "([^"]+)", href: "([^"]+)", icon: \w+, permission: "(\w+)"/g)].map((m) => `${m[1]} | ${m[2]} | ${m[3]}`);
  const manifest = readRel("lib/modules/manifests/liaison.manifest.ts");
  const matrix = manifest.slice(manifest.indexOf("submodules: ["), manifest.indexOf("defaultPolicies: {"));
  const rows = [...matrix.matchAll(/name: "([^"]+)",\s+description: "[^"]*",\s+routePath: "([^"]+)",(?:\s+isSensitive: true,)?\s+actions: \{\s+view: \["(\w+)"\]/g)].map((m) => `${m[1]} | ${m[2]} | ${m[3]}`);
  if (!pages.length || pages.join("\n") !== rows.join("\n")) {
    fail("LIAISON", `Access and Roles rows must match the Liaison sidebar.\nSidebar:\n${pages.join("\n")}\nRows:\n${rows.join("\n")}`);
  }
  // Permissions without a row are invisible to admins. Only the module entry and the hidden registers may have none.
  const catalogue = manifest.slice(manifest.indexOf("permissions: ["), manifest.indexOf("submodules: ["));
  for (const [, code] of catalogue.matchAll(/code: "(LIAISON_\w+)"/g)) {
    if (code === "LIAISON_VIEW" || /^LIAISON_(LETTER|DOC|PAYMENT|FOLLOWUP|RISK)(_|$)/.test(code)) continue;
    if (!matrix.includes(`"${code}"`)) fail("LIAISON", `${code} has no row in Access and Roles.`);
  }
}

// 12c. Org structure: managers change in one place, by the Super Admin only
assertPresent(
  "lib/actions/liaison-org.ts",
  /getModuleScopedUsers\(["']LIAISON["'][\s\S]*visiblePeople\(who\.viewer, rows\)[\s\S]*!canChangeManagers\(who\.viewer\)[\s\S]*assertUsersHaveModuleAccess\(["']LIAISON["']/,
  "Org structure must list LIAISON users only, apply visiblePeople before sending them, and check canChangeManagers before a change"
);
assertPresent(
  "lib/liaison/org-rules.ts",
  /canChangeManagers = \(v: OrgViewer\) => v\.isSuperAdmin;/,
  "Only a Super Admin may change managers (owner, 29 Dec 2026)"
);
assertPresent(
  "lib/actions/liaison-org.ts",
  /if \(!canViewAs\(who\.viewer\)\) return fail\(/,
  "Only a Super Admin may open Org structure as someone else"
);
assertPresent(
  "lib/actions/settings.ts",
  /MY_PROFILE_FIELDS = \["profile_photo", "department_id", "designation_id"\]/,
  "updateMyProfile must accept only the listed profile fields"
);
assertAbsent(
  "lib/actions/users.ts",
  /^\s*manager_id: (?:payload|managerId|resolvedManagerId)[^\n]*,\n\s*(?:reporting_level|level2_manager_id)/m,
  "saveUserAction must change managers through setUserManager, never inside the user update"
);
for (const f of ["lib/auth/saml-runtime.ts", "lib/auth/microsoft-graph.ts", "app/api/scim/v2/Users/route.ts", "app/api/scim/v2/Users/[id]/route.ts"]) {
  assertPresent(f, /takeManager\([\s\S]*linkManagerFromMicrosoft\(/, `${f}: a Microsoft update must link the manager through linkManagerFromMicrosoft`);
}

// 13. Chandak HOD Meet (HOD_MEET): scoped pickers, write validation, no cross-module reads
assertPresent(
  "lib/actions/hod-meet.ts",
  /getModuleScopedUsers\(["']HOD_MEET["'],\s*\{\s*entityScope:\s*\{\s*projectId/,
  "HOD Meet owner and helper pickers must read HOD_MEET users narrowed to the task's project"
);
assertPresent(
  "lib/actions/hod-meet.ts",
  /assertUsersHaveModuleAccess\(["']HOD_MEET["'],\s*\[input\.owner_id,\s*\.\.\.helperIds\][\s\S]{0,80}projectId:\s*input\.project_id/,
  "createHodTask must validate owner and helpers against HOD_MEET access to the project"
);
assertPresent(
  "lib/actions/hod-meet.ts",
  /assertUsersHaveModuleAccess\(["']HOD_MEET["'],\s*\[owner,\s*\.\.\.helpers\][\s\S]{0,80}projectId:\s*t\.project_id/,
  "updateHodTask must validate owner and helpers against HOD_MEET access to the project"
);
assertAbsent(
  "lib/actions/hod-meet.ts",
  /\.from\(["'](workspaces|sub_workspaces|tasks|subtasks|liaison_[a-z_]+)["']\)/,
  "HOD Meet actions must never read Task & Workspace or Liaison tables"
);
assertAbsent(
  "lib/actions/hod-meet.ts",
  /\.from\(["']user_master["']\)(?![^\n]*\.(eq\(["']id["']|in\(["']id["']))/,
  "HOD Meet must never list user_master globally (only look up names by id)"
);
assertPresent(
  "lib/modules/manifests/hod-meet.manifest.ts",
  /supportedTypes:\s*\["all",\s*"projects"\]/,
  "HOD Meet manifest must declare project scope"
);

// 14. Roles: changed by the Super Admin, or the person's L1 or L2, never by the person themselves (owner, 29 Dec 2026)
assertPresent(
  "lib/users/role-rules.ts",
  /if \(actor\.isSuperAdmin\) return true;\s*if \(!actor\.id \|\| actor\.id === person\.id\) return false;\s*return person\.manager_id === actor\.id \|\| person\.level2_manager_id === actor\.id;/,
  "canChangeRoleOf must allow only the Super Admin, L1 and L2, and never the person themselves"
);
assertPresent(
  "lib/actions/users.ts",
  /isCallerAdmin && roleGiven\)[\s\S]*whyRoleRefused\([\s\S]*changeUserRoleAction[\s\S]*whyRoleRefused\([\s\S]*inviteUserAction[\s\S]*whyRoleRefused\(/,
  "saveUserAction, changeUserRoleAction and inviteUserAction must check a role through whyRoleRefused"
);

if (failures > 0) {
  console.error(`\n[RBAC CI Check] FAILED with ${failures} violation(s).`);
  process.exit(1);
}

console.log(`[RBAC CI Check] All ${manifestFiles.length} manifests, ${apiRoutes.length} API routes & security invariants verified cleanly. PASSED.`);
process.exit(0);
