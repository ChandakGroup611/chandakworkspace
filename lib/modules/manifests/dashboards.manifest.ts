import type { ModuleManifest } from "../types";

const dashboardsManifest: ModuleManifest = {
  code: "DASHBOARDS",
  name: "Executive Dashboards",
  description: "Executive and departmental dashboards on live data (IT, Marketing, Admin, Engineering, SFDC)",
  icon: "LineChart",
  routePath: "/dashboards",
  displayOrder: 5,
  status: "ACTIVE",
  rbacAdminRoute: "/dashboards/settings/rbac",
  scopeConfig: {
    supportedTypes: ["all", "companies"],
    defaultType: "all",
    entityLabel: "Company",
  },
  roles: [
    {
      code: "STANDARD",
      name: "Dashboard Viewer",
      description: "Standard dashboard viewer with access to summary KPIs and drilldowns.",
      isSystem: true,
    },
    {
      code: "EDITOR",
      name: "Dashboard Analyst / Editor",
      description: "Full access to view, export data, configure views, and query conversational AI.",
      isSystem: false,
    },
  ],
  permissions: [
    {
      code: "DASH_VIEW",
      name: "View Dashboard",
      category: "VIEW",
      description: "View summary KPI cards and performance trends",
    },
    {
      code: "DASH_DETAILS",
      name: "View Details",
      category: "VIEW",
      description: "View granular tabular records and item breakdowns",
    },
    {
      code: "DASH_EXPORT",
      name: "Export Data",
      category: "EXPORT",
      description: "Export datasets to Excel, CSV, and PDF reports",
    },
    {
      code: "DASH_SCHEDULE",
      name: "Schedule Reports",
      category: "CREATE",
      description: "Configure automated email delivery schedules",
    },
    {
      code: "DASH_CHAT",
      name: "AI Analytics Assistant",
      category: "VIEW",
      description: "Ask conversational analytical questions via AI",
    },
    {
      code: "DASH_ADMIN",
      name: "Dashboard Administration",
      category: "CONFIGURE",
      description: "Configure data connections and module RBAC",
      isSensitive: true,
    },
  ],
  submodules: [
    {
      code: "DASH_VIEWS",
      name: "Executive & Department Dashboards",
      routePrefix: "/dashboards",
      transactions: [
        {
          code: "DASH_OVERVIEW",
          name: "KPI Gallery & Exports",
          actions: {
            view: ["DASH_VIEW"],
            create: ["DASH_SCHEDULE"],
            export: ["DASH_EXPORT"],
          },
        },
        {
          code: "DASH_DETAILS_DRILLDOWN",
          name: "Tabular Details & AI Chat",
          actions: {
            view: ["DASH_DETAILS", "DASH_CHAT"],
          },
        },
        {
          code: "DASH_RBAC_CONFIG",
          name: "Dashboard Settings & RBAC",
          isSensitive: true,
          actions: {
            view: ["DASH_VIEW"],
            edit: ["DASH_ADMIN"],
          },
        },
      ],
    },
  ],
  defaultPolicies: {
    STANDARD: ["DASH_VIEW", "DASH_DETAILS"],
    EDITOR: ["DASH_VIEW", "DASH_DETAILS", "DASH_EXPORT", "DASH_SCHEDULE", "DASH_CHAT"],
  },
};

export default dashboardsManifest;
