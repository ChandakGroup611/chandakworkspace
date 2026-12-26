"use client";

import { useHodLists } from "@/components/hod-meet/ListsContext";
import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { DueBadge, HodStatus, fieldClass, fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { bulkUpdateHodTasks, type HodBulkChange } from "@/lib/actions/hod-meet";
import { isDone, type HodPerson, type HodTaskRow } from "@/lib/hod-meet/constants";

/** Pick tasks, then change owner, status, priority or due date for all of them. Each task is checked on its own. */
export function BulkEditTable({ rows, people, reasonTypes }: { rows: HodTaskRow[]; people: HodPerson[]; reasonTypes: string[] }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES, reasonStatuses: REASON_STATUSES = [] } = useHodLists();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string[]>([]);
  const [c, setC] = useState<HodBulkChange>({});
  const [failed, setFailed] = useState<{ code: string; error: string }[]>([]);
  const set = (k: keyof HodBulkChange, v: string) => setC((p) => ({ ...p, [k]: v || undefined }));
  const all = rows.length > 0 && rows.slice(0, 100).every((r) => picked.includes(r.id));
  const needsStatusReason = !!c.status && REASON_STATUSES.includes(c.status);

  const apply = () => {
    if (!picked.length) return toast.error("Pick at least one task.");
    if (!c.owner_id && !c.status && !c.priority && !c.due_date) return toast.error("Pick what to change.");
    if (needsStatusReason && !c.status_reason?.trim()) return toast.error(`Give a reason for ${c.status?.toLowerCase()}.`);
    if (c.due_date && (!c.due_reason_type || !c.due_reason?.trim())) return toast.error("Pick a reason type and write why the due date moves.");
    start(async () => {
      const r = await bulkUpdateHodTasks(picked, c);
      if (!r.success) return showActionError(r.error);
      setFailed(r.data.failed);
      if (r.data.done.length) toast.success(`${r.data.done.length} task${r.data.done.length === 1 ? "" : "s"} updated`);
      if (r.data.failed.length) toast.error(`${r.data.failed.length} not updated; see the list above the table`);
      setPicked(r.data.failed.length ? rows.filter((x) => r.data.failed.some((f) => f.code === x.code)).map((x) => x.id) : []);
      router.refresh();
    });
  };

  return (
    <div className="space-y-3">
      <div className="sticky top-14 z-10 space-y-2 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            Owner
            <select value={c.owner_id || ""} onChange={(e) => set("owner_id", e.target.value)} className={fieldClass}>
              <option value="">No change</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            Status
            <select value={c.status || ""} onChange={(e) => set("status", e.target.value)} className={fieldClass}>
              <option value="">No change</option>
              {TASK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            Priority
            <select value={c.priority || ""} onChange={(e) => set("priority", e.target.value)} className={fieldClass}>
              <option value="">No change</option>
              {PRIORITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">
            New due date
            <input type="date" value={c.due_date || ""} onChange={(e) => set("due_date", e.target.value)} className={fieldClass} />
          </label>
        </div>
        {(needsStatusReason || c.due_date) && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[200px_minmax(0,1fr)]">
            {needsStatusReason && (
              <label className="flex flex-col gap-1 text-[12px] text-muted sm:col-span-2">
                Reason for {c.status?.toLowerCase()}
                <input value={c.status_reason || ""} onChange={(e) => set("status_reason", e.target.value)} className={fieldClass} />
              </label>
            )}
            {c.due_date && (
              <>
                <label className="flex flex-col gap-1 text-[12px] text-muted">
                  Due date reason type
                  <select value={c.due_reason_type || ""} onChange={(e) => set("due_reason_type", e.target.value)} className={fieldClass}>
                    <option value="">Pick one</option>
                    {reasonTypes.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-muted">
                  Details
                  <input value={c.due_reason || ""} onChange={(e) => set("due_reason", e.target.value)} placeholder="Why do these dates move?" className={fieldClass} />
                </label>
              </>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12.5px] text-muted">{picked.length} selected{rows.length > 100 ? " · up to 100 at a time" : ""}</span>
          <button type="button" disabled={pending || !picked.length} onClick={apply} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 sm:h-9">
            {pending ? "Updating…" : "Apply to selected"}
          </button>
        </div>
      </div>
      {failed.length > 0 && (
        <div className="rounded-lg border border-danger-border bg-danger-soft px-4 py-2 text-[13px] text-danger-text">
          <p className="font-semibold">Not updated</p>
          <ul className="mt-1 list-disc pl-5">{failed.map((f) => <li key={f.code}>{f.code}: {f.error}</li>)}</ul>
        </div>
      )}
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <label className="flex items-center gap-2 border-b border-border px-4 py-2 text-[12.5px]">
          <input type="checkbox" checked={all} onChange={(e) => setPicked(e.target.checked ? rows.slice(0, 100).map((r) => r.id) : [])} className="h-4 w-4" /> Select all{rows.length > 100 ? " (first 100)" : ""}
        </label>
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[13px]">
              <input type="checkbox" aria-label={`Select ${r.code}`} checked={picked.includes(r.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} className="h-4 w-4" />
              <Link href={`/hod-meet/tasks/${r.id}`} className="min-w-0 flex-1 basis-60 hover:underline">
                <span className="font-medium">{r.title}</span> <span className="text-muted">{r.code} · {r.project_name}</span>
              </Link>
              <span className="text-subtle">{ownerLabel(r)}</span>
              <HodStatus status={r.status} />
              <span className="tabular-nums text-subtle">{fmtDate(r.due_date)}</span>
              <DueBadge due={r.due_date} workDays={r.work_days} done={isDone(r.status)} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
