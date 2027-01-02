import React from "react";
import Link from "next/link";
import { fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { hodStatusStyle, isDone, type HodTaskRow } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";

const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400000;

/** A simple Gantt: one bar per task from start (or due date) to due date, with a line for today. */
export function TaskTimeline({ rows }: { rows: HodTaskRow[] }) {
  const dated = rows.filter((r) => r.due_date || r.start_date);
  const undated = rows.length - dated.length;
  if (!dated.length) return <p className="text-[13px] text-muted">No task here has a start or due date, so there is nothing to draw.</p>;
  const today = todayIST();
  const starts = dated.map((r) => day(r.start_date || r.due_date!));
  const ends = dated.map((r) => day(r.due_date || r.start_date!));
  const min = Math.min(...starts, day(today)) - 3;
  const max = Math.max(...ends, day(today)) + 3;
  const span = Math.max(max - min, 1);
  const pct = (v: number) => `${((v - min) / span) * 100}%`;
  const months: { label: string; at: number }[] = [];
  const first = new Date(min * 86400000);
  for (let d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1)); d.getTime() / 86400000 <= max; d.setUTCMonth(d.getUTCMonth() + 1)) {
    const v = d.getTime() / 86400000;
    if (v >= min) months.push({ label: d.toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }), at: v });
  }
  const step = Math.ceil(months.length / 12) || 1;
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <div className="min-w-[760px]">
        <div className="relative ml-[260px] h-7 border-b border-border text-[11px] text-muted">
          {months.filter((_, i) => i % step === 0).map((m) => (
            <span key={m.at} className="absolute top-1.5 -translate-x-1/2 whitespace-nowrap" style={{ left: pct(m.at) }}>{m.label}</span>
          ))}
        </div>
        <ul>
          {dated.map((r) => {
            const s = day(r.start_date || r.due_date!);
            const e = Math.max(day(r.due_date || r.start_date!), s) + 1;
            const late = !isDone(r.status) && r.due_date && r.due_date < today;
            const st = hodStatusStyle(r.status);
            return (
              <li key={r.id} className="flex items-center border-b border-border last:border-b-0">
                <Link href={`/leadership-action-meeting/tasks/${r.id}`} className="w-[260px] shrink-0 truncate px-3 py-2 text-[13px] hover:underline" title={`${r.code} ${r.title}`}>
                  <span className="block truncate font-medium">{r.title}</span>
                  <span className="block truncate text-[11.5px] text-muted">{r.code} · {ownerLabel(r)}</span>
                </Link>
                <div className="relative h-10 flex-1">
                  <span className="absolute inset-y-0 w-px bg-danger-text/60" style={{ left: pct(day(today)) }} aria-hidden="true" />
                  <span
                    className="absolute top-3 h-4 rounded-full border"
                    style={{ left: pct(s), width: `max(6px, calc(${pct(e)} - ${pct(s)}))`, backgroundColor: late ? "var(--status-danger-bg, #fde2e2)" : st.backgroundColor, borderColor: late ? "var(--status-danger-border, #f5a3a3)" : st.borderColor }}
                    title={`${r.start_date ? fmtDate(r.start_date) : "No start"} to ${fmtDate(r.due_date)} · ${r.status}`}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-border px-3 py-2 text-[12px] text-muted">
          The red line is today. Red bars are overdue.{undated ? ` ${undated} task${undated === 1 ? " has" : "s have"} no dates and ${undated === 1 ? "is" : "are"} not shown.` : ""}
        </p>
      </div>
    </div>
  );
}
