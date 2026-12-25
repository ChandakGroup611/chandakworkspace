"use client";

import { useHodLists } from "@/components/hod-meet/ListsContext";
import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { promptAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/liaison/actionError";
import { DueBadge, HodStatus, ownerLabel } from "@/components/hod-meet/bits";
import { setHodTaskStatus } from "@/lib/actions/hod-meet";
import { REASON_STATUSES, isDone, type HodTaskRow } from "@/lib/hod-meet/constants";

/**
 * Kanban board: one column per status. Drag a card to another column (laptop) or use its
 * status menu (phone) to move it. The server checks who may change it; On hold and Cancelled ask why.
 */
export function TaskBoard({ rows, showProject = true }: { rows: HodTaskRow[]; showProject?: boolean }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES } = useHodLists();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [local, setLocal] = useState<Record<string, string>>({});
  const [over, setOver] = useState<string | null>(null);
  const statusOf = (r: HodTaskRow) => local[r.id] || r.status;

  const move = async (r: HodTaskRow, status: string) => {
    if (statusOf(r) === status) return;
    let reason: string | undefined;
    if (REASON_STATUSES.includes(status)) {
      const v = await promptAction({ title: `Move to ${status}`, label: "Reason", placeholder: "Why?", confirmLabel: "Move" });
      if (!v) return;
      reason = v;
    }
    setLocal((m) => ({ ...m, [r.id]: status }));
    start(async () => {
      const res = await setHodTaskStatus(r.id, status, reason);
      if (!res.success) {
        setLocal((m) => {
          const n = { ...m };
          delete n[r.id];
          return n;
        });
        return showActionError(res.error);
      }
      toast.success(`${r.code} is now ${status}`);
      router.refresh();
    });
  };

  return (
    <div className="-mx-1 overflow-x-auto pb-2">
      <div className="flex min-w-max gap-3 px-1">
        {TASK_STATUSES.map((s) => {
          const cards = rows.filter((r) => statusOf(r) === s);
          return (
            <section
              key={s}
              aria-label={s}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(s);
              }}
              onDragLeave={() => setOver((o) => (o === s ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/plain");
                const r = rows.find((x) => x.id === id);
                if (r) void move(r, s);
              }}
              className={`flex w-[272px] shrink-0 flex-col rounded-xl border bg-surface-hover/40 ${over === s ? "border-primary" : "border-border"}`}
            >
              <header className="flex items-center justify-between px-3 py-2">
                <HodStatus status={s} />
                <span className="text-[12.5px] tabular-nums text-muted">{cards.length}</span>
              </header>
              <ul className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto px-2 pb-2">
                {cards.length === 0 && <li className="rounded-lg border border-border bg-surface px-3 py-4 text-center text-[12.5px] text-muted">Nothing here</li>}
                {cards.map((r) => (
                  <li
                    key={r.id}
                    draggable={!pending}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)}
                    className="cursor-grab rounded-lg border border-border bg-surface px-3 py-2 shadow-sm active:cursor-grabbing"
                  >
                    <Link href={`/hod-meet/tasks/${r.id}`} className="block text-[13.5px] font-medium leading-snug hover:underline">{r.title}</Link>
                    <p className="mt-0.5 truncate text-[11.5px] text-muted">{r.code}{showProject ? ` · ${r.project_name}` : r.tasklist_name ? ` · ${r.tasklist_name}` : ""}</p>
                    <p className="mt-1 truncate text-[12.5px] text-subtle">{ownerLabel(r)}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <DueBadge due={r.due_date} workDays={r.work_days} done={isDone(statusOf(r))} />
                      <select
                        aria-label={`Move ${r.code}`}
                        value={statusOf(r)}
                        disabled={pending}
                        onChange={(e) => void move(r, e.target.value)}
                        className="ml-auto h-8 rounded-md border border-border bg-surface px-1.5 text-[12px]"
                      >
                        {TASK_STATUSES.map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
