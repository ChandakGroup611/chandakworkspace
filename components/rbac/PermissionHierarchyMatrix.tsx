"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Lock,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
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

const DATA_SCOPE_LABEL_MAP = new Map<string, string>(
  DATA_SCOPE_OPTIONS.map((o) => [o.value, o.label])
);

function IndeterminateCheckbox({
  checked,
  indeterminate,
  disabled,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = Boolean(indeterminate) && !checked;
    }
  }, [indeterminate, checked]);

  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={ariaLabel}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="h-4 w-4 rounded border-border accent-theme-btn-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
    />
  );
}

export function PermissionHierarchyMatrix({
  draft,
  onChange,
  readOnly = false,
}: PermissionHierarchyMatrixProps) {
  const [moduleExpanded, setModuleExpanded] = useState<boolean>(true);
  const [collapsedSubs, setCollapsedSubs] = useState<Record<string, boolean>>({});
  const [openAdvancedTx, setOpenAdvancedTx] = useState<Record<string, boolean>>({});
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

  // Compute module-level partial / indeterminate state across all submodules
  const moduleStats = useMemo(() => {
    const totalSubs = draft.subModules.length;
    const enabledSubs = draft.subModules.filter((s) => s.enabled).length;
    const totalTxs = draft.subModules.reduce((acc, s) => acc + s.transactions.length, 0);
    const activeTxs = draft.subModules.reduce(
      (acc, s) =>
        acc +
        s.transactions.filter((t) => s.enabled && !isNoAccessScope(t.scope) && t.view).length,
      0
    );
    const isPartial =
      draft.enabled && totalTxs > 0 && activeTxs > 0 && activeTxs < totalTxs;
    return { totalSubs, enabledSubs, totalTxs, activeTxs, isPartial };
  }, [draft]);

  const allCollapsed = useMemo(
    () =>
      draft.subModules.length > 0 &&
      draft.subModules.every((s) => Boolean(collapsedSubs[s.subModuleCode])),
    [draft.subModules, collapsedSubs]
  );

  const handleToggleAllCollapse = () => {
    const target = !allCollapsed;
    const nextState: Record<string, boolean> = {};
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
      {/* Inline Validation Error Notice */}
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

      {/* Step 2 — Expandable Module Permission Section (replaces horizontal matrix) */}
      <section className="rounded-xl border border-border bg-surface shadow-xs overflow-hidden">
        {/* Module Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-elevated/60 px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setModuleExpanded((prev) => !prev)}
              aria-label={moduleExpanded ? "Collapse module" : "Expand module"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:text-foreground"
            >
              {moduleExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>

            <label className="inline-flex min-h-10 sm:min-h-0 cursor-pointer items-center gap-2.5 text-sm sm:text-base font-semibold text-foreground">
              <IndeterminateCheckbox
                ariaLabel={`Enable ${draft.moduleName} module access`}
                checked={draft.enabled && !moduleStats.isPartial}
                indeterminate={moduleStats.isPartial}
                disabled={readOnly}
                onChange={(checked) => {
                  setActivePreset(null);
                  onChange(toggleModuleDraftEnabled(draft, checked));
                }}
              />
              <span className="truncate">{draft.moduleName}</span>
            </label>

            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                !draft.enabled
                  ? "bg-sunken text-muted border-border"
                  : moduleStats.isPartial
                    ? "bg-warning-soft text-warning-text border-warning-border"
                    : "bg-success-soft text-success-text border-success-border"
              }`}
            >
              {!draft.enabled
                ? "No access"
                : moduleStats.isPartial
                  ? `Partial (${moduleStats.activeTxs}/${moduleStats.totalTxs})`
                  : `Enabled (${moduleStats.activeTxs}/${moduleStats.totalTxs})`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick-fill Presets */}
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground mr-1">
                <Sparkles className="h-3.5 w-3.5" />
                Quick fill:
              </span>
              {RBAC_PRESET_DEFINITIONS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={readOnly}
                  title={preset.description}
                  onClick={() => handlePreset(preset.key)}
                  className={`min-h-9 sm:min-h-0 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    activePreset === preset.key
                      ? "border-theme-btn-primary bg-theme-btn-primary text-theme-btn-primary-text"
                      : "border-border bg-surface text-foreground hover:bg-muted"
                  } disabled:opacity-50`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {moduleExpanded && (
              <button
                type="button"
                onClick={handleToggleAllCollapse}
                className="min-h-9 sm:min-h-0 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                {allCollapsed ? "Expand all" : "Collapse all"}
              </button>
            )}
          </div>
        </div>

        {/* Step 3 — Hierarchical Submodule Cards */}
        {moduleExpanded && (
          <div className="p-4 space-y-3 bg-background/40">
            {!draft.enabled && (
              <div className="rounded-lg border border-border bg-sunken/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                Module access is disabled for this role. Enable <strong>{draft.moduleName}</strong> above to configure submodule permissions.
              </div>
            )}

            {draft.subModules.map((sub) => {
              const isCollapsed = Boolean(collapsedSubs[sub.subModuleCode]);
              const activeCount = sub.transactions.filter(
                (t) => sub.enabled && !isNoAccessScope(t.scope) && t.view
              ).length;
              const subPartial =
                sub.enabled &&
                sub.transactions.length > 0 &&
                activeCount > 0 &&
                activeCount < sub.transactions.length;

              return (
                <div
                  key={sub.subModuleCode}
                  className={`rounded-lg border transition-colors ${
                    draft.enabled && sub.enabled
                      ? "border-border bg-surface"
                      : "border-border/70 bg-sunken/30 opacity-80"
                  }`}
                >
                  {/* Submodule Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-border/60">
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedSubs((prev) => ({
                            ...prev,
                            [sub.subModuleCode]: !prev[sub.subModuleCode],
                          }))
                        }
                        aria-label={`Toggle ${sub.subModuleName}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>

                      <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-foreground">
                        <IndeterminateCheckbox
                          ariaLabel={`Enable ${sub.subModuleName}`}
                          checked={draft.enabled && sub.enabled && !subPartial}
                          indeterminate={draft.enabled && subPartial}
                          disabled={readOnly || !draft.enabled}
                          onChange={(checked) => {
                            setActivePreset(null);
                            onChange(
                              toggleSubModuleEnabled(
                                draft,
                                sub.subModuleCode,
                                checked
                              )
                            );
                          }}
                        />
                        <span>{sub.subModuleName}</span>
                      </label>

                      {sub.routePrefix && (
                        <span className="hidden sm:inline-block rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                          {sub.routePrefix}
                        </span>
                      )}
                    </div>

                    <span className="text-xs font-medium text-muted-foreground tabular-nums">
                      {!draft.enabled
                        ? "Module off"
                        : !sub.enabled
                          ? "Disabled"
                          : `${activeCount}/${sub.transactions.length} active`}
                    </span>
                  </div>

                  {/* Submodule Permission Rows (Checkbox Groups — NO horizontal table matrix) */}
                  {!isCollapsed && (
                    <div className="divide-y divide-border/50">
                      {sub.transactions.map((tx) => {
                        const disabledMap = getDisabledActionsForRow(tx);
                        const isNone = isNoAccessScope(tx.scope);
                        const rowInactive = !draft.enabled || !sub.enabled || isNone;
                        const advKey = `${sub.subModuleCode}::${tx.transactionCode}`;
                        const isAdvOpen = Boolean(openAdvancedTx[advKey]);
                        const supportedKeys = CRUD_ACTION_KEYS.filter(
                          (k) => tx.supportedActions[k]
                        );
                        const scopeLabel =
                          DATA_SCOPE_LABEL_MAP.get(rowInactive ? "NONE" : tx.scope) ||
                          tx.scope;

                        return (
                          <div
                            key={tx.transactionCode}
                            className={`px-4 py-3 space-y-2.5 ${
                              rowInactive ? "bg-sunken/20" : ""
                            }`}
                          >
                            {/* Clean 3-zone responsive row: Name | Single-line Permission pills | Advanced settings */}
                            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                              {/* Left: Transaction Name */}
                              <div className="lg:w-[30%] xl:w-[28%] flex flex-wrap items-center gap-2 min-w-0 shrink-0">
                                <span
                                  className={`text-sm font-medium ${
                                    rowInactive
                                      ? "text-muted-foreground"
                                      : "text-foreground"
                                  }`}
                                >
                                  {tx.transactionName}
                                </span>
                                {tx.isSensitive && (
                                  <span
                                    title="Sensitive security/administrative capability"
                                    className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning-text shrink-0"
                                  >
                                    <Lock className="h-3 w-3" />
                                    Sensitive
                                  </span>
                                )}
                                {tx.transactionDescription && (
                                  <span className="basis-full text-xs text-muted-foreground">
                                    {tx.transactionDescription}
                                  </span>
                                )}
                              </div>

                              {/* Center: Single-line Permission Pill Group (keeps all 6 pills on 1 row on desktop) */}
                              <div className="flex-1 flex flex-wrap xl:flex-nowrap items-center gap-1.5 min-w-0">
                                {supportedKeys.map((action) => {
                                  const isDisabled =
                                    readOnly ||
                                    !draft.enabled ||
                                    !sub.enabled ||
                                    disabledMap[action];
                                  const checked = Boolean(tx[action]);

                                  return (
                                    <label
                                      key={action}
                                      className={`inline-flex min-h-10 sm:min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-all select-none ${
                                        checked && !isDisabled
                                          ? "border-theme-btn-primary bg-theme-btn-primary/10 text-foreground"
                                          : isDisabled
                                            ? "border-border/50 bg-sunken/40 text-muted-foreground/60 cursor-not-allowed"
                                            : "border-border bg-surface text-foreground hover:bg-muted/60"
                                      }`}
                                    >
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
                                        className="h-3.5 w-3.5 rounded border-border accent-theme-btn-primary disabled:cursor-not-allowed disabled:opacity-40"
                                      />
                                      <span>{ACTION_LABELS[action]}</span>
                                    </label>
                                  );
                                })}
                              </div>

                              {/* Right: Expandable Advanced Settings (Data Scope) */}
                              <div className="flex lg:justify-end shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenAdvancedTx((prev) => ({
                                      ...prev,
                                      [advKey]: !prev[advKey],
                                    }))
                                  }
                                  className={`inline-flex min-h-9 sm:min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors shrink-0 ${
                                    isAdvOpen
                                      ? "border-theme-btn-primary bg-theme-btn-primary/10 text-foreground"
                                      : "border-border bg-elevated/60 text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                  <span>Advanced settings</span>
                                  <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-foreground border border-border/70">
                                    {scopeLabel}
                                  </span>
                                </button>
                              </div>
                            </div>

                            {/* Collapsible Advanced Settings Panel (Data Scope) */}
                            {isAdvOpen && (
                              <div className="rounded-lg border border-border bg-sunken/30 p-3 flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-0.5">
                                  <span className="text-xs font-semibold text-foreground block">
                                    Data scope
                                  </span>
                                  <span className="text-[11px] text-muted-foreground block">
                                    Restrict which records this role can access for {tx.transactionName}. Selecting &quot;No Access&quot; clears all permissions above.
                                  </span>
                                </div>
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
                                  className="min-w-[200px] min-h-9 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-theme-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {scopeChoices.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
