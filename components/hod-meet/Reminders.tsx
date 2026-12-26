"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { BellRing, X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fmtDate, fieldClass } from "@/components/hod-meet/bits";
import { addHodReminder, deleteHodReminder, type HodReminder } from "@/lib/actions/hod-meet";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";

/** Your own reminders on this task: an alert after 9 AM on the day you pick. Only you see them. */
export function RemindersCard({ taskId, reminders, due }: { taskId: string; reminders: HodReminder[]; due: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const today = todayIST();
  const [on, setOn] = useState(addDaysYYYYMMDD(today, 1) || today);
  const [note, setNote] = useState("");
  const quick = [
    { label: "Tomorrow", d: addDaysYYYYMMDD(today, 1) },
    { label: "In a week", d: addDaysYYYYMMDD(today, 7) },
    ...(due && due > today ? [{ label: "Day before due", d: addDaysYYYYMMDD(due, -1) }] : []),
  ].filter((q) => q.d && q.d >= today);
  const open = reminders.filter((r) => !r.sent);
  return (
    <Card title="Remind me">
      {open.length > 0 && (
        <ul className="mb-2 space-y-1">
          {open.map((r) => (
            <li key={r.id} className="flex items-center gap-2 text-[13px]">
              <BellRing className="h-3.5 w-3.5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{fmtDate(r.remind_on)}{r.note ? ` · ${r.note}` : ""}</span>
              <button
                type="button"
                aria-label="Remove reminder"
                disabled={pending}
                onClick={() => start(async () => { const x = await deleteHodReminder(r.id); if (!x.success) return showActionError(x.error); router.refresh(); })}
                className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-danger-text"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1.5">
        {quick.map((q) => (
          <button key={q.label} type="button" onClick={() => setOn(q.d!)} className={`h-8 rounded-full border px-2.5 text-[12.5px] ${on === q.d ? "border-primary bg-primary/10 text-primary" : "border-border text-subtle"}`}>{q.label}</button>
        ))}
      </div>
      <div className="mt-2 space-y-2">
        <input type="date" value={on} min={today} onChange={(e) => setOn(e.target.value)} aria-label="Remind on" className={fieldClass} />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Note (optional)" aria-label="Note" className={fieldClass} />
        <button
          type="button"
          disabled={pending || !on}
          onClick={() =>
            start(async () => {
              const r = await addHodReminder(taskId, on, note);
              if (!r.success) return showActionError(r.error);
              toast.success(`I'll remind you on ${fmtDate(on)}`);
              setNote("");
              router.refresh();
            })
          }
          className="inline-flex h-10 w-full items-center justify-center rounded-md border border-border bg-surface text-[13.5px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9"
        >
          Set reminder
        </button>
      </div>
    </Card>
  );
}
