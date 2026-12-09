"use client";

import React, { useState, useEffect } from "react";
import { toast } from "react-toastify";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { Paperclip, Send, X, Loader2, Eye, Download } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { fetchMastersByScope, fetchDependentMasters } from "@/lib/actions/masters";
import { RecordModeProvider, RecordFieldset, CreateOnly, EditOnly, type RecordMode } from "@/components/ui/record";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { RequirementOriginFields } from "./RequirementOriginFields";

interface TicketFormInfraProps {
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

export function TicketFormInfra({ scope, onCancel, onDiscard, onSubmit, initialData, recordMode = "create", forceRequirement = false }: TicketFormInfraProps) {
  const { theme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [masters, setMasters] = useState<any>({});
  const [subTypes, setSubTypes] = useState<any[]>([]);
  const [subCategories, setSubCategories] = useState<any[]>([]);
  
  const [formData, setFormData] = useState(() => ({
    issueTypeId: "",
    issueSubtypeId: "",
    categoryId: "",
    subcategoryId: "",
    priorityId: "",
    departmentId: "",
    requesterId: "",
    requesterName: "",
    assetId: "",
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
    infraSpecifications: [] as Array<{ id: string, item: string, cost: number, qty: number }>,
    ...(initialData || {}),
  }));

  const [isReqCategory, setIsReqCategory] = useState(forceRequirement);

  const handleAddSpec = () => {
    setFormData(prev => ({
      ...prev,
      infraSpecifications: [
        ...prev.infraSpecifications,
        { id: Math.random().toString(36).substr(2, 9), item: "", cost: 0, qty: 1 }
      ]
    }));
  };

  const handleUpdateSpec = (id: string, field: string, value: any) => {
    setFormData(prev => ({
      ...prev,
      infraSpecifications: prev.infraSpecifications.map(spec => 
        spec.id === id ? { ...spec, [field]: value } : spec
      )
    }));
  };

  const handleRemoveSpec = (id: string) => {
    setFormData(prev => ({
      ...prev,
      infraSpecifications: prev.infraSpecifications.filter(spec => spec.id !== id)
    }));
  };

  // 1. Initial Load of Scoped Masters
  useEffect(() => {
    async function loadMasters() {
      setLoading(true);
      try {
        const data = await fetchMastersByScope(scope.id);
        console.log("[InfraForm] Fetched masters:", data);
        setMasters(data);
      } catch (error) {
        console.error("Failed to load infra masters:", error);
      } finally {
        setLoading(false);
      }
    }
    loadMasters();
  }, [scope.id]);

  // 2. Reactive Dependency: Issue Type -> Issue Sub Type
  useEffect(() => {
    if (!formData.issueTypeId) {
      setSubTypes([]);
      return;
    }
    fetchDependentMasters("issue_subtype", formData.issueTypeId).then(setSubTypes);
  }, [formData.issueTypeId]);

  // 3. Reactive Dependency: Category -> Subcategory
  useEffect(() => {
    if (!formData.categoryId) {
      setSubCategories([]);
      setIsReqCategory(forceRequirement);
      return;
    }
    const cat = (masters.ticket_category || []).find((c: any) => c.id === formData.categoryId);
    setIsReqCategory(forceRequirement || cat?.is_requirement_category || cat?.name?.toUpperCase().includes('REQUIREMENT') || false);

    fetchDependentMasters("ticket_subcategory", formData.categoryId).then(setSubCategories);
  }, [formData.categoryId, masters.ticket_category, forceRequirement]);

  useEffect(() => {
    if (!forceRequirement || formData.categoryId || !Array.isArray(masters.ticket_category)) return;
    const reqCat = masters.ticket_category.find((c: any) => c.is_requirement_category || c.name?.toUpperCase().includes('REQUIREMENT'));
    if (reqCat?.id) {
      setFormData(prev => ({ ...prev, categoryId: reqCat.id }));
    }
  }, [forceRequirement, formData.categoryId, masters.ticket_category]);

  const handlePriorityChange = (id: string) => {
    setFormData(prev => ({ ...prev, priorityId: id }));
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
        <ChandakLoader size="md" title="Fetching infrastructure matrix…" subtitle="Loading infra categories and assets" />
      </div>
    );
  }

  return (
    <div className="animate-in slide-in-from-right-4 duration-150">
        <RecordModeProvider mode={recordMode}>
        <form 
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          <RecordFieldset className="space-y-4">
          {/* Main Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
            
            {/* Issue Type & Subtype */}
            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Issue type</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 ${ "theme-input-structural text-foreground" }`}
                value={formData.issueTypeId}
                onChange={(e) => setFormData({ ...formData, issueTypeId: e.target.value, issueSubtypeId: "" })}
                required
              >
                <option value="">Select type</option>
                {(masters.issue_type || []).map((t: any) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Issue subtype</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 disabled:opacity-50 ${ "theme-input-structural text-foreground" }`}
                value={formData.issueSubtypeId}
                onChange={(e) => setFormData({ ...formData, issueSubtypeId: e.target.value })}
                required
                disabled={!formData.issueTypeId}
              >
                <option value="">Select subtype</option>
                {subTypes.map((t: any) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>

            {/* Category & Subcategory */}
            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Issue category</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 ${ "theme-input-structural text-foreground" }`}
                value={formData.categoryId}
                onChange={(e) => setFormData({ ...formData, categoryId: e.target.value, subcategoryId: "" })}
                required
              >
                <option value="">Select category</option>
                {(masters.ticket_category || []).map((c: any) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Sub-Category</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 disabled:opacity-50 ${ "theme-input-structural text-foreground" }`}
                value={formData.subcategoryId}
                onChange={(e) => setFormData({ ...formData, subcategoryId: e.target.value })}
                required={subCategories.length > 0}
                disabled={!formData.categoryId}
              >
                <option value="">Select subcategory</option>
                {subCategories.map((s: any) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            {/* Asset Selection & Priority */}
            <div className="space-y-2">
              <label className={`text-sm font-bold text-muted`}>Affected asset</label>
              <select 
                className={`w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 ${ "theme-input-structural text-foreground" }`}
                value={formData.assetId}
                onChange={(e) => setFormData({ ...formData, assetId: e.target.value })}
              >
                <option value="">Select asset (optional)</option>
                {(masters.asset || []).map((a: any) => (
                  <option key={a.id} value={a.id}>{a.name} [{a.asset_tag}]</option>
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
                {(masters.master_priority || []).map((p: any) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>

            </div>

            <div className="md:col-span-2 lg:col-span-3 space-y-2">
              <label className={`text-sm font-bold text-muted`}>Subject <span className="text-danger-text">*</span></label>
              <AppInput 
                placeholder="Summarise the infrastructure fault…"
                value={formData.subject}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, subject: e.target.value })}
                required
                className="theme-input-structural"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className={`text-sm font-bold text-muted`}>Incident description & technical details</label>
            <textarea 
              className={`w-full p-4 rounded-2xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 min-h-[100px] resize-none ${ "theme-input-structural text-foreground placeholder:text-muted" }`}
              placeholder="Describe the hardware fault, server impact, or network outage in detail…"
              value={formData.remark}
              onChange={(e) => setFormData({ ...formData, remark: e.target.value })}
              required
            />
          </div>



          {isReqCategory && (
            <div className="grid grid-cols-1 gap-y-4 animate-in fade-in slide-in-from-top-2 p-4 bg-accent-soft border border-theme-btn-primary/20 rounded-2xl">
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
                <div className="space-y-4 mt-4 animate-in fade-in slide-in-from-top-4 duration-300 bg-accent-soft p-4 rounded-xl border border-theme-btn-primary/20">
                  <h5 className="font-bold text-accent">IT & software system scope</h5>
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
                <div className="space-y-4 mt-4 animate-in fade-in slide-in-from-top-4 duration-300 bg-accent-soft p-4 rounded-xl border border-theme-btn-primary/20">
                  <h5 className="font-bold text-accent">Infrastructure scope</h5>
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
              
              {formData.requirement_domain === "Infrastructure & Hardware" && (
                <div className="space-y-4 mt-6 p-4 rounded-xl border border-theme-btn-primary/30 bg-elevated/30">
                  <div className="flex items-center justify-between">
                    <div>
                      <h5 className="font-bold text-accent">Infrastructure specifications</h5>
                    </div>
                    <AppButton type="button" size="sm" variant="outline" onClick={handleAddSpec} className="gap-2 text-xs h-8">
                      <span className="text-lg leading-none">+</span> Add spec
                    </AppButton>
                  </div>
                  
                  {formData.infraSpecifications.length > 0 ? (
                    <div className="space-y-3 mt-4">
                      {formData.infraSpecifications.map((spec, index) => (
                        <div key={spec.id} className="flex flex-col md:flex-row gap-3 items-end bg-elevated/50 p-3 rounded-xl border border-border">
                          <div className="flex-1 space-y-1 w-full">
                            <label className="text-xs font-semibold text-muted">Item description</label>
                            <input type="text" className="w-full h-10 px-3 rounded-lg text-sm theme-input-structural text-foreground" value={spec.item} onChange={(e) => handleUpdateSpec(spec.id, 'item', e.target.value)} placeholder="e.g. Dell PowerEdge r740" />
                          </div>
                          <div className="w-full md:w-32 space-y-1">
                            <label className="text-xs font-semibold text-muted">Unit cost (₹)</label>
                            <input type="number" className="w-full h-10 px-3 rounded-lg text-sm theme-input-structural text-foreground" value={spec.cost || ''} onChange={(e) => handleUpdateSpec(spec.id, 'cost', parseFloat(e.target.value) || 0)} placeholder="0.00" />
                          </div>
                          <div className="w-full md:w-24 space-y-1">
                            <label className="text-xs font-semibold text-muted">Qty</label>
                            <input type="number" className="w-full h-10 px-3 rounded-lg text-sm theme-input-structural text-foreground" value={spec.qty || ''} onChange={(e) => handleUpdateSpec(spec.id, 'qty', parseInt(e.target.value) || 0)} placeholder="1" />
                          </div>
                          <div className="w-full md:w-auto pt-2 md:pt-0">
                            <AppButton aria-label="Close" variant="ghost" type="button" onClick={() => handleRemoveSpec(spec.id)} className="w-full md:w-10 h-10 flex items-center justify-center rounded-lg hover:bg-danger/20 text-danger transition-colors">
                              <X className="w-4 h-4" />
                            </AppButton>
                          </div>
                        </div>
                      ))}
                      
                      <div className="flex justify-end pt-2 border-t border-border mt-2">
                        <div className="text-sm font-semibold">
                          Total Estimate: <span className="text-accent-soft-text ml-2">
                            ₹{formData.infraSpecifications.reduce((acc, curr) => acc + ((curr.cost || 0) * (curr.qty || 0)), 0).toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-4 text-sm text-muted/70 italic border border-dashed border-border rounded-xl">
                      No specifications added. Click 'add spec' to itemize requirement.
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mt-2">
            <CreateOnly>
            <div className="flex-1 space-y-2">
              <label className={`text-sm font-bold text-muted`}>Operational attachments (log files / screenshots)</label>
              <div className={`relative group border-2 border-dashed rounded-2xl p-4 transition-all ${
                "border-border hover:border-theme-btn-primary/30 bg-elevated/50"
              }`}>
                {!formData.attachment ? (
                  <>
                    <input 
                      type="file" 
                      className="absolute inset-0 opacity-0 cursor-pointer z-10"
                      onChange={(e) => setFormData({ ...formData, attachment: e.target.files?.[0] || null })}
                    />
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg bg-surface shadow-sm`}>
                        <Paperclip className={`h-4 w-4 text-theme-icon`} />
                      </div>
                      <div>
                        <p className={`text-xs font-medium ${"text-foreground"}`}>
                          Select or drop technical evidence
                        </p>
                        <p className="text-xs text-muted tracking-tight">Max 10MB • PDF, JPG, PNG, LOG</p>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-3">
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
                    <div className="flex items-center gap-1.5 shrink-0 z-20">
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
                      <AppButton aria-label="Remove file" 
                        variant="secondary" 
                        size="sm"
                        type="button"
                        onClick={() => setFormData({ ...formData, attachment: null })}
                        className="p-1 rounded-md hover:bg-danger/10 text-danger transition-colors"
                        title="Remove file"
                      >
                        <X className="h-4 w-4" />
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
                {recordMode === "create" ? ((isReqCategory || forceRequirement) ? "Create requirement" : "Submit ticket") : "Save changes"}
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
