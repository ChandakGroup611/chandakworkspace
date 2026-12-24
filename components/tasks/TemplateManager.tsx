"use client";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { toast } from 'react-toastify';

import React, { useState, useEffect } from "react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { useTheme } from "@/components/theme/ThemeProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { Plus, X, Trash2, LayoutTemplate } from "lucide-react";
import { fetchTaskTemplates, createTaskTemplate, deleteTaskTemplate } from "@/lib/actions/workspaces";
import { confirmAction } from "@/components/ui/feedback/confirm";

export default function TemplateManager({ workspaceId, onClose }: { workspaceId: string, onClose: () => void }) {
  const { isLight: isLightMode } = useTheme();
  const { hasPermission, roleCode } = usePermissions();
  const canDelete = roleCode === "SUPER_ADMIN" || roleCode === "ROLE_SUPER_ADMIN" || hasPermission("TASKS_DELETE");
  const canCreate = roleCode === "SUPER_ADMIN" || roleCode === "ROLE_SUPER_ADMIN" || hasPermission("TASKS_CREATE");

  const [templates, setTemplates] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // New template state
  const [isCreating, setIsCreating] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    async function load() {
      setIsLoading(true);
      const data = await fetchTaskTemplates(workspaceId);
      setTemplates(data);
      setIsLoading(false);
    }
    load();
  }, [workspaceId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) {
      toast.error("You do not have permission to create task templates.");
      return;
    }
    if (!templateName || !subject) return;
    try {
      setIsSubmitting(true);
      const newTmpl = await createTaskTemplate(workspaceId, {
        template_name: templateName,
        subject,
        description
      });
      setTemplates([...templates, newTmpl]);
      setIsCreating(false);
      setTemplateName("");
      setSubject("");
      setDescription("");
    } catch (e) {
      console.error(e);
      toast.error("Failed to create template");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction("Delete this template forever?"))) return;
    try {
      await deleteTaskTemplate(id);
      setTemplates(templates.filter(t => t.id !== id));
    } catch (e) {
      console.error(e);
      toast.error("Failed to delete template");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface/60 p-4 overflow-y-auto">
      <AppCard className="w-full max-w-2xl mt-10 mb-10 overflow-hidden flex flex-col max-h-[90vh]">
        <div className={`p-4 border-b flex justify-between items-center bg-elevated border-border`}>
          <div className="flex items-center gap-2">
            <LayoutTemplate className="h-5 w-5 text-theme-icon" />
            <h2 className="font-bold text-lg">Task templates manager</h2>
          </div>
          <AppButton aria-label="Close" variant="ghost" onClick={onClose} className="p-1 rounded-md hover:bg-surface/10 dark:hover:bg-surface/10 transition-colors">
            <X className="h-5 w-5" />
          </AppButton>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {!isCreating && (
            <div className="flex justify-end items-center">
              {canCreate && (
                <AppButton onClick={() => setIsCreating(true)} variant="primary" className="bg-theme-btn-primary hover:opacity-90">
                  <Plus className="h-4 w-4 mr-1" /> New template
                </AppButton>
              )}
            </div>
          )}

          {isCreating && (
            <form onSubmit={handleCreate} className={`p-4 rounded-xl border space-y-4 bg-accent-soft border-border`}>
              <h3 className="font-semibold text-sm">Create new template</h3>
              <div className="space-y-1.5">
                <label className="text-sm font-bold text-muted">Template name</label>
                <AppInput required value={templateName} onChange={e => setTemplateName(e.target.value)} placeholder="e.g. Monthly server patching" />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-bold text-muted">Default task title</label>
                <AppInput required value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. [MAINTENANCE] patch production servers" />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-bold text-muted">Default description</label>
                <textarea
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Steps to execute…"
                  className={`w-full min-h-[80px] p-2 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-theme-btn-primary transition-colors resize-y ${ "theme-card-structural text-foreground" }`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <AppButton type="button" variant="outline" onClick={() => setIsCreating(false)} className="text-danger border-danger/30 hover:bg-danger/10 hover:border-danger hover:text-danger">Discard</AppButton>
                <AppButton type="submit" variant="primary" disabled={isSubmitting}>{isSubmitting ? "Saving..." : "Save Template"}</AppButton>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {isLoading ? (
              <div className="flex py-8 w-full items-center justify-center"><ChandakLoader size="sm" subtitle="Loading templates…" /></div>
            ) : templates.length === 0 && !isCreating ? (
              <div className="p-8 text-center border rounded-xl border-border dark:border-border text-muted text-sm">
                No templates found in this workspace. Create one above!
              </div>
            ) : (
              templates.map(t => (
                <div key={t.id} className={`p-4 rounded-xl flex justify-between items-center ${"theme-card-structural "}`}>
                  <div>
                    <h4 className="font-bold text-sm">{t.template_name}</h4>
                    <p className="text-xs text-muted truncate max-w-md mt-0.5">{t.subject}</p>
                  </div>
                  {canDelete && (
                    <AppButton aria-label="Delete" variant="secondary" onClick={() => handleDelete(t.id)} className="p-2 text-danger hover:bg-danger/10 rounded-lg transition-colors">
                      <Trash2 className="h-4 w-4" />
                    </AppButton>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </AppCard>
    </div>
  );
}

