"use client";
/* ui-audit-allow hex-literal: the opening screen is always gold on dark, in every theme (owner, 7 Dec 2026) */

/**
 * Opening screen (owner, 7 Dec 2026; badge since 22 Dec 2026): the Chandak 40-years badge, drawn as a
 * sharp vector (public/chandak-40-badge.svg) in shiny gold on a dark background, with a turning gold
 * ring and a sheen, for about three seconds. It carries on seamlessly from the phone's own splash (dark background + the
 * gold app icon, see app/manifest.ts). Shown once when the installed app is launched, and once
 * right after every sign-in (password or Microsoft), on phones and laptops alike. Never on /login. Styles: app/styles/loader.css (.gp-*, .cw-boot).
 */
import React, { useEffect } from "react";


// Runs in <head> before the page paints, so the app never flashes before the opening screen.
const script = `(function(){try{
  var p = location.pathname;
  if (p.indexOf('/login') === 0 || p.indexOf('/auth') === 0) return;
  var afterLogin = sessionStorage.getItem('cw_boot_next') === '1';
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  var appLaunch = standalone && !sessionStorage.getItem('cw_booted');
  if (!afterLogin && !appLaunch) return;
  sessionStorage.removeItem('cw_boot_next');
  sessionStorage.setItem('cw_booted', '1');
  document.documentElement.classList.add('cw-booting');
  setTimeout(function(){ document.documentElement.classList.remove('cw-booting','cw-boot-out'); }, 6000);
}catch(e){}})();`;

export function BootSplashScript() {
  return <script id="chandak-boot-init" dangerouslySetInnerHTML={{ __html: script }} suppressHydrationWarning />;
}

export function BootSplash() {
  // A sign-in code left in the address after Microsoft sign-in is tidied away once the session is set.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.pathname.startsWith("/auth") || url.pathname.startsWith("/login") || !url.searchParams.has("code")) return;
    const t = window.setTimeout(() => {
      url.searchParams.delete("code");
      window.history.replaceState(window.history.state, "", url.pathname + (url.search ? url.search : "") + url.hash);
    }, 2500);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    if (!html.classList.contains("cw-booting")) return;
    const out = window.setTimeout(() => html.classList.add("cw-boot-out"), 3900);
    const done = window.setTimeout(() => html.classList.remove("cw-booting", "cw-boot-out"), 4550);
    return () => {
      window.clearTimeout(out);
      window.clearTimeout(done);
    };
  }, []);

  return (
    <div className="cw-boot" aria-hidden>
      <div className="cw-boot-emblem">
        <span className="cw-boot-glow" />
        <span className="cw-boot-ring" />
        <span className="cw-boot-badge" />
      </div>
      <div className="cw-boot-motto">PROMISES MADE. PROMISES KEPT.</div>
    </div>
  );
}
