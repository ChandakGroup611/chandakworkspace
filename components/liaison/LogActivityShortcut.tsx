"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { cn } from "@/lib/utils";
import { logActivityShortcutFor } from "@/lib/liaison/log-activity-shortcut";

// Loaded on the first click, so pages do not carry the form until someone needs it.
const MultiLineActivityModal = dynamic(() => import("./MultiLineActivityModal").then((m) => m.MultiLineActivityModal), { ssr: false });

/**
 * "Log activity" in the bottom-right corner of every Liaison page (29 Dec 2026). Opens the same form as
 * the Daily tracker, on top of the page the person is on. app/liaison/layout.tsx renders it only for
 * people whose role may log activity; lib/liaison/log-activity-shortcut.ts lists the pages without it.
 */
export function LogActivityShortcut() {
  const router = useRouter();
  const target = logActivityShortcutFor(usePathname() || "");
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  if (!target) return null;

  return (
    <>
      {/* Room at the end of the page, so the button never covers the last row */}
      <div aria-hidden className="h-24 shrink-0 print:hidden md:h-20" />
      <AppButton
        type="button"
        leftIcon={<Plus className="h-5 w-5" aria-hidden />}
        onClick={() => {
          setLoaded(true);
          setOpen(true);
        }}
        className={cn(
          "fixed right-3 z-30 h-11 rounded-full pl-3.5 pr-4 text-[13px] font-semibold shadow-lg md:right-6 md:h-12 md:pl-4 md:pr-5 md:text-[14px]",
          "print:hidden [html[data-keyboard]_&]:hidden",
          // Phones: above the bottom navigation, which is hidden on a milestone's own page
          target.onRecord ? "bottom-[calc(16px+env(safe-area-inset-bottom))]" : "bottom-[calc(80px+env(safe-area-inset-bottom))]",
          "md:bottom-6",
          // Step above "Update ready" and the running-meeting box, which use the same corner
          "[body:has([data-corner-notice])_&]:bottom-[calc(148px+env(safe-area-inset-bottom))] md:[body:has([data-corner-notice])_&]:bottom-[84px]"
        )}
      >
        Log activity
      </AppButton>
      {loaded && (
        <MultiLineActivityModal
          open={open}
          onOpenChange={setOpen}
          defaultProjectId={target.projectId}
          defaultCaseId={target.caseId}
          onSaved={() => router.refresh()}
        />
      )}
    </>
  );
}
