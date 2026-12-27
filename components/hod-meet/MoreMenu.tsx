"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

/** "More" button that opens a short menu of less-used actions. Closes on outside click or Escape. */
export function MoreMenu({ children, label = "More" }: { children: React.ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover">
        {label} <ChevronDown className="h-4 w-4" aria-hidden />
      </button>
      {/* kept in the page while closed so buttons inside keep their state (an export can finish) */}
      <div role="menu" hidden={!open} className="absolute right-0 top-12 z-30 flex w-60 flex-col gap-1 rounded-xl border border-border bg-surface p-2 shadow-lg [&_button]:w-full [&_button]:justify-start [&_a]:w-full">
        {children}
      </div>
    </div>
  );
}
