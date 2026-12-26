"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Star } from "lucide-react";

/** Ready-made task views, as in Zoho. Star the ones you use; starred views show as buttons. Kept in this browser. */
const VIEWS = [
  { id: "open", label: "All open", qs: "status=open" },
  { id: "all", label: "All tasks", qs: "status=all" },
  { id: "closed", label: "All closed", qs: "status=Closed" },
  { id: "overdue", label: "Overdue and open", qs: "status=open&due=overdue" },
  { id: "unassigned", label: "No owner", qs: "owner=unassigned&status=open" },
  { id: "nodates", label: "No due date", qs: "due=none&status=open" },
  { id: "my-open", label: "My open", qs: "owner=me&status=open" },
  { id: "my-closed", label: "My closed", qs: "owner=me&status=Closed" },
  { id: "my-overdue", label: "My overdue and open", qs: "owner=me&status=open&due=overdue" },
  { id: "today", label: "Due today", qs: "due=today&status=open" },
  { id: "following", label: "Tasks I follow", qs: "owner=following&status=open" },
  { id: "created", label: "Tasks I added", qs: "owner=created&status=open" },
  { id: "reports", label: "My team's tasks", qs: "owner=reports&status=open" },
  { id: "followup", label: "Follow-up required", qs: "followup=1&status=open" },
  { id: "high", label: "High priority and overdue", qs: "status=open&due=overdue&priority=High" },
];

export function QuickViews({ current }: { current: string }) {
  const [open, setOpen] = useState(false);
  const [stars, setStars] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("hod-quick-views") || "[]");
      if (Array.isArray(s)) setStars(s.map(String));
    } catch {
      // none saved
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const toggle = (id: string) => {
    const next = stars.includes(id) ? stars.filter((s) => s !== id) : [...stars, id];
    setStars(next);
    try {
      localStorage.setItem("hod-quick-views", JSON.stringify(next));
    } catch {
      // private mode
    }
  };
  const norm = (qs: string) => new URLSearchParams(qs).toString().split("&").sort().join("&");
  const active = VIEWS.find((v) => norm(v.qs) === norm(current));
  return (
    <div ref={box} className="relative flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex h-10 items-center gap-1 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
        {active ? active.label : "Views"} <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {VIEWS.filter((v) => stars.includes(v.id) && v.id !== active?.id).map((v) => (
        <Link key={v.id} href={`/hod-meet/tasks?${v.qs}`} className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-2.5 text-[12.5px] text-subtle hover:text-foreground">
          <Star className="h-3 w-3 fill-current text-warning-text" /> {v.label}
        </Link>
      ))}
      {open && (
        <ul className="absolute left-0 top-11 z-30 max-h-[70vh] w-64 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-lg">
          {VIEWS.map((v) => (
            <li key={v.id} className="flex items-center">
              <Link href={`/hod-meet/tasks?${v.qs}`} onClick={() => setOpen(false)} className={`flex min-h-9 flex-1 items-center rounded px-2 text-[13px] hover:bg-surface-hover ${active?.id === v.id ? "font-semibold text-primary" : ""}`}>
                {v.label}
              </Link>
              <button type="button" aria-label={stars.includes(v.id) ? `Unstar ${v.label}` : `Star ${v.label}`} aria-pressed={stars.includes(v.id)} onClick={() => toggle(v.id)} className="inline-flex h-9 w-9 items-center justify-center rounded text-muted hover:text-warning-text">
                <Star className={`h-3.5 w-3.5 ${stars.includes(v.id) ? "fill-current text-warning-text" : ""}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
