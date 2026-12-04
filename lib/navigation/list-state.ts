export const BACK_BUTTON_CLASS =
  "inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-primary/35 bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent-soft-text shadow-xs transition-all hover:border-primary/55 hover:bg-accent-soft/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer";

const SCROLL_MAP_KEY = "chandak_scroll_positions_v1";
const RESTORE_FLAG_KEY = "chandak_restore_scroll_target_v1";

/** Accepts only same-origin internal paths starting with `/` (never `//`). */
export function isSafeInternalPath(path?: string | null): path is string {
  return Boolean(path && path.startsWith("/") && !path.startsWith("//"));
}

export function getSafeReturnTo(
  searchParams?: { get: (key: string) => string | null } | null
): string | null {
  const raw = searchParams?.get("returnTo");
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    return isSafeInternalPath(decoded) ? decoded : null;
  } catch {
    return isSafeInternalPath(raw) ? raw : null;
  }
}

export function appendReturnTo(href: string, returnTo?: string | null): string {
  if (!href || href === "#" || !isSafeInternalPath(returnTo)) return href;
  const sep = href.includes("?") ? "&" : "?";
  if (href.includes("returnTo=")) return href;
  return `${href}${sep}returnTo=${encodeURIComponent(returnTo)}`;
}

export function currentBrowserUrl(): string | null {
  if (typeof window === "undefined") return null;
  return `${window.location.pathname}${window.location.search}`;
}

export function saveScrollPosition(routeKey: string, top: number) {
  if (typeof window === "undefined" || !routeKey) return;
  try {
    const raw = window.sessionStorage.getItem(SCROLL_MAP_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    map[routeKey] = Math.max(0, Math.round(top));
    // Keep at most 40 entries bounded in sessionStorage
    const keys = Object.keys(map);
    if (keys.length > 40) {
      delete map[keys[0]];
    }
    window.sessionStorage.setItem(SCROLL_MAP_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage quota/privacy errors */
  }
}

export function markReturningBack(targetUrl?: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(RESTORE_FLAG_KEY, targetUrl || "*");
  } catch {
    /* ignore */
  }
}

export function consumeScrollRestoreTarget(currentUrl: string, pathname: string): number | null {
  if (typeof window === "undefined") return null;
  try {
    const flag = window.sessionStorage.getItem(RESTORE_FLAG_KEY);
    if (!flag) return null;
    if (flag !== "*" && flag !== currentUrl && flag.split("?")[0] !== pathname) {
      return null;
    }
    window.sessionStorage.removeItem(RESTORE_FLAG_KEY);
    const raw = window.sessionStorage.getItem(SCROLL_MAP_KEY);
    if (!raw) return null;
    const map: Record<string, number> = JSON.parse(raw);
    const y = map[currentUrl] ?? map[pathname];
    return typeof y === "number" && y > 0 ? y : 0;
  } catch {
    return null;
  }
}

export function confirmDiscardChanges(
  isDirty: boolean,
  message = "You have unsaved changes. Are you sure you want to discard them?"
): boolean {
  if (!isDirty || typeof window === "undefined") return true;
  return window.confirm(message);
}
