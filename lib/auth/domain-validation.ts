export const ALLOWED_CORPORATE_EMAIL_DOMAIN = "chandakgroup.com";

/** Validates that a corporate email belongs strictly to @chandakgroup.com (rejecting external #EXT# guests and other domains). */
export function isAllowedCorporateEmail(email?: string | null): boolean {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized || normalized.includes("#ext#")) return false;
  return /^[^\s@]+@chandakgroup\.com$/.test(normalized);
}

export const CORPORATE_DOMAIN_ERROR =
  "Only @chandakgroup.com corporate email addresses are allowed.";
