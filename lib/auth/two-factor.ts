// Two-step sign-in (TOTP authenticator app) policy.
// External consultants must finish a second step after their password. Their sessions carry
// assurance level aal2 once they have; anything less is sent to /auth/two-factor.
export const TWO_FACTOR_ROLES = new Set(["CONSULTANT"]);

export function roleNeedsTwoFactor(designRole: unknown): boolean {
  return TWO_FACTOR_ROLES.has(String(designRole || "").toUpperCase());
}

export const TWO_FACTOR_PATH = "/auth/two-factor";
