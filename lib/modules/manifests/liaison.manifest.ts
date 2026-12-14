import type { ModuleManifest } from "../types";

/**
 * Liaison Tracker: approvals, permissions and allotments pursued with authorities (MTNL, MHADA,
 * MCGM, Police, utilities), project-wise. Design: "Liaison Tracker module design" (10 Dec 2026).
 * Every task change is written to liaison_task_audit_logs (per-task audit log, no separate module).
 */
const ALL = [
  "LIAISON_VIEW",
  "LIAISON_TASK_CREATE",
  "LIAISON_TASK_EDIT",
  "LIAISON_TASK_DELETE",
  "LIAISON_CASE_CREATE",
  "LIAISON_CASE_EDIT",
  "LIAISON_STAGE_UPDATE",
  "LIAISON_DOC_UPLOAD",
  "LIAISON_FOLLOWUP",
  "LIAISON_PAYMENT_RECORD",
  "LIAISON_APPROVE",
  "LIAISON_STAGE_APPROVE",
  "LIAISON_EXPORT",
  "LIAISON_DELETE",
  "LIAISON_MASTERS",
  "LIAISON_MANAGE",
];

const liaisonManifest: ModuleManifest = {
  code: "LIAISON",
  name: "Liaison Tracker",
  description: "Approvals and permissions with authorities, project-wise: cases, stages, tasks, letters, documents and follow-ups",
  icon: "Landmark",
  routePath: "/liaison",
  displayOrder: 9,
  status: "ACTIVE",
  rbacAdminRoute: "/liaison/settings/rbac",
  scopeConfig: {
    supportedTypes: ["all", "projects"],
    defaultType: "all",
    entityLabel: "Liaison project",
  },
  roles: [
    { code: "STANDARD", name: "Liaison viewer", description: "Views cases, stages, tasks and documents in their projects.", isSystem: true },
    { code: "LIAISON_EXECUTIVE", name: "Liaison executive", description: "Runs files and visits offices: adds tasks, edits own tasks, updates stages, uploads letters, logs follow-ups and payments.", isSystem: false },
    { code: "LIAISON_MANAGER", name: "Liaison manager", description: "Leads liaison for projects: opens cases, assigns work, approves marked stages, deletes tasks, exports reports.", isSystem: false },
    { code: "LIAISON_MANAGEMENT", name: "Management", description: "Top management: every option by default, across their projects.", isSystem: false },
    { code: "LIAISON_ADMIN", name: "Liaison admin", description: "Module owner: everything, including masters and access settings.", isSystem: false },
  ],
  permissions: [
    { code: "LIAISON_VIEW", name: "View liaison work", category: "VIEW", description: "View cases, stages, tasks and documents in scope" },
    { code: "LIAISON_TASK_CREATE", name: "Add tasks", category: "CREATE" },
    { code: "LIAISON_TASK_EDIT", name: "Edit tasks", category: "EDIT", description: "Executives edit tasks they own or co-own; others edit any task in scope" },
    { code: "LIAISON_TASK_DELETE", name: "Delete tasks", category: "DELETE", description: "Archive a task with a reason", isSensitive: true },
    { code: "LIAISON_CASE_CREATE", name: "Create milestones and cases", category: "CREATE" },
    { code: "LIAISON_CASE_EDIT", name: "Edit milestones, cases and their stages", category: "EDIT" },
    { code: "LIAISON_STAGE_UPDATE", name: "Update stages", category: "EDIT" },
    { code: "LIAISON_DOC_UPLOAD", name: "Upload documents and letters", category: "CREATE" },
    { code: "LIAISON_FOLLOWUP", name: "Log visits and follow-ups", category: "CREATE" },
    { code: "LIAISON_PAYMENT_RECORD", name: "Record payments", category: "CREATE", isSensitive: true },
    { code: "LIAISON_APPROVE", name: "Approve marked stages and close cases", category: "APPROVE", isSensitive: true },
    { code: "LIAISON_STAGE_APPROVE", name: "Approve milestone stages", category: "APPROVE", description: "Approve or reject a stage sent to you, before its task is made", isSensitive: true },
    { code: "LIAISON_EXPORT", name: "Export reports", category: "EXPORT" },
    { code: "LIAISON_DELETE", name: "Delete or archive records", category: "DELETE", isSensitive: true },
    { code: "LIAISON_MASTERS", name: "Manage masters", category: "CONFIGURE" },
    { code: "LIAISON_MANAGE", name: "Access settings and module governance", category: "ADMINISTER", isSensitive: true },
  ],
  submodules: [
    {
      code: "LIAISON_WORK",
      name: "Cases and tasks",
      routePrefix: "/liaison",
      transactions: [
        {
          code: "LIAISON_TASKS",
          name: "Tasks, checklist, comments and task audit log",
          routePath: "/liaison/tasks",
          actions: { view: ["LIAISON_VIEW"], create: ["LIAISON_TASK_CREATE"], edit: ["LIAISON_TASK_EDIT"], delete: ["LIAISON_TASK_DELETE"] },
        },
        {
          code: "LIAISON_CASES",
          name: "Milestones, cases, stages and timeline",
          routePath: "/liaison/cases",
          actions: { view: ["LIAISON_VIEW"], create: ["LIAISON_CASE_CREATE"], edit: ["LIAISON_CASE_EDIT", "LIAISON_STAGE_UPDATE"], approve: ["LIAISON_APPROVE", "LIAISON_STAGE_APPROVE"], delete: ["LIAISON_DELETE"] },
        },
      ],
    },
    {
      code: "LIAISON_SETUP",
      name: "Masters and access",
      routePrefix: "/liaison/masters",
      transactions: [
        {
          code: "LIAISON_MASTER_DATA",
          name: "Projects, sub-projects, authorities, contacts, liaison types, templates",
          routePath: "/liaison/masters",
          actions: { view: ["LIAISON_VIEW"], create: ["LIAISON_MASTERS"], edit: ["LIAISON_MASTERS"], delete: ["LIAISON_MASTERS"] },
        },
        {
          code: "LIAISON_ACCESS",
          name: "Roles and project access",
          routePath: "/liaison/settings/rbac",
          isSensitive: true,
          actions: { view: ["LIAISON_MANAGE"], edit: ["LIAISON_MANAGE"] },
        },
      ],
    },
  ],
  defaultPolicies: {
    STANDARD: ["LIAISON_VIEW"],
    LIAISON_EXECUTIVE: ["LIAISON_VIEW", "LIAISON_TASK_CREATE", "LIAISON_TASK_EDIT", "LIAISON_STAGE_UPDATE", "LIAISON_DOC_UPLOAD", "LIAISON_FOLLOWUP", "LIAISON_PAYMENT_RECORD"],
    LIAISON_MANAGER: ["LIAISON_VIEW", "LIAISON_TASK_CREATE", "LIAISON_TASK_EDIT", "LIAISON_TASK_DELETE", "LIAISON_CASE_CREATE", "LIAISON_CASE_EDIT", "LIAISON_STAGE_UPDATE", "LIAISON_DOC_UPLOAD", "LIAISON_FOLLOWUP", "LIAISON_PAYMENT_RECORD", "LIAISON_APPROVE", "LIAISON_STAGE_APPROVE", "LIAISON_EXPORT"],
    LIAISON_MANAGEMENT: ALL,
    LIAISON_ADMIN: ALL,
  },
};

export default liaisonManifest;
