/**
 * Core Types & Contracts for Dynamic Module Registry & Module-Wise RBAC
 * Governance: Master Architecture Blueprint v2.0
 */

export type ModuleLifecycleStatus = "ACTIVE" | "BETA" | "DISABLED" | "ARCHIVED";

export type ScopeType =
  | "all"
  | "projects"
  | "departments"
  | "departments_projects"
  | "workspaces"
  | "vehicles"
  | "companies";

export interface ScopeConfiguration {
  supportedTypes: ScopeType[];
  defaultType: ScopeType;
  entityLabel?: string;
  /**
   * Records are limited per person (User access), not per role row: rows then only offer All and No access,
   * "Assigned records only" is not offered, and a limited person must have at least one project.
   */
  perUser?: boolean;
}

export type PermissionCategory =
  | "VIEW"
  | "CREATE"
  | "EDIT"
  | "DELETE"
  | "APPROVE"
  | "EXPORT"
  | "ADMINISTER"
  | "CONFIGURE";

export interface PermissionDeclaration {
  code: string;
  name: string;
  description?: string;
  category: PermissionCategory;
  isSensitive?: boolean;
}

export interface RoleDeclaration {
  code: string;
  name: string;
  description: string;
  isSystem: boolean; // Mandatory 'STANDARD' must have isSystem: true
}

export interface TransactionActionsDeclaration {
  view?: string[];
  create?: string[];
  edit?: string[];
  delete?: string[];
  approve?: string[];
  export?: string[];
}

export interface ModuleTransactionDeclaration {
  code: string;
  name: string;
  description?: string;
  routePath?: string;
  defaultScope?: ScopeType | "assigned_only" | "created_only" | "none";
  isSensitive?: boolean;
  actions: TransactionActionsDeclaration;
}

export interface ModuleSubModuleDeclaration {
  code: string;
  name: string;
  description?: string;
  routePrefix: string;
  transactions: ModuleTransactionDeclaration[];
}

export interface ModuleManifest {
  code: string;
  name: string;
  description: string;
  icon: string; // Lucide icon identifier
  routePath: string;
  displayOrder: number;
  status: ModuleLifecycleStatus;
  scopeConfig: ScopeConfiguration;
  rbacAdminRoute?: string;
  /** Permission that opens the module. Granted with any ticked row, so it needs no row of its own. */
  entryPermission?: string;
  roles: RoleDeclaration[]; // MUST contain STANDARD
  permissions: PermissionDeclaration[];
  /** Hierarchical Module -> Sub-module -> Transaction -> Action matrix */
  submodules?: ModuleSubModuleDeclaration[];
  defaultPolicies: Record<string, string[]>; // role_code -> permission codes
}

export interface ModuleRegistryContract {
  modules: Record<string, ModuleManifest>;
  getModules: () => ModuleManifest[];
  getModule: (code: string) => ModuleManifest | null;
  getActiveModules: () => ModuleManifest[];
}
