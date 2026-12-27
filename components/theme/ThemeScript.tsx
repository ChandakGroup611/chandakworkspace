/**
 * Render inside <head> in app/layout.tsx, BEFORE any stylesheet-dependent content:
 * Runs synchronously before first paint and applies saved theme, density, accent,
 * font, weight, line-height, and text sizes — zero flash of wrong theme.
 */
import {
  THEMES,
  LEGACY_THEME_MAP,
  DEFAULT_THEME,
  DEFAULT_DARK_THEME,
  FONTS,
  WEIGHT_PROFILES,
  LINE_HEIGHTS,
  STORAGE_KEYS,
} from "./theme-registry";

const modes = Object.fromEntries(THEMES.map((t) => [t.id, t.mode]));
const fonts = Object.fromEntries(Object.entries(FONTS).map(([k, v]) => [k, v.stack]));
const lineHeights = Object.fromEntries(Object.entries(LINE_HEIGHTS).map(([k, v]) => [k, String(v.value)]));

const script = `(function(){try{
var d=document.documentElement,ls=window.localStorage;
var M=${JSON.stringify(modes)},L=${JSON.stringify(LEGACY_THEME_MAP)},F=${JSON.stringify(fonts)},W=${JSON.stringify(WEIGHT_PROFILES)},LH=${JSON.stringify(lineHeights)},K=${JSON.stringify(STORAGE_KEYS)};
var mp=ls.getItem(K.modePref);
var t=ls.getItem(K.theme)||"${DEFAULT_THEME}";if(!M[t])t=L[t]||"${DEFAULT_THEME}";
if(mp==="system"){var sysDark=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;if(sysDark&&M[t]!=="dark")t="${DEFAULT_DARK_THEME}";if(!sysDark&&M[t]!=="light")t="${DEFAULT_THEME}";}
var m=M[t];
d.setAttribute("data-theme",t);d.setAttribute("data-mode",m);
d.classList.add(m==="dark"?"theme-dark":"theme-light");if(m==="dark")d.classList.add("dark");
d.style.colorScheme=m;
var dn=ls.getItem(K.density);d.setAttribute("data-density",dn==="compact"||dn==="dense"?dn:"comfortable");
var a=ls.getItem(K.accent);if(a&&a!=="theme-default"&&a.charAt(0)!=="#")d.setAttribute("data-accent",a);
var f=ls.getItem(K.font);d.style.setProperty("--app-font-family",F[f]||F.inter);
var w=W[ls.getItem(K.weight)]||W.standard;d.style.setProperty("--ui-weight-semibold",w.semibold);d.style.setProperty("--ui-weight-bold",w.bold);d.style.setProperty("--ui-weight-extrabold",w.extrabold);
var lh=LH[ls.getItem(K.lineHeight)]||LH.normal;d.style.setProperty("--app-line-height",lh);
var b=parseInt(ls.getItem(K.baseSize)||"",10);if(b>=12&&b<=20){d.style.setProperty("--base-font-size",b+"px");d.style.setProperty("--text-scale-ratio",String(b/16));}
var s=parseInt(ls.getItem(K.subtextSize)||"",10);if(s>=10&&s<=18)d.style.setProperty("--subtext-font-size",s+"px");
}catch(e){document.documentElement.setAttribute("data-theme","${DEFAULT_THEME}");document.documentElement.setAttribute("data-mode","light");}})();`;

export function ThemeScript() {
  return <script id="chandak-theme-init" dangerouslySetInnerHTML={{ __html: script }} suppressHydrationWarning />;
}
