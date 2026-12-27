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

/** Priority colours from the owner's redesign: High solid orange, Medium amber, Low teal, None dashed. */
export function priorityStyle(p: string): React.CSSProperties {
  if (p === "High") return { color: "#ffffff", backgroundColor: "#d8461b", borderColor: "#d8461b", borderStyle: "solid" };
  if (p === "Medium") return { color: "var(--hod-soon-text, #7a5200)", backgroundColor: "var(--hod-soon, #fcf1d4)", borderColor: "#f0d899", borderStyle: "solid" };
  if (p === "Low") return { color: "var(--status-done-text, #0b5f58)", backgroundColor: "var(--status-done-soft, #e6f3f1)", borderColor: "var(--status-done-border, #b9d9c5)", borderStyle: "solid" };
  return { color: "var(--color-subtle, #3d475c)", backgroundColor: "transparent", borderColor: "var(--color-border, #b6becd)", borderStyle: "dashed" };
}

export function FlagIcon({ filled, className = "h-3 w-3" }: { filled?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={2.2} strokeLinejoin="round" aria-hidden>
      <path d="M5 21V4h11l-2 4 2 4H5" />
    </svg>
  );
}

export function PriorityPill({ priority }: { priority: string }) {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12.5px] font-semibold" style={priorityStyle(priority)}>
      <FlagIcon filled={priority !== "None"} /> {priority}
    </span>
  );
}

/** Late working days as a badge: dark red over 300, light red when late, amber when due soon. */
export function LateBadge({ due, workDays, done }: { due: string | null; workDays?: number | null; done: boolean }) {
  const s = dueState(due, done, workDays);
  if (!s.tone) return null;
  const n = s.tone === "danger" ? Math.max(1, typeof workDays === "number" ? -workDays : -s.calendar) : 0;
  const label = s.tone === "danger" ? `${n} late` : s.label.replace(" working", "");
  const style: React.CSSProperties =
    s.tone === "danger"
      ? n > 300 ? { background: "var(--hod-late-hard, #8e1b12)", color: "#fff" } : { background: "var(--hod-late-soft, #fce4df)", color: "var(--hod-late-soft-text, #9b1c12)" }
      : { background: "var(--hod-soon, #fcf1d4)", color: "var(--hod-soon-text, #7a5200)" };
  const hover = s.tone === "danger" ? `${s.label}${typeof workDays === "number" ? ` (${Math.abs(s.calendar)} calendar days)` : ""}` : undefined;
  return <span title={hover} className="inline-flex h-7 items-center whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-bold tabular-nums" style={style}>{label}</span>;
}

/** Start to due as text and a bar: planned part in blue-grey, late part in red. */
export function ScheduleBar({ start, due, done }: { start: string | null; due: string | null; done: boolean }) {
  if (!due && !start) return <span className="text-muted">No dates</span>;
  const today = todayIST();
  const t = (d: string) => Date.parse(`${d}T12:00:00Z`);
  let planPct = 100, latePct = 0;
  if (start && due && !done && today > due) {
    const span = Math.max(1, t(today) - t(start));
    planPct = Math.max(4, Math.round(((t(due) - t(start)) / span) * 100));
    latePct = 100 - planPct;
  }
  const lateHard = latePct > 0 && t(today) - t(due!) > 420 * 86400000;
  return (
    <span className="flex min-w-0 flex-col gap-1.5">
      <span className="whitespace-nowrap text-[12.5px] text-subtle">{start ? `${fmtDate(start)} to ` : "Due "}<b className="font-semibold text-foreground">{fmtDate(due)}</b></span>
      <span className="flex h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-surface-hover" aria-hidden>
        <span style={{ width: `${planPct}%`, background: done ? "var(--status-done-text, #1f8a5b)" : "var(--hod-plan, #a9b7d6)" }} />
        {latePct > 0 && <span style={{ width: `${latePct}%`, background: lateHard ? "#9b1c12" : "#e2694f" }} />}
      </span>
    </span>
  );
}

const AV = ["#1F7A6E", "#2A4C9C", "#B0306A", "#A4522A", "#6B6B1E", "#5B3FA0", "#4A5878", "#1E2B55"];
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const ini = name.replace(/\(.*\)/, "").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: AV[h % AV.length] }}>
      {ini}
    </span>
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
