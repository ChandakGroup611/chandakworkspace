import crypto from "crypto";

export const DEFAULT_TENANT_ID = "00000000-0000-0000-0000-000000000001";

export interface TenantConfig {
  id: string;
  slug: string;
  name: string;
  brandName: string;
  primaryDomain: string;
  siteUrl: string;
  supportEmail: string;
  timezone: string;
  locale: string;
  currency: string;
  allowedDomains: string[];
  features: Record<string, boolean>;
}

const TENANT_CACHE_TTL_MS = 60_000;
const tenantCache = new Map<string, { value: TenantConfig; expiresAt: number }>();

export function invalidateTenantConfigCache(tenantId?: string) {
  if (tenantId) tenantCache.delete(tenantId);
  else tenantCache.clear();
}

export function getDefaultTenantConfig(): TenantConfig {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://chandakgroup.tech").replace(/\/+$/, "");
  let derivedDomain = "chandakgroup.tech";
  try {
    derivedDomain = new URL(siteUrl).hostname;
  } catch {
    derivedDomain = "chandakgroup.tech";
  }

  return {
    id: DEFAULT_TENANT_ID,
    slug: "chandak-group",
    name: process.env.DEFAULT_TENANT_NAME || "Chandak Group",
    brandName: process.env.NEXT_PUBLIC_BRAND_NAME || "Chandak Workspace",
    primaryDomain: derivedDomain,
    siteUrl,
    supportEmail: process.env.DEFAULT_SUPPORT_EMAIL || `notifications@${derivedDomain}`,
    timezone: process.env.DEFAULT_TENANT_TIMEZONE || "Asia/Kolkata",
    locale: process.env.DEFAULT_TENANT_LOCALE || "en-IN",
    currency: process.env.DEFAULT_TENANT_CURRENCY || "INR",
    allowedDomains: [derivedDomain],
    features: {
      scim_enabled: true,
      webhooks_enabled: true,
      openapi_enabled: true,
    },
  };
}

export function normalizeSiteUrl(raw: string | null | undefined, fallback = "https://chandakgroup.tech"): string {
  const candidate = String(raw || "").trim().replace(/\/+$/, "");
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate.startsWith("http") ? candidate : `https://${candidate}`);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return fallback;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return fallback;
  }
}

export function isValidIanaTimeZone(tz: string): boolean {
  const clean = String(tz || "").trim();
  if (!clean) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean });
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates outbound webhook URLs against non-HTTP(S) schemes and SSRF private/link-local targets.
 */
export function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (a === 10 || a === 127 || a === 0) return false;
      if (a === 169 && b === 254) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 168) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildTenantUrl(path: string, siteUrl?: string): string {
  const base = (siteUrl || getDefaultTenantConfig().siteUrl).replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}

export function signWebhookPayload(secret: string, timestampSec: string, rawBody: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest("hex");
}

export function verifyWebhookSignature(
  secret: string,
  timestampSec: string,
  rawBody: string,
  signatureHeader: string
): boolean {
  const expected = signWebhookPayload(secret, timestampSec, rawBody);
  const cleaned = String(signatureHeader || "").replace(/^v1=/i, "").trim();
  if (!cleaned || cleaned.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(cleaned), Buffer.from(expected));
}

export async function getTenantConfig(tenantId: string = DEFAULT_TENANT_ID): Promise<TenantConfig> {
  const key = tenantId || DEFAULT_TENANT_ID;
  const cached = tenantCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const fallback = getDefaultTenantConfig();
  try {
    const { supabaseAdmin } = await import("@/lib/supabase/service_role");
    const { data, error } = await supabaseAdmin
      .from("tenants")
      .select("id, slug, name, brand_name, primary_domain, site_url, support_email, timezone, locale, currency, allowed_domains, features")
      .eq("id", key)
      .eq("is_active", true)
      .maybeSingle();

    if (error || !data) {
      return fallback;
    }

    const normalized: TenantConfig = {
      id: data.id,
      slug: data.slug || fallback.slug,
      name: data.name || fallback.name,
      brandName: data.brand_name || fallback.brandName,
      primaryDomain: data.primary_domain || fallback.primaryDomain,
      siteUrl: normalizeSiteUrl(data.site_url, fallback.siteUrl),
      supportEmail: data.support_email || fallback.supportEmail,
      timezone: isValidIanaTimeZone(data.timezone) ? data.timezone : fallback.timezone,
      locale: data.locale || fallback.locale,
      currency: data.currency || fallback.currency,
      allowedDomains: Array.isArray(data.allowed_domains)
        ? data.allowed_domains.map((d: unknown) => String(d).toLowerCase()).filter(Boolean)
        : fallback.allowedDomains,
      features:
        data.features && typeof data.features === "object" && !Array.isArray(data.features)
          ? (data.features as Record<string, boolean>)
          : fallback.features,
    };

    tenantCache.set(key, { value: normalized, expiresAt: Date.now() + TENANT_CACHE_TTL_MS });
    return normalized;
  } catch {
    return fallback;
  }
}

export async function resolveUserTenantId(userId: string): Promise<string> {
  try {
    const { supabaseAdmin } = await import("@/lib/supabase/service_role");
    const { data } = await supabaseAdmin
      .from("user_master")
      .select("tenant_id")
      .eq("id", userId)
      .maybeSingle();
    return data?.tenant_id || DEFAULT_TENANT_ID;
  } catch {
    return DEFAULT_TENANT_ID;
  }
}
