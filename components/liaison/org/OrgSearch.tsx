"use client";

import React, { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { OrgPerson } from "@/lib/liaison/org-rules";
import { cn } from "@/lib/utils";
import { PersonAvatar, YouTag, type Tree } from "./parts";

export function OrgSearch({ people, tree, hidden, meId, onPick }: { people: OrgPerson[]; tree: Tree; hidden: ReadonlySet<string>; meId: string; onPick: (id: string) => void }) {
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const q = text.trim().toLowerCase();

  const hits = useMemo(() => {
    if (!q) return [];
    const starts = (p: OrgPerson) => Number(p.name.toLowerCase().startsWith(q));
    return people
      .filter((p) => `${p.name} ${p.title || ""} ${p.description || ""}`.toLowerCase().includes(q))
      .sort((a, b) => starts(b) - starts(a) || a.name.localeCompare(b.name))
      .slice(0, 20);
  }, [people, q]);

  const pick = (p: OrgPerson) => {
    onPick(p.id);
    setText("");
    setOpen(false);
  };
  const move = (step: number) => {
    const next = (at + step + hits.length) % hits.length;
    setAt(next);
    document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
  };
  const show = open && Boolean(q);

  return (
    <div
      className="relative w-full sm:w-80"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" aria-hidden />
      <input
        type="search"
        role="combobox"
        aria-label="Search people"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={show && hits.length ? `${listId}-${at}` : undefined}
        autoComplete="off"
        placeholder="Search people"
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          else if (!show || !hits.length) return;
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            move(e.key === "ArrowDown" ? 1 : -1);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(hits[at]);
          }
        }}
        className="h-10 w-full rounded-lg border border-[var(--border-input)] bg-surface pl-9 pr-3 text-[14px] text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-ring"
      />
      {show && (
        <div className="absolute inset-x-0 top-11 z-[var(--z-popover)] max-h-80 overflow-y-auto rounded-xl border border-border bg-elevated p-1 shadow-lg">
          <div id={listId} role="listbox" aria-label="Matching people">
            {hits.map((p, i) => (
              <button
                key={p.id}
                id={`${listId}-${i}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === at}
                // Keeps the focus in the box, so the click is not lost when the list closes
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setAt(i)}
                onClick={() => pick(p)}
                className={cn("flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left", i === at && "bg-accent-soft")}
              >
                <PersonAvatar person={p} size={32} />
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-medium text-heading">{p.name}{p.id === meId && <YouTag />}</span>
                  <span className="block truncate text-[12px] text-muted">{[p.title, p.managerId ? `Reports to ${tree.byId.get(p.managerId)?.name || "—"}` : "No manager", hidden.has(p.id) && "Not shown"].filter(Boolean).join(", ")}</span>
                </span>
              </button>
            ))}
          </div>
          {!hits.length && <p role="status" className="px-3 py-4 text-center text-[13px] text-muted">No one matches that search.</p>}
        </div>
      )}
    </div>
  );
}
