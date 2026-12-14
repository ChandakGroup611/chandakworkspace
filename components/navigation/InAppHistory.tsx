"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * Remembers whether this tab has moved between pages of the app, so a Back button can
 * go back one screen instead of guessing from document.referrer.
 *
 * document.referrer is set once per full page load. After sign-in, a bookmark, the
 * home-screen app or a typed address it is empty (or another site), and it never changes
 * on in-app navigation, so Back buttons that relied on it always jumped to their fallback
 * page and added a history entry instead of going back.
 */
const KEY = "cw:in-app-history";

export function hasInAppHistory(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(KEY) === "1" && window.history.length > 1;
  } catch {
    return false;
  }
}

function mark(v: "0" | "1") {
  try {
    window.sessionStorage.setItem(KEY, v);
  } catch {
    /* private mode: Back buttons use their fallback */
  }
}

export function InAppHistoryTracker() {
  const pathname = usePathname();
  const first = useRef<string | null>(null);

  useEffect(() => {
    if (first.current === null) {
      first.current = pathname;
      // Full page load: a reload or browser back/forward keeps what this tab knew;
      // a fresh load counts only if it came from a page of this app in this tab.
      const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
      const type = nav?.type ?? "navigate";
      if (type === "navigate") {
        const fromApp = !!document.referrer && document.referrer.startsWith(window.location.origin);
        mark(fromApp && window.history.length > 1 ? "1" : "0");
      }
      return;
    }
    if (pathname !== first.current) mark("1");
  }, [pathname]);

  return null;
}
