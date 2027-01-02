"use client";

import React, { useEffect, useState } from "react";

const STORAGE_KEY = "hod-settings-active-v1";

/** Settings shown one section at a time (sharp left rail on desktop, pill tabs on phones). */
export function SettingsSections({
  sections,
}: {
  sections: { id: string; title: string; hint?: string; content: React.ReactNode }[];
}) {
  const [activeId, setActiveId] = useState<string>(sections[0]?.id || "");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && sections.some((s) => s.id === saved)) {
        setActiveId(saved);
      }
    } catch {
      // private mode
    }
  }, [sections]);

  const select = (id: string) => {
    setActiveId(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // private mode
    }
  };

  const current = sections.find((s) => s.id === activeId) || sections[0];
  if (!current) return null;

  return (
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[248px_minmax(0,1fr)]">
      {/* Mobile horizontal section tabs */}
      <nav aria-label="Settings sections" className="flex gap-1.5 overflow-x-auto pb-1 md:hidden">
        {sections.map((s) => {
          const active = s.id === current.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => select(s.id)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex h-9 shrink-0 items-center rounded-md border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                active ? "border-primary bg-primary/10 text-primary" : "border-border bg-surface text-subtle hover:bg-surface-hover"
              }`}
            >
              {s.title}
            </button>
          );
        })}
      </nav>

      {/* Desktop sticky section rail */}
      <aside className="hidden overflow-hidden rounded-lg border border-border bg-surface md:sticky md:top-4 md:block">
        <div className="border-b border-border bg-surface-hover/50 px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider text-subtle">
          Sections
        </div>
        <nav aria-label="Settings sections" className="p-1.5">
          {sections.map((s) => {
            const active = s.id === current.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => select(s.id)}
                aria-current={active ? "page" : undefined}
                className={`mb-0.5 block w-full rounded-md border-l-[3px] px-3 py-2 text-left text-[13px] transition-colors last:mb-0 ${
                  active
                    ? "border-l-primary bg-primary/10 font-semibold text-primary"
                    : "border-l-transparent font-medium text-heading hover:bg-surface-hover"
                }`}
              >
                {s.title}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Single focused section panel */}
      <section key={current.id} className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="border-b border-border bg-surface-hover/50 px-4 py-3">
          <h2 className="text-[15px] font-semibold text-heading">{current.title}</h2>
          {current.hint && <p className="mt-0.5 text-[12.5px] text-subtle">{current.hint}</p>}
        </div>
        <div className="space-y-4 p-4 sm:p-5">{current.content}</div>
      </section>
    </div>
  );
}
