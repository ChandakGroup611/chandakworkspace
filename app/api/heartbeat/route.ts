import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabaseAdmin } from "@/lib/supabase/service_role";

/**
 * POST /api/heartbeat
 * 
 * Lightweight heartbeat endpoint called by ClientSessionManager every 60 seconds.
 * Updates the user's `last_active_at` timestamp in user_master.
 * 
 * Body (optional JSON):
 *   - event: "tab_close" | "heartbeat" (default: "heartbeat")
 * 
 * Also supports navigator.sendBeacon (no JSON body, uses query params):
 *   - ?event=tab_close
 */
export async function POST(request: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://tkovzymkubxtpcgynkgd.supabase.co";
    const supabaseKey = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRrb3Z6eW1rdWJ4dHBjZ3lua2dkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA5ODA2MjIsImV4cCI6MjA5NjU1NjYyMn0.CHw9iXsbW8Im7Ul4hnShVEOeZLWYHEJbvc3QG0VoK68");

    // Authenticate the user from cookies
    const supabase = createServerClient(
      supabaseUrl,
      supabaseKey,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll() {
            // We don't need to set cookies in this read-only endpoint
          },
        },
      }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    
    if (authError || !user) {
      return NextResponse.json(
        { ok: false, error: "unauthorized" },
        { status: 401 }
      );
    }

    // Determine event type and sessionToken from body or query params
    let event = "heartbeat";
    let sessionToken: string | null = null;
    try {
      // sendBeacon sends as text/plain or application/x-www-form-urlencoded
      const contentType = request.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const body = await request.json();
        event = body?.event || "heartbeat";
        sessionToken = body?.sessionToken || null;
      }
    } catch {
      // No body (sendBeacon with no payload) — use query params
    }

    // Check query params as fallback (for sendBeacon URL params)
    if (event === "heartbeat") {
      const urlEvent = request.nextUrl.searchParams.get("event");
      if (urlEvent) event = urlEvent;
    }
    if (!sessionToken) {
      const urlTok = request.nextUrl.searchParams.get("sessionToken");
      if (urlTok) sessionToken = urlTok;
    }

    // Verify this session token is still one of the user's allowed (up to 2) active sessions
    if (sessionToken && event !== "tab_close") {
      const { data: activeRows } = await supabaseAdmin
        .from("active_sessions")
        .select("session_token")
        .eq("user_id", user.id);

      const activeList = activeRows || [];
      const hasCurrent = activeList.some((r: any) => r.session_token === sessionToken);
      if (activeList.length > 0 && !hasCurrent) {
        console.warn(`[Heartbeat] Session evicted or superseded for user ${user.id}. Token: ${sessionToken}`);
        return NextResponse.json(
          { ok: false, error: "concurrent_session" },
          { status: 401 }
        );
      }
    }

    const now = new Date().toISOString();

    if (event === "tab_close") {
      // User is closing this browser's tab — backdate/close ONLY this session_token; keep peer session alive
      const forcedOfflineTime = new Date(Date.now() - 120000 - 1000).toISOString();
      if (sessionToken) {
        await supabaseAdmin
          .from("active_sessions")
          .update({ last_active_at: forcedOfflineTime })
          .eq("user_id", user.id)
          .eq("session_token", sessionToken);

        await supabaseAdmin
          .from("auth_session_logs")
          .update({ last_activity: now, is_active: false })
          .eq("user_id", user.id)
          .eq("session_token", sessionToken);
      } else {
        await supabaseAdmin
          .from("active_sessions")
          .update({ last_active_at: forcedOfflineTime })
          .eq("user_id", user.id);
      }

      // Only mark user_master offline if NO other session for this user has recent activity
      const cutoffIso = new Date(Date.now() - 120000).toISOString();
      let otherActiveQuery = supabaseAdmin
        .from("active_sessions")
        .select("session_token")
        .eq("user_id", user.id)
        .gt("last_active_at", cutoffIso);
      if (sessionToken) {
        otherActiveQuery = otherActiveQuery.neq("session_token", sessionToken);
      }
      const { data: peerActive } = await otherActiveQuery;

      if (!peerActive || peerActive.length === 0) {
        const { error } = await supabaseAdmin
          .from("user_master")
          .update({
            last_active_at: forcedOfflineTime,
            last_logout_at: now,
          })
          .eq("id", user.id);

        if (error) {
          console.error("[Heartbeat] tab_close update error:", error.message);
          return NextResponse.json(
            { ok: false, error: error.message },
            { status: 500 }
          );
        }
      }
    } else {
      // Regular heartbeat — update last_active_at for this user + specific session_token
      const { error } = await supabaseAdmin
        .from("user_master")
        .update({ last_active_at: now })
        .eq("id", user.id);

      if (sessionToken) {
        await supabaseAdmin
          .from("active_sessions")
          .update({ last_active_at: now })
          .eq("user_id", user.id)
          .eq("session_token", sessionToken);

        await supabaseAdmin
          .from("auth_session_logs")
          .update({ last_activity: now, is_active: true })
          .eq("user_id", user.id)
          .eq("session_token", sessionToken);
      } else {
        await supabaseAdmin
          .from("active_sessions")
          .update({ last_active_at: now })
          .eq("user_id", user.id);

        await supabaseAdmin
          .from("auth_session_logs")
          .update({ last_activity: now, is_active: true })
          .eq("user_id", user.id)
          .eq("is_active", true);
      }

      if (error) {
        console.error("[Heartbeat] update error:", error.message);
        return NextResponse.json(
          { ok: false, error: error.message },
          { status: 500 }
        );
      }
    }

    let buildId = 'build-latest';
    try {
      const fs = await import('fs');
      const path = await import('path');
      const buildIdPath = path.join(process.cwd(), '.next', 'BUILD_ID');
      if (fs.existsSync(buildIdPath)) {
        buildId = fs.readFileSync(buildIdPath, 'utf8').trim();
      }
    } catch (e) {}

    return NextResponse.json({ ok: true, serverTime: now, buildId });
  } catch (e: any) {
    console.error("[Heartbeat] Unhandled error:", e);
    return NextResponse.json(
      { ok: false, error: e.message || "unknown" },
      { status: 500 }
    );
  }
}
