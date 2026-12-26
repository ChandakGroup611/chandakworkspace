"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, GripVertical, Lock, RotateCcw, Search, X } from "lucide-react";
import type { DmsColumnPrefItem } from "@/lib/actions/dms-column-prefs";

export interface DmsColumnMeta {
  key: string;
  label: string;
  type: "system" | "index";
  groupName?: string;
}

interface DmsColumnsPopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
  columns: DmsColumnMeta[];
  layout: DmsColumnPrefItem[];
  scope: "default" | "folder";
  hasFolder: boolean;
  hasFolderOverride: boolean;
  saving: boolean;
  onScopeChange: (scope: "default" | "folder") => void;
  onToggle: (key: string, visible: boolean) => void;
  onMove: (key: string, delta: -1 | 1) => void;
  onReorder: (sourceKey: string, targetKey: string) => void;
  onShowAll: () => void;
  onMinimal: () => void;
  onReset: () => void;
  onSave: () => void;
}

export function DmsColumnsPopover({
  open,
  onClose,
  anchorRef,
  columns,
  layout,
  scope,
  hasFolder,
  hasFolderOverride,
  saving,
  onScopeChange,
  onToggle,
  onMove,
  onReorder,
  onShowAll,
  onMinimal,
  onReset,
  onSave,
}: DmsColumnsPopoverProps) {
  const [search, setSearch] = useState("");
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [portalStyle, setPortalStyle] = useState<React.CSSProperties | null>(null);

  const metaByKey = useMemo(() => {
    const map = new Map<string, DmsColumnMeta>();
    for (const col of columns) map.set(col.key, col);
    return map;
  }, [columns]);

  const orderedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return layout
      .map((item, idx) => ({ item, idx, meta: metaByKey.get(item.key) }))
      .filter((entry): entry is { item: DmsColumnPrefItem; idx: number; meta: DmsColumnMeta } => {
        if (!entry.meta) return false;
        if (!q) return true;
        return (
          entry.meta.label.toLowerCase().includes(q) ||
          (entry.meta.groupName || "").toLowerCase().includes(q)
        );
      });
  }, [layout, metaByKey, search]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const updatePosition = () => {
      if (typeof window === "undefined") return;
      if (window.innerWidth < 640 || !anchorRef?.current) {
        setPortalStyle(null);
        return;
      }
      const rect = anchorRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = 340;
      const margin = 12;
      const right = Math.max(margin, vw - rect.right);
      const clampedRight = Math.min(right, Math.max(margin, vw - width - margin));
      const spaceBelow = vh - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      if (spaceBelow >= 280 || spaceBelow >= spaceAbove) {
        setPortalStyle({
          position: "fixed",
          top: Math.max(margin, rect.bottom + 6),
          right: clampedRight,
          bottom: "auto",
          left: "auto",
          width,
          maxHeight: Math.min(540, Math.max(240, spaceBelow)),
        });
      } else {
        setPortalStyle({
          position: "fixed",
          bottom: Math.max(margin, vh - rect.top + 6),
          right: clampedRight,
          top: "auto",
          left: "auto",
          width,
          maxHeight: Math.min(540, Math.max(240, spaceAbove)),
        });
      }
    };
    updatePosition();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, onClose, anchorRef]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <>
      <button
        type="button"
        aria-label="Close customize columns menu"
        tabIndex={-1}
        className="fixed inset-0 z-[90] bg-black/25 sm:bg-transparent"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Customize columns"
        style={portalStyle ?? undefined}
        className="fixed inset-x-3 bottom-3 max-h-[calc(100dvh-2rem)] z-[95] flex flex-col rounded-xl border border-border bg-elevated shadow-xl overflow-hidden text-xs"
      >
        <div className="p-3 border-b border-border bg-surface space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground leading-tight">Customize columns</h3>
              <p className="text-[11px] text-muted-foreground">
                {scope === "folder"
                  ? hasFolderOverride
                    ? "Saved for this folder"
                    : "Overrides your default for this folder"
                  : "Saved per user across all folders"}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-sunken hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {hasFolder && (
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-sunken p-1">
              <button
                type="button"
                onClick={() => onScopeChange("default")}
                className={`px-2 py-1.5 rounded-md font-semibold text-[11px] transition-colors cursor-pointer ${
                  scope === "default"
                    ? "bg-surface text-primary shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                All folders (default)
              </button>
              <button
                type="button"
                onClick={() => onScopeChange("folder")}
                className={`px-2 py-1.5 rounded-md font-semibold text-[11px] transition-colors cursor-pointer ${
                  scope === "folder"
                    ? "bg-surface text-primary shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                This folder only
              </button>
            </div>
          )}

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search system or index columns…"
              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-border bg-surface text-xs text-foreground focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5 bg-surface/40">
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-border bg-sunken text-muted-foreground">
            <Lock className="h-3 w-3 shrink-0" />
            <span className="flex-1 truncate font-medium">Checkbox · # · Doc name</span>
            <span className="px-1.5 py-0.5 rounded-full bg-surface text-[10px] font-semibold border border-border">
              Pinned left
            </span>
          </div>

          {orderedRows.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground">No matching columns.</p>
          ) : (
            orderedRows.map(({ item, idx, meta }) => (
              <div
                key={item.key}
                draggable={!search.trim()}
                onDragStart={() => setDragKey(item.key)}
                onDragEnd={() => {
                  setDragKey(null);
                  setDragOverKey(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragKey && dragKey !== item.key) setDragOverKey(item.key);
                }}
                onDragLeave={() => {
                  if (dragOverKey === item.key) setDragOverKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragKey && dragKey !== item.key) {
                    onReorder(dragKey, item.key);
                  }
                  setDragKey(null);
                  setDragOverKey(null);
                }}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border bg-surface transition-colors ${
                  dragOverKey === item.key
                    ? "border-primary bg-accent-soft"
                    : dragKey === item.key
                    ? "border-primary/40 opacity-60"
                    : "border-border"
                }`}
              >
                <span
                  className="text-muted-foreground/70 cursor-grab active:cursor-grabbing shrink-0"
                  title="Drag to reorder"
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </span>
                <input
                  type="checkbox"
                  checked={item.visible}
                  onChange={(e) => onToggle(item.key, e.target.checked)}
                  aria-label={`Toggle ${meta.label}`}
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                />
                <span
                  className="flex-1 min-w-0 truncate font-medium text-foreground"
                  title={meta.groupName ? `${meta.groupName}: ${meta.label}` : meta.label}
                >
                  {meta.label}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                    meta.type === "index"
                      ? "bg-accent-soft text-primary"
                      : "bg-sunken text-muted-foreground"
                  }`}
                >
                  {meta.type === "index" ? "Index" : "Sys"}
                </span>
                <div className="inline-flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMove(item.key, -1)}
                    aria-label={`Move ${meta.label} up`}
                    className="h-6 w-6 inline-flex items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-primary hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === layout.length - 1}
                    onClick={() => onMove(item.key, 1)}
                    aria-label={`Move ${meta.label} down`}
                    className="h-6 w-6 inline-flex items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-primary hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))
          )}

          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-border bg-sunken text-muted-foreground">
            <Lock className="h-3 w-3 shrink-0" />
            <span className="flex-1 truncate font-medium">Action</span>
            <span className="px-1.5 py-0.5 rounded-full bg-surface text-[10px] font-semibold border border-border">
              Pinned right
            </span>
          </div>
        </div>

        <div className="p-2.5 border-t border-border bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onShowAll}
              className="px-2 py-1 rounded-md border border-border bg-surface text-[11px] font-medium hover:bg-sunken cursor-pointer"
            >
              Show all
            </button>
            <button
              type="button"
              onClick={onMinimal}
              className="px-2 py-1 rounded-md border border-border bg-surface text-[11px] font-medium hover:bg-sunken cursor-pointer"
            >
              Minimal
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={saving}
              title="Reset to default"
              className="px-2 py-1 rounded-md border border-border bg-surface text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-sunken inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="px-3 py-1.5 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-[11px] font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save view"}
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
