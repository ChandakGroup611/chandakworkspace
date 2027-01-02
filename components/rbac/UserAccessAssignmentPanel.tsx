"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Search, UserCheck, UserPlus, UserX } from "lucide-react";
import type { ModuleManifest } from "@/lib/modules/types";
import {
  DATA_SCOPE_OPTIONS,
  getSupportedScopesForManifest,
  normalizeDataScope,
  scopeTypeToDbScope,
} from "@/lib/permissions/dependency-rules";

export interface DraftUserModuleAssignment {
  userId: string;
  fullName: string;
  email: string;
  isActive: boolean;
  enabled: boolean;
  roleCode: string;
  scopeType: string;
  entityIds: string[];
}

interface UserAccessAssignmentPanelProps {
  manifest: ModuleManifest;
  roles: Array<{ role_code: string; name: string }>;
  assignments: DraftUserModuleAssignment[];
  scopeEntities: Array<{ id: string; label: string; kind: string; group?: string }>;
  onChange: (next: DraftUserModuleAssignment[]) => void;
  readOnly?: boolean;
}

export function UserAccessAssignmentPanel({
  manifest,
  roles,
  assignments,
  scopeEntities,
  onChange,
  readOnly = false,
}: UserAccessAssignmentPanelProps) {
  const [search, setSearch] = useState("");
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);

  const scopeChoices = useMemo(() => {
    const supported = new Set(getSupportedScopesForManifest(manifest));
    return DATA_SCOPE_OPTIONS.filter((opt) => supported.has(opt.value));
  }, [manifest]);

  const activeCount = useMemo(
    () => assignments.filter((a) => a.enabled && a.scopeType !== "none").length,
    [assignments]
  );
  const pendingRemovalCount = assignments.length - activeCount;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assignments.filter((row) => {
      if (!q) return true;
      return (
        row.fullName.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        row.roleCode.toLowerCase().includes(q)
      );
    });
  }, [assignments, search]);

  const updateUser = (
    userId: string,
    patch: Partial<DraftUserModuleAssignment>
  ) => {
    if (readOnly) return;
    onChange(
      assignments.map((u) => {
        if (u.userId !== userId) return u;
        const merged = { ...u, ...patch };
        if (!merged.enabled || normalizeDataScope(merged.scopeType) === "NONE") {
          return {
            ...merged,
            enabled: false,
            scopeType: "none",
            entityIds: [],
          };
        }
        return merged;
      })
    );
  };

  const toggleEntityId = (userId: string, entityId: string) => {
    if (readOnly) return;
    const target = assignments.find((a) => a.userId === userId);
    if (!target) return;
    const set = new Set(target.entityIds);
    if (set.has(entityId)) set.delete(entityId);
    else set.add(entityId);
    updateUser(userId, { entityIds: Array.from(set) });
  };

  const entityGroups = useMemo(() => {
    const map = new Map<string, Array<{ id: string; label: string; kind: string; group?: string }>>();
    for (const ent of scopeEntities) {
      if (!ent.group) continue;
      const arr = map.get(ent.group) || [];
      arr.push(ent);
      map.set(ent.group, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [scopeEntities]);

  const toggleGroupIds = (userId: string, groupItems: Array<{ id: string }>) => {
    if (readOnly) return;
    const target = assignments.find((a) => a.userId === userId);
    if (!target) return;
    const set = new Set(target.entityIds);
    const allSelected = groupItems.every((item) => set.has(item.id));
    if (allSelected) groupItems.forEach((item) => set.delete(item.id));
    else groupItems.forEach((item) => set.add(item.id));
    updateUser(userId, { entityIds: Array.from(set) });
  };

  const needsEntityPicker = (scopeType: string) => {
    const s = scopeType.toLowerCase();
    return (
      s === "projects" ||
      s === "departments" ||
      s === "departments_projects" ||
      s === "workspaces" ||
      s === "vehicles" ||
      s === "companies"
    );
  };

  return (
    <div className="space-y-3">
      {/* Search & Assigned User Summary Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter assigned users by name, email, or role..."
            className="w-full min-h-11 sm:min-h-10 rounded-md border border-border bg-background pl-8 pr-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-theme-btn-primary"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-md border border-border bg-elevated px-2.5 py-1.5 text-xs font-medium text-foreground tabular-nums">
            {activeCount} {activeCount === 1 ? "user" : "users"} assigned
            {pendingRemovalCount > 0 && (
              <span className="ml-1.5 text-warning-text">
                · {pendingRemovalCount} pending removal
              </span>
            )}
          </span>
          <Link
            href={`/masters/module-users?module=${encodeURIComponent(manifest.code)}`}
            className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Manage module users</span>
          </Link>
        </div>
      </div>

      {/* User Access Assignment Table */}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full min-w-[700px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-elevated text-xs font-semibold text-muted-foreground">
              <th className="px-3 py-2.5 w-16 text-center">Access</th>
              <th className="px-3 py-2.5">User</th>
              <th className="px-3 py-2.5 w-48">Module role</th>
              <th className="px-3 py-2.5 w-48">Data scope</th>
              <th className="px-3 py-2.5 w-36 text-right">Scope targets</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {assignments.length === 0 ? (
                    <div className="flex flex-col items-center gap-2">
                      <p>
                        No users are assigned to {manifest.name} yet. Grant module access first in Module User Master or User Master.
                      </p>
                      <Link
                        href={`/masters/module-users?module=${encodeURIComponent(manifest.code)}`}
                        className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-md border border-border bg-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Open module user master</span>
                      </Link>
                    </div>
                  ) : (
                    "No assigned users match your search."
                  )}
                </td>
              </tr>
            ) : (
              filtered.map((row) => {
                const active = row.enabled && row.scopeType !== "none";
                const canPickEntities = active && needsEntityPicker(row.scopeType) && scopeEntities.length > 0;
                const isExpanded = expandedUserId === row.userId;

                return (
                  <React.Fragment key={row.userId}>
                    <tr className={active ? "hover:bg-elevated/60" : "bg-surface/40 text-muted-foreground"}>
                      <td className="px-3 py-2.5 text-center">
                        <label className="inline-flex min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            aria-label={`Enable ${manifest.name} for ${row.fullName}`}
                            checked={active}
                            disabled={readOnly}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              updateUser(row.userId, {
                                enabled: checked,
                                scopeType: checked
                                  ? row.scopeType === "none"
                                    ? "all"
                                    : row.scopeType
                                  : "none",
                                roleCode: row.roleCode || "STANDARD",
                              });
                            }}
                            className="h-4 w-4 rounded border-border accent-theme-btn-primary"
                          />
                        </label>
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          {active ? (
                            <UserCheck className="h-4 w-4 shrink-0 text-success-text" />
                          ) : (
                            <UserX className="h-4 w-4 shrink-0 text-muted" />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {row.fullName}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {row.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`Role for ${row.fullName}`}
                          disabled={readOnly || !active}
                          value={row.roleCode}
                          onChange={(e) =>
                            updateUser(row.userId, { roleCode: e.target.value })
                          }
                          className="w-full min-h-9 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {roles.map((r) => (
                            <option key={r.role_code} value={r.role_code}>
                              {r.name} ({r.role_code})
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`Scope for ${row.fullName}`}
                          disabled={readOnly || !active}
                          value={active ? normalizeDataScope(row.scopeType) : "NONE"}
                          onChange={(e) => {
                            const nextNorm = normalizeDataScope(e.target.value);
                            if (nextNorm === "NONE") {
                              updateUser(row.userId, {
                                enabled: false,
                                scopeType: "none",
                                entityIds: [],
                              });
                            } else {
                              updateUser(row.userId, {
                                enabled: true,
                                scopeType: scopeTypeToDbScope(nextNorm),
                              });
                              if (needsEntityPicker(scopeTypeToDbScope(nextNorm))) setExpandedUserId(row.userId);
                            }
                          }}
                          className="w-full min-h-9 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {scopeChoices.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-2.5 text-right">
                        {canPickEntities ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedUserId(isExpanded ? null : row.userId)
                            }
                            className="min-h-11 sm:min-h-9 rounded-md border border-border bg-elevated px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            {isExpanded
                              ? "Hide targets"
                              : `${row.entityIds.length} selected`}
                          </button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {active ? "All active" : "Pending removal"}
                          </span>
                        )}
                      </td>
                    </tr>

                    {isExpanded && canPickEntities && (
                      <tr className="bg-muted/30">
                        <td colSpan={5} className="px-6 py-3">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-medium text-foreground">
                              Select allowed {manifest.scopeConfig?.entityLabel || "scope"} items ({row.entityIds.length} of {scopeEntities.length} selected):
                            </p>
                            {!readOnly && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => updateUser(row.userId, { entityIds: scopeEntities.map((e) => e.id) })}
                                  className="rounded border border-border bg-surface px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-hover"
                                >
                                  Select all
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateUser(row.userId, { entityIds: [] })}
                                  className="rounded border border-border bg-surface px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                                >
                                  Clear all
                                </button>
                              </div>
                            )}
                          </div>
                          {entityGroups.length > 0 && !readOnly && (
                            <div className="mb-2 flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-medium text-muted-foreground">Project groups:</span>
                              {entityGroups.map(([gName, gItems]) => {
                                const selectedInGroup = gItems.filter((item) => row.entityIds.includes(item.id)).length;
                                const allIn = selectedInGroup === gItems.length;
                                return (
                                  <button
                                    key={gName}
                                    type="button"
                                    onClick={() => toggleGroupIds(row.userId, gItems)}
                                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${allIn ? "border-theme-btn-primary bg-theme-btn-primary/10 text-theme-btn-primary" : "border-border bg-surface text-foreground hover:bg-surface-hover"}`}
                                  >
                                    {gName} ({selectedInGroup}/{gItems.length})
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                            {scopeEntities.map((ent) => {
                              const checked = row.entityIds.includes(ent.id);
                              return (
                                <label
                                  key={ent.id}
                                  className="flex cursor-pointer items-center gap-2 rounded border border-border bg-background px-2.5 py-1.5 text-xs"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={readOnly}
                                    onChange={() => toggleEntityId(row.userId, ent.id)}
                                    className="h-3.5 w-3.5 accent-theme-btn-primary"
                                  />
                                  <span className="truncate">{ent.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
