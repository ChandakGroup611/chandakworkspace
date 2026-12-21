import { NextResponse } from "next/server";
import {
  completeSamlSignInResponse,
  consumeSamlAssertionId,
  getPublicSamlSpEndpointsForOrigin,
  loadSamlRuntimeConfig,
  recordSamlRuntimeEvent,
  validateAndExtractSamlResponse,
  verifySignedRelayState,
} from "@/lib/auth/saml-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { redirectOrigin, canonicalSp, originSp } = getPublicSamlSpEndpointsForOrigin(request);

  try {
    const config = await loadSamlRuntimeConfig();

    if (!config.samlEnabled) {
      await recordSamlRuntimeEvent({
        actor: "SAML ACS",
        event: "ACS POST rejected (SAML disabled)",
        outcome: "Rejected",
        authSuccess: false,
        failureReason: "SAML runtime is disabled on server",
        detail: "Received POST /api/auth/saml/acs while samlEnabled=false.",
      });
      return NextResponse.redirect(`${redirectOrigin}/login?error=saml-disabled`, { status: 303 });
    }

    if (!config.configured) {
      await recordSamlRuntimeEvent({
        actor: "SAML ACS",
        event: "ACS POST rejected (incomplete config)",
        outcome: "Rejected",
        authSuccess: false,
        failureReason: "SAML configuration incomplete or certificate expired",
        detail: "Missing or expired Entra SAML metadata/certificate on server.",
      });
      return NextResponse.redirect(`${redirectOrigin}/login?error=saml-not-configured`, { status: 303 });
    }

    const formData = await request.formData();
    const samlResponseB64 = String(formData.get("SAMLResponse") || "").trim();
    const rawRelayState = String(formData.get("RelayState") || "").trim();

    if (!samlResponseB64) {
      return NextResponse.redirect(`${redirectOrigin}/login?error=saml-malformed`, { status: 303 });
    }

    const relay = verifySignedRelayState(rawRelayState);
    const expectedAcsUrls = Array.from(new Set([canonicalSp.acsUrl, originSp.acsUrl]));

    const validation = validateAndExtractSamlResponse({
      samlResponseBase64: samlResponseB64,
      config,
      expectedSpEntityId: canonicalSp.entityId,
      expectedAcsUrls,
      expectedRequestId: relay.valid ? relay.requestId : undefined,
    });

    if (!validation.ok) {
      await recordSamlRuntimeEvent({
        actor: "SAML ACS",
        event: "SAML assertion validation failed",
        outcome: "Rejected",
        authSuccess: false,
        failureReason: validation.error,
        detail: `${validation.code}: ${validation.error}`,
      });
      return NextResponse.redirect(`${redirectOrigin}/login?error=${encodeURIComponent(validation.code)}`, { status: 303 });
    }

    const notReplayed = await consumeSamlAssertionId(
      validation.identity.assertionId,
      validation.identity.notOnOrAfterMs
    );
    if (!notReplayed) {
      await recordSamlRuntimeEvent({
        actor: validation.identity.email || validation.identity.objectIdentifier,
        event: "SAML replay blocked",
        outcome: "Rejected",
        authSuccess: false,
        failureReason: "Duplicate SAML assertion ID replayed",
        detail: `Blocked replayed Assertion ID ${validation.identity.assertionId}.`,
      });
      return NextResponse.redirect(`${redirectOrigin}/login?error=saml-replay`, { status: 303 });
    }

    return await completeSamlSignInResponse({
      request,
      redirectOrigin,
      identity: validation.identity,
      nextPath: relay.next,
    });
  } catch (err: any) {
    console.error("[SAML ACS] Unexpected failure:", err);
    await recordSamlRuntimeEvent({
      actor: "SAML ACS",
      event: "SAML ACS internal error",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: err?.message || "Unexpected ACS failure",
      detail: err?.message || "Unexpected ACS error.",
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=saml-failed`, { status: 303 });
  }
}

export async function GET(request: Request) {
  const { redirectOrigin } = getPublicSamlSpEndpointsForOrigin(request);
  return NextResponse.redirect(`${redirectOrigin}/api/auth/saml/login`, { status: 302 });
}
