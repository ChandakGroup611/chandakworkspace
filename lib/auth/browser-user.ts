"use client";

/**
 * Shared short-TTL in-flight deduplicator for browser-side `supabase.auth.getUser()`.
 * Eliminates the 3-5x redundant GET /auth/v1/user calls fired concurrently on every
 * page load by PermissionsProvider, ClientSessionManager, and NotificationCenter.
 * Never caches errors or signed-out results.
 */

const TTL_MS = 15_000;

let cachedResult: { data: { user: any }; error: null } | null = null;
let cachedAt = 0;
let inflight: Promise<{ data: { user: any }; error: any }> | null = null;

export function clearCachedBrowserUser(): void {
  cachedResult = null;
  cachedAt = 0;
  inflight = null;
}

export function getCachedBrowserUser(supabase: { auth: { getUser: () => Promise<{ data: { user: any }; error: any }> } }): Promise<{ data: { user: any }; error: any }> {
  const now = Date.now();
  if (cachedResult && now - cachedAt < TTL_MS) {
    return Promise.resolve(cachedResult);
  }
  if (inflight) return inflight;

  inflight = supabase.auth
    .getUser()
    .then((res) => {
      inflight = null;
      if (!res?.error && res?.data?.user) {
        cachedResult = { data: { user: res.data.user }, error: null };
        cachedAt = Date.now();
      }
      return res;
    })
    .catch((err) => {
      inflight = null;
      throw err;
    });

  return inflight;
}
