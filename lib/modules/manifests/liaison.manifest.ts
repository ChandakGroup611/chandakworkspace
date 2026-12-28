import type { ModuleManifest } from "../types";

/**
 * Liaison Tracker: approvals, permissions and allotments pursued with authorities (MTNL, MHADA,
 * MCGM, Police, utilities), project-wise. Design: "Liaison Tracker module design" (10 Dec 2026).
 * Every task change is written to liaison_task_audit_logs (per-task audit log, no separate module).
 */
const ALL = [
  "LIAISON_VIEW",
  // Sidebar pages
  "LIAISON_DASHBOARD_VIEW",
  "LIAISON_MILESTONE_VIEW",
  "LIAISON_APPROVALS_VIEW",
  "LIAISON_TIMELINE_VIEW",
  "LIAISON_PACK_VIEW",
  "LIAISON_REPORT_VIEW",
  "LIAISON_MASTERS_VIEW",
  "LIAISON_TEMPLATE_VIEW",
  "LIAISON_SETTINGS_VIEW",
  "LIAISON_LEARNING_VIEW",
  "LIAISON_PACK_CREATE",
  "LIAISON_PACK_DELETE",
  "LIAISON_SETTINGS_EDIT",
  // Milestones / cases
  "LIAISON_CASE_CREATE",
  "LIAISON_CASE_EDIT",
  "LIAISON_CASE_DELETE",
  "LIAISON_APPROVE",
  // Milestone stages
  "LIAISON_STAGE_CREATE",
  "LIAISON_STAGE_UPDATE",
  "LIAISON_STAGE_DELETE",
  "LIAISON_STAGE_APPROVE",
  // Tasks & Daily tracker
  "LIAISON_TASK_CREATE",
  "LIAISON_TASK_EDIT",
  "LIAISON_TASK_DELETE",
  "LIAISON_TASK_APPROVE",
  "LIAISON_DAILY_TRACKER_VIEW",
  "LIAISON_DAILY_TRACKER_CREATE",
  "LIAISON_DAILY_TRACKER_EDIT",
  "LIAISON_DAILY_TRACKER_DELETE",
  "LIAISON_DAILY_TRACKER_APPROVE",
  "LIAISON_EXTENSION_APPROVE",
  "LIAISON_PERFORMANCE_VIEW",
  // Case registers
  "LIAISON_LETTER_CREATE",
  "LIAISON_LETTER_EDIT",
  "LIAISON_LETTER_DELETE",
  "LIAISON_DOC_UPLOAD",
  "LIAISON_DOC_EDIT",
  "LIAISON_DOC_DELETE",
  "LIAISON_PAYMENT_RECORD",
  "LIAISON_PAYMENT_EDIT",
  "LIAISON_PAYMENT_DELETE",
  "LIAISON_FOLLOWUP",
  "LIAISON_FOLLOWUP_EDIT",
  "LIAISON_FOLLOWUP_DELETE",
  "LIAISON_RISK_CREATE",
  "LIAISON_RISK_EDIT",
  "LIAISON_RISK_DELETE",
  // Governance, masters & templates
  "LIAISON_EXPORT",
  "LIAISON_REPORT_SCHEDULE",
  "LIAISON_DELETE",
  "LIAISON_PURGE",
  "LIAISON_TEMPLATE_CREATE",
  "LIAISON_TEMPLATE_EDIT",
  "LIAISON_TEMPLATE_DELETE",
  "LIAISON_MASTERS_CREATE",
  "LIAISON_MASTERS",
  "LIAISON_MASTERS_DELETE",
  "LIAISON_MANAGE",
];

/** Pages every Liaison role opens by default. */
const PAGES = [
  "LIAISON_DASHBOARD_VIEW",
  "LIAISON_MILESTONE_VIEW",
  "LIAISON_APPROVALS_VIEW",
  "LIAISON_TIMELINE_VIEW",
  "LIAISON_PACK_VIEW",
  "LIAISON_REPORT_VIEW",
  "LIAISON_MASTERS_VIEW",
  "LIAISON_TEMPLATE_VIEW",
  "LIAISON_LEARNING_VIEW",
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
  entryPermission: "LIAISON_VIEW",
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
    { code: "LIAISON_VIEW", name: "Open Liaison Tracker", category: "VIEW", description: "Module entry. Given automatically with any page below" },

    // Sidebar pages
    { code: "LIAISON_DASHBOARD_VIEW", name: "View Dashboard", category: "VIEW" },
    { code: "LIAISON_MILESTONE_VIEW", name: "View Milestones", category: "VIEW" },
    { code: "LIAISON_APPROVALS_VIEW", name: "View Approvals", category: "VIEW" },
    { code: "LIAISON_TIMELINE_VIEW", name: "View Timeline", category: "VIEW" },
    { code: "LIAISON_PACK_VIEW", name: "View Pre Defined Templates", category: "VIEW" },
    { code: "LIAISON_REPORT_VIEW", name: "View Activity Report", category: "VIEW" },
    { code: "LIAISON_MASTERS_VIEW", name: "View Masters", category: "VIEW" },
    { code: "LIAISON_TEMPLATE_VIEW", name: "View Saved routes", category: "VIEW" },
    { code: "LIAISON_SETTINGS_VIEW", name: "View Settings", category: "VIEW" },
    { code: "LIAISON_LEARNING_VIEW", name: "View Learning guide", category: "VIEW" },
    { code: "LIAISON_PACK_CREATE", name: "Create Pre Defined Templates", category: "CREATE" },
    { code: "LIAISON_PACK_DELETE", name: "Archive Pre Defined Templates", category: "DELETE", isSensitive: true },
    { code: "LIAISON_SETTINGS_EDIT", name: "Edit Liaison settings", category: "CONFIGURE", isSensitive: true },

    // Milestones / cases
    { code: "LIAISON_CASE_CREATE", name: "Create milestones and cases", category: "CREATE" },
    { code: "LIAISON_CASE_EDIT", name: "Edit milestones and cases", category: "EDIT" },
    { code: "LIAISON_CASE_DELETE", name: "Delete milestones and cases", category: "DELETE", description: "Archive a milestone sequentially once child items are removed", isSensitive: true },
    { code: "LIAISON_APPROVE", name: "Approve marked work and close milestones", category: "APPROVE", isSensitive: true },

    // Milestone stages
    { code: "LIAISON_STAGE_CREATE", name: "Add milestone stages", category: "CREATE" },
    { code: "LIAISON_STAGE_UPDATE", name: "Update milestone stages", category: "EDIT" },
    { code: "LIAISON_STAGE_DELETE", name: "Remove milestone stages", category: "DELETE", isSensitive: true },
    { code: "LIAISON_STAGE_APPROVE", name: "Approve milestone stages", category: "APPROVE", description: "Approve or reject a stage sent to you, before its task is made", isSensitive: true },

    // Tasks
    { code: "LIAISON_TASK_CREATE", name: "Add tasks", category: "CREATE" },
    { code: "LIAISON_TASK_EDIT", name: "Edit tasks", category: "EDIT", description: "Executives edit tasks they own or co-own; others edit any task in scope" },
    { code: "LIAISON_TASK_DELETE", name: "Delete tasks", category: "DELETE", description: "Archive a task with a reason", isSensitive: true },
    { code: "LIAISON_TASK_APPROVE", name: "Approve tasks", category: "APPROVE", description: "Approve or reject tasks awaiting reviewer sign-off", isSensitive: true },

    // Daily tracker, extensions & user performance
    { code: "LIAISON_DAILY_TRACKER_VIEW", name: "View daily work tracker", category: "VIEW" },
    { code: "LIAISON_DAILY_TRACKER_CREATE", name: "Log daily work and sub-tasks", category: "CREATE" },
    { code: "LIAISON_DAILY_TRACKER_EDIT", name: "Edit daily work logs", category: "EDIT" },
    { code: "LIAISON_DAILY_TRACKER_DELETE", name: "Delete daily work logs", category: "DELETE", isSensitive: true },
    { code: "LIAISON_DAILY_TRACKER_APPROVE", name: "Approve daily work sheets", category: "APPROVE", isSensitive: true },
    { code: "LIAISON_EXTENSION_APPROVE", name: "Approve due date extension requests", category: "APPROVE", isSensitive: true },
    { code: "LIAISON_PERFORMANCE_VIEW", name: "View user performance and workload", category: "VIEW" },

    // Letters register
    { code: "LIAISON_LETTER_CREATE", name: "Add letters", category: "CREATE" },
    { code: "LIAISON_LETTER_EDIT", name: "Edit letters", category: "EDIT" },
    { code: "LIAISON_LETTER_DELETE", name: "Delete letters", category: "DELETE", isSensitive: true },

    // Documents & files register
    { code: "LIAISON_DOC_UPLOAD", name: "Add documents and upload files", category: "CREATE" },
    { code: "LIAISON_DOC_EDIT", name: "Edit documents", category: "EDIT" },
    { code: "LIAISON_DOC_DELETE", name: "Delete documents and files", category: "DELETE", isSensitive: true },

    // Payments register
    { code: "LIAISON_PAYMENT_RECORD", name: "Record payments", category: "CREATE", isSensitive: true },
    { code: "LIAISON_PAYMENT_EDIT", name: "Edit payments", category: "EDIT", isSensitive: true },
    { code: "LIAISON_PAYMENT_DELETE", name: "Delete payments", category: "DELETE", isSensitive: true },

    // Visits & follow-ups register
    { code: "LIAISON_FOLLOWUP", name: "Log visits and follow-ups", category: "CREATE" },
    { code: "LIAISON_FOLLOWUP_EDIT", name: "Edit visits and follow-ups", category: "EDIT" },
    { code: "LIAISON_FOLLOWUP_DELETE", name: "Delete visits and follow-ups", category: "DELETE", isSensitive: true },

    // Risks register
    { code: "LIAISON_RISK_CREATE", name: "Add risks", category: "CREATE" },
    { code: "LIAISON_RISK_EDIT", name: "Edit risks", category: "EDIT" },
    { code: "LIAISON_RISK_DELETE", name: "Delete risks", category: "DELETE", isSensitive: true },

    // Reports, recycle bin & setup
    { code: "LIAISON_EXPORT", name: "Export reports", category: "EXPORT" },
    { code: "LIAISON_REPORT_SCHEDULE", name: "Manage email report schedules", category: "CONFIGURE", description: "Create, change and send scheduled email reports, and pick who gets them" },
    { code: "LIAISON_DELETE", name: "Access recycle bin and restore", category: "DELETE", isSensitive: true },
    { code: "LIAISON_PURGE", name: "Permanently delete from recycle bin", category: "DELETE", isSensitive: true },
    { code: "LIAISON_TEMPLATE_CREATE", name: "Create saved routes (templates)", category: "CREATE" },
    { code: "LIAISON_TEMPLATE_EDIT", name: "Edit saved routes (templates)", category: "EDIT" },
    { code: "LIAISON_TEMPLATE_DELETE", name: "Archive saved routes (templates)", category: "DELETE", isSensitive: true },
    { code: "LIAISON_MASTERS_CREATE", name: "Add masters", category: "CREATE" },
    { code: "LIAISON_MASTERS", name: "Edit masters", category: "CONFIGURE" },
    { code: "LIAISON_MASTERS_DELETE", name: "Archive masters", category: "DELETE", isSensitive: true },
    { code: "LIAISON_MANAGE", name: "Access settings and module governance", category: "ADMINISTER", isSensitive: true },
  ],
  // One row per sidebar page, in sidebar order and with the sidebar's labels (owner, 29 Dec 2026).
  // Every row has its own view permission, so a tick on one row never depends on another.
  // Letters, documents, payments, visits and risks have no row while the milestone page hides them
  // (SHOW_REGISTERS in app/liaison/cases/[id]/page.tsx). Add their rows back with that section.
  submodules: [
    {
      code: "LIAISON_WORK",
      name: "Liaison work",
      routePrefix: "/liaison",
      transactions: [
        {
          code: "LIAISON_DASHBOARD",
          name: "Dashboard",
          description: "Liaison home page",
          routePath: "/liaison",
          actions: {
            view: ["LIAISON_DASHBOARD_VIEW"],
          },
        },
        {
          code: "LIAISON_DAILY_TRACKER",
          name: "Daily tracker",
          description: "Daily work logs and their sub-tasks. Approve covers daily sheets, tasks and due date extensions",
          routePath: "/liaison/daily-tracker",
          actions: {
            view: ["LIAISON_DAILY_TRACKER_VIEW"],
            create: ["LIAISON_DAILY_TRACKER_CREATE", "LIAISON_TASK_CREATE"],
            edit: ["LIAISON_DAILY_TRACKER_EDIT", "LIAISON_TASK_EDIT"],
            delete: ["LIAISON_DAILY_TRACKER_DELETE", "LIAISON_TASK_DELETE"],
            approve: ["LIAISON_DAILY_TRACKER_APPROVE", "LIAISON_EXTENSION_APPROVE", "LIAISON_TASK_APPROVE"],
          },
        },
        {
          code: "LIAISON_CASES",
          name: "Milestones",
          description: "Milestone list, milestone page and project page. Approve covers closing a milestone",
          routePath: "/liaison/milestones",
          actions: {
            view: ["LIAISON_MILESTONE_VIEW"],
            create: ["LIAISON_CASE_CREATE"],
            edit: ["LIAISON_CASE_EDIT"],
            delete: ["LIAISON_CASE_DELETE"],
            approve: ["LIAISON_APPROVE"],
          },
        },
        {
          code: "LIAISON_APPROVALS",
          name: "Approvals",
          description: "Milestone stages: add, update, remove and approve",
          routePath: "/liaison/approvals",
          actions: {
            view: ["LIAISON_APPROVALS_VIEW"],
            create: ["LIAISON_STAGE_CREATE"],
            edit: ["LIAISON_STAGE_UPDATE"],
            delete: ["LIAISON_STAGE_DELETE"],
            approve: ["LIAISON_STAGE_APPROVE"],
          },
        },
        {
          code: "LIAISON_TIMELINE",
          name: "Timeline",
          description: "Milestones and stages on a calendar",
          routePath: "/liaison/timeline",
          actions: {
            view: ["LIAISON_TIMELINE_VIEW"],
          },
        },
        {
          code: "LIAISON_PACKS",
          name: "Pre Defined Templates",
          description: "Saved multi-milestone templates",
          routePath: "/liaison/pre-defined-templates",
          actions: {
            view: ["LIAISON_PACK_VIEW"],
            create: ["LIAISON_PACK_CREATE"],
            delete: ["LIAISON_PACK_DELETE"],
          },
        },
        {
          code: "LIAISON_PERFORMANCE",
          name: "Performance",
          description: "Everyone's scores and daily timeline, in the person's projects",
          routePath: "/liaison/performance",
          actions: {
            view: ["LIAISON_PERFORMANCE_VIEW"],
          },
        },
        {
          code: "LIAISON_REPORTS",
          name: "Activity Report",
          description: "Export covers the Excel buttons on every Liaison page",
          routePath: "/liaison/reports",
          actions: {
            view: ["LIAISON_REPORT_VIEW"],
            export: ["LIAISON_EXPORT"],
          },
        },
      ],
    },
    {
      code: "LIAISON_SETUP",
      name: "Setup",
      routePrefix: "/liaison/masters",
      transactions: [
        {
          code: "LIAISON_MASTERS_PAGE",
          name: "Masters",
          description: "Projects, sub-projects, authorities, contacts, liaison types, statuses and priorities",
          routePath: "/liaison/masters",
          actions: {
            view: ["LIAISON_MASTERS_VIEW"],
            create: ["LIAISON_MASTERS_CREATE"],
            edit: ["LIAISON_MASTERS"],
            delete: ["LIAISON_MASTERS_DELETE"],
          },
        },
        {
          code: "LIAISON_TEMPLATES",
          name: "Saved routes",
          description: "Stage routes used to start a milestone",
          routePath: "/liaison/masters/templates",
          actions: {
            view: ["LIAISON_TEMPLATE_VIEW"],
            create: ["LIAISON_TEMPLATE_CREATE"],
            edit: ["LIAISON_TEMPLATE_EDIT"],
            delete: ["LIAISON_TEMPLATE_DELETE"],
          },
        },
        {
          code: "LIAISON_RECYCLE_BIN",
          name: "Recycle bin",
          description: "View covers restoring. Delete removes records permanently",
          routePath: "/liaison/recycle-bin",
          isSensitive: true,
          actions: {
            view: ["LIAISON_DELETE"],
            delete: ["LIAISON_PURGE"],
          },
        },
        {
          code: "LIAISON_SETTINGS_PAGE",
          name: "Settings",
          description: "Create covers email report schedules. Edit covers rules, workflows and working days",
          routePath: "/liaison/settings",
          isSensitive: true,
          actions: {
            view: ["LIAISON_SETTINGS_VIEW"],
            create: ["LIAISON_REPORT_SCHEDULE"],
            edit: ["LIAISON_SETTINGS_EDIT"],
          },
        },
        {
          code: "LIAISON_RBAC",
          name: "Access & roles",
          description: "View gives full control of Liaison Tracker, including this page",
          routePath: "/liaison/settings/rbac",
          isSensitive: true,
          actions: {
            view: ["LIAISON_MANAGE"],
          },
        },
      ],
    },
    {
      code: "LIAISON_HELP",
      name: "Help",
      routePrefix: "/liaison/learning",
      transactions: [
        {
          code: "LIAISON_LEARNING",
          name: "Learning guide",
          description: "How to use Liaison Tracker",
          routePath: "/liaison/learning",
          actions: {
            view: ["LIAISON_LEARNING_VIEW"],
          },
        },
      ],
    },
  ],
  defaultPolicies: {
    STANDARD: ["LIAISON_VIEW", ...PAGES, "LIAISON_DAILY_TRACKER_VIEW"],
    LIAISON_EXECUTIVE: [
      "LIAISON_VIEW",
      ...PAGES,
      "LIAISON_DAILY_TRACKER_VIEW",
      "LIAISON_DAILY_TRACKER_CREATE",
      "LIAISON_DAILY_TRACKER_EDIT",
      "LIAISON_TASK_CREATE",
      "LIAISON_TASK_EDIT",
      "LIAISON_STAGE_UPDATE",
      "LIAISON_LETTER_CREATE",
      "LIAISON_LETTER_EDIT",
      "LIAISON_DOC_UPLOAD",
      "LIAISON_DOC_EDIT",
      "LIAISON_PAYMENT_RECORD",
      "LIAISON_PAYMENT_EDIT",
      "LIAISON_FOLLOWUP",
      "LIAISON_FOLLOWUP_EDIT",
    ],
    LIAISON_MANAGER: [
      "LIAISON_VIEW",
      ...PAGES,
      "LIAISON_SETTINGS_VIEW",
      "LIAISON_DAILY_TRACKER_VIEW",
      "LIAISON_DAILY_TRACKER_CREATE",
      "LIAISON_DAILY_TRACKER_EDIT",
      "LIAISON_DAILY_TRACKER_DELETE",
      "LIAISON_DAILY_TRACKER_APPROVE",
      "LIAISON_EXTENSION_APPROVE",
      "LIAISON_PERFORMANCE_VIEW",
      "LIAISON_CASE_CREATE",
      "LIAISON_CASE_EDIT",
      "LIAISON_APPROVE",
      "LIAISON_STAGE_CREATE",
      "LIAISON_STAGE_UPDATE",
      "LIAISON_STAGE_APPROVE",
      "LIAISON_TASK_CREATE",
      "LIAISON_TASK_EDIT",
      "LIAISON_TASK_DELETE",
      "LIAISON_TASK_APPROVE",
      "LIAISON_LETTER_CREATE",
      "LIAISON_LETTER_EDIT",
      "LIAISON_DOC_UPLOAD",
      "LIAISON_DOC_EDIT",
      "LIAISON_PAYMENT_RECORD",
      "LIAISON_PAYMENT_EDIT",
      "LIAISON_FOLLOWUP",
      "LIAISON_FOLLOWUP_EDIT",
      "LIAISON_RISK_CREATE",
      "LIAISON_RISK_EDIT",
      "LIAISON_EXPORT",
      "LIAISON_REPORT_SCHEDULE",
    ],
    LIAISON_MANAGEMENT: ALL,
    LIAISON_ADMIN: ALL,
  },
};

export default liaisonManifest;
