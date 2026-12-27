"use client";

import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown } from "lucide-react";

/** Settings in sections that open and close one by one, with Expand all and Collapse all. Remembered in this browser. */
export function SettingsSections({ sections }: { sections: { id: string; title: string; hint?: string; content: React.ReactNode }[] }) {
  const all = sections.map((s) => s.id);
  const [open, setOpen] = useState<string[]>(all);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("hod-settings-open") || "null");
      if (Array.isArray(saved)) setOpen(saved.map(String));
    } catch {
      // keep all open
    }
  }, []);
  const save = (next: string[]) => {
    setOpen(next);
    try {
      localStorage.setItem("hod-settings-open", JSON.stringify(next));
    } catch {
      // private mode
    }
  };
  const btn = "inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13px] font-medium hover:bg-surface-hover";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => save(all)} className={btn}><ChevronsUpDown className="h-4 w-4" aria-hidden /> Expand all</button>
        <button type="button" onClick={() => save([])} className={btn}><ChevronsDownUp className="h-4 w-4" aria-hidden /> Collapse all</button>
      </div>
      {sections.map((s) => {
        const on = open.includes(s.id);
        return (
          <section key={s.id} className="rounded-xl border border-border bg-surface shadow-sm">
            <button
              type="button"
              aria-expanded={on}
              aria-controls={`hod-set-${s.id}`}
              onClick={() => save(on ? open.filter((x) => x !== s.id) : [...open, s.id])}
              className="flex w-full items-center gap-3 px-4 py-3 text-left"
            >
              <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${on ? "" : "-rotate-90"}`} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-heading">{s.title}</span>
                {s.hint && <span className="block text-[12.5px] text-muted">{s.hint}</span>}
              </span>
            </button>
            <div id={`hod-set-${s.id}`} hidden={!on} className="space-y-4 border-t border-border p-3 sm:p-4">
              {s.content}
            </div>
          </section>
        );
      })}
    </div>
  );
}
