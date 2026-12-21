/**
 * Bounded per-user in-memory TTL cache for expensive read-only dashboard rollups.
 *
 * Security invariant: EVERY cache key MUST include the authenticated userId
 * (never shared across users), guaranteeing zero cross-scope/cross-user leakage.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_ENTRIES = 200;
const store = new Map<string, CacheEntry<any>>();
const inflight = new Map<string, Promise<any>>();

function pruneExpired(now: number) {
  if (store.size < MAX_ENTRIES) return;
  for (const [k, v] of store.entries()) {
    if (v.expiresAt <= now) store.delete(k);
  }
  while (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (!oldest) break;
    store.delete(oldest);
  }
}

export async function withScopedTtlCache<T>(
  cacheKey: string,
  ttlMs: number,
  loader: () => Promise<T>,
  options?: { bypass?: boolean }
): Promise<{ data: T; hit: boolean }> {
  const now = Date.now();
  if (!options?.bypass) {
    const existing = store.get(cacheKey);
    if (existing && existing.expiresAt > now) {
      return { data: existing.value as T, hit: true };
    }
    const pending = inflight.get(cacheKey);
    if (pending) {
      const data = (await pending) as T;
      return { data, hit: true };
    }
  }

  const p = loader()
    .then((result) => {
      pruneExpired(Date.now());
      // Only cache non-error responses
      if (result && typeof result === "object" && !(result as any).error) {
        store.set(cacheKey, { value: result, expiresAt: Date.now() + ttlMs });
      }
      return result;
    })
    .finally(() => {
      inflight.delete(cacheKey);
    });

  inflight.set(cacheKey, p);
  const data = await p;
  return { data, hit: false };
}

export function invalidateDashboardCache(userId?: string) {
  if (!userId) {
    store.clear();
    return;
  }
  const suffix = `:${userId}`;
  for (const key of Array.from(store.keys())) {
    if (key.endsWith(suffix)) store.delete(key);
  }
}
