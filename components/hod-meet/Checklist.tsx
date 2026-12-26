"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, Progress, fieldClass, fmtDate, fmtDateTime } from "@/components/hod-meet/bits";
import { addHodChecklistItems, setHodChecklistItem, setHodTaskRepeat, type HodChecklistItem } from "@/lib/actions/hod-meet";
import { REPEAT_OPTIONS } from "@/lib/hod-meet/constants";

/** Checklist inside a task. Paste several lines to add several items. */
export function ChecklistCard({ taskId, items, canTick, canEdit }: { taskId: string; items: HodChecklistItem[]; canTick: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const done = items.filter((i) => i.done).length;
  const run = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.success) return showActionError(r.error || "Couldn't save.");
      router.refresh();
    });
  return (
    <Card title={`Checklist${items.length ? ` (${done} of ${items.length})` : ""}`}>
      {items.length > 0 && (
        <div className="mb-2">
          <Progress value={Math.round((done / items.length) * 100)} />
        </div>
      )}
      {items.length === 0 && <p className="text-[13px] text-muted">No checklist yet.</p>}
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.id} className="flex items-start gap-2 text-[13.5px]">
            <input
              type="checkbox"
              checked={i.done}
              disabled={!canTick || pending}
              onChange={(e) => run(() => setHodChecklistItem(i.id, { done: e.target.checked }))}
              aria-label={i.body}
              className="mt-1 h-4 w-4 shrink-0"
            />
            <span className="min-w-0 flex-1">
              <span className={i.done ? "text-muted line-through" : ""}>{i.body}</span>
              {i.done && i.done_by && <span className="block text-[11.5px] text-muted">{i.done_by}{i.done_at ? ` · ${fmtDateTime(i.done_at)}` : ""}</span>}
            </span>
            {canEdit && (
              <button type="button" aria-label={`Remove ${i.body}`} disabled={pending} onClick={() => run(() => setHodChecklistItem(i.id, { remove: true }))} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:text-danger-text">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const lines = text.split(/\r?\n/);
            start(async () => {
              const r = await addHodChecklistItems(taskId, lines);
              if (!r.success) return showActionError(r.error);
              if (r.data.added > 1) toast.success(`${r.data.added} items added`);
              setText("");
              router.refresh();
            });
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                (e.currentTarget.form as HTMLFormElement).requestSubmit();
              }
            }}
            rows={1}
            placeholder="Add an item (paste many lines to add many)"
            aria-label="New checklist item"
            className={`${fieldClass} min-h-10 resize-y`}
          />
          <button type="submit" disabled={pending || !text.trim()} className="inline-flex h-10 shrink-0 items-center rounded-md border border-border px-3 text-[13.5px] disabled:opacity-50 sm:h-9">Add</button>
        </form>
      )}
    </Card>
  );
}

/** How often the task comes back once it is closed. */
export function RepeatCard({ taskId, every, until, canEdit }: { taskId: string; every: string | null; until: string | null; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [e, setE] = useState(every || "");
  const [u, setU] = useState(until || "");
  const dirty = e !== (every || "") || u !== (until || "");
  return (
    <Card title="Repeat">
      {!canEdit ? (
        <p className="text-[13.5px]">{every ? `${every}${until ? `, until ${fmtDate(until)}` : ""}` : "Does not repeat"}</p>
      ) : (
        <div className="space-y-2">
          <select value={e} onChange={(x) => setE(x.target.value)} aria-label="How often it repeats" className={fieldClass}>
            <option value="">Does not repeat</option>
            {REPEAT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          {e && (
            <label className="block text-[12.5px] text-muted">
              Stop after (optional)
              <input type="date" value={u} onChange={(x) => setU(x.target.value)} className={`${fieldClass} mt-1`} />
            </label>
          )}
          {e && <p className="text-[12px] text-muted">When this task is closed, the next one is added with the dates moved on and the checklist unticked.</p>}
          {dirty && (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await setHodTaskRepeat(taskId, e || null, u || null);
                  if (!r.success) return showActionError(r.error);
                  toast.success(e ? "Repeat saved" : "Repeat turned off");
                  router.refresh();
                })
              }
              className="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9"
            >
              Save
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
