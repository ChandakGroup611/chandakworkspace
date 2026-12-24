"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useState } from "react";
import { Building2, Check, Edit2, Plus, Search, Trash2, Users, X } from "lucide-react";
import { toast } from "react-toastify";
import {
  assignDesignUserDepartmentAction,
  deleteDesignDepartmentAction,
  fetchDesignDepartmentsAction,
  fetchDesignModuleUsersAction,
  saveDesignDepartmentAction,
  type DesignDepartmentMasterRow,
} from "@/lib/actions/design-masters";
import type { DesignScopedUserRow } from "@/lib/dmac/design-users-internal";
import { confirmAction } from "@/components/ui/feedback/confirm";

const inputCls =
  "w-full text-xs rounded-lg bg-surface border border-border px-2.5 py-2 text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary";

/** Dedicated Design & Tracking Operational Department Master and module-scoped user assignment panel. */
export function DesignDepartmentAndUsersMasterView() {
  const [departments, setDepartments] = useState<DesignDepartmentMasterRow[]>([]);
  const [users, setUsers] = useState<DesignScopedUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [userQuery, setUserQuery] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState(10);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [dRes, uRes] = await Promise.all([
      fetchDesignDepartmentsAction(true),
      fetchDesignModuleUsersAction(),
    ]);
    setLoading(false);
    if (!dRes.success) {
      toast.error(dRes.error || "Could not load Design departments.");
    } else {
      setDepartments(dRes.departments || []);
    }
    if (uRes.success) {
      setUsers(uRes.users || []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setCode("");
    setName("");
    setDescription("");
    setSortOrder(10);
    setIsActive(true);
  };

  const handleSaveDept = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) {
      toast.error("Department name is required.");
      return;
    }
    setSaving(true);
    const res = await saveDesignDepartmentAction({
      id: editingId || undefined,
      code: code.trim() || name.trim(),
      name: name.trim(),
      description: description.trim() || null,
      sortOrder,
      isActive,
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not save department.");
      return;
    }
    toast.success(editingId ? "Department updated." : "Department created.");
    resetForm();
    load();
  };

  const handleDeleteDept = async (d: DesignDepartmentMasterRow) => {
    const ok = await confirmAction({
      title: `Remove "${d.name}"?`,
      description: "Deactivates this Design department across future assignments while preserving history.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    const res = await deleteDesignDepartmentAction(d.id);
    if (!res.success) {
      toast.error(res.error || "Could not remove department.");
      return;
    }
    toast.success("Department removed.");
    load();
  };

  const handleAssignUserDept = async (userId: string, nextDeptId: string) => {
    setSavingUserId(userId);
    const res = await assignDesignUserDepartmentAction(userId, nextDeptId || null);
    setSavingUserId(null);
    if (!res.success) {
      toast.error(res.error || "Could not update user's Design department.");
      return;
    }
    toast.success("User Design department updated.");
    load();
  };

  const filteredDepts = departments.filter((d) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q);
  });

  const filteredUsers = users.filter((u) => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.designDepartmentName || "").toLowerCase().includes(q)
    );
  });

  const activeDepts = departments.filter((d) => d.isActive);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" />
            <span>Design &amp; Tracking Department Master</span>
          </h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            Dedicated operational departments for Design Tracking, DMS permissions, and document type filtering.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter departments…"
            className="w-full text-xs rounded-lg bg-surface border border-border pl-8 pr-3 py-1.5 text-foreground"
          />
        </div>
      </div>

      {/* Add / Edit Form */}
      <form
        onSubmit={handleSaveDept}
        className="p-3.5 rounded-lg border border-border bg-surface-elevated/40 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="text-xs font-semibold text-muted-foreground block mb-1">Code *</label>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
            placeholder="ARCHITECTURE"
            className={`${inputCls} font-mono`}
          />
        </div>
        <div className="lg:col-span-2">
          <label className="text-xs font-semibold text-muted-foreground block mb-1">Department Name *</label>
          <input
            value={name}
            onChange={(e) => {
              const v = e.target.value;
              setName(v);
              if (!editingId && !code) {
                setCode(v.toUpperCase().replace(/[^A-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32));
              }
            }}
            placeholder="Architecture"
            className={inputCls}
            required
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-muted-foreground block mb-1">Description</label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional scope"
            className={inputCls}
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-muted-foreground block mb-1">Order &amp; Status</label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(Number(e.target.value) || 10)}
              className={`${inputCls} w-16`}
            />
            <label className="inline-flex items-center gap-1 text-xs cursor-pointer">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              <span>Active</span>
            </label>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 h-9 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {editingId ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{saving ? "Saving…" : editingId ? "Update" : "Add Dept"}</span>
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="h-9 px-2.5 rounded-lg border border-border bg-surface text-xs"
              aria-label="Cancel edit"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </form>

      {/* Department Grid */}
      {loading ? (
        <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading Design departments…" /></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredDepts.map((d) => (
            <div
              key={d.id}
              className="p-3 rounded-lg border border-border bg-surface flex items-start justify-between gap-2"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent-soft text-accent-soft-text border border-border">
                    {d.code}
                  </span>
                  {!d.isActive && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-sunken text-muted-foreground">
                      Inactive
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-foreground truncate">{d.name}</div>
                {d.description && (
                  <p className="text-xs text-muted-foreground line-clamp-1">{d.description}</p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(d.id);
                    setCode(d.code);
                    setName(d.name);
                    setDescription(d.description || "");
                    setSortOrder(d.sortOrder);
                    setIsActive(d.isActive);
                  }}
                  aria-label={`Edit ${d.name}`}
                  className="p-1.5 rounded-md hover:bg-sunken text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteDept(d)}
                  aria-label={`Remove ${d.name}`}
                  className="p-1.5 rounded-md hover:bg-danger-soft text-muted-foreground hover:text-danger-text cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Design-Module Scoped Users -> Department Mapping */}
      <div className="pt-4 border-t border-border space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <span>Design Module Users &amp; Department Assignment ({users.length})</span>
            </h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              Only active users granted Design &amp; Tracking access are listed here. Their assigned department filters DMS document types.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Search design users…"
              className="w-full text-xs rounded-lg bg-surface border border-border pl-8 pr-3 py-1.5 text-foreground"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-xs text-left">
            <thead className="bg-sunken/60 border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-semibold">User</th>
                <th className="px-3 py-2 font-semibold">Role</th>
                <th className="px-3 py-2 font-semibold">Assigned design department</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredUsers.map((u) => (
                <tr key={u.id} className="hover:bg-sunken/30">
                  <td className="px-3 py-2">
                    <div className="font-semibold text-foreground">{u.fullName}</div>
                    <div className="text-xs text-muted-foreground">{u.email}</div>
                  </td>
                  <td className="px-3 py-2">
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-sunken text-foreground border border-border">
                      {u.roleCode}
                    </span>
                  </td>
                  <td className="px-3 py-2 min-w-[220px]">
                    <select
                      aria-label={`Design department for ${u.fullName}`}
                      value={u.designDepartmentId || ""}
                      disabled={savingUserId === u.id}
                      onChange={(e) => handleAssignUserDept(u.id, e.target.value)}
                      className="w-full text-xs rounded-md border border-border bg-surface px-2.5 py-1.5 text-foreground"
                    >
                      <option value="">Unassigned (common doc types only)</option>
                      {activeDepts.map((dd) => (
                        <option key={dd.id} value={dd.id}>
                          {dd.name} ({dd.code})
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">
                    No matching design module users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
