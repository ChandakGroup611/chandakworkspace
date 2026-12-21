"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useState, useEffect } from "react";
import { AppButton } from "@/components/ui/AppButton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { X, Save, Loader2 } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import { sanitizeErrorMessage } from "@/lib/utils";
import { toISTDateString } from "@/lib/utils/date-utils";
import { extractDateExtension, DateExtensionInfo } from "@/lib/utils/date-extension";
import { formatDate } from "@/components/ui/data";

interface EditRequirementModalProps {
  reqId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function EditRequirementModal({ reqId, onClose, onSuccess }: EditRequirementModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("general");
  const [extensionInfo, setExtensionInfo] = useState<DateExtensionInfo | null>(null);
  const [savedDates, setSavedDates] = useState<{ start: string; due: string }>({ start: "", due: "" });
  
  const [formData, setFormData] = useState<any>({
    title: "",
    priority_id: "",
    department_id: "",
    software_system_id: "",
    target_release: "",
    story_points: 0,
    estimated_effort: "",
    estimated_cost: 0,
    budget_impact: "",
    start_date: "",
    expected_completion_date: "",
    acceptance_criteria: "",
    dependency_notes: "",
    requirement_reason: ""
  });

  const [masters, setMasters] = useState<any>({
    priorities: [],
    departments: [],
    systems: []
  });

  useEffect(() => {
    const fetchData = async () => {
      const supabase = createClient();
      try {
        const [reqRes, priRes, deptRes, sysRes] = await Promise.all([
          supabase.from("requirements").select("*").eq("id", reqId).single(),
          supabase.from("priority_master").select("id, priority_name"),
          supabase.from("departments").select("id, name"),
          supabase.from("software_systems").select("id, name")
        ]);

        if (reqRes.data) {
          setExtensionInfo(extractDateExtension(reqRes.data));
          setSavedDates({
            start: toISTDateString(reqRes.data.start_date) || "",
            due: toISTDateString(reqRes.data.expected_completion_date || reqRes.data.due_date) || "",
          });
          setFormData({
            title: reqRes.data.title || "",
            priority_id: reqRes.data.priority_id || "",
            department_id: reqRes.data.department_id || "",
            software_system_id: reqRes.data.software_system_id || "",
            target_release: reqRes.data.target_release || "",
            story_points: reqRes.data.story_points || 0,
            estimated_effort: reqRes.data.estimated_effort || "",
            estimated_cost: reqRes.data.estimated_cost || 0,
            budget_impact: reqRes.data.budget_impact || "",
            start_date: toISTDateString(reqRes.data.start_date) || "",
            expected_completion_date: toISTDateString(reqRes.data.expected_completion_date) || "",
            acceptance_criteria: reqRes.data.acceptance_criteria || "",
            dependency_notes: reqRes.data.dependency_notes || "",
            requirement_reason: reqRes.data.requirement_reason || ""
          });
        }

        setMasters({
          priorities: priRes.data || [],
          departments: deptRes.data || [],
          systems: sysRes.data || []
        });
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [reqId]);

  const handleSubmit = async () => {
    if (!formData.title) {
      setError("Title is required");
      return;
    }
    if (!formData.priority_id) {
      setError("Priority is mandatory. Please select a priority.");
      return;
    }
    if (formData.start_date && formData.expected_completion_date && formData.start_date > formData.expected_completion_date) {
      setError("Target completion date cannot be earlier than start date.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { updateRequirementIntake } = await import("@/lib/actions/requirements");
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      const res: any = await updateRequirementIntake(reqId, formData, user!.id);
      if (res?.error) {
        setError(res.error);
        return;
      }
      onSuccess();
    } catch (e: any) {
      setError(e.message || "Failed to update requirement");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={true} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg p-0 overflow-hidden bg-surface border-border">
        <DialogHeader className="px-6 py-4 border-b border-border bg-surface">
          <DialogTitle>Update requirement</DialogTitle>
        </DialogHeader>

        <div className="flex border-b border-border overflow-x-auto bg-surface px-6 pt-2">
          {['general', 'planning', 'details'].map(tab => {
            return (
              <button
                type="button"
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`theme-tab-standard border-b-2 ${
                  activeTab === tab 
                    ? 'border-theme-btn-primary text-theme-icon font-medium' 
                    : 'border-transparent text-muted hover:text-foreground hover:border-border'
                }`}
              >
                {tab === 'general' ? 'General' : tab === 'planning' ? 'Planning & Cost' : 'Advanced Details'}
              </button>
            );
          })}
        </div>

        <div className="p-6 space-y-4 flex-1 overflow-y-auto max-h-[60vh]">
          {error && (
            <div className="p-3.5 rounded-xl bg-danger-soft border border-danger/30 text-danger-text text-sm font-semibold">
              {sanitizeErrorMessage(error)}
            </div>
          )}

          {loading ? (
            <div className="py-8 flex justify-center"><ChandakLoader size="sm" /></div>
          ) : (
            <>
              {activeTab === 'general' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="theme-label block">Title <span className="text-danger">*</span></label>
                    <input
                      type="text"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                      placeholder="Requirement title"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="theme-label block">System</label>
                      <select
                        value={formData.software_system_id}
                        onChange={(e) => setFormData({ ...formData, software_system_id: e.target.value })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                      >
                        <option value="">Select system</option>
                        {masters.systems.map((s: any) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="theme-label block">
                        Priority <span className="text-danger">*</span>
                      </label>
                      <select
                        value={formData.priority_id}
                        onChange={(e) => setFormData({ ...formData, priority_id: e.target.value })}
                        required
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                      >
                        <option value="" disabled>Select priority</option>
                        {masters.priorities.map((p: any) => (
                          <option key={p.id} value={p.id}>{p.priority_name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="theme-label block">Department</label>
                      <select
                        value={formData.department_id}
                        onChange={(e) => setFormData({ ...formData, department_id: e.target.value })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                      >
                        <option value="">Select department</option>
                        {masters.departments.map((d: any) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="theme-label block">Target release</label>
                      <input
                        type="text"
                        value={formData.target_release}
                        onChange={(e) => setFormData({ ...formData, target_release: e.target.value })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                        placeholder="e.g. v2.4.0, q3 release"
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'planning' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="theme-label block">Story points</label>
                      <input
                        type="number"
                        min="0"
                        value={formData.story_points}
                        onChange={(e) => setFormData({ ...formData, story_points: parseInt(e.target.value) || 0 })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="theme-label block">Estimated effort</label>
                      <input
                        type="text"
                        value={formData.estimated_effort}
                        onChange={(e) => setFormData({ ...formData, estimated_effort: e.target.value })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                        placeholder="e.g. 5 days, 2 sprints"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="theme-label block">Estimated cost (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={formData.estimated_cost}
                        onChange={(e) => setFormData({ ...formData, estimated_cost: parseFloat(e.target.value) || 0 })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="theme-label block">Budget impact</label>
                      <input
                        type="text"
                        value={formData.budget_impact}
                        onChange={(e) => setFormData({ ...formData, budget_impact: e.target.value })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none"
                        placeholder="High, Low, OPEX…"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="theme-label block">
                        {extensionInfo?.isExtended ? "Original start date" : "Start date"}
                      </label>
                      <input
                        type="date"
                        disabled={Boolean(extensionInfo?.isExtended || savedDates.start)}
                        value={extensionInfo?.isExtended ? (extensionInfo.originalStartDate || formData.start_date) : formData.start_date}
                        onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="theme-label block">
                        {extensionInfo?.isExtended ? "Original due date" : "Target completion"}
                      </label>
                      <input
                        type="date"
                        disabled={Boolean(extensionInfo?.isExtended || savedDates.due)}
                        value={extensionInfo?.isExtended ? (extensionInfo.originalEndDate || formData.expected_completion_date) : formData.expected_completion_date}
                        onChange={(e) => setFormData({ ...formData, expected_completion_date: e.target.value })}
                        className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                  {(extensionInfo?.isExtended || savedDates.due || savedDates.start) && (
                    <div className="rounded-lg border border-warning-border bg-warning-soft/35 px-3 py-2 text-xs text-warning-text">
                      {extensionInfo?.isExtended ? (
                        <>
                          Extended by +{extensionInfo.extendedDays} {extensionInfo.extendedDays === 1 ? "day" : "days"} to{" "}
                          <strong>{extensionInfo.extendedEndDate ? formatDate(extensionInfo.extendedEndDate) : "—"}</strong>.
                          Use <strong>Extend due date</strong> on the requirement page.
                        </>
                      ) : (
                        <>
                          Existing dates are locked. Use <strong>Extend due date</strong> on the requirement page to change the schedule.
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'details' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="theme-label block">Acceptance criteria</label>
                    <textarea
                      rows={3}
                      value={formData.acceptance_criteria}
                      onChange={(e) => setFormData({ ...formData, acceptance_criteria: e.target.value })}
                      className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none resize-none"
                      placeholder="What defines this as done?"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="theme-label block">Dependency notes</label>
                    <textarea
                      rows={2}
                      value={formData.dependency_notes}
                      onChange={(e) => setFormData({ ...formData, dependency_notes: e.target.value })}
                      className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none resize-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="theme-label block">Requirement reason</label>
                    <textarea
                      rows={2}
                      value={formData.requirement_reason}
                      onChange={(e) => setFormData({ ...formData, requirement_reason: e.target.value })}
                      className="w-full px-3 py-2 bg-elevated border border-border rounded-lg focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary text-sm text-foreground outline-none resize-none"
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="p-4 border-t border-border bg-surface flex justify-end gap-3">
          <AppButton type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</AppButton>
          <AppButton type="button" variant="primary" onClick={handleSubmit} disabled={saving || loading}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            Update requirement
          </AppButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
