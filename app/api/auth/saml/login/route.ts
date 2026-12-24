import { NextResponse } from "next/server";
import {
  buildSamlAuthnRequestUrl,
  getPublicSamlSpEndpointsForOrigin,
  loadSamlRuntimeConfig,
  recordSamlRuntimeEvent,
  sanitizeInternalPath,
} from "@/lib/auth/saml-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawNext = url.searchParams.get("next");
  const nextPath = sanitizeInternalPath(rawNext);
  const { redirectOrigin, canonicalSp, originSp } = getPublicSamlSpEndpointsForOrigin(request);

  try {
    const config = await loadSamlRuntimeConfig();

    if (!config.samlEnabled) {
      await recordSamlRuntimeEvent({
        actor: "Login visitor",
        event: "SP-initiated SAML blocked (disabled)",
        outcome: "Info",
        detail: "GET /api/auth/saml/login requested while SAML is in standby/disabled state.",
      });
      return NextResponse.redirect(`${redirectOrigin}/login?error=saml-disabled`, { status: 302 });
    }

    if (!config.configured) {
      await recordSamlRuntimeEvent({
        actor: "Login visitor",
        event: "SP-initiated SAML blocked (incomplete config)",
        outcome: "Warning",
        detail: "Missing Tenant ID, Entra Entity ID, Login URL, or valid X.509 certificate.",
      });
      return NextResponse.redirect(`${redirectOrigin}/login?error=saml-not-configured`, { status: 302 });
    }

    // Use canonical production SP Entity ID (registered in Entra ID) and canonical ACS URL
    const useCanonical = process.env.NODE_ENV !== "development";
    const spEntityId = canonicalSp.entityId;
    const acsUrl = useCanonical ? canonicalSp.acsUrl : originSp.acsUrl;

    const { redirectUrl } = buildSamlAuthnRequestUrl({
      idpLoginUrl: config.idpLoginUrl,
      spEntityId,
      acsUrl,
      nextPath,
    });

    return NextResponse.redirect(redirectUrl, { status: 302 });
  } catch (err: any) {
    console.error("[SAML Login] Failed to initiate SAML AuthnRequest:", err);
    return NextResponse.redirect(`${redirectOrigin}/login?error=saml-failed`, { status: 302 });
  }
}
