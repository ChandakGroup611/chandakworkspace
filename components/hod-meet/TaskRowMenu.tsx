"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { MoreHorizontal } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { cloneHodTask } from "@/lib/actions/hod-meet";

/** The "…" menu on a task row: open in a new tab, copy link, clone, add a task above or below, add a sub-task. */
export function TaskRowMenu({ id, code, projectId, tasklistId, isSub, canAdd }: { id: string; code: string; projectId: string; tasklistId: string | null; isSub: boolean; canAdd: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const url = `/leadership-action-meeting/tasks/${id}`;
  const newAt = (where: "above" | "below") => `/leadership-action-meeting/tasks/new?project=${projectId}${tasklistId ? `&list=${tasklistId}` : ""}&near=${id}&place=${where}`;
  const item = "block w-full px-3 py-2 text-left text-[13.5px] hover:bg-surface-hover disabled:opacity-50";
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div ref={ref} className="relative" onClick={stop} onKeyDown={stop}>
      <button type="button" aria-label={`More actions for ${code}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-1 w-52 overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-lg">
          <button type="button" role="menuitem" className={item} onClick={() => { window.open(url, "_blank", "noopener"); setOpen(false); }}>Open in new tab</button>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={async () => {
              await navigator.clipboard?.writeText(`${window.location.origin}${url}`);
              toast.success("Link copied");
              setOpen(false);
            }}
          >
            Copy link
          </button>
          {canAdd && (
            <>
              <button
                type="button"
                role="menuitem"
                disabled={pending}
                className={item}
                onClick={() =>
                  start(async () => {
                    const r = await cloneHodTask(id);
                    if (!r.success) return showActionError(r.error);
                    toast.success(`Copied as ${r.data.code}`);
                    setOpen(false);
                    router.push(`/leadership-action-meeting/tasks/${r.data.id}`);
                  })
                }
              >
                Clone
              </button>
              <button type="button" role="menuitem" className={item} onClick={() => router.push(newAt("above"))}>Add task above</button>
              <button type="button" role="menuitem" className={item} onClick={() => router.push(newAt("below"))}>Add task below</button>
              {!isSub && <button type="button" role="menuitem" className={item} onClick={() => router.push(`/leadership-action-meeting/tasks/new?parent=${id}`)}>Add sub-task</button>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
