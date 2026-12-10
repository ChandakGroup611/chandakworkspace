"use client";

import React from "react";
import { resolveProjectBudgetAreas } from "@/lib/budget/areas";
import { fmtArea, fmtPct } from "@/lib/budget/format";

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
    label: "1. Total Carpet Area For Sale",
    unit: "sft",
    calcHint: "A − Commitments",
  },
  {
    key: "sold_pct",
    label: "2. % of Carpet Area Sold",
    unit: "%",
    calcHint: "Sold ÷ For Sale × 100",
  },
  {
    key: "available_area",
    label: "3. Available",
    unit: "sft",
    calcHint: "For Sale − Sold",
  },
  {
    key: "available_pct",
    label: "4. % Available Carpet Area",
    unit: "%",
    calcHint: "Available ÷ For Sale × 100",
  },
];

function strVal(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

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

  const formatMetric = (unit: "sft" | "%", v: number | null) => {
    if (v == null) return "—";
    return unit === "%" ? fmtPct(v) : `${fmtArea(v)} sft`;
  };

  return (
    <div style={{ marginTop: 16, marginBottom: 16 }}>
      <div
        className="flex flex-wrap items-center justify-between gap-2"
        style={{ marginBottom: 8 }}
      >
        <div>
          <h3 style={{ margin: 0 }}>Project budget areas (Auto-calculated or manual)</h3>
          <p className="sub" style={{ margin: "2px 0 0" }}>
            Fields 2, 3, and 4 calculate automatically from Total Carpet Area For Sale and Sold area.
            Type any number to override manually, or click Use auto to return to calculation.
          </p>
        </div>
      </div>

      <div className="scroll">
        <table className="mg-grid">
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} className="n" style={{ minWidth: 185 }}>
                  <div>{c.label}</div>
                  <div className="sub" style={{ fontWeight: 400, fontSize: 11 }}>
                    {c.unit === "%" ? "%" : "sq.ft."} · {c.calcHint}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {COLUMNS.map((col) => {
                const raw = strVal(areas[col.key]);
                const meta = autoMap[col.key];
                const autoDisplay =
                  meta.val == null
                    ? ""
                    : col.unit === "%"
                      ? String(meta.val)
                      : String(meta.val);
                const formattedAuto = formatMetric(col.unit, meta.val);

                return (
                  <td key={col.key} style={{ verticalAlign: "top", padding: "8px 6px" }}>
                    <div className="flex flex-col gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        className="amt"
                        aria-label={col.label}
                        disabled={!editable}
                        value={raw}
                        placeholder={autoDisplay || "0"}
                        onChange={(e) => onFieldChange(col.key, e.target.value)}
                        onBlur={(e) => onFieldCommit?.(col.key, e.currentTarget.value)}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                        {meta.manual ? (
                          <>
                            <span className="chip">Manual</span>
                            <span className="sub">Auto: {formattedAuto}</span>
                            {editable && (
                              <button
                                type="button"
                                className="link"
                                style={{ fontSize: 11 }}
                                onClick={() => {
                                  onFieldChange(col.key, "");
                                  onFieldCommit?.(col.key, "");
                                }}
                              >
                                Use auto
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="chip good">Auto</span>
                            <span className="font-medium text-foreground">{formattedAuto}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
