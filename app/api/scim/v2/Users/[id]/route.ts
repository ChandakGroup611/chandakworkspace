import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { scimError, scimJson, verifyScimBearerRequest } from "@/lib/auth/scim-auth";

export const dynamic = "force-dynamic";

function toScimUser(row: any) {
  const fullName = String(row.full_name || row.email || "");
  const parts = fullName.trim().split(/\s+/);
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: row.id,
    externalId: row.microsoft_id || row.user_code || row.id,
    userName: row.email,
    name: {
      formatted: fullName,
      givenName: parts[0] || "",
      familyName: parts.length > 1 ? parts.slice(1).join(" ") : "",
    },
    emails: row.email ? [{ value: row.email, type: "work", primary: true }] : [],
    active: Boolean(row.is_active) && !row.is_deleted,
    meta: {
      resourceType: "User",
      created: row.created_at || undefined,
      lastModified: row.updated_at || undefined,
    },
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);
  const { id } = await context.params;

  const { data, error } = await supabaseAdmin
    .from("user_master")
    .select("id, full_name, email, user_code, microsoft_id, is_active, is_deleted, created_at, updated_at")
    .eq("id", id)
    .eq("tenant_id", auth.tenantId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (error || !data) return scimError(404, "User not found.");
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

  const operations: Array<{ op?: string; path?: string; value?: any }> = Array.isArray(body?.Operations)
    ? body.Operations
    : [];

  const updateFields: Record<string, any> = { updated_at: new Date().toISOString() };
  let deactivated = false;

  for (const op of operations) {
    const path = String(op.path || "").toLowerCase();
    if (path === "active" && typeof op.value === "boolean") {
      updateFields.is_active = op.value;
      if (!op.value) deactivated = true;
    } else if (path === "name.formatted" && typeof op.value === "string") {
      updateFields.full_name = op.value.trim().slice(0, 120);
    } else if (!path && op.value && typeof op.value === "object") {
      if (typeof op.value.active === "boolean") {
        updateFields.is_active = op.value.active;
        if (!op.value.active) deactivated = true;
      }
      if (op.value.name?.formatted) {
        updateFields.full_name = String(op.value.name.formatted).trim().slice(0, 120);
      }
    }
  }

  const { data: updated, error } = await supabaseAdmin
    .from("user_master")
    .update(updateFields)
    .eq("id", id)
    .eq("tenant_id", auth.tenantId)
    .select("id, full_name, email, user_code, microsoft_id, is_active, is_deleted, created_at, updated_at")
    .maybeSingle();

  if (error || !updated) {
    return scimError(404, "User not found in tenant.");
  }

  if (deactivated) {
    await supabaseAdmin.auth.admin.signOut(id, "global").catch(() => {});
  }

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
