export type ConsultantScorecardTier =
  | "EXEMPLARY"
  | "ON_TRACK"
  | "NEEDS_ATTENTION"
  | "CRITICAL"
  | "NO_DATA";

const GFC_RELEASED_STATUSES = new Set([
  "GFC",
  "GFC_RELEASED",
  "APPROVED (GFC)",
  "SITE HANDED OVER",
]);

export function isGfcReleasedStatus(status: string | null | undefined): boolean {
  return GFC_RELEASED_STATUSES.has(String(status || "").trim().toUpperCase());
}

export function classifyConsultantScore(score: number, hasActivity: boolean): ConsultantScorecardTier {
  if (!hasActivity) return "NO_DATA";
  if (score >= 85) return "EXEMPLARY";
  if (score >= 65) return "ON_TRACK";
  if (score >= 45) return "NEEDS_ATTENTION";
  return "CRITICAL";
}
