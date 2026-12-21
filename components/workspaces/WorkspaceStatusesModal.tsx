"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Loader2,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import {
  DEFAULT_GROUP_COLOR,
  FALLBACK_STATUS_COLOR,
  PRESET_STATUS_COLORS,
  STATUS_GROUPS,
  type CustomStatusItemInput,
  type StatusCategory,
  type StatusTemplateRecord,
} from "@/lib/tasks/status-category-meta";
import {
  getWorkspaceStatusConfigAction,
  saveTaskStatusTemplateAction,
  saveWorkspaceCustomStatusesAction,
} from "@/lib/actions/workspace-statuses";

interface WorkspaceStatusesModalProps {
  open: boolean;
  workspaceId: string | null;
  workspaceName?: string;
  onClose: () => void;
  onApplied?: () => void;
}

export function WorkspaceStatusesModal({
  open,
  workspaceId,
  workspaceName,
  onClose,
  onApplied,
}: WorkspaceStatusesModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resolvedName, setResolvedName] = useState(workspaceName || "Workspace");
  const [inheritLabel, setInheritLabel] = useState("Inherit from parent / global");
  const [mode, setMode] = useState<"inherit" | "custom">("inherit");
  const [items, setItems] = useState<CustomStatusItemInput[]>([]);
  const [inheritedItems, setInheritedItems] = useState<CustomStatusItemInput[]>([]);
  const [templates, setTemplates] = useState<StatusTemplateRecord[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("current");

  // Inline "+ Add status" state per group
  const [addingGroup, setAddingGroup] = useState<StatusCategory | null>(null);
  const [newStatusName, setNewStatusName] = useState("");
  const [newStatusColor, setNewStatusColor] = useState(PRESET_STATUS_COLORS[0]);

  // Color picker popover index (global index across items)
  const [colorPickerIdx, setColorPickerIdx] = useState<number | null>(null);

  // Inline "Save as template" state
  const [savingTplOpen, setSavingTplOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  useEffect(() => {
    if (!open || !workspaceId) return;
    let active = true;
    setLoading(true);
    setAddingGroup(null);
    setColorPickerIdx(null);
    setSavingTplOpen(false);
    setSelectedTemplateId("current");

    getWorkspaceStatusConfigAction(workspaceId)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          toast.error(res.error || "Failed to load workspace statuses");
          return;
        }
        setResolvedName(res.workspaceName || workspaceName || "Workspace");
        setInheritLabel(res.inheritSourceLabel || "Inherit from parent / global");
        setMode(res.mode || "inherit");
        setItems(res.statuses || []);
        setInheritedItems(res.inheritedStatuses || []);
        setTemplates(res.templates || []);
      })
      .catch((err) => {
        if (active) toast.error(err?.message || "Failed to load statuses");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, workspaceId, workspaceName]);

  const displayedItems = mode === "inherit" ? inheritedItems : items;

  const handleModeChange = (nextMode: "inherit" | "custom") => {
    setMode(nextMode);
    if (nextMode === "custom" && items.length === 0 && inheritedItems.length > 0) {
      setItems(inheritedItems.map(({ name, color, category }) => ({ name, color, category })));
    }
  };

  const handleApplyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    if (tplId === "current") return;
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setMode("custom");
    setItems(
      (tpl.statuses || []).map((s) => ({
        name: String(s.name || "").trim().toUpperCase(),
        color: s.color || FALLBACK_STATUS_COLOR,
        category: s.category,
      }))
    );
  };

  const handleConfirmAddStatus = (category: StatusCategory) => {
    const clean = newStatusName.trim().toUpperCase();
    if (!clean) return;
    setMode("custom");
    setItems((prev) => [...prev, { name: clean, color: newStatusColor, category }]);
    setNewStatusName("");
    setAddingGroup(null);
  };

  const handleMoveWithinGroup = (globalIdx: number, direction: -1 | 1) => {
    const current = items[globalIdx];
    if (!current) return;
    const groupIndices = items
      .map((it, idx) => (it.category === current.category ? idx : -1))
      .filter((idx) => idx >= 0);
    const pos = groupIndices.indexOf(globalIdx);
    const targetPos = pos + direction;
    if (targetPos < 0 || targetPos >= groupIndices.length) return;
    const swapIdx = groupIndices[targetPos];
    const next = [...items];
    [next[globalIdx], next[swapIdx]] = [next[swapIdx], next[globalIdx]];
    setItems(next);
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
        statuses: displayedItems.map((s) => ({
          name: s.name,
          color: s.color,
          category: s.category,
        })),
      });
      if (!res.ok || !res.template) {
        toast.error(res.error || "Failed to save template.");
        return;
      }
      setTemplates((prev) => {
        const filtered = prev.filter((t) => t.id !== res.template!.id);
        return [...filtered, res.template!];
      });
      setSelectedTemplateId(res.template.id);
      setTplName("");
      setSavingTplOpen(false);
      toast.success("Status template saved.");
    } finally {
      setSavingTpl(false);
    }
  };

  const handleApplyChanges = async () => {
    if (!workspaceId) return;
    setSaving(true);
    try {
      const ordered = STATUS_GROUPS.flatMap((g) => items.filter((it) => it.category === g.key));
      const res = await saveWorkspaceCustomStatusesAction({
        workspaceId,
        mode,
        statuses: mode === "custom" ? ordered : [],
      });
      if (!res.ok) {
        toast.error(res.error || "Failed to update workspace statuses.");
        return;
      }
      toast.success(
        mode === "inherit"
          ? `Statuses set to inherit defaults for "${resolvedName}".`
          : `Custom statuses applied for "${resolvedName}".`
      );
      onApplied?.();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="w-full max-w-4xl max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="px-5 py-4 border-b border-border bg-surface shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-heading pr-6">
            <SlidersHorizontal className="h-4 w-4 text-primary shrink-0" />
            <span className="truncate">Edit {resolvedName} statuses</span>
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted">
            <ChandakLoader size="sm" />
            Loading status configuration…
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] flex-1 min-h-0 overflow-y-auto md:overflow-hidden">
            {/* Left Configuration Column */}
            <div className="border-b md:border-b-0 md:border-r border-border bg-sunken/50 p-5 space-y-5">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-muted uppercase tracking-wide">
                  Status type
                </div>
                <label className="flex items-start gap-2.5 rounded-lg p-2 cursor-pointer hover:bg-surface">
                  <input
                    type="radio"
                    name="ws-status-mode"
                    checked={mode === "inherit"}
                    onChange={() => handleModeChange("inherit")}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <span className="text-sm text-foreground">{inheritLabel}</span>
                </label>
                <label className="flex items-start gap-2.5 rounded-lg p-2 cursor-pointer hover:bg-surface">
                  <input
                    type="radio"
                    name="ws-status-mode"
                    checked={mode === "custom"}
                    onChange={() => handleModeChange("custom")}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <span className="text-sm font-medium text-foreground">Use custom statuses</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-muted uppercase tracking-wide">
                  Status template
                </label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleApplyTemplate(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground focus:outline-none focus:border-primary"
                >
                  <option value="current">Custom</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-lg border border-border bg-surface p-3 text-xs text-muted leading-relaxed">
                {mode === "inherit" ? (
                  <span>
                    Tasks in <strong className="text-foreground">{resolvedName}</strong> follow the parent workspace or global task statuses automatically.
                  </span>
                ) : (
                  <span>
                    Custom statuses apply strictly to <strong className="text-foreground">{resolvedName}</strong> (and child sub-workspaces set to inherit). Both <strong className="text-foreground">Done</strong> and <strong className="text-foreground">Closed</strong> statuses mark tasks completed.
                  </span>
                )}
              </div>
            </div>

            {/* Right Status Groups Column */}
            <div className="p-5 overflow-y-auto space-y-5 max-h-[62dvh]">
              {STATUS_GROUPS.map((group) => {
                const groupEntries = displayedItems
                  .map((item, globalIdx) => ({ item, globalIdx }))
                  .filter(({ item }) => item.category === group.key);

                return (
                  <div key={group.key} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-semibold text-foreground">{group.label}</span>
                        <span className="ml-2 text-[11px] text-muted">· {group.subtitle}</span>
                      </div>
                      {mode === "custom" && (
                        <AppButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => {
                            setAddingGroup(group.key);
                            setNewStatusName("");
                            setNewStatusColor(DEFAULT_GROUP_COLOR[group.key]);
                          }}
                          className="h-10 w-10 sm:h-7 sm:w-7 text-muted hover:text-foreground"
                          aria-label={`Add status to ${group.label}`}
                        >
                          <Plus className="h-4 w-4" />
                        </AppButton>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      {groupEntries.map(({ item, globalIdx }, posInGroup) => (
                        <div key={`${group.key}-${globalIdx}`} className="relative">
                          <div
                            className={`flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 ${
                              mode === "inherit" ? "bg-sunken/60 opacity-75" : "bg-surface"
                            }`}
                          >
                            <GripVertical className="h-4 w-4 text-muted shrink-0" aria-hidden />
                            <button
                              type="button"
                              disabled={mode === "inherit"}
                              onClick={() =>
                                setColorPickerIdx((prev) => (prev === globalIdx ? null : globalIdx))
                              }
                              style={{ backgroundColor: item.color }}
                              className="h-3.5 w-3.5 rounded-full shrink-0 border border-border shadow-xs ring-1 ring-border cursor-pointer disabled:cursor-default"
                              aria-label={`Pick color for ${item.name}`}
                            />
                            <input
                              type="text"
                              disabled={mode === "inherit"}
                              value={item.name}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setItems((prev) =>
                                  prev.map((row, idx) =>
                                    idx === globalIdx ? { ...row, name: val } : row
                                  )
                                );
                              }}
                              className="min-w-0 flex-1 bg-transparent text-xs font-semibold tracking-wide text-foreground focus:outline-none focus:bg-sunken/70 focus:px-1.5 focus:rounded disabled:cursor-default"
                            />
                            {mode === "custom" && (
                              <div className="flex items-center gap-1 shrink-0">
                                <AppButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  disabled={posInGroup === 0}
                                  onClick={() => handleMoveWithinGroup(globalIdx, -1)}
                                  className="h-10 w-10 sm:h-7 sm:w-7 text-muted hover:text-foreground"
                                  title="Move up"
                                  aria-label={`Move ${item.name} up`}
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </AppButton>
                                <AppButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  disabled={posInGroup === groupEntries.length - 1}
                                  onClick={() => handleMoveWithinGroup(globalIdx, 1)}
                                  className="h-10 w-10 sm:h-7 sm:w-7 text-muted hover:text-foreground"
                                  title="Move down"
                                  aria-label={`Move ${item.name} down`}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </AppButton>
                                <AppButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() =>
                                    setItems((prev) => prev.filter((_, idx) => idx !== globalIdx))
                                  }
                                  className="h-10 w-10 sm:h-7 sm:w-7 text-muted hover:bg-danger-soft hover:text-danger-text"
                                  title="Remove status"
                                  aria-label={`Remove ${item.name}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </AppButton>
                              </div>
                            )}
                          </div>

                          {mode === "custom" && colorPickerIdx === globalIdx && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-elevated p-2 shadow-sm">
                              {PRESET_STATUS_COLORS.map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  onClick={() => {
                                    setItems((prev) =>
                                      prev.map((row, idx) =>
                                        idx === globalIdx ? { ...row, color: hex } : row
                                      )
                                    );
                                    setColorPickerIdx(null);
                                  }}
                                  style={{ backgroundColor: hex }}
                                  className={`h-5 w-5 rounded-full border-2 ${
                                    item.color === hex ? "border-foreground scale-110" : "border-border"
                                  }`}
                                  aria-label={`Select color ${hex}`}
                                />
                              ))}
                              <button
                                type="button"
                                onClick={() => setColorPickerIdx(null)}
                                className="ml-auto text-[11px] text-muted hover:text-foreground px-1.5"
                              >
                                Close
                              </button>
                            </div>
                          )}
                        </div>
                      ))}

                      {mode === "custom" && addingGroup === group.key ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/50 bg-sunken/40 p-2">
                          <div className="flex items-center gap-1">
                            {PRESET_STATUS_COLORS.slice(0, 6).map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => setNewStatusColor(hex)}
                                style={{ backgroundColor: hex }}
                                className={`h-4 w-4 rounded-full border ${
                                  newStatusColor === hex ? "ring-2 ring-primary border-surface" : "border-border"
                                }`}
                                aria-label={`New status color ${hex}`}
                              />
                            ))}
                          </div>
                          <input
                            type="text"
                            autoFocus
                            value={newStatusName}
                            onChange={(e) => setNewStatusName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleConfirmAddStatus(group.key);
                              } else if (e.key === "Escape") {
                                setAddingGroup(null);
                              }
                            }}
                            placeholder={`New ${group.label.toLowerCase()} status…`}
                            className="h-8 flex-1 min-w-[140px] rounded border border-border bg-surface px-2.5 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
                          />
                          <AppButton
                            type="button"
                            size="sm"
                            variant="primary"
                            onClick={() => handleConfirmAddStatus(group.key)}
                            className="h-8 px-2.5 text-xs"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </AppButton>
                          <AppButton
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setAddingGroup(null)}
                            className="h-8 px-2 text-xs"
                          >
                            <X className="h-3.5 w-3.5" />
                          </AppButton>
                        </div>
                      ) : mode === "custom" ? (
                        <AppButton
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setAddingGroup(group.key);
                            setNewStatusName("");
                            setNewStatusColor(DEFAULT_GROUP_COLOR[group.key]);
                          }}
                          className="w-full justify-start text-xs text-muted hover:text-foreground"
                          leftIcon={<Plus className="h-3.5 w-3.5" />}
                        >
                          Add status
                        </AppButton>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface px-5 py-3 shrink-0">
          <div className="flex items-center gap-2">
            {savingTplOpen ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="Template name…"
                  className="h-8 w-44 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                />
                <AppButton
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={savingTpl}
                  onClick={handleSaveAsTemplate}
                  className="h-8 text-xs"
                >
                  {savingTpl ? "Saving…" : "Save"}
                </AppButton>
                <AppButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSavingTplOpen(false)}
                  className="h-8 text-xs"
                >
                  Cancel
                </AppButton>
              </div>
            ) : (
              <AppButton
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || displayedItems.length === 0}
                onClick={() => setSavingTplOpen(true)}
                leftIcon={<Save className="h-3.5 w-3.5" />}
                className="text-xs"
              >
                Save as template
              </AppButton>
            )}
          </div>

          <div className="flex items-center gap-2">
            <AppButton type="button" size="sm" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </AppButton>
            <AppButton
              type="button"
              size="sm"
              variant="primary"
              onClick={handleApplyChanges}
              disabled={loading || saving}
              isLoading={saving}
            >
              {saving ? "Applying…" : "Apply changes"}
            </AppButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
