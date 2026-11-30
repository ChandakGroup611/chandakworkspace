// Removes the Design Tracking data cached in this browser. Called on sign-out, so the next
// person on a shared computer doesn't start with the previous person's projects.
export function clearDesignBrowserCache(): void {
  if (typeof window === "undefined") return;
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("CHANDAK_DESIGN_MASTER_STORE")) window.localStorage.removeItem(k);
    }
  } catch {
    // storage unavailable
  }
}
