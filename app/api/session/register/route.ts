import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { cookies, headers } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/service_role";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ success: false, error: "Unauthenticated" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const sessionToken = body.sessionToken;
    const clientUserAgent = body.userAgent || "Unknown Browser";

    if (!sessionToken) {
      return NextResponse.json({ success: false, error: "Missing session token" }, { status: 400 });
    }

    const reqHeaders = await headers();
    const forwardedFor = reqHeaders.get("x-forwarded-for");
    const realIp = reqHeaders.get("x-real-ip");
    const ipAddress = forwardedFor ? forwardedFor.split(",")[0].trim() : (realIp || "Unknown IP");

    const { registerConcurrentUserSession } = await import("@/lib/auth/session-limit");
    const result = await registerConcurrentUserSession({
      userId: user.id,
      sessionToken,
      ipAddress,
      userAgent: clientUserAgent,
    });

    return NextResponse.json({ success: true, activeCount: result.activeCount });
  } catch (err: any) {
    console.error("[Session Register API Error]:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
