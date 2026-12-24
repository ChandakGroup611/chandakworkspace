import type { ModuleManifest } from "../types";

const amcManifest: ModuleManifest = {
  code: "AMC",
  name: "AMC & Subscriptions",
  description: "Annual maintenance contracts, warranty tracking, and vendor service level agreements",
  icon: "ShieldAlert",
  routePath: "/amc",
  displayOrder: 7,
  status: "ACTIVE",
  rbacAdminRoute: "/amc/settings/rbac",
  scopeConfig: {
    supportedTypes: ["all"],
    defaultType: "all",
  },
  roles: [
    {
      code: "STANDARD",
      name: "AMC Member",
      description: "Standard team member who can view active maintenance contracts and warranty coverage.",
      isSystem: true,
    },
    {
      code: "AMC_ADMIN",
      name: "AMC Administrator",
      description: "Full administrative control to create, renew, and terminate maintenance contracts.",
      isSystem: false,
    },
  ],
  permissions: [
    {
      code: "AMC_VIEW",
      name: "View AMC Contracts",
      category: "VIEW",
      description: "View annual maintenance contracts, terms, and renewals",
    },
    {
      code: "AMC_CREATE",
      name: "Create AMC & Subscriptions",
      category: "CREATE",
      description: "Register new AMC contracts and software subscriptions",
    },
    {
      code: "AMC_UPDATE",
      name: "Update AMC & Subscriptions",
      category: "EDIT",
      description: "Edit existing contract terms, renewals, and vendor details",
    },
    {
      code: "AMC_DELETE",
      name: "Delete AMC Records",
      category: "DELETE",
      description: "Archive or remove AMC contract entries",
      isSensitive: true,
    },
    {
      code: "AMC_MANAGE",
      name: "Manage AMC Governance",
      category: "ADMINISTER",
      description: "Full administrative control across contracts, subscriptions, and AMC RBAC",
      isSensitive: true,
    },
  ],
  submodules: [
    {
      code: "AMC_CONTRACTS",
      name: "Contracts & Subscriptions",
      routePrefix: "/amc",
      transactions: [
        {
          code: "AMC_REGISTER",
          name: "AMC Contracts, Subscriptions & Register",
          isSensitive: true,
          actions: {
            view: ["AMC_VIEW"],
            create: ["AMC_CREATE"],
            edit: ["AMC_UPDATE", "AMC_MANAGE"],
            delete: ["AMC_DELETE"],
          },
        },
        {
          code: "AMC_GOVERNANCE",
          name: "AMC Reports, Analytics & RBAC Settings",
          isSensitive: true,
          actions: {
            view: ["AMC_VIEW"],
            edit: ["AMC_MANAGE"],
          },
        },
      ],
    },
  ],
  defaultPolicies: {
    STANDARD: ["AMC_VIEW"],
    AMC_ADMIN: ["AMC_VIEW", "AMC_CREATE", "AMC_UPDATE", "AMC_DELETE", "AMC_MANAGE"],
  },
};

export default amcManifest;
