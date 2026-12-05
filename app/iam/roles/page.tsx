"use client";

import React, { useState, useEffect, useMemo } from "react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppBadge } from "@/components/ui/AppBadge";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Shield, Plus, Save, Trash2, Copy, AlertCircle, Loader2 } from "lucide-react";
import { fetchRoles, fetchPermissions, fetchRolePermissions, createRole, updateRole, syncRolePermissions, deleteRole, fetchDepartments } from "@/lib/actions/iam";
import { toast } from "react-toastify";
import ChandakLoader from "@/components/ui/ChandakLoader";

const OWN_ACCESS_MODULES = new Set([
  "DASHBOARDS",
  "FLEET & VEHICLES",
  "VEHICLE DESK",
  "CHANDAK MEET",
  "DESIGN TRACKING",
  "ORGANIZATION BUDGET",
  "CHANDAK AUDIT LENS",
  "AUDIT LENS",
  "AMC",
  "CHANDAK MESSENGER",
]);

export default function IAMRoleBuilder() {
  const [roles, setRoles] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [selectedRole, setSelectedRole] = useState<any>(null);
  const [selectedRolePerms, setSelectedRolePerms] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  
  const [isCreating, setIsCreating] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({ name: "", code: "", description: "", department_id: "" });

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    setLoading(true);
    try {
      const [rData, pData, dData] = await Promise.all([
        fetchRoles(),
        fetchPermissions(),
        fetchDepartments()
      ]);
      setRoles(rData);
      setPermissions(pData);
      setDepartments(dData);
      if (rData.length > 0) {
        handleSelectRole(rData[0]);
      }
    } catch (err) {
      toast.error("Failed to load IAM data");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectRole = async (role: any) => {
    setSelectedRole(role);
    setIsCreating(false);
    try {
      const perms = await fetchRolePermissions(role.id);
      setSelectedRolePerms(perms);
    } catch (err) {
      toast.error("Failed to load permissions for role");
    }
  };

  const handleCreateRole = async () => {
    if (!newRoleForm.name || !newRoleForm.code) {
      toast.error("Name and code are required");
      return;
    }
    setSaving(true);
    try {
      const payload: any = { ...newRoleForm };
      if (!payload.department_id) delete payload.department_id;
      
      const role = await createRole(payload);
      toast.success("Role created successfully");
      const rData = await fetchRoles();
      setRoles(rData);
      handleSelectRole(role);
      setNewRoleForm({ name: "", code: "", description: "", department_id: "" });
    } catch (err: any) {
      toast.error(err.message || "Failed to create role");
    } finally {
      setSaving(false);
    }
  };

  const handleSavePermissions = async () => {
    if (!selectedRole) return;
    setSaving(true);
    try {
      await syncRolePermissions(selectedRole.id, selectedRolePerms);
      toast.success("Permissions updated successfully");
    } catch (err: any) {
      toast.error(err.message || "Failed to save permissions");
    } finally {
      setSaving(false);
    }
  };

  const togglePermission = (permId: string, modulePerms?: any[]) => {
    setSelectedRolePerms((prev) => {
      const target = permissions.find((p) => p.id === permId);
      const isChecked = prev.includes(permId);
      const groupList =
        modulePerms ||
        permissions.filter((p) => (p.module || "General") === (target?.module || "General"));
      const viewPerms = groupList.filter((p) => String(p.code || "").endsWith("_VIEW"));
      const isViewPerm = String(target?.code || "").endsWith("_VIEW");

      if (isChecked) {
        // Rule 2: Turning View OFF automatically clears dependent actions in that sub-group
        if (isViewPerm) {
          const remainingViews = viewPerms.filter((v) => v.id !== permId && prev.includes(v.id));
          if (remainingViews.length === 0) {
            const groupIds = new Set(groupList.map((p) => p.id));
            return prev.filter((id) => !groupIds.has(id));
          }
        }
        return prev.filter((id) => id !== permId);
      }

      // Turning ON a dependent action requires at least one _VIEW permission in the group
      if (!isViewPerm && viewPerms.length > 0 && !viewPerms.some((v) => prev.includes(v.id))) {
        toast.info("Enable View permission first before granting Create/Edit/Delete.");
        return prev;
      }
      return [...prev, permId];
    });
  };
  
  const toggleModulePermissions = (moduleId: string, modulePermIds: string[]) => {
    const allSelected = modulePermIds.every(id => selectedRolePerms.includes(id));
    if (allSelected) {
      setSelectedRolePerms(prev => prev.filter(p => !modulePermIds.includes(p)));
    } else {
      setSelectedRolePerms(prev => Array.from(new Set([...prev, ...modulePermIds])));
    }
  };

  const groupedPermissions = useMemo(() => {
    const groups: Record<string, any[]> = {};
    permissions.forEach(p => {
      // Fleet, Design, Chandak Meet and Executive Dashboards manage access on their own screens;
      // not listed here (display only: saving keeps whatever the role already has in them)
      if (OWN_ACCESS_MODULES.has(String(p.module || "").trim().toUpperCase())) return;
      const mod = p.module || "General";
      if (!groups[mod]) groups[mod] = [];
      groups[mod].push(p);
    });
    return groups;
  }, [permissions]);

  if (loading) {
    return (
      <div className="h-[80vh] flex items-center justify-center">
        <ChandakLoader
          size="lg"
          title="Loading IAM role architecture…"
          subtitle="Fetching security matrices & permission models"
        />
      </div>
    );
  }

  return (
    <PageContainer strict={true}>
      <PageHeader
        title="IAM role builder"
        badge={<AppBadge variant="info">Security & governance</AppBadge>}
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 mt-6 lg:h-[calc(100vh-200px)]">
        {/* Left Sidebar: Roles List */}
        <div className="lg:col-span-1 border border-border bg-surface rounded-lg flex flex-col overflow-hidden shadow-sm">
          <div className="p-4 border-b border-border bg-surface dark:bg-surface/[0.02] flex items-center justify-between shrink-0">
            <h3 className="font-semibold text-sm">Roles</h3>
            <AppButton aria-label="Add" size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => { setIsCreating(true); setSelectedRole(null); }}>
              <Plus className="w-4 h-4" />
            </AppButton>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {roles.map(r => (
              <div 
                key={r.id}
                onClick={() => handleSelectRole(r)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                  selectedRole?.id === r.id && !isCreating 
                    ? "border-primary bg-accent-soft dark:bg-accent-soft shadow-sm" 
                    : "border-transparent hover:bg-surface dark:hover:bg-surface/5"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-sm font-semibold ${selectedRole?.id === r.id && !isCreating ? "text-accent-soft-text" : "text-foreground"}`}>
                    {r.name}
                  </span>
                  {r.is_system && <AppBadge variant="warning" className="text-[11px] px-1.5 py-0">SYS</AppBadge>}
                </div>
                <div className="text-[11px] text-muted font-mono mt-1">{r.code}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Area: Role Editor */}
        <div className="lg:col-span-3 border border-border bg-surface rounded-lg flex flex-col overflow-hidden shadow-sm relative">
          {isCreating ? (
            <div className="p-8 max-w-lg mx-auto w-full">
              <h2 className="text-xl font-semibold mb-6 flex items-center gap-2">
                <Shield className="w-6 h-6 text-accent-soft-text" />
                Create new role
              </h2>
              <div className="space-y-4">
                <div>
                  <label className="text-sm font-semibold text-muted">Role name</label>
                  <AppInput value={newRoleForm.name} onChange={e => setNewRoleForm({...newRoleForm, name: e.target.value})} placeholder="e.g. Regional manager" className="mt-1" />
                </div>
                <div>
                  <label className="text-sm font-semibold text-muted">Role code</label>
                  <AppInput value={newRoleForm.code} onChange={e => setNewRoleForm({...newRoleForm, code: e.target.value.toUpperCase().replace(/\s+/g, '_')})} placeholder="e.g. REGIONAL_MANAGER" className="mt-1 font-mono uppercase" />
                </div>
                <div>
                  <label className="text-sm font-semibold text-muted">Department (Optional)</label>
                  <select 
                    className="w-full mt-1 p-2 border border-border rounded-md bg-transparent text-sm focus:ring-ring"
                    value={newRoleForm.department_id}
                    onChange={e => setNewRoleForm({...newRoleForm, department_id: e.target.value})}
                  >
                    <option value="">Any department</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-sm font-semibold text-muted">Description</label>
                  <textarea 
                    className="w-full mt-1 p-3 border border-border rounded-md bg-transparent text-sm min-h-[100px] focus:ring-ring focus:border-primary outline-none transition-colors"
                    value={newRoleForm.description}
                    onChange={e => setNewRoleForm({...newRoleForm, description: e.target.value})}
                    placeholder="Describe the responsibilities of this role…"
                  />
                </div>
                <div className="pt-4 flex gap-3">
                  <AppButton variant="primary" onClick={handleCreateRole} disabled={saving} leftIcon={saving ? <Loader2 className="w-4 h-4 animate-spin"/> : <Plus className="w-4 h-4" />}>
                    {saving ? "Creating..." : "Create Role"}
                  </AppButton>
                  <AppButton variant="outline" onClick={() => roles.length > 0 && handleSelectRole(roles[0])}>Cancel</AppButton>
                </div>
              </div>
            </div>
          ) : selectedRole ? (
            <>
              <div className="p-6 border-b border-border bg-surface dark:bg-surface/[0.02] flex items-center justify-between shrink-0">
                <div>
                  <div className="flex items-center gap-3">
                    <h2 className="text-xl font-semibold">{selectedRole.name}</h2>
                    {selectedRole.is_system && <AppBadge variant="warning">System role</AppBadge>}
                  </div>
                  <p className="text-xs text-muted font-mono mt-1">{selectedRole.code} • {selectedRole.department?.name || 'Global Scope'}</p>
                  {selectedRole.description && <p className="text-sm text-subtle dark:text-muted mt-2">{selectedRole.description}</p>}
                </div>
                <div className="flex items-center gap-3">
                  <AppButton variant="primary" onClick={handleSavePermissions} disabled={saving} leftIcon={saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}>
                    Save permissions
                  </AppButton>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6 bg-surface/50 dark:bg-transparent">
                <div className="grid gap-6">
                  {Object.entries(groupedPermissions).map(([module, perms]) => {
                    const modulePermIds = perms.map(p => p.id);
                    const allSelected = modulePermIds.every(id => selectedRolePerms.includes(id));
                    const someSelected = modulePermIds.some(id => selectedRolePerms.includes(id));
                    
                    return (
                      <AppCard key={module} className="overflow-hidden">
                        <div className="p-4 border-b border-border bg-surface/80 dark:bg-surface/[0.02] flex items-center justify-between cursor-pointer" onClick={() => toggleModulePermissions(module, modulePermIds)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}>
                          <div className="flex items-center gap-3">
                            <input 
                              type="checkbox" 
                              checked={allSelected} 
                              ref={input => { if (input) input.indeterminate = someSelected && !allSelected; }}
                              readOnly 
                              className="w-4 h-4 text-accent-soft-text border-border rounded focus:ring-ring"
                            />
                            <h3 className="font-semibold text-sm tracking-wide text-subtle dark:text-muted">{module}</h3>
                          </div>
                          <span className="text-xs font-medium text-muted bg-surface px-2 py-0.5 rounded shadow-sm border border-border">
                            {perms.filter(p => selectedRolePerms.includes(p.id)).length} / {perms.length}
                          </span>
                        </div>
                        <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                          {perms.map(p => {
                            const isChecked = selectedRolePerms.includes(p.id);
                            const isViewPerm = String(p.code || "").endsWith("_VIEW");
                            const viewIdsInGroup = perms.filter((x) => String(x.code || "").endsWith("_VIEW")).map((x) => x.id);
                            const hasAnyViewInGroup = viewIdsInGroup.length === 0 || viewIdsInGroup.some((vid) => selectedRolePerms.includes(vid));
                            const disabledByView = !isViewPerm && !hasAnyViewInGroup;
                            return (
                              <div 
                                key={p.id} 
                                onClick={() => !disabledByView && togglePermission(p.id, perms)} role="button" tabIndex={disabledByView ? -1 : 0} onKeyDown={(e) => { if (!disabledByView && e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                                className={`flex items-start gap-3 p-3 rounded-lg border transition-all ${
                                  disabledByView
                                    ? "opacity-45 cursor-not-allowed bg-sunken border-border"
                                    : isChecked 
                                    ? "cursor-pointer bg-accent-soft border-border-active dark:bg-accent-soft dark:border-border-active" 
                                    : "cursor-pointer bg-surface border-border dark:border-border hover:border-border-active"
                                }`}
                              >
                                <input 
                                  type="checkbox" 
                                  checked={isChecked} 
                                  disabled={disabledByView}
                                  readOnly 
                                  className="mt-1 shrink-0 w-4 h-4 text-accent-soft-text border-border rounded focus:ring-ring"
                                />
                                <div>
                                  <div className={`text-sm font-semibold ${isChecked ? "text-accent-soft-text dark:text-theme-icon-secondary" : "text-foreground dark:text-muted"}`}>
                                    {p.name}
                                  </div>
                                  <div className="text-[11px] text-muted font-mono mt-0.5">{p.code}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </AppCard>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted">
              Select a role to configure permissions
            </div>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
