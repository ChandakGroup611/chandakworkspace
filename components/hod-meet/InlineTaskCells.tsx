"use client";

import { useHodLists, withCurrent } from "@/components/hod-meet/ListsContext";
import React, { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { promptAction } from "@/components/ui/feedback/confirm";
import { changeHodTaskDue, setHodTaskStatus, updateHodTask } from "@/lib/actions/hod-meet";
import { ChevronDown, Pencil } from "lucide-react";
import { FlagIcon, priorityStyle } from "@/components/hod-meet/bits";
import { hodStatusStyle } from "@/lib/hod-meet/constants";
import { undoToast } from "@/components/hod-meet/undo";

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** Change status or priority straight from a list row. The server still checks who may do it. */
export function InlineSelect({ taskId, kind, value }: { taskId: string; kind: "status" | "priority"; value: string }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES, reasonStatuses: REASON_STATUSES = [] } = useHodLists();
  const router = useRouter();
  const [pending, start] = useTransition();
  const options = withCurrent(kind === "status" ? TASK_STATUSES : PRIORITIES, value);
  const style = kind === "status" ? { ...hodStatusStyle(value), borderStyle: "solid" as const } : priorityStyle(value);
  return (
    <span className={`relative inline-flex items-center ${pending ? "opacity-50" : ""}`} style={{ color: style.color }}>
      <span className="pointer-events-none absolute left-2.5 inline-flex" aria-hidden>
        {kind === "status" ? <span className="h-2.5 w-2.5 rounded-full border-2 border-current" /> : <FlagIcon filled={value !== "None"} />}
      </span>
    <select
      value={value}
      disabled={pending}
      aria-label={kind === "status" ? "Status" : "Priority"}
      onClick={stop}
      onKeyDown={stop}
      onChange={async (e) => {
        const next = e.target.value;
        let reason: string | undefined;
        if (kind === "status" && REASON_STATUSES.includes(next)) {
          const r = await promptAction({ title: `Why is it ${next.toLowerCase()}?`, label: "Reason", confirmLabel: "Save" });
          if (!r || !r.trim()) return;
          reason = r;
        }
        start(async () => {
          if (kind === "priority") {
            const p = await updateHodTask(taskId, { priority: next, base: { priority: value } });
            if (!p.success) return showActionError(p.error);
            if (p.data.conflicts.length) {
              toast.info(`Someone else just set the priority to ${p.data.conflicts[0].theirs}. Showing their value; change it again if needed.`);
              return router.refresh();
            }
          } else {
            const r = await setHodTaskStatus(taskId, next, reason);
            if (!r.success) return showActionError(r.error);
          }
          const prev = value;
          undoToast(kind === "status" ? `Status: ${next}` : `Priority: ${next}`, () => (kind === "status" ? setHodTaskStatus(taskId, prev, REASON_STATUSES.includes(prev) ? "Undo of a status change" : undefined) : updateHodTask(taskId, { priority: prev, base: { priority: next } })), () => router.refresh());
          router.refresh();
        });
      }}
      style={style}
      className={`h-8 max-w-[150px] cursor-pointer appearance-none border pl-7 pr-7 text-[12.5px] font-semibold ${kind === "status" ? "rounded-md" : "rounded-full"}`}
    >
      {options.map((o) => <option key={o} value={o} className="bg-surface text-foreground">{o}</option>)}
    </select>
      <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5" aria-hidden />
    </span>
  );
}

/** Change the title, start date, due date (asks why) or owner straight from a list row. The server checks who may. */
export function InlineField({ taskId, kind, value, label, people = [] }: { taskId: string; kind: "title" | "start" | "due" | "owner"; value: string | null; label: React.ReactNode; people?: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = React.useState(false);
  const [text, setText] = React.useState(value || "");
  const save = (next: string) => {
    if ((next || "") === (value || "")) return setEditing(false);
    start(async () => {
      let r;
      if (kind === "due") {
        const why = await promptAction({ title: "Why is the due date moving?", label: "Reason", confirmLabel: "Save" });
        if (!why || !why.trim()) return setEditing(false);
        r = await changeHodTaskDue(taskId, next, why);
      } else {
        const field = kind === "title" ? "title" : kind === "start" ? "start_date" : "owner_id";
        r = await updateHodTask(taskId, { [field]: next || null, base: { [field]: value } });
        if (r.success && r.data.conflicts.length) {
          toast.info(`Someone else just changed this to ${r.data.conflicts[0].theirs}. Showing their value.`);
          setEditing(false);
          return router.refresh();
        }
      }
      if (!r.success) return showActionError(r.error);
      setEditing(false);
      router.refresh();
    });
  };
  if (!editing)
    return (
      <span className="group/inline inline-flex items-center gap-1">
        {label}
        <button type="button" aria-label={`Change ${kind === "start" ? "start date" : kind === "due" ? "due date" : kind}`} onClick={(e) => { stop(e); e.preventDefault(); setText(value || ""); setEditing(true); }} className="inline-flex h-7 w-7 items-center justify-center rounded text-muted opacity-60 hover:bg-surface-hover hover:text-foreground hover:opacity-100 sm:opacity-0 sm:group-hover/inline:opacity-100 focus:opacity-100">
          <Pencil className="h-3 w-3" />
        </button>
      </span>
    );
  const cls = "h-8 rounded-md border border-border bg-surface px-1.5 text-[12.5px] disabled:opacity-50";
  return (
    <span onClick={stop} onKeyDown={(e) => { stop(e); if (e.key === "Escape") setEditing(false); }} className="inline-flex items-center gap-1">
      {kind === "owner" ? (
        <select autoFocus disabled={pending} value={text} aria-label="Owner" onChange={(e) => save(e.target.value)} onBlur={() => !pending && setEditing(false)} className={`${cls} max-w-[160px]`}>
          {!people.some((p) => p.id === text) && <option value={text}>Current owner</option>}
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      ) : kind === "title" ? (
        <input autoFocus disabled={pending} value={text} maxLength={300} aria-label="Task title" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) save(text.trim()); }} onBlur={() => (text.trim() ? save(text.trim()) : setEditing(false))} className={`${cls} w-full min-w-[220px]`} />
      ) : (
        <input autoFocus type="date" disabled={pending} value={text} aria-label={kind === "start" ? "Start date" : "Due date"} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(text); }} onBlur={() => save(text)} className={cls} />
      )}
    </span>
  );
}
