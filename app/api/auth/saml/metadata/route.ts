import { NextResponse } from "next/server";
import { generateSpMetadataXml, resolveSamlSpEndpoints } from "@/lib/auth/saml-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const isLocal = process.env.NODE_ENV === "development";
  const baseUrl =
    forwardedHost && !isLocal
      ? `https://${forwardedHost}`
      : isLocal
      ? url.origin
      : undefined;

  const sp = resolveSamlSpEndpoints(baseUrl);
  const xml = generateSpMetadataXml(sp);

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/samlmetadata+xml; charset=utf-8",
      "Content-Disposition": 'inline; filename="chandak-workspace-sp-metadata.xml"',
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
