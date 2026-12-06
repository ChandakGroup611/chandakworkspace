"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { getCachedUser } from "@/lib/auth/cached-user";
import { hasAnyPermission } from "@/lib/permissions";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import {
  getTenantConfig,
  invalidateTenantConfigCache,
  isSafeWebhookUrl,
  isValidIanaTimeZone,
  normalizeSiteUrl,
  resolveUserTenantId,
  type TenantConfig,
} from "@/lib/config/tenant";
import { sealIdentitySecret } from "@/lib/utils/meet-azure";
import { hashScimToken } from "@/lib/auth/scim-auth";
import { dispatchOutboundWebhooks } from "@/lib/webhooks/outbound-dispatcher";

async function requireTenantAdmin(manage = false) {
  const { user } = await getCachedUser();
  if (!user) throw new Error("Authentication required.");
  const codes = manage
    ? ["SUPER_ADMIN", "SYSTEM_SETTINGS_MANAGE", "SETTINGS_MANAGE"]
    : ["SUPER_ADMIN", "SYSTEM_SETTINGS_VIEW", "SYSTEM_SETTINGS_MANAGE", "SETTINGS_MANAGE"];
  const allowed = await hasAnyPermission(user.id, codes);
  if (!allowed) {
    throw new Error("Unauthorized: administrator permission required.");
  }
  const tenantId = await resolveUserTenantId(user.id);
  return { user, tenantId };
}

export interface WebhookSummary {
  id: string;
  name: string;
  target_url: string;
  event_types: string[];
  is_active: boolean;
  created_at: string;
}

export interface WebhookDeliverySummary {
  id: string;
  webhook_id: string;
  event_type: string;
  status: string;
  response_status: number | null;
  response_body: string | null;
  created_at: string;
}

export interface ScimTokenSummary {
  id: string;
  label: string;
  token_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export async function getTenantSettingsOverviewAction(): Promise<{
  success: boolean;
  tenant?: TenantConfig;
  webhooks?: WebhookSummary[];
  deliveries?: WebhookDeliverySummary[];
  scimTokens?: ScimTokenSummary[];
  error?: string;
}> {
  try {
    const { tenantId } = await requireTenantAdmin(false);
    const [tenant, hooksRes, delivRes, tokensRes] = await Promise.all([
      getTenantConfig(tenantId),
      supabaseAdmin
        .from("tenant_outbound_webhooks")
        .select("id, name, target_url, event_types, is_active, created_at")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("tenant_webhook_deliveries")
        .select("id, webhook_id, event_type, status, response_status, response_body, created_at")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(20),
      supabaseAdmin
        .from("scim_tokens")
        .select("id, label, token_prefix, is_active, last_used_at, created_at")
        .eq("tenant_id", tenantId)
        .is("revoked_at", null)
        .order("created_at", { ascending: false }),
    ]);

    return {
      success: true,
      tenant,
      webhooks: (hooksRes.data || []) as WebhookSummary[],
      deliveries: (delivRes.data || []) as WebhookDeliverySummary[],
      scimTokens: (tokensRes.data || []) as ScimTokenSummary[],
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load organization settings." };
  }
}

export async function updateTenantSettingsAction(input: {
  name: string;
  brandName: string;
  siteUrl: string;
  supportEmail: string;
  timezone: string;
  locale: string;
  currency: string;
  allowedDomains: string[];
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { tenantId } = await requireTenantAdmin(true);

    const name = String(input.name || "").trim().slice(0, 120);
    const brandName = String(input.brandName || "").trim().slice(0, 120);
    const timezone = String(input.timezone || "Asia/Kolkata").trim();
    const locale = String(input.locale || "en-IN").trim().slice(0, 20);
    const currency = String(input.currency || "INR").trim().toUpperCase().slice(0, 6);
    const supportEmail = String(input.supportEmail || "").trim().slice(0, 160);
    const siteUrl = normalizeSiteUrl(input.siteUrl);

    if (!name || !brandName) {
      return { success: false, error: "Organization name and brand name are required." };
    }
    if (!isValidIanaTimeZone(timezone)) {
      return { success: false, error: "Invalid IANA timezone identifier." };
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      return { success: false, error: "Currency must be a 3-letter ISO 4217 code (e.g., INR, USD, EUR)." };
    }

    let primaryDomain = "chandakgroup.tech";
    try {
      primaryDomain = new URL(siteUrl).hostname;
    } catch {
      return { success: false, error: "Invalid site URL." };
    }

    const allowedDomains = Array.from(
      new Set(
        (Array.isArray(input.allowedDomains) ? input.allowedDomains : [])
          .map((d) => String(d).trim().toLowerCase())
          .filter(Boolean)
      )
    );
    if (allowedDomains.length === 0) allowedDomains.push(primaryDomain);

    const { error } = await supabaseAdmin
      .from("tenants")
      .update({
        name,
        brand_name: brandName,
        primary_domain: primaryDomain,
        site_url: siteUrl,
        support_email: supportEmail || `notifications@${primaryDomain}`,
        timezone,
        locale,
        currency,
        allowed_domains: allowedDomains,
        updated_at: new Date().toISOString(),
      })
      .eq("id", tenantId);

    if (error) {
      return { success: false, error: "Failed to save organization configuration." };
    }

    invalidateTenantConfigCache(tenantId);
    revalidatePath("/settings/organization");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save organization configuration." };
  }
}

export async function createOutboundWebhookAction(input: {
  name: string;
  targetUrl: string;
  eventTypes: string[];
}): Promise<{ success: boolean; signingSecretOnce?: string; error?: string }> {
  try {
    const { user, tenantId } = await requireTenantAdmin(true);
    const name = String(input.name || "").trim().slice(0, 100);
    const targetUrl = String(input.targetUrl || "").trim();
    const eventTypes = Array.from(
      new Set((input.eventTypes || []).map((e) => String(e).trim()).filter(Boolean))
    );

    if (!name) return { success: false, error: "Webhook name is required." };
    if (!isSafeWebhookUrl(targetUrl)) {
      return { success: false, error: "Target URL must be a valid public HTTP/HTTPS URL." };
    }
    if (eventTypes.length === 0) {
      return { success: false, error: "Select at least one event subscription." };
    }

    const rawSecret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
    const sealed = sealIdentitySecret(rawSecret);

    const { error } = await supabaseAdmin.from("tenant_outbound_webhooks").insert({
      tenant_id: tenantId,
      name,
      target_url: targetUrl,
      signing_secret_encrypted: sealed,
      event_types: eventTypes,
      is_active: true,
      created_by: user.id,
    });

    if (error) return { success: false, error: "Failed to create webhook subscription." };

    revalidatePath("/settings/organization");
    return { success: true, signingSecretOnce: rawSecret };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create webhook." };
  }
}

export async function toggleOutboundWebhookAction(
  webhookId: string,
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const { tenantId } = await requireTenantAdmin(true);
    const { data, error } = await supabaseAdmin
      .from("tenant_outbound_webhooks")
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .eq("id", webhookId)
      .eq("tenant_id", tenantId)
      .select("id");

    if (error || !data || data.length === 0) {
      return { success: false, error: "Webhook not found." };
    }
    revalidatePath("/settings/organization");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update webhook." };
  }
}

export async function deleteOutboundWebhookAction(
  webhookId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { tenantId } = await requireTenantAdmin(true);
    const { data, error } = await supabaseAdmin
      .from("tenant_outbound_webhooks")
      .delete()
      .eq("id", webhookId)
      .eq("tenant_id", tenantId)
      .select("id");

    if (error || !data || data.length === 0) {
      return { success: false, error: "Webhook not found." };
    }
    revalidatePath("/settings/organization");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete webhook." };
  }
}

export async function testOutboundWebhookAction(): Promise<{
  success: boolean;
  attempted?: number;
  delivered?: number;
  failed?: number;
  error?: string;
}> {
  try {
    const { user, tenantId } = await requireTenantAdmin(true);
    const res = await dispatchOutboundWebhooks({
      tenantId,
      eventType: "system.ping",
      payload: { triggeredBy: user.email || user.id, message: "Test enterprise webhook delivery" },
    });
    revalidatePath("/settings/organization");
    return { success: true, ...res };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to dispatch test webhook." };
  }
}

export async function createScimTokenAction(label: string): Promise<{
  success: boolean;
  tokenOnce?: string;
  error?: string;
}> {
  try {
    const { user, tenantId } = await requireTenantAdmin(true);
    const cleanLabel = String(label || "").trim().slice(0, 80);
    if (!cleanLabel) return { success: false, error: "Token label is required." };

    const rawToken = `scim_${crypto.randomBytes(24).toString("hex")}`;
    const tokenHash = hashScimToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 12);

    const { error } = await supabaseAdmin.from("scim_tokens").insert({
      tenant_id: tenantId,
      label: cleanLabel,
      token_prefix: tokenPrefix,
      token_hash: tokenHash,
      is_active: true,
      created_by: user.id,
    });

    if (error) return { success: false, error: "Failed to issue SCIM token." };
    revalidatePath("/settings/organization");
    return { success: true, tokenOnce: rawToken };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to issue SCIM token." };
  }
}

export async function revokeScimTokenAction(tokenId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const { tenantId } = await requireTenantAdmin(true);
    const { data, error } = await supabaseAdmin
      .from("scim_tokens")
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq("id", tokenId)
      .eq("tenant_id", tenantId)
      .select("id");

    if (error || !data || data.length === 0) {
      return { success: false, error: "SCIM token not found." };
    }
    revalidatePath("/settings/organization");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to revoke SCIM token." };
  }
}
