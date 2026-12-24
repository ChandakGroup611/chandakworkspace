"use client";

import { useEffect, useState } from "react";

/**
 * Subscribe to a CSS media query after mount without causing SSR hydration mismatches.
 * Defaults to `defaultValue` on the server / initial hydration pass, then syncs immediately on mount.
 */
export function useMediaQuery(query: string, defaultValue = true): boolean {
  const [matches, setMatches] = useState<boolean>(defaultValue);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();

    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    // Legacy Safari/WebView fallback
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, [query]);

  return matches;
}

/** Matches Tailwind `lg` breakpoint (`>= 1024px`) so mobile cards and desktop tables never double-mount. */
export function useIsDesktop(): boolean {
  return useMediaQuery("(min-width: 1024px)", true);
}
