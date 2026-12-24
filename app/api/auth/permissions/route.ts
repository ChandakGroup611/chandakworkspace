import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { getScopedAuthPermissions } from "@/lib/permissions/auth-snapshot";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    let user: any = null;

    // 1. Try standard Next.js cookie store
    try {
      const cookieStore = await cookies();
      const supabaseServer = createClient(cookieStore);
      const { data } = await supabaseServer.auth.getUser();
      user = data?.user || null;
    } catch {
      // Fallback to request-based client
    }

    // 2. Fallback to request headers/cookies if server client did not resolve user
    if (!user) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tkovzymkubxtpcgynkgd.supabase.co";
      const supabaseKey = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRrb3Z6eW1rdWJ4dHBjZ3lua2dkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA5ODA2MjIsImV4cCI6MjA5NjU1NjYyMn0.CHw9iXsbW8Im7Ul4hnShVEOeZLWYHEJbvc3QG0VoK68");

      const supabase = createServerClient(
        supabaseUrl,
        supabaseKey,
        {
          cookies: {
            getAll() {
              return request.cookies.getAll();
            },
            setAll() {},
          },
        }
      );

      const { data: { user: reqUser } } = await supabase.auth.getUser();
      user = reqUser;
    }

    if (!user) {
      return NextResponse.json(
        { profileData: null, secondaryRoles: [], snapshotPerms: [], isSuperAdmin: false, tickedDashboards: [], assignedModules: [] },
        { status: 200 }
      );
    }

    const scoped = await getScopedAuthPermissions(user.id);
    return NextResponse.json(scoped, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        "Pragma": "no-cache",
      },
    });
  } catch (err: any) {
    console.error("[/api/auth/permissions] Error:", err);
    return NextResponse.json(
      { profileData: null, secondaryRoles: [], snapshotPerms: [], isSuperAdmin: false, tickedDashboards: [], assignedModules: [] },
      { status: 500 }
    );
  }
}
