# System Inventory

This document details the comprehensive application architecture and subsystem inventory for the Chandak Workspace Platform.

## 1. Enterprise Subsystems & Modules
1. **Workspace & Execution Engine (`/workspaces`, `/tasks`)**: Hierarchical workspaces, projects, sprints, task delegation, checklist items, time logs, task relations, participant inheritance.
2. **Ticketing & SLA Service Desk (`/tickets`, `/sla`, `/support`)**: Ticket intake, prioritization, escalation cron schedules, macro automation, ticket relations, real-time collaboration chat.
3. **Requirement Intake & Lifecycle Scoping (`/requirements`)**: Ticket-to-requirement promotion, multi-stakeholder approval flow, amendment governance, scope matrices.
4. **Software & Infrastructure Asset AMC Management (`/amc`, `/subscription`)**: Annual maintenance contracts, software subscriptions, licenses, amortization, milestone payment terms, auto-renewals, audit history.
5. **FleetDesk & Logistics Operations (`/vehicle`)**: Commercial/passenger fleet master, detailed 14-tier on-road pricing breakdown, mounted spare parts, document compliance vault (PUC, Fitness, Insurance), service entitlements, workshop history.
6. **Design Tracking Engine (`/design`)**: Architectural review boards, revision histories, drawing vaults, design-specific RBAC.
7. **IAM & Role-Based Access Control (`/iam`, `/rbac`, `/admin`)**: User master synchronization, permissions snapshot engine, module & action-level matrices, scope-driven data scoping.
8. **Enterprise Dynamic Masters (`/masters`, `/users`)**: Configurable companies, departments, designations, priorities, statuses, categories, and city registries.
9. **Universal Document Vault & Stream Proxy (`/api/proxy-attachment/[id]`)**: Dual View & Download compliance, secure proxy streaming, MIME-type sanitization, zero blind uploads.
10. **Notification & Asynchronous Email Engine (`/api/email`, `lib/actions/email-queue.ts`)**: Realtime notification websocket bus, transactional email queue, automated escalation dispatch.
11. **Universal Compliance & Trash Framework (`/compliance`)**: Soft-deletion architecture, non-destructive trash bin, instant restoration, immutable system audit trail.
12. **Knowledge & Learning Base (`/knowledge`, `/learning`)**: Enterprise SOPs, training materials, knowledge artifacts.
13. **Organization Budget Management (`/budget`)**: Multi-version project budget formulation (R1 to Rn revisions), departmental cost heads, tower allocation, supporting cost schedules, invoice bill recording & cost incurred actuals, sequential merge locking, sign-off chains, and full variance audit reporting.
14. **Executive & Operational Dashboards Engine**: Triple-engine analytics services (`8080`, `8081`, `8083`) backed by dedicated Microsoft SQL Server instance (`10.9.0.4\MSSQLSERVER_INT`, DB: `INTERNAL_WORK` on host `CG-DB-01`) providing real-time IN4 operational, asset, and budget reconciliation. See `docs/DASHBOARDS_SQL_MIGRATION.md`.
15. **Chandak Messenger (`components/messenger`, `lib/actions/messenger.ts`)**: Universal real-time communication platform accessible from the global navigation bar across all modules (1-on-1 direct messaging, project groups, @mentions, voice notes, attachments with dual View & Download, emoji reactions, and live unread badge counters). See `docs/CHANDAK_MESSENGER_SPECIFICATION.md`.
16. **Chandak Meet & Room Signage (`/meet`, `/rooms/[roomId]/display`)**: Executive governance meetings, live agendas, MoM approvals, Teams links, action item TAT tracking, and tablet signage.
17. **Chandak Audit Lens (`/audit`)**: Internal audit universe, RBAP capacity planner, RACM walkthroughs, real estate cost-to-complete / escrow / HSE / tax hubs, and statutory Form 3 simulation.

## 2. Database Tables & Key Relations
- **Identity & IAM**: `user_master`, `permissions`, `roles`, `role_permissions`, `user_roles`, `user_permissions_snapshot`, `user_permission_versions`, `module_roles`, `module_role_overrides`, `fleet_user_access`, `design_user_access`, `active_sessions`.
- **Chandak Messenger**: `messenger_conversations`, `messenger_participants`, `messenger_messages`, `messenger_reactions`.
- **Workspaces & Tasks**: `workspaces`, `workspace_members`, `tasks`, `task_checklists`, `task_time_logs`, `task_tags`, `task_relations`, `task_participants`.
- **Tickets & Requirements**: `tickets`, `ticket_chat_messages`, `ticket_macros`, `ticket_relations`, `ticket_escalations`, `requirements`, `requirement_approvals`, `requirement_amendments`.
- **AMC & Assets**: `software_amc`, `amc_licenses`, `amc_invoices`, `amc_transactions`, `amc_payments`, `amc_auto_renewals`, `amc_audit_logs`.
- **FleetDesk**: `vehicles`, `vehicle_documents`, `vehicle_parts`, `vehicle_services`, `vehicle_service_entitlements`, `vehicle_policy_renewals`, `vehicle_puc_renewals`, `fleet_insurance_vendors`.
- **Masters, Archive & Core**: `companies`, `departments`, `designations`, `priorities`, `statuses`, `categories`, `master_cities`, `system_events`, `email_queue`, and private `archive.*` schema (`backup_*_20261119`, `deprecated_sub_*`).

## 3. Security, UI & Cleanup Governance
- **Session Layer**: Server-side cookie token verification via `@supabase/ssr` & `user_permission_versions` realtime revocation.
- **Data Layer**: Hardened Row Level Security (`fn_is_super_admin()` without `postgres`/`ROLE_ADMIN` bypasses, zero un-policied RLS tables, P2 FK indexes).
- **UI/UDS Layer**: Universal UI/UX Design Standard (`0` `tools/ui-audit.mjs --fail` errors required in CI).
- **Retired Artifacts Removed in Batch P4**: `app/meet/settings/rbac/MeetRbacClient.tsx`, `lib/actions/meet/rbac.ts`, `app/requirements/[id]/page.tsx.backup`, `page_backup.tsx`, `components/layout/DeploymentVersionBanner.tsx`, `components/dashboard/panels/*`, and unused unreferenced tabs under `components/amc/`.
