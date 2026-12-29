import { linkManagerFromMicrosoft, takeManager } from "@/lib/users/manager";
import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { scimError, scimJson, verifyScimBearerRequest } from "@/lib/auth/scim-auth";
import { CORPORATE_DOMAIN_ERROR, isAllowedCorporateEmail } from "@/lib/auth/domain-validation";
import {
  SCIM_USER_SELECT,
  buildScimUserMasterUpdate,
  extractScimAttributesFromPayload,
  toScimUser,
} from "@/lib/auth/scim-users";

export const dynamic = "force-dynamic";

function parseScimFilter(filterRaw: string): { field: "email" | "externalId"; value: string } | null {
  const m = filterRaw
    .trim()
    .match(/^(userName|externalId|emails(?:\[[^\]]+\])?\.value)\s+eq\s+["']([^"']+)["']$/i);
  if (!m) return null;
  const field = m[1].toLowerCase() === "externalid" ? "externalId" : "email";
  return { field, value: m[2].trim() };
}

export async function GET(req: NextRequest) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);

  const url = req.nextUrl;
  const startIndex = Math.max(1, Number(url.searchParams.get("startIndex") || 1) || 1);
  const count = Math.min(100, Math.max(1, Number(url.searchParams.get("count") || 50) || 50));
  const filter = parseScimFilter(url.searchParams.get("filter") || "");

  let query = supabaseAdmin
    .from("user_master")
    .select(SCIM_USER_SELECT, { count: "exact" })
    .eq("tenant_id", auth.tenantId)
    .eq("is_deleted", false);

  if (filter) {
    if (filter.field === "email") {
      query = query.or(`email.ilike.${filter.value},user_principal_name.ilike.${filter.value}`);
    } else {
      query = query.or(`microsoft_id.eq.${filter.value},user_code.eq.${filter.value}`);
    }
  }

  const from = startIndex - 1;
  const to = from + count - 1;
  const { data, error, count: total } = await query
    .order("created_at", { ascending: true })
    .range(from, to);

  if (error) {
    return scimError(500, "Failed to list SCIM users.");
  }

  return scimJson({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: total || 0,
    startIndex,
    itemsPerPage: (data || []).length,
    Resources: (data || []).map(toScimUser),
  });
}

export async function POST(req: NextRequest) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return scimError(400, "Invalid JSON payload.");
  }

  const attrs = extractScimAttributesFromPayload(body);
  const primaryEmail = attrs.email || "";

  if (!primaryEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(primaryEmail)) {
    return scimError(400, "A valid email address in userName is required.");
  }
  if (!isAllowedCorporateEmail(primaryEmail)) {
    return scimError(403, CORPORATE_DOMAIN_ERROR);
  }

  const active = attrs.active !== false;
  const formattedName = attrs.fullName || primaryEmail.split("@")[0];

  // Match existing user by externalId (microsoft_id) first, then case-insensitive email
  let existing: any = null;
  if (attrs.externalId) {
    const { data: byExt } = await supabaseAdmin
      .from("user_master")
      .select(SCIM_USER_SELECT)
      .eq("tenant_id", auth.tenantId)
      .eq("microsoft_id", attrs.externalId)
      .maybeSingle();
    if (byExt) existing = byExt;
  }
  if (!existing) {
    const { data: byEmail } = await supabaseAdmin
      .from("user_master")
      .select(SCIM_USER_SELECT)
      .eq("tenant_id", auth.tenantId)
      .ilike("email", primaryEmail)
      .maybeSingle();
    if (byEmail) existing = byEmail;
  }

  if (existing) {
    const updatePayload = await buildScimUserMasterUpdate({ ...attrs, active, fullName: formattedName }, existing);
    const newManagerId = takeManager(updatePayload);
    const { data: updated, error: updErr } = await supabaseAdmin
      .from("user_master")
      .update(updatePayload)
      .eq("id", existing.id)
      .eq("tenant_id", auth.tenantId)
      .select(SCIM_USER_SELECT)
      .single();

    if (updErr || !updated) {
      return scimError(500, "Failed to update existing SCIM user.");
    }
    await linkManagerFromMicrosoft(existing.id, newManagerId);
    if (!active) {
      await supabaseAdmin.auth.admin.signOut(existing.id, "global").catch(() => {});
    }
    return scimJson(toScimUser(updated), 200);
  }

  const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
    email: primaryEmail,
    email_confirm: true,
    user_metadata: { full_name: formattedName },
  });

  if (authErr || !createdAuth?.user?.id) {
    return scimError(409, authErr?.message || "Unable to provision auth user.");
  }

  const userId = createdAuth.user.id;
  const userCode = `USR-${userId.slice(0, 8).toUpperCase()}`;
  const extraPayload = await buildScimUserMasterUpdate({ ...attrs, active, fullName: formattedName }, { id: userId });
  const newManagerId = takeManager(extraPayload);

  // Trigger on auth.users creates the initial user_master row with password_hash = 'OAUTH_USER'.
  // Update first to preserve trigger defaults; fall back to insert only if trigger did not fire.
  let { data: masterRow, error: masterErr } = await supabaseAdmin
    .from("user_master")
    .update({
      tenant_id: auth.tenantId,
      email: primaryEmail,
      user_code: userCode,
      is_deleted: false,
      ...extraPayload,
    })
    .eq("id", userId)
    .select(SCIM_USER_SELECT)
    .maybeSingle();

  if (!masterErr && !masterRow) {
    const insertRes = await supabaseAdmin
      .from("user_master")
      .insert({
        id: userId,
        tenant_id: auth.tenantId,
        email: primaryEmail,
        user_code: userCode,
        password_hash: "OAUTH_USER",
        is_deleted: false,
        ...extraPayload,
      })
      .select(SCIM_USER_SELECT)
      .single();
    masterRow = insertRes.data;
    masterErr = insertRes.error;
  }

  if (masterErr || !masterRow) {
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    return scimError(500, "Failed to persist SCIM user in user_master.");
  }
  await linkManagerFromMicrosoft(userId, newManagerId);

  return scimJson(toScimUser(masterRow), 201);
}
