import type { ModuleManifest } from "../types";

/**
 * Leadership Action Meeting: the project tracker reviewed in the HOD meeting, rebuilt from Zoho Projects
 * (portal "chandakgroup", 24 Dec 2026). Project group -> project -> (milestone) -> task list -> task.
 * Scope is by project: a person sees the projects in their user_module_access scope.
 * A task's owner can always post updates and change its status, whatever their role
 * (in Zoho, 7 "Read Only" users owned 116 open tasks they could not update).
 */
const VIEW = ["HOD_MEET_VIEW"];
const MEMBER = [...VIEW, "HOD_MEET_TASK_CREATE", "HOD_MEET_TASK_EDIT"];
const MANAGER = [...MEMBER, "HOD_MEET_TASK_DELETE", "HOD_MEET_PROJECT_EDIT", "HOD_MEET_EXPORT"];
const ADMIN = [...MANAGER, "HOD_MEET_PROJECT_CREATE", "HOD_MEET_PROJECT_DELETE", "HOD_MEET_MANAGE"];

const hodMeetManifest: ModuleManifest = {
  code: "HOD_MEET",
  name: "Leadership Action Meeting",
  description: "Project tracker for the leadership review: project groups, projects, task lists, tasks, due date changes and updates",
  icon: "ClipboardList",
  routePath: "/hod-meet",
  displayOrder: 10,
  status: "ACTIVE",
  rbacAdminRoute: "/hod-meet/settings/rbac",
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
  ],
  submodules: [
    {
      code: "HOD_MEET_WORK",
      name: "Projects and tasks",
      routePrefix: "/hod-meet",
      transactions: [
        {
          code: "HOD_MEET_PROJECTS",
          name: "Project groups, projects, milestones and task lists",
          routePath: "/hod-meet/projects",
          actions: { view: VIEW, create: ["HOD_MEET_PROJECT_CREATE"], edit: ["HOD_MEET_PROJECT_EDIT"], delete: ["HOD_MEET_PROJECT_DELETE"] },
        },
        {
          code: "HOD_MEET_TASKS",
          name: "Tasks, updates and due date changes",
          routePath: "/hod-meet/tasks",
          actions: { view: VIEW, create: ["HOD_MEET_TASK_CREATE"], edit: ["HOD_MEET_TASK_EDIT"], delete: ["HOD_MEET_TASK_DELETE"], export: ["HOD_MEET_EXPORT"] },
        },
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
