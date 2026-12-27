"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { UserPlus, Trash2, CheckCircle2, AlertCircle, Shield } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import {
  AppTableContainer,
  AppTable,
  AppTableHeader,
  AppTableBody,
  AppTableRow,
  AppTableHead,
  AppTableCell,
} from "@/components/ui/AppTable";
import { saveAuditUserAccessAction, removeAuditUserAccessAction } from "@/lib/actions/audit";
import type { ModuleScope } from "@/lib/permissions/module-access";

interface AuditRbacSharingPanelProps {
  users: Array<{ id: string; name: string; email: string }>;
  departments: Array<{ id: string; code: string; name: string }>;
  projects: Array<{ id: string; code: string; name: string }>;
  moduleRoles: Array<{ role_code: string; name: string; description?: string }>;
  initialAccessRows: Array<{ id: string; user_id: string; role_code: string; scope: ModuleScope; granted_at?: string }>;
}

export default function AuditRbacSharingPanel({
  users,
  departments,
  projects,
  moduleRoles,
  initialAccessRows,
}: AuditRbacSharingPanelProps) {
  const allowedUserIds = useMemo(() => new Set(users.map((u) => u.id)), [users]);
  const [accessRows, setAccessRows] = useState(() =>
    initialAccessRows.filter(
      (r) =>
        allowedUserIds.has(r.user_id) &&
        String(r.scope?.type || "all").toLowerCase() !== "none"
    )
  );
  const [selectedUserId, setSelectedUserId] = useState(users[0]?.id || "");
  const [roleCode, setRoleCode] = useState("STANDARD");
  const [scopeType, setScopeType] = useState<"all" | "departments" | "projects" | "departments_projects">("all");
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    if (!selectedUserId) {
      setStatusMsg({ type: "err", text: "Select a user first." });
      return;
    }
    if ((scopeType === "departments" || scopeType === "departments_projects") && departmentIds.length === 0) {
      setStatusMsg({ type: "err", text: "Select at least one department." });
      return;
    }
    if ((scopeType === "projects" || scopeType === "departments_projects") && projectIds.length === 0) {
      setStatusMsg({ type: "err", text: "Select at least one project." });
      return;
    }

    const scope: ModuleScope = {
      type: scopeType,
      ...(scopeType === "departments" || scopeType === "departments_projects" ? { department_ids: departmentIds } : {}),
      ...(scopeType === "projects" || scopeType === "departments_projects" ? { project_ids: projectIds } : {}),
    };

    startTransition(async () => {
      const res = await saveAuditUserAccessAction({ targetUserId: selectedUserId, roleCode, scope });
      if (!res.success) {
        setStatusMsg({ type: "err", text: res.error || "Failed to save access." });
        return;
      }
      setAccessRows((prev) => {
        const filtered = prev.filter((r) => r.user_id !== selectedUserId);
        return [
          {
            id: `uma-${selectedUserId}`,
            user_id: selectedUserId,
            role_code: roleCode,
            scope,
            granted_at: new Date().toISOString(),
          },
          ...filtered,
        ];
      });
      setStatusMsg({ type: "ok", text: "Chandak Audit Lens access updated successfully." });
    });
  };

  const handleRevoke = (userId: string) => {
    setStatusMsg(null);
    startTransition(async () => {
      const res = await removeAuditUserAccessAction(userId);
      if (!res.success) {
        setStatusMsg({ type: "err", text: res.error || "Failed to revoke access." });
        return;
      }
      setAccessRows((prev) => prev.filter((r) => r.user_id !== userId));
      setStatusMsg({ type: "ok", text: "User removed from Chandak Audit Lens." });
    });
  };

  const handleLoadForEdit = (row: (typeof accessRows)[number]) => {
    setSelectedUserId(row.user_id);
    setRoleCode(row.role_code || "STANDARD");
    const st = (row.scope?.type as typeof scopeType) || "all";
    setScopeType(["all", "departments", "projects", "departments_projects"].includes(st) ? st : "all");
    setDepartmentIds(Array.isArray(row.scope?.department_ids) ? row.scope.department_ids.map(String) : []);
    setProjectIds(Array.isArray(row.scope?.project_ids) ? row.scope.project_ids.map(String) : []);
  };

  const formatScopeSummary = (scope?: ModuleScope) => {
    if (!scope || scope.type === "all") return "ALL (Unrestricted)";
    const dCount = Array.isArray(scope.department_ids) ? scope.department_ids.length : 0;
    const pCount = Array.isArray(scope.project_ids) ? scope.project_ids.length : 0;
    if (scope.type === "departments") return `Departments (${dCount})`;
    if (scope.type === "projects") return `Projects (${pCount})`;
    if (scope.type === "departments_projects") return `Depts (${dCount}) & Projects (${pCount})`;
    return scope.type;
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-heading flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" aria-hidden />
              Share Chandak Audit Lens Access &amp; Scopes
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Assign module roles with unrestricted, department-wise, project-wise, or combined department + project boundaries.
            </p>
          </div>
        </div>

        {statusMsg && (
          <div
            role="alert"
            className={`mb-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
              statusMsg.type === "ok"
                ? "border-success-border bg-success-soft text-success-text"
                : "border-danger-border bg-danger-soft text-danger-text"
            }`}
          >
            {statusMsg.type === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Assigned Audit Lens user</label>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                disabled={users.length === 0}
                className="w-full min-h-11 sm:min-h-[var(--control-h,36px)] rounded-lg border border-border bg-surface px-3 text-xs text-foreground disabled:opacity-50"
              >
                {users.length === 0 ? (
                  <option value="">No users assigned to Audit Lens</option>
                ) : (
                  users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Audit Lens Role</label>
              <select
                value={roleCode}
                onChange={(e) => setRoleCode(e.target.value)}
                className="w-full min-h-11 sm:min-h-[var(--control-h,36px)] rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
              >
                {moduleRoles.map((r) => (
                  <option key={r.role_code} value={r.role_code}>
                    {r.name} ({r.role_code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Visibility Scope</label>
              <select
                value={scopeType}
                onChange={(e) => setScopeType(e.target.value as typeof scopeType)}
                className="w-full min-h-11 sm:min-h-[var(--control-h,36px)] rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
              >
                <option value="all">ALL (Unrestricted)</option>
                <option value="departments">SPECIFIC (Departments)</option>
                <option value="projects">SPECIFIC (Projects)</option>
                <option value="departments_projects">SPECIFIC (Departments &amp; Projects)</option>
              </select>
            </div>
          </div>

          {(scopeType === "departments" || scopeType === "departments_projects") && (
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="mb-2 text-xs font-semibold text-foreground">Permitted Departments</div>
              <div className="flex flex-wrap gap-2">
                {departments.map((d) => {
                  const checked = departmentIds.includes(d.id);
                  return (
                    <label
                      key={d.id}
                      className={`inline-flex min-h-10 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                        checked ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border bg-surface"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setDepartmentIds((prev) => (checked ? prev.filter((x) => x !== d.id) : [...prev, d.id]))
                        }
                      />
                      <span>{d.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {(scopeType === "projects" || scopeType === "departments_projects") && (
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="mb-2 text-xs font-semibold text-foreground">Permitted Projects</div>
              <div className="flex flex-wrap gap-2">
                {projects.map((p) => {
                  const checked = projectIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className={`inline-flex min-h-10 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                        checked ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border bg-surface"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setProjectIds((prev) => (checked ? prev.filter((x) => x !== p.id) : [...prev, p.id]))
                        }
                      />
                      <span>{p.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {users.length === 0 ? (
              <Link
                href="/masters/module-users?module=AUDIT_LENS"
                className="text-xs font-medium text-primary hover:underline"
              >
                Grant Audit Lens module access in Module User Master →
              </Link>
            ) : (
              <span className="text-xs text-muted">
                Showing only the {users.length} active {users.length === 1 ? "user" : "users"} assigned to Chandak Audit Lens.
              </span>
            )}
            <AppButton
              type="submit"
              variant="primary"
              size="md"
              disabled={users.length === 0}
              isLoading={isPending}
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              Update scope
            </AppButton>
          </div>
        </form>
      </div>

      <AppTableContainer>
        <AppTable>
          <AppTableHeader>
            <AppTableRow>
              <AppTableHead>User</AppTableHead>
              <AppTableHead>Role</AppTableHead>
              <AppTableHead>Scope</AppTableHead>
              <AppTableHead className="text-right">Actions</AppTableHead>
            </AppTableRow>
          </AppTableHeader>
          <AppTableBody>
            {accessRows.length === 0 ? (
              <AppTableRow>
                <AppTableCell colSpan={4} className="py-8 text-center text-xs text-muted">
                  No users explicitly assigned yet.
                </AppTableCell>
              </AppTableRow>
            ) : (
              accessRows.map((row) => {
                const u = users.find((usr) => usr.id === row.user_id);
                return (
                  <AppTableRow key={row.id || row.user_id}>
                    <AppTableCell>
                      <div className="text-xs font-semibold text-foreground">{u?.name || row.user_id}</div>
                      <div className="text-[11px] text-muted">{u?.email || ""}</div>
                    </AppTableCell>
                    <AppTableCell>
                      <span className="inline-flex rounded-full border border-border bg-sunken px-2 py-0.5 text-[11px] font-semibold">
                        {row.role_code}
                      </span>
                    </AppTableCell>
                    <AppTableCell className="text-xs text-foreground">{formatScopeSummary(row.scope)}</AppTableCell>
                    <AppTableCell className="text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <AppButton type="button" variant="outline" size="sm" onClick={() => handleLoadForEdit(row)}>
                          Edit Scope
                        </AppButton>
                        <AppButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleRevoke(row.user_id)}
                          className="text-danger-text hover:bg-danger-soft"
                          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        >
                          Revoke
                        </AppButton>
                      </div>
                    </AppTableCell>
                  </AppTableRow>
                );
              })
            )}
          </AppTableBody>
        </AppTable>
      </AppTableContainer>
    </div>
  );
}
