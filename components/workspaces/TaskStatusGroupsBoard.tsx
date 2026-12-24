"use client";

import React, { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import {
  DEFAULT_GROUP_COLOR,
  PRESET_STATUS_COLORS,
  STATUS_GROUPS,
  type CustomStatusItemInput,
  type StatusCategory,
} from "@/lib/tasks/status-category-meta";

interface TaskStatusGroupsBoardProps {
  items: CustomStatusItemInput[];
  readOnly?: boolean;
  showReopenToggle?: boolean;
  onChange: (updater: (prev: CustomStatusItemInput[]) => CustomStatusItemInput[]) => void;
  onEnsureCustomMode?: () => void;
}

export function TaskStatusGroupsBoard({
  items,
  readOnly = false,
  showReopenToggle = false,
  onChange,
  onEnsureCustomMode,
}: TaskStatusGroupsBoardProps) {
  const [addingGroup, setAddingGroup] = useState<StatusCategory | null>(null);
  const [newStatusName, setNewStatusName] = useState("");
  const [newStatusColor, setNewStatusColor] = useState(PRESET_STATUS_COLORS[0]);
  const [colorPickerIdx, setColorPickerIdx] = useState<number | null>(null);

  const handleConfirmAddStatus = (category: StatusCategory) => {
    const clean = newStatusName.trim().toUpperCase();
    if (!clean) return;
    onEnsureCustomMode?.();
    onChange((prev) => [...prev, { name: clean, color: newStatusColor, category }]);
    setNewStatusName("");
    setAddingGroup(null);
  };

  const handleMoveWithinGroup = (globalIdx: number, direction: -1 | 1) => {
    onChange((prev) => {
      const current = prev[globalIdx];
      if (!current) return prev;
      const groupIndices = prev
        .map((it, idx) => (it.category === current.category ? idx : -1))
        .filter((idx) => idx >= 0);
      const pos = groupIndices.indexOf(globalIdx);
      const targetPos = pos + direction;
      if (targetPos < 0 || targetPos >= groupIndices.length) return prev;
      const swapIdx = groupIndices[targetPos];
      const next = [...prev];
      [next[globalIdx], next[swapIdx]] = [next[swapIdx], next[globalIdx]];
      return next;
    });
  };

  return (
    <div className="space-y-5">
      {STATUS_GROUPS.map((group) => {
        const groupEntries = items
          .map((item, globalIdx) => ({ item, globalIdx }))
          .filter(({ item }) => item.category === group.key);

        return (
          <div key={group.key} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-foreground">{group.label}</span>
                <span className="ml-2 text-[11px] text-muted">· {group.subtitle}</span>
              </div>
              {!readOnly && (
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
                      readOnly ? "bg-sunken/60 opacity-75" : "bg-surface"
                    }`}
                  >
                    <GripVertical className="h-4 w-4 text-muted shrink-0" aria-hidden />
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        setColorPickerIdx((prev) => (prev === globalIdx ? null : globalIdx))
                      }
                      style={{ backgroundColor: item.color }}
                      className="h-3.5 w-3.5 rounded-full shrink-0 border border-border shadow-xs ring-1 ring-border cursor-pointer disabled:cursor-default"
                      aria-label={`Pick color for ${item.name}`}
                    />
                    <input
                      type="text"
                      disabled={readOnly}
                      value={item.name}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        onChange((prev) =>
                          prev.map((row, idx) =>
                            idx === globalIdx ? { ...row, name: val } : row
                          )
                        );
                      }}
                      className="min-w-0 flex-1 bg-transparent text-xs font-semibold tracking-wide text-foreground focus:outline-none focus:bg-sunken/70 focus:px-1.5 focus:rounded disabled:cursor-default"
                    />
                    {showReopenToggle &&
                      (group.key === "not_started" || group.key === "active") &&
                      !readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            onChange((prev) =>
                              prev.map((row, idx) => ({
                                ...row,
                                is_reopen: idx === globalIdx ? !row.is_reopen : false,
                              }))
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium border transition-colors shrink-0 ${
                            item.is_reopen
                              ? "border-info-border bg-info-soft text-info-text"
                              : "border-transparent text-muted hover:bg-sunken hover:text-foreground"
                          }`}
                          title="Use this status when a Done/Closed task is reopened"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{item.is_reopen ? "Reopen target" : "Set reopen"}</span>
                        </button>
                      )}
                    {!readOnly && (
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
                            onChange((prev) => prev.filter((_, idx) => idx !== globalIdx))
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

                  {!readOnly && colorPickerIdx === globalIdx && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-elevated p-2 shadow-sm">
                      {PRESET_STATUS_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            onChange((prev) =>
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

              {!readOnly && addingGroup === group.key ? (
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
              ) : !readOnly ? (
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
  );
}
