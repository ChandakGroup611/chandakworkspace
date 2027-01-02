import type { ModuleManifest } from "../types";

/**
 * Leadership Action Meeting: the project tracker reviewed in the HOD meeting, rebuilt from Zoho Projects
 * (portal "chandakgroup", 24 Dec 2026). Project group -> project -> (milestone) -> task list -> task.
 * Scope is by project: a person sees the projects in their user_module_access scope.
 * A task's owner can always post updates and change its status, whatever their role
 * (in Zoho, 7 "Read Only" users owned 116 open tasks they could not update).
 */
/** One view permission per sidebar page (owner, 27 Dec 2026), so access and roles can be set page by page. Home, Tasks and Projects use HOD_MEET_VIEW. */
const PAGE_VIEWS = ["HOD_MEET_MILESTONES_VIEW", "HOD_MEET_CALENDAR_VIEW", "HOD_MEET_APPROVALS_VIEW", "HOD_MEET_MEETING_VIEW", "HOD_MEET_FEED_VIEW", "HOD_MEET_DASHBOARDS_VIEW", "HOD_MEET_PORTFOLIO_VIEW", "HOD_MEET_SLIPPAGE_VIEW", "HOD_MEET_WORKLOAD_VIEW", "HOD_MEET_REPORTS_VIEW", "HOD_MEET_TEAMS_VIEW", "HOD_MEET_TEMPLATES_VIEW"];
const VIEW = ["HOD_MEET_VIEW", ...PAGE_VIEWS];
// Setup pages get their own view permission too (owner, 29 Dec 2026): a page without View is hidden and closed to that role.
const MEMBER = [...VIEW, "HOD_MEET_TASK_CREATE", "HOD_MEET_TASK_EDIT", "HOD_MEET_IMPORT_VIEW", "HOD_MEET_REASSIGN_VIEW"];
const MANAGER = [...MEMBER, "HOD_MEET_BIN_VIEW", "HOD_MEET_TASK_DELETE", "HOD_MEET_PROJECT_EDIT", "HOD_MEET_EXPORT", "HOD_MEET_AUDIT_VIEW"];
const ADMIN = [...MANAGER, "HOD_MEET_PROJECT_CREATE", "HOD_MEET_PROJECT_DELETE", "HOD_MEET_MANAGE", "HOD_MEET_SETTINGS_VIEW", "HOD_MEET_ACCESS_VIEW"];

const hodMeetManifest: ModuleManifest = {
  code: "HOD_MEET",
  name: "Leadership Action Meeting",
  description: "Project tracker for the leadership review: project groups, projects, task lists, tasks, due date changes and updates",
  icon: "ClipboardList",
  routePath: "/leadership-action-meeting",
  displayOrder: 10,
  status: "ACTIVE",
  rbacAdminRoute: "/leadership-action-meeting/settings/rbac",
  scopeConfig: {
    supportedTypes: ["all", "projects"],
    defaultType: "projects",
    entityLabel: "Leadership Action Meeting project",
  },
  roles: [
    { code: "STANDARD", name: "Viewer", description: "Sees projects and tasks in their projects. Can still update tasks they own.", isSystem: true },
    { code: "HOD_MEMBER", name: "HOD", description: "Head of department: adds tasks, updates tasks, posts updates and changes due dates with a reason.", isSystem: false },
    { code: "HOD_MANAGER", name: "Project manager", description: "Runs projects: everything an HOD does, plus task lists, milestones, deleting tasks and export.", isSystem: false },
    { code: "HOD_ADMIN", name: "Leadership Action Meeting admin", description: "Module owner: everything, including projects, groups and access settings.", isSystem: false },
  ],
  permissions: [
    { code: "HOD_MEET_VIEW", name: "View projects and tasks", category: "VIEW", description: "Projects and tasks in the person's project scope" },
    { code: "HOD_MEET_TASK_CREATE", name: "Add tasks", category: "CREATE" },
    { code: "HOD_MEET_TASK_EDIT", name: "Edit tasks", category: "EDIT", description: "Owners can always update their own tasks" },
    { code: "HOD_MEET_TASK_DELETE", name: "Delete tasks", category: "DELETE", isSensitive: true },
    { code: "HOD_MEET_PROJECT_CREATE", name: "Add projects and groups", category: "CREATE" },
    { code: "HOD_MEET_PROJECT_EDIT", name: "Edit projects, task lists and milestones", category: "EDIT" },
    { code: "HOD_MEET_PROJECT_DELETE", name: "Delete projects", category: "DELETE", isSensitive: true },
    { code: "HOD_MEET_EXPORT", name: "Export to Excel", category: "EXPORT" },
    { code: "HOD_MEET_MANAGE", name: "Access settings and reminders", category: "ADMINISTER", isSensitive: true },
    { code: "HOD_MEET_MILESTONES_VIEW", name: "Open Milestones", category: "VIEW" },
    { code: "HOD_MEET_CALENDAR_VIEW", name: "Open Calendar", category: "VIEW" },
    { code: "HOD_MEET_APPROVALS_VIEW", name: "Open Approvals", category: "VIEW" },
    { code: "HOD_MEET_MEETING_VIEW", name: "Open Review meeting", category: "VIEW" },
    { code: "HOD_MEET_FEED_VIEW", name: "Open Feed", category: "VIEW" },
    { code: "HOD_MEET_DASHBOARDS_VIEW", name: "Open Dashboards", category: "VIEW" },
    { code: "HOD_MEET_PORTFOLIO_VIEW", name: "Open Portfolio", category: "VIEW" },
    { code: "HOD_MEET_SLIPPAGE_VIEW", name: "Open Slippage", category: "VIEW" },
    { code: "HOD_MEET_WORKLOAD_VIEW", name: "Open Workload", category: "VIEW" },
    { code: "HOD_MEET_REPORTS_VIEW", name: "Open Reports", category: "VIEW" },
    { code: "HOD_MEET_TEAMS_VIEW", name: "Open Teams", category: "VIEW" },
    { code: "HOD_MEET_TEMPLATES_VIEW", name: "Open Templates", category: "VIEW" },
    { code: "HOD_MEET_AUDIT_VIEW", name: "Open Audit log", category: "VIEW" },
    { code: "HOD_MEET_IMPORT_VIEW", name: "Open Import tasks", category: "VIEW" },
    { code: "HOD_MEET_REASSIGN_VIEW", name: "Open Reassign tasks", category: "VIEW" },
    { code: "HOD_MEET_BIN_VIEW", name: "Open Recycle bin", category: "VIEW" },
    { code: "HOD_MEET_SETTINGS_VIEW", name: "Open Settings", category: "VIEW" },
    { code: "HOD_MEET_ACCESS_VIEW", name: "Open Access and roles", category: "VIEW" },
  ],
  // Mirrors the sidebar: one group per sidebar section, one row per page. Adding, editing and deleting stay on
  // Tasks and Projects (each action belongs to one page); the other pages are opened with their own view permission.
  submodules: [
    {
      code: "HOD_MEET_REVIEW",
      name: "Leadership review",
      routePrefix: "/leadership-action-meeting",
      transactions: [
        { code: "HOD_MEET_HOME", name: "Home", routePath: "/leadership-action-meeting", actions: { view: ["HOD_MEET_VIEW"] } },
        { code: "HOD_MEET_TASKS", name: "Tasks", routePath: "/leadership-action-meeting/tasks", actions: { view: ["HOD_MEET_VIEW"], create: ["HOD_MEET_TASK_CREATE"], edit: ["HOD_MEET_TASK_EDIT"], delete: ["HOD_MEET_TASK_DELETE"], export: ["HOD_MEET_EXPORT"] } },
        { code: "HOD_MEET_PROJECTS", name: "Projects", routePath: "/leadership-action-meeting/projects", actions: { view: ["HOD_MEET_VIEW"], create: ["HOD_MEET_PROJECT_CREATE"], edit: ["HOD_MEET_PROJECT_EDIT"], delete: ["HOD_MEET_PROJECT_DELETE"] } },
        { code: "HOD_MEET_MILESTONES", name: "Milestones", routePath: "/leadership-action-meeting/milestones", actions: { view: ["HOD_MEET_MILESTONES_VIEW"] } },
        { code: "HOD_MEET_CALENDAR", name: "Calendar", routePath: "/leadership-action-meeting/calendar", actions: { view: ["HOD_MEET_CALENDAR_VIEW"] } },
        { code: "HOD_MEET_APPROVALS", name: "Approvals", routePath: "/leadership-action-meeting/approvals", actions: { view: ["HOD_MEET_APPROVALS_VIEW"] } },
        { code: "HOD_MEET_MEETING", name: "Review meeting", routePath: "/leadership-action-meeting/meeting", actions: { view: ["HOD_MEET_MEETING_VIEW"] } },
        { code: "HOD_MEET_FEED", name: "Feed", routePath: "/leadership-action-meeting/feed", actions: { view: ["HOD_MEET_FEED_VIEW"] } },
      ],
    },
    {
      code: "HOD_MEET_INSIGHTS",
      name: "Insights",
      routePrefix: "/leadership-action-meeting",
      transactions: [
        { code: "HOD_MEET_DASHBOARDS", name: "Dashboards", routePath: "/leadership-action-meeting/dashboards", actions: { view: ["HOD_MEET_DASHBOARDS_VIEW"] } },
        { code: "HOD_MEET_PORTFOLIO", name: "Portfolio", routePath: "/leadership-action-meeting/portfolio", actions: { view: ["HOD_MEET_PORTFOLIO_VIEW"] } },
        { code: "HOD_MEET_SLIPPAGE", name: "Slippage", routePath: "/leadership-action-meeting/slippage", actions: { view: ["HOD_MEET_SLIPPAGE_VIEW"] } },
        { code: "HOD_MEET_WORKLOAD", name: "Workload", routePath: "/leadership-action-meeting/workload", actions: { view: ["HOD_MEET_WORKLOAD_VIEW"] } },
        { code: "HOD_MEET_REPORTS", name: "Reports", routePath: "/leadership-action-meeting/reports", actions: { view: ["HOD_MEET_REPORTS_VIEW"] } },
      ],
    },
    {
      code: "HOD_MEET_SETUP",
      name: "Setup",
      routePrefix: "/leadership-action-meeting",
      transactions: [
        { code: "HOD_MEET_IMPORT", name: "Import tasks", routePath: "/leadership-action-meeting/import", actions: { view: ["HOD_MEET_IMPORT_VIEW"] } },
        { code: "HOD_MEET_REASSIGN", name: "Reassign tasks", routePath: "/leadership-action-meeting/reassign", actions: { view: ["HOD_MEET_REASSIGN_VIEW"] } },
        { code: "HOD_MEET_BIN", name: "Recycle bin", routePath: "/leadership-action-meeting/bin", actions: { view: ["HOD_MEET_BIN_VIEW"] } },
        { code: "HOD_MEET_TEAMS", name: "Teams", routePath: "/leadership-action-meeting/teams", actions: { view: ["HOD_MEET_TEAMS_VIEW"] } },
        { code: "HOD_MEET_TEMPLATES", name: "Templates", routePath: "/leadership-action-meeting/templates", actions: { view: ["HOD_MEET_TEMPLATES_VIEW"] } },
        { code: "HOD_MEET_SETTINGS", name: "Settings", routePath: "/leadership-action-meeting/settings", actions: { view: ["HOD_MEET_SETTINGS_VIEW"], edit: ["HOD_MEET_MANAGE"] } },
        { code: "HOD_MEET_ACCESS", name: "Access and roles", routePath: "/leadership-action-meeting/settings/rbac", actions: { view: ["HOD_MEET_ACCESS_VIEW"] } },
        { code: "HOD_MEET_AUDIT", name: "Audit log", routePath: "/leadership-action-meeting/audit", actions: { view: ["HOD_MEET_AUDIT_VIEW"] } },
      ],
    },
  ],
  defaultPolicies: {
    STANDARD: VIEW,
    HOD_MEMBER: MEMBER,
    HOD_MANAGER: MANAGER,
    HOD_ADMIN: ADMIN,
  },
};

export default hodMeetManifest;
