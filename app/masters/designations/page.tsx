"use client";
import { useFlashHighlight } from "@/components/ui/record";
import { Eye as RecordEyeIcon, Pencil as RecordPencilIcon } from "lucide-react";
import { toast } from 'react-toastify';

import React, { useState, useEffect } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppCard, AppCardHeader, AppCardTitle, AppCardContent } from "@/components/ui/AppCard";
import { saveMasterEntity, deleteMasterEntity } from "@/lib/actions/masters";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppTableContainer, AppTable, AppTableHeader, AppTableBody, AppTableRow, AppTableHead, AppTableCell } from "@/components/ui/AppTable";
import { createClient } from "@/utils/supabase/client";
import { Briefcase, Search, Plus, Edit, Trash2, X, RefreshCw } from "lucide-react";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { EmptyState } from "@/components/ui/feedback/States";

export default function DesignationsMasterPage() {
  const supabase = createClient();
  const [designations, setDesignations] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  
  const [showModal, setShowModal] = useState(false);
  // Record standard: View opens this same form read-only; Edit switches it on.
  const [viewOnly, setViewOnly] = useState(false);
  const [highlightId, flashHighlight] = useFlashHighlight();
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form State
  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formDeptId, setFormDeptId] = useState("");
  const [formIsActive, setFormIsActive] = useState(true);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch designations with their department names
      const { data: desigData, error: desigError } = await supabase
        .from("designations")
        .select("*, departments(name)")
        .eq("is_deleted", false)
        .order("name");
      if (desigError) throw desigError;
      
      const { data: deptData, error: deptError } = await supabase
        .from("departments")
        .select("id, name")
        .eq("is_deleted", false)
        .eq("is_active", true)
        .order("name");
      if (deptError) throw deptError;

      setDesignations(desigData || []);
      setDepartments(deptData || []);
    } catch (e: any) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setEditId(null);
    setFormName("");
    setFormCode("");
    setFormDesc("");
    setFormDeptId(departments[0]?.id || "");
    setFormIsActive(true);
    setErrorMsg(null);
  };

  const handleOpenCreate = () => {
    setViewOnly(false);
    resetForm();
    setShowModal(true);
  };

  const handleOpenView = (rec: any) => {
    handleOpenEdit(rec);
    setViewOnly(true);
  };

  const handleOpenEdit = (desig: any) => {
    setViewOnly(false);
    resetForm();
    setEditId(desig.id);
    setFormName(desig.name || "");
    setFormCode(desig.code || "");
    setFormDesc(desig.description || "");
    setFormDeptId(desig.department_id || "");
    setFormIsActive(desig.is_active !== false);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formCode.trim()) {
      setErrorMsg("Name and Code are required");
      return;
    }
    if (!formDeptId) {
      setErrorMsg("Department is required.");
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        name: formName.trim(),
        code: formCode.trim().toUpperCase(),
        description: formDesc.trim(),
        department_id: formDeptId,
        is_active: formIsActive
      };

      let res;
      if (editId) {
        res = await saveMasterEntity("designations", payload, editId);
      } else {
        res = await saveMasterEntity("designations", payload);
      }
      if (!res.success) throw new Error(res.error);

      toast.success(editId ? "Designation updated." : "Designation created.");
      if (editId) flashHighlight(editId);
      setShowModal(false);
      fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to save designation.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction("Are you sure you want to delete this designation?"))) return;
    try {
      const res = await deleteMasterEntity("designations", id);
      if (!res.success) throw new Error(res.error);
      fetchData();
    } catch (e: any) {
      toast.error("Error deleting designation: " + e.message);
    }
  };

  const filtered = designations.filter(d => 
    d.name?.toLowerCase().includes(searchQuery.toLowerCase()) || 
    d.code?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    d.departments?.name?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <PageContainer>
      <div className="flex flex-col h-full gap-6 px-4 md:px-8 py-6">
        <PageHeader 
          title="Designations" 
          icon={<Briefcase className="h-6 w-6 text-accent-soft-text" />}
        />

        <AppCard className="flex-1 flex flex-col overflow-hidden">
          <AppCardHeader className="flex flex-col sm:flex-row items-center justify-between gap-4 py-4 shrink-0">
            <AppCardTitle className="text-lg">Designation directory</AppCardTitle>
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
                <AppInput 
                  placeholder="Search designations…" 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-10 w-full"
                />
              </div>
              <AppButton aria-label="Refresh" variant="outline" size="sm" onClick={fetchData} className="h-10 px-3 hidden sm:flex">
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </AppButton>
              <AppButton size="sm" className="h-10 shrink-0 shadow-md shadow-theme-btn-primary/20" onClick={handleOpenCreate}>
                <Plus className="h-4 w-4 mr-2" />
                Add designation
              </AppButton>
            </div>
          </AppCardHeader>
          <AppCardContent className="flex-1 overflow-hidden p-0 relative">
            <AppTableContainer>
              <AppTable cardsOnPhone>
                <AppTableHeader>
                  <AppTableRow>
                    <AppTableHead>Code</AppTableHead>
                    <AppTableHead>Designation name</AppTableHead>
                    <AppTableHead>Department</AppTableHead>
                    <AppTableHead>Status</AppTableHead>
                    <AppTableHead className="w-[100px] text-right">Actions</AppTableHead>
                  </AppTableRow>
                </AppTableHeader>
                <AppTableBody>
                  {loading ? (
                    <AppTableRow>
                      <AppTableCell colSpan={5} className="h-40 text-center text-muted">
                        Loading designations…
                      </AppTableCell>
                    </AppTableRow>
                  ) : filtered.length === 0 ? (
                    <AppTableRow>
                      <AppTableCell colSpan={5} className="p-0">
                        <EmptyState compact kind="no-results" title="No designations found" />
                      </AppTableCell>
                    </AppTableRow>
                  ) : (
                    filtered.map(d => (
                      <AppTableRow key={d.id} className="hover:bg-accent-soft group" data-record-id={d.id} data-highlight={highlightId === d.id || undefined} onClick={() => handleOpenView(d)}>
                        <AppTableCell className="font-mono text-sm font-semibold text-accent-soft-text">{d.code}</AppTableCell>
                        <AppTableCell className="font-semibold text-foreground">{d.name}</AppTableCell>
                        <AppTableCell>{d.departments?.name || <span className="text-muted italic">Unassigned</span>}</AppTableCell>
                        <AppTableCell>
                          <AppBadge variant={d.is_active ? "success" : "neutral"}>
                            {d.is_active ? "Active" : "Inactive"}
                          </AppBadge>
                        </AppTableCell>
                        <AppTableCell className="text-right">
                          <div className="flex items-center justify-end gap-2 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                            <AppButton aria-label="View" title="View" variant="ghost" size="icon-sm" onClick={() => handleOpenView(d)} className="text-muted hover:text-foreground">
                              <RecordEyeIcon className="h-4 w-4" />
                            </AppButton>
                            <AppButton aria-label="Edit" variant="ghost" size="icon-sm" onClick={() => handleOpenEdit(d)} className="text-accent">
                              <Edit className="h-4 w-4" />
                            </AppButton>
                            <AppButton aria-label="Delete" variant="ghost" size="icon-sm" onClick={() => handleDelete(d.id)} className="text-danger-text">
                              <Trash2 className="h-4 w-4" />
                            </AppButton>
                          </div>
                        </AppTableCell>
                      </AppTableRow>
                    ))
                  )}
                </AppTableBody>
              </AppTable>
            </AppTableContainer>
          </AppCardContent>
        </AppCard>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4 sm:p-6 bg-[var(--overlay)]">
          <div className="bg-surface border border-border shadow-lg rounded-lg w-full max-w-lg flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
              <h2 className="text-xl font-semibold text-foreground">
                {viewOnly ? "Designation details" : editId ? "Edit Designation" : "Add Designation"}
              </h2>
              <AppButton aria-label="Close" variant="secondary" onClick={() => setShowModal(false)} className="p-2 rounded-full hover:bg-surface/5 transition-colors">
                <X className="h-5 w-5 text-muted" />
              </AppButton>
            </div>

            <div className="p-6">
              <form id="desigForm" onSubmit={handleSave} className="space-y-6">
              <fieldset disabled={viewOnly} className={viewOnly ? "record-readonly contents" : "contents"}>
                {errorMsg && (
                  <div className="p-3 rounded-lg bg-danger-soft text-danger-text border border-danger-border text-sm font-medium">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted">Designation name <span className="text-danger-text">*</span></label>
                    <AppInput value={formName} onChange={e => setFormName(e.target.value)} required placeholder="e.g. Senior developer" className="h-11" />
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted">Code <span className="text-danger-text">*</span></label>
                      <AppInput value={formCode} onChange={e => setFormCode(e.target.value)} required placeholder="e.g. SR-DEV" className="h-11 uppercase font-mono" />
                    </div>
                    
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted">Department <span className="text-danger-text">*</span></label>
                      <select 
                        value={formDeptId} 
                        onChange={e => setFormDeptId(e.target.value)} 
                        required
                        className="w-full h-11 px-4 rounded-lg text-sm transition-all focus:ring-2 outline-none bg-surface border-border text-foreground focus:border-primary focus:ring-ring border"
                      >
                        <option value="">Select department</option>
                        {departments.map(dept => (
                          <option key={dept.id} value={dept.id}>{dept.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted">Description</label>
                    <textarea 
                      value={formDesc} 
                      onChange={e => setFormDesc(e.target.value)} 
                      placeholder="Brief description…" 
                      className="w-full h-24 p-3 rounded-lg text-sm transition-all focus:ring-2 outline-none bg-surface border-border text-foreground focus:border-primary focus:ring-ring border resize-none"
                    />
                  </div>

                  <label className="flex items-center gap-3 cursor-pointer mt-2">
                    <input type="checkbox" checked={formIsActive} onChange={e => setFormIsActive(e.target.checked)} className="h-4 w-4 rounded border-border text-accent-soft-text focus:ring-ring" />
                    <span className="text-sm font-medium text-foreground">Active designation</span>
                  </label>
                </div>
              </fieldset>
              </form>
            </div>

            <div className="p-5 border-t border-border shrink-0 flex items-center justify-end gap-3 bg-surface/50 rounded-b-2xl">
              <AppButton type="button" variant="outline" onClick={() => setShowModal(false)} className="h-10 px-6 text-danger-text border-danger-border hover:bg-danger-soft hover:border-danger hover:text-danger-text">{viewOnly ? "Close" : "Discard"}</AppButton>
              {viewOnly ? (
                <AppButton type="button" variant="primary" onClick={() => setViewOnly(false)} leftIcon={<RecordPencilIcon className="h-4 w-4" />}>Edit</AppButton>
              ) : (
              <AppButton type="submit" form="desigForm" disabled={saving} className="h-10 px-8">
                {saving ? "Saving..." : "Save Designation"}
              </AppButton>
              )}
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
