import crypto from "crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";

export function hashScimToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function scimError(status: number, detail: string) {
  return NextResponse.json(
    {
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      status: String(status),
      detail,
    },
    {
      status,
      headers: { "Content-Type": "application/scim+json" },
    }
  );
}

export function scimJson(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Content-Type": "application/scim+json" },
  });
}

export async function verifyScimBearerRequest(
  req: Request
): Promise<
  | { ok: true; tenantId: string; tokenId: string }
  | { ok: false; status: number; detail: string }
> {
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return { ok: false, status: 401, detail: "Missing SCIM bearer token." };
  }
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken || rawToken.length < 16) {
    return { ok: false, status: 401, detail: "Malformed SCIM bearer token." };
  }

  const tokenHash = hashScimToken(rawToken);
  const { data: tokenRow, error } = await supabaseAdmin
    .from("scim_tokens")
    .select("id, tenant_id, is_active, revoked_at, tenants!inner(id, is_active)")
    .eq("token_hash", tokenHash)
    .eq("is_active", true)
    .is("revoked_at", null)
    .maybeSingle();

  if (error || !tokenRow) {
    return { ok: false, status: 401, detail: "Invalid or revoked SCIM bearer token." };
  }

  const tenantActive = Array.isArray((tokenRow as any).tenants)
    ? Boolean((tokenRow as any).tenants[0]?.is_active)
    : Boolean((tokenRow as any).tenants?.is_active);
  if (!tenantActive) {
    return { ok: false, status: 403, detail: "Tenant is inactive." };
  }

  // Non-blocking audit touch on last_used_at
  supabaseAdmin
    .from("scim_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", tokenRow.id)
    .then(() => {}, () => {});

  return { ok: true, tenantId: tokenRow.tenant_id, tokenId: tokenRow.id };
}
