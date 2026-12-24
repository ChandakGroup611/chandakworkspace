"use client";

import React from "react";
import { resolveProjectBudgetAreas } from "@/lib/budget/areas";

export type ProjectBudgetAreaKey =
  | "total_carpet_for_sale"
  | "sold_pct"
  | "available_area"
  | "available_pct";

export interface ProjectBudgetAreasPanelProps {
  areas: Record<string, unknown>;
  commitments?: { name?: string; area?: unknown }[];
  dbNetSaleCarpet?: number | null;
  editable?: boolean;
  onFieldChange: (key: ProjectBudgetAreaKey, rawValue: string) => void;
  onFieldCommit?: (key: ProjectBudgetAreaKey, rawValue: string) => void;
}

const COLUMNS: {
  key: ProjectBudgetAreaKey;
  label: string;
  unit: "sft" | "%";
  calcHint: string;
}[] = [
  {
    key: "total_carpet_for_sale",
    label: "Total Carpet Area For Sale",
    unit: "sft",
    calcHint: "Auto: Total carpet area − Commitments",
  },
  {
    key: "sold_pct",
    label: "% of Carpet Area Sold",
    unit: "%",
    calcHint: "Auto: Sold ÷ For Sale × 100",
  },
  {
    key: "available_area",
    label: "Available",
    unit: "sft",
    calcHint: "Auto: For Sale − Sold",
  },
  {
    key: "available_pct",
    label: "% Available Carpet Area",
    unit: "%",
    calcHint: "Auto: Available ÷ For Sale × 100",
  },
];

function strVal(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

/**
 * Renders the 4 Project budget area fields inline inside `.wz-areas` / `.row`
 * matching the surrounding area input format, with live auto-calculation and
 * optional manual override + one-click reset back to Auto.
 */
export function ProjectBudgetAreasPanel({
  areas,
  commitments,
  dbNetSaleCarpet,
  editable = true,
  onFieldChange,
  onFieldCommit,
}: ProjectBudgetAreasPanelProps) {
  const merged = React.useMemo(
    () => (commitments ? { ...areas, commitments } : areas),
    [areas, commitments]
  );

  const resolved = React.useMemo(
    () => resolveProjectBudgetAreas(merged, dbNetSaleCarpet),
    [merged, dbNetSaleCarpet]
  );

  const autoMap: Record<ProjectBudgetAreaKey, { val: number | null; manual: boolean }> = {
    total_carpet_for_sale: {
      val: resolved.calculatedForSale,
      manual: resolved.isForSaleManual,
    },
    sold_pct: {
      val: resolved.calculatedSoldPct,
      manual: resolved.isSoldPctManual,
    },
    available_area: {
      val: resolved.calculatedAvailableArea,
      manual: resolved.isAvailableManual,
    },
    available_pct: {
      val: resolved.calculatedAvailablePct,
      manual: resolved.isAvailablePctManual,
    },
  };

  return (
    <>
      {COLUMNS.map((col) => {
        const raw = strVal(areas[col.key]);
        const meta = autoMap[col.key];
        const autoDisplay = meta.val == null ? "" : String(meta.val);

        return (
          <label key={col.key} title={col.calcHint}>
            <span className="flex items-center justify-between gap-1.5">
              <span>
                {col.label} ({col.unit})
              </span>
              {meta.manual ? (
                editable ? (
                  <button
                    type="button"
                    className="link"
                    style={{ fontSize: 11, fontWeight: 600 }}
                    title={`Currently manual override. Click to reset to ${col.calcHint}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onFieldChange(col.key, "");
                      onFieldCommit?.(col.key, "");
                    }}
                  >
                    Auto reset
                  </button>
                ) : (
                  <span style={{ fontSize: 11, color: "var(--muted)" }}>Manual</span>
                )
              ) : (
                <span style={{ fontSize: 11, color: "var(--muted)" }}>Auto</span>
              )}
            </span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={`${col.label} (${col.unit})`}
              disabled={!editable}
              value={raw}
              placeholder={autoDisplay || "0"}
              onChange={(e) => onFieldChange(col.key, e.target.value)}
              onBlur={(e) => onFieldCommit?.(col.key, e.currentTarget.value)}
            />
          </label>
        );
      })}
    </>
  );
}
