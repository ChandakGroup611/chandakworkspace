import type { ModuleManifest } from "../types";

const vehicleManifest: ModuleManifest = {
  code: "VEHICLE_DESK",
  name: "Vehicle Management Desk",
  description: "Fleet roster, vehicle requisition, drivers, trips, and maintenance logistics",
  icon: "Car",
  routePath: "/vehicle",
  displayOrder: 2,
  status: "ACTIVE",
  rbacAdminRoute: "/vehicle/settings/rbac",
  scopeConfig: {
    supportedTypes: ["all", "vehicles"],
    defaultType: "all",
    entityLabel: "Vehicle",
  },
  roles: [
    {
      code: "STANDARD",
      name: "Vehicle Requester",
      description: "Standard employee who can view fleet status and raise trip requests.",
      isSystem: true,
    },
    {
      code: "FLEET_LEAD",
      name: "Fleet Dispatcher / Lead",
      description: "Manages trips dispatch, drivers assignment, and daily maintenance logs.",
      isSystem: false,
    },
    {
      code: "FLEET_WORKSHOP",
      name: "Fleet Workshop",
      description: "Workshop maintenance & spare parts manager scoped to assigned fleet repairs.",
      isSystem: false,
    },
    {
      code: "FLEET_ADMIN",
      name: "Fleet Administrator",
      description: "Full control over vehicle assets, documents, vendors, and decommission.",
      isSystem: false,
    },
    {
      code: "VIEWER",
      name: "Fleet Viewer",
      description: "Read-only access to view vehicles and trip schedules.",
      isSystem: false,
    },
  ],
  permissions: [
    {
      code: "VEHICLES_VIEW",
      name: "View Vehicles",
      category: "VIEW",
      description: "View fleet roster and vehicle status",
    },
    {
      code: "VEHICLES_CREATE",
      name: "Create Vehicles",
      category: "CREATE",
      description: "Add new vehicle assets to the fleet",
    },
    {
      code: "VEHICLES_UPDATE",
      name: "Update Vehicles",
      category: "EDIT",
      description: "Update vehicle specs, odometer, and assignments",
    },
    {
      code: "VEHICLES_DOCUMENTS",
      name: "Manage Documents",
      category: "EDIT",
      description: "Upload and update insurance, PUC, and RC documents",
    },
    {
      code: "VEHICLES_DELETE",
      name: "Delete Vehicles",
      category: "DELETE",
      description: "Delete vehicle records permanently",
      isSensitive: true,
    },
    {
      code: "VEHICLES_DECOMMISSION",
      name: "Decommission Vehicles",
      category: "DELETE",
      description: "Decommission or retire fleet vehicles",
      isSensitive: true,
    },
    {
      code: "MAINTENANCE_VIEW",
      name: "View Maintenance",
      category: "VIEW",
      description: "View service history and maintenance logs",
    },
    {
      code: "MAINTENANCE_MANAGE",
      name: "Manage Maintenance",
      category: "EDIT",
      description: "Schedule services, log costs, and approve work orders",
    },
    {
      code: "PARTS_VENDORS_MANAGE",
      name: "Manage Parts & Vendors",
      category: "ADMINISTER",
      description: "Configure parts inventory, service centers, and vendors",
    },
    {
      code: "DRIVERS_MANAGE",
      name: "Manage Drivers",
      category: "ADMINISTER",
      description: "Assign drivers, manage licenses, and roster",
    },
    {
      code: "TRIPS_VIEW",
      name: "View Trips",
      category: "VIEW",
      description: "View trip schedules, itineraries, and logs",
    },
    {
      code: "TRIPS_REQUEST",
      name: "Request Trips",
      category: "CREATE",
      description: "Raise new trip requisitions",
    },
    {
      code: "TRIPS_DISPATCH",
      name: "Dispatch Trips",
      category: "APPROVE",
      description: "Approve, assign vehicles/drivers, and dispatch trips",
    },
    {
      code: "ALERTS_VIEW",
      name: "View Compliance Alerts",
      category: "VIEW",
      description: "View insurance, PUC, and tax expiry alerts",
    },
    {
      code: "REPORTS_VIEW",
      name: "View Fleet Reports",
      category: "VIEW",
      description: "View fleet utilization and expense analytics reports",
    },
    {
      code: "FLEET_SETTINGS",
      name: "Manage Fleet Settings",
      category: "CONFIGURE",
      description: "Configure vehicle policies, fuel logs, and module RBAC",
      isSensitive: true,
    },
  ],
  submodules: [
    {
      code: "FLEET_ASSETS",
      name: "Vehicles & Documents",
      routePrefix: "/vehicle/vehicles",
      transactions: [
        {
          code: "VEHICLES_REGISTER",
          name: "Vehicle Registry & Sales/Disposal",
          isSensitive: true,
          actions: {
            view: ["VEHICLES_VIEW"],
            create: ["VEHICLES_CREATE"],
            edit: ["VEHICLES_UPDATE", "VEHICLES_DOCUMENTS"],
            delete: ["VEHICLES_DELETE", "VEHICLES_DECOMMISSION"],
          },
        },
        {
          code: "FLEET_ALERTS_REPORTS",
          name: "Compliance Alerts & Fleet Reports",
          actions: {
            view: ["VEHICLES_VIEW", "ALERTS_VIEW", "REPORTS_VIEW"],
          },
        },
      ],
    },
    {
      code: "FLEET_OPERATIONS",
      name: "Trips, Travelers & Drivers",
      routePrefix: "/vehicle/trips",
      transactions: [
        {
          code: "FLEET_TRIPS",
          name: "Trips & Dispatch",
          actions: {
            view: ["TRIPS_VIEW"],
            create: ["TRIPS_REQUEST"],
            approve: ["TRIPS_DISPATCH"],
          },
        },
        {
          code: "FLEET_DRIVERS",
          name: "Drivers & Travelers Roster",
          actions: {
            view: ["VEHICLES_VIEW"],
            edit: ["DRIVERS_MANAGE"],
          },
        },
      ],
    },
    {
      code: "FLEET_WORKSHOP_GOV",
      name: "Maintenance, Parts & RBAC",
      routePrefix: "/vehicle/maintenance",
      transactions: [
        {
          code: "FLEET_MAINTENANCE",
          name: "Maintenance, Parts & Vendors",
          actions: {
            view: ["MAINTENANCE_VIEW"],
            edit: ["MAINTENANCE_MANAGE", "PARTS_VENDORS_MANAGE"],
          },
        },
        {
          code: "FLEET_RBAC_CONFIG",
          name: "Fleet Policies & RBAC",
          isSensitive: true,
          actions: {
            view: ["VEHICLES_VIEW"],
            edit: ["FLEET_SETTINGS"],
          },
        },
      ],
    },
  ],
  defaultPolicies: {
    STANDARD: ["VEHICLES_VIEW", "TRIPS_VIEW", "TRIPS_REQUEST", "ALERTS_VIEW", "REPORTS_VIEW"],
    VIEWER: ["VEHICLES_VIEW", "TRIPS_VIEW", "ALERTS_VIEW"],
    FLEET_WORKSHOP: ["VEHICLES_VIEW", "MAINTENANCE_VIEW", "MAINTENANCE_MANAGE", "PARTS_VENDORS_MANAGE"],
    FLEET_LEAD: [
      "VEHICLES_VIEW",
      "MAINTENANCE_VIEW",
      "MAINTENANCE_MANAGE",
      "DRIVERS_MANAGE",
      "TRIPS_VIEW",
      "TRIPS_REQUEST",
      "TRIPS_DISPATCH",
      "ALERTS_VIEW",
      "REPORTS_VIEW",
    ],
    FLEET_ADMIN: [
      "VEHICLES_VIEW",
      "VEHICLES_CREATE",
      "VEHICLES_UPDATE",
      "VEHICLES_DOCUMENTS",
      "VEHICLES_DELETE",
      "VEHICLES_DECOMMISSION",
      "MAINTENANCE_VIEW",
      "MAINTENANCE_MANAGE",
      "PARTS_VENDORS_MANAGE",
      "DRIVERS_MANAGE",
      "TRIPS_VIEW",
      "TRIPS_REQUEST",
      "TRIPS_DISPATCH",
      "ALERTS_VIEW",
      "REPORTS_VIEW",
      "FLEET_SETTINGS",
    ],
  },
};

export default vehicleManifest;
