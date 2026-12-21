import { supabaseAdmin } from "@/lib/supabase/service_role";

export const MAX_CONCURRENT_SESSIONS = 2;
const RECENT_SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Registers or refreshes an active session for `userId` while enforcing
 * a maximum of `MAX_CONCURRENT_SESSIONS` (2) concurrent sessions per user.
 * When a 3rd login arrives, only the oldest surplus session(s) are evicted.
 */
export async function registerConcurrentUserSession(params: {
  userId: string;
  sessionToken: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ evictedTokens: string[]; activeCount: number }> {
  const { userId, sessionToken, ipAddress, userAgent } = params;
  const now = new Date().toISOString();

  // 1. Upsert this browser's (user_id, session_token) row
  const { error: upsertErr } = await supabaseAdmin
    .from("active_sessions")
    .upsert(
      {
        user_id: userId,
        session_token: sessionToken,
        last_active_at: now,
      },
      { onConflict: "user_id,session_token" }
    );

  if (upsertErr) {
    console.error("[SessionLimit] active_sessions upsert error:", upsertErr);
  }

  // 2. Keep newest MAX_CONCURRENT_SESSIONS rows; evict older surplus tokens only
  const { data: activeRows } = await supabaseAdmin
    .from("active_sessions")
    .select("session_token, last_active_at")
    .eq("user_id", userId)
    .order("last_active_at", { ascending: false });

  const sorted = activeRows || [];
  const keptTokens = sorted
    .slice(0, MAX_CONCURRENT_SESSIONS)
    .map((r: any) => String(r.session_token));
  const evictedTokens = sorted
    .slice(MAX_CONCURRENT_SESSIONS)
    .map((r: any) => String(r.session_token))
    .filter((tok) => tok && tok !== sessionToken);

  if (evictedTokens.length > 0) {
    await Promise.all([
      supabaseAdmin
        .from("active_sessions")
        .delete()
        .eq("user_id", userId)
        .in("session_token", evictedTokens),
      supabaseAdmin
        .from("auth_session_logs")
        .update({ is_active: false })
        .eq("user_id", userId)
        .in("session_token", evictedTokens),
    ]);
  }

  // 3. Upsert / update ONLY this session_token's audit row so peer active session stays active
  const { data: existingLog } = await supabaseAdmin
    .from("auth_session_logs")
    .select("id")
    .eq("user_id", userId)
    .eq("session_token", sessionToken)
    .maybeSingle();

  if (existingLog) {
    await supabaseAdmin
      .from("auth_session_logs")
      .update({
        ip_address: ipAddress,
        user_agent: userAgent,
        last_activity: now,
        is_active: true,
      })
      .eq("id", existingLog.id);
  } else {
    await supabaseAdmin.from("auth_session_logs").insert([
      {
        user_id: userId,
        session_token: sessionToken,
        ip_address: ipAddress,
        user_agent: userAgent,
        login_time: now,
        last_activity: now,
        is_active: true,
      },
    ]);
  }

  // 4. Update user_master last_login_at and last_active_at
  await supabaseAdmin
    .from("user_master")
    .update({
      last_login_at: now,
      last_active_at: now,
    })
    .eq("id", userId);

  return {
    evictedTokens,
    activeCount: Math.min(keptTokens.length || 1, MAX_CONCURRENT_SESSIONS),
  };
}

/**
 * Checks whether `userId` has already reached MAX_CONCURRENT_SESSIONS recent active sessions
 * on other devices/browsers (excluding `currentSessionToken`).
 */
export async function inspectConcurrentSessionState(
  userId: string,
  currentSessionToken?: string | null
): Promise<{
  hasConflict: boolean;
  activeCount: number;
  maxSessions: number;
  existingSession?: {
    userAgent: string;
    ipAddress: string;
    loginTime: string;
    lastActiveAt: string;
  };
}> {
  const { data: activeRows, error } = await supabaseAdmin
    .from("active_sessions")
    .select("session_token, last_active_at")
    .eq("user_id", userId)
    .order("last_active_at", { ascending: false });

  if (error || !activeRows || activeRows.length === 0) {
    return { hasConflict: false, activeCount: 0, maxSessions: MAX_CONCURRENT_SESSIONS };
  }

  const now = Date.now();
  const recentOthers = activeRows.filter((row: any) => {
    if (!row?.session_token) return false;
    if (currentSessionToken && row.session_token === currentSessionToken) return false;
    const lastMs = row.last_active_at ? new Date(row.last_active_at).getTime() : 0;
    return now - lastMs < RECENT_SESSION_WINDOW_MS;
  });

  if (recentOthers.length < MAX_CONCURRENT_SESSIONS) {
    return {
      hasConflict: false,
      activeCount: recentOthers.length,
      maxSessions: MAX_CONCURRENT_SESSIONS,
    };
  }

  const oldestActive = recentOthers[recentOthers.length - 1];
  const { data: sessionLog } = await supabaseAdmin
    .from("auth_session_logs")
    .select("ip_address, user_agent, login_time, last_activity")
    .eq("user_id", userId)
    .eq("session_token", oldestActive.session_token)
    .maybeSingle();

  return {
    hasConflict: true,
    activeCount: recentOthers.length,
    maxSessions: MAX_CONCURRENT_SESSIONS,
    existingSession: {
      userAgent: sessionLog?.user_agent || "Unknown Browser / Device",
      ipAddress: sessionLog?.ip_address || "Unknown IP",
      loginTime: sessionLog?.login_time || oldestActive.last_active_at,
      lastActiveAt: sessionLog?.last_activity || oldestActive.last_active_at,
    },
  };
}
