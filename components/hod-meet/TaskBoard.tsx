"use client";

import { useHodLists } from "@/components/hod-meet/ListsContext";
import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { promptAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { DueBadge, HodStatus, ownerLabel } from "@/components/hod-meet/bits";
import { setHodTaskStatus, updateHodTask } from "@/lib/actions/hod-meet";
import { isDone, rollUp, type HodTaskRow } from "@/lib/hod-meet/constants";
import { undoToast } from "@/components/hod-meet/undo";

const BUCKETS = ["Not started", "Under half", "Half or more", "Done"];
function bucket(r: HodTaskRow, status: string) {
  if (isDone(status)) return "Done";
  const p = rollUp(r) ?? 0;
  return p === 0 ? "Not started" : p < 50 ? "Under half" : "Half or more";
}

/**
 * Kanban board: one column per status. Drag a card to another column (laptop) or use its
 * status menu (phone) to move it. The server checks who may change it; On hold and Cancelled ask why.
 */
export function TaskBoard({ rows, showProject = true, groupBy = "status" }: { rows: HodTaskRow[]; showProject?: boolean; groupBy?: "status" | "priority" | "progress" }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES, reasonStatuses: REASON_STATUSES = [] } = useHodLists();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [local, setLocal] = useState<Record<string, string>>({});
  const [over, setOver] = useState<string | null>(null);
  const [localP, setLocalP] = useState<Record<string, string>>({});
  const statusOf = (r: HodTaskRow) => local[r.id] || r.status;
  const priorityOf = (r: HodTaskRow) => localP[r.id] || r.priority;
  const columns = groupBy === "priority" ? PRIORITIES : groupBy === "progress" ? BUCKETS : TASK_STATUSES;
  const cardsByCol = useMemo(() => {
    const m = new Map<string, HodTaskRow[]>();
    columns.forEach((c) => m.set(c, []));
    rows.forEach((r) => {
      const st = local[r.id] || r.status;
      const pr = localP[r.id] || r.priority;
      const k = groupBy === "priority" ? pr : groupBy === "progress" ? bucket(r, st) : st;
      const arr = m.get(k);
      if (arr) arr.push(r);
      else m.set(k, [r]);
    });
    return m;
  }, [rows, columns, groupBy, local, localP]);

  const setPriority = (r: HodTaskRow, priority: string) => {
    if (priorityOf(r) === priority) return;
    setLocalP((m) => ({ ...m, [r.id]: priority }));
    start(async () => {
      const res = await updateHodTask(r.id, { priority, base: { priority: r.priority } });
      const undo = () =>
        setLocalP((m) => {
          const n = { ...m };
          delete n[r.id];
          return n;
        });
      if (!res.success) {
        undo();
        return showActionError(res.error);
      }
      if (res.data.conflicts.length) {
        undo();
        toast.info(`Someone else just set ${r.code} to ${res.data.conflicts[0].theirs}.`);
        return router.refresh();
      }
      undoToast(`${r.code}: ${priority} priority`, () => updateHodTask(r.id, { priority: r.priority, base: { priority } }), () => router.refresh());
      router.refresh();
    });
  };

  const drop = (r: HodTaskRow, col: string) => (groupBy === "priority" ? setPriority(r, col) : groupBy === "status" ? void move(r, col) : undefined);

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
      const prev = r.status;
      undoToast(`${r.code} is now ${status}`, () => setHodTaskStatus(r.id, prev, REASON_STATUSES.includes(prev) ? "Undo of a status change" : undefined), () => router.refresh());
      router.refresh();
    });
  };

  return (
    <div className="-mx-1 overflow-x-auto pb-2">
      <div className="flex min-w-max gap-3 px-1">
        {columns.map((s) => {
          const cards = cardsByCol.get(s) || [];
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
                if (r) drop(r, s);
              }}
              className={`flex w-[272px] shrink-0 flex-col rounded-xl border bg-surface-hover/40 ${over === s ? "border-primary" : "border-border"}`}
            >
              <header className="flex items-center justify-between px-3 py-2">
                {groupBy === "status" ? <HodStatus status={s} /> : <span className="text-[13px] font-semibold">{groupBy === "priority" ? `${s} priority` : s}</span>}
                <span className="text-[12.5px] tabular-nums text-muted">{cards.length}</span>
              </header>
              <ul className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto px-2 pb-2">
                {cards.length === 0 && <li className="rounded-lg border border-border bg-surface px-3 py-4 text-center text-[12.5px] text-muted">Nothing here</li>}
                {cards.map((r) => (
                  <li
                    key={r.id}
                    draggable={!pending && groupBy !== "progress"}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)}
                    className="cursor-grab rounded-lg border border-border bg-surface px-3 py-2 shadow-sm active:cursor-grabbing"
                  >
                    <Link href={`/leadership-action-meeting/tasks/${r.id}`} className="block text-[13.5px] font-medium leading-snug hover:underline">{r.title}</Link>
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
