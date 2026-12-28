import React from "react";
import { AppBadge } from "@/components/ui/AppBadge";
import { hodColorKey, hodStatusStyle, hodStatusTone } from "@/lib/hod-meet/constants";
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
  const custom = priorityBase(p);
  const k = `--hod-cp-${hodColorKey(p)}`;
  // a colour an admin picked wins; otherwise the built-in one
  return { ...custom, color: `var(${k}-text, ${custom.color})`, backgroundColor: `var(${k}-bg, ${custom.backgroundColor})`, borderColor: `var(${k}-border, ${custom.borderColor})` };
}

function priorityBase(p: string): { color: string; backgroundColor: string; borderColor: string; borderStyle: "solid" | "dashed" } {
  if (p === "High") return { color: "var(--hod-on-dark)", backgroundColor: "var(--hod-high)", borderColor: "var(--hod-high)", borderStyle: "solid" };
  if (p === "Medium") return { color: "var(--hod-soon-text)", backgroundColor: "var(--hod-soon)", borderColor: "var(--hod-soon-border)", borderStyle: "solid" };
  if (p === "Low") return { color: "var(--status-done-text)", backgroundColor: "var(--status-done-soft)", borderColor: "var(--status-done-border)", borderStyle: "solid" };
  return { color: "var(--color-subtle)", backgroundColor: "transparent", borderColor: "var(--color-border)", borderStyle: "dashed" };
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
      ? n > 300 ? { background: "var(--hod-late-hard)", color: "var(--hod-on-dark)" } : { background: "var(--hod-late-soft)", color: "var(--hod-late-soft-text)" }
      : { background: "var(--hod-soon)", color: "var(--hod-soon-text)" };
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
        <span style={{ width: `${planPct}%`, background: done ? "var(--status-done-text)" : "var(--hod-plan)" }} />
        {latePct > 0 && <span style={{ width: `${latePct}%`, background: lateHard ? "var(--hod-bar-late-hard)" : "var(--hod-bar-late)" }} />}
      </span>
    </span>
  );
}

const AV = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `var(--hod-av-${i})`);
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const ini = name.replace(/\(.*\)/, "").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span aria-hidden className="hod-av inline-flex shrink-0 items-center justify-center rounded-full font-semibold" style={{ width: size, height: size, fontSize: Math.round(size * 0.38), ["--hod-av" as string]: AV[h % AV.length] } as React.CSSProperties}>
      {ini}
    </span>
  );
}

/**
 * A shape for each status, as in Zoho (owner, 28 Dec 2026): empty ring for Open, half disc for
 * In progress, three-quarter disc for In review, pause for On hold, tick for Closed, cross for Cancelled.
 */
export function StatusIcon({ status, className = "h-3.5 w-3.5" }: { status: string; className?: string }) {
  const tone = hodStatusTone(status);
  const ring = <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />;
  let inner: React.ReactNode = null;
  if (tone === "in-progress") inner = <path d="M8 3.5 A4.5 4.5 0 0 1 8 12.5 Z" fill="currentColor" />;
  else if (tone === "waiting") inner = <path d="M8 8 L8 3.5 A4.5 4.5 0 1 1 3.5 8 Z" fill="currentColor" />;
  else if (tone === "on-hold") inner = <path d="M6.3 5.4v5.2M9.7 5.4v5.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />;
  else if (tone === "closed") return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M4.9 8.2l2.1 2.1 4.1-4.4" fill="none" stroke="var(--color-surface)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  else if (tone === "dropped") inner = <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />;
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      {ring}
      {inner}
    </svg>
  );
}

export function HodStatus({ status }: { status: string }) {
  return (
    <AppBadge variant="custom" style={hodStatusStyle(status)}>
      <span className="inline-flex items-center gap-1.5">
        <StatusIcon status={status} />
        {status}
      </span>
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
