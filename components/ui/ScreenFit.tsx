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

type Fix = () => void;

/** Elements worth checking: on screen or within two screens of it (the rest is checked on scroll). */
function candidates(main: HTMLElement): HTMLElement[] {
  const all = main.querySelectorAll<HTMLElement>("button, a, input, select, textarea, label, [role='tab'], h1, h2, h3, h4, p, span, td, th, strong, b, div:not(:has(> *))");
  return Array.from(all);
}

/**
 * Reads only (no changes while reading, so the browser never has to lay the page out again
 * mid-way). Returns the fixes to apply. Works through `items` from `start` until `deadline`
 * and returns where it stopped, so a long page is done in small slices between taps.
 */
function readSlice(items: HTMLElement[], start: number, deadline: number, main: HTMLElement, ctx: Ctx, fixes: Fix[], marked: Set<Element>): number {
  const limit = main.getBoundingClientRect().right + 1;
  const vh = window.innerHeight;
  let i = start;
  for (; i < items.length; i++) {
    if ((i & 15) === 0 && performance.now() > deadline) return i;
    const el = items[i];
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.left >= limit || r.bottom < -vh || r.top > vh * 3) continue;
    if (el.closest("[data-fit-skip], [aria-hidden='true'], [role='dialog'], [role='menu'], [role='listbox']")) continue;

    // a leaf's text can run past its own box: measure where the text ends
    const right = el.children.length === 0 ? Math.max(r.right, r.left + el.scrollWidth) : r.right;

    // 1. clipped inside its own card / box (not the screen)
    let clip: HTMLElement | null = null;
    for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
      const cs = ctx.gcs(p);
      if (isScroller(cs)) break;
      if (isClipper(cs)) { clip = p; break; }
    }
    if (clip && !clip.hasAttribute("data-fit-scroll") && !marked.has(clip)) {
      const cr = clip.getBoundingClientRect();
      if (right > cr.right + 2 && r.left < cr.right) {
        const table = el.closest("table");
        const c = clip;
        if (table && c.contains(table)) {
          marked.add(c); fixes.push(() => c.setAttribute("data-fit-scroll", ""));
          continue;
        }
        const leaf = el.children.length === 0;
        const fs = parseFloat(ctx.gcs(el).fontSize);
        if (leaf && fs >= BIG_FONT && !el.hasAttribute("data-fit-font")) {
          const avail = cr.right - r.left - 4;
          const scale = Math.max(MIN_SCALE, Math.min(1, avail / (right - r.left)));
          const size = `${Math.floor(fs * scale * 10) / 10}px`;
          fixes.push(() => { el.setAttribute("data-fit-font", String(fs)); el.style.fontSize = size; });
          continue;
        }
        // text already shortened on purpose with "…" stays as it is
        if (leaf && !el.hasAttribute("data-fit-text") && ctx.gcs(el).textOverflow !== "ellipsis") {
          fixes.push(() => el.setAttribute("data-fit-text", ""));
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
      if (marked.has(p)) break;
      const cs = ctx.gcs(p);
      const t = p;
      if (isScroller(cs)) {
        // reachable when the scroll row itself fits; otherwise narrow it so it can scroll
        if (p.getBoundingClientRect().right > limit + 2 && !p.hasAttribute("data-fit-narrow")) {
          marked.add(t); fixes.push(() => t.setAttribute("data-fit-narrow", ""));
        }
        break;
      }
      // a one-column grid whose column grew wider than the screen: the column fits the screen
      if (cs.display === "grid" && !p.hasAttribute("data-fit-grid") && !cs.gridTemplateColumns.trim().includes(" ") && p.scrollWidth > p.clientWidth + 2) {
        marked.add(t); fixes.push(() => t.setAttribute("data-fit-grid", ""));
        break;
      }
      // the row (not a button inside it) wraps: when it runs past the screen or its content overflows it
      if (isRowFlex(cs) && !p.matches("button, a, [role='button'], [role='tab']") && (p.getBoundingClientRect().right > limit + 2 || p.scrollWidth > p.clientWidth + 2)) {
        marked.add(t); fixes.push(() => t.setAttribute("data-fit-wrap", ""));
        break;
      }
    }
  }
  return i;
}

/** Fade the edge of sideways-scrolling rows (tabs, chips) while there is more to see. */
function markMore(main: HTMLElement, ctx: Ctx) {
  // read everything first, then change, so the page is laid out once
  const todo: [HTMLElement, boolean][] = [];
  main.querySelectorAll<HTMLElement>("[role='tablist'], nav, ul, [data-fit-narrow], [data-fit-more], .overflow-x-auto, .hide-scrollbar").forEach((el) => {
    let more = false;
    if (el.clientHeight <= 90 && el.scrollWidth > el.clientWidth + 4 && isScroller(ctx.gcs(el))) more = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    if (more !== el.hasAttribute("data-fit-more")) todo.push([el, more]);
  });
  todo.forEach(([el, more]) => el.toggleAttribute("data-fit-more", more));
}

function resetFonts(main: HTMLElement) {
  main.querySelectorAll<HTMLElement>("[data-fit-font]").forEach((el) => {
    el.style.fontSize = "";
    el.removeAttribute("data-fit-font");
  });
}

const SLICE_MS = 8;        // longest the helper works before letting the phone handle taps
const QUIET_MS = 600;     // waits until the page stops changing for this long
const RUNS_PER_PAGE = 6;  // automatic runs per page; a tap, scroll, resize or new page allows more

export function ScreenFit() {
  useEffect(() => {
    let timer = 0;
    let busy = false;
    let pending = false;
    let runsLeft = RUNS_PER_PAGE;
    let lastPath = location.pathname;
    let stopped = false;

    const later = (fn: () => void) => window.setTimeout(fn, 0);

    const fit = () => {
      if (stopped || window.innerWidth >= MAX_W || document.hidden) return;
      const main = document.querySelector<HTMLElement>("main#main-content") || document.querySelector<HTMLElement>("main");
      if (!main) return;
      busy = true;
      let round = 0;
      const startRound = () => {
        const cache = new Map<Element, CSSStyleDeclaration>();
        const ctx: Ctx = { gcs: (el) => { let v = cache.get(el); if (!v) { v = getComputedStyle(el); cache.set(el, v); } return v; } };
        const items = candidates(main);
        const fixes: Fix[] = [];
        const marked = new Set<Element>();
        let at = 0;
        const step = () => {
          if (stopped) { busy = false; return; }
          try {
            at = readSlice(items, at, performance.now() + SLICE_MS, main, ctx, fixes, marked);
          } catch { at = items.length; }
          if (at < items.length) { later(step); return; }
          // all read: apply every change at once
          try {
            fixes.forEach((f) => f());
            if (round === 0 || !fixes.length) markMore(main, ctx);
          } catch { /* display helper only: never break the page */ }
          round++;
          if (fixes.length && round < 3) { later(startRound); return; }
          busy = false;
          if (pending) { pending = false; schedule(); }
        };
        step();
      };
      startRound();
    };

    const schedule = (fresh = false) => {
      if (fresh) runsLeft = RUNS_PER_PAGE;
      if (location.pathname !== lastPath) { lastPath = location.pathname; runsLeft = RUNS_PER_PAGE; }
      if (runsLeft <= 0) return;
      if (busy) { pending = true; return; }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        if (busy) { pending = true; return; }
        runsLeft--;
        fit();
      }, QUIET_MS);
    };

    schedule();
    const observer = new MutationObserver((records) => {
      if (window.innerWidth >= MAX_W) return;
      // react only to new or removed elements, never to our own attribute changes or ticking text
      if (!records.some((rec) => rec.type === "childList" && (rec.addedNodes.length > 0 || rec.removedNodes.length > 0) && Array.from(rec.addedNodes).some((n) => n.nodeType === 1))) return;
      schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    let lastW = window.innerWidth;
    const onResize = () => {
      if (Math.abs(window.innerWidth - lastW) < 20) return;
      lastW = window.innerWidth;
      const main = document.querySelector<HTMLElement>("main");
      if (main) resetFonts(main);
      schedule(true);
    };
    let scrollTimer = 0;
    const onScroll = (e: Event) => {
      const el = e.target;
      if (el instanceof HTMLElement && el.clientHeight <= 90 && el.scrollWidth > el.clientWidth + 4) {
        el.toggleAttribute("data-fit-more", el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
        return;
      }
      // Only run remaining initial passes on scroll stop without resetting runsLeft on every list scroll gesture.
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => schedule(false), 600);
    };
    const onTap = () => schedule(true);
    // a page opened in a background tab is fitted when it is first shown
    const onVisible = () => { if (!document.hidden) schedule(true); };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("click", onTap, { capture: true, passive: true });
    return () => {
      stopped = true;
      observer.disconnect();
      window.clearTimeout(timer);
      window.clearTimeout(scrollTimer);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("click", onTap, { capture: true });
    };
  }, []);
  return null;
}
