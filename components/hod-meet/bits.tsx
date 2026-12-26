import React from "react";
import { AppBadge } from "@/components/ui/AppBadge";
import { hodStatusStyle } from "@/lib/hod-meet/constants";
import { formatTenantDate, todayIST } from "@/lib/utils/date-utils";

/* Own copies (this module must not depend on other modules). */
export function fmtDate(d: string | null | undefined): string {
  return d ? formatTenantDate(d) : "—";
}

export function fmtDateTime(d: string | null | undefined): string {
  return d ? formatTenantDate(d, { withTime: true }) : "—";
}


export function Card({ title, action, children, className = "", id }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`rounded-xl border border-border bg-surface shadow-sm ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
          {title && <h2 className="text-[14.5px] font-semibold text-heading">{title}</h2>}
          {action}
        </div>
      )}
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

export const fieldClass =
  "h-10 w-full rounded-md border border-border bg-surface px-3 text-[16px] text-foreground sm:h-9 sm:text-[13.5px] focus:outline-none focus:ring-2 focus:ring-primary/30";

export function Field({ label, required, hint, children, className = "" }: { label: string; required?: boolean; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className="text-[12px] font-medium text-subtle">
        {label}
        {required && <span className="text-danger-text"> *</span>}
      </span>
      {children}
      {hint && <span className="text-[11.5px] text-muted">{hint}</span>}
    </label>
  );
}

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
