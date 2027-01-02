"use client";

/**
 * Sidebar v2 — what changed (nav data and permission rules are unchanged from v1)
 * - Uses the --sidebar-* tokens, so themes can have a dark navigation rail on a light page.
 *   v1 used .theme-card-structural, which gave the rail rounded corners and, in some themes,
 *   overflow:hidden that clipped the collapse button and the compact module menu.
 * - Collapse/expand with the arrow at the top of the rail (remembered). When collapsed, hovering
 *   the rail opens it as an overlay above the page, so the page itself doesn't reflow; it closes
 *   again when the pointer (or keyboard focus) leaves.
 * - Only one module group is open at a time: opening one closes the others.

 * - Exactly one item looks "active". v1 highlighted every expanded group as active too.
 * - No hover bold / slide / icon rotate (text jitter).
 * - aria-current, aria-expanded, nav landmark, labelled icon buttons, Esc closes mobile menu.
 * - Removed React <Profiler> + useRenderLog from the production render path.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import {
  LayoutDashboard, Ticket, FileCheck2, ShieldAlert, Settings, Database, FolderKanban,
  ChevronsLeft, ShieldCheck, ChevronsRight, Workflow, UserCheck, Users, ChevronDown, BookOpen, LineChart, Upload, History, Gauge, LayoutTemplate, Stamp, CalendarDays, Rss, UsersRound,
  Trash2, LifeBuoy, Car, Wrench, Package, Calendar, Layers, PlusCircle, Clock, Settings2,
  FileText, CheckCircle2, RotateCcw, Building2, Send, HelpCircle, Key, FolderTree, X, Tag,
  Video, StickyNote, Wallet, DoorOpen, Zap, Search, PauseCircle, ChevronRight, Flag,
  BarChart3,
  GanttChart,
  CalendarCheck2,
  Network,
  ClipboardList,
} from "lucide-react";
import { usePermissions, useProfile } from "@/hooks/usePermissions";
import { useFleetPermissions } from "@/hooks/useFleetPermissions";
import type { FleetFunctionalModule } from "@/types/vehicleRbacTypes";
import { useTheme } from "@/components/theme/ThemeProvider";
import { getTheme } from "@/components/theme/theme-registry";
import { cn } from "@/lib/utils";
import ModuleSwitcher from "./ModuleSwitcher";

const COMPACT_KEY = "app_sidebar_compact";

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  badge?: string;
  badgeColor?: string;
  permission?: string | string[];
  fleetModule?: FleetFunctionalModule;
  subItems?: {
    label: string;
    href: string;
    scopeParam?: string;
    permission?: string | string[];
    fleetModule?: FleetFunctionalModule;
  }[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const taskNavGroups: NavGroup[] = [
  {
    label: "Core operations",
    items: [
      { 
        label: "Dashboard", 
        href: "/", 
        icon: LayoutDashboard,
        permission: ["WORKSPACES_VIEW", "TASKS_VIEW", "TICKETS_VIEW", "REQUIREMENTS_VIEW"],
        subItems: [
          { label: "Overview", href: "/?view=overview", permission: ["WORKSPACES_VIEW", "TASKS_VIEW", "TICKETS_VIEW", "REQUIREMENTS_VIEW"] },
          { label: "My portfolio", href: "/?view=portfolio", permission: ["WORKSPACES_VIEW", "TASKS_VIEW", "TICKETS_VIEW", "REQUIREMENTS_VIEW"] }
        ]
      },
      { label: "My support portal", href: "/support", icon: LifeBuoy, permission: "SUPPORT_PORTAL_VIEW" },
      { label: "Approval inbox", href: "/approvals", icon: CheckCircle2, permission: ["WORKSPACES_VIEW", "TASKS_VIEW", "REQUIREMENTS_VIEW", "TRIPS_APPROVE", "SUPER_ADMIN"] },
      {
        label: "Ticket tracking",
        href: "/tickets",
        icon: Ticket,
        permission: "TICKETS_VIEW",
        subItems: [
          { label: "All tickets", href: "/tickets", permission: "TICKETS_VIEW" },
          { label: "Extension approvals", href: "/tickets/approvals", permission: "TICKETS_VIEW" },
          { label: "Reports and analytics", href: "/tickets/reports", permission: "TICKETS_VIEW" }
        ]
      },
      { 
        label: "Requirements", 
        href: "/requirements", 
        icon: FileCheck2,
        permission: "REQUIREMENTS_VIEW",
        subItems: [
          { label: "All requirements", href: "/requirements", permission: "REQUIREMENTS_VIEW" },
          { label: "Requirement approvals", href: "/requirements/approvals", permission: "REQUIREMENTS_APPROVALS_VIEW" },
          { label: "Reports and analytics", href: "/requirements/reports", permission: "REQUIREMENTS_REPORTS_VIEW" }
        ]
      },
      { 
        label: "Workspaces", 
        href: "/workspaces", 
        icon: FolderKanban, 
        permission: "WORKSPACES_VIEW",
        subItems: [
          { label: "All workspaces", href: "/workspaces", permission: "WORKSPACES_VIEW" },
          { label: "Enrolled workspaces", href: "/workspaces/enrolled", permission: "ENROLLED_WORKSPACES_VIEW" },
          { label: "Workspace tasks", href: "/workspaces/tasks", permission: "TASKS_VIEW" },
          { label: "Extension approvals", href: "/workspaces/approvals", permission: ["WORKSPACES_VIEW", "TASKS_VIEW", "TASKS_APPROVE", "TASKS_MANAGE"] },
          { label: "Transfer tasks", href: "/workspaces/transfer-tasks", permission: "TASKS_TRANSFER_VIEW" },
          { label: "Bulk update members", href: "/workspaces/bulk-members", permission: ["TASKS_TRANSFER_VIEW", "WORKSPACES_UPDATE", "WORKSPACES_MANAGE", "TASKS_ASSIGN", "TASKS_MANAGE"] },
          { label: "Data migration", href: "/migration", permission: "DATA_MIGRATION_VIEW" },
          { label: "Reports and analytics", href: "/workspaces/reports", permission: "REPORTS_VIEW" }
        ]
      },
    ]
  },
  {
    label: "Governance and analysis",
    items: [
      { label: "SLA monitoring", href: "/sla", icon: ShieldAlert, permission: "SLA_VIEW" },
      { 
        label: "AMC & subscriptions", 
        href: "/amc", 
        icon: ShieldCheck, 
        permission: "AMC_VIEW",
        subItems: [
          { label: "Home", href: "/amc", permission: "AMC_VIEW" },
          { label: "Register", href: "/amc/register", permission: "AMC_VIEW" },
          { label: "Payments & renewals", href: "/amc/transactions", permission: "AMC_VIEW" },
          { label: "Reports and analytics", href: "/amc/reports", permission: "AMC_VIEW" }
        ]
      },
      { label: "Users", href: "/users", icon: Users, permission: "USERS_VIEW" },
      { label: "RBAC access policies", href: "/rbac", icon: Key, permission: ["IAM_VIEW", "IAM_MANAGE", "WORKSPACES_SHARE", "FLEET_SETTINGS", "DESIGN_SETTINGS", "DMS_SETTINGS", "MEET_SETTINGS", "BUDGET_SETTINGS", "AUDIT_SETTINGS", "AMC_MANAGE", "DASH_ADMIN"] },
      { label: "IAM controls", href: "/iam", icon: UserCheck, permission: "IAM_VIEW" },
      { label: "Learning hub", href: "/learning", icon: BookOpen, permission: ["WORKSPACES_VIEW", "TASKS_VIEW", "TICKETS_VIEW", "REQUIREMENTS_VIEW"] },
    ]
  },
  {
    label: "System base",
    items: [
      { 
        label: "Masters", 
        href: "/masters", 
        icon: Database,
        permission: "MASTERS_VIEW",
        subItems: [
          { label: "Module user master", href: "/masters/module-users", permission: ["USERS_VIEW", "IAM_VIEW", "MASTERS_VIEW"] },
          { label: "Companies", href: "/masters/companies", permission: "COMPANIES_VIEW" },
          { label: "Vendors", href: "/masters/vendors", permission: "MASTERS_VIEW" },
          { label: "System masters", href: "/masters", permission: "SYSTEM_MASTERS_VIEW" }
        ]
      },
      { label: "Trash", href: "/compliance", icon: Trash2, permission: "TRASH_VIEW" },
      { 
        label: "Settings", 
        href: "/settings", 
        icon: Settings,
        permission: "SETTINGS_MANAGE",
        subItems: [
          { label: "Design gallery", href: "/settings", permission: "SETTINGS_THEME_VIEW" },
          { label: "Organization & API", href: "/settings/organization", permission: "SETTINGS_MANAGE" },
          { label: "Task due-date extension approval policy", href: "/settings/task-extension-policy", permission: ["SETTINGS_MANAGE", "WORKSPACES_SHARE", "USERS_MANAGE", "SUPER_ADMIN"] },
          { label: "Microsoft, SSO & SAML", href: "/settings/identity", permission: "SETTINGS_IDENTITY_VIEW" },
          { label: "Communication centre", href: "/settings/communication", permission: "SETTINGS_COMMUNICATION_VIEW" },
          { label: "Notifications", href: "/settings/notifications", permission: "SETTINGS_NOTIFICATIONS_VIEW" },
          { label: "Billing and subscription", href: "/subscription", permission: "SETTINGS_MANAGE" }
        ]
      },
    ]
  }
];

const vehicleNavGroups: NavGroup[] = [
  {
    label: "Fleet operations",
    items: [
      { label: "Fleet dashboard", href: "/vehicle", icon: LayoutDashboard },
      { label: "Vehicle inventory", href: "/vehicle/inventory", icon: Car, fleetModule: "VEHICLES" },
      { label: "Register vehicle", href: "/vehicle/register", icon: PlusCircle, fleetModule: "REGISTER" },
      { label: "Daily trip sheets", href: "/vehicle/trips", icon: Calendar, fleetModule: "TRIPS" },
      { label: "Driver roster", href: "/vehicle/drivers", icon: Users, fleetModule: "DRIVERS" },
      { label: "Traveller allocations", href: "/vehicle/travelers", icon: UserCheck, fleetModule: "TRAVELERS" },
      { label: "Vehicle sales & disposals", href: "/vehicle/sales", icon: Tag, fleetModule: "SALES" },
    ]
  },
  {
    label: "Service and assets",
    items: [
      { label: "Document vault", href: "/vehicle/documents", icon: FileCheck2, fleetModule: "VEHICLES" },
      { label: "Service bills and job cards", href: "/vehicle/maintenance", icon: Wrench, fleetModule: "MAINTENANCE" },
      { label: "Parts and accessories", href: "/vehicle/parts", icon: Package, fleetModule: "PARTS" },
      { label: "Insurance vendors", href: "/vehicle/vendors", icon: ShieldCheck, fleetModule: "VENDORS" },
      { label: "Compliance and alerts", href: "/vehicle/alerts", icon: ShieldAlert, fleetModule: "ALERTS" },
    ]
  },
  {
    label: "Analytics and system",
    items: [
      { label: "Fleet reports", href: "/vehicle/reports", icon: LineChart, fleetModule: "REPORTS" },
      { label: "My assigned vehicles", href: "/vehicle/my-garage", icon: LifeBuoy, fleetModule: "MY_GARAGE" },
      { label: "Fleet guidelines and SOPs", href: "/vehicle/learning", icon: BookOpen, fleetModule: "LEARNING" },
      { label: "RBAC access policies", href: "/vehicle/rbac", icon: Key, fleetModule: "RBAC" },
      { label: "Fleet settings", href: "/vehicle/settings", icon: Settings, fleetModule: "SETTINGS" },
    ]
  }
];

// Department dashboards: each link opens the dashboard engine through /dashboards/<key>
// (full-page reload, so plain links; the engine page has its own "Portal home" button).
const dashboardsNavGroups: NavGroup[] = [
  {
    label: "Dashboards",
    items: [
      { label: "All dashboards", href: "/dashboards", icon: LayoutDashboard, permission: ["DASH_IT_VIEW", "DASH_MKT_VIEW", "DASH_ADM_VIEW", "DASH_ENGG_VIEW", "DASH_SFDC_VIEW", "DASH_CWS_VIEW"] },
      { label: "IT budget and expense", href: "/dashboards/it", icon: LineChart, permission: "DASH_IT_VIEW" },
      { label: "Marketing budget", href: "/dashboards/mkt", icon: LineChart, permission: "DASH_MKT_VIEW" },
      { label: "Admin access", href: "/dashboards/adm", icon: LineChart, permission: "DASH_ADM_VIEW" },
      { label: "Engineering budget", href: "/dashboards/engg", icon: LineChart, permission: "DASH_ENGG_VIEW" },
      { label: "Sales (Salesforce)", href: "/dashboards/sfdc", icon: LineChart, permission: "DASH_SFDC_VIEW" },
      { label: "Workspace admin", href: "/dashboards/cws", icon: LineChart, permission: "DASH_CWS_VIEW" },
      { label: "RBAC access policies", href: "/dashboards/settings/rbac", icon: Key, permission: ["DASH_ADMIN", "DASH_ADM_VIEW"] },
    ]
  }
];

const designNavGroups: NavGroup[] = [
  {
    label: "Overview and planning",
    items: [
      { label: "Management cockpit", href: "/design/cockpit", icon: LayoutDashboard, permission: "DESIGN_PROJECTS_VIEW" },
      { label: "Building section matrix", href: "/design/building-matrix", icon: Building2, permission: ["DESIGN_PROJECTS_VIEW", "MATRIX_EDIT"] },
      { label: "Expected deliverables", href: "/design/expected", icon: Calendar, permission: "DESIGN_PROJECTS_VIEW" },
    ],
  },
  {
    label: "Drawings and execution",
    items: [
      { label: "Drawing register", href: "/design/drawings", icon: FileText, permission: ["DRAWINGS_VIEW", "DRAWINGS_UPLOAD"] },
      { label: "Design approvals", href: "/design/approvals", icon: CheckCircle2, permission: ["DRAWINGS_APPROVE_GFC", "DRAWINGS_VIEW"] },
      { label: "Design tasks", href: "/design/tasks", icon: FileCheck2, permission: ["DESIGN_TASKS_VIEW", "DRAWINGS_VIEW", "DRAWINGS_UPLOAD"] },
      { label: "Transmittals & GFC handover", href: "/design/transmittals", icon: Send, permission: ["TRANSMITTALS_CREATE", "DRAWINGS_VIEW", "DRAWINGS_APPROVE_GFC"] },
    ],
  },
  {
    label: "Enterprise DMS",
    items: [
      {
        label: "DMS folders",
        href: "/design/dms",
        icon: FolderTree,
        permission: ["DMS_VIEW", "DMS_UPLOAD", "DMS_QC_APPROVE"],
        subItems: [
          { label: "Folders & documents", href: "/design/dms", permission: ["DMS_VIEW", "DMS_UPLOAD"] },
          { label: "DMS approvals", href: "/design/dms-approvals", permission: ["DMS_QC_APPROVE", "DRAWINGS_APPROVE_GFC"] },
          { label: "Transfer folders & docs", href: "/design/dms-transfer", permission: ["DMS_UPLOAD", "DMS_MASTERS_MANAGE", "DMS_SETTINGS"] },
          { label: "Folder & doc reports", href: "/design/dms-reports", permission: ["DMS_VIEW"] },
        ],
      },
    ],
  },
  {
    label: "Reports and governance",
    items: [
      { label: "Reports & analytics", href: "/design/reports", icon: LineChart, permission: "DESIGN_PROJECTS_VIEW" },
      { label: "Workflow settings", href: "/design/approval-chains", icon: Workflow, permission: ["DRAWINGS_VIEW", "DRAWINGS_APPROVE_GFC"] },
      { label: "Masters setup", href: "/design/masters", icon: Settings2, permission: ["DESIGN_MASTERS_MANAGE", "DMS_MASTERS_MANAGE", "DMS_INDEX_GROUPS_MANAGE", "DESIGN_PROJECTS_MANAGE"] },
      { label: "Users and access", href: "/design/rbac", icon: Key, permission: ["DESIGN_SETTINGS", "USERS_VIEW"] },
      { label: "Drawing trash", href: "/design/trash", icon: Trash2, permission: "SUPER_ADMIN" },
    ],
  },
];

const meetNavGroups: NavGroup[] = [
  {
    // Chandak Meet: each kind of record has its own list page (meetings, points, tasks, minutes,
    // decisions); clicking a row opens its detail page.
    label: "Meetings",
    items: [
      { label: "Home", href: "/meet", icon: LayoutDashboard, permission: "MEETINGS_VIEW" },
      { label: "Meetings", href: "/meet/meetings", icon: Video, permission: "MEETINGS_VIEW" },
      { label: "Calendar", href: "/meet/calendar", icon: Calendar, permission: "MEETINGS_VIEW" },
      { label: "Points", href: "/meet/points", icon: Tag, permission: ["MEETINGS_VIEW", "AGENDA_ADD_POINTS"] },
      { label: "Tasks", href: "/meet/tasks", icon: CheckCircle2, permission: ["MEETINGS_VIEW", "ACTION_ITEMS_UPDATE"] },
      { label: "Task tracker", href: "/meet/tracker", icon: Flag, permission: ["MEETINGS_VIEW", "ACTION_ITEMS_UPDATE"] },
      { label: "Task tracker report", href: "/meet/tracker/report", icon: LineChart, permission: ["MEETINGS_VIEW", "ACTION_ITEMS_UPDATE"] },
      { label: "Minutes (MoM)", href: "/meet/minutes", icon: FileText, permission: ["MEETINGS_VIEW", "MOM_RECORD_PUBLISH"] },
      { label: "Notes", href: "/meet/notes", icon: StickyNote, permission: "MEETINGS_VIEW" },
      { label: "Decisions", href: "/meet/decisions", icon: ShieldCheck, permission: ["MEETINGS_VIEW", "MOM_RECORD_PUBLISH"] },
      { label: "Ask Meet", href: "/meet/ask", icon: Search, permission: "MEETINGS_VIEW" },
    ]
  },
  {
    label: "Admin",
    items: [
      { label: "Reports", href: "/meet/reports", icon: LineChart, permission: "MEETINGS_VIEW" },
      { label: "Rooms", href: "/meet/rooms", icon: DoorOpen, permission: "MEET_SETTINGS" },
      {
        label: "Automations",
        href: "/meet/automations",
        icon: Zap,
        permission: "MEET_SETTINGS",
        subItems: [
          { label: "Rules and switches", href: "/meet/automations", permission: "MEET_SETTINGS" },
          { label: "Emails", href: "/meet/automations/emails", permission: "MEET_SETTINGS" },
        ],
      },
      {
        label: "Settings",
        href: "/meet/admin",
        icon: Settings2,
        permission: "MEET_SETTINGS",
        subItems: [
          { label: "Meeting rules", href: "/meet/admin?section=policies", permission: "MEET_SETTINGS" },
          { label: "Due dates and working days", href: "/meet/admin?section=settings", permission: "MEET_SETTINGS" },
          { label: "Overdue alerts", href: "/meet/admin?section=sla", permission: "MEET_SETTINGS" },
          { label: "Meeting types", href: "/meet/admin?section=types", permission: "MEET_SETTINGS" },
          { label: "Point categories", href: "/meet/admin?section=categories", permission: "MEET_SETTINGS" },
          { label: "Projects", href: "/meet/admin?section=projects", permission: "MEET_SETTINGS" },
          { label: "Meeting templates", href: "/meet/admin?section=templates", permission: "MEET_SETTINGS" },
          { label: "Rooms and door screens", href: "/meet/admin?section=rooms", permission: "MEET_SETTINGS" },
          { label: "Email sending (SMTP)", href: "/meet/admin?section=email", permission: "MEET_SETTINGS" },
        ],
      },
      {
        label: "Access & roles",
        href: "/meet/settings/rbac",
        icon: Key,
        permission: "MEET_SETTINGS",
        subItems: [
          { label: "People and roles", href: "/meet/settings/rbac", permission: "MEET_SETTINGS" },
          { label: "What each role can do", href: "/meet/admin?section=roles", permission: "MEET_SETTINGS" },
        ],
      },
    ]
  }
];

const hodMeetNavGroups: NavGroup[] = [
  {
    label: "Leadership review",
    items: [
      { label: "Home", href: "/leadership-action-meeting", icon: LayoutDashboard, permission: "HOD_MEET_VIEW" },
      { label: "Tasks", href: "/leadership-action-meeting/tasks", icon: CheckCircle2, permission: "HOD_MEET_VIEW" },
      { label: "Projects", href: "/leadership-action-meeting/projects", icon: FolderKanban, permission: "HOD_MEET_VIEW" },
      { label: "Milestones", href: "/leadership-action-meeting/milestones", icon: Flag, permission: "HOD_MEET_MILESTONES_VIEW" },
      { label: "Calendar", href: "/leadership-action-meeting/calendar", icon: CalendarDays, permission: "HOD_MEET_CALENDAR_VIEW" },
      { label: "Approvals", href: "/leadership-action-meeting/approvals", icon: Stamp, permission: "HOD_MEET_APPROVALS_VIEW" },
      { label: "Feed", href: "/leadership-action-meeting/feed", icon: Rss, permission: "HOD_MEET_FEED_VIEW" },
    ],
  },
  {
    label: "Insights",
    items: [
      { label: "Dashboards", href: "/leadership-action-meeting/dashboards", icon: LayoutDashboard, permission: "HOD_MEET_DASHBOARDS_VIEW" },
      { label: "Portfolio", href: "/leadership-action-meeting/portfolio", icon: BarChart3, permission: "HOD_MEET_PORTFOLIO_VIEW" },
      { label: "Slippage", href: "/leadership-action-meeting/slippage", icon: LineChart, permission: "HOD_MEET_SLIPPAGE_VIEW" },
      { label: "Owner Summary", href: "/leadership-action-meeting/workload", icon: Gauge, permission: "HOD_MEET_WORKLOAD_VIEW" },
      { label: "Reports", href: "/leadership-action-meeting/reports", icon: BarChart3, permission: "HOD_MEET_REPORTS_VIEW" },
    ],
  },
  {
    label: "Setup",
    items: [
      { label: "Import tasks", href: "/leadership-action-meeting/import", icon: Upload, permission: "HOD_MEET_IMPORT_VIEW" },
      { label: "Reassign tasks", href: "/leadership-action-meeting/reassign", icon: CheckCircle2, permission: "HOD_MEET_REASSIGN_VIEW" },
      { label: "Recycle bin", href: "/leadership-action-meeting/bin", icon: Trash2, permission: "HOD_MEET_BIN_VIEW" },
      { label: "Teams", href: "/leadership-action-meeting/teams", icon: UsersRound, permission: "HOD_MEET_TEAMS_VIEW" },
      { label: "Templates", href: "/leadership-action-meeting/templates", icon: LayoutTemplate, permission: "HOD_MEET_TEMPLATES_VIEW" },
      { label: "Settings", href: "/leadership-action-meeting/settings", icon: Settings, permission: "HOD_MEET_SETTINGS_VIEW" },
      { label: "Access & roles", href: "/leadership-action-meeting/settings/rbac", icon: Key, permission: "HOD_MEET_ACCESS_VIEW" },
      { label: "Audit log", href: "/leadership-action-meeting/audit", icon: History, permission: "HOD_MEET_AUDIT_VIEW" },
    ],
  },
];

const liaisonNavGroups: NavGroup[] = [
  {
    label: "Liaison work",
    items: [
      { label: "Dashboard", href: "/liaison", icon: LayoutDashboard, permission: "LIAISON_DASHBOARD_VIEW" },
      { label: "Daily tracker", href: "/liaison/daily-tracker", icon: CalendarCheck2, permission: "LIAISON_DAILY_TRACKER_VIEW" },
      { label: "Milestones", href: "/liaison/milestones", icon: Flag, permission: "LIAISON_MILESTONE_VIEW" },
      { label: "Approvals", href: "/liaison/approvals", icon: ShieldCheck, permission: "LIAISON_APPROVALS_VIEW" },
      { label: "Timeline", href: "/liaison/timeline", icon: GanttChart, permission: "LIAISON_TIMELINE_VIEW" },
      { label: "Pre Defined Templates", href: "/liaison/pre-defined-templates", icon: Layers, permission: "LIAISON_PACK_VIEW" },
      { label: "Org structure", href: "/liaison/org-structure", icon: Network, permission: "LIAISON_ORG_VIEW" },
      { label: "Activity Report", href: "/liaison/reports", icon: BarChart3, permission: "LIAISON_REPORT_VIEW" },
    ],
  },
  {
    label: "Setup",
    items: [
      { label: "Masters", href: "/liaison/masters", icon: Database, permission: "LIAISON_MASTERS_VIEW" },
      { label: "Recycle bin", href: "/liaison/recycle-bin", icon: Trash2, permission: "LIAISON_DELETE" },
      { label: "Settings", href: "/liaison/settings", icon: Settings, permission: "LIAISON_SETTINGS_VIEW" },
      { label: "Access & roles", href: "/liaison/settings/rbac", icon: Key, permission: "LIAISON_MANAGE" },
    ],
  },
  {
    label: "Help",
    items: [
      { label: "Learning guide", href: "/liaison/learning", icon: BookOpen, permission: "LIAISON_LEARNING_VIEW" },
    ],
  },
];

const auditNavGroups: NavGroup[] = [
  {
    label: "Strategic governance",
    items: [
      {
        label: "Executive cockpit",
        href: "/audit",
        icon: LayoutDashboard,
        permission: "AUDIT_VIEW",
        subItems: [
          { label: "Executive summary", href: "/audit?view=COCKPIT", permission: "AUDIT_VIEW" },
          { label: "Risk & entity treemap", href: "/audit?view=TREEMAP_TOPOLOGY", permission: "AUDIT_VIEW" },
          { label: "Site digital twin", href: "/audit?view=DIGITAL_TWIN", permission: "AUDIT_VIEW" },
          { label: "Materiality & sampling", href: "/audit?view=SAMPLING_MATERIALITY", permission: "AUDIT_VIEW" },
          { label: "Root cause fishbone", href: "/audit?view=ROOT_CAUSE_FISHBONE", permission: "AUDIT_VIEW" },
          { label: "Financial waterfall", href: "/audit?view=FINANCIAL_WATERFALL", permission: "AUDIT_VIEW" },
          { label: "RERA escrow flow", href: "/audit?view=RERA_ESCROW_FLOW", permission: "AUDIT_RERA_VIEW" },
          { label: "Resource burn Gantt", href: "/audit?view=RESOURCE_GANTT", permission: "AUDIT_VIEW" },
          { label: "Three lines of defense", href: "/audit?view=THREE_LINES_DEFENSE", permission: "AUDIT_VIEW" },
          { label: "Project hex matrix", href: "/audit?view=PROJECT_HEX_MATRIX", permission: "AUDIT_VIEW" },
          { label: "Issue aging pyramid", href: "/audit?view=ISSUE_AGING_PYRAMID", permission: "AUDIT_VIEW" },
          { label: "Audit committee pack", href: "/audit?view=BAC_BOARD_PACK", permission: "AUDIT_VIEW" },
        ],
      },
      { label: "My work & requests", href: "/audit/my-work", icon: CheckCircle2, permission: "AUDIT_VIEW" },
      { label: "Audit universe", href: "/audit/universe", icon: Layers, permission: "AUDIT_VIEW" },
      { label: "Annual audit plan", href: "/audit/plan", icon: Calendar, permission: ["AUDIT_PLAN_MANAGE", "AUDIT_VIEW"] },
      { label: "Audit engagements", href: "/audit/engagements", icon: FolderKanban, permission: ["AUDIT_ENGAGEMENTS_MANAGE", "AUDIT_VIEW"] },
      {
        label: "AI program planner",
        href: "/audit/ai-planner",
        icon: Zap,
        permission: ["AUDIT_PLAN_MANAGE", "AUDIT_ENGAGEMENTS_MANAGE"],
        subItems: [
          { label: "Universal scope engine", href: "/audit/ai-planner?mode=UNIVERSAL_SCOPE", permission: ["AUDIT_PLAN_MANAGE", "AUDIT_ENGAGEMENTS_MANAGE"] },
          { label: "SOP program planner", href: "/audit/ai-planner?mode=SOP_PLANNER", permission: ["AUDIT_SOP_MANAGE", "AUDIT_PLAN_MANAGE"] },
          { label: "KRA scope audit", href: "/audit/ai-planner?mode=KRA_SCOPE", permission: ["AUDIT_KRA_MANAGE", "AUDIT_PLAN_MANAGE"] },
        ],
      },
    ],
  },
  {
    label: "Fieldwork execution",
    items: [
      { label: "Transaction sampling", href: "/audit/sampling", icon: Database, permission: ["AUDIT_FIELDWORK", "AUDIT_VIEW"] },
      { label: "Audit workpapers", href: "/audit/testing", icon: FileCheck2, permission: ["AUDIT_FIELDWORK", "AUDIT_VIEW"] },
      { label: "Evidence vault", href: "/audit/evidence", icon: FolderTree, permission: ["AUDIT_EVIDENCE_UPLOAD", "AUDIT_VIEW"] },
      {
        label: "Findings management",
        href: "/audit/findings",
        icon: ShieldAlert,
        permission: ["AUDIT_FINDINGS_MANAGE", "AUDIT_VIEW"],
        subItems: [
          { label: "Findings register", href: "/audit/findings?view=REGISTER", permission: ["AUDIT_FINDINGS_MANAGE", "AUDIT_VIEW"] },
          { label: "Fishbone root cause", href: "/audit/findings?view=FISHBONE_RCA", permission: ["AUDIT_FINDINGS_MANAGE", "AUDIT_VIEW"] },
          { label: "Issue aging pyramid", href: "/audit/findings?view=AGING_PYRAMID", permission: ["AUDIT_FINDINGS_MANAGE", "AUDIT_VIEW"] },
        ],
      },
      { label: "CAPA action tracker", href: "/audit/capa", icon: Workflow, permission: ["AUDIT_CAPA_MANAGE", "AUDIT_CAPA_RESPOND", "AUDIT_VIEW"] },
      { label: "Audit reports", href: "/audit/reports", icon: FileText, permission: ["AUDIT_REPORT_APPROVE", "AUDIT_VIEW"] },
      { label: "Analytics & fraud", href: "/audit/analytics", icon: LineChart, permission: "AUDIT_VIEW" },
      { label: "Live tracking", href: "/audit/data-feeds", icon: Database, permission: "AUDIT_VIEW" },
    ],
  },
  {
    label: "Real estate & compliance",
    items: [
      {
        label: "Real estate audit hub",
        href: "/audit/real-estate",
        icon: Building2,
        permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"],
        subItems: [
          { label: "Contractor RA bills", href: "/audit/real-estate?tab=RA_BILLS", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Material & steel recon", href: "/audit/real-estate?tab=MATERIAL_RECON", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Cost-to-complete (CTC)", href: "/audit/real-estate?tab=COST_TO_COMPLETE", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Land & JDA title", href: "/audit/real-estate?tab=LAND_JDA", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Sales & discount integrity", href: "/audit/real-estate?tab=SALES_INTEGRITY", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Real estate taxes (GST/TDS)", href: "/audit/real-estate?tab=TAX_TDR_COMPLIANCE", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Labor camp & HSE", href: "/audit/real-estate?tab=LABOR_HSE_AUDIT", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Customer milestones", href: "/audit/real-estate?tab=CUSTOMER_DEMANDS", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Commercial leasing & CAM", href: "/audit/real-estate?tab=COMMERCIAL_LEASING", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
          { label: "Handover & society CAM", href: "/audit/real-estate?tab=HANDOVER_CAM", permission: ["AUDIT_REAL_ESTATE", "AUDIT_VIEW"] },
        ],
      },
      { label: "MahaRERA compliance", href: "/audit/rera", icon: ShieldCheck, permission: ["AUDIT_RERA_VIEW", "AUDIT_VIEW"] },
      { label: "SOP repository", href: "/audit/sops", icon: BookOpen, permission: ["AUDIT_SOP_MANAGE", "AUDIT_VIEW"] },
      { label: "Controls library (RCM)", href: "/audit/controls", icon: ShieldCheck, permission: ["AUDIT_FIELDWORK", "AUDIT_VIEW"] },
    ],
  },
  {
    label: "Governance & settings",
    items: [
      {
        label: "Audit governance",
        href: "/audit/admin",
        icon: Settings2,
        permission: "AUDIT_SETTINGS",
        subItems: [
          { label: "Entities & projects", href: "/audit/admin?section=ENTITIES", permission: "AUDIT_SETTINGS" },
          { label: "Field-level RBAC", href: "/audit/admin?section=RBAC", permission: "AUDIT_SETTINGS" },
          { label: "AI model governance", href: "/audit/admin?section=AI_GOVERNANCE", permission: "AUDIT_SETTINGS" },
          { label: "Cryptographic ledger", href: "/audit/admin?section=SECURITY", permission: "AUDIT_SETTINGS" },
          { label: "Retention policies", href: "/audit/admin?section=RETENTION", permission: "AUDIT_SETTINGS" },
        ],
      },
      { label: "Access & roles", href: "/audit/settings/rbac", icon: Key, permission: "AUDIT_SETTINGS" },
    ],
  },
];

function getActiveBudgetProject(pathname: string): string | null {
  const m = pathname.match(/^\/budget\/(\d+)/);
  if (m) return m[1];
  if (pathname === "/budget" || pathname === "/budget/") return null;
  if (typeof document !== "undefined") {
    const cookieMatch = document.cookie.match(/(?:^|; )active_budget_project=([^;]*)/);
    if (cookieMatch && /^\d+$/.test(decodeURIComponent(cookieMatch[1]))) {
      return decodeURIComponent(cookieMatch[1]);
    }
  }
  return null;
}

function getBudgetRouteAction(path: string): string {
  if (path === "/budget" || path === "/budget/") return "home";
  if (path.startsWith("/budget/masters") || path.startsWith("/budget/admin/masters")) return "masters";
  if (path === "/budget/admin" || path === "/budget/admin/") return "admin:masters";
  const adminMatch = path.match(/^\/budget\/admin\/([^/?#]+)/);
  if (adminMatch) return `admin:${adminMatch[1]}`;
  const projTabMatch = path.match(/^\/budget\/\d+\/([^/?#]+)/);
  if (projTabMatch) return projTabMatch[1];
  const projOnlyMatch = path.match(/^\/budget\/(\d+)\/?$/);
  if (projOnlyMatch) return "overview";
  const tabMatch = path.match(/^\/budget\/([^/?#]+)/);
  if (tabMatch && !/^\d+$/.test(tabMatch[1])) return tabMatch[1];
  return "home";
}

function getBudgetNavGroups(projectId?: string | null): NavGroup[] {
  const p = projectId && /^\d+$/.test(projectId) ? `/budget/${projectId}` : "/budget";
  const to = (t: string) => (p === "/budget" ? `/budget/${t}` : `${p}/${t}`);
  return [
    {
      label: "Budget",
      items: [
        { label: "Portfolio overview", href: "/budget", icon: FolderKanban, permission: "BUDGET_VIEW" },
        { label: "Budgets registry", href: to("budgets"), icon: FileText, permission: "BUDGET_VIEW" },
        { label: "Create budget", href: "/budget/create", icon: PlusCircle, permission: ["BUDGET_PREPARE", "BUDGET_PROJECT_MANAGE"] },
        { label: "Project overview", href: to("overview"), icon: LayoutDashboard, permission: "BUDGET_VIEW" },
      ]
    },
    {
      label: "Prepare budget",
      items: [
        { label: "Budget sheet", href: to("entry"), icon: Layers, permission: ["BUDGET_PREPARE", "BUDGET_DEPT_EDIT"] },
        { label: "Tower workings", href: to("workings"), icon: Building2, permission: ["BUDGET_PREPARE", "BUDGET_DEPT_EDIT"] },
        { label: "Schedules", href: to("schedules"), icon: Calendar, permission: ["BUDGET_PREPARE", "BUDGET_DEPT_EDIT"] },
        { label: "Import Excel", href: to("import"), icon: Package, permission: ["BUDGET_PREPARE", "INCURRED_MANAGE"] },
      ]
    },
    {
      label: "Actuals",
      items: [
        { label: "Cost incurred", href: to("incurred"), icon: CheckCircle2, permission: ["INCURRED_MANAGE", "BUDGET_VIEW"] },
      ]
    },
    {
      label: "Reports",
      items: [
        { label: "Summary", href: to("summary"), icon: LineChart, permission: "BUDGET_VIEW" },
        { label: "Detail", href: to("detail"), icon: FileText, permission: "BUDGET_VIEW" },
        { label: "Compare versions", href: to("compare"), icon: RotateCcw, permission: "BUDGET_VIEW" },
        { label: "Periodic breakdown", href: to("periods"), icon: Clock, permission: "BUDGET_VIEW" },
      ]
    },
    {
      label: "Masters & setup",
      items: [
        { label: "Budget masters", href: "/budget/masters", icon: Database, permission: ["COST_HEADS_MANAGE", "BUDGET_PROJECT_MANAGE"] },
        { label: "Project hierarchy", href: to("setup"), icon: Settings2, permission: ["BUDGET_PROJECT_MANAGE", "BUDGET_SETTINGS"] },
        { label: "Access & roles", href: "/budget/admin/access", icon: Key, permission: "BUDGET_SETTINGS" },
        { label: "Workflow guide", href: to("guide"), icon: BookOpen, permission: "BUDGET_VIEW" },
      ]
    }
  ];
}

/* ---------- active-route rules (same behaviour as v1, pulled out of the render loop) ---------- */
function isItemActive(item: NavItem, pathname: string, searchParams: URLSearchParams | null) {
  if (item.href === "/requirements" && searchParams?.get("from") === "approvals") return false;
  if (pathname.startsWith("/budget") && item.href.startsWith("/budget")) {
    const currentAction = getBudgetRouteAction(pathname);
    const itemAction = getBudgetRouteAction(item.href);
    return Boolean(currentAction && itemAction && currentAction === itemAction);
  }

  const [baseHref, query] = item.href.split("?");
  if (query) {
    if (pathname === baseHref) {
      const itemParams = new URLSearchParams(query);
      let allMatch = true;
      itemParams.forEach((val, key) => {
        if (searchParams?.get(key) !== val) allMatch = false;
      });
      return allMatch;
    }
    return false;
  }

  switch (item.href) {
    case "/": return pathname === "/";
    case "/audit": return pathname === "/audit";
    case "/liaison": return pathname === "/liaison";
    case "/leadership-action-meeting": return pathname === "/leadership-action-meeting";
    case "/leadership-action-meeting/settings": return pathname === "/leadership-action-meeting/settings";
    // Settings has its own sub-page in the sidebar (Access & roles): light only the closest one
    case "/liaison/settings": return pathname === "/liaison/settings" || (pathname.startsWith("/liaison/settings/") && !pathname.startsWith("/liaison/settings/rbac"));
    case "/meet": return pathname === "/meet";
    // "All dashboards" is the list only; "All deliverables" (/dashboards/details) and each dashboard are other pages
    case "/dashboards": return pathname === "/dashboards";
    case "/design/cockpit":
      return ["/design", "/design/cockpit", "/design/matrix", "/design/dashboard", "/design/liaisoning"].includes(pathname);
    case "/design/transmittals":
      return ["/design/transmittals", "/design/handover", "/design/gfc"].includes(pathname);
    case "/design/reports":
      return ["/design/reports", "/design/intelligence", "/design/consultant-performance", "/design/revisions"].includes(pathname);
    case "/design/approval-chains":
      return ["/design/approval-chains", "/design/sla-calendar", "/design/notifications"].includes(pathname);
    case "/vehicle": return pathname === "/vehicle" || pathname === "/vehicle/dashboard";
    case "/design/masters":
      return ["/design/masters", "/design/projects", "/design/sub-projects", "/design/categories", "/design/packages", "/design/sub-packages", "/design/consultants", "/design/index-groups", "/design/authorities", "/design/templates"].includes(pathname);
    case "/amc":
      return pathname.startsWith("/amc");
    // A milestone opens at /liaison/cases/<id> (Cases merged into Milestones, 14 Dec 2026).
    case "/liaison/milestones":
      return pathname.startsWith("/liaison/milestones") || pathname.startsWith("/liaison/cases") || pathname.startsWith("/liaison/projects/");
    default:
      return pathname === item.href || pathname.startsWith(item.href + "/");
  }
}

function isSubActive(href: string, pathname: string, sp: URLSearchParams | null) {
  // Meet settings sections live on one page, picked by ?section= (no section = "policies")
  if (href.startsWith("/meet/admin?")) {
    const want = new URLSearchParams(href.split("?")[1]).get("section");
    return pathname === "/meet/admin" && (sp?.get("section") || "policies") === want;
  }
  if (href.startsWith("/audit") && href.includes("?")) {
    const [subBase, subQuery] = href.split("?");
    if (pathname !== subBase) return false;
    const want = new URLSearchParams(subQuery);
    const defaults: Record<string, Record<string, string>> = {
      "/audit": { view: "COCKPIT" },
      "/audit/ai-planner": { mode: "UNIVERSAL_SCOPE" },
      "/audit/findings": { view: "REGISTER" },
      "/audit/real-estate": { tab: "RA_BILLS" },
      "/audit/admin": { section: "ENTITIES" },
    };
    let allMatch = true;
    want.forEach((val, key) => {
      const actual = sp?.get(key) || defaults[subBase]?.[key] || "";
      if (actual !== val) allMatch = false;
    });
    return allMatch;
  }
  if (href === "/amc") return pathname === "/amc";
  if (href === "/amc/register") return pathname.startsWith("/amc/register") || pathname.startsWith("/amc/contracts") || pathname.startsWith("/amc/subscriptions");
  if (href === "/amc/transactions") return pathname.startsWith("/amc/transactions");
  if (href === "/amc/reports") return pathname.startsWith("/amc/reports") || pathname.startsWith("/amc/analytics");
  if (href === "/budget/masters") return pathname.startsWith("/budget/masters") || pathname.startsWith("/budget/admin/masters");
  if (pathname.startsWith("/budget") && href.startsWith("/budget")) {
    const currentAction = getBudgetRouteAction(pathname);
    const hrefAction = getBudgetRouteAction(href);
    return Boolean(currentAction && hrefAction && currentAction === hrefAction);
  }
  const view = sp?.get("view"), from = sp?.get("from"), ws = sp?.get("workspaceId");
  if (href === "/?view=overview" && pathname === "/deliverables") return true;
  if (href === "/" && pathname === "/deliverables") return true;
  if (href.startsWith("/?view=")) {
    const target = href.split("view=")[1];
    return pathname === "/" && (view === target || (!view && target === "overview"));
  }
  if (href === "/requirements/approvals") return pathname === href || (pathname === "/requirements" && from === "approvals");
  if (href === "/requirements") return pathname === href && from !== "approvals";
  if (href === "/workspaces/tasks") return pathname === href && !ws;
  if (href === "/workspaces") return pathname === href || (pathname === "/workspaces/tasks" && !!ws);
  if (href === "/design/projects") return pathname === href || pathname === "/design/masters";
  return pathname === href;
}

function getActiveModuleCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|; )active_module=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function useModuleContext(pathname: string) {
  return useMemo(() => {
    if (pathname.startsWith("/budget")) {
      const pId = getActiveBudgetProject(pathname);
      return { code: "ORG_BUDGET", groups: getBudgetNavGroups(pId), home: "/budget" };
    }
    if (pathname.startsWith("/meet")) return { code: "CHANDAK_MEET", groups: meetNavGroups, home: "/meet" };
    if (pathname.startsWith("/audit")) return { code: "AUDIT_LENS", groups: auditNavGroups, home: "/audit" };
    if (pathname.startsWith("/liaison")) return { code: "LIAISON", groups: liaisonNavGroups, home: "/liaison" };
    if (pathname.startsWith("/leadership-action-meeting")) return { code: "HOD_MEET", groups: hodMeetNavGroups, home: "/leadership-action-meeting" };
    if (pathname.startsWith("/vehicle")) return { code: "VEHICLE_DESK", groups: vehicleNavGroups, home: "/vehicle" };
    if (pathname.startsWith("/design")) return { code: "DESIGN_TRACKING", groups: designNavGroups, home: "/design" };
    if (pathname.startsWith("/dashboards")) return { code: "DASHBOARDS", groups: dashboardsNavGroups, home: "/dashboards" };
    
    // Shared global preference and account routes: preserve user's active module
    if (
      pathname.startsWith("/settings") ||
      pathname === "/profile" ||
      pathname.startsWith("/notifications") ||
      pathname.startsWith("/change-password")
    ) {
      const activeCookie = getActiveModuleCookie();
      if (activeCookie === "CHANDAK_MEET") return { code: "CHANDAK_MEET", groups: meetNavGroups, home: "/meet" };
      if (activeCookie === "AUDIT_LENS") return { code: "AUDIT_LENS", groups: auditNavGroups, home: "/audit" };
      if (activeCookie === "LIAISON") return { code: "LIAISON", groups: liaisonNavGroups, home: "/liaison" };
      if (activeCookie === "HOD_MEET") return { code: "HOD_MEET", groups: hodMeetNavGroups, home: "/leadership-action-meeting" };
      if (activeCookie === "ORG_BUDGET") {
        const pId = getActiveBudgetProject(pathname);
        return { code: "ORG_BUDGET", groups: getBudgetNavGroups(pId), home: "/budget" };
      }
      if (activeCookie === "VEHICLE_DESK") return { code: "VEHICLE_DESK", groups: vehicleNavGroups, home: "/vehicle" };
      if (activeCookie === "DESIGN_TRACKING") return { code: "DESIGN_TRACKING", groups: designNavGroups, home: "/design" };
      if (activeCookie === "DASHBOARDS") return { code: "DASHBOARDS", groups: dashboardsNavGroups, home: "/dashboards" };
      return { code: "TASK_WORKFLOW", groups: taskNavGroups, home: "/" };
    }

    return { code: "TASK_WORKFLOW", groups: taskNavGroups, home: "/" };
  }, [pathname]);
}

function Logo({ compact, invert }: { compact: boolean; invert: boolean }) {
  const src = compact ? "/chandak-40-icon.png" : "/Chandak_Group_Official_Logo.png";
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt="Chandak Group"
      className={cn("max-h-full max-w-full object-contain sidebar-logo", invert && "brightness-0 invert")}
      onError={(e) => {
        const t = e.currentTarget;
        if (t.src.endsWith(".png")) t.src = t.src.replace(/\.png$/, ".svg");
      }}
    />
  );
}

export default function Sidebar({ isOpenMobile, onCloseMobile }: { isOpenMobile?: boolean; onCloseMobile?: () => void }) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const { code: activeModuleCode, groups: navGroups, home: moduleHomeHref } = useModuleContext(pathname);
  const { theme, mode } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const darkRail = getTheme(theme).sidebarTone === "dark" || mode === "dark";

  const [isCompact, setIsCompact] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTogglingRef = useRef(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // accordion: one module group open at a time
  const openOnly = (href: string) => setExpanded({ [href]: true });

  // when collapsed, the rail opens on hover (after a short delay, so passing the mouse across doesn't flicker it)
  const showFull = !isCompact || hoverOpen;
  const scheduleHover = (open: boolean) => {
    if (!isCompact || isTogglingRef.current) return;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      // keep the rail open while its module menu (a portalled popover) is open
      if (!open && document.querySelector("[data-radix-popper-content-wrapper]")) return;
      if (open && isTogglingRef.current) return;
      setHoverOpen(open);
    }, open ? 120 : 220);
  };
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);

  // remember collapsed state
  useEffect(() => {
    try {
      const saved = localStorage.getItem(COMPACT_KEY);
      // Tablets (below 1024 px) start with the narrow rail unless the person chose otherwise:
      // the full 248 px menu left page headers too little room
      setIsCompact(saved === null ? window.innerWidth < 1024 : saved === "1");
    } catch { /* ignore */ }
  }, []);
  const toggleCompact = () => {
    isTogglingRef.current = true;
    setIsCompact((c) => {
      const next = !c;
      setHoverOpen(false);
      try { localStorage.setItem(COMPACT_KEY, next ? "1" : "0"); } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent("sidebar:toggle", { detail: { compact: next } }));
      return next;
    });
    setTimeout(() => {
      isTogglingRef.current = false;
    }, 750);
  };

  // open the group that contains the current page; close the mobile drawer on navigation
  useEffect(() => {
    const owner = navGroups.flatMap((g) => g.items).find((i) => i.subItems && (isItemActive(i, pathname, searchParams) || i.subItems.some((s) => isSubActive(s.href, pathname, searchParams))));
    if (owner) openOnly(owner.href);
    setHoverOpen(false);
    onCloseMobile?.();
  }, [pathname, navGroups]);

  // synchronize active budget project cookie
  useEffect(() => {
    const m = pathname.match(/^\/budget\/(\d+)/);
    if (m && typeof document !== "undefined") {
      document.cookie = `active_budget_project=${m[1]}; path=/; max-age=31536000; SameSite=Lax`;
    }
  }, [pathname]);

  /* ---------- permissions (strict universal RBAC + module scoping) ---------- */
  const { hasPermission, hasAnyPermission, roleCode, loading: permsLoading, tickedDashboards = [], assignedModules = [] } = usePermissions();
  const { canReadModule, hasAnyFleetAccess } = useFleetPermissions();

  const isSuperAdmin = useMemo(() => {
    const code = (roleCode || "").toUpperCase();
    return ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(code) || hasPermission("SUPER_ADMIN") || hasPermission("SUPER_ADMIN_ACCESS");
  }, [roleCode, hasPermission]);

  const checkPerm = useCallback((perm?: string | string[]) => {
    if (!perm) return true;
    if (isSuperAdmin) return true;
    if (Array.isArray(perm)) return hasAnyPermission(perm);
    return hasPermission(perm);
  }, [isSuperAdmin, hasPermission, hasAnyPermission]);

  const hasActiveModuleEntitlement = useMemo(() => {
    if (permsLoading) return false;
    if (isSuperAdmin) {
      if (assignedModules.length === 0) return true;
      return assignedModules.includes(activeModuleCode);
    }
    if (pathname.startsWith("/amc") && assignedModules.includes("AMC")) {
      return true;
    }
    if (pathname.startsWith("/settings") || pathname === "/profile") {
      return assignedModules.length > 0;
    }
    return assignedModules.includes(activeModuleCode);
  }, [permsLoading, isSuperAdmin, assignedModules, activeModuleCode, pathname]);

  const visibleNavTree = useMemo(() => {
    if (permsLoading || !hasActiveModuleEntitlement) return [] as NavGroup[];
    return navGroups
      .map((group) => {
        const items = group.items
          .map((item) => {
            if (activeModuleCode === "VEHICLE_DESK") {
              if (item.fleetModule) return canReadModule(item.fleetModule) ? item : null;
              if (item.href === "/vehicle" && !hasAnyFleetAccess) return null;
              return item;
            }
            if (activeModuleCode === "DASHBOARDS") {
              if (item.href === "/dashboards") return checkPerm(item.permission) ? item : null;
              if (item.href === "/budget") {
                return isSuperAdmin || assignedModules.includes("ORG_BUDGET") ? item : null;
              }
              if (item.href.startsWith("/rbac")) {
                return isSuperAdmin || checkPerm("DASH_ADM_VIEW") ? item : null;
              }
              const dashKey = item.href.replace("/dashboards/", "");
              if (isSuperAdmin || tickedDashboards.includes(dashKey)) return item;
              return null;
            }
            if (item.href === "/amc" && assignedModules.length > 0 && !assignedModules.includes("AMC")) {
              return null;
            }
            if (!item.subItems) {
              return checkPerm(item.permission) ? item : null;
            }
            const subs = isSuperAdmin
              ? item.subItems
              : item.subItems.filter((s) => checkPerm(s.permission));
            if (subs.length > 0) return { ...item, subItems: subs };
            if (checkPerm(item.permission)) return { ...item, subItems: undefined };
            return null;
          })
          .filter(Boolean) as NavItem[];
        return items.length ? { ...group, items } : null;
      })
      .filter(Boolean) as NavGroup[];
  }, [permsLoading, hasActiveModuleEntitlement, navGroups, activeModuleCode, canReadModule, hasAnyFleetAccess, isSuperAdmin, checkPerm, tickedDashboards, assignedModules]);

  // Phone "More" page (approved 1 Dec 2026, board 13): the same permitted items as grouped cards
  // with coloured icon tiles, like a phone app's settings screen.
  const { data: profile } = useProfile();
  const [avatarError, setAvatarError] = useState(false);
  const [avatarRetry, setAvatarRetry] = useState(0);
  useEffect(() => {
    setAvatarError(false);
    setAvatarRetry(0);
  }, [profile?.profile_photo]);
  useEffect(() => {
    if (!avatarError || !profile?.profile_photo || avatarRetry >= 1) return;
    const t = window.setTimeout(() => {
      setAvatarError(false);
      setAvatarRetry((c) => c + 1);
    }, 2500);
    return () => window.clearTimeout(t);
  }, [avatarError, profile?.profile_photo, avatarRetry]);
  const TILE_HUES = [
    "var(--primary)",
    "var(--info)",
    "var(--success)",
    "var(--warning)",
    "var(--danger)",
    "var(--accent-soft-text)",
  ];
  let tileIndex = 0;
  const renderMoreNav = () => (
    <nav aria-label="Main navigation" className="flex flex-col gap-5">
      {visibleNavTree.map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h2 className="mb-2 px-1 text-[12px] font-semibold text-muted">{group.label}</h2>
          <ul className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--elevation-sm)]">
            {group.items.map((item, ii) => {
              const Icon = item.icon;
              const hue = TILE_HUES[tileIndex++ % TILE_HUES.length];
              const active = isItemActive(item, pathname, searchParams);
              const isOpen = expanded[item.href] ?? false;
              return (
                <li key={item.href} className={cn(ii > 0 && "border-t border-border")}>
                  <div className="flex items-center">
                    <Link
                      href={item.href}
                      prefetch={false}
                      aria-current={active ? "page" : undefined}
                      onClick={() => onCloseMobile?.()}
                      className="flex min-h-[52px] min-w-0 flex-1 items-center gap-3 px-3.5 py-2"
                    >
                      <span aria-hidden className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]" style={{ background: `color-mix(in srgb, ${hue} 14%, transparent)`, color: hue }}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className={cn("min-w-0 flex-1 truncate text-[14.5px]", active ? "font-semibold text-accent-soft-text" : "text-foreground")}>{item.label}</span>
                      {item.badge && <span className="rounded-full bg-sunken px-2 text-[11px] font-medium leading-5 text-muted tabular-nums">{item.badge}</span>}
                      {!item.subItems && <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />}
                    </Link>
                    {item.subItems && (
                      <button
                        type="button"
                        onClick={() => (isOpen ? setExpanded({}) : openOnly(item.href))}
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Hide" : "Show"} pages in ${item.label}`}
                        className="mr-1.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-hover"
                      >
                        <ChevronDown className={cn("h-4 w-4 transition-transform", !isOpen && "-rotate-90")} aria-hidden />
                      </button>
                    )}
                  </div>
                  {item.subItems && isOpen && (
                    <ul className="pb-1.5 pl-[58px] pr-3">
                      {item.subItems.map((sub) => {
                        const on = isSubActive(sub.href, pathname, searchParams);
                        return (
                          <li key={sub.href}>
                            <Link href={sub.href} prefetch={false} aria-current={on ? "page" : undefined} onClick={() => onCloseMobile?.()}
                              className={cn("flex min-h-10 items-center rounded-lg px-2 text-[13.5px]", on ? "bg-accent-soft font-semibold text-accent-soft-text" : "text-subtle hover:bg-surface-hover")}>
                              {sub.label}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );

  const renderNav = (compact: boolean) => (
    <nav
      aria-label="Main navigation"
      data-sidebar-nav="true"
      className="scrollbar-hide flex-1 overflow-y-auto overflow-x-hidden px-2 pb-24 pt-1 md:pb-4"
    >
      {visibleNavTree.map((group, gi) => (
        <div key={group.label} className={cn(gi > 0 && "mt-4")}>
          {compact ? (
            gi > 0 && <div className="mx-3 mb-2 h-px bg-sidebar-border" aria-hidden />
          ) : (
            // ui-audit-ignore-next-line overline group label in the nav rail
            <div className="px-3 pb-1.5 text-[11px] font-semibold text-sidebar-muted">{group.label}</div>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isItemActive(item, pathname, searchParams);
              const childActive = !!item.subItems?.some((s) => isSubActive(s.href, pathname, searchParams));
              const isOpen = expanded[item.href] ?? false;
              const showSelf = active && !childActive; // the leaf that owns the page gets the indicator

              return (
                <li key={item.href}>
                  <div className="relative flex items-center">
                    <Link
                      href={item.href}
                      prefetch={false}
                      title={compact ? item.label : undefined}
                      aria-label={compact ? item.label : undefined}
                      aria-current={showSelf ? "page" : undefined}
                      onClick={() => {
                        onCloseMobile?.();
                        if (item.subItems) openOnly(item.href);
                      }}
                      className={cn(
                        "group relative flex min-w-0 items-center rounded-md text-[13.5px] transition-colors",
                        compact ? "mx-auto h-10 w-10 justify-center" : "min-h-9 py-1.5 flex-1 gap-3 pl-3 pr-9",
                        showSelf
                          ? "bg-sidebar-active font-semibold text-sidebar-active-foreground"
                          : childActive
                            ? "font-semibold text-sidebar-foreground hover:bg-sidebar-hover"
                            : "text-sidebar-foreground hover:bg-sidebar-hover"
                      )}
                    >
                      {showSelf && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-sidebar-indicator" aria-hidden />}
                      <Icon className={cn("h-4 w-4 shrink-0", showSelf || childActive ? "opacity-100" : "opacity-75")} aria-hidden />
                      {/* long names wrap to a second line instead of being cut off ("Building section ma…") */}
                      {!compact && <span className="line-clamp-2 leading-snug" title={item.label}>{item.label}</span>}
                      {!compact && item.badge && (
                        <span className="ml-auto rounded px-1.5 text-[11px] font-medium leading-5 bg-sidebar-hover text-sidebar-muted tabular">{item.badge}</span>
                      )}
                    </Link>
                    {!compact && item.subItems && (
                      <button
                        type="button"
                        onClick={() => (isOpen ? setExpanded({}) : openOnly(item.href))}
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Collapse" : "Expand"} ${item.label}`}
                        className="absolute right-1 inline-flex h-7 w-7 items-center justify-center rounded text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground"
                      >
                        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !isOpen && "-rotate-90")} aria-hidden />
                      </button>
                    )}
                  </div>

                  {!compact && item.subItems && isOpen && (
                    <ul className="relative mb-1 ml-[22px] mt-0.5 space-y-0.5 border-l border-sidebar-border pl-2">
                      {item.subItems.map((sub) => {
                        const on = isSubActive(sub.href, pathname, searchParams);
                        return (
                          <li key={sub.href}>
                            <Link
                              href={sub.href}
                              prefetch={false}
                              aria-current={on ? "page" : undefined}
                              onClick={() => onCloseMobile?.()}
                              className={cn(
                                "relative flex min-h-8 py-1 items-center rounded-md px-2.5 text-[13px] transition-colors",
                                on ? "bg-sidebar-active font-semibold text-sidebar-active-foreground" : "text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground"
                              )}
                            >
                              {on && <span className="absolute -left-[9px] top-1.5 bottom-1.5 w-[2px] rounded bg-sidebar-indicator" aria-hidden />}
                              <span className="line-clamp-2 leading-snug" title={sub.label}>{sub.label}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

    </nav>
  );

  return (
    <>
      {/* Phones and tablets: the "More" page (1 Dec 2026). A real dialog (focus trap, Esc, aria-modal)
          that slides up full-screen, with your profile, the modules as app tiles and every permitted
          menu item in grouped cards. */}
      <Dialog.Root open={!!isOpenMobile} onOpenChange={(o) => { if (!o) onCloseMobile?.(); }}>
        <Dialog.Portal>
          <Dialog.Content className="fixed inset-0 z-[var(--z-modal)] flex flex-col bg-background text-foreground outline-none md:hidden data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=open]:duration-300 pt-[env(safe-area-inset-top)]">
            <Dialog.Title className="sr-only">More</Dialog.Title>
            <Dialog.Description className="sr-only">Your profile, modules and every page you can open</Dialog.Description>
            <div className="flex h-14 shrink-0 items-center justify-between px-4">
              <span className="text-[22px] font-semibold tracking-[-0.02em] text-heading">More</span>
              <Dialog.Close aria-label="Close" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface text-muted shadow-[var(--elevation-sm)] hover:text-foreground">
                <X className="h-5 w-5" aria-hidden />
              </Dialog.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(24px+env(safe-area-inset-bottom))]">
              <div className="flex flex-col gap-5">
                <Link href="/profile" prefetch={false} onClick={() => onCloseMobile?.()} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-[var(--elevation-sm)]">
                  <span className="app-hero inline-flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[15px] text-[15px] font-bold text-primary-foreground">
                    {profile?.profile_photo && !avatarError ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={avatarRetry > 0 && profile.profile_photo ? `${profile.profile_photo}${profile.profile_photo.includes("?") ? "&" : "?"}r=${avatarRetry}` : profile.profile_photo}
                        alt=""
                        onError={() => setAvatarError(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (profile?.full_name || "U").split(" ").map((w: string) => w[0]).slice(0, 2).join("").toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold text-foreground">{profile?.full_name || "Your profile"}</span>
                    <span className="block truncate text-[12.5px] text-muted">{profile?.email ? `${profile.email} · ` : ""}Profile and preferences</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                </Link>
                <section aria-label="Modules">
                  <h2 className="mb-2 px-1 text-[12px] font-semibold text-muted">Modules</h2>
                  <ModuleSwitcher variant="tiles" onCloseMobile={onCloseMobile} />
                </section>
                {renderMoreNav()}
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Desktop rail: adjusts width responsively so header and search bar adapt seamlessly */}
      <aside
        data-app-sidebar="true"
        data-module={activeModuleCode || undefined}
        className={cn(
          "relative z-[var(--z-sidebar)] hidden h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] select-none md:flex",
          showFull ? "w-[248px]" : "w-[64px]"
        )}
        onMouseEnter={() => scheduleHover(true)}
        onMouseLeave={() => scheduleHover(false)}
        onFocusCapture={() => { if (isCompact && !isTogglingRef.current) { if (hoverTimer.current) clearTimeout(hoverTimer.current); setHoverOpen(true); } }}
        onBlurCapture={(e) => { if (isCompact && !e.currentTarget.contains(e.relatedTarget as Node | null)) scheduleHover(false); }}
      >
        {/* collapse / expand arrow on the rail edge — centered on the topbar divider (56px) so it never overlaps the logo */}
        <button
          type="button"
          onClick={toggleCompact}
          aria-label={isCompact ? "Expand sidebar" : "Minimize sidebar"}
          aria-pressed={isCompact}
          className="group/toggle absolute -right-[13px] top-[43px] z-50 inline-flex h-[26px] w-[26px] items-center justify-center rounded-full border-2 border-background bg-theme-btn-primary text-theme-btn-primary-text shadow-sm transition-all duration-300 hover:shadow-md hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          {isCompact ? (
            <ChevronsRight className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
          ) : (
            <ChevronsLeft className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
          )}
          <span
            role="tooltip"
            className="pointer-events-none absolute left-full ml-2 top-1/2 -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-md border border-border bg-foreground px-2.5 py-1 text-[11.5px] font-medium text-background opacity-0 shadow-md transition-all duration-200 group-hover/toggle:translate-x-0 group-hover/toggle:opacity-100 group-focus-visible/toggle:translate-x-0 group-focus-visible/toggle:opacity-100"
          >
            {isCompact ? "Click to expand sidebar" : "Click to minimize sidebar"}
          </span>
        </button>

        <div className={cn("flex shrink-0 flex-col gap-3", showFull ? "px-3 pb-3 pt-4" : "items-center px-2 pb-2 pt-4")}>
          <Link href={moduleHomeHref} prefetch={false} aria-label="Chandak Workspace home" className={cn("flex items-center", showFull ? "h-11 px-1" : "h-9 w-9 justify-center")}>
            <Logo compact={!showFull} invert={mounted && darkRail} />
          </Link>
          <ModuleSwitcher isCompact={!showFull} />
        </div>

        {renderNav(!showFull)}
      </aside>
    </>
  );
}
