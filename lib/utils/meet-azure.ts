import crypto from "crypto";
import { supabaseAdmin } from "@/lib/supabase/service_role";

const SEAL_PREFIX = "enc1.";

function deriveIdentitySealKey(): Buffer {
  const master =
    process.env.IDENTITY_ENCRYPTION_KEY ||
    process.env.APP_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "";
  if (!master) {
    throw new Error("Server encryption key material is missing.");
  }
  return crypto.createHash("sha256").update(`chandak-identity-seal-v1:${master}`).digest();
}

/** Encrypts sensitive identity credentials with AES-256-GCM before persisting in DB. */
export function sealIdentitySecret(plaintext: string): string {
  const value = String(plaintext || "").trim();
  if (!value) return "";
  if (value.startsWith(SEAL_PREFIX)) return value;

  const key = deriveIdentitySealKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${SEAL_PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

/** Decrypts an AES-256-GCM sealed value (or passes through legacy plaintext safely on the server). */
export function unsealIdentitySecret(stored?: string | null): string {
  const raw = String(stored || "").trim();
  if (!raw) return "";
  if (!raw.startsWith(SEAL_PREFIX)) return raw;

  try {
    const parts = raw.slice(SEAL_PREFIX.length).split(".");
    if (parts.length !== 3) return "";
    const [ivB64, tagB64, dataB64] = parts;
    const key = deriveIdentitySealKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64url")), decipher.final()]).toString("utf8").trim();
  } catch {
    return "";
  }
}

export interface MeetAzureConfig {
  active: boolean;
  tenant_id: string;
  client_id: string;
  client_secret: string;
}

export interface IdentityAzureConfig {
  id?: string;
  is_active: boolean;
  tenant_id: string;
  client_id: string;
  client_secret_encrypted: string;
  authority_url: string;
  force_sso: boolean;
  auto_provision_users: boolean;
}

export interface ResolvedAzureCredentials {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  source: "identity" | "settings" | "env";
}

/** Reads central Microsoft Entra ID (Azure AD) configuration from identity_provider_config (server-only). */
export async function readIdentityAzureConfig(): Promise<IdentityAzureConfig | null> {
  const { data } = await supabaseAdmin
    .from("identity_provider_config")
    .select("id, is_active, tenant_id, client_id, client_secret_encrypted, authority_url, force_sso, auto_provision_users")
    .eq("provider_type", "AZURE_AD")
    .maybeSingle();

  if (!data) return null;
  const tenantId = unsealIdentitySecret(data.tenant_id);
  const clientId = unsealIdentitySecret(data.client_id);
  const clientSecret = unsealIdentitySecret(data.client_secret_encrypted);
  const authorityRaw = unsealIdentitySecret(data.authority_url);

  return {
    id: data.id,
    is_active: !!data.is_active,
    tenant_id: tenantId,
    client_id: clientId,
    client_secret_encrypted: clientSecret,
    authority_url: authorityRaw || "https://login.microsoftonline.com/common",
    force_sso: !!data.force_sso,
    auto_provision_users: !!data.auto_provision_users,
  };
}

/** Reads legacy Microsoft Azure / Teams config from core_module_settings (server-only). */
export async function readMeetAzure(): Promise<MeetAzureConfig | null> {
  const { data } = await supabaseAdmin
    .from("core_module_settings")
    .select("value_json")
    .eq("module_key", "meet")
    .eq("key", "meet_azure")
    .maybeSingle();

  const v = data?.value_json as Partial<MeetAzureConfig> | null | undefined;
  if (!v || typeof v !== "object") return null;
  return {
    active: !!v.active,
    tenant_id: String(v.tenant_id || "").trim(),
    client_id: String(v.client_id || "").trim(),
    client_secret: String(v.client_secret || "").trim(),
  };
}

/**
 * Resolves Microsoft Azure credentials across the entire workspace
 * (Identity SSO/Profile sync, Microsoft Teams, Outlook Calendar, Tickets, Messenger).
 * Priority: Central Identity Settings (`identity_provider_config`) -> Legacy Meet Settings -> Server Env.
 */
export async function getAzureCredentials(): Promise<ResolvedAzureCredentials | null> {
  try {
    const central = await readIdentityAzureConfig();
    if (central) {
      if (central.is_active && central.tenant_id && central.client_id && central.client_secret_encrypted) {
        return {
          tenantId: central.tenant_id,
          clientId: central.client_id,
          clientSecret: central.client_secret_encrypted,
          source: "identity",
        };
      }
      // Central configuration explicitly saved (even if paused/inactive) overrides legacy Meet keys
    } else {
      const legacyMeet = await readMeetAzure();
      if (legacyMeet?.active && legacyMeet.tenant_id && legacyMeet.client_id && legacyMeet.client_secret) {
        return {
          tenantId: legacyMeet.tenant_id,
          clientId: legacyMeet.client_id,
          clientSecret: legacyMeet.client_secret,
          source: "settings",
        };
      }
    }
  } catch {
    // Fall through to env fallback if DB lookup fails
  }

  const tenantId = (process.env.AZURE_TENANT_ID || process.env.MICROSOFT_TENANT_ID || "").trim();
  const clientId = (process.env.AZURE_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID || "").trim();
  const clientSecret = (process.env.AZURE_CLIENT_SECRET || process.env.MICROSOFT_CLIENT_SECRET || "").trim();
  if (tenantId && clientId && clientSecret) {
    return { tenantId, clientId, clientSecret, source: "env" };
  }
  return null;
}

/** Exchanges Azure app credentials for an application-only Microsoft Graph token + granted roles. */
export async function acquireMicrosoftGraphToken(
  overrideCreds?: { tenantId: string; clientId: string; clientSecret: string } | null
): Promise<{ token: string | null; roles: string[]; error?: string }> {
  const creds = overrideCreds ?? (await getAzureCredentials());
  if (!creds?.tenantId || !creds?.clientId || !creds?.clientSecret) {
    return { token: null, roles: [], error: "Microsoft Azure credentials are not configured." };
  }

  try {
    const res = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(creds.tenantId)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          grant_type: "client_credentials",
          scope: "https://graph.microsoft.com/.default",
        }),
        cache: "no-store",
      }
    );

    if (!res.ok) {
      let errorSummary = `Microsoft authentication rejected (${res.status}).`;
      try {
        const errJson = await res.json();
        if (errJson?.error) {
          errorSummary = `Microsoft auth error (${res.status}): ${String(errJson.error).slice(0, 60)}`;
        }
      } catch {
        // Do not surface raw response text in case upstream echoes sensitive parameters
      }
      return { token: null, roles: [], error: errorSummary };
    }

    const data = await res.json();
    const token = String(data?.access_token || "");
    if (!token) return { token: null, roles: [], error: "No access token returned by Microsoft Entra." };

    let roles: string[] = [];
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
      if (Array.isArray(payload.roles)) roles = payload.roles;
    } catch {
      // Non-fatal if token claims cannot be decoded
    }

    return { token, roles };
  } catch (err: any) {
    return { token: null, roles: [], error: err?.message || "Failed to contact Microsoft Entra." };
  }
}
