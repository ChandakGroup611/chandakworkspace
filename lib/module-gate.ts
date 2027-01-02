// =========================================================================
// MODULE GATE — one rule for "which module opens after sign-in"
//
//   1. Only one module allowed     → open it.
//   2. A default module is saved    → open it.
//   3. Otherwise                    → the "Choose a module" screen, every time,
//                                     until the person saves a default.
//   A deep link (e.g. a task link from an email) still opens, but only once rules 1–2
//   apply or the person picks that link's module on the selection screen.
//
// "module_chosen" is a browser-session cookie (no expiry): it is set once a module has been
// opened by one of the rules above and cleared at every sign-in, so re-opening the browser or
// signing in again always goes through the rules — the page you happened to be on last time,
// or the module the browser last remembered, no longer decides where you land.
// =========================================================================

export const MODULE_CHOSEN_COOKIE = "module_chosen";

// =========================================================================
// SWITCHED-OFF MODULES — hidden from every module list and closed to visitors.
// Nothing is deleted: the module's pages, data, roles and access rows all stay.
// To switch a module back on, remove its code from this list and release.
//   CHANDAK_MEET: switched off on 24 Dec 2026 at the owner's request (not in use for now).
// =========================================================================
export const DISABLED_MODULE_CODES: ReadonlySet<string> = new Set(["CHANDAK_MEET"]);

export function isModuleDisabled(code?: string | null): boolean {
  return Boolean(code && DISABLED_MODULE_CODES.has(code));
}

export const MODULE_HOME: Record<string, string> = {
  TASK_WORKFLOW: "/",
  VEHICLE_DESK: "/vehicle",
  DESIGN_TRACKING: "/design/cockpit",
  DASHBOARDS: "/dashboards",
  CHANDAK_MEET: "/meet",
  ORG_BUDGET: "/budget",
  AUDIT_LENS: "/audit",
  AMC: "/amc",
  CHANDAK_MESSENGER: "/messenger",
  LIAISON: "/liaison",
  HOD_MEET: "/leadership-action-meeting",
};

/** Module that owns a path, or null if the path is shared across modules (e.g. /settings, /profile). */
export function moduleOfPath(path: string): string | null {
  if (path.startsWith("/vehicle")) return "VEHICLE_DESK";
  if (path.startsWith("/design")) return "DESIGN_TRACKING";
  if (path.startsWith("/dashboards")) return "DASHBOARDS";
  if (path.startsWith("/meet")) return "CHANDAK_MEET";
  if (path.startsWith("/budget")) return "ORG_BUDGET";
  if (path.startsWith("/audit")) return "AUDIT_LENS";
  if (path.startsWith("/amc")) return "AMC";
  if (path.startsWith("/liaison")) return "LIAISON";
  if (path.startsWith("/leadership-action-meeting")) return "HOD_MEET";
  if (
    path.startsWith("/messenger") ||
    path.startsWith("/settings") ||
    path.startsWith("/rbac") ||
    path.startsWith("/iam") ||
    path.startsWith("/users") ||
    path.startsWith("/masters") ||
    path.startsWith("/admin") ||
    path.startsWith("/learning") ||
    path.startsWith("/knowledge") ||
    path.startsWith("/notifications") ||
    path.startsWith("/communication") ||
    path.startsWith("/identity") ||
    path.startsWith("/email") ||
    path.startsWith("/support") ||
    path.startsWith("/subscription") ||
    path.startsWith("/profile") ||
    path.startsWith("/select-module") ||
    path.startsWith("/no-access") ||
    path.startsWith("/change-password") ||
    path.startsWith("/login") ||
    path.startsWith("/register") ||
    path.startsWith("/auth/") ||
    path.startsWith("/share/") ||
    path.startsWith("/verify-drawing") ||
    path.startsWith("/offline")
  ) {
    return null;
  }
  return "TASK_WORKFLOW";
}

/** A "next" value worth honouring: a real page, not a module home, login or the selection screen. */
export function isDeepLink(next?: string | null): next is string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return false;
  const path = next.split("?")[0].split("#")[0];
  if (path === "/" || path.startsWith("/login") || path.startsWith("/register") || path.startsWith("/select-module") || path.startsWith("/auth/")) return false;
  return !Object.values(MODULE_HOME).includes(path);
}

/** Browser-side helpers (no-ops on the server). */
export function markModuleChosen() {
  if (typeof document !== "undefined") document.cookie = `${MODULE_CHOSEN_COOKIE}=1; path=/; max-age=2592000; SameSite=Lax`;
}
export function clearModuleChosen() {
  if (typeof document !== "undefined") document.cookie = `${MODULE_CHOSEN_COOKIE}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
}
