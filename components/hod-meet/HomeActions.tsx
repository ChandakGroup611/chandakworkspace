"use client";

import React, { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setHodTaskStatus } from "@/lib/actions/hod-meet";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { undoToast } from "@/components/hod-meet/undo";

/** "Close" on a Home row. The server still checks who may close the task. */
export function CloseTaskButton({ id, title, status = "Open" }: { id: string; title: string; status?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Close ${title}`}
      onClick={() =>
        start(async () => {
          const r = await setHodTaskStatus(id, "Closed");
          if (!r.success) return showActionError(r.error);
          undoToast("Task closed", () => setHodTaskStatus(id, status), () => router.refresh());
          router.refresh();
        })
      }
      className="inline-flex h-8 items-center rounded-lg border border-success-border bg-success-soft px-3 text-[12.5px] font-semibold text-success-text hover:opacity-90 disabled:opacity-50"
    >
      Close
    </button>
  );
}

export function RowLinkButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-8 items-center whitespace-nowrap rounded-lg border border-border bg-surface px-3 text-[12.5px] font-semibold hover:bg-surface-hover">
      {children}
    </Link>
  );
}
