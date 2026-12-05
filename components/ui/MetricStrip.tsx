"use client";

import React from "react";
import { cn } from "@/lib/utils";

export type MetricTone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";

export interface MetricItem {
  id: string;
  label: string;
  value: React.ReactNode;
  sublabel?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: MetricTone;
  active?: boolean;
  onClick?: () => void;
}

interface MetricStripProps {
  items: MetricItem[];
  columns?: 2 | 3 | 4 | 5 | 6;
  className?: string;
}

const TONE_ICON_STYLE: Record<MetricTone, string> = {
  neutral: "bg-sunken text-subtle border-border",
  accent: "bg-accent-soft text-accent-soft-text border-border-active",
  info: "bg-info-soft text-info-text border-info-border",
  success: "bg-success-soft text-success-text border-success-border",
  warning: "bg-warning-soft text-warning-text border-warning-border",
  danger: "bg-danger-soft text-danger-text border-danger-border",
};

const TONE_LABEL_STYLE: Record<MetricTone, string> = {
  neutral: "text-muted",
  accent: "text-accent-soft-text",
  info: "text-info-text",
  success: "text-success-text",
  warning: "text-warning-text",
  danger: "text-danger-text",
};

const TONE_ACTIVE_BORDER: Record<MetricTone, string> = {
  neutral: "border-border-active ring-1 ring-ring/30",
  accent: "border-primary ring-1 ring-primary/35",
  info: "border-info-border ring-1 ring-info/35",
  success: "border-success-border ring-1 ring-success/35",
  warning: "border-warning-border ring-1 ring-warning/35",
  danger: "border-danger-border ring-1 ring-danger/35",
};

const GRID_COLS: Record<number, string> = {
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5",
  6: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
};

/**
 * Unified summary / workflow KPI card strip positioned below UniversalFilterBar (Row 4).
 * Replaces ad-hoc KPI grids while preserving semantic status accents cleanly across all 9 themes.
 */
export function MetricStrip({ items, columns, className }: MetricStripProps) {
  const cols = columns || (items.length <= 3 ? 3 : items.length === 5 ? 5 : items.length >= 6 ? 6 : 4);

  return (
    <div data-uds="true" className={cn("grid gap-3", GRID_COLS[cols] || GRID_COLS[4], className)}>
      {items.map((item) => {
        const tone = item.tone || "neutral";
        const baseClasses = cn(
          "flex flex-col justify-between gap-2 rounded-[var(--radius-card)] border bg-surface p-3.5 text-left shadow-2xs transition-colors min-w-0",
          item.active ? TONE_ACTIVE_BORDER[tone] : "border-border",
          item.onClick && "cursor-pointer hover:border-border-active"
        );

        const body = (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className={cn("text-xs font-semibold leading-snug line-clamp-2", TONE_LABEL_STYLE[tone])}>
                {item.label}
              </div>
              {item.icon && (
                <div
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
                    TONE_ICON_STYLE[tone]
                  )}
                >
                  {item.icon}
                </div>
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="text-lg sm:text-xl font-semibold tracking-tight text-heading tabular-nums break-words">
                {item.value}
              </div>
              {item.sublabel && (
                <div className="text-[11.5px] text-muted leading-snug line-clamp-1">{item.sublabel}</div>
              )}
            </div>
          </>
        );

        if (item.onClick) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-pressed={Boolean(item.active)}
              className={baseClasses}
            >
              {body}
            </button>
          );
        }

        return (
          <div key={item.id} className={baseClasses}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
