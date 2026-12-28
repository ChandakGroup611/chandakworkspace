"use client";

import React, { useMemo, useState } from "react";
import { FolderKanban, Plus, Search, ShieldCheck, Trash2, Users } from "lucide-react";
import { toast } from "react-toastify";
import type {
  ModuleUserMasterCandidate,
  ModuleUserMasterEntry,
} from "@/lib/actions/module-users";
import {
  addUsersToModuleMasterAction,
  getModuleUserMasterBootstrapAction,
  removeUserFromModuleMasterAction,
  updateLiaisonUserProjectsAction,
  updateModuleUserRoleAction,
} from "@/lib/actions/module-users";
import type { ModuleCode } from "@/lib/permissions/module-access";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppTable, AppTableBody, AppTableCell, AppTableContainer, AppTableHead, AppTableHeader, AppTableRow } from "@/components/ui/AppTable";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { cn } from "@/lib/utils";
import { liaisonProjectIds } from "@/lib/liaison/project-scope";
import { LiaisonProjectScope } from "@/components/users/LiaisonProjectScope";

const fieldCls =
  "h-11 md:h-9 w-full min-w-0 rounded-md border border-border bg-surface px-3 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none";

/** "All projects", or the number of projects a Liaison member is limited to. */
function projectsLabel(scope: Record<string, any> | null): string {
  const ids = liaisonProjectIds(scope);
  if (ids === null) return "All projects";
  return ids.length === 1 ? "1 project" : `${ids.length} projects`;
}

/** Every project, or only the ones ticked. null means every project. */
function LiaisonProjectsField({ value, onChange }: { value: string[] | null; onChange: (ids: string[] | null) => void }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-[12px] font-medium text-muted">Projects they can see</legend>
      <div className="flex flex-wrap gap-x-5">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-foreground md:min-h-8">
          <input type="radio" name="mum-projects" checked={value === null} onChange={() => onChange(null)} className="h-4 w-4 accent-primary" />
          All projects
        </label>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-foreground md:min-h-8">
          <input type="radio" name="mum-projects" checked={value !== null} onChange={() => onChange(value ?? [])} className="h-4 w-4 accent-primary" />
          Only chosen projects
        </label>
      </div>
      {value !== null && <LiaisonProjectScope value={value} onChange={onChange} />}
      <p className="text-[12px] text-muted">Super admins always see every project.</p>
    </fieldset>
  );
}

interface ModuleUserMasterClientProps {
  initialCanManage: boolean;
  initialModules: ModuleUserMasterEntry[];
  initialCandidates: ModuleUserMasterCandidate[];
  initialSelectedModule?: string;
}

export function ModuleUserMasterClient({
  initialCanManage,
  initialModules,
  initialCandidates,
  initialSelectedModule,
}: ModuleUserMasterClientProps) {
  const [canManage, setCanManage] = useState(initialCanManage);
  const [modules, setModules] = useState<ModuleUserMasterEntry[]>(initialModules);
  const [candidates, setCandidates] = useState<ModuleUserMasterCandidate[]>(initialCandidates);
  const [selectedCode, setSelectedCode] = useState<ModuleCode>(() => {
    const found = initialModules.find((m) => m.code === initialSelectedModule);
    return found ? found.code : initialModules[0]?.code || "TASK_WORKFLOW";
  });
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add Users Modal
  const [addOpen, setAddOpen] = useState(false);
  const [addSearch, setAddSearch] = useState("");
  const [addRole, setAddRole] = useState("");
  const [selectedAddIds, setSelectedAddIds] = useState<string[]>([]);
  const [savingAdd, setSavingAdd] = useState(false);
  const [addProjects, setAddProjects] = useState<string[] | null>(null);

  // Change a Liaison member's projects
  const [projectsFor, setProjectsFor] = useState<{ id: string; name: string } | null>(null);
  const [editProjects, setEditProjects] = useState<string[] | null>(null);
  const [savingProjects, setSavingProjects] = useState(false);

  const activeModule = useMemo(
    () => modules.find((m) => m.code === selectedCode) || modules[0],
    [modules, selectedCode]
  );

  const hasProjects = activeModule?.code === "LIAISON";

  const departments = useMemo(() => {
    const set = new Set<string>();
    (activeModule?.members || []).forEach((m) => {
      if (m.department_name) set.add(m.department_name);
    });
    return Array.from(set).sort();
  }, [activeModule]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (activeModule?.members || []).filter((m) => {
      if (deptFilter && m.department_name !== deptFilter) return false;
      if (!q) return true;
      return `${m.full_name} ${m.email || ""} ${m.department_name || ""} ${m.role_code || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [activeModule, search, deptFilter]);

  const existingIds = useMemo(
    () => new Set((activeModule?.members || []).map((m) => m.id)),
    [activeModule]
  );

  const availableCandidates = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return candidates
      .filter((c) => {
        if (existingIds.has(c.id)) return false;
        if (!q) return true;
        return `${c.fullName} ${c.email} ${c.departmentName || ""}`.toLowerCase().includes(q);
      })
      .sort((a, b) => Number(b.isWorkspaceUser) - Number(a.isWorkspaceUser) || a.fullName.localeCompare(b.fullName));
  }, [candidates, existingIds, addSearch]);

  const refreshData = async () => {
    const res = await getModuleUserMasterBootstrapAction();
    if (!res.success || !res.modules) {
      toast.error(res.error || "Could not refresh Module User Master.");
      return;
    }
    setCanManage(!!res.canManage);
    setModules(res.modules);
    if (res.allActiveUsers) setCandidates(res.allActiveUsers);
  };

  const handleOpenAddModal = () => {
    setAddSearch("");
    setSelectedAddIds([]);
    setAddProjects(null);
    const defRole =
      activeModule?.roles.find((r) => r.roleCode === "STANDARD")?.roleCode ||
      activeModule?.roles[0]?.roleCode ||
      "STANDARD";
    setAddRole(defRole);
    setAddOpen(true);
  };

  const handleAddUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule || selectedAddIds.length === 0) return;
    setSavingAdd(true);
    try {
      const res = await addUsersToModuleMasterAction({
        moduleCode: activeModule.code,
        userIds: selectedAddIds,
        roleCode: addRole,
        ...(hasProjects ? { liaisonProjectIds: addProjects } : {}),
      });
      if (!res.success) {
        toast.error(res.error || "Failed to add users.");
        return;
      }
      toast.success(`Added ${selectedAddIds.length} user(s) to ${activeModule.name}`);
      setAddOpen(false);
      await refreshData();
    } finally {
      setSavingAdd(false);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: string) => {
    if (!activeModule) return;
    setBusyId(userId);
    try {
      const res = await updateModuleUserRoleAction({
        moduleCode: activeModule.code,
        userId,
        roleCode: nextRole,
      });
      if (!res.success) {
        toast.error(res.error || "Could not update role.");
        return;
      }
      toast.success("Module role updated");
      await refreshData();
    } finally {
      setBusyId(null);
    }
  };

  const openProjects = (member: ModuleUserMasterEntry["members"][number]) => {
    setEditProjects(liaisonProjectIds(member.scope));
    setProjectsFor({ id: member.id, name: member.full_name });
  };

  const handleSaveProjects = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectsFor) return;
    setSavingProjects(true);
    try {
      const res = await updateLiaisonUserProjectsAction({ userId: projectsFor.id, projectIds: editProjects });
      if (!res.success) {
        toast.error(res.error || "Could not update projects.");
        return;
      }
      toast.success(`Projects updated for ${projectsFor.name}`);
      setProjectsFor(null);
      await refreshData();
    } finally {
      setSavingProjects(false);
    }
  };

  const handleRemoveUser = async (userId: string, fullName: string) => {
    if (!activeModule) return;
    const ok = await confirmAction({
      title: `Remove ${fullName} from ${activeModule.name}?`,
      description: `They will immediately stop appearing in ${activeModule.name} user dropdowns and lose access to this module.`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    setBusyId(userId);
    try {
      const res = await removeUserFromModuleMasterAction({
        moduleCode: activeModule.code,
        userId,
      });
      if (!res.success) {
        toast.error(res.error || "Could not remove user.");
        return;
      }
      toast.success(`${fullName} removed from ${activeModule.name}`);
      await refreshData();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        title="Module User Master"
        description="Dedicated module-by-module user directory. Only users granted access to a module appear inside that module's operational pickers and workflows."
        icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
        breadcrumbs={[
          { label: "Masters", href: "/masters" },
          { label: "Module User Master" },
        ]}
        actions={
          canManage && activeModule ? (
            <AppButton
              type="button"
              size="md"
              leftIcon={<Plus className="h-4 w-4" aria-hidden />}
              onClick={handleOpenAddModal}
              className="min-h-11 md:min-h-9"
            >
              Add Users to {activeModule.name}
            </AppButton>
          ) : undefined
        }
      />

      {!canManage && (
        <InlineAlert tone="info" title="View-Only Directory">
          Showing authorized members per module. Administrators with User or IAM Manage permissions can add or remove module members.
        </InlineAlert>
      )}

      {/* Module Directory Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Left Module Selector */}
        <aside className="rounded-xl border border-border bg-surface p-2.5">
          <div className="px-2 pb-2 text-[11.5px] font-semibold tracking-[0.04em] text-muted">
            Main Modules ({modules.length})
          </div>
          <div className="space-y-1">
            {modules.map((mod) => {
              const selected = mod.code === activeModule?.code;
              return (
                <AppButton
                  key={mod.code}
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setSelectedCode(mod.code);
                    setDeptFilter("");
                    setSearch("");
                  }}
                  className={cn(
                    "h-auto min-h-11 w-full justify-between px-3 py-2 text-left",
                    selected
                      ? "bg-accent-soft text-accent-soft-text hover:bg-accent-soft"
                      : "text-foreground hover:bg-surface-hover"
                  )}
                >
                  <span className="min-w-0 flex-1 pr-2">
                    <span className="block truncate text-[13px] font-semibold">{mod.name}</span>
                    <span className="block truncate text-[11px] font-normal text-muted">{mod.code}</span>
                  </span>
                  <AppBadge variant={selected ? "accent" : "neutral"} className="shrink-0 tabular-nums">
                    {mod.members.length}
                  </AppBadge>
                </AppButton>
              );
            })}
          </div>
        </aside>

        {/* Right Module Authorized Users Directory */}
        <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-sunken/50 px-4 py-3.5">
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-heading">
                <Users className="h-4 w-4 text-accent-soft-text" aria-hidden />
                {activeModule?.name} Users ({activeModule?.members.length ?? 0})
              </h2>
              <p className="text-[12px] text-muted">{activeModule?.description}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="text"
                aria-label="Filter users in module"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user name, email, department, or role..."
                className="h-11 md:h-[var(--control-h,36px)] w-full rounded-md border border-border bg-surface pl-9 pr-3 text-[16px] md:text-[13px] text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="h-11 md:h-[var(--control-h,36px)] w-full sm:w-48 rounded-md border border-border bg-surface px-2.5 text-[16px] md:text-[13px] text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          {filteredMembers.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title={`No users listed in ${activeModule?.name || "this module"}`}
                description="Grant access to employees using 'Add Users' above so they appear in this module's pickers."
              />
            </div>
          ) : (
            <>
              <div className="hidden md:block">
                <AppTableContainer className="w-full overflow-x-auto">
                  <AppTable>
                    <AppTableHeader>
                      <AppTableRow>
                        <AppTableHead>Employee</AppTableHead>
                        <AppTableHead>Email</AppTableHead>
                        <AppTableHead>Department</AppTableHead>
                        <AppTableHead className="w-52">Module Role</AppTableHead>
                        {hasProjects && <AppTableHead className="w-40">Projects</AppTableHead>}
                        {canManage && <AppTableHead className="w-24 text-right">Remove</AppTableHead>}
                      </AppTableRow>
                    </AppTableHeader>
                    <AppTableBody>
                      {filteredMembers.map((member) => (
                        <AppTableRow key={member.id}>
                          <AppTableCell className="font-medium text-heading">
                            <div>{member.full_name}</div>
                            {member.user_code && (
                              <div className="font-mono text-[11px] text-muted">{member.user_code}</div>
                            )}
                          </AppTableCell>
                          <AppTableCell className="text-[12.5px] text-subtle">{member.email || "—"}</AppTableCell>
                          <AppTableCell className="text-[12.5px] text-subtle">
                            {member.department_name || "—"}
                          </AppTableCell>
                          <AppTableCell>
                            {canManage && activeModule ? (
                              <select
                                aria-label={`Role for ${member.full_name}`}
                                disabled={busyId === member.id}
                                value={member.role_code || "STANDARD"}
                                onChange={(e) => handleRoleChange(member.id, e.target.value)}
                                className="h-[var(--control-h,36px)] w-full rounded-md border border-border bg-surface px-2.5 text-[12.5px] text-foreground focus:border-primary focus:outline-none"
                              >
                                {activeModule.roles.map((r) => (
                                  <option key={r.roleCode} value={r.roleCode}>
                                    {r.name} ({r.roleCode})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <AppBadge variant="neutral">{member.role_code || "STANDARD"}</AppBadge>
                            )}
                          </AppTableCell>
                          {hasProjects && (
                            <AppTableCell>
                              {canManage ? (
                                <AppButton
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  leftIcon={<FolderKanban className="h-3.5 w-3.5" aria-hidden />}
                                  aria-label={`Projects for ${member.full_name}: ${projectsLabel(member.scope)}`}
                                  onClick={() => openProjects(member)}
                                >
                                  {projectsLabel(member.scope)}
                                </AppButton>
                              ) : (
                                <span className="text-[12.5px] text-subtle">{projectsLabel(member.scope)}</span>
                              )}
                            </AppTableCell>
                          )}
                          {canManage && (
                            <AppTableCell className="text-right">
                              <AppButton
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={busyId === member.id}
                                title={`Remove ${member.full_name}`}
                                className="text-danger-text hover:bg-danger-soft"
                                onClick={() => handleRemoveUser(member.id, member.full_name)}
                              >
                                <Trash2 className="h-4 w-4" aria-hidden />
                              </AppButton>
                            </AppTableCell>
                          )}
                        </AppTableRow>
                      ))}
                    </AppTableBody>
                  </AppTable>
                </AppTableContainer>
              </div>

              <div className="divide-y divide-border md:hidden">
                {filteredMembers.map((member) => (
                  <div key={member.id} className="space-y-2 p-3.5 text-[13px]">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-heading">{member.full_name}</div>
                        <div className="text-[12px] text-muted">{member.email || member.department_name || "—"}</div>
                      </div>
                      {canManage && (
                        <AppButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={busyId === member.id}
                          className="min-h-11 min-w-11 text-danger-text"
                          onClick={() => handleRemoveUser(member.id, member.full_name)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </AppButton>
                      )}
                    </div>
                    {canManage && activeModule && (
                      <select
                        aria-label={`Role for ${member.full_name}`}
                        disabled={busyId === member.id}
                        value={member.role_code || "STANDARD"}
                        onChange={(e) => handleRoleChange(member.id, e.target.value)}
                        className={fieldCls}
                      >
                        {activeModule.roles.map((r) => (
                          <option key={r.roleCode} value={r.roleCode}>
                            {r.name} ({r.roleCode})
                          </option>
                        ))}
                      </select>
                    )}
                    {hasProjects &&
                      (canManage ? (
                        <AppButton
                          type="button"
                          variant="outline"
                          leftIcon={<FolderKanban className="h-4 w-4" aria-hidden />}
                          className="min-h-11 w-full"
                          onClick={() => openProjects(member)}
                        >
                          {projectsLabel(member.scope)}
                        </AppButton>
                      ) : (
                        <div className="text-[12px] text-muted">{projectsLabel(member.scope)}</div>
                      ))}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Add Users Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent aria-describedby={undefined} className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add Users to {activeModule?.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddUsers} className="space-y-3.5">
            <div>
              <label htmlFor="mum-role" className="mb-1 block text-[12px] font-medium text-muted">
                Assign Module Role
              </label>
              <select
                id="mum-role"
                value={addRole}
                onChange={(e) => setAddRole(e.target.value)}
                className={fieldCls}
              >
                {(activeModule?.roles || []).map((r) => (
                  <option key={r.roleCode} value={r.roleCode}>
                    {r.name} ({r.roleCode})
                  </option>
                ))}
              </select>
            </div>

            {hasProjects && <LiaisonProjectsField value={addProjects} onChange={setAddProjects} />}

            <div>
              <label htmlFor="mum-search" className="mb-1 block text-[12px] font-medium text-muted">
                Select Active Employees ({selectedAddIds.length} selected)
              </label>
              <input
                id="mum-search"
                type="text"
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder="Search available users..."
                className={fieldCls}
              />
            </div>

            <div className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {availableCandidates.length === 0 ? (
                <div className="p-4 text-center text-[12.5px] text-muted">
                  All active users matching this search already have access to {activeModule?.name}.
                </div>
              ) : (
                availableCandidates.map((cand) => {
                  const checked = selectedAddIds.includes(cand.id);
                  return (
                    <label
                      key={cand.id}
                      className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[13px] hover:bg-surface-hover"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedAddIds((prev) =>
                              e.target.checked ? [...prev, cand.id] : prev.filter((id) => id !== cand.id)
                            )
                          }
                          className="h-4 w-4 accent-primary"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-foreground">{cand.fullName}</span>
                          <span className="block truncate text-[11px] text-muted">{cand.email}</span>
                        </span>
                      </span>
                      <span className="shrink-0 flex items-center gap-1.5">
                        <AppBadge variant={cand.isWorkspaceUser ? "accent" : "warning"}>
                          {cand.isWorkspaceUser ? "Workspace user" : "Directory only"}
                        </AppBadge>
                        {cand.departmentName && (
                          <span className="text-[11px] text-muted hidden sm:inline">{cand.departmentName}</span>
                        )}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <DialogFooter className="gap-2 pt-2">
              <AppButton type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </AppButton>
              <AppButton
                type="submit"
                isLoading={savingAdd}
                disabled={selectedAddIds.length === 0 || (hasProjects && addProjects?.length === 0)}
              >
                Grant Module Access ({selectedAddIds.length})
              </AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Change a Liaison member's projects */}
      <Dialog open={!!projectsFor} onOpenChange={(open) => !open && setProjectsFor(null)}>
        <DialogContent aria-describedby={undefined} className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Liaison projects for {projectsFor?.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveProjects} className="space-y-3.5">
            <LiaisonProjectsField value={editProjects} onChange={setEditProjects} />
            <DialogFooter className="gap-2 pt-2">
              <AppButton type="button" variant="outline" onClick={() => setProjectsFor(null)}>
                Cancel
              </AppButton>
              <AppButton type="submit" isLoading={savingProjects} disabled={editProjects?.length === 0}>
                Save projects
              </AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
