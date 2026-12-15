# Chandak Workspace — Universal User Scope & Zero Cross-Scope Visibility Report

**Document ID:** `GOV-SCOPE-2026-12-14`  
**Effective Date:** 14 Dec 2026  
**Governing Rule File:** [user-scope-governance.md](file:///d:/adios/.agents/rules/user-scope-governance.md)  
**Scope:** Platform-wide across ALL existing modules, future features, and future main modules

---

## 1. Executive Summary — Why Scope Is the Core Heart of the Application

Chandak Workspace is a multi-module enterprise platform (`TASK_WORKFLOW`, `DESIGN_TRACKING`, `ORG_BUDGET`, `LIAISON`, `CHANDAK_MEET`, `AMC`, `VEHICLE_DESK`, `AUDIT_LENS`, `DASHBOARDS`). Its core security and usability guarantee is **Strict Access Scope**:

> **Who can see, select, be assigned to, approve, or participate in a transaction MUST depend strictly on explicitly granted module access, entity/project scope, and exact hierarchy membership — NEVER on global company employee lists and NEVER by merging parent workspaces upward.**

A full live-database check (`SFDC - COMMON` and enterprise tables) and an exhaustive audit of all 8 modules found **four structural failure patterns** causing out-of-scope users to appear and transact across modules:

1. **Upward Union Leak in Workspaces:** `loadWorkspaceStakeholders()` recursively unions parent and grandparent workspace members *upward* into child Sub-workspaces and Tasks.
2. **Legacy Table & Broken Scope Target Queries:** `DESIGN_TRACKING` pickers unconditionally union legacy `design_user_access` rows and fail to exclude `scope.type === "none"`; RBAC target lookups query non-existent `workspaces.name` and stale `design_projects`.
3. **Unscoped Global `user_master` Queries Still Live:** Requirements Detail, Ticket/Requirement Intake (`fetchMastersByScope`), Ticket Chat `@mention`, and Budget Custom Fields still query all active `user_master` rows globally without filtering by module access.
4. **Silent Auto-Enrollment & Unvalidated Backend Writes:** Multiple server actions across Tasks, Workspaces, Tickets/Requirements, Liaison, Budget, Meet, AMC, and Vehicle Desk accept client-supplied user IDs without checking module/project/parent-hierarchy scope — and Task/Meet mutations even silently enroll out-of-scope users into parent Workspaces or Meetings instead of rejecting them.

---

## 2. Live Database Verification Proof (`SFDC - COMMON` & Enterprise Tables)

Querying the live Supabase production database on **14 Dec 2026** confirmed the exact cause of both issues shown in the review:

### A. Why `Miraz`, `Prashant Sathe`, and `Sagar Jadhav` Appeared in `SFDC - COMMON` Task Watchers

| Hierarchy Level | Workspace Name | Direct Active Members in DB | Intended Task Scope | Actual Picker Behaviour Today |
| :--- | :--- | :--- | :--- | :--- |
| Root Workspace | **`IT`** | **16 users** *(includes Miraz, Prashant Sathe, Sagar Jadhav, Rohit, Mohak, Vijay Pal, etc.)* | 16 users | 16 users |
| Sub-workspace | **`IT - SFDC`** *(parent: `IT`)* | **5 users** *(Komal Panchal, Arun, Wajid Ali, Rahil Shaikh, Anand Mohta)* | **5 users only** | **16 users** *(leaked from `IT`)* |
| Sub-workspace | **`SFDC - COMMON`** *(parent: `IT - SFDC`)* | **5 users** *(Anand Mohta, Wajid Ali, Arun, Komal Panchal, Rahil Shaikh)* | **5 users only** | **16 users** *(leaked from `IT - SFDC` + `IT`)* |

```mermaid
flowchart TD
  Mod["TASK_WORKFLOW Module Users (28 active)"] -->|"Intended strict narrowing"| Root["IT Root Workspace (16 direct members)"]
  Root -->|"Intended narrowing to 5"| Sub1["IT - SFDC Sub-workspace (5 direct members)"]
  Sub1 -->|"Intended narrowing to 5"| Sub2["SFDC - COMMON Sub-workspace (5 direct members)"]
  Sub2 -->|"Task pickers must use ONLY these 5"| Task["SFDC - COMMON Task"]
  Task -->|"Sub-task pickers must use ONLY Task participants"| SubTask["Sub-task"]
  Root -.->|"CURRENT BUG: loadWorkspaceStakeholders() walks UP and UNIONS all 16 ancestors back down"| Task
```

**Live Data Scope Violations Detected in DB Today:**
- **Sub-workspaces with members outside immediate parent Workspace:** `0`
- **Top-level Tasks with assignees/watchers outside their direct Workspace / Sub-workspace:** **`2` tasks** (`TSK-2026-27/06/0126`, `TSK-2026-27/06/0127`)
- **Sub-tasks with assignees/watchers outside their parent Task's participants:** **`9` sub-tasks** (including `STK-2026-27/06/0001`, `0003`, `0004`, `STK-2026-27/09/0007`, `0009` containing `SAGAR`, `Adil`, `Manmohan Vyas`, `Anand Mohta`)

### B. Why `DESIGN_TRACKING` RBAC / Pickers Show Out-of-Scope Users

- `user_master` has **25** active, non-deleted users total.
- `user_module_access` for `DESIGN_TRACKING` has **11 rows** (`7` active users, `4` inactive/deleted legacy users).
- `design_user_access` has **12 rows** (including extra inactive/deleted or mismatched rows such as `[TEST-UAT] Ticket Standard Requester`).
- `lib/actions/module-rbac.ts:496-498` queries `user_master` with `.eq("is_deleted", false)` *without* `.eq("is_active", true)`, causing inactive users with legacy rows to inflate the assigned count (e.g., showing **9** instead of the **7** active Design users).
- Meanwhile, `getModuleScopedUsers()` ([module-users.ts:52-58](file:///d:/adios/lib/permissions/module-users.ts#L52-L58)) tries to read non-existent columns (`role_code`, `is_active`) on `design_user_access`, `fleet_user_access`, and `budget_members`, and `module-rbac.ts` queries `workspaces.name` (column is actually `workspace_name`, failing in SQL) and legacy `design_projects` (`2` rows) instead of `dmac_projects` (`6` rows) / `budget_projects` (`3` rows).

---

## 3. Root-Cause Findings Across All Modules & Shared Infrastructure

### Module 1 — Task & Workspace Hierarchy (`TASK_WORKFLOW`)
* **UI Picker Leaks:**
  * `fetchWorkspaceStakeholders()` ([workspaces.ts:1972-2057](file:///d:/adios/lib/actions/workspaces.ts#L1972-L2057)) calls recursive `loadWorkspaceStakeholders()`, merging every ancestor workspace's members into child sub-workspaces. Used by Task `Manage people` ([TaskExecutionController.tsx:392-393](file:///d:/adios/components/tasks/TaskExecutionController.tsx#L392-L393)), Task Creation ([TaskCreationWizard.tsx:173](file:///d:/adios/components/tasks/TaskCreationWizard.tsx#L173)), Workspace view ([WorkspacesClient.tsx:969](file:///d:/adios/app/workspaces/WorkspacesClient.tsx#L969)), Transfer Task ([tasks.ts:3234,3390](file:///d:/adios/lib/actions/tasks.ts#L3234)), Move Tasks ([MoveTasksModal.tsx:45](file:///d:/adios/components/tasks/MoveTasksModal.tsx#L45)), and Migration ([migration.ts:30](file:///d:/adios/lib/actions/migration.ts#L30)).
  * **Sub-task scoping missing:** When creating or editing a Sub-task (`parent_task_id != null`), `TaskCreationWizard.tsx` and `TaskExecutionController.tsx` load workspace stakeholders instead of narrowing strictly to the **parent Task's participants** (Primary Assignee + Executors + Watchers).
  * **Sub-workspace picker bypass:** `WorkspacesClient.tsx:941-953` skips parent-workspace filtering for `isSuperAdmin || hasPermission('WORKSPACES_MANAGE')` and falls back to `allUsers` if `parentWorkspace.members` is empty.
* **Backend Validation & Auto-Enrollment Leaks:**
  * `createTask` ([tasks.ts:489-506](file:///d:/adios/lib/actions/tasks.ts#L489-L506)), `updateTaskAssignees` ([tasks.ts:2894-2898](file:///d:/adios/lib/actions/tasks.ts#L2894-L2898)), and `updateTaskWatchers` ([tasks.ts:3074-3077](file:///d:/adios/lib/actions/tasks.ts#L3074-L3077)) silently call `ensureUsersInWorkspacePreservingRole()` / `workspace_members.upsert()`, auto-enrolling out-of-scope users into the workspace instead of rejecting them.
  * `createWorkspace` ([workspaces.ts:385-396](file:///d:/adios/lib/actions/workspaces.ts#L385-L396)) and `updateWorkspace` ([workspaces.ts:1648-1791](file:///d:/adios/lib/actions/workspaces.ts#L1648-L1791)) do not validate that Sub-workspace members belong to the parent Workspace; removing a parent Workspace member ([workspaces.ts:1739-1778](file:///d:/adios/lib/actions/workspaces.ts#L1739-L1778)) cascades to tasks but leaves the removed user inside child Sub-workspaces.

### Module 2 — Design & Drawing Tracking (`DESIGN_TRACKING`)
* **UI Picker Leaks:**
  * `getDesignModuleUsers()` ([design-users-internal.ts:80-122](file:///d:/adios/lib/dmac/design-users-internal.ts#L80-L122)) and `getQaReviewersAction()` ([dms-core.ts:1879-1886](file:///d:/adios/lib/actions/dms-core.ts#L1879-L1886)) query `user_module_access` **without** excluding `scope.type === "none"`, and unconditionally union `design_user_access` rows — resurrecting revoked users. Project-level data scope (`assigned_project_ids` / `scope.project_ids`) is not applied to workflow user pickers.
* **Backend Validation Gaps:**
  * `dmac-approval-chains.ts:240-257` (delegation) and `dms-groups.ts:305-321` (DMS group members) verify only `user_master.is_active`, without verifying `DESIGN_TRACKING` module access.

### Module 3 — Tickets & Requirements (`TASK_WORKFLOW`)
* **UI Picker Leaks (3 active unscoped `user_master` queries):**
  1. `app/requirements/[id]/page.tsx:359` queries `user_master` directly from client Supabase, flooding `EditRequirementModal` and `RequirementAnalysisModal` approver/requester pickers with **all** company users.
  2. `lib/actions/masters.ts:151-156` (`fetchMastersByScope`) queries `user_master` globally via `supabaseAdmin` **with no authentication check**, feeding Ticket/Requirement intake forms (`TicketFormERP`, `TicketFormInfra`, `TicketFormOthers`, `RequirementOriginFields`).
  3. `components/tickets/TicketRealtimeChat.tsx:72-85` queries `user_master` directly by department/super-admin without `TASK_WORKFLOW` module checks or `is_deleted = false` filtering for `@mention` stakeholders.
* **Backend Validation Gaps:**
  * `createEnterpriseTicket` (`tickets.ts:932,1122`, explicit `assignee_id`), `updateTicketDetails` (`tickets.ts:441`), `createRequirement` (`requirements.ts:680`), `submitRequirementAnalysis` (`requirements.ts:786-887`), and `updateRequirementIntakeForm` (`requirements.ts:1166-1179`) write assignee, requester, and approver IDs directly without active-user or `TASK_WORKFLOW` validation.

### Module 4 — Organization Budget (`ORG_BUDGET`)
* **UI Picker Leaks:**
  * `budget_member_names()` ([data.ts:196-199](file:///d:/adios/lib/budget/data.ts#L196-L199) / `20261028120000_budget_module.sql:602-607`) omits `WHERE active = true` (deactivated members still appear), ignores `project_ids` scope on `SignoffSetup` ([views.tsx:429-444](file:///d:/adios/app/budget/_components/views.tsx#L429-L444)), and misses users granted access via `user_module_access`.
  * Custom-field `user` normalization (`20261028120300_budget_custom_fields.sql:261`) resolves against `budget_workspace_users` (all active company users) instead of `ORG_BUDGET` + project scope.
* **Backend Validation Gaps:**
  * `saveSignoffLevel()` ([actions.ts:243-253](file:///d:/adios/lib/budget/actions.ts#L243-L253)) writes `approver_ids` with zero validation; `saveMember()` ([actions.ts:716-778](file:///d:/adios/lib/budget/actions.ts#L716-L778)) does not verify `user_master.is_active = true`.

### Module 5 — Liaison Tracker (`LIAISON`)
* **UI Picker Leaks:**
  * `liaisonPeople()` ([liaison.ts:361-370](file:///d:/adios/lib/actions/liaison.ts#L361-L370)) calls `getModuleScopedUsers("LIAISON", { includeSuperAdmins: true })`, ignoring `project_ids` data scope (users scoped to Project A appear in Project B dropdowns).
* **Backend Validation Gaps:**
  * `createLiaisonCase` (`L1437-1460`), `saveCaseRegisterEntry` (`L2971-3045`), and `saveLiaisonMaster` (`L2302-2343` `project_head_id`) write user IDs with zero validation; other Liaison actions check module access only, not project scope.

### Module 6 — Chandak Meet (`CHANDAK_MEET`)
* **UI Picker Leaks:**
  * Pickers call `getModuleScopedUsers("CHANDAK_MEET")`, without narrowing task/point owners to parent meeting members where scoped, and `tracker.ts:245,625` queries `user_master` globally for name resolution.
* **Backend Validation & Auto-Enrollment Leaks:**
  * Every Meet mutation (`createMeeting`, `updateMeeting`, `addMeetingMember`, `createTask`, `createMeetTask`, `reassignTask`, `bulkUpdateTasks`, `createPoint`, `updatePoint`, `reassignPointOwner`, `createDecisionFull`, `replyToInvite`, and `tracker.ts` workflow/item/sub-item/site/team mutations) lacks `CHANDAK_MEET` + active-user validation — and `reassignTask` / `bulkUpdateTasks` / `reassignPointOwner` silently add arbitrary users via `addPeopleToMeeting`.

### Module 7 — AMC & Subscriptions (`AMC`)
* **UI Pickers:** Already call `fetchModuleScopedUsersAction("AMC")`, though without department scope filtering if department scope is configured.
* **Backend Validation Gaps:**
  * `saveAMCEntity` ([amc.ts:25-76](file:///d:/adios/lib/actions/amc.ts#L25-L76)) and `POST /api/amc` ([app/api/amc/route.ts:15-88](file:///d:/adios/app/api/amc/route.ts#L15-L88)) accept raw `assigned_to`, `user_id`, and `allocated_by` payloads via `supabaseAdmin` with zero `AMC` module or active-user verification.

### Module 8 — Vehicle Desk (`VEHICLE_DESK`)
* **UI Pickers:** Operational trips select from `drivers` / free-text traveler fields (not `user_master`), while legacy server action `fetchFleetWorkspaceUsersAction` ([vehicleRbac.ts:50-168](file:///d:/adios/lib/actions/vehicleRbac.ts#L50-L168)) queries `user_master` without `is_active = true`.
* **Backend Validation Gaps:**
  * `saveFleetUserAccessAction` / `toggleUserFleetModuleAccessAction` omit `is_active` validation; `createTripPlanAction` ([vehicle.ts:4151-4222](file:///d:/adios/lib/actions/vehicle.ts#L4151-L4222)) omits `isVehicleInUserScope` check.

### Shared Scope Engine & Auth Infrastructure
* **`lib/permissions/module-users.ts:28-151` (`getModuleScopedUsers`):**
  * Scans `user_module_access` globally with `.limit(5000)` instead of per-module queries.
  * Queries invalid legacy column names (`role_code`, `is_active`) on `design_user_access`, `fleet_user_access`, `budget_members`.
  * Bug at line `132`: `includeSuperAdmins: true` excludes Super Admins if they hold any `user_module_access` row for *another* module.
  * Lacks a shared `assertUsersHaveModuleAccess(moduleCode, userIds, scope?)` backend validator and lacks scope target filtering (`projects`, `departments`, `workspaces`).
* **Unauthenticated / Under-authorized Directory Actions:**
  * `fetchAssignees` ([users.ts:444-460](file:///d:/adios/lib/actions/users.ts#L444-L460)) and `fetchMastersByScope` ([masters.ts:70-160](file:///d:/adios/lib/actions/masters.ts#L70-L160)) have no authentication check.
  * `fetchModuleScopedUsersAction` ([module-users.ts:69-82](file:///d:/adios/lib/actions/module-users.ts#L69-L82)) checks authentication only, not whether the caller has access to `moduleCode`.

---

## 4. The 7 Immutable Laws & Future New-Module Gate

The permanent standard is now codified in **[.agents/rules/user-scope-governance.md](file:///d:/adios/.agents/rules/user-scope-governance.md)** and referenced directly from **[.agents/AGENTS.md](file:///d:/adios/.agents/AGENTS.md)** and **[AGENTS.md](file:///d:/adios/AGENTS.md)**:

1. **Strict Module Boundary:** Every operational picker reads only active users granted that `moduleCode` via `getModuleScopedUsers(moduleCode, scope?)`. Zero global `user_master` pickers outside IAM Admin.
2. **Zero Cross-Scope Visibility:** Revoking `user_module_access` hides the user immediately; legacy tables never resurrect revoked access.
3. **Zero Upward Union in Workspaces:** `TASK_WORKFLOW -> Workspace -> Sub-workspace -> Task -> Sub-task` strictly narrows top-down. Never union parent workspace members upward, and never fall back to `allUsers` for Super Admin or empty parent hydration.
4. **Zero Silent Auto-Enrollment:** Server writes reject out-of-scope target users instead of inserting them into parent Workspaces, Meetings, or Projects.
5. **Entity / Data Scope Enforcement:** Both UI pickers and backend validators enforce project, department, vehicle, and workspace scope targets.
6. **Mandatory Backend Write Symmetry & Auth:** Every assignment/approver/owner mutation calls `assertUsersHaveModuleAccess(...)` (plus hierarchy check); every directory action requires authentication + module access.
7. **Mandatory 10-Point Gate for Every New Feature & New Main Module:** Manifest + verified RBAC target table mapping + scoped pickers + top-down hierarchy + zero bypasses + backend validator + zero auto-enrollment + cascade removal + revocation test + permanent assertions in `scripts/ci-rbac-checks.mjs` (Gate 4).

---

## 5. Automated CI Gate 4 Guardrails (`scripts/ci-rbac-checks.mjs`)

Once remediation is approved, CI Gate 4 (`scripts/ci-rbac-checks.mjs`) will permanently block PRs/deploys if any of the following regress:
- `workspaces.ts` contains any upward parent recursion inside `fetchWorkspaceStakeholders` / `loadWorkspaceStakeholders`.
- `tasks.ts` reintroduces `ensureUsersInWorkspacePreservingRole` or unvalidated `workspace_members.upsert()` during task assignment/watcher updates.
- `WorkspacesClient.tsx` reintroduces `isSuperAdmin || hasPermission(...) ? allUsers` inside Sub-workspace member pickers.
- Unscoped `user_master` queries reappear in operational UI/action files (`app/requirements/[id]/page.tsx`, `TicketRealtimeChat.tsx`, `lib/actions/masters.ts`).
- `module-rbac.ts` queries wrong schema names (`workspaces.name` or stale `design_projects` for Design/Budget).
- `lib/permissions/module-users.ts` removes `assertUsersHaveModuleAccess`.

---

## 6. Approved Execution Plan (4 Phases — Awaiting Owner `"Approved"`)

*All code fixes below will run sequentially with full TypeScript, ESLint, CI RBAC, and UAT verification once approved (`[approved]` commit required since Phases 1 & 3 update `lib/permissions/**` and `lib/actions/users.ts`):*

1. **Phase 1 — Core Scope Engine, RBAC Console & Directory Auth:**
   - Upgrade `lib/permissions/module-users.ts` (`getModuleScopedUsers` with scope filtering, active-only, fixed `includeSuperAdmins`, plus new `assertUsersHaveModuleAccess(moduleCode, userIds, scope?)`).
   - Fix `lib/actions/module-rbac.ts` (`workspaces.workspace_name`, `dmac_projects`, `budget_projects`, active-user filtering), lock down `fetchAssignees` & `fetchMastersByScope`, and authorize `fetchModuleScopedUsersAction`.
2. **Phase 2 — Strict Task & Workspace Hierarchy (`Workspaces → Sub-workspaces → Tasks → Sub-tasks`):**
   - Remove upward ancestor union in `fetchWorkspaceStakeholders()` so it returns ONLY direct active members of that exact Workspace / Sub-workspace intersected with `TASK_WORKFLOW`.
   - Add `fetchParentTaskParticipants(parentTaskId)` and restrict Sub-task creation and `Manage people` strictly to parent Task participants.
   - Fix `WorkspacesClient.tsx` so Sub-workspace pickers ALWAYS restrict strictly to parent Workspace direct members (zero Super Admin / `allUsers` fallback).
   - Remove silent auto-enrollment from `createTask`, `updateTaskAssignees`, `updateTaskWatchers`, validate hierarchy server-side in `createWorkspace` / `updateWorkspace` / `createTask` / `updateTaskAssignees` / `updateTaskWatchers`, and cascade member removal from parent Workspace to descendant Sub-workspaces.
3. **Phase 3 — Design Tracking + Tickets & Requirements + CI Gate 4:**
   - Fix `getDesignModuleUsers()` and `getQaReviewersAction()` to treat `user_module_access` (`scope.type !== "none"`) as authoritative + enforce `DESIGN_TRACKING` validation in delegations & DMS groups.
   - Remove all 3 unscoped `user_master` queries in Requirements Detail, `fetchMastersByScope`, and `TicketRealtimeChat.tsx`, and add server-side `TASK_WORKFLOW` validation across Ticket & Requirement mutations.
   - Lock regression checks into `scripts/ci-rbac-checks.mjs` (Gate 4).
4. **Phase 4 — Budget, Liaison, Chandak Meet, AMC & Vehicle Desk + Live Data Hygiene Report:**
   - Enforce project-scoped pickers + backend validation in Liaison (`createLiaisonCase`, `saveCaseRegisterEntry`, `saveLiaisonMaster`, `liaisonPeople`) and Budget (`budget_member_names` + `saveSignoffLevel` + `saveMember` + custom-field scope).
   - Enforce `CHANDAK_MEET`, `AMC`, and `VEHICLE_DESK` backend target-user validation (removing silent meeting auto-add in Meet).
   - Generate an actionable cleanup list for the **9 sub-tasks** and **2 tasks** currently containing out-of-scope legacy participants in production so the owner can approve cleaning or keeping each one.

---

## 7. Addendum (15 Dec 2026) — Strict Module-Assigned-Only User Listing in RBAC Screens

Following owner review on `/liaison/settings/rbac`, **Law 1** and **Law 7** were tightened across every current and future module:
- **No Unassigned Users in Any Module RBAC Screen:** If a module has access shared with $N$ users (e.g., 3 users in Design & Drawing Tracking or 2 users in Liaison Tracker), that module's RBAC (`UniversalRbacConsole`, `UserAccessAssignmentPanel`, Organization Budget Access, Chandak Audit Lens Sharing, and all future module RBAC pages) **MUST** fetch and list strictly those $N$ active assigned users (`user_module_access` where `scope.type !== "none"` intersected with active `user_master`).
- **Centralized Module Onboarding Only:** Granting module access to brand-new company employees happens strictly in central **User Master (`/users`)** or **Module User Master (`/masters/module-users`)**; module RBAC write actions (`saveUniversalModuleRbacBatchAction`, `budget/actions.ts#saveMember`, `audit.ts#saveAuditUserAccessAction`) reject silent onboarding of unassigned users.
- **Automated Regression Lock (`scripts/ci-rbac-checks.mjs`):** CI checks permanently block unbounded `user_master` fetches, silent `user_module_access.insert(...)` onboarding in module RBAC actions, `unassigned` filter modes in `UserAccessAssignmentPanel.tsx`, Budget's legacy workspace directory onboarding block, and legacy Design/Fleet user resurrection.
