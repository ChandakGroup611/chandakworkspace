"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Lock,
  ShieldAlert,
  Sparkles,
  Check,
  Minus,
} from "lucide-react";
import {
  type CrudActionKey,
  type DataScopeCode,
  type ModuleMatrixDraft,
  type RbacPresetKey,
  CRUD_ACTION_KEYS,
  DATA_SCOPE_OPTIONS,
  RBAC_PRESET_DEFINITIONS,
  applyPresetToModuleDraft,
  getDisabledActionsForRow,
  isNoAccessScope,
  toggleModuleDraftEnabled,
  toggleSubModuleEnabled,
  updateTransactionRowAction,
  updateTransactionRowScope,
  validateModuleDraft,
} from "@/lib/permissions/dependency-rules";

interface PermissionHierarchyMatrixProps {
  draft: ModuleMatrixDraft;
  onChange: (next: ModuleMatrixDraft) => void;
  readOnly?: boolean;
}

const ACTION_LABELS: Record<CrudActionKey, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  delete: "Delete",
  approve: "Approve",
  export: "Export",
};

export function PermissionHierarchyMatrix({
  draft,
  onChange,
  readOnly = false,
}: PermissionHierarchyMatrixProps) {
  const [collapsedSubs, setCollapsedSubs] = useState<Record<string, boolean>>({});
  const [activePreset, setActivePreset] = useState<RbacPresetKey | null>(null);

  const validation = useMemo(() => validateModuleDraft(draft), [draft]);

  const scopeChoices = useMemo(() => {
    const allowed = new Set<DataScopeCode>([
      ...(draft.supportedScopes || ["ALL"]),
      "ASSIGNED_ONLY",
      "NONE",
    ]);
    return DATA_SCOPE_OPTIONS.filter((opt) => allowed.has(opt.value));
  }, [draft.supportedScopes]);

  const allCollapsed = useMemo(
    () =>
      draft.subModules.length > 0 &&
      draft.subModules.every((s) => Boolean(collapsedSubs[s.subModuleCode])),
    [draft.subModules, collapsedSubs]
  );

  const handleToggleAllCollapse = () => {
    const nextState: Record<string, boolean> = {};
    const target = !allCollapsed;
    for (const sub of draft.subModules) {
      nextState[sub.subModuleCode] = target;
    }
    setCollapsedSubs(nextState);
  };

  const handlePreset = (presetKey: RbacPresetKey) => {
    if (readOnly) return;
    setActivePreset(presetKey);
    onChange(applyPresetToModuleDraft(draft, presetKey));
  };

  const handleTransactionAction = (
    subCode: string,
    txCode: string,
    action: CrudActionKey,
    checked: boolean
  ) => {
    if (readOnly) return;
    setActivePreset(null);
    const nextSubs = draft.subModules.map((sub) => {
      if (sub.subModuleCode !== subCode) return sub;
      const nextTxs = sub.transactions.map((tx) =>
        tx.transactionCode === txCode
          ? updateTransactionRowAction(tx, action, checked)
          : tx
      );
      return { ...sub, transactions: nextTxs };
    });
    onChange({ ...draft, subModules: nextSubs });
  };

  const handleTransactionScope = (
    subCode: string,
    txCode: string,
    nextScope: string
  ) => {
    if (readOnly) return;
    setActivePreset(null);
    const nextSubs = draft.subModules.map((sub) => {
      if (sub.subModuleCode !== subCode) return sub;
      const nextTxs = sub.transactions.map((tx) =>
        tx.transactionCode === txCode
          ? updateTransactionRowScope(tx, nextScope, false)
          : tx
      );
      return { ...sub, transactions: nextTxs };
    });
    onChange({ ...draft, subModules: nextSubs });
  };

  return (
    <div className="space-y-4">
      {/* Module Master Bar + Presets Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={draft.enabled}
              disabled={readOnly}
              onChange={(e) => {
                setActivePreset(null);
                onChange(toggleModuleDraftEnabled(draft, e.target.checked));
              }}
              className="h-4 w-4 rounded border-border accent-theme-btn-primary"
            />
            <span>Module Access Enabled</span>
          </label>

          <span
            className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${
              draft.enabled
                ? "bg-success-soft text-success-text"
                : "bg-sunken text-muted"
            }`}
          >
            {draft.enabled ? "Active" : "No Access"}
          </span>

          <button
            type="button"
            onClick={handleToggleAllCollapse}
            className="min-h-11 sm:min-h-0 rounded-md border border-border bg-elevated px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {allCollapsed ? "Expand All" : "Collapse All"}
          </button>
        </div>

        {/* Standardized Presets across all modules */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground mr-1">
            <Sparkles className="h-3.5 w-3.5" />
            Presets:
          </span>
          {RBAC_PRESET_DEFINITIONS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              disabled={readOnly}
              title={preset.description}
              onClick={() => handlePreset(preset.key)}
              className={`min-h-11 sm:min-h-0 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                activePreset === preset.key
                  ? "border-theme-btn-primary bg-theme-btn-primary text-theme-btn-primary-text"
                  : "border-border bg-elevated text-foreground hover:bg-muted"
              } disabled:opacity-50`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inline Validation Error Notice (if invalid combinations attempted) */}
      {!validation.valid && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-soft p-3 text-xs text-danger-text"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">Permission dependency error</p>
            {validation.errors.map((err, idx) => (
              <p key={idx}>{err.message}</p>
            ))}
          </div>
        </div>
      )}

      {/* Hierarchical Matrix Table (scrolls horizontally cleanly inside card) */}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full min-w-[780px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-elevated text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-2.5">Sub-module / Transaction</th>
              <th className="px-3 py-2.5 w-44">Data Scope</th>
              {CRUD_ACTION_KEYS.map((action) => (
                <th key={action} className="px-2.5 py-2.5 text-center w-20">
                  {ACTION_LABELS[action]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {draft.subModules.map((sub) => {
              const isCollapsed = Boolean(collapsedSubs[sub.subModuleCode]);
              const activeCount = sub.transactions.filter(
                (t) => !isNoAccessScope(t.scope) && t.view
              ).length;

              return (
                <React.Fragment key={sub.subModuleCode}>
                  {/* Sub-module Header Row */}
                  <tr className="bg-muted/40 hover:bg-muted/60">
                    <td colSpan={2} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedSubs((prev) => ({
                                ...prev,
                                [sub.subModuleCode]: !prev[sub.subModuleCode],
                              }))
                            }
                            aria-label={`Toggle ${sub.subModuleName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded hover:bg-background text-muted-foreground"
                          >
                            {isCollapsed ? (
                              <ChevronRight className="h-4 w-4" />
                            ) : (
                              <ChevronDown className="h-4 w-4" />
                            )}
                          </button>

                          <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-foreground">
                            <input
                              type="checkbox"
                              checked={sub.enabled}
                              disabled={readOnly || !draft.enabled}
                              onChange={(e) => {
                                setActivePreset(null);
                                onChange(
                                  toggleSubModuleEnabled(
                                    draft,
                                    sub.subModuleCode,
                                    e.target.checked
                                  )
                                );
                              }}
                              className="h-4 w-4 rounded border-border accent-theme-btn-primary disabled:opacity-40"
                            />
                            <span>{sub.subModuleName}</span>
                          </label>

                          {sub.routePrefix && (
                            <span className="hidden sm:inline-block rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                              {sub.routePrefix}
                            </span>
                          )}
                        </div>

                        <span className="text-xs text-muted-foreground tabular-nums">
                          {activeCount}/{sub.transactions.length} active
                        </span>
                      </div>
                    </td>
                    <td colSpan={6} className="px-3 py-2 text-right text-xs text-muted">
                      {!draft.enabled ? (
                        <span>Module disabled</span>
                      ) : !sub.enabled ? (
                        <span>Sub-module off</span>
                      ) : null}
                    </td>
                  </tr>

                  {/* Transaction Rows */}
                  {!isCollapsed &&
                    sub.transactions.map((tx) => {
                      const disabledMap = getDisabledActionsForRow(tx);
                      const isNone = isNoAccessScope(tx.scope);
                      const rowInactive = !draft.enabled || !sub.enabled || isNone;

                      return (
                        <tr
                          key={tx.transactionCode}
                          className={`transition-colors ${
                            rowInactive
                              ? "bg-surface/40 text-muted-foreground"
                              : "hover:bg-elevated/60"
                          }`}
                        >
                          <td className="py-2.5 pl-10 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-foreground">
                                {tx.transactionName}
                              </span>
                              {tx.isSensitive && (
                                <span
                                  title="Sensitive security/administrative capability"
                                  className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning-text"
                                >
                                  <Lock className="h-3 w-3" />
                                  Sensitive
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2">
                            <select
                              aria-label={`${tx.transactionName} Data Scope`}
                              disabled={readOnly || !draft.enabled || !sub.enabled}
                              value={rowInactive ? "NONE" : tx.scope}
                              onChange={(e) =>
                                handleTransactionScope(
                                  sub.subModuleCode,
                                  tx.transactionCode,
                                  e.target.value
                                )
                              }
                              className="w-full min-h-9 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-theme-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {scopeChoices.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </td>

                          {CRUD_ACTION_KEYS.map((action) => {
                            const isSupported = tx.supportedActions[action];
                            const isDisabled =
                              readOnly ||
                              !draft.enabled ||
                              !sub.enabled ||
                              disabledMap[action];
                            const checked = Boolean(tx[action]);

                            if (!isSupported) {
                              return (
                                <td key={action} className="px-2.5 py-2 text-center">
                                  <span
                                    aria-label="Not applicable"
                                    className="inline-flex items-center justify-center text-muted-foreground/40"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </span>
                                </td>
                              );
                            }

                            return (
                              <td key={action} className="px-2.5 py-2 text-center">
                                <label className="inline-flex min-h-10 min-w-10 sm:min-h-0 sm:min-w-0 cursor-pointer items-center justify-center">
                                  <input
                                    type="checkbox"
                                    aria-label={`${tx.transactionName} ${ACTION_LABELS[action]}`}
                                    checked={checked}
                                    disabled={isDisabled}
                                    onChange={(e) =>
                                      handleTransactionAction(
                                        sub.subModuleCode,
                                        tx.transactionCode,
                                        action,
                                        e.target.checked
                                      )
                                    }
                                    className="h-4 w-4 rounded border-border accent-theme-btn-primary disabled:cursor-not-allowed disabled:opacity-40"
                                  />
                                  <span className="sr-only">
                                    {checked ? <Check className="h-3 w-3" /> : null}
                                  </span>
                                </label>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
