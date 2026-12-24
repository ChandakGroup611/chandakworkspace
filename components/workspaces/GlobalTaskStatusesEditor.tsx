"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Loader2, Save } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { TaskStatusGroupsBoard } from "@/components/workspaces/TaskStatusGroupsBoard";
import {
  FALLBACK_STATUS_COLOR,
  STATUS_GROUPS,
  type CustomStatusItemInput,
  type StatusTemplateRecord,
} from "@/lib/tasks/status-category-meta";
import {
  getGlobalTaskStatusesConfigAction,
  saveGlobalTaskStatusesAction,
  saveTaskStatusTemplateAction,
} from "@/lib/actions/workspace-statuses";

export function GlobalTaskStatusesEditor({
  canEdit,
  onApplied,
}: {
  canEdit: boolean;
  onApplied?: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<CustomStatusItemInput[]>([]);
  const [templates, setTemplates] = useState<StatusTemplateRecord[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("current");
  const [savingTplOpen, setSavingTplOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  const loadConfig = async () => {
    setLoading(true);
    try {
      const res = await getGlobalTaskStatusesConfigAction();
      if (!res.ok) {
        toast.error(res.error || "Failed to load Task Status configuration.");
        return;
      }
      setItems(res.statuses || []);
      setTemplates(res.templates || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const handleApplyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    if (tplId === "current") return;
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setItems(
      (tpl.statuses || []).map((s) => ({
        name: String(s.name || "").trim().toUpperCase(),
        color: s.color || FALLBACK_STATUS_COLOR,
        category: s.category,
      }))
    );
  };

  const handleSaveAsTemplate = async () => {
    if (!tplName.trim()) {
      toast.warning("Enter a template name.");
      return;
    }
    setSavingTpl(true);
    try {
      const res = await saveTaskStatusTemplateAction({
        name: tplName.trim(),
        statuses: items.map((s) => ({
          name: s.name,
          color: s.color,
          category: s.category,
        })),
      });
      if (!res.ok || !res.template) {
        toast.error(res.error || "Failed to save template.");
        return;
      }
      setTemplates((prev) => [...prev.filter((t) => t.id !== res.template!.id), res.template!]);
      setSelectedTemplateId(res.template.id);
      setTplName("");
      setSavingTplOpen(false);
      toast.success("Status template saved.");
    } finally {
      setSavingTpl(false);
    }
  };

  const handleApplyChanges = async () => {
    setSaving(true);
    try {
      const ordered = STATUS_GROUPS.flatMap((g) => items.filter((it) => it.category === g.key));
      const res = await saveGlobalTaskStatusesAction({ statuses: ordered });
      if (!res.ok) {
        toast.error(res.error || "Failed to save global task statuses.");
        return;
      }
      toast.success("Global Task Statuses updated and synced across Workspace Tasks.");
      await loadConfig();
      onApplied?.();
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
        <ChandakLoader size="sm" subtitle="Loading global Task Statuses…" />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-surface overflow-hidden">
      <div className="grid grid-cols-1 md:grid-cols-[260px_1fr]">
        <div className="border-b md:border-b-0 md:border-r border-border bg-sunken/50 p-4 space-y-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-muted uppercase tracking-wide">
              Global Task Statuses
            </div>
            <p className="text-xs text-muted leading-relaxed">
              Changes apply globally to all Workspaces set to inherit defaults, KPI cards, Overdue checks, and Reopen rules.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted uppercase tracking-wide">
              Status template
            </label>
            <select
              disabled={!canEdit}
              value={selectedTemplateId}
              onChange={(e) => handleApplyTemplate(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground focus:outline-none focus:border-primary disabled:opacity-60"
            >
              <option value="current">Custom (Current global set)</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-border bg-surface p-3 space-y-2 text-[11.5px] text-muted">
            <div className="font-semibold text-foreground">Category behaviour</div>
            {STATUS_GROUPS.map((g) => (
              <div key={g.key}>
                <strong className="text-foreground">{g.label}:</strong> {g.impactSummary}
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <TaskStatusGroupsBoard
            items={items}
            readOnly={!canEdit}
            showReopenToggle
            onChange={setItems}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface px-4 py-3">
        <div>
          {savingTplOpen ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Template name…"
                className="h-8 w-44 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              />
              <AppButton type="button" size="sm" variant="primary" disabled={savingTpl} onClick={handleSaveAsTemplate}>
                {savingTpl ? "Saving…" : "Save"}
              </AppButton>
              <AppButton type="button" size="sm" variant="ghost" onClick={() => setSavingTplOpen(false)}>
                Cancel
              </AppButton>
            </div>
          ) : (
            <AppButton
              type="button"
              size="sm"
              variant="outline"
              disabled={!canEdit || items.length === 0}
              onClick={() => setSavingTplOpen(true)}
              leftIcon={<Save className="h-3.5 w-3.5" />}
            >
              Save as template
            </AppButton>
          )}
        </div>

        {canEdit && (
          <AppButton
            type="button"
            size="sm"
            variant="primary"
            disabled={saving}
            isLoading={saving}
            onClick={handleApplyChanges}
          >
            {saving ? "Applying…" : "Apply changes"}
          </AppButton>
        )}
      </div>
    </div>
  );
}
