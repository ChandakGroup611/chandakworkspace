/** Shared AMC & Subscription duration and monthly cost amortization calculations. */

const FREQUENCY_MONTHS: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  "semi-annual": 6,
  "half-yearly": 6,
  "half yearly": 6,
  annual: 12,
  "annual / yearly": 12,
  yearly: 12,
  "multi-year": 24,
};

function parseDateParts(value?: string | null): [number, number, number] | null {
  if (!value) return null;
  const iso = String(value).trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return [y, m, d];
}

function frequencyMonths(billingFrequency?: string | null): number {
  const key = String(billingFrequency || "").trim().toLowerCase();
  if (FREQUENCY_MONTHS[key]) return FREQUENCY_MONTHS[key];
  if (key.includes("month")) return 1;
  if (key.includes("quarter")) return 3;
  if (key.includes("semi") || key.includes("half")) return 6;
  if (key.includes("multi")) return 24;
  return 12;
}

/**
 * Calculates total contract duration in months using Purchase Date and Renewal / Expiry Date.
 * Falls back to billing frequency only when either date is absent.
 */
export function calculateContractMonths(
  purchaseDate?: string | null,
  expiryDate?: string | null,
  billingFrequency?: string | null
): number {
  const start = parseDateParts(purchaseDate);
  const end = parseDateParts(expiryDate);
  if (start && end) {
    const [sy, sm, sd] = start;
    const [ey, em, ed] = end;
    const monthSpan = (ey - sy) * 12 + (em - sm);
    // Include end month when it spans nearly a full extra month (e.g. Jan 01 -> Dec 31 = 12 months).
    const fullEndBonus = ed - sd >= 25 ? 1 : 0;
    return Math.max(1, monthSpan + fullEndBonus);
  }
  return frequencyMonths(billingFrequency);
}

/**
 * Computes amortized per-month cost from Purchase Date to Renewal / Expiry Date.
 * Date-based calculation always supersedes stale stored values when both dates exist.
 */
export function calculateAmcMonthlyBreakdown({
  cost,
  purchaseDate,
  expiryDate,
  billingFrequency,
  storedMonthly,
}: {
  cost: number | string | null | undefined;
  purchaseDate?: string | null;
  expiryDate?: string | null;
  billingFrequency?: string | null;
  storedMonthly?: number | string | null;
}): { months: number; monthlyCost: number } {
  const numericCost = Number(cost) || 0;
  if (numericCost <= 0) return { months: 0, monthlyCost: 0 };

  const hasBothDates = Boolean(parseDateParts(purchaseDate) && parseDateParts(expiryDate));
  const months = calculateContractMonths(purchaseDate, expiryDate, billingFrequency);

  if (hasBothDates) {
    return {
      months,
      monthlyCost: Number((numericCost / months).toFixed(2)),
    };
  }

  const stored = Number(storedMonthly) || 0;
  if (stored > 0) {
    return {
      months,
      monthlyCost: Number(stored.toFixed(2)),
    };
  }

  return {
    months,
    monthlyCost: Number((numericCost / months).toFixed(2)),
  };
}
