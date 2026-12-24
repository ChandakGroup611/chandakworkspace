"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type StepLink = { id: string; title: string };

/**
 * The step list on the Learning guide: chips on the phone, a sticky list on a laptop.
 * The step being read is highlighted in both lists and on its card, and follows the scroll.
 * Jumping to a step replaces the address hash, so Back leaves the guide instead of
 * walking through every step that was clicked.
 */
export function LearningStepsNav({ steps, variant }: { steps: StepLink[]; variant: "chips" | "list" }) {
  const active = useActiveStep(steps);
  const chipRefs = useRef<Record<string, HTMLAnchorElement | null>>({});

  // Keep the active chip in view on the phone
  useEffect(() => {
    if (variant !== "chips" || !active) return;
    chipRefs.current[active]?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [active, variant]);

  const go = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (jumpTo(id)) e.preventDefault();
  };

  if (variant === "chips") {
    return (
      <nav aria-label="Steps" className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
        {steps.map((s, i) => {
          const on = s.id === active;
          return (
            <a
              key={s.id}
              ref={(el) => {
                chipRefs.current[s.id] = el;
              }}
              href={`#${s.id}`}
              onClick={(e) => go(e, s.id)}
              aria-current={on ? "step" : undefined}
              className={cn(
                "inline-flex min-h-10 shrink-0 items-center rounded-full border px-3 py-1.5 text-[13px] sm:min-h-8",
                on ? "border-primary bg-accent-soft font-medium text-accent-soft-text" : "border-border bg-surface text-subtle hover:bg-surface-hover",
              )}
            >
              {i + 1}. {s.title}
            </a>
          );
        })}
      </nav>
    );
  }

  return (
    <nav aria-label="Steps" className="sticky top-4 rounded-xl border border-border bg-surface p-3 shadow-sm">
      <p className="px-2 pb-2 text-[13px] font-semibold text-heading">Steps</p>
      <ol className="space-y-0.5">
        {steps.map((s, i) => {
          const on = s.id === active;
          return (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                onClick={(e) => go(e, s.id)}
                aria-current={on ? "step" : undefined}
                className={cn(
                  "relative flex gap-2 rounded-md px-2 py-1.5 text-[13px]",
                  on
                    ? "bg-accent-soft font-medium text-accent-soft-text before:absolute before:inset-y-1 before:left-0 before:w-[3px] before:rounded-full before:bg-primary"
                    : "text-subtle hover:bg-surface-hover hover:text-foreground",
                )}
              >
                <span className={cn("w-5 shrink-0 tabular-nums", on ? "text-accent-soft-text" : "text-muted")}>{i + 1}.</span>
                <span>{s.title}</span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Scrolls to a step and marks it, replacing the hash so Back is not filled with steps. */
function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  window.history.replaceState(window.history.state, "", `#${id}`);
  setActiveStep(id);
  // Keep the chosen step lit while the smooth scroll runs (a step near the end may not reach the top)
  lockUntil = Date.now() + 1000;
  return true;
}

/* ---- one shared "which step is on screen" value for both lists ---- */
let current: string | null = null;
let lockUntil = 0;
const listeners = new Set<(id: string | null) => void>();
function setActiveStep(id: string | null) {
  current = id;
  listeners.forEach((l) => l(id));
  // Mark the card too, so the step being read stands out in the guide
  document.querySelectorAll<HTMLElement>("[data-learning-step]").forEach((el) => {
    if (el.id === id) el.setAttribute("data-active", "true");
    else el.removeAttribute("data-active");
  });
}

let watching = 0;
let stopWatching: (() => void) | null = null;
function watch(ids: string[]) {
  const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
  if (!els.length) return () => {};
  // The app scrolls inside <main>, not the window
  const scroller = (() => {
    for (let el = els[0].parentElement; el; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) return el;
    }
    return document.scrollingElement as HTMLElement;
  })();
  const pick = () => {
    if (Date.now() < lockUntil) return;
    // The step whose top has passed a line a third of the way down the screen; the last step once the page is at its end
    const line = window.innerHeight / 3;
    let id = els[0].id;
    for (const el of els) if (el.getBoundingClientRect().top <= line) id = el.id;
    if (scroller && scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) id = els[els.length - 1].id;
    if (id !== current) setActiveStep(id);
  };
  let frame = 0;
  const onScroll = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(pick);
  };
  const hash = decodeURIComponent(window.location.hash.slice(1));
  if (hash && ids.includes(hash)) setActiveStep(hash);
  else pick();
  // "Next: …" links on the cards jump the same way as the step list
  const onClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>("a[data-step-link]");
    const id = a?.dataset.stepLink;
    if (!id || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (jumpTo(id)) e.preventDefault();
  };
  window.addEventListener("scroll", onScroll, { passive: true, capture: true });
  window.addEventListener("resize", onScroll);
  document.addEventListener("click", onClick);
  return () => {
    document.removeEventListener("click", onClick);
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", onScroll, { capture: true });
    window.removeEventListener("resize", onScroll);
  };
}

function useActiveStep(steps: StepLink[]) {
  const [active, setActive] = useState<string | null>(current);
  const key = steps.map((s) => s.id).join(",");
  useEffect(() => {
    listeners.add(setActive);
    if (watching++ === 0) stopWatching = watch(key.split(","));
    setActive(current);
    return () => {
      listeners.delete(setActive);
      if (--watching === 0) {
        stopWatching?.();
        stopWatching = null;
        current = null;
      }
    };
  }, [key]);
  return active;
}
