"use client";

/**
 * Pull to refresh (approved 1 Dec 2026, board 13 "G").
 * Only in the installed app (opened from the home-screen icon), where there is no browser
 * reload button. At the top of a page, pull down and let go to reload it. In a normal
 * browser tab nothing changes: the browser's own pull-to-refresh keeps working.
 */
import React, { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";

const TRIGGER = 72;

export function PullToRefresh({ scrollRef }: { scrollRef: React.RefObject<HTMLElement | null> }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const startY = useRef<number | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    const installed =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const el = scrollRef.current;
    if (!installed || !el) return;

    const onStart = (e: TouchEvent) => {
      // only from the very top of the page, and not from inside a dialog or a sideways list
      if (el.scrollTop > 0 || e.touches.length !== 1 || document.querySelector("[role='dialog'][data-state='open']")) { startY.current = null; return; }
      startY.current = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY.current === null) return;
      const dy = e.touches[0].clientY - startY.current;
      pullRef.current = dy <= 0 || el.scrollTop > 0 ? 0 : Math.min(110, dy * 0.5);
      setPull(pullRef.current);
    };
    const onEnd = () => {
      if (startY.current === null) return;
      startY.current = null;
      const p = pullRef.current;
      pullRef.current = 0;
      setPull(0);
      if (p >= TRIGGER) {
        setBusy(true);
        window.location.reload();
      }
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [scrollRef]);

  if (!pull && !busy) return null;
  const ready = pull >= TRIGGER || busy;
  return (
    <div className="app-ptr" style={{ transform: `translateY(${busy ? 40 : pull * 0.6}px)`, opacity: busy ? 1 : Math.min(1, pull / 40) }} role="status" aria-live="polite">
      <RefreshCw className={`h-5 w-5 ${busy ? "animate-spin" : ""}`} style={busy ? undefined : { transform: `rotate(${pull * 3}deg)` }} aria-hidden />
      <span className="sr-only">{busy ? "Refreshing" : ready ? "Let go to refresh" : "Pull to refresh"}</span>
    </div>
  );
}
