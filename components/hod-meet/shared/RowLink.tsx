"use client";

import React from "react";
import { useRouter } from "next/navigation";

/**
 * A table row that opens its record when clicked anywhere (round 2 rule 1, 14 Dec 2026).
 * Links, buttons and fields inside the row keep their own behaviour; Ctrl/Cmd-click opens a new tab;
 * Enter opens it from the keyboard. Put a real <Link> to the same href in the first cell for screen readers.
 */
export function RowLink({ href, className = "", children }: { href: string; className?: string; children: React.ReactNode }) {
  const router = useRouter();
  const inner = (t: EventTarget | null) => t instanceof Element && !!t.closest("a,button,input,select,textarea,label,[role=menu],[role=menuitem]");
  return (
    <tr
      className={`cursor-pointer hover:bg-surface-hover ${className}`}
      onClick={(e) => {
        if (inner(e.target) || window.getSelection()?.toString()) return;
        if (e.metaKey || e.ctrlKey) window.open(href, "_blank");
        else router.push(href);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !inner(e.target)) router.push(href);
      }}
    >
      {children}
    </tr>
  );
}
