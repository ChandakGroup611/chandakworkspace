"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "react-toastify";
import { Bookmark, X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { fieldClass } from "@/components/hod-meet/bits";
import { deleteHodView, saveHodView, type HodSavedView } from "@/lib/actions/hod-meet";

/** Named task filters. Everyone keeps their own; managers can share a view with the module. */
export function SavedViews({ views, canShare, canRemoveAny }: { views: HodSavedView[]; canShare: boolean; canRemoveAny: boolean }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const current = sp.toString();
  const same = (q: string) => new URLSearchParams(q).toString() === current;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[12.5px] text-muted">Saved views</span>
      {views.length === 0 && <span className="text-[12.5px] text-muted">none yet</span>}
      {views.map((v) => (
        <span key={v.id} className={`inline-flex h-8 items-center rounded-full border text-[13px] ${same(v.query) ? "border-primary bg-primary/10 text-primary" : "border-border bg-surface"}`}>
          <Link href={`/hod-meet/tasks${v.query ? `?${v.query}` : ""}`} className="px-3" title={v.shared ? `Shared by ${v.owner_name || "a manager"}` : "Only you see this view"}>
            {v.name}
            {v.shared && <span className="ml-1 text-[11.5px] text-muted">shared</span>}
          </Link>
          {(v.mine || canRemoveAny) && (
            <button
              type="button"
              aria-label={`Remove the view ${v.name}`}
              disabled={pending}
              onClick={async () => {
                if (!(await confirmAction(`Remove the view "${v.name}"?`))) return;
                start(async () => {
                  const r = await deleteHodView(v.id);
                  if (!r.success) return showActionError(r.error);
                  router.refresh();
                });
              }}
              className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </span>
      ))}
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 text-[13px] text-subtle hover:text-foreground">
          <Bookmark className="h-3.5 w-3.5" /> Save these filters
        </button>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await saveHodView(name, current, shared);
              if (!r.success) return showActionError(r.error);
              toast.success("View saved");
              setOpen(false);
              setName("");
              setShared(false);
              router.refresh();
            });
          }}
        >
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Name, e.g. My overdue approvals" aria-label="View name" className={`${fieldClass} h-9 w-[240px]`} />
          {canShare && (
            <label className="inline-flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with everyone in Leadership Action Meeting
            </label>
          )}
          <button type="submit" disabled={pending || !name.trim()} className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-50">Save</button>
          <button type="button" onClick={() => setOpen(false)} className="inline-flex h-9 items-center rounded-md border border-border px-3 text-[13.5px]">Cancel</button>
        </form>
      )}
    </div>
  );
}
