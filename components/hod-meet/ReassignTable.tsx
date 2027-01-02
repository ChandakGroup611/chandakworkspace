"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { DueBadge, HodStatus, fieldClass, fmtDate } from "@/components/hod-meet/bits";
import { reassignHodTasks } from "@/lib/actions/hod-meet";
import type { HodPerson, HodTaskRow } from "@/lib/hod-meet/constants";

/** Pick tasks owned only by former staff and give them one new owner. */
export function ReassignTable({ rows, people, canReassign }: { rows: HodTaskRow[]; people: HodPerson[]; canReassign: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string[]>([]);
  const [owner, setOwner] = useState("");
  const byPerson = useMemo(() => {
    const m = new Map<string, HodTaskRow[]>();
    rows.forEach((r) => {
      const k = r.legacy_owner_names[0] || "No owner";
      m.set(k, [...(m.get(k) || []), r]);
    });
    return Array.from(m.entries());
  }, [rows]);
  const toggle = (ids: string[], on: boolean) => setPicked((p) => (on ? Array.from(new Set([...p, ...ids])) : p.filter((x) => !ids.includes(x))));

  return (
    <div className="space-y-4">
      {canReassign && (
        <div className="sticky top-14 z-10 flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[12px] text-muted">
            New owner
            <select value={owner} onChange={(e) => setOwner(e.target.value)} className={fieldClass}>
              <option value="">Pick a person</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <button
            type="button"
            disabled={pending || !owner || picked.length === 0}
            onClick={() =>
              start(async () => {
                const r = await reassignHodTasks(picked, owner);
                if (!r.success) return showActionError(r.error);
                toast.success(`${r.data.moved} task${r.data.moved === 1 ? "" : "s"} reassigned`);
                if (r.data.skipped.length) showActionError(`Not moved, because this person has no access to those projects: ${r.data.skipped.join(", ")}`);
                setPicked([]);
                router.refresh();
              })
            }
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 sm:h-9"
          >
            {pending ? "Reassigning…" : `Reassign ${picked.length || ""} selected`}
          </button>
        </div>
      )}
      {byPerson.map(([name, list]) => {
        const all = list.every((r) => picked.includes(r.id));
        return (
          <section key={name} className="rounded-xl border border-border bg-surface shadow-sm">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
              <h2 className="text-[14.5px] font-semibold">{name} <span className="font-normal text-muted">· {list.length} open</span></h2>
              {canReassign && (
                <label className="flex items-center gap-2 text-[12.5px]">
                  <input type="checkbox" checked={all} onChange={(e) => toggle(list.map((r) => r.id), e.target.checked)} className="h-4 w-4" /> Select all
                </label>
              )}
            </header>
            <ul className="divide-y divide-border">
              {list.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[13px]">
                  {canReassign && <input type="checkbox" aria-label={`Select ${r.code}`} checked={picked.includes(r.id)} onChange={(e) => toggle([r.id], e.target.checked)} className="h-4 w-4" />}
                  <Link href={`/leadership-action-meeting/tasks/${r.id}`} className="min-w-0 flex-1 basis-60 hover:underline">
                    <span className="font-medium">{r.title}</span> <span className="text-muted">{r.code} · {r.project_name}</span>
                  </Link>
                  <HodStatus status={r.status} />
                  <span className="tabular-nums text-subtle">{fmtDate(r.due_date)}</span>
                  <DueBadge due={r.due_date} workDays={r.work_days} done={false} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
