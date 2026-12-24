import crypto from "crypto";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import {
  DEFAULT_TENANT_ID,
  getTenantConfig,
  isSafeWebhookUrl,
  signWebhookPayload,
} from "@/lib/config/tenant";
import { unsealIdentitySecret } from "@/lib/utils/meet-azure";

export interface DispatchWebhookInput {
  tenantId?: string;
  eventType: string;
  eventId?: string;
  payload: Record<string, unknown>;
}

/**
 * Fans out an enterprise domain event to active tenant outbound webhook subscriptions
 * with HMAC-SHA256 signatures and delivery audit logging.
 */
export async function dispatchOutboundWebhooks(input: DispatchWebhookInput): Promise<{
  attempted: number;
  delivered: number;
  failed: number;
}> {
  const tenantId = input.tenantId || DEFAULT_TENANT_ID;
  const tenant = await getTenantConfig(tenantId);
  if (tenant.features?.webhooks_enabled === false) {
    return { attempted: 0, delivered: 0, failed: 0 };
  }

  const { data: hooks, error } = await supabaseAdmin
    .from("tenant_outbound_webhooks")
    .select("id, target_url, signing_secret_encrypted, event_types")
    .eq("tenant_id", tenantId)
    .eq("is_active", true);

  if (error || !hooks || hooks.length === 0) {
    return { attempted: 0, delivered: 0, failed: 0 };
  }

  const matched = hooks.filter((h: any) => {
    const types: string[] = Array.isArray(h.event_types) ? h.event_types : [];
    return types.includes("*") || types.includes(input.eventType);
  });

  if (matched.length === 0) {
    return { attempted: 0, delivered: 0, failed: 0 };
  }

  const deliveryId = input.eventId || crypto.randomUUID();
  const timestampIso = new Date().toISOString();
  const timestampSec = String(Math.floor(Date.now() / 1000));
  const envelope = {
    id: deliveryId,
    eventType: input.eventType,
    tenantId,
    timestamp: timestampIso,
    data: input.payload,
  };
  const rawBody = JSON.stringify(envelope);

  let delivered = 0;
  let failed = 0;

  await Promise.all(
    matched.map(async (hook: any) => {
      if (!isSafeWebhookUrl(hook.target_url)) {
        failed += 1;
        await supabaseAdmin.from("tenant_webhook_deliveries").insert({
          tenant_id: tenantId,
          webhook_id: hook.id,
          event_type: input.eventType,
          event_id: input.eventId || null,
          payload: envelope,
          status: "FAILED",
          response_status: 400,
          response_body: "Blocked unsafe webhook target URL",
          attempt_count: 1,
        });
        return;
      }

      const secret = unsealIdentitySecret(hook.signing_secret_encrypted) || "";
      const signature = signWebhookPayload(secret, timestampSec, rawBody);

      let responseStatus = 0;
      let responseBody = "";
      let ok = false;

      try {
        const res = await fetch(hook.target_url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": `${tenant.brandName}/Webhooks`,
            "X-Chandak-Event": input.eventType,
            "X-Chandak-Delivery": deliveryId,
            "X-Chandak-Timestamp": timestampSec,
            "X-Chandak-Signature": `v1=${signature}`,
          },
          body: rawBody,
          signal: AbortSignal.timeout(8000),
        });
        responseStatus = res.status;
        responseBody = (await res.text()).slice(0, 500);
        ok = res.ok;
      } catch (err: any) {
        responseStatus = 0;
        responseBody = String(err?.message || "Webhook fetch timeout/error").slice(0, 500);
        ok = false;
      }

      if (ok) delivered += 1;
      else failed += 1;

      await supabaseAdmin.from("tenant_webhook_deliveries").insert({
        tenant_id: tenantId,
        webhook_id: hook.id,
        event_type: input.eventType,
        event_id: input.eventId || null,
        payload: envelope,
        status: ok ? "DELIVERED" : "FAILED",
        response_status: responseStatus || null,
        response_body: responseBody,
        attempt_count: 1,
        delivered_at: ok ? new Date().toISOString() : null,
      });
    })
  );

  return { attempted: matched.length, delivered, failed };
}
