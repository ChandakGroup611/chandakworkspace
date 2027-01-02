"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp } from "lucide-react";

/** Up and down arrows to step through the tasks of the list you came from (j and k work too). */
export function TaskStepper({ id }: { id: string }) {
  const router = useRouter();
  const [nav, setNav] = useState<{ prev: string | null; next: string | null; at: number; total: number } | null>(null);
  useEffect(() => {
    try {
      const ids: string[] = JSON.parse(sessionStorage.getItem("hod-task-nav") || "[]");
      const i = ids.indexOf(id);
      if (i >= 0) setNav({ prev: ids[i - 1] || null, next: ids[i + 1] || null, at: i + 1, total: ids.length });
    } catch {
      // no list
    }
  }, [id]);
  useEffect(() => {
    if (!nav) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "j" && nav.next) router.push(`/leadership-action-meeting/tasks/${nav.next}`);
      if (e.key === "k" && nav.prev) router.push(`/leadership-action-meeting/tasks/${nav.prev}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav, router]);
  if (!nav) return null;
  const btn = "inline-flex h-8 w-8 items-center justify-center rounded-md border border-border hover:bg-surface-hover";
  return (
    <span className="ml-auto inline-flex items-center gap-1">
      <span className="tabular-nums">{nav.at} of {nav.total}</span>
      {nav.prev ? <Link href={`/leadership-action-meeting/tasks/${nav.prev}`} aria-label="Previous task (k)" className={btn}><ChevronUp className="h-4 w-4" /></Link> : <span className={`${btn} opacity-40`} aria-hidden><ChevronUp className="h-4 w-4" /></span>}
      {nav.next ? <Link href={`/leadership-action-meeting/tasks/${nav.next}`} aria-label="Next task (j)" className={btn}><ChevronDown className="h-4 w-4" /></Link> : <span className={`${btn} opacity-40`} aria-hidden><ChevronDown className="h-4 w-4" /></span>}
    </span>
  );
}
