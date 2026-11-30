"use client";

import { useEffect } from "react";

/**
 * Keeps every page usable on phones and tablets (30 Nov 2026).
 *
 * On screens under 1024 px the page hides anything wider than the screen (globals.css:
 * `main { overflow-x: clip }`), so a row of buttons or filters that doesn't fit used to be
 * cut off with no way to reach it. A check of 82 pages at 360 px found that on 17 of them,
 * plus large rupee amounts and tables cut off inside cards in Fleet. This helper looks for
 * anything that runs past the right edge of the screen and fixes it with display-only changes:
 *
 *  - a row of buttons or filters that doesn't fit wraps onto the next line
 *  - a sideways-scrolling row that is itself wider than the screen is narrowed so it scrolls
 *  - a large number (20 px or more) cut off by its card shrinks just enough to fit (min 70%)
 *  - a table cut off by its card scrolls sideways inside the card
 *  - other text cut off by its card wraps
 *  - a one-column grid whose column grew wider than the screen fits the screen again
 *  - rows that scroll sideways fade at the edge while there is more to see
 *
 * Nothing is removed, moved or hidden; laptops and desktops (1024 px and up) are not touched.
 * The CSS for the data-fit-* attributes is in app/styles/responsive.css.
 */

const MAX_W = 1024;
const BIG_FONT = 20;
const MIN_SCALE = 0.7;

type Ctx = { gcs: (el: Element) => CSSStyleDeclaration };

function isScroller(cs: CSSStyleDeclaration) {
  return cs.overflowX === "auto" || cs.overflowX === "scroll";
}
function isClipper(cs: CSSStyleDeclaration) {
  return cs.overflowX === "hidden" || cs.overflowX === "clip";
}
function isRowFlex(cs: CSSStyleDeclaration) {
  return (cs.display === "flex" || cs.display === "inline-flex") && cs.flexDirection.startsWith("row") && cs.flexWrap === "nowrap";
}

/** One pass. Returns true when something was changed (layout moved, so run again). */
function fitPass(main: HTMLElement, ctx: Ctx): boolean {
  const limit = main.getBoundingClientRect().right + 1;
  let changed = false;
  const items = main.querySelectorAll<HTMLElement>("button, a, input, select, textarea, label, [role='tab'], h1, h2, h3, h4, p, span, td, th, strong, b, div:not(:has(> *))");
  for (const el of items) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.left >= limit || el.closest("[data-fit-skip], [aria-hidden='true'], [role='dialog'], [role='menu'], [role='listbox']")) continue;

    // a leaf's text can run past its own box: measure where the text ends
    const right = el.children.length === 0 ? Math.max(r.right, r.left + el.scrollWidth) : r.right;

    // 1. clipped inside its own card / box (not the screen)
    let clip: HTMLElement | null = null;
    for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
      const cs = ctx.gcs(p);
      if (isScroller(cs)) break;
      if (isClipper(cs)) { clip = p; break; }
    }
    if (clip && !clip.hasAttribute("data-fit-scroll")) {
      const cr = clip.getBoundingClientRect();
      if (right > cr.right + 2 && r.left < cr.right) {
        const table = el.closest("table");
        if (table && clip.contains(table)) {
          clip.setAttribute("data-fit-scroll", "");
          changed = true;
          continue;
        }
        const leaf = el.children.length === 0;
        const fs = parseFloat(ctx.gcs(el).fontSize);
        if (leaf && fs >= BIG_FONT && !el.hasAttribute("data-fit-font")) {
          const avail = cr.right - r.left - 4;
          const scale = Math.max(MIN_SCALE, Math.min(1, avail / (right - r.left)));
          el.setAttribute("data-fit-font", String(fs));
          el.style.fontSize = `${Math.floor(fs * scale * 10) / 10}px`;
          changed = true;
          continue;
        }
        // text already shortened on purpose with "…" stays as it is
        if (leaf && !el.hasAttribute("data-fit-text") && ctx.gcs(el).textOverflow !== "ellipsis") {
          el.setAttribute("data-fit-text", "");
          changed = true;
          continue;
        }
      }
    }

    // 2. past the right edge of the screen
    if (r.right <= limit + 2) continue;
    // reachable already when it sits in a sideways-scrolling box that fits the screen
    let sc = el.parentElement;
    while (sc && sc !== main && !isScroller(ctx.gcs(sc))) sc = sc.parentElement;
    if (sc && sc !== main && sc.getBoundingClientRect().right <= limit + 2) continue;
    for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
      const cs = ctx.gcs(p);
      if (isScroller(cs)) {
        // reachable when the scroll row itself fits; otherwise narrow it so it can scroll
        if (p.getBoundingClientRect().right > limit + 2 && !p.hasAttribute("data-fit-narrow")) {
          p.setAttribute("data-fit-narrow", "");
          changed = true;
        }
        break;
      }
      // a one-column grid whose column grew wider than the screen: the column fits the screen
      if (cs.display === "grid" && !p.hasAttribute("data-fit-grid") && !cs.gridTemplateColumns.trim().includes(" ") && p.scrollWidth > p.clientWidth + 2) {
        p.setAttribute("data-fit-grid", "");
        changed = true;
        break;
      }
      // the row (not a button inside it) wraps: when it runs past the screen or its content overflows it
      if (isRowFlex(cs) && !p.matches("button, a, [role='button'], [role='tab']") && (p.getBoundingClientRect().right > limit + 2 || p.scrollWidth > p.clientWidth + 2)) {
        p.setAttribute("data-fit-wrap", "");
        changed = true;
        break;
      }
    }
  }
  return changed;
}

/** Fade the edge of sideways-scrolling rows (tabs, chips) while there is more to see. */
function markMore(main: HTMLElement, ctx: Ctx) {
  main.querySelectorAll<HTMLElement>("div, nav, ul").forEach((el) => {
    if (el.scrollWidth <= el.clientWidth + 4 || el.clientHeight > 90) { if (el.hasAttribute("data-fit-more")) el.removeAttribute("data-fit-more"); return; }
    if (!isScroller(ctx.gcs(el))) return;
    const more = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    if (more !== el.hasAttribute("data-fit-more")) el.toggleAttribute("data-fit-more", more);
  });
}

function resetFonts(main: HTMLElement) {
  main.querySelectorAll<HTMLElement>("[data-fit-font]").forEach((el) => {
    el.style.fontSize = "";
    el.removeAttribute("data-fit-font");
  });
}

export function ScreenFit() {
  useEffect(() => {
    let timer = 0;
    let running = false;
    let lastRun = 0;
    const run = () => {
      // at most about once a second, so pages with live counters stay smooth; a pass already
      // waiting is kept (not pushed back), so pages that keep changing while they load still get fitted
      if (timer) return;
      const wait = Math.max(250, 1000 - (Date.now() - lastRun));
      timer = window.setTimeout(() => {
        timer = 0;
        if (running || window.innerWidth >= MAX_W || document.hidden) return;
        lastRun = Date.now();
        const main = document.querySelector<HTMLElement>("main#main-content") || document.querySelector<HTMLElement>("main");
        if (!main) return;
        running = true;
        try {
          for (let i = 0; i < 4; i++) {
            const cache = new Map<Element, CSSStyleDeclaration>();
            const ctx: Ctx = { gcs: (el) => { let v = cache.get(el); if (!v) { v = getComputedStyle(el); cache.set(el, v); } return v; } };
            const changed = fitPass(main, ctx);
            if (i === 0 || !changed) markMore(main, ctx);
            if (!changed) break;
          }
        } catch {
          /* display helper only: never break the page */
        } finally {
          running = false;
        }
      }, wait);
    };

    run();
    const observer = new MutationObserver((records) => {
      if (window.innerWidth >= MAX_W) return;
      // ignore our own attribute changes
      if (records.every((rec) => rec.type === "attributes" && String(rec.attributeName).startsWith("data-fit"))) return;
      run();
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    let lastW = window.innerWidth;
    const onResize = () => {
      if (Math.abs(window.innerWidth - lastW) < 20) return;
      lastW = window.innerWidth;
      const main = document.querySelector<HTMLElement>("main");
      if (main) resetFonts(main);
      run();
    };
    const onScroll = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || el.clientHeight > 90 || el.scrollWidth <= el.clientWidth + 4) return;
      el.toggleAttribute("data-fit-more", el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    // a page opened in a background tab is fitted when it is first shown
    const onVisible = () => { if (!document.hidden) run(); };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, []);
  return null;
}
