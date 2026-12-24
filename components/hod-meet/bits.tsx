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

/** "Overdue by 3 days", "Due today", "Due in 2 days" or nothing special. */
export function dueState(due: string | null, done: boolean): { label: string; tone: "danger" | "warning" | null } {
  if (!due || done) return { label: "", tone: null };
  const diff = Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${todayIST()}T12:00:00Z`)) / 86400000);
  if (diff < 0) return { label: `Overdue by ${-diff} day${diff === -1 ? "" : "s"}`, tone: "danger" };
  if (diff === 0) return { label: "Due today", tone: "warning" };
  if (diff <= 3) return { label: `Due in ${diff} day${diff === 1 ? "" : "s"}`, tone: "warning" };
  return { label: "", tone: null };
}

export function DueBadge({ due, done }: { due: string | null; done: boolean }) {
  const s = dueState(due, done);
  return s.tone ? <AppBadge variant={s.tone}>{s.label}</AppBadge> : null;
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
