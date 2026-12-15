# Universal User Scope & Zero Cross-Scope Visibility Governance (CORE STANDARD)

**Effective Date:** 14 Dec 2026  
**Status:** MANDATORY & BINDING ON ALL EXISTING FEATURES, NEW FEATURES, AND NEW MAIN MODULES  
**Core Principle:** Access scope is the heart of Chandak Workspace. No user may ever see, select, receive, or act on records or transactions outside their explicitly granted module, workspace, task, project, department, or entity scope.

---

## The 7 Immutable Laws of User Scope

### Law 1 — Strict Module Boundary (Zero Global `user_master` Pickers)
- **NEVER** query `user_master` directly without module scoping for any operational dropdown, assignee selector, watcher/executor picker, approver selector, owner selector, or `@mention` autocomplete.
- Every operational user list **MUST** derive from `getModuleScopedUsers(moduleCode, scope?)`, using `user_module_access` (`scope.type !== "none"`) as the single authoritative source for active (`is_active = true`, `is_deleted = false`) employees.
- Global `user_master` queries are permitted **only** inside central **User Master (`/users`)** and **Module User Master (`/masters/module-users`)** for onboarding employees into modules — **NEVER** inside any module's RBAC / Access & Roles screen (`UniversalRbacConsole`, `UserAccessAssignmentPanel`, `/<module>/settings/rbac`, or any future module). Every module's RBAC screen **MUST** fetch and list strictly the active users already assigned to that module in `user_module_access` (`scope.type !== "none"`), and **MUST** reject any module-level write trying to silently onboard an unassigned user.

### Law 2 — Zero Cross-Scope Visibility
- A user granted access to **Module A** (or **Project A**, **Department A**, **Workspace A**) **MUST NEVER** appear in pickers, selectors, notifications, or transactions for **Module B** (or **Project B**, **Department B**, **Workspace B**).
- Revoking a user in `user_module_access` (setting `scope.type = "none"` or deleting their access row) **MUST immediately** remove them from every picker and validation in that module.
- Legacy module access tables (`design_user_access`, `fleet_user_access`, `budget_members`, `user_modules`) **MUST NEVER** resurrect users who have been revoked or lack an active grant in `user_module_access`.

### Law 3 — Zero Upward Union in Workspace Hierarchy (Strict Top-Down Narrowing Only)
Every level in the Task & Workflow hierarchy **MUST** strictly narrow its eligible user pool from its direct parent — **NEVER expand upward**:

`TASK_WORKFLOW Module Users` → **Root Workspace** direct members → **Sub-workspace** direct members → **Task** participants (Primary Assignee + Executors + Watchers) → **Sub-task** participants

- **Zero upward union:** `fetchWorkspaceStakeholders()` and all equivalent helpers **MUST NEVER** merge parent or ancestor workspace members upward into child sub-workspaces or tasks.
- **Sub-workspace picker:** Creating or editing a Sub-workspace **MUST** strictly filter eligible members to the immediate **parent Workspace's direct active members** — even for `SUPER_ADMIN` or `WORKSPACES_MANAGE`, and **NEVER** fall back to `allUsers`.
- **Task picker:** Creating, editing, transferring, or managing people (`Primary assignee`, `Executors`, `Watchers`) on a Task **MUST** strictly list direct active members of that exact Workspace or Sub-workspace (intersected with `TASK_WORKFLOW` access).
- **Sub-task picker:** Creating, editing, or managing people on a Sub-task (`parent_task_id != null`) **MUST** strictly list only the **parent Task's participants** (Primary Assignee + Executors + Watchers).
- **Cascading removal:** Removing a member from a parent Workspace **MUST** cascade removal down to all descendant Sub-workspaces, Tasks, and Sub-tasks (after dependency checks block or handle active primary assignments).

### Law 4 — Zero Silent Auto-Enrollment
- Server actions **MUST NEVER** silently enroll out-of-scope users into a workspace (`ensureUsersInWorkspacePreservingRole`, `workspace_members.upsert`), meeting (`addPeopleToMeeting`), or project when saving an assignment on a child entity.
- Any out-of-scope target user ID submitted in an assignment, watcher, executor, approver, or owner mutation **MUST be rejected server-side** with a clear validation error.
- *(Historical preservation exception:)* Inactive or previously removed users who are *already saved* on a record may remain displayed as read-only historical tags until explicitly removed, but they can **never** be newly added or transferred.

### Law 5 — Entity & Data Scope Enforcement (Projects, Departments, Vehicles, Workspaces)
- Whenever a module supports granular `user_module_access.scope` targets (`projects`, `departments`, `vehicles`, `workspaces`, `departments_projects`), **BOTH** the UI pickers and the backend write validators **MUST** enforce those targets.
- Examples:
  - **Liaison Tracker (`LIAISON`):** Only users scoped to Project X (or All Data) may appear in Project X pickers and be assigned on Project X cases/stages/tasks/registers.
  - **Organization Budget (`ORG_BUDGET`):** Only active `ORG_BUDGET` users scoped to Project X may appear in Project X sign-off approver lists and custom-field `user` pickers.
  - **Design Tracking (`DESIGN_TRACKING`):** Only active `DESIGN_TRACKING` users scoped to the target project/department may appear in approval chains, handovers, and delegations.

### Law 6 — Mandatory Server-Side Write Validation Symmetry & Scoped Directory Auth
- Every server action and API route that writes any user reference (`assigned_to`, `assignee_id`, `owner_id`, `manager_id`, `approver_id`, `approver_ids`, `reviewer_id`, `requester_id`, `co_owner_ids`, `watcher_ids`, `executors`, `delegate_user_id`, `user_id`, `project_head_id`, `site_head_id`, etc.) **MUST** validate all target IDs server-side via `assertUsersHaveModuleAccess(moduleCode, userIds, scope?)` (plus parent-hierarchy membership checks for Workspaces/Tasks/Sub-tasks/Meetings).
- Every user-directory server action (including assignee, stakeholder, and master user lookups) **MUST** require authentication (`getCachedUser()` / `auth.getUser()`) AND verify the caller holds access to the requested `moduleCode` (or admin permission). Unauthenticated global `user_master` server actions are strictly prohibited.

### Law 7 — Mandatory Pre-Merge Scope Gate for Every New Feature & New Main Module
No new functionality and **no new main module** may be implemented or merged unless ALL **10 items** below are verified and signed off:

1. **Manifest & Scope Registration:** Declare the module code and valid `supportedScopes` in `lib/modules/manifests/<module>.manifest.ts`.
2. **Verified RBAC Scope Target Queries:** Verify every target table/column mapping in `lib/actions/module-rbac.ts` matches real database schema columns (no broken queries like `workspaces.name` or stale table names).
3. **Zero Raw `user_master` Pickers & Strict Module RBAC Listing:** All operational UI dropdowns, modals, filters, approvers, `@mention` pickers, **and Module RBAC / Access & Roles user lists** (`/<module>/settings/rbac`, `UniversalRbacConsole`, or any bespoke access panel) read ONLY active users already assigned to that `moduleCode` in `user_module_access` (`scope.type !== "none"`) — never raw `user_master` or unassigned company users. Onboarding new users to a module belongs strictly in `/users` or `/masters/module-users`.
4. **Strict Top-Down Narrowing:** Every parent → child hierarchy strictly narrows user pools top-down; zero upward unions across parent records.
5. **Zero Fallback Bypasses:** No UI picker falls back to `allUsers`, and no admin/super-admin bypass widens member lists when scoped inside a parent entity (sub-workspace, task, sub-task, project).
6. **Backend Write Enforcement:** Every create/update/reassign/bulk mutation validates all target user IDs server-side against active status + module grant + entity scope + parent membership.
7. **Zero Silent Auto-Enrollment:** Assigning a user never auto-inserts them into parent workspaces, meetings, or projects.
8. **Cascading Member Removal:** Revoking module access or removing a member from a parent workspace/project cascades cleanly to child entities (with active-assignment dependency guards).
9. **Live Revocation Verification:** Revoking a user in Module RBAC immediately hides them from all pickers and blocks them from new assignments in that module.
10. **Permanent CI Guardrail:** Add regression assertions to Gate 4 (`scripts/ci-rbac-checks.mjs`) for any new module manifest, scoped picker helper, and write validator.
