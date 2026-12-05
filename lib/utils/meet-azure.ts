import { supabaseAdmin } from "@/lib/supabase/service_role";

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
  return {
    id: data.id,
    is_active: !!data.is_active,
    tenant_id: String(data.tenant_id || "").trim(),
    client_id: String(data.client_id || "").trim(),
    client_secret_encrypted: String(data.client_secret_encrypted || "").trim(),
    authority_url: String(data.authority_url || "https://login.microsoftonline.com/common").trim(),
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
    if (central?.is_active && central.tenant_id && central.client_id && central.client_secret_encrypted) {
      return {
        tenantId: central.tenant_id,
        clientId: central.client_id,
        clientSecret: central.client_secret_encrypted,
        source: "identity",
      };
    }

    const legacyMeet = await readMeetAzure();
    if (legacyMeet?.active && legacyMeet.tenant_id && legacyMeet.client_id && legacyMeet.client_secret) {
      return {
        tenantId: legacyMeet.tenant_id,
        clientId: legacyMeet.client_id,
        clientSecret: legacyMeet.client_secret,
        source: "settings",
      };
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
      const txt = await res.text().catch(() => "");
      return { token: null, roles: [], error: `Microsoft auth failed (${res.status}): ${txt.slice(0, 140)}` };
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
