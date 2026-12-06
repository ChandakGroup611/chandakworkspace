import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { scimError, scimJson, verifyScimBearerRequest } from "@/lib/auth/scim-auth";

export const dynamic = "force-dynamic";

function toScimUser(row: any) {
  const fullName = String(row.full_name || row.email || "");
  const parts = fullName.trim().split(/\s+/);
  const givenName = parts[0] || "";
  const familyName = parts.length > 1 ? parts.slice(1).join(" ") : "";

  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: row.id,
    externalId: row.microsoft_id || row.user_code || row.id,
    userName: row.email,
    name: {
      formatted: fullName,
      givenName,
      familyName,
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

function parseScimFilter(filterRaw: string): { field: "email" | "externalId"; value: string } | null {
  const m = filterRaw.trim().match(/^(userName|externalId)\s+eq\s+["']([^"']+)["']$/i);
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
    .select("id, full_name, email, user_code, microsoft_id, is_active, is_deleted, created_at, updated_at", {
      count: "exact",
    })
    .eq("tenant_id", auth.tenantId)
    .eq("is_deleted", false);

  if (filter) {
    if (filter.field === "email") {
      query = query.ilike("email", filter.value);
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

  const primaryEmail =
    String(
      body?.userName ||
        (Array.isArray(body?.emails) ? body.emails.find((e: any) => e?.primary)?.value || body.emails[0]?.value : "") ||
        ""
    )
      .trim()
      .toLowerCase();

  if (!primaryEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(primaryEmail)) {
    return scimError(400, "A valid email address in userName is required.");
  }

  const formattedName = String(
    body?.name?.formatted ||
      [body?.name?.givenName, body?.name?.familyName].filter(Boolean).join(" ") ||
      body?.displayName ||
      primaryEmail.split("@")[0]
  )
    .trim()
    .slice(0, 120);

  const active = body?.active !== false;
  const externalId = body?.externalId ? String(body.externalId).trim().slice(0, 160) : null;

  const { data: existing } = await supabaseAdmin
    .from("user_master")
    .select("id, email, full_name, user_code, microsoft_id, is_active, is_deleted, created_at, updated_at")
    .eq("tenant_id", auth.tenantId)
    .ilike("email", primaryEmail)
    .maybeSingle();

  if (existing) {
    const { data: updated, error: updErr } = await supabaseAdmin
      .from("user_master")
      .update({
        full_name: formattedName,
        is_active: active,
        is_deleted: false,
        microsoft_id: externalId ?? existing.microsoft_id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("tenant_id", auth.tenantId)
      .select("id, full_name, email, user_code, microsoft_id, is_active, is_deleted, created_at, updated_at")
      .single();

    if (updErr || !updated) {
      return scimError(500, "Failed to update existing SCIM user.");
    }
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

  const { data: masterRow, error: masterErr } = await supabaseAdmin
    .from("user_master")
    .upsert(
      {
        id: userId,
        tenant_id: auth.tenantId,
        email: primaryEmail,
        full_name: formattedName,
        user_code: userCode,
        microsoft_id: externalId,
        is_active: active,
        is_deleted: false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    )
    .select("id, full_name, email, user_code, microsoft_id, is_active, is_deleted, created_at, updated_at")
    .single();

  if (masterErr || !masterRow) {
    return scimError(500, "Failed to persist SCIM user in user_master.");
  }

  return scimJson(toScimUser(masterRow), 201);
}
