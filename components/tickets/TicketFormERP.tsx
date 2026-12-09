"use client";

import React, { useState, useEffect } from "react";
import { toast } from "react-toastify";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { Monitor, Clock, Send, Paperclip, X, Loader2, Eye, Download, Pencil, Check, Trash2 } from "lucide-react";
import { validateFileSecurity } from "@/lib/security/file-guard";
import { useTheme } from "@/components/theme/ThemeProvider";
import { fetchMastersByScope, fetchDependentMasters } from "@/lib/actions/masters";
import { RecordModeProvider, RecordFieldset, CreateOnly, EditOnly, type RecordMode } from "@/components/ui/record";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { RequirementOriginFields } from "./RequirementOriginFields";

interface TicketFormERPProps {
  scope: any;
  /** Saved ticket values (view / edit). Keys match this form's fields. */
  initialData?: Record<string, any>;
  /** create (default) · view (same form, read-only) · edit (same form, pre-filled) */
  recordMode?: RecordMode;
  forceRequirement?: boolean;
  onCancel: () => void;
  onDiscard?: () => void;
  onSubmit: (data: any) => void;
}

export function TicketFormERP({ scope, onCancel, onDiscard, onSubmit, initialData, recordMode = "create", forceRequirement = false }: TicketFormERPProps) {
  const { isLight: isLightMode } = useTheme();
  
  const [loading, setLoading] = useState(true);
  const [masters, setMasters] = useState<any>({});
  const [modules, setModules] = useState<any[]>([]);
  const [submodules, setSubmodules] = useState<any[]>([]);
  const [subcategories, setSubcategories] = useState<any[]>([]);
  
  const [formData, setFormData] = useState(() => ({
    systemId: "",
    moduleId: "",
    submoduleId: "",
    categoryId: "",
    subcategoryId: "",
    priorityId: "",
    departmentId: "",
    requesterId: "",
    requesterName: "",
    subject: "",
    remark: "",
    requirement_description: "",
    business_reason: "",
    requirement_domain: "General Business",
    target_system: "",
    integrations: "",
    data_privacy: "",
    software_cost: "",
    dev_cost: "",
    target_environment: "",
    hardware_needs: "",
    capex_amount: "",
    opex_amount: "",
    budget_impact: "",
    attachment: null as File | null,
    ...(initialData || {}),
  }));

  const [isReqCategory, setIsReqCategory] = useState(forceRequirement);
  const [isEditingAttachment, setIsEditingAttachment] = useState(false);
  const [editingAttachmentName, setEditingAttachmentName] = useState("");

  const [slaPreview, setSlaPreview] = useState<string | null>(null);

  // 1. Initial Load
  useEffect(() => {
    async function loadMasters() {
      setLoading(true);
      try {
        const data = await fetchMastersByScope(scope.id);
        setMasters(data);
      } catch (error) {
        console.error("Failed to load ERP masters:", error);
      } finally {
        setLoading(false);
      }
    }
    loadMasters();
  }, [scope.id]);

  // 2. Triple-Tier Dependency: System -> Module -> Submodule
  useEffect(() => {
    if (!formData.systemId) {
      setModules([]);
      return;
    }
    fetchDependentMasters("software_module", formData.systemId).then(setModules);
  }, [formData.systemId]);

  useEffect(() => {
    if (!formData.moduleId) {
      setSubmodules([]);
      return;
    }
    fetchDependentMasters("software_submodule", formData.moduleId).then(setSubmodules);
  }, [formData.moduleId]);

  useEffect(() => {
    if (!formData.categoryId) {
      setSubcategories([]);
      setIsReqCategory(forceRequirement);
      return;
    }
    const cat = (masters.ticket_category || []).find((c: any) => c.id === formData.categoryId);
    setIsReqCategory(forceRequirement || cat?.is_requirement_category || cat?.name?.toUpperCase().includes('REQUIREMENT') || false);

    fetchDependentMasters("ticket_subcategory", formData.categoryId).then(setSubcategories);
  }, [formData.categoryId, masters.ticket_category, forceRequirement]);

  useEffect(() => {
    if (!forceRequirement || formData.categoryId || !Array.isArray(masters.ticket_category)) return;
    const reqCat = masters.ticket_category.find((c: any) => c.is_requirement_category || c.name?.toUpperCase().includes('REQUIREMENT'));
    if (reqCat?.id) {
      setFormData(prev => ({ ...prev, categoryId: reqCat.id }));
    }
  }, [forceRequirement, formData.categoryId, masters.ticket_category]);

  const handlePriorityChange = (id: string) => {
    const prios = masters.master_priority || [];
    const prio = prios.find((p: any) => p.id === id);
    setFormData(prev => ({ ...prev, priorityId: id }));
    if (prio) {
      setSlaPreview(`${prio.sla_target_minutes || 240}m Standard`);
    } else {
      setSlaPreview(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.priorityId) {
      toast.warning("Operational priority is mandatory. Please select a priority.");
      return;
    }
    const cat = (masters.ticket_category || []).find((c: any) => c.id === formData.categoryId);
    onSubmit({ ...formData, categoryName: cat?.name || null, isReqCategory: isReqCategory || forceRequirement });
  };

  const handleSaveAsDraft = () => {
    if (!formData.subject?.trim()) {
      toast.warning("Subject is required to save as draft.");
      return;
    }
    if (!formData.priorityId) {
      toast.warning("Operational priority is mandatory. Please select a priority.");
      return;
    }
    const cat = (masters.ticket_category || []).find((c: any) => c.id === formData.categoryId);
    onSubmit({ ...formData, categoryName: cat?.name || null, isReqCategory: true, _asDraft: true });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <ChandakLoader size="md" title="Fetching software matrix…" subtitle="Loading ERP modules and categories" />
      </div>
    );
  }

  return (
    <div className="animate-in slide-in-from-bottom-4 duration-150">
        <RecordModeProvider mode={recordMode}>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <RecordFieldset className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
            
            {/* Software Hierarchy */}
            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Software system</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 ${ "theme-input-structural text-foreground" }`}
                value={formData.systemId}
                onChange={(e) => setFormData(prev => ({ ...prev, systemId: e.target.value, moduleId: "", submoduleId: "" }))}
                required
              >
                <option value="">Select system</option>
                {(masters.software_system || []).map((sys: any) => (
                  <option key={sys.id} value={sys.id}>{sys.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>
                Operational priority <span className="text-danger">*</span>
              </label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 ${ "theme-input-structural text-foreground" }`}
                value={formData.priorityId}
                onChange={(e) => handlePriorityChange(e.target.value)}
                required
              >
                <option value="" disabled>Select priority</option>
                {(masters.master_priority || []).map((prio: any) => (
                  <option key={prio.id} value={prio.id}>{prio.name}</option>
                ))}
              </select>

            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Module</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 disabled:opacity-50 ${ "theme-input-structural text-foreground" }`}
                value={formData.moduleId}
                onChange={(e) => setFormData(prev => ({ ...prev, moduleId: e.target.value, submoduleId: "" }))}
                required
                disabled={!formData.systemId}
              >
                <option value="">Select module</option>
                {modules.map((mod: any) => (
                  <option key={mod.id} value={mod.id}>{mod.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Submodule</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 disabled:opacity-50 ${ "theme-input-structural text-foreground" }`}
                value={formData.submoduleId}
                onChange={(e) => setFormData(prev => ({ ...prev, submoduleId: e.target.value }))}
                required
                disabled={!formData.moduleId}
              >
                <option value="">Select submodule</option>
                {submodules.map((sm: any) => (
                  <option key={sm.id} value={sm.id}>{sm.name}</option>
                ))}
              </select>
            </div>

            {/* Categories */}
            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Issue category</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 ${ "theme-input-structural text-foreground" }`}
                value={formData.categoryId}
                onChange={(e) => setFormData(prev => ({ ...prev, categoryId: e.target.value, subcategoryId: "" }))}
                required
              >
                <option value="">Select category</option>
                {(masters.ticket_category || []).map((c: any) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Issue sub category</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 disabled:opacity-50 ${ "theme-input-structural text-foreground" }`}
                value={formData.subcategoryId}
                onChange={(e) => setFormData(prev => ({ ...prev, subcategoryId: e.target.value }))}
                required={subcategories.length > 0}
                disabled={!formData.categoryId}
              >
                <option value="">Select subcategory</option>
                {subcategories.map((sc: any) => (
                  <option key={sc.id} value={sc.id}>{sc.name}</option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 lg:col-span-3 space-y-2">
              <label className={`text-sm font-bold text-muted`}>Subject <span className="text-danger-text">*</span></label>
              <AppInput 
                
                value={formData.subject}
                onChange={(e) => setFormData(prev => ({ ...prev, subject: e.target.value }))}
                required
                className="theme-input-structural"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className={`text-sm font-bold text-muted`}>Issue description <span className="text-danger-text">*</span></label>
            <textarea 
              className={`w-full p-4 rounded-2xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 min-h-[100px] resize-none ${ "theme-input-structural text-foreground placeholder:text-muted" }`}
              
              value={formData.remark}
              onChange={(e) => setFormData(prev => ({ ...prev, remark: e.target.value }))}
              required
            />
          </div>



          {isReqCategory && (
            <div className="grid grid-cols-1 gap-y-4 animate-in fade-in slide-in-from-top-2 p-4 bg-accent-soft border border-theme-btn-primary/20 rounded-2xl mt-4">
              <h4 className="text-sm font-bold text-theme-icon mb-2">Requirement details (mandatory)</h4>

              <RequirementOriginFields
                departments={masters.departments || []}
                users={masters.users || []}
                departmentId={formData.departmentId}
                requesterId={formData.requesterId}
                requesterName={formData.requesterName}
                onChange={(patch) => setFormData(prev => ({ ...prev, ...patch }))}
              />
              
              <div className="space-y-2">
                <label className={`text-sm font-bold text-muted`}>Requirement reason <span className="text-danger">*</span></label>
                <textarea 
                  className={`w-full p-4 rounded-2xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 min-h-[100px] resize-none ${ "theme-input-structural text-foreground placeholder:text-muted" }`}
                  
                  value={formData.business_reason}
                  onChange={(e) => setFormData(prev => ({ ...prev, business_reason: e.target.value }))}
                  required
                />
              </div>

              <div className="space-y-2">
                <label className={`text-sm font-bold text-muted`}>Requirement details <span className="text-danger">*</span></label>
                <textarea 
                  className={`w-full p-4 rounded-2xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 min-h-[120px] resize-none ${ "theme-input-structural text-foreground placeholder:text-muted" }`}
                  
                  value={formData.requirement_description}
                  onChange={(e) => setFormData(prev => ({ ...prev, requirement_description: e.target.value }))}
                required
              />
            </div>
            
              <div className="space-y-2 mt-4 pt-4 border-t border-theme-btn-primary/20">
                <label className={`text-sm font-bold text-muted`}>Requirement domain (scope) <span className="text-danger">*</span></label>
                <select 
                  className={`w-full p-4 rounded-2xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 ${"theme-input-structural text-foreground"}`}
                  value={formData.requirement_domain}
                  onChange={(e) => setFormData(prev => ({...prev, requirement_domain: e.target.value}))}
                  required
                >
                  <option value="General Business">General business</option>
                  <option value="IT & Software System">IT & software system</option>
                  <option value="Infrastructure & Hardware">Infrastructure & hardware</option>
                </select>
              </div>

              {formData.requirement_domain === "IT & Software System" && (
                <div className="space-y-4 mt-4 animate-in fade-in slide-in-from-top-4 duration-300 bg-accent-soft p-4 rounded-xl border border-info-border">
                  <h5 className="font-semibold text-accent-soft-text">IT &amp; software system scope</h5>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>Target system / application</label>
                      <input type="text" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.target_system} onChange={e => setFormData(p => ({...p, target_system: e.target.value}))} placeholder="e.g. ERP, CRM" />
                    </div>
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>Data privacy & security</label>
                      <input type="text" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.data_privacy} onChange={e => setFormData(p => ({...p, data_privacy: e.target.value}))} placeholder="e.g. Handles PII" />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className={`text-xs font-bold text-muted`}>Integration dependencies</label>
                    <textarea className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground min-h-[60px]`} value={formData.integrations} onChange={e => setFormData(p => ({...p, integrations: e.target.value}))} placeholder="List APIs or 3rd party tools…" />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>Software license cost</label>
                      <input type="number" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.software_cost} onChange={e => setFormData(p => ({...p, software_cost: e.target.value}))} placeholder="e.g. 1500" />
                    </div>
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>Development cost</label>
                      <input type="number" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.dev_cost} onChange={e => setFormData(p => ({...p, dev_cost: e.target.value}))} placeholder="e.g. 5000" />
                    </div>
                  </div>
                </div>
              )}

              {formData.requirement_domain === "Infrastructure & Hardware" && (
                <div className="space-y-4 mt-4 animate-in fade-in slide-in-from-top-4 duration-300 bg-accent-soft p-4 rounded-xl border border-border">
                  <h5 className="font-semibold text-accent-soft-text">Infrastructure scope</h5>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>Target environment</label>
                      <input type="text" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.target_environment} onChange={e => setFormData(p => ({...p, target_environment: e.target.value}))} placeholder="e.g. AWS, Azure" />
                    </div>
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>Hardware & capacity</label>
                      <input type="text" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.hardware_needs} onChange={e => setFormData(p => ({...p, hardware_needs: e.target.value}))} placeholder="e.g. 2TB storage" />
                    </div>
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>CAPEX amount</label>
                      <input type="number" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.capex_amount} onChange={e => setFormData(p => ({...p, capex_amount: e.target.value}))} placeholder="e.g. 10000" />
                    </div>
                    <div className="space-y-2">
                      <label className={`text-xs font-bold text-muted`}>OPEX amount</label>
                      <input type="number" className={`w-full p-3 rounded-xl text-sm theme-input-structural text-foreground`} value={formData.opex_amount} onChange={e => setFormData(p => ({...p, opex_amount: e.target.value}))} placeholder="e.g. 500" />
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2 mt-4">
                <label className={`text-sm font-bold text-muted`}>Budget impact</label>
                <input type="text" className={`w-full p-4 rounded-2xl text-sm theme-input-structural text-foreground`} value={formData.budget_impact} onChange={e => setFormData(p => ({...p, budget_impact: e.target.value}))} placeholder="e.g. Unbudgeted, approved in q3" />
              </div>

            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mt-2">
            <CreateOnly>
            <div className="flex-1 space-y-2">
              <label className={`text-sm font-bold text-muted`}>Technical evidence (screenshots / logs)</label>
              <div className="relative group border-2 border-dashed rounded-2xl p-4 transition-all border-border hover:border-theme-btn-primary/30 bg-elevated/50">
                {!formData.attachment ? (
                  <>
                    <input 
                      type="file" 
                      className="absolute inset-0 opacity-0 cursor-pointer z-10"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        if (file) {
                          const sec = validateFileSecurity(file.name, file.size);
                          if (!sec.safe) {
                            toast.error(sec.error || "File is not permitted.");
                            e.target.value = "";
                            return;
                          }
                        }
                        setIsEditingAttachment(false);
                        setFormData({ ...formData, attachment: file });
                      }}
                    />
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg bg-surface shadow-sm`}>
                        <Paperclip className={`h-4 w-4 text-theme-icon`} />
                      </div>
                      <div>
                        <p className={`text-xs font-medium ${"text-foreground"}`}>
                          Attach bug evidence or supporting files
                        </p>
                        <p className="text-xs text-muted tracking-tight">Supports all safe document &amp; file formats (up to 100 MB)</p>
                      </div>
                    </div>
                  </>
                ) : isEditingAttachment ? (
                  <div className="flex flex-wrap items-center gap-2 z-20">
                    <input
                      type="text"
                      value={editingAttachmentName}
                      onChange={(e) => setEditingAttachmentName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const trimmed = editingAttachmentName.trim();
                          if (!trimmed) return toast.error("File name cannot be empty.");
                          const sec = validateFileSecurity(trimmed, formData.attachment?.size);
                          if (!sec.safe) return toast.error(sec.error || "Invalid file name.");
                          if (formData.attachment) {
                            const renamed = new File([formData.attachment], trimmed, { type: formData.attachment.type, lastModified: formData.attachment.lastModified });
                            setFormData({ ...formData, attachment: renamed });
                          }
                          setIsEditingAttachment(false);
                          toast.success("File name updated");
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setIsEditingAttachment(false);
                        }
                      }}
                      className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                      aria-label="Edit attachment name"
                      autoFocus
                    />
                    <AppButton
                      variant="primary"
                      size="sm"
                      type="button"
                      onClick={() => {
                        const trimmed = editingAttachmentName.trim();
                        if (!trimmed) return toast.error("File name cannot be empty.");
                        const sec = validateFileSecurity(trimmed, formData.attachment?.size);
                        if (!sec.safe) return toast.error(sec.error || "Invalid file name.");
                        if (formData.attachment) {
                          const renamed = new File([formData.attachment], trimmed, { type: formData.attachment.type, lastModified: formData.attachment.lastModified });
                          setFormData({ ...formData, attachment: renamed });
                        }
                        setIsEditingAttachment(false);
                        toast.success("File name updated");
                      }}
                      className="h-8 px-2.5 text-xs"
                    >
                      <Check className="h-3.5 w-3.5" /> Save
                    </AppButton>
                    <AppButton
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => setIsEditingAttachment(false)}
                      className="h-8 px-2 text-xs"
                    >
                      Cancel
                    </AppButton>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className={`p-2 rounded-lg bg-surface shadow-sm shrink-0`}>
                        <Paperclip className={`h-4 w-4 text-theme-icon`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate text-foreground" title={formData.attachment.name}>
                          {formData.attachment.name}
                        </p>
                        <p className="text-xs text-muted">
                          {(formData.attachment.size / 1024).toFixed(1)} KB • ready to upload
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 z-20">
                      <AppButton 
                        variant="secondary" 
                        size="sm"
                        type="button"
                        onClick={() => {
                          if (formData.attachment) {
                            const url = URL.createObjectURL(formData.attachment);
                            window.open(url, '_blank');
                          }
                        }}
                        className="px-2.5 py-1 text-xs text-accent hover:bg-accent-soft flex items-center gap-1 font-semibold"
                        title="View document"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>View</span>
                      </AppButton>
                      <AppButton 
                        variant="secondary" 
                        size="sm"
                        type="button"
                        onClick={() => {
                          if (formData.attachment) {
                            const url = URL.createObjectURL(formData.attachment);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = formData.attachment.name;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            URL.revokeObjectURL(url);
                          }
                        }}
                        className="px-2.5 py-1 text-xs text-theme-icon hover:bg-accent-soft flex items-center gap-1 font-semibold"
                        title="Download document"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </AppButton>
                      <AppButton
                        variant="secondary"
                        size="sm"
                        type="button"
                        onClick={() => {
                          setEditingAttachmentName(formData.attachment?.name || "");
                          setIsEditingAttachment(true);
                        }}
                        className="px-2.5 py-1 text-xs text-muted hover:text-foreground flex items-center gap-1 font-semibold"
                        title="Edit file name"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </AppButton>
                      <AppButton aria-label="Remove file" 
                        variant="secondary" 
                        size="sm"
                        type="button"
                        onClick={() => {
                          setIsEditingAttachment(false);
                          setFormData({ ...formData, attachment: null });
                        }}
                        className="px-2.5 py-1 text-xs hover:bg-danger/10 text-danger flex items-center gap-1 font-semibold transition-colors"
                        title="Remove file"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </AppButton>
                    </div>
                  </div>
                )}
              </div>
            </div>

            </CreateOnly>

            <EditOnly>
            <div className="flex flex-wrap items-center gap-2 shrink-0 pb-1 md:ml-auto">
              {onDiscard && recordMode === "create" && (
                <AppButton variant="outline" type="button" onClick={onDiscard} className="text-danger border-danger/30 hover:bg-danger/10 hover:border-danger hover:text-danger">
                  Discard
                </AppButton>
              )}
              <AppButton variant="ghost" type="button" onClick={onCancel} className="text-muted">
                {recordMode === "create" ? "Back" : "Cancel"}
              </AppButton>
              {recordMode === "create" && (isReqCategory || forceRequirement) && (
                <AppButton variant="secondary" type="button" onClick={handleSaveAsDraft}>
                  Save as draft
                </AppButton>
              )}
              <AppButton variant="primary" type="submit" className="min-w-[140px]">
                <Send className="h-4 w-4 mr-2" />
                {recordMode === "create" ? ((isReqCategory || forceRequirement) ? "Create requirement" : "Initialize workflow") : "Save changes"}
              </AppButton>
            </div>
            </EditOnly>
          </div>
          </RecordFieldset>
        </form>
        </RecordModeProvider>
    </div>
  );
}

// CACHE_BUSTER=1
