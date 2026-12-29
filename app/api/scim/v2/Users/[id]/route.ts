import { linkManagerFromMicrosoft, takeManager } from "@/lib/users/manager";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { scimError, scimJson, verifyScimBearerRequest } from "@/lib/auth/scim-auth";
import { CORPORATE_DOMAIN_ERROR, isAllowedCorporateEmail } from "@/lib/auth/domain-validation";
import {
  SCIM_USER_SELECT,
  applyScimPatchOperations,
  buildScimUserMasterUpdate,
  extractScimAttributesFromPayload,
  toScimUser,
  type ExtractedScimAttributes,
} from "@/lib/auth/scim-users";

export const dynamic = "force-dynamic";

async function loadTenantUser(id: string, tenantId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_master")
    .select(SCIM_USER_SELECT)
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .eq("is_deleted", false)
    .maybeSingle();
  return error ? null : data;
}

async function applyUpdateToTenantUser(
  id: string,
  tenantId: string,
  existing: any,
  attrs: ExtractedScimAttributes
) {
  const updateFields = await buildScimUserMasterUpdate(attrs, existing);
  const newManagerId = takeManager(updateFields);

  if (attrs.email && attrs.email !== String(existing.email || "").toLowerCase()) {
    const { data: conflict } = await supabaseAdmin
      .from("user_master")
      .select("id")
      .ilike("email", attrs.email)
      .neq("id", id)
      .maybeSingle();
    if (!conflict) {
      updateFields.email = attrs.email;
      await supabaseAdmin.auth.admin.updateUserById(id, { email: attrs.email, email_confirm: true }).catch(() => {});
    }
  }

  const { data: updated, error } = await supabaseAdmin
    .from("user_master")
    .update(updateFields)
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .select(SCIM_USER_SELECT)
    .maybeSingle();

  if (error || !updated) return null;
  await linkManagerFromMicrosoft(id, newManagerId);

  if (attrs.active === false) {
    await supabaseAdmin.auth.admin.signOut(id, "global").catch(() => {});
  }
  return updated;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);
  const { id } = await context.params;

  const data = await loadTenantUser(id, auth.tenantId);
  if (!data) return scimError(404, "User not found.");
  return scimJson(toScimUser(data));
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);
  const { id } = await context.params;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return scimError(400, "Invalid JSON payload.");
  }

  const existing = await loadTenantUser(id, auth.tenantId);
  if (!existing) return scimError(404, "User not found in tenant.");

  const operations: Array<{ op?: string; path?: string; value?: any }> = Array.isArray(body?.Operations)
    ? body.Operations
    : [];
  const patchAttrs = applyScimPatchOperations(operations);
  if (patchAttrs.email && !isAllowedCorporateEmail(patchAttrs.email)) {
    return scimError(403, CORPORATE_DOMAIN_ERROR);
  }
  const updated = await applyUpdateToTenantUser(id, auth.tenantId, existing, patchAttrs);
  if (!updated) return scimError(404, "User not found in tenant.");

  return scimJson(toScimUser(updated));
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);
  const { id } = await context.params;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return scimError(400, "Invalid JSON payload.");
  }

  const existing = await loadTenantUser(id, auth.tenantId);
  if (!existing) return scimError(404, "User not found in tenant.");

  const putAttrs = extractScimAttributesFromPayload(body);
  if (putAttrs.email && !isAllowedCorporateEmail(putAttrs.email)) {
    return scimError(403, CORPORATE_DOMAIN_ERROR);
  }
  const updated = await applyUpdateToTenantUser(id, auth.tenantId, existing, putAttrs);
  if (!updated) return scimError(404, "User not found in tenant.");

  return scimJson(toScimUser(updated));
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);
  const { id } = await context.params;

  const { data: updated, error } = await supabaseAdmin
    .from("user_master")
    .update({
      is_active: false,
      is_deleted: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("tenant_id", auth.tenantId)
    .select("id")
    .maybeSingle();

  if (error || !updated) {
    return scimError(404, "User not found.");
  }

  await supabaseAdmin.auth.admin.signOut(id, "global").catch(() => {});
  return new NextResponse(null, { status: 204 });
}
