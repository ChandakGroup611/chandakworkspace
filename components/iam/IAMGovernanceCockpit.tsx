"use client";

import React, { useState, useEffect, useMemo } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { AppCard } from "@/components/ui/AppCard";
import { AppTable, AppTableHeader, AppTableRow, AppTableHead, AppTableBody, AppTableCell } from "@/components/ui/AppTable";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import {
  ShieldCheck,
  Search,
  Copy,
  Trash2,
  Power,
  Building,
  ChevronRight,
  Plus,
  Zap,
  Lock,
  Layers,
  Settings,
  ArrowRight,
  Filter,
  Check
} from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { 
  fetchRoles, 
  fetchPermissions, 
  fetchRolePermissions, 
  createRole, 
  syncRolePermissions,
  cloneRole,
  deleteRole,
  updateRole
} from "@/lib/actions/iam";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { AccessRestricted } from "@/components/errors/AccessRestricted";

interface IAMGovernanceCockpitProps {
  initialRoles?: any[];
  initialPermissions?: any[];
  roles?: any[];
  permissions?: any[];
  onRefresh?: () => Promise<void> | void;
}

/** Modules that manage access on their own screens, so IAM controls does not list them. */
const OWN_ACCESS_MODULES = new Set(["DASHBOARDS", "FLEET & VEHICLES", "VEHICLE DESK", "CHANDAK MEET", "DESIGN TRACKING", "ORGANIZATION BUDGET", "CHANDAK AUDIT LENS", "AUDIT LENS"]);

export default function IAMGovernanceCockpit({
  initialRoles = [],
  initialPermissions = [],
  roles = [],
  permissions = []
}: IAMGovernanceCockpitProps) {
  const { isLight } = useTheme();
  const { hasPermission, loading: permsLoading } = usePermissions();

  const resolvedRoles = initialRoles.length > 0 ? initialRoles : roles;
  const resolvedPermissions = initialPermissions.length > 0 ? initialPermissions : permissions;

  // Data States
  const [rolesList, setRolesList] = useState<any[]>(resolvedRoles);
  const [permissionsList, setPermissionsList] = useState<any[]>(resolvedPermissions);
  const [activeRoleID, setActiveRoleID] = useState<string | null>(null);
  const [activeRolePerms, setActiveRolePerms] = useState<string[]>([]);
  
  // Search and View States
  const [searchQuery, setSearchQuery] = useState("");
  const [permSearchQuery, setPermSearchQuery] = useState("");
  const [selectedModule, setSelectedModule] = useState("ALL");
  const [newRoleName, setNewRoleName] = useState("");
  
  const [isLoading, setIsLoading] = useState(true);
  const [isRoleLoading, setIsRoleLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Load initial roles and permissions if not provided
  useEffect(() => {
    async function loadData() {
      try {
        const [r, p] = await Promise.all([fetchRoles(), fetchPermissions()]);
        setRolesList(r);
        setPermissionsList(p);
        if (r.length > 0 && !activeRoleID) {
          setActiveRoleID(r[0].id);
        }
      } catch (err) {
        console.error("Failed to load IAM data:", err);
      } finally {
        setIsLoading(false);
      }
    }
    
    if (resolvedRoles.length === 0 || resolvedPermissions.length === 0) {
      loadData();
    } else {
      if (resolvedRoles.length > 0 && !activeRoleID) {
        setActiveRoleID(resolvedRoles[0].id);
      }
      setIsLoading(false);
    }
  }, [resolvedRoles, resolvedPermissions]);

  // Fetch active role permissions when selection changes
  useEffect(() => {
    if (activeRoleID) {
      async function loadRolePerms() {
        setIsRoleLoading(true);
        try {
          const perms = await fetchRolePermissions(activeRoleID!);
          setActiveRolePerms(perms);
        } catch (err) {
          console.error("Failed to load role permissions:", err);
        } finally {
          setIsRoleLoading(false);
        }
      }
      loadRolePerms();
    } else {
      setActiveRolePerms([]);
    }
  }, [activeRoleID]);

  // Role Filtering logic
  const filteredRoles = useMemo(() => {
    return rolesList.filter((r: any) =>
      r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.code.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [rolesList, searchQuery]);

  const activeRole = useMemo(() => rolesList.find((r: any) => r.id === activeRoleID), [rolesList, activeRoleID]);

  // IAM controls is for Chandak Workspace's own modules (Tasks, Tickets, Requirements,
  // Workspaces, SLA, AMC, Users, Masters, Settings…). Fleet, Design, Chandak Meet and the
  // Executive Dashboards have their own access screens, so their permissions are not listed
  // here. Display only: saving still sends the role's full permission list from the
  // database, so anything a role already has in those modules is kept.
  const workspacePermissions = useMemo(
    () => permissionsList.filter((p: any) => !OWN_ACCESS_MODULES.has(String(p.module || "").trim().toUpperCase())),
    [permissionsList]
  );
  const workspacePermIds = useMemo(() => new Set(workspacePermissions.map((p: any) => p.id)), [workspacePermissions]);

  // Module names are stored in capitals ("CHANDAK MESSENGER"); show them as words, keeping acronyms.
  const moduleLabel = (mod: string) => {
    if (mod === "ALL") return "All modules";
    const ACRONYMS = new Set(["AMC", "IAM", "SLA", "IT", "HR", "ERP", "CRM", "SFDC", "RBAC"]);
    const words = mod.toLowerCase().split(/\s+/).map((w) => (ACRONYMS.has(w.toUpperCase()) ? w.toUpperCase() : w));
    const out = words.join(" ");
    return out.charAt(0).toUpperCase() + out.slice(1);
  };

  // Dynamic Module Tabs list
  const uniqueModules = useMemo(() => {
    const mods = new Set<string>();
    workspacePermissions.forEach((p: any) => {
      if (p.module) mods.add(p.module.toUpperCase());
    });
    return ["ALL", ...Array.from(mods)].sort();
  }, [workspacePermissions]);

  // Tab count stats
  const moduleStats = useMemo(() => {
    const stats: Record<string, { active: number; total: number }> = {
      ALL: { active: activeRolePerms.filter((id) => workspacePermIds.has(id)).length, total: workspacePermissions.length }
    };
    
    workspacePermissions.forEach((p: any) => {
      const mod = p.module ? p.module.toUpperCase() : "GENERAL";
      if (!stats[mod]) {
        stats[mod] = { active: 0, total: 0 };
      }
      stats[mod].total += 1;
      if (activeRolePerms.includes(p.id)) {
        stats[mod].active += 1;
      }
    });
    
    return stats;
  }, [workspacePermissions, workspacePermIds, activeRolePerms]);

  // Filtering Permissions list based on module tab and search term
  const filteredPermissions = useMemo(() => {
    return workspacePermissions.filter((p: any) => {
      const mod = p.module ? p.module.toUpperCase() : "GENERAL";
      const matchesModule = selectedModule === "ALL" || mod === selectedModule.toUpperCase();
      const matchesSearch = p.name.toLowerCase().includes(permSearchQuery.toLowerCase()) ||
                            p.code.toLowerCase().includes(permSearchQuery.toLowerCase()) ||
                            (p.submodule && p.submodule.toLowerCase().includes(permSearchQuery.toLowerCase()));
      return matchesModule && matchesSearch;
    });
  }, [workspacePermissions, selectedModule, permSearchQuery]);

  // Grouping filtered permissions by module dynamically
  const groupedFilteredPermissions = useMemo(() => {
    const groups: Record<string, any[]> = {};
    filteredPermissions.forEach((p: any) => {
      const mod = p.module ? p.module.toUpperCase() : "GENERAL";
      if (!groups[mod]) groups[mod] = [];
      groups[mod].push(p);
    });
    return groups;
  }, [filteredPermissions]);

  // Group the standard permissions by module for the 5-column grid representation
  const gridModules = useMemo(() => {
    const modulesMap = new Map<string, { name: string; module: string; submodule: string; code: string; perms: any[] }>();
    
    workspacePermissions.forEach((p: any) => {
      const modName = p.module ? p.module.toUpperCase() : "GENERAL";
      const codeParts = p.code.split("_");
      const lastPart = codeParts[codeParts.length - 1];
      if (["VIEW", "CREATE", "UPDATE", "DELETE", "MANAGE"].includes(lastPart?.toUpperCase())) {
        codeParts.pop();
      }
      const baseCode = codeParts.join("_");
      const subModName = p.submodule || (baseCode !== modName ? baseCode : "Core");
      const groupKey = `${modName}__${baseCode}`;
      
      if (!modulesMap.has(groupKey)) {
        modulesMap.set(groupKey, { 
          name: `${modName} - ${subModName}`, 
          module: modName,
          submodule: subModName,
          code: baseCode, 
          perms: [] 
        });
      }
      modulesMap.get(groupKey)!.perms.push(p);
    });

    return Array.from(modulesMap.values()).filter(m => {
      const matchesSearch = m.name.toLowerCase().includes(permSearchQuery.toLowerCase()) ||
                            m.perms.some(p => p.name.toLowerCase().includes(permSearchQuery.toLowerCase()) || p.code.toLowerCase().includes(permSearchQuery.toLowerCase()));
      const matchesTab = selectedModule === "ALL" || m.module === selectedModule.toUpperCase();
      return matchesSearch && matchesTab;
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [workspacePermissions, permSearchQuery, selectedModule]);

  const handleTogglePermissionByCode = async (permissionId: string, action: string) => {
    if (!activeRoleID || isRoleLoading || isSaving) return;

    const permission = permissionsList.find((p: any) => p.id === permissionId);
    if (!permission) return;

    const isCurrentlyEnabled = activeRolePerms.includes(permission.id);
    let newPermIds = [...activeRolePerms];

    const modulePerms = permissionsList.filter((p: any) => 
      p.module?.toUpperCase() === permission.module?.toUpperCase() && 
      (p.submodule || 'Core') === (permission.submodule || 'Core')
    );
    const viewPerm = modulePerms.find((p: any) => p.action?.toUpperCase() === "VIEW");
    const createPerm = modulePerms.find((p: any) => p.action?.toUpperCase() === "CREATE");
    const updatePerm = modulePerms.find((p: any) => p.action?.toUpperCase() === "UPDATE");
    const deletePerm = modulePerms.find((p: any) => p.action?.toUpperCase() === "DELETE");
    const managePerm = modulePerms.find((p: any) => p.action?.toUpperCase() === "MANAGE");

    if (!isCurrentlyEnabled) {
      newPermIds.push(permission.id);

      if (["CREATE", "UPDATE", "DELETE", "MANAGE"].includes(action) && viewPerm) {
        if (!newPermIds.includes(viewPerm.id)) newPermIds.push(viewPerm.id);
      }

      if (action === "MANAGE") {
        if (createPerm && !newPermIds.includes(createPerm.id)) newPermIds.push(createPerm.id);
        if (updatePerm && !newPermIds.includes(updatePerm.id)) newPermIds.push(updatePerm.id);
        if (deletePerm && !newPermIds.includes(deletePerm.id)) newPermIds.push(deletePerm.id);
      }
    } else {
      newPermIds = newPermIds.filter(id => id !== permission.id);

      if (action === "VIEW") {
        if (createPerm) newPermIds = newPermIds.filter(id => id !== createPerm.id);
        if (updatePerm) newPermIds = newPermIds.filter(id => id !== updatePerm.id);
        if (deletePerm) newPermIds = newPermIds.filter(id => id !== deletePerm.id);
        if (managePerm) newPermIds = newPermIds.filter(id => id !== managePerm.id);
      }

      if (["CREATE", "UPDATE", "DELETE"].includes(action) && managePerm) {
        newPermIds = newPermIds.filter(id => id !== managePerm.id);
      }
    }

    newPermIds = Array.from(new Set(newPermIds));
    const previousPerms = activeRolePerms;
    setActiveRolePerms(newPermIds);
    
    setIsSaving(true);
    try {
      await syncRolePermissions(activeRoleID, newPermIds);
    } catch (err) {
      console.error("Failed to sync permissions:", err);
      setActiveRolePerms(previousPerms);
    } finally {
      setIsSaving(false);
    }
  };

  // Database Actions
  const handleTogglePermission = async (permissionId: string) => {
    if (!activeRoleID || isRoleLoading || isSaving) return;
    
    const isAdding = !activeRolePerms.includes(permissionId);
    let newPerms: string[];
    if (isAdding) {
      newPerms = [...activeRolePerms, permissionId];
    } else {
      newPerms = activeRolePerms.filter(id => id !== permissionId);
    }
    
    // Optimistic update
    const previousPerms = activeRolePerms;
    setActiveRolePerms(newPerms);
    
    setIsSaving(true);
    try {
      await syncRolePermissions(activeRoleID, newPerms);
    } catch (err) {
      console.error("Failed to sync permissions:", err);
      setActiveRolePerms(previousPerms);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    
    const code = `ROLE_${newRoleName.toUpperCase().replace(/\s+/g, '_')}`;
    setIsLoading(true);
    try {
      const newRole = await createRole({ 
        name: newRoleName, 
        code, 
        description: "Custom organizational role." 
      });
      setRolesList([newRole, ...rolesList]);
      setActiveRoleID(newRole.id);
      setNewRoleName("");
    } catch (err) {
      console.error("Failed to create role:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCloneRole = async (role: any) => {
    setIsLoading(true);
    try {
      const cloned = await cloneRole(
        role.id, 
        `${role.name} (Clone)`, 
        `${role.code}_CLONE_${Date.now()}`
      );
      setRolesList([cloned, ...rolesList]);
      setActiveRoleID(cloned.id);
    } catch (err) {
      console.error("Failed to clone role:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleStatus = async (role: any) => {
    const originalActive = role.is_active;
    setRolesList(rolesList.map(r => r.id === role.id ? { ...r, is_active: !r.is_active } : r));
    
    try {
      await updateRole(role.id, { is_active: !role.is_active });
    } catch (err) {
      console.error("Failed to toggle status:", err);
      setRolesList(rolesList.map(r => r.id === role.id ? { ...r, is_active: originalActive } : r));
    }
  };

  const handleDeleteRole = async (role: any) => {
    if (!(await confirmAction(`Are you sure you want to delete the ${role.name} role?`))) return;
    setIsLoading(true);
    try {
      await deleteRole(role.id);
      const remaining = rolesList.filter(r => r.id !== role.id);
      setRolesList(remaining);
      setActiveRoleID(remaining[0]?.id || null);
    } catch (err) {
      console.error("Failed to delete role:", err);
    } finally {
      setIsLoading(false);
    }
  };

  if (!mounted || permsLoading) {
    return (
      <div className="h-96 flex flex-col items-center justify-center">
        <ChandakLoader
          size="lg"
          title="Verifying Credentials…"
          subtitle="Securing IAM governance gateway"
        />
      </div>
    );
  }

  if (!hasPermission("IAM_VIEW")) {
    return (
      <AccessRestricted
        requiredRole="Super Admin"
        requiredPermission="IAM_VIEW"
        moduleName="IAM Governance"
      />
    );
  }

  if (isLoading && rolesList.length === 0) {
    return (
      <div className="h-96 flex flex-col items-center justify-center">
        <ChandakLoader
          size="lg"
          title="Synchronizing security engine…"
          subtitle="Loading enterprise roles and permission matrix"
        />
      </div>
    );
  }

  return (
    <div className="space-y-8 w-full pb-20 relative">
      {/* Header Section */}
      <div className={cn("flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b pb-6", "border-border")}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-elevated border border-border text-foreground">
            <ShieldCheck className="h-5 w-5 text-foreground" />
          </div>
          <div>
            <h1 className={cn("text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading ", "")}>
              IAM controls
            </h1>
            <p className="text-[13px] text-muted mt-0.5">Create roles and tick what each role can view, create, edit and delete in every module and sub-module.</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <span role="status" className={cn("flex items-center gap-1.5 text-[12.5px] font-medium", isSaving ? "text-warning-text" : "text-success-text")}>
            <span aria-hidden className={cn("h-2 w-2 rounded-full", isSaving ? "bg-warning animate-pulse" : "bg-success")} />
            {isSaving ? "Saving…" : "Saved and synced"}
          </span>
          <AppButton variant="outline" size="sm" className="text-xs font-semibold">
            Audit export
          </AppButton>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Role Directory Pane */}
        <div className="lg:col-span-3 flex flex-col space-y-6 min-w-0">
          <AppCard className={cn("overflow-hidden flex-1 flex flex-col")}>
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-heading">Roles <span className="font-medium text-muted">{rolesList.length}</span></h2>
              </div>

              <div className="relative group">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted group-focus-within:text-accent-soft-text transition-colors" />
                <AppInput 
                  placeholder="Search by role or code…" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={cn("pl-10 h-9 transition-all text-[13px]", "bg-surface border-border focus:border-primary text-foreground placeholder:text-muted")}
                />
              </div>
            </div>

            {hasPermission("IAM_CREATE") && (
              <div className={cn("px-4 pb-3 border-b", "border-border")}>
                <form onSubmit={handleCreateRole} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-muted">New role</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <AppInput 
                      placeholder="New role name…"
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      className={cn("h-9 min-w-0 flex-1 basis-40 text-[13px]", "bg-surface border-border text-foreground focus:border-primary focus:bg-surface")}
                    />
                    <AppButton
                      variant="primary"
                      type="submit"
                      className="h-9 shrink-0 px-3"
                      leftIcon={<Plus className="h-4 w-4" />}
                    >
                      Add
                    </AppButton>
                  </div>
                </form>
              </div>
            )}
            <div className="flex-1 px-2 space-y-0.5 custom-scrollbar pb-3 lg:max-h-[560px] lg:overflow-y-auto">
              {filteredRoles.map((role) => {
                const isSelected = activeRoleID === role.id;
                return (
                  <div 
                    key={role.id}
                    onClick={() => setActiveRoleID(role.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    className={cn("group relative px-3 py-2.5 rounded-lg border transition-colors cursor-pointer",
                      isSelected
                        ? ("bg-accent-soft border-border-active shadow-xs")
                        : ("bg-transparent border-transparent hover:bg-sunken hover:border-border")
                    )}
                  >
                    {isSelected && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 h-8 w-1 bg-primary rounded-r-full" />
                    )}
                    
                    <div className="flex items-start justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={cn("text-sm font-semibold transition-colors", isSelected ? ("text-foreground") : ("text-muted group-hover:text-foreground"))}>
                            {role.name}
                          </span>
                          {role.is_system && <ShieldCheck className="h-3.5 w-3.5 text-warning/80" />}
                          {!role.is_active && (
                            <AppBadge variant="danger" className="text-[0.65rem] py-0 px-1 font-mono bg-danger-soft border-danger-border text-danger-text">Disabled</AppBadge>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono text-subtle tracking-tighter">{role.code}</span>
                          {role.department && (
                            <>
                              <div className={cn("w-1 h-1 rounded-full", "bg-elevated")} />
                              <span className="text-xs text-muted flex items-center gap-1">
                                <Building className="h-2.5 w-2.5" />
                                {role.department.name}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className={cn("p-2 rounded-lg transition-all", isSelected ? ("bg-accent-soft text-accent-soft-text") : ("bg-elevated text-muted group-hover:text-muted"))}>
                        <ChevronRight className={`h-4 w-4 transition-transform ${isSelected ? "rotate-90" : ""}`} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

          </AppCard>
        </div>

        {/* Capability Matrix Pane */}
        <div className="lg:col-span-9 flex flex-col min-w-0">
          <AppCard className={cn("flex-1 overflow-hidden flex flex-col relative")}>
            {isRoleLoading && (
              <div className="absolute inset-0 bg-surface/30-[2px] flex flex-col items-center justify-center space-y-3 z-50">
                <div className="animate-spin h-10 w-10 border-2 border-primary border-t-transparent rounded-full" />
                <span className={cn("text-xs font-semibold animate-pulse", "text-muted")}>
                  Loading Capabilities…
                </span>
              </div>
            )}
            {activeRole ? (
              <>
                {/* Visual Premium Header inside Matrix */}
                <div className={cn("px-5 py-4 border-b", "border-border")}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className={cn("text-lg font-semibold tracking-tight", "text-foreground")}>
                          {activeRole.name}
                        </h3>
                        {activeRole.is_system && (
                          <AppBadge className="bg-warning-soft text-warning-text border-warning-border py-0.5 px-1.5 text-[11px] font-mono">System</AppBadge>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-muted flex items-center gap-1.5 font-mono text-xs">
                          {activeRole.code}
                        </span>
                        <span aria-hidden className="text-muted">·</span>
                        <span className="text-xs text-muted">
                          {(moduleStats["ALL"]?.active ?? 0)} of {(moduleStats["ALL"]?.total ?? 0)} permissions ticked
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {hasPermission("IAM_UPDATE") && (
                        <AppButton
                          onClick={() => handleToggleStatus(activeRole)}
                          variant="outline"
                          className="h-9 px-3 text-[13px] font-medium gap-1.5"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {activeRole.is_active ? "Disable Role" : "Enable Role"}
                        </AppButton>
                      )}
                      
                      {hasPermission("IAM_CREATE") && (
                        <AppButton
                          onClick={() => handleCloneRole(activeRole)}
                          variant="outline"
                          className="h-9 px-3 text-[13px] font-medium gap-1.5"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Clone role
                        </AppButton>
                      )}

                      {!activeRole.is_system && hasPermission("IAM_DELETE") && (
                        <details className="relative">
                          <summary aria-label="More role actions" className="list-none inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-3 text-[13px] font-medium text-foreground hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
                            More <ChevronRight className="h-3.5 w-3.5 rotate-90" aria-hidden />
                          </summary>
                          <div className="absolute right-0 z-20 mt-1 w-44 rounded-md border border-border bg-elevated p-1 shadow-lg">
                            <button
                              type="button"
                              onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); handleDeleteRole(activeRole); }}
                              className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[13px] text-danger-text hover:bg-danger-soft"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden /> Delete role
                            </button>
                          </div>
                        </details>
                      )}
                    </div>
                  </div>
                </div>

                {/* Module list (left on laptops, wrapping chips on phones) + search and matrix (right) */}
                <div className="flex flex-col 2xl:flex-row">
                <nav aria-label="Modules" className={cn("border-b 2xl:border-b-0 2xl:border-r p-3 2xl:w-56 2xl:shrink-0", "border-border")}>
                  <div className="space-y-2">
                    <span className={cn("text-[12px] font-semibold block px-1", "text-muted")}>Modules</span>
                    <div className="flex flex-wrap gap-1.5 2xl:flex-col 2xl:flex-nowrap 2xl:gap-0.5 2xl:max-h-[620px] 2xl:overflow-y-auto custom-scrollbar">
                      {uniqueModules.map((mod) => {
                        const isTabSelected = selectedModule === mod;
                        const stats = moduleStats[mod] || { active: 0, total: 0 };
                        return (
                          <AppButton variant="secondary"
                            key={mod}
                            onClick={() => setSelectedModule(mod)}
                            aria-pressed={isTabSelected}
                            className={cn(
                              "flex items-center justify-between gap-2 px-2.5 py-1 rounded-md text-[13px] transition-colors whitespace-nowrap border 2xl:border-0 cursor-pointer 2xl:w-full 2xl:justify-between",
                              isTabSelected
                                ? "bg-accent-soft border-border-active text-accent-soft-text font-semibold"
                                : "bg-surface border-border text-foreground font-normal hover:bg-surface-hover"
                            )}
                          >
                            <span className="truncate">{moduleLabel(mod)}</span>
                            <span className={cn(
                              "text-[12px] tabular-nums",
                              isTabSelected ? "text-accent-soft-text" : "text-muted"
                            )}>
                              {stats.active}/{stats.total}
                            </span>
                          </AppButton>
                        );
                      })}
                    </div>
                  </div>
                </nav>

                <div className="min-w-0 flex-1 flex flex-col">
                  {/* Matrix Permission Search Input */}
                  <div className={cn("relative p-3 border-b", "border-border")}>
                    <Search className="absolute left-6 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
                    <AppInput
                      placeholder={`Search permissions in ${selectedModule === "ALL" ? "all modules" : moduleLabel(selectedModule)}…`}
                      value={permSearchQuery}
                      onChange={(e) => setPermSearchQuery(e.target.value)}
                      className={cn("pl-10 h-9 text-[13px]", "bg-surface border-border focus:border-primary text-foreground placeholder:text-muted")}
                    />
                  </div>

                {/* Matrix Grid: Responsive 5-column Table */}
                <div className="flex-1 overflow-x-auto p-3 custom-scrollbar lg:max-h-[620px] lg:overflow-y-auto">
                  {gridModules.length > 0 ? (
                    <div className="overflow-x-auto">
                      <AppTable>
                        <AppTableHeader>
                          <AppTableRow>
                            <AppTableHead>Permission</AppTableHead>
                            <AppTableHead className="text-center">View</AppTableHead>
                            <AppTableHead className="text-center">Create</AppTableHead>
                            <AppTableHead className="text-center">Edit</AppTableHead>
                            <AppTableHead className="text-center">Delete</AppTableHead>
                            <AppTableHead className="text-center">Manage</AppTableHead>
                          </AppTableRow>
                        </AppTableHeader>
                        <AppTableBody>
                          {(() => {
                            const groupedByModule = gridModules.reduce((acc, m) => {
                              if (!acc[m.module]) acc[m.module] = [];
                              acc[m.module].push(m);
                              return acc;
                            }, {} as Record<string, typeof gridModules>);

                            return Object.keys(groupedByModule).sort().map(moduleName => (
                              <React.Fragment key={moduleName}>
                                <AppTableRow className={cn("border-y", "bg-accent-soft")}>
                                  <AppTableCell colSpan={6} className="py-2">
                                    <span className="text-[12.5px] font-semibold text-accent-soft-text">
                                      {moduleLabel(moduleName.toUpperCase())}
                                    </span>
                                  </AppTableCell>
                                </AppTableRow>
                                {groupedByModule[moduleName].sort((a, b) => a.submodule.localeCompare(b.submodule)).map((m) => {
                                  const isSuperAdmin = activeRole?.code?.toUpperCase() === "SUPER_ADMIN";


                                  const getPermIdByAction = (action: string) => m.perms.find(p => p.action?.toUpperCase() === action.toUpperCase())?.id;
                                  const isActionChecked = (action: string) => {
                                    const id = getPermIdByAction(action);
                                    return id ? activeRolePerms.includes(id) : false;
                                  };

                                  const actions = ["VIEW", "CREATE", "UPDATE", "DELETE", "MANAGE"];

                                  return (
                                    <AppTableRow 
                                      key={m.name}
                                      className={cn(
                                        "group/row transition-colors hover:bg-surface/[0.01]",
                                        "hover:bg-sunken"
                                      )}
                                    >
                                      <AppTableCell className="pl-6">
                                        <div className="space-y-0.5">
                                          <div className={cn("text-[13px] font-medium transition-colors", "text-foreground group-hover/row:text-accent-soft-text")}>
                                            {m.submodule}
                                          </div>
                                          <div className="text-[11.5px] font-mono text-subtle">
                                            {m.code}_*
                                          </div>
                                        </div>
                                      </AppTableCell>
                                      {actions.map((act) => {
                                        const checked = isActionChecked(act);
                                        const exists = !!getPermIdByAction(act);
                                        return (
                                          <AppTableCell key={act} className="text-center">
                                            {exists ? (
                                              <div className="flex justify-center">
                                                <button
                                                  type="button"
                                                  disabled={isSaving}
                                                  aria-label={`${act.charAt(0) + act.slice(1).toLowerCase()} – ${m.submodule}`}
                                                  aria-pressed={checked}
                                                  title={`${act.charAt(0) + act.slice(1).toLowerCase()} – ${m.submodule}`}
                                                  onClick={() => {
                                                    const permId = getPermIdByAction(act);
                                                    if (permId) {
                                                      handleTogglePermissionByCode(permId, act);
                                                    }
                                                  }}
                                                  className={cn(
                                                    "relative h-5 w-5 rounded-md border flex items-center justify-center transition-all duration-300",
                                                    checked
                                                      ? "bg-success border-success text-white shadow-sm"
                                                      : "bg-surface border-border",
                                                    "cursor-pointer hover:border-primary disabled:opacity-50 disabled:cursor-not-allowed"
                                                  )}
                                                >
                                                  {checked && <span className="text-white text-[12px] font-semibold">✓</span>}
                                                </button>
                                              </div>
                                            ) : (
                                              <span className="text-xs text-subtle font-mono">-</span>
                                            )}
                                          </AppTableCell>
                                        );
                                      })}
                                    </AppTableRow>
                                  );
                                })}
                              </React.Fragment>
                            ));
                          })()}
                        </AppTableBody>
                      </AppTable>
                    </div>
                  ) : (
                    <div className="h-60 flex flex-col items-center justify-center space-y-2 border rounded-lg border-border">
                      <Filter className={cn("h-6 w-6", "text-muted")} />
                      <span className={cn("text-xs font-semibold", "text-muted")}>No matching capabilities found.</span>
                      <span className="text-xs text-muted">Try adjusting your filters or search query.</span>
                    </div>
                  )}
                </div>
                </div>
                </div>
              </>
            ) : (
              <div className={cn("flex-1 flex flex-col items-center justify-center space-y-3", "text-muted")}>
                <Layers className="h-8 w-8 opacity-40 animate-pulse text-accent-soft-text" />
                <span className="text-xs font-semibold">No active selection</span>
                <span className="text-xs text-muted">Select a role from the registry list to begin matrix audits.</span>
              </div>
            )}

            {/* Matrix Footer */}
            <div className={cn("px-5 py-3 border-t text-[12.5px] text-muted", "border-border")}>
              Ticks take effect for everyone with this role straight away, without signing them out. System roles can&apos;t be deleted.
            </div>
          </AppCard>
        </div>
      </div>
    </div>
  );
}


// force reload
