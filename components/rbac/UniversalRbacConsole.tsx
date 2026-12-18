"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  History,
  Loader2,
  RotateCcw,
  Save,
  Shield,
  Users,
  AlertCircle,
} from "lucide-react";
import { TaskExtensionPolicySettingsCard } from "@/components/tasks/TaskExtensionPolicySettingsCard";
import {
  getAllModulesRbacSummaryAction,
  getUniversalModuleRbacAction,
  resetModuleRoleToDefaultAction,
  saveUniversalModuleRbacBatchAction,
  type ModuleRoleData,
  type ModuleSummaryData,
} from "@/lib/actions/module-rbac";
import type { ModuleManifest } from "@/lib/modules/types";
import {
  type ModuleMatrixDraft,
  applyPresetToModuleDraft,
  buildModuleDraftFromManifest,
  deriveModuleScopeFromDraft,
  draftsEqual,
  extractGrantedPermissionCodes,
  normalizeDataScope,
  validateModuleDraft,
} from "@/lib/permissions/dependency-rules";
import { PermissionHierarchyMatrix } from "./PermissionHierarchyMatrix";
import { confirmAction } from "@/components/ui/feedback/confirm";
import {
  UserAccessAssignmentPanel,
  type DraftUserModuleAssignment,
} from "./UserAccessAssignmentPanel";

export interface UniversalRbacConsoleProps {
  /** Initial module code (e.g. "DESIGN_TRACKING", "VEHICLE_DESK", "TASK_WORKFLOW") */
  initialModule?: string;
  /** When true, locks console to the module page (for /design/settings/rbac, /vehicle/settings/rbac, etc.) */
  lockModule?: boolean;
  /** Optional module-specific header title override */
  title?: string;
  /** Optional custom tabs slot rendered cleanly alongside Role Matrix & User Access (e.g. Budget Cost Heads) */
  extraTab?: {
    id: string;
    label: string;
    content: React.ReactNode;
  };
}

function broadcastRbacSync(moduleCode: string) {
  try {
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      const ch = new BroadcastChannel("chandak_rbac_sync");
      ch.postMessage({ type: "RBAC_UPDATED", moduleCode, ts: Date.now() });
      ch.close();
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("chandak:rbac-updated", { detail: { moduleCode } })
      );
    }
  } catch {
    // Non-critical broadcast failure
  }
}

export function UniversalRbacConsole({
  initialModule = "TASK_WORKFLOW",
  lockModule = false,
  title,
  extraTab,
}: UniversalRbacConsoleProps) {
  const [summaries, setSummaries] = useState<ModuleSummaryData[]>([]);
  const [activeModule, setActiveModule] = useState<string>(initialModule);
  const [activeTab, setActiveTab] = useState<string>("matrix");

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [manifest, setManifest] = useState<ModuleManifest | null>(null);
  const [rolesMeta, setRolesMeta] = useState<ModuleRoleData[]>([]);
  const [selectedRoleCode, setSelectedRoleCode] = useState<string>("STANDARD");
  const [scopeEntities, setScopeEntities] = useState<
    Array<{ id: string; label: string; kind: string }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Immutable baseline snapshots + editable pending drafts (zero DB calls per checkbox!)
  const [baselineRoleDrafts, setBaselineRoleDrafts] = useState<
    Record<string, ModuleMatrixDraft>
  >({});
  const [pendingRoleDrafts, setPendingRoleDrafts] = useState<
    Record<string, ModuleMatrixDraft>
  >({});

  const [baselineUsers, setBaselineUsers] = useState<DraftUserModuleAssignment[]>([]);
  const [pendingUsers, setPendingUsers] = useState<DraftUserModuleAssignment[]>([]);

  const loadModuleData = useCallback(async (modCode: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getUniversalModuleRbacAction(modCode);
      if (!res.success || !res.manifest || !res.roles) {
        setErrorMsg(res.error || "Failed to load module permissions.");
        setLoading(false);
        return;
      }

      const modManifest = res.manifest as ModuleManifest;
      setManifest(modManifest);
      setRolesMeta(res.roles);
      setScopeEntities(res.scopeEntities || []);
      setAuditLogs(res.auditLogs || []);

      const nextDrafts: Record<string, ModuleMatrixDraft> = {};
      for (const r of res.roles) {
        const { draft } = buildModuleDraftFromManifest(
          modManifest,
          r.permissions || [],
          modManifest.scopeConfig?.defaultType || "all",
          true
        );
        nextDrafts[r.role_code] = draft;
      }

      setBaselineRoleDrafts(nextDrafts);
      setPendingRoleDrafts(nextDrafts);

      const defaultSelected =
        res.roles.find((r) => r.role_code === "STANDARD")?.role_code ||
        res.roles[0]?.role_code ||
        "STANDARD";
      setSelectedRoleCode((prev) =>
        res.roles!.some((r) => r.role_code === prev) ? prev : defaultSelected
      );

      const userDrafts: DraftUserModuleAssignment[] = (res.userAssignments || [])
        .filter((existing) => {
          const scType = String(existing.scope?.type || "all").toLowerCase();
          return scType !== "none";
        })
        .map((existing) => {
          const sc = existing.scope || { type: "all" };
          const st = String(sc.type || "all").toLowerCase();
          const ids: string[] = [
            ...(Array.isArray(sc.project_ids) ? sc.project_ids : []),
            ...(Array.isArray(sc.department_ids) ? sc.department_ids : []),
            ...(Array.isArray(sc.vehicle_ids) ? sc.vehicle_ids : []),
            ...(Array.isArray(sc.workspace_ids) ? sc.workspace_ids : []),
            ...(Array.isArray(sc.company_ids) ? sc.company_ids : []),
          ].map(String);

          return {
            userId: existing.user_id,
            fullName: existing.full_name,
            email: existing.email,
            isActive: existing.is_active,
            enabled: true,
            roleCode: existing.role_code || "STANDARD",
            scopeType: st,
            entityIds: ids,
          };
        });

      setBaselineUsers(userDrafts);
      setPendingUsers(userDrafts);
    } catch (err: any) {
      setErrorMsg(err?.message || "Unexpected error loading RBAC configuration");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!lockModule) {
      getAllModulesRbacSummaryAction().then((res) => {
        if (res.success && res.modules) {
          setSummaries(res.modules);
        }
      });
    }
  }, [lockModule]);

  useEffect(() => {
    void loadModuleData(activeModule);
  }, [activeModule, loadModuleData]);

  // Compute dirty roles & dirty user assignments cleanly
  const dirtyRoleCodes = useMemo(() => {
    const out: string[] = [];
    for (const code of Object.keys(pendingRoleDrafts)) {
      const base = baselineRoleDrafts[code];
      const curr = pendingRoleDrafts[code];
      if (!base || !curr || !draftsEqual(base, curr)) {
        out.push(code);
      }
    }
    return out;
  }, [baselineRoleDrafts, pendingRoleDrafts]);

  const dirtyUsers = useMemo(() => {
    const baseById = new Map(baselineUsers.map((u) => [u.userId, u]));
    return pendingUsers.filter((curr) => {
      const base = baseById.get(curr.userId);
      if (!base) return true;
      return (
        base.enabled !== curr.enabled ||
        base.roleCode !== curr.roleCode ||
        base.scopeType !== curr.scopeType ||
        base.entityIds.join(",") !== curr.entityIds.join(",")
      );
    });
  }, [baselineUsers, pendingUsers]);

  const hasUnsavedChanges = dirtyRoleCodes.length > 0 || dirtyUsers.length > 0;

  const activeDraft = pendingRoleDrafts[selectedRoleCode];
  const activeRoleMeta = rolesMeta.find((r) => r.role_code === selectedRoleCode);

  const handleModuleSwitch = async (nextCode: string) => {
    if (nextCode === activeModule) return;
    if (hasUnsavedChanges) {
      const ok = await confirmAction(
        "You have unsaved permission changes. Discard pending changes and switch modules?"
      );
      if (!ok) return;
    }
    setStatusMsg(null);
    if (nextCode !== "TASK_WORKFLOW" && activeTab === "extension-policy") {
      setActiveTab("matrix");
    }
    setActiveModule(nextCode);
  };

  const handleDiscard = () => {
    setPendingRoleDrafts(baselineRoleDrafts);
    setPendingUsers(baselineUsers);
    setErrorMsg(null);
    setStatusMsg("Pending changes discarded.");
  };

  const handleResetSelectedRoleToManifest = async () => {
    if (!manifest || !selectedRoleCode) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await resetModuleRoleToDefaultAction(activeModule, selectedRoleCode);
      if (!res.success) {
        setErrorMsg(res.error || "Failed to reset role to default.");
        return;
      }
      broadcastRbacSync(activeModule);
      setStatusMsg(`Reset ${selectedRoleCode} to manifest default and synced sessions.`);
      await loadModuleData(activeModule);
    } finally {
      setSaving(false);
    }
  };

  const handleBatchSaveChanges = async () => {
    if (!hasUnsavedChanges || saving) return;
    setErrorMsg(null);
    setStatusMsg(null);

    // 1. Validate every dirty role draft strictly BEFORE hitting server
    for (const rCode of dirtyRoleCodes) {
      const draft = pendingRoleDrafts[rCode];
      const v = validateModuleDraft(draft);
      if (!v.valid) {
        setSelectedRoleCode(rCode);
        setActiveTab("matrix");
        setErrorMsg(v.errors[0]?.message || `Invalid permissions for ${rCode}.`);
        return;
      }
    }

    setSaving(true);
    try {
      const roleUpdates = dirtyRoleCodes.map((roleCode) => {
        const d = pendingRoleDrafts[roleCode];
        return {
          roleCode,
          permissions: extractGrantedPermissionCodes(d),
          defaultScope: deriveModuleScopeFromDraft(d),
        };
      });

      const userUpdates = dirtyUsers.map((u) => {
        const sNorm = normalizeDataScope(u.scopeType);
        const scopeObj: { type: string; [key: string]: any } = {
          type: u.enabled && sNorm !== "NONE" ? u.scopeType : "none",
        };
        if (u.scopeType === "projects" || u.scopeType === "departments_projects") {
          scopeObj.project_ids = u.entityIds;
        }
        if (u.scopeType === "departments") {
          scopeObj.department_ids = u.entityIds;
        }
        if (u.scopeType === "vehicles") {
          scopeObj.vehicle_ids = u.entityIds;
        }
        if (u.scopeType === "workspaces") {
          scopeObj.workspace_ids = u.entityIds;
        }
        if (u.scopeType === "companies") {
          scopeObj.company_ids = u.entityIds.map(Number).filter((n) => !Number.isNaN(n));
        }
        return {
          userId: u.userId,
          enabled: u.enabled && sNorm !== "NONE",
          roleCode: u.roleCode,
          scope: scopeObj,
        };
      });

      const res = await saveUniversalModuleRbacBatchAction({
        moduleCode: activeModule,
        roleUpdates,
        userUpdates,
      });

      if (!res.success) {
        setErrorMsg(res.error || "Failed to save RBAC changes.");
        return;
      }

      broadcastRbacSync(activeModule);
      setStatusMsg(
        `Saved changes (${roleUpdates.length} role(s), ${userUpdates.length} user assignment(s)) — active sessions synchronized.`
      );
      await loadModuleData(activeModule);
    } catch (err: any) {
      setErrorMsg(err?.message || "Unexpected error while saving changes.");
    } finally {
      setSaving(false);
    }
  };

  // Expose helper to quickly test preset or reset baseline cleanly
  void applyPresetToModuleDraft;

  return (
    <div data-uds="true" className="space-y-4">
      {/* Header + Save Changes Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-theme-btn-primary" />
            <h1 className="text-lg font-semibold text-foreground">
              {title || `${manifest?.name || activeModule} — Access & Permissions`}
            </h1>
            {hasUnsavedChanges && (
              <span className="inline-flex items-center rounded-md bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning-text">
                Unsaved changes
              </span>
            )}
          </div>
          {manifest?.description && (
            <p className="mt-0.5 text-xs text-muted-foreground">{manifest.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!hasUnsavedChanges || saving}
            onClick={handleDiscard}
            className="min-h-11 sm:min-h-9 rounded-md border border-border bg-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={!hasUnsavedChanges || saving}
            onClick={handleBatchSaveChanges}
            className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-md bg-theme-btn-primary px-4 py-1.5 text-xs font-semibold text-theme-btn-primary-text shadow-sm hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>{saving ? "Saving..." : "Save changes"}</span>
          </button>
        </div>
      </div>

      {/* Global Module Switcher Tabs (only shown when unlocked / /rbac root) */}
      {!lockModule && summaries.length > 0 && (
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-surface p-2">
          {summaries.map((mod) => (
            <button
              key={mod.code}
              type="button"
              onClick={() => handleModuleSwitch(mod.code)}
              className={`min-h-11 sm:min-h-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeModule === mod.code
                  ? "bg-theme-btn-primary text-theme-btn-primary-text"
                  : "bg-elevated text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {mod.name}
            </button>
          ))}
        </div>
      )}

      {/* Feedback Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft p-3 text-xs font-medium text-danger-text"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-success-border bg-success-soft p-3 text-xs font-medium text-success-text"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* View Mode Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("matrix")}
          className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
            activeTab === "matrix"
              ? "bg-theme-btn-primary text-theme-btn-primary-text"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          Role permission matrix
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("users")}
          className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
            activeTab === "users"
              ? "bg-theme-btn-primary text-theme-btn-primary-text"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          User access & scopes ({pendingUsers.filter((u) => u.enabled).length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("audit")}
          className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
            activeTab === "audit"
              ? "bg-theme-btn-primary text-theme-btn-primary-text"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Audit log ({auditLogs.length})
        </button>

        {!lockModule && activeModule === "TASK_WORKFLOW" && (
          <button
            type="button"
            onClick={() => setActiveTab("extension-policy")}
            className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
              activeTab === "extension-policy"
                ? "bg-theme-btn-primary text-theme-btn-primary-text"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Due-date extension policy
          </button>
        )}

        {extraTab && (
          <button
            type="button"
            onClick={() => setActiveTab(extraTab.id)}
            className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
              activeTab === extraTab.id
                ? "bg-theme-btn-primary text-theme-btn-primary-text"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {extraTab.label}
          </button>
        )}
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="flex items-center justify-center rounded-lg border border-border bg-surface py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading permission hierarchy...
        </div>
      ) : activeTab === "matrix" && manifest && activeDraft ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Roles Sidebar */}
          <div className="lg:col-span-3 space-y-2 rounded-lg border border-border bg-surface p-3 h-fit">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-muted-foreground">
                Module roles
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={handleResetSelectedRoleToManifest}
                title="Reset active role to manifest default policy"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="space-y-1">
              {rolesMeta.map((role) => {
                const isSelected = role.role_code === selectedRoleCode;
                const isDirty = dirtyRoleCodes.includes(role.role_code);
                return (
                  <button
                    key={role.role_code}
                    title={role.role_code}
                    type="button"
                    onClick={() => setSelectedRoleCode(role.role_code)}
                    className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? "border-theme-btn-primary bg-theme-btn-primary/10 text-foreground"
                        : "border-transparent bg-elevated/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">
                        {role.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {isDirty && (
                          <span className="h-2 w-2 rounded-full bg-warning" title="Modified" />
                        )}
                        <span className="rounded bg-background px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">
                          {role.user_count}
                        </span>
                      </div>
                    </div>

                  </button>
                );
              })}
            </div>

            {activeRoleMeta?.description && (
              <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                {activeRoleMeta.description}
              </p>
            )}
          </div>

          {/* Standardized Matrix */}
          <div className="lg:col-span-9">
            <PermissionHierarchyMatrix
              draft={activeDraft}
              onChange={(nextDraft) => {
                setPendingRoleDrafts((prev) => ({
                  ...prev,
                  [selectedRoleCode]: nextDraft,
                }));
              }}
            />
          </div>
        </div>
      ) : activeTab === "users" && manifest ? (
        <UserAccessAssignmentPanel
          manifest={manifest}
          roles={rolesMeta}
          assignments={pendingUsers}
          scopeEntities={scopeEntities}
          onChange={setPendingUsers}
        />
      ) : activeTab === "audit" ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[600px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-elevated font-semibold text-muted-foreground">
                <th className="px-3 py-2.5">Timestamp</th>
                <th className="px-3 py-2.5">Action</th>
                <th className="px-3 py-2.5">Roles affected</th>
                <th className="px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                    No RBAC changes recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log, i) => (
                  <tr key={log.id || i}>
                    <td className="px-3 py-2 font-mono text-muted-foreground">
                      {log.executed_at
                        ? new Date(log.executed_at).toLocaleString()
                        : "-"}
                    </td>
                    <td className="px-3 py-2 font-medium text-foreground">
                      {log.details?.action || "POLICY_SYNC"}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {Array.isArray(log.modified_roles)
                        ? log.modified_roles.join(", ")
                        : "-"}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded bg-success-soft px-2 py-0.5 text-xs font-medium text-success-text">
                        {log.sync_status || "SUCCESS"}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : !lockModule && activeModule === "TASK_WORKFLOW" && activeTab === "extension-policy" ? (
        <TaskExtensionPolicySettingsCard />
      ) : extraTab && activeTab === extraTab.id ? (
        <>{extraTab.content}</>
      ) : null}
    </div>
  );
}
