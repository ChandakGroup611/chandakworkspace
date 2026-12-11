"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

/** Goes back to the previous screen; opens `fallback` when the page was opened directly (new tab or shared link). */
export function BackButton({ fallback, label = "Back" }: { fallback: string; label?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        const cameFromApp = typeof document !== "undefined" && document.referrer.startsWith(window.location.origin);
        if (cameFromApp && window.history.length > 1) router.back();
        else router.push(fallback);
      }}
      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}
