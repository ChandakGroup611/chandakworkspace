import type { Areas } from "./data";

export interface ResolvedProjectAreas {
  totalCarpet: number | null;
  commitmentsTotal: number;
  calculatedForSale: number | null;
  totalCarpetForSale: number | null;
  isForSaleManual: boolean;

  soldArea: number | null;
  calculatedSoldPct: number | null;
  soldPct: number | null;
  isSoldPctManual: boolean;

  calculatedAvailableArea: number | null;
  availableArea: number | null;
  isAvailableManual: boolean;

  calculatedAvailablePct: number | null;
  availablePct: number | null;
  isAvailablePctManual: boolean;
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/,/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundPct(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function roundArea(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Resolves the 4 Project Budget Area metrics from a version's `areas` object
 * (JSONB or wizard string state), calculating fields 1-4 automatically while
 * honoring any manual overrides entered by the user.
 */
export function resolveProjectBudgetAreas(
  areasInput: Areas | Record<string, unknown> | null | undefined,
  dbNetSaleCarpet?: number | null
): ResolvedProjectAreas {
  const a = (areasInput ?? {}) as Record<string, unknown>;
  const commitments = Array.isArray(a.commitments) ? a.commitments : [];
  const commitmentsTotal = commitments.reduce((sum, item: any) => {
    const val = toFiniteNumber(item?.area);
    return sum + (val ?? 0);
  }, 0);

  const totalCarpet = toFiniteNumber(a.total_carpet);
  const soldArea = toFiniteNumber(a.sold_area);

  const calculatedForSale =
    totalCarpet != null
      ? roundArea(totalCarpet - commitmentsTotal)
      : toFiniteNumber(dbNetSaleCarpet);

  const manualForSale = toFiniteNumber(a.total_carpet_for_sale);
  const isForSaleManual = manualForSale != null;
  const totalCarpetForSale = isForSaleManual ? manualForSale : calculatedForSale;

  const calculatedSoldPct =
    totalCarpetForSale != null && totalCarpetForSale > 0 && soldArea != null
      ? roundPct((soldArea * 100) / totalCarpetForSale)
      : null;

  const manualSoldPct = toFiniteNumber(a.sold_pct);
  const isSoldPctManual = manualSoldPct != null;
  const soldPct = isSoldPctManual ? manualSoldPct : calculatedSoldPct;

  const calculatedAvailableArea =
    totalCarpetForSale != null ? roundArea(totalCarpetForSale - (soldArea ?? 0)) : null;

  const manualAvailableArea = toFiniteNumber(a.available_area);
  const isAvailableManual = manualAvailableArea != null;
  const availableArea = isAvailableManual ? manualAvailableArea : calculatedAvailableArea;

  const calculatedAvailablePct =
    totalCarpetForSale != null && totalCarpetForSale > 0 && availableArea != null
      ? roundPct((availableArea * 100) / totalCarpetForSale)
      : null;

  const manualAvailablePct = toFiniteNumber(a.available_pct);
  const isAvailablePctManual = manualAvailablePct != null;
  const availablePct = isAvailablePctManual ? manualAvailablePct : calculatedAvailablePct;

  return {
    totalCarpet,
    commitmentsTotal,
    calculatedForSale,
    totalCarpetForSale,
    isForSaleManual,
    soldArea,
    calculatedSoldPct,
    soldPct,
    isSoldPctManual,
    calculatedAvailableArea,
    availableArea,
    isAvailableManual,
    calculatedAvailablePct,
    availablePct,
    isAvailablePctManual,
  };
}
