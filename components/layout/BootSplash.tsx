"use client";
/* ui-audit-allow hex-literal: the opening screen is always gold on dark, in every theme (owner, 7 Dec 2026) */

/**
 * Opening screen of the installed app (owner, 7 Dec 2026): the Chandak pyramid (loader style C)
 * in shiny gold on a dark background, building and turning for about two seconds when the app is launched from
 * the home screen. It carries on seamlessly from the phone's own splash (dark background + the
 * gold app icon, see app/manifest.ts). Shown once when the installed app is launched, and once
 * right after every sign-in (password or Microsoft), on phones and laptops alike. Never on /login. Styles: app/styles/loader.css (.gp-*, .cw-boot).
 */
import React, { useEffect } from "react";

const GOLD = ["#8a5a12", "#a8701a", "#c28a22", "#d9a52e", "#e9bd45", "#f5d36a", "#fde58f"];
const PX = 150;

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

  const t = Math.round(PX * 0.095);
  const step = Math.round(PX * 0.118);
  return (
    <div className="cw-boot" aria-hidden>
      <div style={{ position: "relative", width: PX * 2, height: PX * 1.7 }}>
        <div className="gp-iso gp-spin" style={{ bottom: Math.round(PX * 0.5) }}>
          <div className="gp-glow" style={{ "--sz": `${Math.round(PX * 1.7)}px` } as React.CSSProperties} />
          {GOLD.map((c, i) => (
            <div
              key={c}
              className="gp-b"
              style={{ "--sz": `${Math.round(PX * (1 - i * 0.13))}px`, "--t": `${t}px`, "--z": `${i * step}px`, "--c": c, "--sd": `${i * 0.08}s`, "--i": i } as React.CSSProperties}
            >
              <div className="gp-fs" />
              <div className="gp-fe" />
              <div className="gp-tp" />
            </div>
          ))}
        </div>
      </div>
      <div className="cw-boot-word">CHANDAK</div>
      <div className="cw-boot-motto">PROMISES MADE. PROMISES KEPT.</div>
    </div>
  );
}
