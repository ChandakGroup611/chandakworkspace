import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { getPublicSamlSpEndpointsForOrigin, recordSamlRuntimeEvent } from "@/lib/auth/saml-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleLogout(request: Request) {
  const { redirectOrigin } = getPublicSamlSpEndpointsForOrigin(request);

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});

    await recordSamlRuntimeEvent({
      actor: user?.email || "SAML user",
      event: "SAML Single Logout completed",
      outcome: "Info",
      detail: "Cleared local application session cookies via /api/auth/saml/logout.",
    });
  } catch {
    // Proceed with redirect even if signOut had no active session
  }

  const response = NextResponse.redirect(`${redirectOrigin}/login?action=logout`, { status: 303 });
  response.cookies.set("active_module", "", { path: "/", maxAge: 0 });
  response.cookies.set("module_chosen", "", { path: "/", maxAge: 0 });
  return response;
}

export async function GET(request: Request) {
  return handleLogout(request);
}

export async function POST(request: Request) {
  return handleLogout(request);
}
