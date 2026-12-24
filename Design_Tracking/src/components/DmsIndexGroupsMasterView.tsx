"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  Copy,
  Layers,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { toast } from "react-toastify";
import {
  cloneIndexGroupAction,
  deleteIndexFieldAction,
  deleteIndexGroupAction,
  fetchIndexGroupsAction,
  saveIndexFieldAction,
  saveIndexGroupAction,
  type DmsIndexFieldDataType,
  type DmsIndexFieldItem,
  type DmsIndexGroupItem,
} from "@/lib/actions/dms-index-groups";
import { AppButton } from "@/components/ui/AppButton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";

const DATA_TYPE_OPTIONS: { value: DmsIndexFieldDataType; label: string }[] = [
  { value: "text", label: "Text (single line)" },
  { value: "textarea", label: "Long text / description" },
  { value: "number", label: "Number / amount" },
  { value: "date", label: "Date" },
  { value: "dropdown", label: "Dropdown list" },
  { value: "boolean", label: "Checkbox (Yes / No)" },
];

const DATA_TYPE_LABEL: Record<DmsIndexFieldDataType, string> = {
  text: "Text",
  textarea: "Long text",
  number: "Number",
  date: "Date",
  dropdown: "Dropdown",
  boolean: "Yes / No",
};

export function DmsIndexGroupsMasterView({ workspaceId }: { workspaceId?: string }) {
  const [groups, setGroups] = useState<DmsIndexGroupItem[]>([]);
  const [departments, setDepartments] = useState<{ id: string; code: string; name: string }[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [userDepartmentId, setUserDepartmentId] = useState<string | null>(null);
  const [userDepartmentName, setUserDepartmentName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [query, setQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  // Group Create / Edit modal state
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<DmsIndexGroupItem | null>(null);
  const [grpName, setGrpName] = useState("");
  const [grpDesc, setGrpDesc] = useState("");
  const [grpCommon, setGrpCommon] = useState(false);
  const [grpDeptIds, setGrpDeptIds] = useState<string[]>([]);
  const [grpActive, setGrpActive] = useState(true);
  const [grpSaving, setGrpSaving] = useState(false);

  // Clone Group modal state
  const [cloneSource, setCloneSource] = useState<DmsIndexGroupItem | null>(null);
  const [cloneName, setCloneName] = useState("");
  const [cloneCommon, setCloneCommon] = useState(false);
  const [cloneDeptIds, setCloneDeptIds] = useState<string[]>([]);
  const [cloning, setCloning] = useState(false);

  // Field Create / Edit modal state
  const [fieldModalOpen, setFieldModalOpen] = useState(false);
  const [editingField, setEditingField] = useState<DmsIndexFieldItem | null>(null);
  const [fldLabel, setFldLabel] = useState("");
  const [fldType, setFldType] = useState<DmsIndexFieldDataType>("text");
  const [fldRequired, setFldRequired] = useState(false);
  const [fldDefault, setFldDefault] = useState("");
  const [fldPlaceholder, setFldPlaceholder] = useState("");
  const [fldOptionsText, setFldOptionsText] = useState("");
  const [fldSortOrder, setFldSortOrder] = useState("1");
  const [fldShowUpload, setFldShowUpload] = useState(true);
  const [fldShowList, setFldShowList] = useState(false);
  const [fldShowDetail, setFldShowDetail] = useState(true);
  const [fldShowSearch, setFldShowSearch] = useState(true);
  const [fldActive, setFldActive] = useState(true);
  const [fldSaving, setFldSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchIndexGroupsAction(workspaceId);
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Could not load DMS index groups.");
      return;
    }
    const nextGroups = res.groups || [];
    setGroups(nextGroups);
    setDepartments(res.departments || []);
    setIsSuperAdmin(Boolean(res.isSuperAdmin));
    setCanManage(Boolean(res.canManage));
    setUserDepartmentId(res.userDepartmentId || null);
    setUserDepartmentName(res.userDepartmentName || null);
    setSelectedGroupId((prev) => {
      if (prev && nextGroups.some((g) => g.id === prev)) return prev;
      return nextGroups[0]?.id || null;
    });
  }, [workspaceId]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups.filter((g) => {
      if (deptFilter !== "ALL") {
        if (deptFilter === "COMMON" && !g.isCommon) return false;
        if (deptFilter !== "COMMON" && !g.departmentIds.includes(deptFilter)) return false;
      }
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.departmentNames.some((n) => n.toLowerCase().includes(q)) ||
        g.fields.some((f) => f.fieldLabel.toLowerCase().includes(q))
      );
    });
  }, [groups, query, deptFilter]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  const canEditGroup = (g: DmsIndexGroupItem) => {
    if (!canManage) return false;
    if (isSuperAdmin) return true;
    return Boolean(userDepartmentId && !g.isCommon && g.departmentIds.includes(userDepartmentId));
  };

  const openCreateGroup = () => {
    setEditingGroup(null);
    setGrpName("");
    setGrpDesc("");
    setGrpCommon(false);
    setGrpDeptIds(userDepartmentId ? [userDepartmentId] : []);
    setGrpActive(true);
    setGroupModalOpen(true);
  };

  const openEditGroup = (g: DmsIndexGroupItem) => {
    setEditingGroup(g);
    setGrpName(g.name);
    setGrpDesc(g.description);
    setGrpCommon(g.isCommon);
    setGrpDeptIds(g.departmentIds);
    setGrpActive(g.isActive);
    setGroupModalOpen(true);
  };

  const handleSaveGroup = async () => {
    setGrpSaving(true);
    const res = await saveIndexGroupAction({
      id: editingGroup?.id || null,
      workspaceId,
      name: grpName,
      description: grpDesc,
      isCommon: isSuperAdmin ? grpCommon : false,
      departmentIds: isSuperAdmin ? grpDeptIds : userDepartmentId ? [userDepartmentId] : [],
      isActive: grpActive,
    });
    setGrpSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not save index group.");
      return;
    }
    toast.success(editingGroup ? "Index group updated." : "Index group created.");
    setGroupModalOpen(false);
    if (res.id) setSelectedGroupId(res.id);
    await load();
  };

  const openCloneGroup = (g: DmsIndexGroupItem) => {
    setCloneSource(g);
    setCloneName(`${g.name} (Copy)`);
    setCloneCommon(false);
    setCloneDeptIds(isSuperAdmin ? g.departmentIds : userDepartmentId ? [userDepartmentId] : []);
  };

  const handleCloneGroup = async () => {
    if (!cloneSource) return;
    setCloning(true);
    const res = await cloneIndexGroupAction({
      sourceGroupId: cloneSource.id,
      newName: cloneName,
      isCommon: isSuperAdmin ? cloneCommon : false,
      departmentIds: isSuperAdmin ? cloneDeptIds : userDepartmentId ? [userDepartmentId] : [],
    });
    setCloning(false);
    if (!res.success) {
      toast.error(res.error || "Could not clone index group.");
      return;
    }
    toast.success(`Cloned "${cloneSource.name}" with ${res.clonedFields || 0} fields.`);
    setCloneSource(null);
    if (res.id) setSelectedGroupId(res.id);
    await load();
  };

  const handleDeleteGroup = async (g: DmsIndexGroupItem) => {
    const ok = await confirmAction({
      title: `Delete index group "${g.name}"?`,
      description:
        "If documents already have values saved for this group, it will be deactivated instead of deleted to preserve historical data.",
      confirmLabel: "Delete group",
      tone: "danger",
    });
    if (!ok) return;
    const res = await deleteIndexGroupAction(g.id);
    if (!res.success) {
      toast.error(res.error || "Could not delete index group.");
      return;
    }
    toast.success(
      res.mode === "deactivated"
        ? `"${g.name}" deactivated (existing document values preserved).`
        : `"${g.name}" deleted.`
    );
    await load();
  };

  const openAddField = () => {
    if (!selectedGroup) return;
    setEditingField(null);
    setFldLabel("");
    setFldType("text");
    setFldRequired(false);
    setFldDefault("");
    setFldPlaceholder("");
    setFldOptionsText("");
    setFldSortOrder(String(selectedGroup.fields.length + 1));
    setFldShowUpload(true);
    setFldShowList(false);
    setFldShowDetail(true);
    setFldShowSearch(true);
    setFldActive(true);
    setFieldModalOpen(true);
  };

  const openEditField = (f: DmsIndexFieldItem) => {
    setEditingField(f);
    setFldLabel(f.fieldLabel);
    setFldType(f.dataType);
    setFldRequired(f.isRequired);
    setFldDefault(f.defaultValue);
    setFldPlaceholder(f.placeholder);
    setFldOptionsText(f.dropdownOptions.join(", "));
    setFldSortOrder(String(f.sortOrder));
    setFldShowUpload(f.showOnUpload);
    setFldShowList(f.showInList);
    setFldShowDetail(f.showInDetail);
    setFldShowSearch(f.showInSearch);
    setFldActive(f.isActive);
    setFieldModalOpen(true);
  };

  const handleSaveField = async () => {
    if (!selectedGroup) return;
    setFldSaving(true);
    const options = fldOptionsText
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await saveIndexFieldAction({
      id: editingField?.id || null,
      fieldGroupId: selectedGroup.id,
      fieldLabel: fldLabel,
      dataType: fldType,
      isRequired: fldRequired,
      defaultValue: fldDefault,
      placeholder: fldPlaceholder,
      dropdownOptions: options,
      sortOrder: Number(fldSortOrder) || 0,
      showOnUpload: fldShowUpload,
      showInList: fldShowList,
      showInDetail: fldShowDetail,
      showInSearch: fldShowSearch,
      isActive: fldActive,
    });
    setFldSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not save field.");
      return;
    }
    toast.success(editingField ? "Field updated." : "Field added.");
    setFieldModalOpen(false);
    await load();
  };

  const handleDeleteField = async (f: DmsIndexFieldItem) => {
    const ok = await confirmAction({
      title: `Delete field "${f.fieldLabel}"?`,
      description:
        f.valueCount && f.valueCount > 0
          ? `This field has values on ${f.valueCount} document(s). It will be deactivated so existing values are kept.`
          : "This field will be removed from the index group.",
      confirmLabel: f.valueCount && f.valueCount > 0 ? "Deactivate field" : "Delete field",
      tone: "danger",
    });
    if (!ok) return;
    const res = await deleteIndexFieldAction(f.id);
    if (!res.success) {
      toast.error(res.error || "Could not delete field.");
      return;
    }
    toast.success(
      res.mode === "deactivated"
        ? `"${f.fieldLabel}" deactivated (saved values kept).`
        : `"${f.fieldLabel}" deleted.`
    );
    await load();
  };

  const toggleDept = (list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, deptId: string) => {
    setList(list.includes(deptId) ? list.filter((id) => id !== deptId) : [...list, deptId]);
  };

  if (error) {
    return (
      <div className="rounded-lg border border-danger-border bg-danger-soft p-6 text-center space-y-2">
        <ShieldAlert className="h-8 w-8 mx-auto text-danger-text" />
        <p className="text-sm font-semibold text-danger-text">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            <span>DMS index groups</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {isSuperAdmin
              ? "Configure department-wise document indexing fields and control where each field appears."
              : userDepartmentName
                ? `Scoped to your department: ${userDepartmentName}.`
                : "Configure document indexing fields for your department."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by department"
              className="h-10 sm:h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
            >
              <option value="ALL">All departments</option>
              <option value="COMMON">Common (all)</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search groups or fields…"
              className="w-full h-10 sm:h-9 rounded-lg border border-border bg-surface pl-8 pr-3 text-xs text-foreground"
            />
          </div>
          {canManage && (
            <AppButton size="sm" onClick={openCreateGroup} leftIcon={<Plus className="h-4 w-4" />}>
              New index group
            </AppButton>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading DMS index groups…" /></div>
      ) : filteredGroups.length === 0 ? (
        <EmptyState
          title="No index groups yet"
          description={
            canManage
              ? "Create your first index group to define custom document upload, list, and detail fields."
              : "No index groups have been configured for your department yet."
          }
          action={
            canManage ? (
              <AppButton size="sm" onClick={openCreateGroup} leftIcon={<Plus className="h-4 w-4" />}>
                New index group
              </AppButton>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left column: Index Groups list */}
          <div className="lg:col-span-4 space-y-2">
            {filteredGroups.map((g) => {
              const active = g.id === selectedGroupId;
              const editable = canEditGroup(g);
              return (
                <div
                  key={g.id}
                  onClick={() => setSelectedGroupId(g.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setSelectedGroupId(g.id); }}
                  className={`p-3.5 rounded-lg border transition-colors cursor-pointer space-y-2 ${
                    active
                      ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                      : "border-border bg-surface hover:bg-sunken/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-foreground truncate">{g.name}</span>
                        {!g.isActive && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-sunken border border-border text-muted-foreground">
                            Inactive
                          </span>
                        )}
                      </div>
                      {g.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{g.description}</p>
                      )}
                    </div>
                    <span className="text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full bg-sunken border border-border shrink-0">
                      {g.fields.length} {g.fields.length === 1 ? "field" : "fields"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {g.isCommon ? (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-info-soft text-info-text border border-info-border font-medium">
                        <Building2 className="h-3 w-3" />
                        Common (all)
                      </span>
                    ) : (
                      g.departmentNames.map((dn) => (
                        <span
                          key={dn}
                          className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-sunken text-foreground border border-border font-medium"
                        >
                          <Building2 className="h-3 w-3 text-muted-foreground" />
                          {dn}
                        </span>
                      ))
                    )}
                  </div>

                  {canManage && (
                    <div
                      className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <AppButton
                        variant="outline"
                        size="sm"
                        onClick={() => openCloneGroup(g)}
                        leftIcon={<Copy className="h-3.5 w-3.5" />}
                      >
                        Clone
                      </AppButton>
                      {editable && (
                        <>
                          <AppButton
                            variant="outline"
                            size="sm"
                            onClick={() => openEditGroup(g)}
                            leftIcon={<Pencil className="h-3.5 w-3.5" />}
                          >
                            Edit
                          </AppButton>
                          <AppButton
                            variant="destructive"
                            size="sm"
                            onClick={() => handleDeleteGroup(g)}
                            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                          >
                            Delete
                          </AppButton>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right column: Selected Index Group fields */}
          <div className="lg:col-span-8">
            {selectedGroup ? (
              <div className="rounded-lg border border-border bg-surface p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{selectedGroup.name}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {selectedGroup.isCommon
                        ? "Applies to all departments"
                        : `Departments: ${selectedGroup.departmentNames.join(", ") || "None"}`}
                    </p>
                  </div>
                  {canEditGroup(selectedGroup) && (
                    <AppButton size="sm" onClick={openAddField} leftIcon={<Plus className="h-4 w-4" />}>
                      Add field
                    </AppButton>
                  )}
                </div>

                {selectedGroup.fields.length === 0 ? (
                  <EmptyState
                    title="No fields in this group"
                    description="Add fields like Document No., Document Date, File No., or Description and choose where each field should appear."
                    action={
                      canEditGroup(selectedGroup) ? (
                        <AppButton size="sm" onClick={openAddField} leftIcon={<Plus className="h-4 w-4" />}>
                          Add field
                        </AppButton>
                      ) : undefined
                    }
                  />
                ) : (
                  <div className="space-y-2.5">
                    {selectedGroup.fields.map((f) => (
                      <div
                        key={f.id}
                        className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          f.isActive ? "border-border bg-surface" : "border-border bg-sunken/60 opacity-70"
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-mono text-muted-foreground tabular-nums">#{f.sortOrder}</span>
                            <span className="text-sm font-semibold text-foreground">{f.fieldLabel}</span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-sunken border border-border font-medium">
                              {DATA_TYPE_LABEL[f.dataType]}
                            </span>
                            {f.isRequired && (
                              <span className="text-[11px] px-2 py-0.5 rounded bg-danger-soft text-danger-text border border-danger-border font-semibold">
                                Mandatory
                              </span>
                            )}
                            {!f.isActive && (
                              <span className="text-[11px] px-2 py-0.5 rounded bg-sunken border border-border text-muted-foreground">
                                Inactive
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-muted-foreground">Shown on:</span>
                            {f.showOnUpload && (
                              <span className="px-2 py-0.5 rounded-full bg-success-soft text-success-text border border-success-border font-medium">
                                Upload
                              </span>
                            )}
                            {f.showInList && (
                              <span className="px-2 py-0.5 rounded-full bg-info-soft text-info-text border border-info-border font-medium">
                                List page
                              </span>
                            )}
                            {f.showInDetail && (
                              <span className="px-2 py-0.5 rounded-full bg-sunken text-foreground border border-border font-medium">
                                Detail view
                              </span>
                            )}
                            {f.showInSearch && (
                              <span className="px-2 py-0.5 rounded-full bg-sunken text-muted-foreground border border-border font-medium">
                                Search
                              </span>
                            )}
                          </div>

                          {f.dataType === "dropdown" && f.dropdownOptions.length > 0 && (
                            <p className="text-[11.5px] text-muted-foreground truncate">
                              Options: {f.dropdownOptions.join(", ")}
                            </p>
                          )}
                        </div>

                        {canEditGroup(selectedGroup) && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <AppButton
                              variant="outline"
                              size="sm"
                              onClick={() => openEditField(f)}
                              leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            >
                              Edit
                            </AppButton>
                            <AppButton
                              variant="destructive"
                              size="sm"
                              onClick={() => handleDeleteField(f)}
                              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                            >
                              {f.valueCount && f.valueCount > 0 ? "Deactivate" : "Delete"}
                            </AppButton>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <EmptyState title="Select an index group" description="Pick an index group on the left to manage its fields." />
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Index Group Dialog */}
      <Dialog open={groupModalOpen} onOpenChange={(o) => { if (!o && !grpSaving) setGroupModalOpen(false); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingGroup ? "Edit index group" : "New index group"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="ig-name" className="text-xs font-medium text-foreground">
                Group name *
              </label>
              <input
                id="ig-name"
                type="text"
                value={grpName}
                onChange={(e) => setGrpName(e.target.value)}
                placeholder="e.g. Audit Dept., Legal Agreements"
                className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="ig-desc" className="text-xs font-medium text-foreground">
                Description
              </label>
              <input
                id="ig-desc"
                type="text"
                value={grpDesc}
                onChange={(e) => setGrpDesc(e.target.value)}
                placeholder="Optional short note"
                className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
              />
            </div>

            {isSuperAdmin ? (
              <div className="space-y-2">
                <span className="text-xs font-medium text-foreground block">Departments</span>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={grpCommon}
                    onChange={(e) => setGrpCommon(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Common (applies to all departments)</span>
                </label>
                {!grpCommon && (
                  <div className="flex flex-wrap gap-2 pt-1 max-h-40 overflow-y-auto">
                    {departments.map((d) => {
                      const checked = grpDeptIds.includes(d.id);
                      return (
                        <label
                          key={d.id}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                            checked
                              ? "border-primary bg-primary/10 text-foreground font-semibold"
                              : "border-border bg-surface text-muted-foreground"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDept(grpDeptIds, setGrpDeptIds, d.id)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>{d.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-sunken px-3 py-2 text-xs text-foreground">
                Department: <strong>{userDepartmentName || "Not assigned"}</strong> (auto-assigned from your user profile)
              </div>
            )}

            {editingGroup && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={grpActive}
                  onChange={(e) => setGrpActive(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <span>Active</span>
              </label>
            )}
          </div>
          <DialogFooter className="mt-4 flex flex-wrap justify-end gap-2">
            <AppButton variant="outline" size="sm" disabled={grpSaving} onClick={() => setGroupModalOpen(false)}>
              Cancel
            </AppButton>
            <AppButton size="sm" disabled={grpSaving} onClick={handleSaveGroup}>
              {grpSaving ? "Saving…" : editingGroup ? "Save changes" : "Create group"}
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clone Index Group Dialog */}
      <Dialog open={!!cloneSource} onOpenChange={(o) => { if (!o && !cloning) setCloneSource(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Clone index group</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Copies <strong>{cloneSource?.name}</strong> and all{" "}
              <strong>{cloneSource?.fields.length || 0}</strong> field definitions (types, mandatory flags, and placement switches).
            </p>
            <div className="space-y-1">
              <label htmlFor="clone-name" className="text-xs font-medium text-foreground">
                New group name *
              </label>
              <input
                id="clone-name"
                type="text"
                value={cloneName}
                onChange={(e) => setCloneName(e.target.value)}
                className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
              />
            </div>

            {isSuperAdmin ? (
              <div className="space-y-2">
                <span className="text-xs font-medium text-foreground block">Target departments</span>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cloneCommon}
                    onChange={(e) => setCloneCommon(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Common (applies to all departments)</span>
                </label>
                {!cloneCommon && (
                  <div className="flex flex-wrap gap-2 pt-1 max-h-40 overflow-y-auto">
                    {departments.map((d) => {
                      const checked = cloneDeptIds.includes(d.id);
                      return (
                        <label
                          key={d.id}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                            checked
                              ? "border-primary bg-primary/10 text-foreground font-semibold"
                              : "border-border bg-surface text-muted-foreground"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDept(cloneDeptIds, setCloneDeptIds, d.id)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>{d.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-sunken px-3 py-2 text-xs text-foreground">
                Cloned into your department: <strong>{userDepartmentName || "Not assigned"}</strong>
              </div>
            )}
          </div>
          <DialogFooter className="mt-4 flex flex-wrap justify-end gap-2">
            <AppButton variant="outline" size="sm" disabled={cloning} onClick={() => setCloneSource(null)}>
              Cancel
            </AppButton>
            <AppButton size="sm" disabled={cloning} onClick={handleCloneGroup}>
              {cloning ? "Cloning…" : "Clone group"}
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Field Dialog */}
      <Dialog open={fieldModalOpen} onOpenChange={(o) => { if (!o && !fldSaving) setFieldModalOpen(false); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingField ? "Edit index field" : "Add index field"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="fld-label" className="text-xs font-medium text-foreground">
                  Field label *
                </label>
                <input
                  id="fld-label"
                  type="text"
                  value={fldLabel}
                  onChange={(e) => setFldLabel(e.target.value)}
                  placeholder="e.g. File No., Document Date"
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="fld-type" className="text-xs font-medium text-foreground">
                  Field type *
                </label>
                <select
                  id="fld-type"
                  value={fldType}
                  onChange={(e) => setFldType(e.target.value as DmsIndexFieldDataType)}
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                >
                  {DATA_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {fldType === "dropdown" && (
              <div className="space-y-1">
                <label htmlFor="fld-opts" className="text-xs font-medium text-foreground">
                  Dropdown options (comma or newline separated) *
                </label>
                <textarea
                  id="fld-opts"
                  rows={2}
                  value={fldOptionsText}
                  onChange={(e) => setFldOptionsText(e.target.value)}
                  placeholder="Agreement, NOC, Invoice, Letter"
                  className="w-full rounded-lg border border-border bg-surface p-2.5 text-sm text-foreground"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="fld-default" className="text-xs font-medium text-foreground">
                  Default value
                </label>
                <input
                  id="fld-default"
                  type="text"
                  value={fldDefault}
                  onChange={(e) => setFldDefault(e.target.value)}
                  placeholder="Optional"
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="fld-ph" className="text-xs font-medium text-foreground">
                  Placeholder
                </label>
                <input
                  id="fld-ph"
                  type="text"
                  value={fldPlaceholder}
                  onChange={(e) => setFldPlaceholder(e.target.value)}
                  placeholder="Optional hint"
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="fld-sort" className="text-xs font-medium text-foreground">
                  Display order
                </label>
                <input
                  id="fld-sort"
                  type="number"
                  min={0}
                  value={fldSortOrder}
                  onChange={(e) => setFldSortOrder(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={fldRequired}
                  onChange={(e) => setFldRequired(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <span>Mandatory field</span>
              </label>
              {editingField && (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fldActive}
                    onChange={(e) => setFldActive(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Active</span>
                </label>
              )}
            </div>

            <div className="rounded-lg border border-border bg-sunken/50 p-3 space-y-2">
              <span className="text-xs font-semibold text-foreground block">Where to show this field</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fldShowUpload}
                    onChange={(e) => setFldShowUpload(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>At document upload</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fldShowList}
                    onChange={(e) => setFldShowList(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Folder list page (column)</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fldShowDetail}
                    onChange={(e) => setFldShowDetail(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Document detail view</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fldShowSearch}
                    onChange={(e) => setFldShowSearch(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Search & filter</span>
                </label>
              </div>
            </div>
          </div>
          <DialogFooter className="mt-4 flex flex-wrap justify-end gap-2">
            <AppButton variant="outline" size="sm" disabled={fldSaving} onClick={() => setFieldModalOpen(false)}>
              Cancel
            </AppButton>
            <AppButton size="sm" disabled={fldSaving} onClick={handleSaveField}>
              {fldSaving ? "Saving…" : editingField ? "Save field" : "Add field"}
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

