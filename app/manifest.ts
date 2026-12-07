import type { MetadataRoute } from "next";
/* ui-audit-allow hex-literal: W3C Web App Manifest JSON requires literal hex color strings */

/**
 * Install as an app (approved 1 Dec 2026, board 13 "A"): "Add to home screen" on Android and
 * iPhone, or "Install" in Chrome, gives a Chandak icon that opens full-screen without the
 * browser bar. Served at /manifest.webmanifest (let through the sign-in check in middleware.ts).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Chandak Workspace",
    short_name: "Chandak",
    description: "Tasks, tickets, requirements, AMC, fleet and design tracking for Chandak Group",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0b1026", // opening (splash) screen: dark, behind the gold pyramid (7 Dec 2026)
    theme_color: "#ffffff",
    categories: ["business", "productivity"],
    icons: [
      { src: "/app-icon-gold-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon-gold-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app-icon-gold-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "My tasks", url: "/workspaces/tasks", icons: [{ src: "/app-icon-gold-192.png", sizes: "192x192" }] },
      { name: "Tickets", url: "/tickets", icons: [{ src: "/app-icon-gold-192.png", sizes: "192x192" }] },
      { name: "My support portal", url: "/support", icons: [{ src: "/app-icon-gold-192.png", sizes: "192x192" }] },
    ],
  };
}
