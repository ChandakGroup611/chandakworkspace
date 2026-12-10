"use client";

import React, { useState, useEffect } from "react";
import { toast } from "react-toastify";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { Send } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { fetchMastersByScope, fetchDependentMasters } from "@/lib/actions/masters";
import { RecordModeProvider, RecordFieldset, CreateOnly, EditOnly, type RecordMode } from "@/components/ui/record";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { RequirementOriginFields } from "./RequirementOriginFields";
import { StagedAttachmentField } from "./StagedAttachmentField";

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

  const [isReqCategory, setIsReqCategory] = useState(false);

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
      setIsReqCategory(false);
      return;
    }
    const cat = (masters.ticket_category || []).find((c: any) => c.id === formData.categoryId);
    setIsReqCategory(Boolean(cat?.is_requirement_category || cat?.name?.toUpperCase().includes('REQUIREMENT')));

    fetchDependentMasters("ticket_subcategory", formData.categoryId).then(setSubcategories);
  }, [formData.categoryId, masters.ticket_category]);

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
                required={modules.length > 0}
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
                required={submodules.length > 0}
                disabled={!formData.moduleId || submodules.length === 0}
              >
                <option value="">{formData.moduleId && submodules.length === 0 ? "No submodules available" : "Select submodule"}</option>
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
                {(masters.ticket_category || [])
                  .filter((c: any) => !forceRequirement || c.is_requirement_category || c.name?.toUpperCase().includes('REQUIREMENT'))
                  .map((c: any) => (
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
                disabled={!formData.categoryId || subcategories.length === 0}
              >
                <option value="">{formData.categoryId && subcategories.length === 0 ? "No subcategories available" : "Select subcategory"}</option>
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
            <label className={`text-sm font-bold text-muted`}>
              {isReqCategory || forceRequirement ? "Requirement summary & background" : "Issue description"}{" "}
              <span className="text-danger-text">*</span>
            </label>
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
              <StagedAttachmentField
                label="Technical evidence (screenshots / logs)"
                emptyPrompt="Attach bug evidence or supporting files"
                file={formData.attachment}
                onChange={(attachment) => setFormData({ ...formData, attachment })}
              />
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
