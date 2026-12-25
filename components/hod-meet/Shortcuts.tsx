"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Keyboard } from "lucide-react";

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** Task links on the page, one per row or card, in screen order. */
function taskLinks(): HTMLAnchorElement[] {
  const seen = new Set<string>();
  return Array.from(document.querySelectorAll<HTMLAnchorElement>('main a[href^="/hod-meet/tasks/"]')).filter((a) => {
    const h = a.getAttribute("href") || "";
    if (!/^\/hod-meet\/tasks\/[0-9a-f-]{36}$/.test(h) || seen.has(h) || a.offsetParent === null) return false;
    seen.add(h);
    return true;
  });
}

/** Keyboard shortcuts on Leadership Action Meeting task lists: / search, C or N new task, J and K next and previous task, Enter open, M review meeting, ? this help. */
export function TaskShortcuts({ canCreate, meetingHref }: { canCreate: boolean; meetingHref: string }) {
  const router = useRouter();
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (e.key === "/") {
        const box = document.querySelector<HTMLInputElement>('main input[type="search"], main input[name="q"]');
        if (box) {
          e.preventDefault();
          box.focus();
        }
      } else if (["n", "N", "c", "C"].includes(e.key) && canCreate) router.push("/hod-meet/tasks/new");
      else if (e.key === "j" || e.key === "k" || e.key === "J" || e.key === "K") {
        const links = taskLinks();
        if (!links.length) return;
        e.preventDefault();
        const at = links.findIndex((a) => a === document.activeElement);
        const next = e.key.toLowerCase() === "j" ? Math.min(links.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
        links[next].focus();
        links[next].scrollIntoView({ block: "nearest" });
      }
      else if (e.key === "m" || e.key === "M") router.push(meetingHref);
      else if (e.key === "?") setHelp((h) => !h);
      else if (e.key === "Escape") setHelp(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [canCreate, meetingHref, router]);
  return (
    <div className="relative hidden md:block">
      <button type="button" onClick={() => setHelp((h) => !h)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-subtle hover:text-foreground">
        <Keyboard className="h-4 w-4" />
      </button>
      {help && (
        <div role="dialog" aria-label="Keyboard shortcuts" className="absolute right-0 top-11 z-20 w-64 rounded-lg border border-border bg-surface p-3 text-[13px] shadow-lg">
          <p className="mb-2 font-semibold">Keyboard shortcuts</p>
          <dl className="grid grid-cols-[48px_1fr] gap-y-1.5">
            <dt><kbd className="rounded border border-border px-1.5">/</kbd></dt><dd>Search tasks</dd>
            {canCreate && <><dt><kbd className="rounded border border-border px-1.5">C</kbd></dt><dd>New task (N works too)</dd></>}
            <dt><kbd className="rounded border border-border px-1.5">J K</kbd></dt><dd>Next and previous task</dd>
            <dt><kbd className="rounded border border-border px-1.5">Enter</kbd></dt><dd>Open the chosen task</dd>
            <dt><kbd className="rounded border border-border px-1.5">M</kbd></dt><dd>Review meeting with these filters</dd>
            <dt><kbd className="rounded border border-border px-1.5">?</kbd></dt><dd>Show or hide this list</dd>
          </dl>
        </div>
      )}
    </div>
  );
}
