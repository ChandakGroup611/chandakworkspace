/**
 * Universal RBAC Permission Dependency, Hierarchy & Preset Engine
 *
 * Single pure source of truth imported by:
 * 1. Unified <UniversalRbacConsole /> / <PermissionHierarchyMatrix /> UI
 * 2. Server-side batch Save Changes & RBAC persistence actions
 * 3. Automated regression tests & CI governance checks
 *
 * Hierarchy: Module -> Sub-module -> Transaction -> Data Scope -> CRUD (View/Create/Edit/Delete/Approve/Export)
 */

import type { ModuleManifest, PermissionCategory } from "@/lib/modules/types";

export type CrudActionKey = "view" | "create" | "edit" | "delete" | "approve" | "export";

export const CRUD_ACTION_KEYS: readonly CrudActionKey[] = [
  "view",
  "create",
  "edit",
  "delete",
  "approve",
  "export",
] as const;

export const DEPENDENT_ACTIONS_REQUIRING_VIEW: readonly CrudActionKey[] = [
  "create",
  "edit",
  "delete",
  "approve",
  "export",
] as const;

export type RbacPresetKey = "READ_ONLY" | "FULL_ACCESS" | "CONSULTANT" | "SITE_ENGINEER";

export const RBAC_PRESET_DEFINITIONS: ReadonlyArray<{
  key: RbacPresetKey;
  label: string;
  description: string;
}> = [
  {
    key: "READ_ONLY",
    label: "Read Only",
    description: "View-only access across active module transactions; all mutations cleared.",
  },
  {
    key: "FULL_ACCESS",
    label: "Full Access",
    description: "Unrestricted All-data scope with all supported module actions enabled.",
  },
  {
    key: "CONSULTANT",
    label: "Consultant",
    description: "Project/assigned scope with view, create, edit and review coordination without delete/admin.",
  },
  {
    key: "SITE_ENGINEER",
    label: "Site Engineer",
    description: "Field/project scope with view, create, progress update & RFI upload without delete or final approve.",
  },
] as const;

export type DataScopeCode =
  | "ALL"
  | "PROJECTS"
  | "DEPARTMENTS"
  | "DEPARTMENTS_PROJECTS"
  | "WORKSPACES"
  | "VEHICLES"
  | "COMPANIES"
  | "ASSIGNED_ONLY"
  | "CREATED_ONLY"
  | "NONE";

export const DATA_SCOPE_OPTIONS: ReadonlyArray<{ value: DataScopeCode; label: string }> = [
  { value: "ALL", label: "All Data" },
  { value: "PROJECTS", label: "Assigned Projects" },
  { value: "DEPARTMENTS", label: "Assigned Departments" },
  { value: "DEPARTMENTS_PROJECTS", label: "Departments & Projects" },
  { value: "WORKSPACES", label: "Assigned Workspaces" },
  { value: "VEHICLES", label: "Assigned Vehicles" },
  { value: "COMPANIES", label: "Assigned Companies" },
  { value: "ASSIGNED_ONLY", label: "Assigned Records Only" },
  { value: "CREATED_ONLY", label: "Own / Created Only" },
  { value: "NONE", label: "No Access" },
];

export type TransactionActionMap = Partial<Record<CrudActionKey, string[]>>;

export interface TransactionMatrixRow {
  transactionCode: string;
  transactionName: string;
  /** Short note under the row name, when the manifest gives one */
  transactionDescription?: string;
  subModuleCode: string;
  scope: DataScopeCode;
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  approve: boolean;
  export: boolean;
  /** Which CRUD columns this transaction actually declares/supports */
  supportedActions: Record<CrudActionKey, boolean>;
  /** Exact manifest permission code(s) governed by each CRUD column */
  permissionCodesByAction: TransactionActionMap;
  /** Optional sensitivity marker (DELETE / ADMINISTER / CONFIGURE) */
  isSensitive?: boolean;
}

export interface SubModuleMatrixState {
  subModuleCode: string;
  subModuleName: string;
  routePrefix?: string;
  enabled: boolean;
  transactions: TransactionMatrixRow[];
}

export interface ModuleMatrixDraft {
  moduleCode: string;
  moduleName: string;
  enabled: boolean;
  defaultScope: DataScopeCode;
  supportedScopes: DataScopeCode[];
  subModules: SubModuleMatrixState[];
  /** Extra module-level permission codes outside transaction grid (if any) */
  extraPermissionCodes: string[];
  /** Module entry permission: granted whenever any row is ticked */
  entryPermissionCode?: string;
}

export interface DependencyViolation {
  moduleCode: string;
  subModuleCode?: string;
  transactionCode?: string;
  code:
    | "NONE_SCOPE_WITH_CRUD"
    | "VIEW_OFF_WITH_DEPENDENT_ACTION"
    | "DISABLED_MODULE_WITH_GRANTS"
    | "DISABLED_SUBMODULE_WITH_GRANTS"
    | "MISSING_VIEW_FOR_MUTATION";
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: DependencyViolation[];
}

export function normalizeDataScope(raw?: string | null): DataScopeCode {
  const upper = String(raw || "").trim().toUpperCase();
  if (!upper) return "NONE";
  if (upper === "NONE" || upper === "NO_ACCESS") return "NONE";
  if (upper === "ALL" || upper === "ALL_ACTIVE" || upper === "GLOBAL") return "ALL";
  if (upper === "PROJECTS" || upper === "PROJECT") return "PROJECTS";
  if (upper === "DEPARTMENTS" || upper === "DEPARTMENT" || upper === "DEPARTMENT_ONLY") {
    return "DEPARTMENTS";
  }
  if (upper === "DEPARTMENTS_PROJECTS") return "DEPARTMENTS_PROJECTS";
  if (upper === "WORKSPACES" || upper === "WORKSPACE") return "WORKSPACES";
  if (upper === "VEHICLES" || upper === "VEHICLE") return "VEHICLES";
  if (upper === "COMPANIES" || upper === "COMPANY") return "COMPANIES";
  if (upper === "ASSIGNED_ONLY" || upper === "ASSIGNED") return "ASSIGNED_ONLY";
  if (upper === "CREATED_ONLY" || upper === "OWNED" || upper === "SELF") return "CREATED_ONLY";
  return "ALL";
}

export function isNoAccessScope(scope?: string | null): boolean {
  return normalizeDataScope(scope) === "NONE";
}

export function scopeTypeToDbScope(scope: DataScopeCode): string {
  switch (scope) {
    case "ALL":
      return "all";
    case "PROJECTS":
      return "projects";
    case "DEPARTMENTS":
      return "departments";
    case "DEPARTMENTS_PROJECTS":
      return "departments_projects";
    case "WORKSPACES":
      return "workspaces";
    case "VEHICLES":
      return "vehicles";
    case "COMPANIES":
      return "companies";
    case "ASSIGNED_ONLY":
      return "assigned_only";
    case "CREATED_ONLY":
      return "created_only";
    case "NONE":
    default:
      return "none";
  }
}

export function getSupportedScopesForManifest(manifest: ModuleManifest): DataScopeCode[] {
  const mapped = (manifest.scopeConfig?.supportedTypes || ["all"]).map((s) =>
    normalizeDataScope(s)
  );
  const unique = Array.from(new Set<DataScopeCode>([...mapped, ...(manifest.scopeConfig?.perUser ? [] : (["ASSIGNED_ONLY"] as const)), "NONE"]));
  return unique;
}

export function getDefaultActiveScopeForManifest(manifest: ModuleManifest): DataScopeCode {
  const preferred = normalizeDataScope(manifest.scopeConfig?.defaultType || "all");
  return preferred === "NONE" ? "ALL" : preferred;
}

/**
 * Returns which CRUD checkboxes MUST be disabled in UI for a given transaction row.
 * A row without access stays clickable: ticking any action turns the row and its View on
 * (see updateDraftRowAction). Actions the row does not have are
 * disabled, and so is a row with no View of its own (its codes come from other rows).
 */
export function getDisabledActionsForRow(row: Pick<TransactionMatrixRow, "supportedActions">): Record<CrudActionKey, boolean> {
  return {
    view: !row.supportedActions.view,
    create: !row.supportedActions.view || !row.supportedActions.create,
    edit: !row.supportedActions.view || !row.supportedActions.edit,
    delete: !row.supportedActions.view || !row.supportedActions.delete,
    approve: !row.supportedActions.view || !row.supportedActions.approve,
    export: !row.supportedActions.view || !row.supportedActions.export,
  };
}

/**
 * Normalizes a single transaction row strictly obeying:
 * - Rule 1: Data Scope = NONE clears ALL CRUD permissions.
 * - Rule 2: View = OFF clears Create, Edit, Delete, Approve, Export.
 * - Unsupported actions are always forced false.
 */
export function normalizeTransactionRow(row: TransactionMatrixRow): TransactionMatrixRow {
  const scope = normalizeDataScope(row.scope);
  if (scope === "NONE") {
    return {
      ...row,
      scope: "NONE",
      view: false,
      create: false,
      edit: false,
      delete: false,
      approve: false,
      export: false,
    };
  }

  const view = Boolean(row.view) && row.supportedActions.view;
  if (!view) {
    return {
      ...row,
      scope,
      view: false,
      create: false,
      edit: false,
      delete: false,
      approve: false,
      export: false,
    };
  }

  return {
    ...row,
    scope,
    view: true,
    create: Boolean(row.create) && row.supportedActions.create,
    edit: Boolean(row.edit) && row.supportedActions.edit,
    delete: Boolean(row.delete) && row.supportedActions.delete,
    approve: Boolean(row.approve) && row.supportedActions.approve,
    export: Boolean(row.export) && row.supportedActions.export,
  };
}

/**
 * Applies a single user interaction cleanly on a transaction row.
 * Ticking Create, Edit, Delete, Approve or Export ticks View too, and a "No Access" row takes
 * `activeScope`. Unticking View clears the rest.
 */
export function updateTransactionRowAction(
  row: TransactionMatrixRow,
  action: CrudActionKey,
  checked: boolean,
  activeScope: DataScopeCode = "ALL"
): TransactionMatrixRow {
  if (isNoAccessScope(row.scope) && (!checked || !row.supportedActions[action] || activeScope === "NONE")) {
    return normalizeTransactionRow({ ...row, scope: "NONE" });
  }
  const scope = isNoAccessScope(row.scope) ? activeScope : row.scope;
  if (action === "view") {
    return normalizeTransactionRow({
      ...row,
      scope,
      view: checked,
      ...(checked
        ? {}
        : {
            create: false,
            edit: false,
            delete: false,
            approve: false,
            export: false,
          }),
    });
  }
  // No action works without View, so ticking one ticks View
  return normalizeTransactionRow({
    ...row,
    scope,
    view: row.view || (checked && row.supportedActions[action]),
    [action]: checked,
  });
}

/**
 * Applies one tick on a matrix row inside the whole draft. Ticking a row in a switched-off group
 * switches the group on; its other rows stay without access.
 */
export function updateDraftRowAction(
  draft: ModuleMatrixDraft,
  subModuleCode: string,
  transactionCode: string,
  action: CrudActionKey,
  checked: boolean
): ModuleMatrixDraft {
  if (!draft.enabled) return draft;
  const activeScope: DataScopeCode = isNoAccessScope(draft.defaultScope) ? "ALL" : draft.defaultScope;
  return {
    ...draft,
    subModules: draft.subModules.map((sub) => {
      if (sub.subModuleCode !== subModuleCode) return sub;
      const transactions = sub.transactions.map((tx) =>
        tx.transactionCode === transactionCode
          ? updateTransactionRowAction(tx, action, checked, activeScope)
          : sub.enabled
            ? tx
            : normalizeTransactionRow({ ...tx, scope: "NONE" })
      );
      return { ...sub, enabled: sub.enabled || transactions.some((tx) => tx.view), transactions };
    }),
  };
}

export function updateTransactionRowScope(
  row: TransactionMatrixRow,
  nextScopeRaw: string,
  fallbackViewOnEnable = true
): TransactionMatrixRow {
  const nextScope = normalizeDataScope(nextScopeRaw);
  if (nextScope === "NONE") {
    return normalizeTransactionRow({
      ...row,
      scope: "NONE",
      view: false,
      create: false,
      edit: false,
      delete: false,
      approve: false,
      export: false,
    });
  }
  const wasNone = isNoAccessScope(row.scope);
  return normalizeTransactionRow({
    ...row,
    scope: nextScope,
    view: wasNone && fallbackViewOnEnable ? row.supportedActions.view : row.view,
  });
}

/**
 * Normalizes an entire ModuleMatrixDraft preserving Rule 3 (parent disabled -> children cleared;
 * parent re-enabled -> NEVER resurrects cleared children).
 */
export function normalizeModuleDraft(draft: ModuleMatrixDraft): ModuleMatrixDraft {
  const normalizedScope = normalizeDataScope(draft.defaultScope);

  if (!draft.enabled || normalizedScope === "NONE") {
    return {
      ...draft,
      enabled: draft.enabled && normalizedScope !== "NONE",
      defaultScope: normalizedScope === "NONE" ? "NONE" : normalizedScope,
      subModules: draft.subModules.map((sub) => ({
        ...sub,
        enabled: false,
        transactions: sub.transactions.map((tx) =>
          normalizeTransactionRow({ ...tx, scope: "NONE", view: false })
        ),
      })),
    };
  }

  return {
    ...draft,
    enabled: true,
    defaultScope: normalizedScope,
    subModules: draft.subModules.map((sub) => {
      if (!sub.enabled) {
        return {
          ...sub,
          enabled: false,
          transactions: sub.transactions.map((tx) =>
            normalizeTransactionRow({ ...tx, scope: "NONE", view: false })
          ),
        };
      }
      return {
        ...sub,
        enabled: true,
        transactions: sub.transactions.map((tx) => normalizeTransactionRow(tx)),
      };
    }),
  };
}

/**
 * Toggles Module active flag without resurrecting previously cleared children on re-enable.
 */
export function toggleModuleDraftEnabled(
  draft: ModuleMatrixDraft,
  enabled: boolean,
  activeScopeFallback: DataScopeCode = "ALL"
): ModuleMatrixDraft {
  if (!enabled) {
    return normalizeModuleDraft({
      ...draft,
      enabled: false,
      defaultScope: "NONE",
    });
  }
  const nextScope =
    draft.defaultScope === "NONE" ? activeScopeFallback : draft.defaultScope;
  return {
    ...draft,
    enabled: true,
    defaultScope: nextScope,
    // Keep subModules as they are (cleared subModules stay cleared; never auto-resurrect!)
    subModules: draft.subModules.map((sub) => ({
      ...sub,
      transactions: sub.transactions.map((tx) => normalizeTransactionRow(tx)),
    })),
  };
}

/**
 * Toggles Sub-module active flag without resurrecting previously cleared CRUD flags on re-enable.
 */
export function toggleSubModuleEnabled(
  draft: ModuleMatrixDraft,
  subModuleCode: string,
  enabled: boolean
): ModuleMatrixDraft {
  return {
    ...draft,
    subModules: draft.subModules.map((sub) => {
      if (sub.subModuleCode !== subModuleCode) return sub;
      if (!enabled) {
        return {
          ...sub,
          enabled: false,
          transactions: sub.transactions.map((tx) =>
            normalizeTransactionRow({ ...tx, scope: "NONE", view: false })
          ),
        };
      }
      return {
        ...sub,
        enabled: true,
        transactions: sub.transactions.map((tx) => normalizeTransactionRow(tx)),
      };
    }),
  };
}

/**
 * Validates a ModuleMatrixDraft strictly (for both UI Save guard and Server Actions).
 */
export function validateModuleDraft(draft: ModuleMatrixDraft): ValidationResult {
  const errors: DependencyViolation[] = [];

  for (const sub of draft.subModules) {
    for (const tx of sub.transactions) {
      const anyCrud =
        tx.view || tx.create || tx.edit || tx.delete || tx.approve || tx.export;
      const anyDependent =
        tx.create || tx.edit || tx.delete || tx.approve || tx.export;

      if (!draft.enabled && (anyCrud || !isNoAccessScope(tx.scope))) {
        errors.push({
          moduleCode: draft.moduleCode,
          subModuleCode: sub.subModuleCode,
          transactionCode: tx.transactionCode,
          code: "DISABLED_MODULE_WITH_GRANTS",
          message: `Disabled module ${draft.moduleCode} cannot retain active permissions on ${tx.transactionName}.`,
        });
      }

      if (!sub.enabled && (anyCrud || !isNoAccessScope(tx.scope))) {
        errors.push({
          moduleCode: draft.moduleCode,
          subModuleCode: sub.subModuleCode,
          transactionCode: tx.transactionCode,
          code: "DISABLED_SUBMODULE_WITH_GRANTS",
          message: `Disabled sub-module ${sub.subModuleName} cannot retain active permissions on ${tx.transactionName}.`,
        });
      }

      if (isNoAccessScope(tx.scope) && anyCrud) {
        errors.push({
          moduleCode: draft.moduleCode,
          subModuleCode: sub.subModuleCode,
          transactionCode: tx.transactionCode,
          code: "NONE_SCOPE_WITH_CRUD",
          message: `${tx.transactionName}: Data Scope is "No Access (NONE)", so all action permissions must be OFF.`,
        });
      }

      if (!tx.view && anyDependent) {
        errors.push({
          moduleCode: draft.moduleCode,
          subModuleCode: sub.subModuleCode,
          transactionCode: tx.transactionCode,
          code: "VIEW_OFF_WITH_DEPENDENT_ACTION",
          message: `${tx.transactionName}: View permission is OFF, so Create/Edit/Delete/Approve/Export must be OFF.`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function categoryToActionKey(cat: PermissionCategory): CrudActionKey {
  switch (cat) {
    case "VIEW":
      return "view";
    case "CREATE":
      return "create";
    case "EDIT":
    case "CONFIGURE":
      return "edit";
    case "DELETE":
      return "delete";
    case "APPROVE":
      return "approve";
    case "EXPORT":
      return "export";
    case "ADMINISTER":
    default:
      return "edit";
  }
}

/**
 * Validates flat permission array + scope directly on the server against a manifest.
 */
export function validateFlatPermissionsAgainstManifest(
  manifest: ModuleManifest,
  permissionCodes: string[],
  scopeRaw?: string | null
): ValidationResult {
  const errors: DependencyViolation[] = [];
  const granted = new Set(permissionCodes);
  const scope = normalizeDataScope(scopeRaw || manifest.scopeConfig?.defaultType || "all");

  if (scope === "NONE" && granted.size > 0) {
    errors.push({
      moduleCode: manifest.code,
      code: "NONE_SCOPE_WITH_CRUD",
      message: `${manifest.name}: Data Scope is NONE so zero permissions can be granted.`,
    });
  }

  if (manifest.submodules && manifest.submodules.length > 0) {
    for (const sub of manifest.submodules) {
      for (const tx of sub.transactions) {
        const viewCodes = tx.actions.view || [];
        const hasView =
          viewCodes.length === 0
            ? true
            : viewCodes.some((c) => granted.has(c));

        const dependentCodes = [
          ...(tx.actions.create || []),
          ...(tx.actions.edit || []),
          ...(tx.actions.delete || []),
          ...(tx.actions.approve || []),
          ...(tx.actions.export || []),
        ];

        const grantedDependent = dependentCodes.filter((c) => granted.has(c));
        if (!hasView && grantedDependent.length > 0) {
          errors.push({
            moduleCode: manifest.code,
            subModuleCode: sub.code,
            transactionCode: tx.code,
            code: "MISSING_VIEW_FOR_MUTATION",
            message: `${manifest.code}/${tx.name}: Cannot grant [${grantedDependent.join(", ")}] without View permission (${viewCodes.join(", ")}).`,
          });
        }
      }
    }
  } else {
    // Fallback check when manifest doesn't yet define submodules
    const permByCode = new Map(manifest.permissions.map((p) => [p.code, p]));
    const hasAnyView = Array.from(granted).some((c) => permByCode.get(c)?.category === "VIEW");
    const hasDependent = Array.from(granted).some((c) => {
      const cat = permByCode.get(c)?.category;
      return cat && cat !== "VIEW";
    });
    if (!hasAnyView && hasDependent) {
      errors.push({
        moduleCode: manifest.code,
        code: "VIEW_OFF_WITH_DEPENDENT_ACTION",
        message: `${manifest.name}: Dependent actions require at least one VIEW permission.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Hydrates a ModuleMatrixDraft cleanly from any ModuleManifest + granted permission codes + scope.
 */
export function buildModuleDraftFromManifest(
  manifest: ModuleManifest,
  grantedCodes: Iterable<string>,
  rawScope?: string | null,
  isModuleEnabled = true
): { draft: ModuleMatrixDraft; normalizedIssues: boolean } {
  const grantedSet = new Set(grantedCodes);
  const supportedScopes: DataScopeCode[] = manifest.scopeConfig?.perUser ? ["ALL", "NONE"] : getSupportedScopesForManifest(manifest);
  const defaultActive = getDefaultActiveScopeForManifest(manifest);
  const moduleScope =
    !isModuleEnabled
      ? "NONE"
      : rawScope
      ? normalizeDataScope(rawScope)
      : defaultActive;

  const permDefMap = new Map(manifest.permissions.map((p) => [p.code, p]));
  const mappedCodes = new Set<string>();

  const subModules: SubModuleMatrixState[] = [];

  if (manifest.submodules && manifest.submodules.length > 0) {
    for (const sub of manifest.submodules) {
      const transactions: TransactionMatrixRow[] = [];
      for (const tx of sub.transactions) {
        const permByAction: TransactionActionMap = {
          view: tx.actions.view || [],
          create: tx.actions.create || [],
          edit: tx.actions.edit || [],
          delete: tx.actions.delete || [],
          approve: tx.actions.approve || [],
          export: tx.actions.export || [],
        };
        for (const key of CRUD_ACTION_KEYS) {
          for (const c of permByAction[key] || []) {
            mappedCodes.add(c);
          }
        }

        const supportedActions: Record<CrudActionKey, boolean> = {
          view: (permByAction.view?.length || 0) > 0,
          create: (permByAction.create?.length || 0) > 0,
          edit: (permByAction.edit?.length || 0) > 0,
          delete: (permByAction.delete?.length || 0) > 0,
          approve: (permByAction.approve?.length || 0) > 0,
          export: (permByAction.export?.length || 0) > 0,
        };

        const rawView = (permByAction.view || []).some((c) => grantedSet.has(c));
        const rawCreate = (permByAction.create || []).some((c) => grantedSet.has(c));
        const rawEdit = (permByAction.edit || []).some((c) => grantedSet.has(c));
        const rawDelete = (permByAction.delete || []).some((c) => grantedSet.has(c));
        const rawApprove = (permByAction.approve || []).some((c) => grantedSet.has(c));
        const rawExport = (permByAction.export || []).some((c) => grantedSet.has(c));

        const anyGranted =
          rawView || rawCreate || rawEdit || rawDelete || rawApprove || rawExport;

        const rowScope: DataScopeCode =
          !isModuleEnabled || moduleScope === "NONE" || !anyGranted
            ? "NONE"
            : normalizeDataScope(tx.defaultScope || moduleScope);

        const isSensitive = Boolean(
          tx.isSensitive ||
            [...(permByAction.delete || []), ...(permByAction.edit || [])].some(
              (c) => permDefMap.get(c)?.isSensitive
            )
        );

        const row = normalizeTransactionRow({
          transactionCode: tx.code,
          transactionName: tx.name,
          transactionDescription: tx.description,
          subModuleCode: sub.code,
          scope: rowScope,
          view: rawView,
          create: rawCreate,
          edit: rawEdit,
          delete: rawDelete,
          approve: rawApprove,
          export: rawExport,
          supportedActions,
          permissionCodesByAction: permByAction,
          isSensitive,
        });
        transactions.push(row);
      }

      const subEnabled =
        isModuleEnabled &&
        moduleScope !== "NONE" &&
        transactions.some((tx) => !isNoAccessScope(tx.scope) && tx.view);

      subModules.push({
        subModuleCode: sub.code,
        subModuleName: sub.name,
        routePrefix: sub.routePrefix,
        enabled: subEnabled,
        transactions,
      });
    }
  } else {
    // Generic single-submodule synthesis for legacy/minimal manifests
    const byAction: TransactionActionMap = {
      view: [],
      create: [],
      edit: [],
      delete: [],
      approve: [],
      export: [],
    };
    for (const p of manifest.permissions) {
      const k = categoryToActionKey(p.category);
      byAction[k]!.push(p.code);
      mappedCodes.add(p.code);
    }
    const rawView = (byAction.view || []).some((c) => grantedSet.has(c));
    const tx = normalizeTransactionRow({
      transactionCode: `${manifest.code}_CORE`,
      transactionName: `${manifest.name} Core Access`,
      subModuleCode: `${manifest.code}_GENERAL`,
      scope: isModuleEnabled && rawView ? moduleScope : "NONE",
      view: rawView,
      create: (byAction.create || []).some((c) => grantedSet.has(c)),
      edit: (byAction.edit || []).some((c) => grantedSet.has(c)),
      delete: (byAction.delete || []).some((c) => grantedSet.has(c)),
      approve: (byAction.approve || []).some((c) => grantedSet.has(c)),
      export: (byAction.export || []).some((c) => grantedSet.has(c)),
      supportedActions: {
        view: (byAction.view?.length || 0) > 0,
        create: (byAction.create?.length || 0) > 0,
        edit: (byAction.edit?.length || 0) > 0,
        delete: (byAction.delete?.length || 0) > 0,
        approve: (byAction.approve?.length || 0) > 0,
        export: (byAction.export?.length || 0) > 0,
      },
      permissionCodesByAction: byAction,
    });
    subModules.push({
      subModuleCode: `${manifest.code}_GENERAL`,
      subModuleName: "General Access",
      routePrefix: manifest.routePath,
      enabled: isModuleEnabled && tx.view,
      transactions: [tx],
    });
  }

  const extraPermissionCodes = Array.from(grantedSet).filter(
    (code) => permDefMap.has(code) && !mappedCodes.has(code) && code !== manifest.entryPermission
  );

  const rawDraft: ModuleMatrixDraft = {
    moduleCode: manifest.code,
    moduleName: manifest.name,
    enabled: isModuleEnabled && moduleScope !== "NONE",
    defaultScope: moduleScope,
    supportedScopes,
    subModules,
    extraPermissionCodes,
    entryPermissionCode: manifest.entryPermission,
  };

  const normalized = normalizeModuleDraft(rawDraft);
  const extracted = new Set(extractGrantedPermissionCodes(normalized));
  const normalizedIssues = Array.from(grantedSet).some(
    (c) => permDefMap.has(c) && !extracted.has(c)
  );

  return { draft: normalized, normalizedIssues };
}

/**
 * Extracts exact deduplicated flat manifest permission codes from a normalized draft.
 */
export function extractGrantedPermissionCodes(draft: ModuleMatrixDraft): string[] {
  if (!draft.enabled || isNoAccessScope(draft.defaultScope)) {
    return [];
  }

  const out = new Set<string>();
  for (const sub of draft.subModules) {
    if (!sub.enabled) continue;
    for (const tx of sub.transactions) {
      if (isNoAccessScope(tx.scope) || !tx.view) continue;
      for (const action of CRUD_ACTION_KEYS) {
        if (!tx[action]) continue;
        if (action !== "view" && !tx.view) continue;
        for (const code of tx.permissionCodesByAction[action] || []) {
          out.add(code);
        }
      }
    }
  }
  if (draft.entryPermissionCode && out.size > 0) out.add(draft.entryPermissionCode);
  for (const extra of draft.extraPermissionCodes) {
    out.add(extra);
  }
  return Array.from(out).sort();
}

/**
 * Derives dominant non-NONE Data Scope across active transactions in the draft.
 */
export function deriveModuleScopeFromDraft(draft: ModuleMatrixDraft): string {
  if (!draft.enabled || isNoAccessScope(draft.defaultScope)) {
    return "none";
  }
  const activeScopes = new Set<DataScopeCode>();
  for (const sub of draft.subModules) {
    if (!sub.enabled) continue;
    for (const tx of sub.transactions) {
      if (!isNoAccessScope(tx.scope) && tx.view) {
        activeScopes.add(tx.scope);
      }
    }
  }
  if (activeScopes.size === 0) return "none";
  if (activeScopes.has("ALL")) return "all";
  return scopeTypeToDbScope(Array.from(activeScopes)[0]);
}

/**
 * Standardized Presets implemented once in dependency-rules.ts across ALL modules.
 * Every preset overwrites cleanly, never retains stale permissions, and always passes validateModuleDraft().
 */
export function applyPresetToModuleDraft(
  draft: ModuleMatrixDraft,
  preset: RbacPresetKey
): ModuleMatrixDraft {
  const scopedFallback: DataScopeCode = draft.supportedScopes.includes("PROJECTS")
    ? "PROJECTS"
    : draft.supportedScopes.includes("WORKSPACES")
    ? "WORKSPACES"
    : draft.supportedScopes.includes("DEPARTMENTS")
    ? "DEPARTMENTS"
    : "ASSIGNED_ONLY";

  const applyToTx = (tx: TransactionMatrixRow): TransactionMatrixRow => {
    const codeUpper = tx.transactionCode.toUpperCase();
    const isAdminOrRbacTx =
      codeUpper.includes("RBAC") ||
      codeUpper.includes("SETTINGS") ||
      codeUpper.includes("ADMIN") ||
      codeUpper.includes("MASTERS") ||
      codeUpper.includes("RETENTION") ||
      codeUpper.includes("PURGE");

    if (preset === "READ_ONLY") {
      return normalizeTransactionRow({
        ...tx,
        scope: "ALL",
        view: tx.supportedActions.view,
        create: false,
        edit: false,
        delete: false,
        approve: false,
        export: false,
      });
    }

    if (preset === "FULL_ACCESS") {
      return normalizeTransactionRow({
        ...tx,
        scope: "ALL",
        view: tx.supportedActions.view,
        create: tx.supportedActions.create,
        edit: tx.supportedActions.edit,
        delete: tx.supportedActions.delete,
        approve: tx.supportedActions.approve,
        export: tx.supportedActions.export,
      });
    }

    if (preset === "CONSULTANT") {
      if (isAdminOrRbacTx) {
        return normalizeTransactionRow({
          ...tx,
          scope: "NONE",
          view: false,
          create: false,
          edit: false,
          delete: false,
          approve: false,
          export: false,
        });
      }
      const isCoordinatedEdit =
        codeUpper.includes("DRAWING") ||
        codeUpper.includes("RFI") ||
        codeUpper.includes("COMMENT") ||
        codeUpper.includes("DMS") ||
        codeUpper.includes("TASK") ||
        codeUpper.includes("FINDING") ||
        codeUpper.includes("AUDIT") ||
        codeUpper.includes("MEETING") ||
        codeUpper.includes("MOM") ||
        codeUpper.includes("BUDGET_PREPARE") ||
        codeUpper.includes("TICKET");
      return normalizeTransactionRow({
        ...tx,
        scope: scopedFallback,
        view: tx.supportedActions.view,
        create: isCoordinatedEdit && tx.supportedActions.create,
        edit: isCoordinatedEdit && tx.supportedActions.edit,
        delete: false,
        approve: false,
        export: tx.supportedActions.export,
      });
    }

    // SITE_ENGINEER
    if (isAdminOrRbacTx) {
      return normalizeTransactionRow({
        ...tx,
        scope: "NONE",
        view: false,
        create: false,
        edit: false,
        delete: false,
        approve: false,
        export: false,
      });
    }
    const isFieldWork =
      codeUpper.includes("DRAWING") ||
      codeUpper.includes("RFI") ||
      codeUpper.includes("TRACKER") ||
      codeUpper.includes("TASK") ||
      codeUpper.includes("TICKET") ||
      codeUpper.includes("TRIP") ||
      codeUpper.includes("MAINTENANCE") ||
      codeUpper.includes("DMS") ||
      codeUpper.includes("FIELDWORK") ||
      codeUpper.includes("EVIDENCE");
    return normalizeTransactionRow({
      ...tx,
      scope: scopedFallback,
      view: tx.supportedActions.view,
      create: isFieldWork && tx.supportedActions.create,
      edit: isFieldWork && tx.supportedActions.edit,
      delete: false,
      approve: false,
      export: false,
    });
  };

  const nextSubModules = draft.subModules.map((sub) => {
    const nextTransactions = sub.transactions.map(applyToTx);
    const hasActive = nextTransactions.some((t) => !isNoAccessScope(t.scope) && t.view);
    return {
      ...sub,
      enabled: hasActive,
      transactions: nextTransactions,
    };
  });

  const nextScope: DataScopeCode =
    preset === "READ_ONLY" || preset === "FULL_ACCESS" ? "ALL" : scopedFallback;

  return normalizeModuleDraft({
    ...draft,
    enabled: nextSubModules.some((s) => s.enabled),
    defaultScope: nextScope,
    extraPermissionCodes: [],
    subModules: nextSubModules,
  });
}

/**
 * Deep structural comparison of two ModuleMatrixDraft snapshots (to enable/disable Save Changes).
 */
export function draftsEqual(a: ModuleMatrixDraft, b: ModuleMatrixDraft): boolean {
  if (
    a.moduleCode !== b.moduleCode ||
    a.enabled !== b.enabled ||
    a.defaultScope !== b.defaultScope
  ) {
    return false;
  }
  if (a.subModules.length !== b.subModules.length) return false;
  if (a.extraPermissionCodes.join(",") !== b.extraPermissionCodes.join(",")) return false;

  for (let i = 0; i < a.subModules.length; i++) {
    const sa = a.subModules[i];
    const sb = b.subModules[i];
    if (
      sa.subModuleCode !== sb.subModuleCode ||
      sa.enabled !== sb.enabled ||
      sa.transactions.length !== sb.transactions.length
    ) {
      return false;
    }
    for (let j = 0; j < sa.transactions.length; j++) {
      const ta = sa.transactions[j];
      const tb = sb.transactions[j];
      if (
        ta.transactionCode !== tb.transactionCode ||
        ta.scope !== tb.scope ||
        ta.view !== tb.view ||
        ta.create !== tb.create ||
        ta.edit !== tb.edit ||
        ta.delete !== tb.delete ||
        ta.approve !== tb.approve ||
        ta.export !== tb.export
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Also supports checking legacy/bespoke policy rows ({ ticketAccessScope, canView, canCreate, canEdit, canDelete, canApprove, canExport })
 * cleanly from DesignRbac / FleetRbac / Budget callers.
 */
export function normalizePolicyRowFlags<
  T extends {
    scope?: string | null;
    ticketAccessScope?: string | null;
    movementScope?: string | null;
    canView: boolean;
    canCreate: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canApprove?: boolean;
    canExport?: boolean;
  }
>(row: T): T {
  const scopeVal = normalizeDataScope(
    row.scope ?? row.ticketAccessScope ?? row.movementScope ?? "ALL"
  );
  if (scopeVal === "NONE" || !row.canView) {
    return {
      ...row,
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
      ...(typeof row.canApprove === "boolean" ? { canApprove: false } : {}),
      ...(typeof row.canExport === "boolean" ? { canExport: false } : {}),
    };
  }
  return row;
}
