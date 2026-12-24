import React from "react";
import { AppBadge } from "@/components/ui/AppBadge";
import { hodStatusStyle } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";

export { Card, Field, fieldClass, fmtDate, fmtDateTime } from "@/components/liaison/bits";

export function HodStatus({ status }: { status: string }) {
  return (
    <AppBadge variant="custom" withDot style={hodStatusStyle(status)}>
      {status}
    </AppBadge>
  );
}

/**
 * "Overdue by 3 working days", "Due today", "Due in 2 working days" or nothing special.
 * workDays is the server's working-day gap (lib/hod-meet/workdays.ts); without it, calendar days.
 */
export function dueState(due: string | null, done: boolean, workDays?: number | null): { label: string; tone: "danger" | "warning" | null; calendar: number } {
  if (!due || done) return { label: "", tone: null, calendar: 0 };
  const calendar = Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${todayIST()}T12:00:00Z`)) / 86400000);
  const working = typeof workDays === "number";
  const diff = working ? (calendar === 0 ? 0 : workDays) : calendar;
  const unit = (n: number) => `${working ? "working " : ""}day${n === 1 ? "" : "s"}`;
  if (calendar < 0) return { label: `Overdue by ${Math.max(1, -diff)} ${unit(Math.max(1, -diff))}`, tone: "danger", calendar };
  if (calendar === 0) return { label: "Due today", tone: "warning", calendar };
  if (diff <= 3) return { label: `Due in ${diff} ${unit(diff)}`, tone: "warning", calendar };
  return { label: "", tone: null, calendar };
}

export function DueBadge({ due, done, workDays }: { due: string | null; done: boolean; workDays?: number | null }) {
  const s = dueState(due, done, workDays);
  if (!s.tone) return null;
  const hover = typeof workDays === "number" && s.calendar !== 0 ? `${Math.abs(s.calendar)} calendar day${Math.abs(s.calendar) === 1 ? "" : "s"}` : undefined;
  return <span title={hover}><AppBadge variant={s.tone}>{s.label}</AppBadge></span>;
}

/** Owner name, or the Zoho owner kept by name when they have no account here. */
export function ownerLabel(t: { owner_name: string | null; legacy_owner_names: string[] }): string {
  if (t.owner_name) return t.owner_name;
  if (t.legacy_owner_names?.length) return `${t.legacy_owner_names[0]} (no account)`;
  return "No owner";
}

export function Progress({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-hover">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </span>
      <span className="text-[12.5px] tabular-nums text-subtle">{value}%</span>
    </span>
  );
}
