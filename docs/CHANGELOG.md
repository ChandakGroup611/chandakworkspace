# Changelog

All changes to the Chandak Workspace application will be documented in this file.

## Format

* Date
* Change ID
* Requested functionality
* Reason
* Modules affected
* Files changed
* Database changes
* API changes
* UI changes
* Business logic changes
* Security impact
* RBAC impact
* Performance impact
* Testing performed
* Regression testing performed
* Deployment status
* Rollback information

## Changes

* **Date:** 2026-12-09 | **Release:** Multi-Level Sub-Workspace Filtering & Requirement Sub-Workspace Dropdown Fix: Added shared arbitrary-depth workspace tree index (`lib/utils/workspace-tree.ts`), updated `generateWorkspaceReportData` (`lib/actions/workspace_reports.ts`), `fetchTasksByWorkspace`/`fetchAllTasks` (`lib/actions/workspaces.ts`), `ReportsClient.tsx`, and `TaskListViewClient.tsx` so `Workspace` filters show root Workspaces only while `Sub-Workspace` filters and table matching traverse all nested sub-workspace levels in tree order; fixed blank `<option>` labels (`sw.workspace_name` without `sw.name`) and stale sub-workspace selection reset in `"Where should the task go?"` modal (`app/requirements/[id]/page.tsx`, `TaskListViewClient.tsx`).

* **Date:** 2026-12-09 | **Release:** Scope & Parent-Aware System Master Uniqueness (`[approved]`): Replaced global/scope-only `UNIQUE` table constraints (`supabase/migrations/20261209170000_scope_aware_system_master_uniqueness.sql`) with active-only (`WHERE is_deleted = false`) partial unique indexes keyed by `(scope_id, parent_id, UPPER(TRIM(code)))` on child masters (`software_modules`, `software_submodules`, `issue_subtypes`, `ticket_subcategories`, `designations`) and `(scope_id, UPPER(TRIM(code)))` on top-level scoped masters (`departments`, `issue_types`, `ticket_categories`, `software_systems`, `status_master`, `priority_master`, `assets`); added matching `assertNoDuplicateMasterRecord` pre-checks in `lib/actions/masters.ts` (`saveMasterEntity`, `executeMasterMutation`, `bulkImportMasterRecords`) and filtered deleted parent dropdown rows in `app/masters/page.tsx`.

* **Date:** 2026-12-09 | **Release:** System Masters CRUD Fixes & Avatar Resilience: Added missing master tables (`assets`, `vendor_master`, `fleet_insurance_vendors`, `master_cities`, `master_industry_types`, `master_vendor_types`) to `ALLOWED_MASTER_TABLES`, removed invalid `scope_id`/non-UUID seed fallbacks, aligned `company_master` required `company_code` & columns (`app/masters/companies/page.tsx`), enforced required `department_id` on `designations` (`app/masters/designations/page.tsx`), removed HTML5 `required` trap on universal scope and fixed `priority_master`/`status_master` modal/table checks (`app/masters/page.tsx`), added error feedback on vendor sub-masters & departments (`app/masters/vendors/page.tsx`, `app/masters/departments/page.tsx`), and switched permission-gated writes in `lib/actions/masters.ts` to `supabaseAdmin` with non-blocking audit/notification logging; added automatic 2.5s retry and initials `onError` fallback for user avatars (`UserCell.tsx`, `Navbar.tsx`, `Sidebar.tsx`).

* **Date:** 2026-12-09 | **Release:** Design Masters Defaults, Requirement Lifecycle, Task Staged Attachments & Login Viewport Fix: Removed hardcoded defaults and synced building codes (`SL`) with immediate store-backed toolbar refresh across Design & Tracking Masters (`designMasterStore.ts`, `designTracking.ts`, `MastersSetupView.tsx`, master sub-views); fixed Requirement Draft save/reopen, section-wise inline edits, broken theme contrast (`bg-accent-soft`) & `₹` currency formatting, `<DialogDescription>` nested-div hydration warning, approval flow sign-off optionality, and Requirement ↔ linked Task UAT rollup (`app/requirements/**`, `components/requirements/**`, `TicketCreationWizard.tsx`, `TicketForm*.tsx`, `lib/actions/requirements.ts`, `lib/repositories/requirements.ts`, `lib/actions/tasks.ts`); fixed `canModifyAttachmentTarget` (`tasks.is_frozen` schema mismatch -> `status_master.is_closed`, `task_assignees` check) and two-row staged card layout + toast error reporting (`lib/security/attachment-access.ts`, `TaskExecutionController.tsx`); and tightened login card padding with `my-auto` scrolling so Sign in & Microsoft SSO stay visible above the fold (`app/login/page.tsx`, `LoginFormBackdrop.module.css`).

* **Date:** 2026-12-08 | **Release:** Design Task Isolation, Task UAT Fixes & Workspace Member Edit Fix (`[approved]`): Isolated Design Tasks strictly inside Design & Tracking (`supabase/migrations/20261208142134_isolate_design_tasks_from_workspace_tasks.sql` adding `DTK` sequence codes & triggers on `drawing_coordination_tracker`/`drawing_task_generations`, dropping FKs to `public.tasks`, and removing leaked `[Drawing ...]` workspace tasks; decoupled `lib/dmac/coordination-internal.ts`, `lib/actions/drawing-coordination.ts`, `lib/actions/dmac-drawings.ts`, `lib/actions/design-trash.ts`, `lib/actions/design-operations.ts`, `lib/actions/tasks.ts`, and `DrawingCoordinationTracker.tsx` mobile button wrapping); fixed Task creation/execution UAT issues (`TaskCreationWizard.tsx`, `TaskExecutionController.tsx`, `app/tasks/[taskId]/page.tsx`, `TaskActivityTimeline.tsx`, `TaskTimeLogs.tsx`, `lib/actions/tasks.ts` live refresh, toast confirmations, Checklist schema & Save controls, signed pending attachment uploads, key reconciliation & mobile bar layout; stopped `/login` `401` poll in `SystemMessengerNotifier.tsx`); and fixed Workspace / Sub-workspace member add/remove & priority deduplication (`lib/actions/workspaces.ts`, `WorkspacesClient.tsx`, `workspace-naming.ts`).

* **Date:** 2026-12-08 | **Release:** Universal Attachments, Design Task Delete & Sidebar Module Stability (`[approved]`): Unrestricted safe attachment formats across modules and `requirement-files` bucket (`supabase/migrations/20261208131500_allow_all_safe_attachment_formats.sql`, `lib/security/file-guard.ts`, `lib/security/attachment-access.ts`), switched task attachments to signed direct upload (`lib/actions/tasks.ts`), added View / Download / Edit / Remove controls for staged and saved attachments with RBAC symmetry (`TaskExecutionController.tsx`, `EnterpriseUploader.tsx`, `TicketFormERP.tsx`, `attachments.ts`), removed restrictive file picker `accept` filters (`MessageComposer.tsx`, `EvidenceVault.tsx`, `SOPKnowledgeCenter.tsx`), added Super Admin / `DESIGN_ADMIN` Design Task delete (`lib/actions/drawing-coordination.ts`, `DrawingCoordinationTracker.tsx`), and stabilized sidebar module label resolution (`ModuleSwitcher.tsx`, `Sidebar.tsx`).

* **Date:** 2026-12-08 | **Release:** DMS Index Groups Master (`[approved]`): Added department-scoped DMS Index Groups Master (`supabase/migrations/20261208093000_dms_index_groups_master.sql`, `lib/actions/dms-index-groups.ts`, `DmsIndexGroupsMasterView.tsx` at `/design/index-groups`), added `DMS_INDEX_GROUPS_MANAGE` RBAC permission (`design.manifest.ts`), multi-department + Common scoping, Clone group action, and per-field placement switches (`show_on_upload`, `show_in_list`, `show_in_detail`, `show_in_search`) wired into `DmsSplitIndexingWizard.tsx`, `DmsFolderRepository.tsx`, and `DmsDocumentPanel.tsx`.

* **Date:** 2026-12-08 | **Release:** Sign-in & Session Hardening (`[approved]`): Kept email/password Sign in enabled after sign-out and cleared `successMsg` on input (`app/login/page.tsx`); aligned `account-disabled` error param in `middleware.ts` and `app/login/page.tsx`; exempted `/share/`, `/auth/`, and `/verify-drawing/` from `ClientSessionManager` mount/401 redirects; signed out zero-module users before redirecting to `/login?error=no-module-access`; switched `/auth/callback` deep-link module resolution to `moduleOfPath()`; preserved `?next=` when clearing `?reason=`/`?error=`; deduplicated `/api/session/register` to once per browser session; removed unused `handleTriggerPasswordReset` simulator (`app/users/page.tsx`) and unused `components/auth/SessionManager.tsx`.

* **Date:** 2026-12-08 | **Release:** Organization Budget Sequential Reference Delete, Create Budget Flow & Select-Module Fixes: Added global sequential dependency delete (`lib/budget/delete-dependencies.ts`, `BudgetDependencyDeleteDialog.tsx`) across Budget Masters, Projects, Towers, Cost Heads, Schedules & Custom Fields with Super Admin fallback; replaced `/budget/create` with explicit project dropdown (`CreateBudgetProjectPicker.tsx`), removed inline "Or start a new project", and renamed initial budget from R1 to Original budget (revisions start at R1 on revise); fixed `/select-module` light-mode dark text override, double scrollbar (`overflow-x: clip`), and bottom preview card fit (`modules3d.css`, `select-module/page.tsx`); granted `AMC_ADMIN` entitlement to active Super Admins in `user_module_access`.

* **Date:** 2026-12-08 | **Release:** Design Drawing Trash Bulk Actions & Sidebar UX Polish: Applied pending migration `20261207153000_design_dependency_cascade_and_views.sql` (`delete_batches.purged_at`/`purged_by`), added multi-select checkboxes, Select all / Clear all, and bulk restore / bulk delete (`DesignTrashView.tsx`, `lib/actions/design-trash.ts`), permanently hid the desktop sidebar scrollbar while preserving scroll (`app/globals.css`, `Sidebar.tsx`, `.agents/rules/ui-standard.md`), highlighted the unclipped `26px` sidebar toggle arrow on the topbar divider with hover tooltips, and slowed the sidebar collapse/expand transition to `700ms`.

* **Date:** 2026-12-07 | **Release:** Design Register → Design Task → Cross-Department Handoff & Field-to-Field Audit (`[approved]`): Auto-creates linked Design Tasks at drawing upload (`createPreApprovalDesignTaskForDrawing`), adds Department Scope Transfer + Sender/Receiver Team assignment in Approval (`ReviewApprovalModal.tsx`, `reviewDrawingRevisionAction`), adds automatic `Received` status upon Receiver viewing (`recordReceiverDrawingViewedAction`), replaces flat tracker with Task-UI parity workspace (`DrawingCoordinationTracker.tsx` at `/design/tasks` & `/design/tracker`), fixes Return/Query-Revision sync + Transmittal receipt sync, and adds append-only `design_field_audit_logs` + unified diff inspection (`lib/design/field-audit.ts`, `RevisionHistoryLogs.tsx`, `supabase/migrations/20261207120000_design_task_handoff_field_audit.sql`, `design.manifest.ts`, `design-guard.ts`).

* **Date:** 2026-12-07 | **Release:** DMS Enterprise Folder CRUD, Transfers, Reports & Drawing Register Sort (`[approved]`): Added RBAC-gated DMS folder dependency preflight delete, parent-rename subtree propagation (`display_path`/`ltree path`), orphan external share auto-revocation + share history deletion (`supabase/migrations/20261207090000_dms_enterprise_crud_transfer_audit.sql`, `lib/actions/dms-enterprise.ts`, `DmsFolderModals.tsx`, `DmsShares.tsx`), folder/document transfers (`DmsTransferView.tsx` at `/design/dms-transfer`), DMS reports sub-module (`DmsReportsView.tsx` at `/design/dms-reports` under `Sidebar.tsx` `"DMS folders"`), workspace DMS notifications (`lib/dms/notify.ts`), selectable 3D folder colors + `List | Grid | Gallery` views + folder Info/Audit log (`Dms3dIcons.tsx`, `DmsFolderRepository.tsx`), and ascending Drawing Register code sort (`lib/actions/design.ts`, `DrawingRegister.tsx`).

* **Date:** 2026-12-06 | **Release:** Enterprise Recovery & Global SaaS Upgrade (Waves 1–4) (`[approved]`): Restored Chandak Messenger default workspace access & participant-only DM RLS (`20261206170000`), closed middleware/IAM/RBAC/requirements/budget/AMC/vehicle/meet/audit integrity gaps, added idempotent cron & email/webhook drain loops, eliminated Messenger N+1 queries + scoped Realtime listeners, added `GET /api/health` + Node regression suite (`tests/unit/wave_regressions.test.ts`), and shipped Wave 4 multi-tenant core (`20261206230000_wave4_tenant_core.sql` creating `tenants`, `tenant_outbound_webhooks`, `tenant_webhook_deliveries`, `scim_tokens`, `current_tenant_id()`, & backfilling `tenant_id` across 10 core tables), centralized tenant/locale/currency config (`lib/config/tenant.ts`, `lib/utils/date-utils.ts`), SCIM 2.0 `/api/scim/v2/{Users,Groups}`, HMAC-signed outbound webhooks (`lib/webhooks/outbound-dispatcher.ts`), authenticated `/api/openapi.json`, and `/settings/organization` (`[approved]`).

* **Date:** 2026-12-06 | **Release:** Task Workflow Status Change Comment & Activity Deduplication: Updated `lib/actions/tasks.ts` (`insertTaskCommentDeduplicated`, `changeTaskStatus` in-place trigger log enrichment & returned comment payload, `executeTaskBatchOperation` comment hydration without redundant `COMMENT` log on status transitions, `getTaskComments` `.eq('is_deleted', false)` filter), `components/tasks/TaskExecutionController.tsx` (`batchSavingRef` lock & `remarksHistory` ID deduplication), `components/tasks/TaskActivityTimeline.tsx` (collapsed historical duplicate trigger+manual `STATUS_CHANGE` entries & displayed transition remark), and `components/tasks/TaskListViewClient.tsx` (`inlineSavingRef` double-submit lock).

* **Date:** 2026-12-06 | **Release:** Chandak Meet Task Tracker — Critical Red Flags, Readiness Milestones, Target Date Revision Timeline & Weekly Digest Automation (`[approved]`): Applied migration `20261206133000_meet_task_tracker_core.sql` creating 8 `meet_tracker_*` tables, RLS policies, `tracker_mail_config` (`MONDAY 09:00` IST default), 6 `Meet` email templates, and 6 notification rules seeded from `22. All Sites -Red Flags - 17-Nov-2026.xlsx` (**41** Red Flags, **15** Milestones, **36** Sub-Items, **10** Sites/Tracks, **8** Action Teams, **9** Categories, **4** Impact SLA tiers); added `lib/meet/tracker-excel.ts`, `lib/meet/tracker-import-internal.ts`, `lib/meet/tracker-jobs-internal.ts`, `lib/actions/meet/tracker.ts`, `lib/utils/meet-email-config.ts`, `workers/meet_jobs.ts` automation wiring, `/meet/tracker` (`app/meet/tracker/page.tsx`, `TaskTrackerShell`, `RedFlagTableView`, `TrackerTimelineDrawer`, `TrackerMastersAndMailView`), and `Sidebar` / `MobileBottomNav` integration `[approved]`

* **Date:** 2026-12-06 | **Release:** Design Dedicated Masters, Module-Scoped Users, Department-Mapped Doc Types & Super-Admin Design Trash (`[approved]`): Created `20261206054928_design_dedicated_masters_and_doctype_departments.sql` and `20261206062305_design_trash_cascade_support.sql`; added `design_departments` & `design_statuses` dedicated Design masters (`lib/actions/design-masters.ts`, `DesignDepartmentAndUsersMasterView`, `DesignStatusMasterView`, `MastersSetupView`), scoped Design & DMS user pickers strictly to `DESIGN_TRACKING` (`lib/dmac/design-users-internal.ts`), updated `fn_dms_user_departments`, required Department & Design Department on user creation/module assignment (`UserInviteWizardModal`, `UserModuleAccessModal`, `users.ts`, `module-switcher.ts`), added `dms_doc_type_departments` + `is_common` department filtering across `DmsSplitIndexingWizard`, `DmsSearchView`, & `MastersSetupView`, and implemented Super-Admin-only Drawing Trash cascade + `/design/trash` recovery bin (`lib/actions/design-trash.ts`, `DesignTrashView`, `DesignTrashConfirmModal`, `DrawingRegister`, `ApprovalsReviewQueue`, `DesignTrackingHost`, `Sidebar`) `[approved]`

* **Date:** 2026-12-06 | **Release:** Microsoft Graph Lookup Diagnostics, Two-Pass Manager Sync & Invite Auto-Fetch Reliability (`[approved]`): Updated `lib/auth/microsoft-graph.ts` (`fetchGraphWithStatus`, `fetchMicrosoftUserByIdentifierDetailed` with `proxyAddresses`/`otherMails` fallback, `resolveSyncedManagersPass2`), `lib/actions/microsoft-identity.ts` (two-pass manager linking on bulk sync, `directoryReadStatus`/`directoryReadError` in `testMicrosoftConfigAction`, `syncCurrentSessionMicrosoftProfileAction`), `lib/actions/users.ts` (`inviteUserAction` surfacing `msPermissionDenied`/`msSyncWarning` & persisting `microsoft_id`/`user_principal_name`), `IdentityProviderForm.tsx` (blocking green success when `User.Read.All` is missing), `UserInviteWizardModal.tsx` (auto-lookup on Next/blur & visible permission errors), `app/users/page.tsx`, and `app/auth/accept/page.tsx` (`provider_token` fragment sync) `[approved]`

* **Date:** 2026-12-06 | **Release:** Dashboard Transaction & Respective Module Routing (`ISSUE 7`): Updated `lib/dashboard/metric-filters.ts` (`getModuleListHref`, `getDashboardDrilldownHref`, `Sub Tasks` `parentTaskId` resolution), `lib/actions/dashboardMetrics.ts`, `ExecutiveKPIWidget`, `ChartWidget`, `DashboardCommandCenter`, `DataTableWidget`, `DepartmentalHealthWidget`, and `PerformanceWidget` so Workspace Home module tiles route directly into their respective modules (`/workspaces`, `/workspaces/tasks`, `/requirements`, `/tickets`) and operational slices route to new workspace-scoped `/deliverables` (`TASK_WORKFLOW`, no `DASHBOARDS` module switch/block) with Sidebar/MobileBottomNav highlighting; fixed `?workspaceId=`/`?entityType=` (`workspaces`), `?type=sub_tasks`/`?slice=` (`tasks`), `?slice=` (`tickets`, `requirements`), and `?id=` (`DrawingRegister`, `FleetDeskHost`) deep-links.

* **Date:** 2026-12-06 | **Release:** Playwright E2E Runner & RBAC Stabilization Specs: Installed `@playwright/test@1.55.1` in `devDependencies` (aligned with `playwright` override), updated [playwright.config.ts](file:///d:/adios/tests/e2e/playwright.config.ts) (`PW_CHANNEL` / Chrome fallback and gated `PW_VIDEO`), and added `tests/e2e/rbac-stabilization.spec.ts` verifying unauthenticated API/route fail-closed enforcement, `/login` + `/manifest.webmanifest` viewport responsiveness (`1440×900` and `375×812`), and non-admin `/rbac` route denial `[approved]`

* **Date:** 2026-12-06 | **Release:** Batch P4 Dead-Code Cleanup, Schema Archival, Applied Pending Migrations & Blocking CI Governance: Verified zero references and removed 19 dead files (`app/meet/settings/rbac/MeetRbacClient.tsx`, `lib/actions/meet/rbac.ts`, `app/requirements/[id]/page.tsx.backup` & `page_backup.tsx`, duplicate `components/layout/DeploymentVersionBanner.tsx` from `WorkspaceShell.tsx`, `components/dashboard/panels/*`, and unreferenced `components/amc/*` tabs/modals); created and applied `20261206020000_p4_archive_obsolete_objects.sql` isolating 12 `backup_*_20261119` tables and 2 `deprecated_sub_*` tables inside private `archive` schema while dropping 2 unused sub-workspace views; verified, corrected (`text[]` & `role_code` PK in `20261205193000`, idempotent `DROP POLICY IF EXISTS` in `20261206000000`), and applied all pending P0–P4 migrations (`20261205180000`–`20261206020000`) to live Postgres + `schema_migrations`; expanded `scripts/ci-rbac-checks.mjs` with full `app/api/**` auth-guard coverage & retired-file checks, added `scripts/access-audit/test-p4-universal-matrix.mjs`, fixed `scripts/scan-api-contracts.ts --check` (`0` mismatches across 195 routes), wired `npm run ui:check` & `scan-api-contracts --check` as blocking gates in `.github/workflows/deploy.yml` (retiring `[express]` bypass), and updated permanent governance docs (`ACCESS_RULES.md`, `SYSTEM_INVENTORY.md`, `MODULE_DEPENDENCY_MAP.md`) `[approved]`

* **Date:** 2026-12-06 | **Release:** Batch P3 Universal UI/UX Standardization & Zero UI-Audit Errors: Reduced `tools/ui-audit.mjs` baseline from 1,122 errors across 97 files down to **0 errors across all 902 files** (and eliminated all 25 `backdrop-blur-*` modal/sticky-bar occurrences); converted Design Tracking (`Dms3dIcons`, `DesignNotificationCenterView`, `DmsBinAndQcViews`, `DmsDocumentPanel`, `RevisionCompareView`, `DrawingCoordinationMastersView`), Chandak Meet & Room Display (`RoomDisplayClient`, `InstantCallRoomClient`, Teams links, QR/notes/meeting modals), Audit Lens (49 module/chart/modal files + `exportUtils.ts` toast replacement), Copilot/Voice/Messenger, Tasks/Requirements/IAM/Settings, Dashboard (`DashboardCommandCenter`), and Budget (`list/page.tsx`, `BudgetLearningGuide`, `page-data.tsx`) to UDS theme CSS variables (`--chart-*`, `--status-*`, `--risk-*`, `--accent-*`, `color-mix`), `confirmAction` async confirmations, solid accessible card states, mobile-wrapping action bars, and ARIA-labeled icon buttons while preserving all Dashboard analytics and charts; verified via `ui-audit.mjs --fail`, `ci-rbac-checks.mjs`, ESLint (112 files, 0 errors), scoped `tsc --noEmit`, production `next build --webpack`, and live multi-viewport Chrome checks (`1440×900`, `820×1180`, `375×812`) `[approved]`

* **Date:** 2026-12-05 | **Release:** Batch P2 Database RLS Hardening, Indexing & Query/Payload Optimization: Created `20261206000000_p2_rls_hardening.sql` fixing the `SECURITY DEFINER` `current_user = 'postgres'` bypass in `fn_is_super_admin()` (plus stripping `ROLE_ADMIN`/`app_metadata` bypasses from `is_super_admin()`, `can_see_workspace()`, and `fn_meet_is_admin()`), locking all 12 `backup_*` tables, replacing permissive `{public}` `true` policies with least-privilege `authenticated`/`service_role` rules, and populating explicit RLS policies across all 98 zero-policy tables; created `20261206010000_p2_performance_indexes.sql` adding 60+ missing FK and hot-path indexes (`task_comments`, `task_notifications`, `tasks`, `sub_tasks`, `tickets`, `messenger_*`, `trip_plans`, `dms_*`, `audit_*`, `meet_*`, `budget_*`); replaced single-row `getRequirementById` 1,000-row scan, batched `compliance.ts` & `design-operations.ts` N+1 loops, parallelized & bounded `dashboardMetrics.ts` + `audit.ts`, and removed base64 DB fallbacks in `vehicle.ts` & `tasks.ts`; added `scripts/access-audit/test-p2-rls-perf.mjs` `[approved]`

* **Date:** 2026-12-05 | **Release:** Batch P1 Universal RBAC Consolidation, Prefix Collision & Escalation Closure: Renamed Dashboards module permissions from bare codes (`VIEW`/`DETAILS`/`EXPORT`/`SCHEDULE`/`CHAT`/`ADMIN`) to `DASH_*` with idempotent migration `20261205193000_dashboards_prefixed_permissions.sql` and live backward-compatible loader normalization; removed cross-module `USERS_MANAGE` escalation from `authorizeAdmin()`, `/rbac`, and `Sidebar`; stripped legacy `ROLE_ADMIN`/`ADMIN` global Super Admin bypasses from Budget (`actions`, `manual-actions`, `wizard-actions`), `vehicleRbac`, auth callback, and requirements approvals; hardened `vehicle.ts` document write scoping + `/api/vehicle/documents` empty `vehicle_ids` fail-closed handling; aligned `assignUserModules()`, `saveUserModuleAccessAction()`, `/api/modules`, `PermissionsProvider`, and `middleware.ts` (`CHANDAK_MESSENGER`); refactored `IAMGovernanceCockpit` to atomic `Save Changes` batching with full CRUD/Approve/Export View-OFF cascade and `chandak_rbac_sync` broadcast; consolidated `/meet/settings/rbac`, `/meet/admin?section=roles`, `/audit/settings/rbac`, `/iam/roles`, and `AccessMatrixClient` onto `UniversalRbacConsole` standards; expanded `scripts/ci-rbac-checks.mjs` and added `scripts/access-audit/test-p1-rbac.mjs` `[approved]`

* **Date:** 2026-12-05 | **Release:** Batch P0 Critical Security, Storage Proxy & Server Action Hardening: Removed open `?storage_url=storage:` traversal and cross-record leaks in `/api/proxy-attachment/[id]` and `lib/actions/attachments.ts`, forced `attachment` + `X-Content-Type-Options: nosniff` + `Cache-Control: private, no-store` on served documents, migrated AMC attachments to signed URLs/authenticated downloads with `20261205190000_storage_private_buckets.sql` setting 4 non-profile storage buckets private (`public = false`); removed fallback signing secrets and open-redirect vectors in `lib/auth/direct-access.ts`; authenticated and authorized `/api/mentions`, `/api/webhooks/event-worker`, `/api/perf`, `/api/migration/upload`, `/api/log-http-error` (rate limit/truncation), and server actions (`dependencies.ts`, `reports.ts`, `approvals.ts`, `userPerformance.ts`, `messenger.ts`, `migration.ts`, `workspaces.ts`, `module-switcher.ts`, `users.ts`, `iam.ts`, `meet/masters.ts`); moved internal/cron DMAC hooks out of `"use server"` into `lib/dmac/coordination-internal.ts`; expanded `scripts/ci-rbac-checks.mjs` and added `scripts/access-audit/test-p0-security.mjs` `[approved]`

* **Date:** 2026-12-05 | **Release:** Email-Only User Invite Microsoft Auto-Fetch & Extended As-Is Profile Fields: Updated `inviteUserAction` and `UserInviteWizardModal` so admins only need to enter a user's corporate email (Full Name optional), automatically fetching & inserting all available Microsoft Entra ID details + reporting manager + profile photo as-is via central Graph keys; added `20261205180000_user_master_microsoft_fields.sql` (`employee_id`, `employee_type`, `street_address`, `city`, `state`, `postal_code`, `country`, `preferred_language`, `usage_location`, `mail_nickname`, `ms_manager_name`, `ms_manager_email`, `ms_account_enabled`), exposed all synced Microsoft fields in `getVisibleUsers`, `/users`, `/users/[id]`, and `/profile` `[approved]`

* **Date:** 2026-12-05 | **Release:** Central Microsoft Entra / 365 Configuration & As-Is Profile Sync: Shifted Azure AD / Microsoft keys & Test Connection from Chandak Meet Settings (`/meet/admin?section=teams`) into Global System Settings → Microsoft & identity (`/settings/identity`), pre-seeding legacy keys seamlessly while keeping Teams/Outlook/Messenger/Tickets reading from central `getAzureCredentials()`; sealed all stored keys at rest with AES-256-GCM (`sealIdentitySecret`/`unsealIdentitySecret`) behind a write-only UI vault (zero keys returned to browser or DOM Inspect); removed `Teams & Azure Keys` from the Meet sidebar and legacy `MeetAzureConfigCard`/`azure-config.ts`; added app-only Microsoft Graph directory lookups, bulk `Sync User Profiles Now`, admin `Fetch from Microsoft` (`/users/[id]`), and self-service `Sync from Microsoft` (`/profile`) syncing user profile attributes & photos as-is into `user_master` without altering RBAC/modules | **Status:** Ready for Deployment

* **Date:** 2026-12-05 | **Release:** Secondary UI Polish (Shell Navigation, Tickets Reports, Design Analytics, Meet Rooms & AuditLens Operations): Tokenized mobile/sidebar app tiles (`Sidebar`, `MobileBottomNav`), Tickets Reports (`ResultCount`, semantic focus rings, ARIA labels), Design Intelligence/Consultant Performance/SLA Calendar (`MetricStrip`, `UniversalFilterBar`, semantic statuses), Meet Session/Join/Room Display accessibility & `confirmAction`, and AuditLens operational view CSS tokens (`MyWork`, `CorrectiveActions`, `Engagements`, `EvidenceVault`, `AuditPlan`, `FindingsManager`, `ContinuousAnalytics`) | **Status:** Ready for Deployment

* **Date:** 2026-12-05 | **Release:** Universal RBAC Standardization & Universal UI/UX Design System (UDS) Rollout: Standardized 9-module RBAC registry, hierarchical dependency auto-enforcement, Supabase Realtime permission sync, closed module/API authorization gaps, and DMS closed-folder QA queue (`fn_dms_qa_pending_folders`); established UDS kit (`PageContainer`, `UniversalPageHeader`, `UniversalFilterBar`, `ResultCount`, `MetricStrip`, `AppPagination`, page templates) and migrated Design Tracking, Task Workflow, Tickets, Requirements, AMC, Chandak Meet, Organization Budget & Vehicle Desk screens onto UDS semantic tokens | **Commits:** `0e51c60a`, `88fe59e9`, `7dfb7cc7`, `09c38c5a` | **Status:** Live on Production (`https://chandakgroup.tech`) [approved]

* **Date:** 2026-12-04 | **Release:** Design Approval UX & Coordination Task Sync: Display complete drawing specifications (Project, Building/Tower, Floors, Package/Sub-package, Consultant, Ref No., Type, Dates, View/Download sheets) + inline drawing sheet preview beside preserved `Code A–D` review options (`Review code *` label, selection badge, auto-scroll/highlight), and active workspace + member assignee fallback (`resolveWorkspaceAndAssignee`) eliminating `Assignment Violation` on approved drawing task generation | **Commits:** `10e42dde`, `b728892c`, `f46a567d` | **Status:** Ready for Deployment

* **Date:** 2026-12-04 | **Release:** Security Dependency Patch (`dompurify@3.5.1`), DMS Optional Document Reference Number (`dms_documents.reference_number`, wizard input, details/edit panel, table column & search), and Master-Driven Drawing Upload Cascade (`design_packages` ↔ `dmac_departments`, seeded sub-packages & consultants, project/tower/package/sub-package/consultant dropdown cascade) | **Commits:** `429d38fc`, `9345a442`, `e34e1754` | **Status:** Ready for Deployment [approved]

* **Date:** 2026-12-04 | **Release:** Enterprise RBAC Isolation, Design DMS Security/QA/Multi-Upload, Navigation & Date Consistency: Strict SuperAdmin & module entitlement isolation (API + Edge middleware + SSR layouts + UI nav), closed-by-default DMS folder permissions + inheritance + QA pending-vs-completed lifecycle, optional Document Number + `<size> | <N Pages>` + 1-record-per-file multi-upload, unified highlighted Back buttons + list filter/page/scroll preservation + dashboard routing, virtualized/single-branch list performance optimization, and IST date normalization & schedule save UX across Tasks, Tickets, Requirements, and Workspaces | **Commits:** `8e565622`, `7b6097cd` | **Status:** Ready for Deployment [approved]

* **Date:** 2026-12-02 | **Release:** Chandak Audit Lens (`AUDIT_LENS`) Enterprise Integration (Phases 1 & 2): 21 live RLS-enabled `audit_*` Supabase tables + 3 storage buckets (`sop-originals`, `evidence-vault`, `audit-reports`), `/audit` (18 sections) + `/audit/settings/rbac` + `/api/audit/upload` (View/Download + SHA-256), `AUDIT_LENS` module manifest & multi-scope RBAC (`all`, `departments`, `projects`, `departments_projects`) across Invite Wizard & User Access modals | **Commit:** `023978a4` | **Status:** Ready for Deployment [approved]

* **Date:** 2026-11-28 | **Release:** DMS Enterprise Stabilization (Phases 1–3 & 6): RLS USING(true) policy removal, is_private enforcement, value_json Share Settings, Split PDF Set (pdf-lib), bulk QC RPC & CSV RBAC fixes, URL deep-linking & Back/Forward, move-lock & target doc-type guards, SQL folder pagination (>1,000 docs), and optimized fn_dms_search [approved]

* **Date:** 2026-11-28 | **Release:** Design & Tracking Enterprise Enhancement (14 Phases — Releases 1–4), DMS Approvals & Group Sharing, Live Tender Matrix, Expected Deliverables & Cockpit, Live Transmittals, SLA Pause/Resume & Holiday Calendar, Design Notifications, Consultant Scorecard & Design Intelligence | **Status:** Ready for Deployment [approved]

* **Date:** 2026-11-23 | **Release:** Scoped Super Admin Module & Dashboard Entitlements: Allow granular scoping of operational modules and specific dashboards for Super Admins in User Master while preserving universal access for unconfigured Super Admins; update getDashboardAccess to enforce configured dashboard keys, update can() and getModuleRole() in central RBAC, and align module-switcher and route gates to respect user_module_access | **Status:** Ready for Deployment [approved]

* **Date:** 2026-11-22 | **Release:** Record lifecycle standard (create → list → view → edit in the same form): shared record kit (components/ui/record); Meet series details tab + full edit page; tickets and requirements shown/edited in their intake form; budget versions viewable in the 6-step wizard; Design RFIs, transmittals and drawings view/edit; SLA rules view, holiday edit; learning courses view; masters view; post-create landing with highlight; standard in docs/ui-standards/record-lifecycle.md | **Commit:** `473f45e2` | **Status:** PASS (Verified Live) [approved]

* **Date:** 2026-11-22 | **Release:** Module-by-Module RBAC Navigation & Multi-Module RBAC Cockpit: Expose dedicated module RBAC navigation directly in sidebar for Chandak Meet (/meet/settings/rbac), Vehicle Desk (/vehicle/rbac), Design Tracking (/design/rbac), Organization Budget (/budget/admin/access), and Dashboards (/rbac?module=DASHBOARDS); created universal ModuleRbacManager component with live 7-module switcher, canonical STANDARD role inspection, real-time diff detection, and manifest default reset; added route redirects for all manifest declared rbacAdminRoutes | **Commit:** `f2508d4f` | **Status:** PASS (Verified Live) [approved]

* **Date:** 2026-11-22 | **Release:** Master RBAC Architecture (Central User Management + Dynamic Module-Wise RBAC + Auto Sync Engine): Dynamic manifest discovery scanner across 7 modules (Meet, Tasks, Vehicle, Design, Budget, Dashboards, AMC), mandatory canonical STANDARD role rollout with dual-read zero downtime aliasing, policy versioning & customization tracking, safe idempotent sync engine with override preservation, dedicated module RBAC route (/meet/settings/rbac), and enhanced central invitation wizard with module-specific role & scope assignment | **Commit:** `0a7afa7a` | **Status:** Committed to develop [approved]
* **Date:** 2026-11-22 | **Release:** AMC & Subscription Restructuring: dedicated record listing with explicit View/Edit/Renew/History/Delete action buttons, interactive record click triggers, AppTableContainer mobile wrapping, unified 4-step AMC and 3-step Subscription modals with 100% Create/View/Edit state parity (solution line-items, tax calculations, payment milestones, document view/download), and Contract Dossier overview tab | **Commit:** `3a7d1027` | **Status:** Committed to develop [approved]
* **Date:** 2026-11-22 | **Release:** Global Navigation & Budget Visibility: added Budget Masters and Organization Budget directly to main sidebar and module sidebars (Sidebar.tsx), Budgets Registry navigation, and mobile bottom navigation tabs (MobileBottomNav.tsx) | **Status:** Ready for Deployment
* **Date:** 2026-11-22 | **Release:** Security upgrade: Next.js updated from 16.4.3 to 16.4.6 (with agentUpgrade: 'security') resolving Next.js security advisory | **Commit:** `2af4d464` | **Status:** PASS (Verified Live) [approved]
* **Date:** 2026-11-22 | **Release:** AMC & Subscription modular restructuring (decomposed monolithic page into Overview, AMC Contracts, Subscriptions, and Reports tabs with URL state; dedicated AMC creation modal with linewise/headwise pricing & Subscription modal with seat utilization tracking; tailored Contract Detail Drawer) and Audit Trail enhancement (rich event cards and diffs across Tickets, Requirements, AMC, and Subscriptions) | **Commit:** `c129d39c` | **Status:** PASS (Verified Live) [approved]

* **Date:** 2026-11-21 | **Release:** Requirements module enhancement (SC1 Requirements List layout optimization, multi-select filters, date modes Created/Due/Both, interactive KPI summary cards, active removable chips, overdue indicators, saved filters with edit option; SC2 Requirement Reports parity with Tasks & Tickets: row selection, select-all across pages, column chooser with persistence, Excel/PDF exports with scope indicator; field-level activity history audit trail; deterministic context-preserving return navigation) | **Status:** Ready for Deployment
* **Date:** 2026-11-21 | **Release:** Ticket and Task remark modal & non-blocking update hardening (resilient try/catch wrappers on side-effects, structured return values, unassigned ticket permissions alignment, and status change remark popup dialog) | **Commit:** `d5b0c640` | **Status:** PASS (Verified Live) [approved]
* **Date:** 2026-11-21 | **Release:** Ticket Tracking enhancement (SC1 Tickets List compact layout, date modes Created/Due/Both, interactive KPI cards, multi-select filters, active removable chips, overdue indicators; SC2 Ticket Reports parity with Workspace Tasks Report: row selection, select-all across pages, column chooser, Excel/PDF export with scope indicator; field-level activity audit trail with old vs new values; Back to Reports state preservation) and Universal Multi-Module Global Search (Vehicles, Meet, Budget, Tickets, Tasks, Requirements) | **Status:** Verified
* **Date:** 2026-11-21 | **Release:** Organization Budget overhaul: Executive portfolio dashboard, project evolution timeline, masters module CRUD (Projects, Towers, Cost Heads, Contractors, Tax Slabs), dynamic master-based forms, Period & Dates logic (Financial Year FY 2026–27, Quarters Q1–Q4, cutoff dates), "Original Baseline Budget" vs "Revision" terminology, dedicated Budgets Registry list page (/budget/[projectId]/budgets), and Edit Budget Details without versioning overhead | **Status:** Ready for Deployment
* **Date:** 2026-11-20 | **Release:** Chandak Meet go-live fixes: 28 broken user/point joins (My Work, sessions, MoM, rooms, reports, notes), decisions schema mismatch (record/supersede/note->decision), confidential-meeting and personal-note scoping, task-level confidentiality in requireMeet, email links to site URL, /api/cron/meet-jobs (reminders, room no-show release, overdue SLA escalation), npm run test:meet-queries (150/150) | **Commit:** `53f4964f` | **Status:** PASS (Verified Live) [approved]
* **Date:** 2026-11-19 | **Release:** WP-R Hostinger Resource Usage Reduction (R1-R7) & Notification Coalescing: R1 background polling backoff (version 10m, session 5m, tickers 10-30s, paused when hidden), R2 link prefetch disable on navigation, R3 vehicle cutout bounded queue & unoptimized images, R4 event loop idle sleep, R5 nice/ionice deploy priority & orphan process tracking, R6 crawler bot block & sliding-window rate limit, notification coalescing on simultaneous task & executive updates | **Commit:** `21e5fc8a` | **Status:** PASS (Verified Live)
* **Date:** 2026-11-19 | **Release:** WP-E HTTP Errors (403/404/405) Permanent Resolution: E0 hardened deploy hook with HMAC headers & non-guessable path, E1 app_http_errors logging table & browser reporter, E2 deploy version skew prevention with fixed encryption key & 7-day static chunk retention, E3 ROUTES.md contract with proper 405 JSON on all routes, E4 dead link elimination with CI gate, E5 friendly access restricted UI with access request trigger | **Status:** [approved] MASTER PROGRAMME WP-E
* **Date:** 2026-11-19 | **Release:** Security hardening: CRON_SECRET auth on all cron routes (A.4), vehicle create session check (A.3), scoped test modes & is_test isolation (A.2) | **Commit:** `182dee80` | **Status:** PASS (Verified Live)
* **Date:** 2026-11-18 | **Release:** One-time automated governance pipeline setup (6-8 min deployment, 6 parallel gates, exact commit verification, atomic release rollback) | **Status:** [approved] Verified


* **Change ID:** MESSENGER-001 (Universal Chandak Messenger Live Communication Platform)
* **Date:** 2026-10-30
* **Requested functionality:** Develop Chandak Messenger universally accessible from the top navbar near the notification trigger across all modules; implement WhatsApp-style live messaging, 1-on-1 direct chat, team groups, @mentions, voice notes, attachments with dual View & Download compliance, emoji reactions, and live unread badge counters with auto-population of all workspace users from `user_master`.
* **Reason:** Provide unified, single-platform workplace communication across all Chandak Workspace operations without forcing users to leave active workflows.
* **Modules affected:** Universal across all modules; Header Navbar (`components/layout/Navbar.tsx`), new Messenger module (`components/messenger/*`, `lib/actions/messenger.ts`).
* **Files changed:** `supabase/migrations/20261030110000_chandak_messenger_core.sql`, `lib/actions/messenger.ts`, `components/messenger/ChandakMessengerTrigger.tsx`, `components/messenger/ChandakMessengerDrawer.tsx`, `components/messenger/ConversationList.tsx`, `components/messenger/ConversationView.tsx`, `components/messenger/MessageComposer.tsx`, `components/messenger/NewChatModal.tsx`, `components/messenger/NewGroupModal.tsx`, `components/messenger/GroupInfoModal.tsx`, `components/messenger/AttachmentPreviewModal.tsx`, `components/layout/Navbar.tsx`, `scripts/test-messenger-e2e.js`, `scripts/deploy.js`, `docs/CHANDAK_MESSENGER_SPECIFICATION.md`, `docs/SYSTEM_INVENTORY.md`, `docs/CHANGELOG.md`.
* **Database changes:** Created `messenger_conversations`, `messenger_participants`, `messenger_messages`, `messenger_reactions`, automated preview update trigger `tr_messenger_message_insert`, RLS policies, and added tables to `supabase_realtime` publication.
* **API changes:** Added Server Actions in `lib/actions/messenger.ts` (`fetchWorkspaceUsersForMessenger`, `fetchMessengerConversations`, `getOrCreateDirectConversation`, `createGroupConversation`, `fetchMessengerMessages`, `sendMessengerMessage`, `markConversationAsRead`, `togglePinConversation`, `toggleMessageReaction`, `deleteMessengerMessage`, `getMessengerTotalUnreadCount`, `addGroupMembers`, `leaveGroupConversation`).
* **UI changes:** Added universal `<ChandakMessengerTrigger />` with real-time unread counter badge in Navbar; WhatsApp-style 2-column drawer/modal with conversation list, search, filter tabs, active conversation feed with bubble messages, @mentions, voice note player, staged attachments, and modal previewer.
* **Business logic changes:** Enforced canonical user pair ordering `(direct_user1_id, direct_user2_id)` ensuring single direct chat between colleagues; group creator assigned `admin` role.
* **Security impact:** Zero unauthorized access. Strictly enforced RLS ensuring users only see and post to conversations where they are participants.
* **RBAC impact:** Registered `CHANDAK_MESSENGER` in `modules_master` and permissions `MESSENGER_ACCESS`, `MESSENGER_SEND`, `MESSENGER_GROUP_CREATE`, `MESSENGER_GROUP_MANAGE`.
* **Performance impact:** Composite B-tree indexes on conversation recency, participant lookups, and message timelines; lightweight push-updates via Supabase Realtime without polling.
* **Testing performed:** TypeScript typecheck (`npx tsc --noEmit`), automated E2E QA test suite (`scripts/test-messenger-e2e.js`, 11/11 passed), Design Tracking QA suite (`scripts/qa-design-tracking.js`, 47/47 passed), Organization Budget E2E suite (`scripts/test-budget-cycle-e2e.js`, 13/13 passed).
* **Regression testing performed:** Verified backward compatibility across navbar layouts, theme switcher, notifications drawer, and route handling.
* **Deployment status:** Deployed & Verified.
* **Rollback information:** Additive migration and components; can be reverted via `git revert`.

* **Change ID:** INFRA-001 (Dashboards MSSQL Instance Migration to 10.9.0.4\MSSQLSERVER_INT)
* **Date:** 2026-10-29
* **Requested functionality:** Migrate analytics dashboards engine database source from `localhost\MSSQLSERVERNEW` / `DASHBOARD` on `10.0.1.46` to dedicated instance `10.9.0.4\MSSQLSERVER_INT` on host `CG-DB-01`, database `INTERNAL_WORK`.
* **Reason:** Transition dashboard reporting to dedicated, performant Microsoft SQL Server instance hosting full IN4 copy.
* **Modules affected:** Executive & Operational Dashboards Engine (services on ports 8080, 8081, 8083).
* **Files changed:** `docs/DASHBOARDS_SQL_MIGRATION.md`, `docs/SYSTEM_INVENTORY.md`, `docs/CHANGELOG.md`.
* **Database changes:** Connection target updated to `INTERNAL_WORK` on `10.9.0.4\MSSQLSERVER_INT`.
* **API changes:** None; service endpoints `/healthz` continue serving data on ports 8080, 8081, 8083 (`data_ready=true`).
* **UI changes:** None.
* **Business logic changes:** None. Engine cache invalidation protocol forced via `cache.refresh()` inside each venv.
* **Security impact:** Instance operates under `sa` on dedicated network; engine `.env` credentials secured via SYSTEM/Administrator ACLs. Prepared `dashboard_reader` script stored for optional future read-only hardening.
* **RBAC impact:** None.
* **Performance impact:** High-performance direct connection to dedicated database server `CG-DB-01`.
* **Testing performed:** Full check suite (32/33 passed; 1 known variance: cancelled cert #14537 for ₹25,134). All FY 25–26 and FY 26–27 budget, billed, and paid KPIs verified matching.
* **Regression testing performed:** Confirmed all three services responding `HTTP 200` on healthz with `data_ready=true`.
* **Deployment status:** Deployed & Verified.
* **Rollback information:** Restore `.env.before-switch` to `.env` in engine directories and restart tasks via `C:\dashboards-deploy\SWITCH_SQL_SOURCE.ps1`.

* **Change ID:** BUDGET-002 (Organization Budget Master & Transaction Level CRUD Action Buttons)
* **Date:** 2026-10-29
* **Requested functionality:** Standardize explicit, enterprise-grade CRUD action buttons (`+ Add / Create`, `View`, `Edit`, `Delete / Remove`) across all master, transaction, and list pages in the Organization Budget module.
* **Reason:** Replace unstyled plain text links and add missing CRUD controls across Portfolio, Towers, Cost Heads, Sign-off Levels, Budget Entry, Cost Incurred (Bills & Entries), Supporting Schedules, Commitments, and Custom Fields / Member Access.
* **Modules affected:** Organization Budget (`/budget`).
* **Files changed:** `app/budget/page.tsx`, `app/budget/_components/views.tsx`, `app/budget/_components/forms.tsx`, `app/budget/_components/admin.tsx`, `app/budget/budget.css`, `lib/budget/actions.ts`.
* **Database changes:** None (utilized existing schema, actions, and validation constraints). Added server action `deleteProject` in `lib/budget/actions.ts`.
* **API changes:** Added `deleteProject` action; updated `EntryTable`, `ProjectActions`, `BillRow`, `EntryActions`, `SignoffLevelsEditor`, `ScheduleEditor`, `AreasForm`, `TowerRow`, `FieldSettings`.
* **UI changes:** Clean standardized `.btn-action`, `.btn-action.primary`, and `.btn-action.danger` button tokens with hover states, compact height, and responsive `.actions-group` alignment.
* **Business logic changes:** None (100% preservation of calculations, GST logic, R1/R2 variance gates, and draft locking).
* **Security impact:** Zero unauthorized access. Actions mirror backend RBAC (`canManage`, `canChangeDraft`, `budget.edit`, `cost.enter`).
* **RBAC impact:** Fully symmetric with user permissions.
* **Performance impact:** Zero layout shifts, compact table actions column with fixed alignment.
* **Testing performed:** TypeScript typecheck (`npx tsc --noEmit`), Design QA Suite (47/47 passed), Organization Budget E2E Cycle Test Suite (`scripts/test-budget-cycle-e2e.js`, 13/13 passed).
* **Regression testing performed:** Multi-route zero-downtime warmup gate verified on live production server (Build `build-1793284371594`).
* **Deployment status:** Deployed & Verified.
* **Rollback information:** `git revert 9a0fa581`.

* **Change ID:** FLEET-009 / SEC-002 (Vehicle Master Dropdowns, Dossier Connections & Dependency Security Patches)
* **Date:** 2026-10-24
* **Requested functionality:** Fix empty insurance vendor and purchase vendor dropdowns across registration, edit, renew, and vault modals; fix master creation and bulk import column mappings for `fleet_insurance_vendors`; auto-link operational connections (maintenance job cards, mounted parts, trips, drivers) in the vehicle 360° dossier; remediate 5 upstream security vulnerabilities (`dompurify`, `next`, `sharp`, `source-map-js`, `nodemailer`).
* **Reason:** Ensure insurance vendors and masters list reliably; prevent database schema cache errors when provisioning masters; provide real-time reactive linkages in vehicle dossiers; maintain zero-vulnerability security posture.
* **Modules affected:** Vehicle Desk (`FleetDeskHost.tsx`, `page.tsx`, `lib/actions/vehicle.ts`), System Masters (`app/masters/page.tsx`, `lib/actions/masters.ts`), Core Dependencies (`package.json`).
* **Files changed:** `app/vehicle/[[...slug]]/page.tsx`, `components/vehicle/FleetDeskHost.tsx`, `lib/actions/vehicle.ts`, `app/masters/page.tsx`, `lib/actions/masters.ts`, `package.json`, `package-lock.json`, `docs/CHANGELOG.md`.
* **Database changes:** None (preserved existing PostgreSQL schemas and RLS).
* **API changes:** `createServiceRecordAction`, `createTripPlanAction`, `createVehiclePartAction`, and `createVehiclePartsBatchAction` now automatically populate and return joined vehicle and driver metadata (`vehicle_reg`, `driver_name`).
* **UI changes:** Master dropdowns pre-fetch and lazily populate without blank states; vehicle dossier loads maintenance, parts, and trips on-demand upon row inspection; optimistic local state updates for odometer, status, and driver assignments.
* **Business logic changes:** Guarded `scope_id` insertion on unscoped master tables; soft-delete fallback on master records.
* **Security impact:** Zero security regressions. Resolved all 5 upstream vulnerabilities (`npm audit` reporting 0 vulnerabilities).
* **RBAC impact:** Fully preserved all existing role permissions and permissions boundaries.
* **Performance impact:** Eliminated N+1 lookups; preserved pagination; pre-fetched lightweight vendor dictionaries while keeping heavy operational ledgers on-demand.
* **Testing performed:** TypeScript verification (`npx tsc --noEmit`), automated dual insurance lifecycle (`scripts/test-dual-insurance-creation.js`), vehicle sales lifecycle (`scripts/test-vehicle-sales-module.js`), independent policy test (`scripts/test-independent-insurance-policies.js`), production build (`npm run build`).
* **Regression testing performed:** Verified backward compatibility across vehicle inventory, registration, dossier views, and task modules.
* **Deployment status:** Deployed & Verified.
* **Rollback information:** `git revert 34cb2db5 9351d857`.

* **Change ID:** FLEET-008 (Vehicle Quotation & On-Road Cost Breakdown Engine)
* **Requested functionality:** Expand vehicle purchase price into detailed quotation breakdown with 14 statutory taxes, fitments, and user-requested "Other" charges column (`other_charges`).
* **Reason:** Provide comprehensive transparency for fleet acquisition, standard Indian automotive GST/Cess matrix calculation, RTO, 1% TCS under Sec 206C(1F), insurance, accessories, and net on-road capitalized valuation.
* **Modules affected:** FleetDesk Module (Vehicle Inventory, Vehicle Registration, Vehicle Editing, Vehicle Dossier 360°, CSV Export).
* **Files changed:** `supabase/migrations/20260930093000_add_vehicle_detailed_pricing_breakdown.sql`, `lib/actions/vehicle.ts`, `components/vehicle/FleetDeskHost.tsx`, `docs/CHANGELOG.md`.
* **Database changes:** Added 14 numeric columns (`basic_price`, `gst_percentage`, `gst_amount`, `cess_percentage`, `cess_amount`, `ex_showroom_price`, `rto_road_tax`, `tcs_amount`, `insurance_cost`, `hsrp_smart_card_fee`, `fastag_charges`, `accessories_cost`, `extended_warranty_cost`, `other_charges`, `discount_amount`, `on_road_price`) to `public.vehicles`.
* **API changes:** Updated `VehicleRecord` interface, `createVehicleAction`, and `updateVehicleAction` in `lib/actions/vehicle.ts`.
* **UI changes:** Added 4-tier interactive pricing breakdown card with live formulas in Add Vehicle form, Edit Vehicle modal, Dossier 360° Overview tab, and CSV Export.
* **Business logic changes:** Automated bidirectional GST/Cess calculation, automatic 1% TCS on Ex-Showroom > ₹10,00,000, and backward-compatible synchronization with `purchase_price`/`purchase_cost`.
* **Security impact:** Zero authorization bypass; verified against FleetDesk RBAC permissions.
* **RBAC impact:** Fully respects module creation (`canCreateVehicle`) and management permissions.
* **Performance impact:** Zero N+1 queries; additive non-blocking schema columns with default 0.00.
* **Testing performed:** TypeScript typecheck (`npx tsc --noEmit`), security audit (`npm audit --audit-level=critical`), input bounds tests, arithmetic consistency tests.
* **Regression testing performed:** Verified backward compatibility with existing vehicles, existing table views, and report generators.
* **Deployment status:** Deployed & Verified.
* **Rollback information:** Additive migration; columns can be ignored or safely dropped without data corruption.

* **Change ID:** GOV-001 (Document View & Download Governance Rule)
* **Requested functionality:** Enforce mandatory View and Download capability for every document/file upload across the entire application, and scan all locations where this logic is falling short.
* **Reason:** Prevent blind uploads so users can always cross-check, preview, and download documents both before submitting and after persistence.
* **Modules affected:** Global Governance, Ticket Intake, Requirements, Tasks, AMC, Collaboration Chat.
* **Files changed:** `.agents/AGENTS.md`, `.agents/rules/governance.md`, `docs/CHANGELOG.md`
* **UI changes:** N/A (Governance Rule definition).
* **Business logic changes:** Added Rule 31 to governance and agent rules.
* **Testing performed:** Scanned entire codebase across all upload and attachment interaction points.
* **Deployment status:** Ready
* **Rollback information:** Remove Rule 31 from `.agents/AGENTS.md` and `.agents/rules/governance.md`.


* **Change ID:** FIX-005 (Task Status Dropdown UI)
* **Requested functionality:** Ensure the "Update Status" dropdown options on the Workspace Tasks page have a standard, readable background instead of a solid primary color block.
* **Reason:** The `AppButton` used for rendering the dropdown options defaulted to the `primary` variant, causing a heavy background color that made text illegible and looked unpolished.
* **Modules affected:** Tasks Module
* **Files changed:** `components/tasks/TaskListViewClient.tsx`
* **UI changes:** Status dropdown options now use the `ghost` variant, rendering a clean background with proper hover effects.
* **Business logic changes:** None.
* **Testing performed:** Manual code inspection to ensure `variant="ghost"` was applied correctly.
* **Deployment status:** Ready
* **Rollback information:** Remove `variant="ghost"` from the status mapping loop in `TaskListViewClient.tsx`.

* **Change ID:** FIX-004 (Requirement Approval Flow Designation)
* **Requested functionality:** Show the approver's designation instead of a dash `(-)` in the "Department Approvers & Stakeholders" section after saving a requirement.
* **Reason:** The client-side Supabase query `fetchFlow` in `page.tsx` was missing the relational query to fetch the user's designation, causing it to fall back to `(-)`.
* **Modules affected:** Requirements Module
* **Files changed:** `app/requirements/[id]/page.tsx`
* **UI changes:** Approvers will now have their designations rendered correctly, matching the fallback block's behavior.
* **Business logic changes:** Expanded `.select()` query in `fetchFlow` to include `designation:designations!fk_user_master_designation(name)`.
* **Testing performed:** Verified relational query syntax via terminal.
* **Deployment status:** Ready
* **Rollback information:** Remove the `designation` relation from the `select` statement.


* **Change ID:** FIX-002 (Requirement Analysis Save Validation)
* **Requested functionality:** Enforce mandatory field validations when saving Business Analysis details.
* **Reason:** Users could save drafts without filling in fields marked as mandatory in the UI.
* **Modules affected:** Requirements Module
* **Files changed:** `app/requirements/[id]/page.tsx`
* **UI changes:** None
* **Business logic changes:** Added a comprehensive check in `handleAction('SAVE')` to ensure all `*` marked fields (Business Classification, Business Criticality, Dependency Notes, Technical Scope, Start Date, Due Date, Estimated Effort, Impacted Departments) are filled before allowing a save.
* **Testing performed:** Validated logic locally.
* **Deployment status:** Ready
* **Rollback information:** Remove the `|| action === 'SAVE'` from the validation check in `handleAction`.


* **Change ID:** FIX-003 (Clear Analysis Remarks on Save)
* **Requested functionality:** Ensure the "Add New Analysis Remarks" field is cleared after saving so it is available for fresh input.
* **Reason:** The rich text editor retained the previous remark even after the form was successfully saved.
* **Modules affected:** Requirements Module
* **Files changed:** `app/requirements/[id]/page.tsx`
* **UI changes:** The `approvalRemarks` state is now cleared immediately upon successful save.
* **Business logic changes:** None
* **Testing performed:** Validated logic locally.
* **Deployment status:** Ready
* **Rollback information:** Remove `setApprovalRemarks("")` from `handleAction`.


* **Requested functionality:** 
  1. Fetch and display Issue Description in Requirement Details.
  2. Fix saving/fetching of Business Impact under Business Analysis.
  3. Remove duplicate Attachment option in Initialize Operational Ticket.
* **Reason:** User reported missing fields on the frontend and duplicated fields in ticket creation.
* **Modules affected:** Requirements Module, Ticket Creation Wizard
* **Files changed:**
  - `app/requirements/[id]/page.tsx`
  - `components/tickets/TicketFormERP.tsx`
  - `components/tickets/TicketFormInfra.tsx`
  - `components/tickets/TicketFormOthers.tsx`
* **Database changes:** None
* **API changes:** None
* **UI changes:** Added Issue Description block to Requirement Details and Analysis tabs. Removed redundant Attachment file inputs in Ticket Creation forms.
* **Business logic changes:** Corrected fallback behavior in `loadData` for `business_impact`, `budget_impact`, and `estimated_resources` to prioritize `custom_fields`.
* **Security impact:** None
* **RBAC impact:** None
* **Performance impact:** None
* **Testing performed:** Verified compilation via `tsc --noEmit`.
* **Regression testing performed:** Verified that `business_impact` renders correctly in UI without breaking other forms.
* **Deployment status:** Ready
* **Rollback information:** Revert UI grid column changes in `page.tsx` and restore file inputs in `TicketForm*.tsx`.

- `2026-12-07` · `2ed8bf29` · Run `47823924634` PASS · Unified `DESIGN_RECEIVED`, master-driven Design Task tracking status, Latest Sheet/revision counter, scope-filtered audit, and `max-old-space-size=768`.
- `2026-12-07` · `4567c692` · Run `47828724322` PASS · Decluttered Design Task header (1 primary CTA) and added Workspace-Task-style `Task Properties` panel in right rail.
- `2026-12-07` · `94ad20bd` · Run `47836076240` PASS · Aligned Design Task hero fact strip with Workspace Task UI (`Responsible Dept | Tracking Status | Latest Sheet | Next Action`) and unified `Drawing Received` → `Design Received`.
- `2026-12-07` · `451096c2` · Run `47851306869` PASS · Added `onError` initials fallback for broken `profile_photo` URLs in `Navbar.tsx` and `Sidebar.tsx`.
