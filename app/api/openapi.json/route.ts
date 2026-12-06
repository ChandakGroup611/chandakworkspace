import { NextResponse } from "next/server";
import { getCachedUser } from "@/lib/auth/cached-user";
import { hasAnyPermission } from "@/lib/permissions";
import { getTenantConfig, resolveUserTenantId } from "@/lib/config/tenant";

export const dynamic = "force-dynamic";

export async function GET() {
  const { user } = await getCachedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const allowed = await hasAnyPermission(user.id, [
    "SUPER_ADMIN",
    "SYSTEM_SETTINGS_VIEW",
    "SYSTEM_SETTINGS_MANAGE",
    "SETTINGS_IDENTITY_VIEW",
  ]);
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const tenantId = await resolveUserTenantId(user.id);
  const tenant = await getTenantConfig(tenantId);

  const spec = {
    openapi: "3.1.0",
    info: {
      title: `${tenant.brandName} Enterprise API`,
      version: "4.0.0",
      description:
        "Authenticated Enterprise REST, Readiness, SCIM 2.0 Directory Provisioning, and Webhook Contracts.",
    },
    servers: [{ url: tenant.siteUrl, description: tenant.name }],
    components: {
      securitySchemes: {
        scimBearer: {
          type: "http",
          scheme: "bearer",
          description: "SHA-256 hashed SCIM 2.0 provisioning bearer token scoped per tenant.",
        },
        supabaseSessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "sb-access-token",
        },
      },
    },
    paths: {
      "/api/health": {
        get: {
          summary: "Platform readiness & database ping",
          responses: {
            "200": { description: "Database reachable and runtime ready" },
            "503": { description: "Database unavailable or degraded" },
          },
        },
      },
      "/api/scim/v2/Users": {
        get: {
          summary: "List or filter tenant users (SCIM 2.0)",
          security: [{ scimBearer: [] }],
          parameters: [
            { name: "startIndex", in: "query", schema: { type: "integer", default: 1 } },
            { name: "count", in: "query", schema: { type: "integer", default: 50 } },
            { name: "filter", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "SCIM ListResponse" }, "401": { description: "Unauthorized" } },
        },
        post: {
          summary: "Provision or activate employee via SCIM 2.0",
          security: [{ scimBearer: [] }],
          responses: { "201": { description: "User created" }, "200": { description: "Existing user updated" } },
        },
      },
      "/api/scim/v2/Users/{id}": {
        get: {
          summary: "Get SCIM 2.0 user resource",
          security: [{ scimBearer: [] }],
          responses: { "200": { description: "SCIM User" }, "404": { description: "Not found" } },
        },
        patch: {
          summary: "Patch user status/name (SCIM 2.0 PatchOp)",
          security: [{ scimBearer: [] }],
          responses: { "200": { description: "User updated" } },
        },
        delete: {
          summary: "Deprovision user & revoke active sessions",
          security: [{ scimBearer: [] }],
          responses: { "204": { description: "User deprovisioned" } },
        },
      },
      "/api/scim/v2/Groups": {
        get: {
          summary: "List active departments as SCIM 2.0 Groups",
          security: [{ scimBearer: [] }],
          responses: { "200": { description: "SCIM ListResponse" } },
        },
      },
      "/api/tickets": {
        get: {
          summary: "List visible tickets",
          security: [{ supabaseSessionCookie: [] }],
          responses: { "200": { description: "Ticket collection" } },
        },
      },
      "/api/requirements": {
        get: {
          summary: "List visible requirements",
          security: [{ supabaseSessionCookie: [] }],
          responses: { "200": { description: "Requirement collection" } },
        },
      },
      "/api/compliance": {
        get: {
          summary: "List compliance items",
          security: [{ supabaseSessionCookie: [] }],
          responses: { "200": { description: "Compliance items" } },
        },
      },
    },
  };

  return NextResponse.json(spec);
}
