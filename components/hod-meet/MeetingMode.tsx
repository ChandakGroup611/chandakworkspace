"use client";

import { useHodLists } from "@/components/hod-meet/ListsContext";
import React, { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { toast } from "react-toastify";
import { promptAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { downloadWorkbook } from "@/components/hod-meet/shared/excel";
import { HealthBadge } from "@/components/hod-meet/CheckIn";
import { DueBadge, HodStatus, fieldClass, fmtDate, fmtDateTime, ownerLabel } from "@/components/hod-meet/bits";
import { addHodComment, createHodTask, getHodTask, setHodTaskStatus, type HodTaskDetail } from "@/lib/actions/hod-meet";
import { isDone, type HodPerson, type HodTaskRow } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";

type Minute = { code: string; title: string; project: string; kind: "Decision" | "Action" | "Status"; text: string; owner: string; due: string };

/**
 * Review-meeting mode: step through the tasks of the current filter one at a time,
 * record decisions (saved as updates on the task), add action tasks, and download the minutes.
 * J / K or the arrow buttons move between tasks.
 */
export function MeetingMode({ rows, people }: { rows: HodTaskRow[]; people: HodPerson[] }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES, reasonStatuses: REASON_STATUSES = [] } = useHodLists();
  const [i, setI] = useState(0);
  const [detail, setDetail] = useState<HodTaskDetail | null>(null);
  const [pending, start] = useTransition();
  const [decision, setDecision] = useState("");
  const [action, setAction] = useState({ title: "", owner: "", due: "" });
  const [minutes, setMinutes] = useState<Minute[]>([]);
  const [statusOf, setStatusOf] = useState<Record<string, string>>({});
  const t = rows[i];
  const status = t ? statusOf[t.id] || t.status : "";

  useEffect(() => {
    if (!t) return;
    let live = true;
    setDetail(null);
    getHodTask(t.id).then((r) => live && r.success && setDetail(r.data));
    return () => {
      live = false;
    };
  }, [t]);

  const go = useCallback((d: number) => setI((x) => Math.min(rows.length - 1, Math.max(0, x + d))), [rows.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "j" || e.key === "ArrowRight") go(1);
      if (e.key === "k" || e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  if (!t) return <p className="text-[13.5px] text-muted">No tasks match these filters.</p>;
  const note = (m: Omit<Minute, "code" | "title" | "project">) => setMinutes((x) => [...x, { code: t.code, title: t.title, project: t.project_name, ...m }]);

  const saveDecision = () => {
    const text = decision.trim();
    if (!text) return toast.error("Write the decision first.");
    start(async () => {
      const r = await addHodComment(t.id, `Decision in review meeting ${fmtDate(todayIST())}: ${text}`);
      if (!r.success) return showActionError(r.error);
      note({ kind: "Decision", text, owner: ownerLabel(t), due: "" });
      setDecision("");
      toast.success("Decision saved on the task");
    });
  };
  const saveAction = () => {
    if (!action.title.trim() || !action.owner || !action.due) return toast.error("Give the action a title, an owner and a due date.");
    start(async () => {
      const r = await createHodTask({ project_id: t.project_id, tasklist_id: t.tasklist_id, title: action.title.trim(), description: `Action from the review meeting of ${fmtDate(todayIST())} on ${t.code} ${t.title}.`, owner_id: action.owner, due_date: action.due });
      if (!r.success) return showActionError(r.error);
      note({ kind: "Action", text: `${r.data.code} ${action.title.trim()}`, owner: people.find((p) => p.id === action.owner)?.name || "", due: fmtDate(action.due) });
      setAction({ title: "", owner: "", due: "" });
      toast.success(`Action ${r.data.code} added`);
    });
  };
  const changeStatus = async (next: string) => {
    if (next === status) return;
    let why: string | undefined;
    if (REASON_STATUSES.includes(next)) {
      const r = await promptAction({ title: `Move ${t.code} to ${next}?`, label: "Reason", confirmLabel: `Set ${next.toLowerCase()}` });
      if (!r) return;
      why = r;
    }
    start(async () => {
      const r = await setHodTaskStatus(t.id, next, why);
      if (!r.success) return showActionError(r.error);
      setStatusOf((s) => ({ ...s, [t.id]: next }));
      note({ kind: "Status", text: `${status} → ${next}${why ? `: ${why}` : ""}`, owner: ownerLabel(t), due: "" });
    });
  };
  const exportMinutes = async () => {
    try {
      await downloadWorkbook(`Leadership review minutes ${todayIST()}.xlsx`, [
        {
          name: "Minutes",
          columns: [
            { header: "Task", key: "code", width: 12 },
            { header: "Title", key: "title", width: 44 },
            { header: "Project", key: "project", width: 28 },
            { header: "Type", key: "kind", width: 10 },
            { header: "Decision, action or change", key: "text", width: 60 },
            { header: "Owner", key: "owner", width: 22 },
            { header: "Due", key: "due", width: 13 },
          ],
          rows: minutes,
        },
      ]);
    } catch (e) {
      showActionError(e instanceof Error ? e.message : "Couldn't build the minutes.");
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] text-muted">Task {i + 1} of {rows.length} · J and K to move</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => go(-1)} disabled={i === 0} className="inline-flex h-10 items-center gap-1 rounded-md border border-border bg-surface px-3 text-[13.5px] disabled:opacity-50 sm:h-9"><ChevronLeft className="h-4 w-4" /> Previous</button>
            <button type="button" onClick={() => go(1)} disabled={i === rows.length - 1} className="inline-flex h-10 items-center gap-1 rounded-md bg-primary px-3 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Next <ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
        <article className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <p className="text-[12.5px] text-muted">{t.code} · {t.project_name}{t.tasklist_name ? ` · ${t.tasklist_name}` : ""}</p>
          <h2 className="mt-1 text-[20px] font-semibold text-heading">
            <Link href={`/hod-meet/tasks/${t.id}`} className="hover:underline">{t.title}</Link>
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <HodStatus status={status} />
            <DueBadge due={t.due_date} workDays={t.work_days} done={isDone(status)} />
            <HealthBadge health={t.health} />
          </div>
          {t.health_note && <p className="mt-2 text-[13px] text-subtle">Last check-in: {t.health_note}{t.health_at ? ` (${fmtDateTime(t.health_at)})` : ""}</p>}
          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-[13px] sm:grid-cols-4">
            <div><dt className="text-[12px] text-muted">Owner</dt><dd className="font-medium">{ownerLabel(t)}</dd></div>
            <div><dt className="text-[12px] text-muted">Due</dt><dd className="tabular-nums">{fmtDate(t.due_date)}</dd></div>
            <div><dt className="text-[12px] text-muted">First due</dt><dd className="tabular-nums">{fmtDate(t.original_due_date || t.due_date)}</dd></div>
            <div><dt className="text-[12px] text-muted">Times moved</dt><dd className="tabular-nums">{t.due_change_count}</dd></div>
          </dl>
          {t.last_due_change_reason && <p className="mt-2 text-[13px] text-subtle">Last reason for a new date: {t.last_due_change_reason}</p>}
          <div className="mt-4">
            <h3 className="text-[13px] font-semibold">Latest updates</h3>
            {!detail ? (
              <p className="mt-1 text-[13px] text-muted">Loading…</p>
            ) : detail.comments.length === 0 ? (
              <p className="mt-1 text-[13px] text-muted">No updates yet.</p>
            ) : (
              <ul className="mt-1 divide-y divide-border">
                {detail.comments.slice(0, 4).map((c) => (
                  <li key={c.id} className="py-2 text-[13.5px]">
                    <p className="whitespace-pre-wrap">{c.body}</p>
                    <p className="text-[12px] text-muted">{c.author_name} · {fmtDateTime(c.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </article>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-border bg-surface p-4 shadow-sm">
            <h3 className="text-[14px] font-semibold">Decision</h3>
            <textarea value={decision} onChange={(e) => setDecision(e.target.value)} rows={3} placeholder="What did the meeting decide?" className={`${fieldClass} h-auto py-2`} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[12.5px] text-muted">
                Status
                <select value={status} onChange={(e) => changeStatus(e.target.value)} disabled={pending} className={`${fieldClass} w-auto`}>
                  {TASK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <button type="button" disabled={pending} onClick={saveDecision} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">Save decision</button>
            </div>
          </div>
          <div className="space-y-2 rounded-xl border border-border bg-surface p-4 shadow-sm">
            <h3 className="text-[14px] font-semibold">New action</h3>
            <input value={action.title} onChange={(e) => setAction((a) => ({ ...a, title: e.target.value }))} placeholder="What needs doing?" className={fieldClass} />
            <div className="grid grid-cols-2 gap-2">
              <select value={action.owner} onChange={(e) => setAction((a) => ({ ...a, owner: e.target.value }))} aria-label="Action owner" className={fieldClass}>
                <option value="">Owner</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input type="date" value={action.due} min={todayIST()} onChange={(e) => setAction((a) => ({ ...a, due: e.target.value }))} aria-label="Action due date" className={fieldClass} />
            </div>
            <div className="flex justify-end">
              <button type="button" disabled={pending} onClick={saveAction} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover sm:h-9">Add action</button>
            </div>
          </div>
        </div>
      </section>
      <aside className="space-y-2 rounded-xl border border-border bg-surface p-4 shadow-sm lg:sticky lg:top-16 lg:self-start">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold">Minutes ({minutes.length})</h3>
          <button type="button" disabled={!minutes.length} onClick={exportMinutes} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-medium disabled:opacity-50"><Download className="h-4 w-4" /> Excel</button>
        </div>
        {minutes.length === 0 ? (
          <p className="text-[13px] text-muted">Decisions, actions and status changes you record appear here. They are saved on each task as you go.</p>
        ) : (
          <ol className="max-h-[60vh] space-y-2 overflow-y-auto text-[13px]">
            {minutes.map((m, k) => (
              <li key={k} className="border-b border-border pb-2 last:border-0">
                <p><span className="font-semibold">{m.kind}</span> · {m.code}</p>
                <p className="text-subtle">{m.text}</p>
                {(m.owner || m.due) && <p className="text-[12px] text-muted">{[m.owner, m.due].filter(Boolean).join(" · ")}</p>}
              </li>
            ))}
          </ol>
        )}
        <p className="text-[12px] text-muted">The minutes list clears if you leave this page, so download it before you finish.</p>
      </aside>
    </div>
  );
}
