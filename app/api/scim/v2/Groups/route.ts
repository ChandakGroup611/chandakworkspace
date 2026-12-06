import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { scimError, scimJson, verifyScimBearerRequest } from "@/lib/auth/scim-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await verifyScimBearerRequest(req);
  if (!auth.ok) return scimError(auth.status, auth.detail);

  const url = req.nextUrl;
  const startIndex = Math.max(1, Number(url.searchParams.get("startIndex") || 1) || 1);
  const count = Math.min(100, Math.max(1, Number(url.searchParams.get("count") || 50) || 50));
  const from = startIndex - 1;
  const to = from + count - 1;

  const { data, error, count: total } = await supabaseAdmin
    .from("departments")
    .select("id, name, created_at, updated_at", { count: "exact" })
    .eq("tenant_id", auth.tenantId)
    .eq("is_deleted", false)
    .order("name", { ascending: true })
    .range(from, to);

  if (error) {
    return scimError(500, "Failed to list SCIM department groups.");
  }

  return scimJson({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: total || 0,
    startIndex,
    itemsPerPage: (data || []).length,
    Resources: (data || []).map((d: any) => ({
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"],
      id: d.id,
      displayName: d.name,
      meta: {
        resourceType: "Group",
        created: d.created_at || undefined,
        lastModified: d.updated_at || undefined,
      },
    })),
  });
}
