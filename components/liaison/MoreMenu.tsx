"use client";

import React, { useEffect, useRef, useState } from "react";
import { MoreHorizontal, ChevronDown } from "lucide-react";

/**
 * One "More" / "⋯" menu for secondary actions (round 2 rule 7, 14 Dec 2026).
 * The items stay mounted while the menu is closed, so an item that opens its own dialog keeps it open.
 */
export function MoreMenu({ label, children, align = "end" }: { label?: string; children: React.ReactNode; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={ref} className={`relative ${open ? "z-[var(--z-popover)]" : ""}`}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label ? undefined : "More actions"}
        onClick={() => setOpen((o) => !o)}
        className={
          label
            ? "inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3.5 text-[14px] font-medium text-foreground hover:bg-surface-hover sm:h-9"
            : "inline-flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground sm:h-9 sm:w-9"
        }
      >
        {label ? (
          <>
            {label} <ChevronDown className="h-4 w-4" aria-hidden />
          </>
        ) : (
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        )}
      </button>
      <div
        role="menu"
        hidden={!open}
        onClick={(e) => {
          if ((e.target as Element).closest("button,a")) setOpen(false);
        }}
        className={`absolute top-full z-[var(--z-popover)] mt-1 min-w-[200px] rounded-lg border border-border bg-elevated p-1 shadow-lg ${align === "end" ? "right-0" : "left-0"} [&_a]:flex [&_a]:w-full [&_a]:justify-start [&_a]:border-0 [&_a]:bg-transparent [&_a]:shadow-none [&_button]:flex [&_button]:w-full [&_button]:justify-start [&_button]:border-0 [&_button]:bg-transparent [&_button]:shadow-none [&_select]:w-full`}
      >
        {children}
      </div>
    </div>
  );
}

/** A plain item for MoreMenu. */
export function MenuItem({ onClick, disabled, danger, children }: { onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`h-10 items-center gap-2 rounded-md px-3 text-left text-[13.5px] hover:!bg-surface-hover disabled:opacity-40 ${danger ? "text-danger-text" : "text-foreground"}`}
    >
      {children}
    </button>
  );
}
