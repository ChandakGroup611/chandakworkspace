"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fieldClass } from "@/components/hod-meet/bits";
import { saveHodReasonTypes } from "@/lib/actions/hod-meet";

/** Master list of reasons a due date can move. "Other" always stays. */
export function ReasonTypesSettings({ types, ready, canEdit }: { types: string[]; ready: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [list, setList] = useState(types);
  const [add, setAdd] = useState("");
  const dirty = list.join("|") !== types.join("|");
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const n = [...list];
    [n[i], n[j]] = [n[j], n[i]];
    setList(n);
  };
  return (
    <Card title="Due-date reason types">
      <p className="mb-2 text-[13px] text-subtle">People pick one of these when they move a due date. The slippage report groups by them. Removing a type keeps it on past changes.</p>
      {!ready ? (
        <p className="text-[13px] text-muted">This list is not set up in the database yet.</p>
      ) : (
        <>
          <ul className="divide-y divide-border rounded-md border border-border">
            {list.map((t, i) => (
              <li key={t} className="flex items-center gap-2 px-3 py-1.5 text-[13.5px]">
                <span className="flex-1">{t}</span>
                {canEdit && (
                  <>
                    <button type="button" aria-label={`Move ${t} up`} onClick={() => move(i, -1)} disabled={i === 0} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-foreground disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Move ${t} down`} onClick={() => move(i, 1)} disabled={i === list.length - 1} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-foreground disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Remove ${t}`} onClick={() => setList(list.filter((x) => x !== t))} disabled={t === "Other"} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-danger-text disabled:opacity-30"><X className="h-4 w-4" /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {canEdit && (
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                value={add}
                onChange={(e) => setAdd(e.target.value.replace(/:/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && add.trim()) {
                    e.preventDefault();
                    if (!list.includes(add.trim())) setList([...list.filter((x) => x !== "Other"), add.trim(), ...(list.includes("Other") ? ["Other"] : [])]);
                    setAdd("");
                  }
                }}
                maxLength={40}
                placeholder="New reason type, e.g. Client change"
                aria-label="New reason type"
                className={`${fieldClass} max-w-[280px]`}
              />
              <button
                type="button"
                disabled={!add.trim() || list.includes(add.trim())}
                onClick={() => {
                  setList([...list.filter((x) => x !== "Other"), add.trim(), ...(list.includes("Other") ? ["Other"] : [])]);
                  setAdd("");
                }}
                className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] disabled:opacity-50 sm:h-9"
              >
                Add
              </button>
              <button
                type="button"
                disabled={!dirty || pending}
                onClick={() =>
                  start(async () => {
                    const r = await saveHodReasonTypes(list);
                    if (!r.success) return showActionError(r.error);
                    toast.success("Reason types saved");
                    router.refresh();
                  })
                }
                className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9"
              >
                Save list
              </button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
