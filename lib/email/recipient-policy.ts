import { supabaseAdmin } from "@/lib/supabase/service_role";
import { acquireMicrosoftGraphToken } from "@/lib/utils/meet-azure";
import { fetchMicrosoftUserByIdentifierDetailed } from "@/lib/auth/microsoft-graph";

export const CORPORATE_EMAIL_DOMAIN = "@chandakgroup.com";
export const DMS_EXTERNAL_SHARE_MODULE = "DMS_EXTERNAL_SHARE";

const EMAIL_SYNTAX_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const BLOCKED_TEST_DOMAINS = ["@adios.local", "@chandakgroup.tech"];

const GRAPH_TOKEN_TTL_MS = 10 * 60 * 1000;
const GRAPH_VERDICT_TTL_MS = 15 * 60 * 1000;

interface CachedGraphState {
  token: string | null;
  canVerifyDirectory: boolean;
  expiresAt: number;
}

interface CachedMsVerdict {
  ok: boolean;
  reason?: string;
  expiresAt: number;
}

interface UserMasterMailRecord {
  id: string;
  email: string;
  full_name: string | null;
  is_active: boolean;
  is_deleted: boolean;
  microsoft_id: string | null;
  user_principal_name: string | null;
  ms_account_enabled: boolean | null;
}

let cachedGraphState: CachedGraphState | null = null;
const msVerdictCache = new Map<string, CachedMsVerdict>();
let loggedMissingGraphConsent = false;

export interface RecipientEvaluationResult {
  allowed: string[];
  blocked: Array<{ email: string; reason: string }>;
}

/**
 * Splits a raw email address string or array into unique normalized lowercase emails.
 */
export function parseRecipientList(input: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(input) ? input : [input ?? ""];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const part of parts) {
    for (const piece of String(part || "").split(/[,;]/)) {
      const cleaned = piece.trim().toLowerCase();
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

/**
 * Returns true only if the address is a valid email ending with `@chandakgroup.com`.
 */
export function isCorporateEmailDomain(email: string): boolean {
  const normalized = String(email || "").trim().toLowerCase();
  if (!EMAIL_SYNTAX_RE.test(normalized)) return false;
  return normalized.endsWith(CORPORATE_EMAIL_DOMAIN);
}

/**
 * Returns true for permanent SMTP recipient failures (e.g. 550 User unknown / policy blocks)
 * that must stop retrying immediately rather than looping 5 attempts.
 */
export function isPermanentRecipientSmtpError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? "").toLowerCase();
  return (
    msg.includes("blocked by recipient policy") ||
    msg.includes("recipientnotfound") ||
    msg.includes("user unknown") ||
    msg.includes("does not exist") ||
    msg.includes("invalid recipient") ||
    msg.includes("mailbox unavailable") ||
    msg.includes("bad destination") ||
    msg.includes("5.1.1") ||
    msg.includes("5.1.10") ||
    msg.includes("5.4.1") ||
    /\b550\b/.test(msg)
  );
}

async function getCachedGraphVerificationContext(): Promise<{
  token: string | null;
  canVerifyDirectory: boolean;
}> {
  const now = Date.now();
  if (cachedGraphState && cachedGraphState.expiresAt > now) {
    return {
      token: cachedGraphState.token,
      canVerifyDirectory: cachedGraphState.canVerifyDirectory,
    };
  }

  try {
    const tok = await acquireMicrosoftGraphToken();
    const canVerify =
      Boolean(tok.token) &&
      tok.roles.some((r) => {
        const lower = String(r).toLowerCase();
        return lower === "user.read.all" || lower === "directory.read.all";
      });

    if (tok.token && !canVerify && !loggedMissingGraphConsent) {
      loggedMissingGraphConsent = true;
      console.warn(
        "[RecipientPolicy] Microsoft Graph token has no User.Read.All / Directory.Read.All admin consent yet; skipping live Entra ID lookup until granted."
      );
    }

    cachedGraphState = {
      token: tok.token,
      canVerifyDirectory: canVerify,
      expiresAt: now + GRAPH_TOKEN_TTL_MS,
    };
    return { token: tok.token, canVerifyDirectory: canVerify };
  } catch {
    cachedGraphState = {
      token: null,
      canVerifyDirectory: false,
      expiresAt: now + 60 * 1000,
    };
    return { token: null, canVerifyDirectory: false };
  }
}

async function verifyMicrosoft365Account(
  email: string,
  graphCtx: { token: string | null; canVerifyDirectory: boolean }
): Promise<{ ok: boolean; reason?: string }> {
  if (!graphCtx.canVerifyDirectory || !graphCtx.token) {
    return { ok: true };
  }

  const now = Date.now();
  const cached = msVerdictCache.get(email);
  if (cached && cached.expiresAt > now) {
    return { ok: cached.ok, reason: cached.reason };
  }

  const lookup = await fetchMicrosoftUserByIdentifierDetailed(graphCtx.token, email, {
    includeManager: false,
  });

  // Do not false-block valid corporate users on transient Graph errors or missing consent
  if (lookup.permissionDenied || lookup.status === 0 || lookup.status >= 500) {
    return { ok: true };
  }

  let verdict: CachedMsVerdict;
  if (!lookup.profile) {
    verdict = {
      ok: false,
      reason: "Email does not match any active Microsoft 365 account",
      expiresAt: now + GRAPH_VERDICT_TTL_MS,
    };
  } else if (lookup.profile.accountEnabled === false) {
    verdict = {
      ok: false,
      reason: "Microsoft 365 account is disabled",
      expiresAt: now + GRAPH_VERDICT_TTL_MS,
    };
  } else {
    verdict = {
      ok: true,
      expiresAt: now + GRAPH_VERDICT_TTL_MS,
    };
  }

  msVerdictCache.set(email, verdict);
  return { ok: verdict.ok, reason: verdict.reason };
}

async function loadUserMasterLookup(): Promise<Map<string, UserMasterMailRecord>> {
  const { data } = await supabaseAdmin
    .from("user_master")
    .select("id, email, full_name, is_active, is_deleted, microsoft_id, user_principal_name, ms_account_enabled")
    .limit(5000);

  const byEmail = new Map<string, UserMasterMailRecord>();
  for (const row of (data || []) as UserMasterMailRecord[]) {
    const key = String(row.email || "").trim().toLowerCase();
    if (!key) continue;
    const prev = byEmail.get(key);
    const rowIsActive = row.is_active === true && row.is_deleted === false;
    const prevIsActive = prev ? prev.is_active === true && prev.is_deleted === false : false;
    // If duplicate historical rows share an email, keep the active non-deleted record
    if (!prev || (rowIsActive && !prevIsActive)) {
      byEmail.set(key, row);
    }
  }
  return byEmail;
}

/**
 * Enforces Chandak Workspace corporate mail recipient policy:
 * - Default (all workspace/system/module emails & reports): requires valid `@chandakgroup.com`
 *   address, active & non-deleted `user_master` record with `ms_account_enabled !== false`, and
 *   active Microsoft 365 account match (auto-enforced once `User.Read.All` consent is active).
 * - External share mode (`allowExternalShare: true` for DMS external document shares only): allows
 *   external consultant/vendor emails while still blocking malformed, internal inactive/deleted,
 *   and synthetic test domains (`@adios.local`, `@chandakgroup.tech`).
 */
export async function evaluateEmailRecipients(
  emails: string | string[],
  options?: { allowExternalShare?: boolean }
): Promise<RecipientEvaluationResult> {
  const candidates = parseRecipientList(emails);
  if (candidates.length === 0) {
    return { allowed: [], blocked: [] };
  }

  const allowExternalShare = Boolean(options?.allowExternalShare);
  const byEmail = await loadUserMasterLookup();

  const needsGraphCheck = !allowExternalShare && candidates.some((e) => isCorporateEmailDomain(e));
  const graphCtx = needsGraphCheck
    ? await getCachedGraphVerificationContext()
    : { token: null, canVerifyDirectory: false };

  const allowed: string[] = [];
  const blocked: Array<{ email: string; reason: string }> = [];

  for (const email of candidates) {
    if (!EMAIL_SYNTAX_RE.test(email)) {
      blocked.push({ email, reason: "Invalid email syntax" });
      continue;
    }
    if (BLOCKED_TEST_DOMAINS.some((dom) => email.endsWith(dom))) {
      blocked.push({ email, reason: "Internal placeholder or test domain is not mailable" });
      continue;
    }

    const userRow = byEmail.get(email);

    if (allowExternalShare) {
      if (
        isCorporateEmailDomain(email) &&
        userRow &&
        (userRow.is_active !== true || userRow.is_deleted !== false || userRow.ms_account_enabled === false)
      ) {
        blocked.push({ email, reason: "Inactive or deleted corporate user" });
        continue;
      }
      allowed.push(email);
      continue;
    }

    if (!isCorporateEmailDomain(email)) {
      blocked.push({
        email,
        reason: `Only ${CORPORATE_EMAIL_DOMAIN} addresses may receive workspace emails`,
      });
      continue;
    }

    if (!userRow || userRow.is_active !== true || userRow.is_deleted !== false) {
      blocked.push({
        email,
        reason: "Recipient is inactive, deleted, or not registered in User Master",
      });
      continue;
    }

    if (userRow.ms_account_enabled === false) {
      blocked.push({ email, reason: "Microsoft 365 account is disabled in User Master" });
      continue;
    }

    const upn = String(userRow.user_principal_name || "").trim().toLowerCase();
    if (upn && !upn.endsWith(CORPORATE_EMAIL_DOMAIN)) {
      blocked.push({
        email,
        reason: `Linked Microsoft UPN (${upn}) is outside ${CORPORATE_EMAIL_DOMAIN}`,
      });
      continue;
    }

    const msCheck = await verifyMicrosoft365Account(email, graphCtx);
    if (!msCheck.ok) {
      blocked.push({
        email,
        reason: msCheck.reason || "Email does not match an active Microsoft 365 account",
      });
      continue;
    }

    allowed.push(email);
  }

  return { allowed, blocked };
}

/**
 * Resolves and filters `user_master` IDs to only active, non-deleted `@chandakgroup.com` users
 * who pass the corporate Microsoft recipient policy.
 */
export async function filterEligibleUserIdsForEmail(
  userIds: string[]
): Promise<Array<{ id: string; email: string; full_name: string }>> {
  const uniqueIds = Array.from(new Set(userIds.map((id) => String(id || "").trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const { data: users } = await supabaseAdmin
    .from("user_master")
    .select("id, email, full_name")
    .in("id", uniqueIds)
    .eq("is_active", true)
    .eq("is_deleted", false);

  const activeRows = (users || []).filter((u: any) => Boolean(u.email && String(u.email).trim()));
  if (activeRows.length === 0) return [];

  const { allowed } = await evaluateEmailRecipients(activeRows.map((u: any) => String(u.email)));
  const allowedSet = new Set(allowed);

  return activeRows
    .filter((u: any) => allowedSet.has(String(u.email).trim().toLowerCase()))
    .map((u: any) => ({
      id: String(u.id),
      email: String(u.email).trim().toLowerCase(),
      full_name: String(u.full_name || "Team"),
    }));
}
