import { NextResponse } from "next/server";
import { loadSamlRuntimeConfig } from "@/lib/auth/saml-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public, zero-secret login UI capability flags for SSO & SAML buttons. */
export async function GET() {
  try {
    const cfg = await loadSamlRuntimeConfig();
    return NextResponse.json(
      {
        samlEnabled: cfg.samlEnabled && cfg.configured,
        configured: cfg.configured,
        preserveMicrosoft365Sso: cfg.preserveMicrosoft365Sso,
        defaultAuthMethod: cfg.defaultAuthMethod,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      {
        samlEnabled: false,
        configured: false,
        preserveMicrosoft365Sso: true,
        defaultAuthMethod: "OIDC_MICROSOFT_365",
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
