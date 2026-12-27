import React from "react";
import { AppBadge } from "@/components/ui/AppBadge";
import { priorityBadgeStyle, statusBadgeStyle } from "./statusColors";
import { formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import type { DateExtensionInfo } from "@/lib/utils/date-extension";

export function fmtDate(d: string | null | undefined): string {
  return d ? formatTenantDate(d) : "—";
}

export function fmtDateTime(d: string | null | undefined): string {
  return d ? formatTenantDate(d, { withTime: true }) : "—";
}

/** A status as a badge, in its one colour across Liaison (see statusColors). */
export function StatusBadge({ status }: { status: string }) {
  return (
    <AppBadge variant="custom" withDot style={statusBadgeStyle(status)}>
      {status}
    </AppBadge>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  return (
    <AppBadge variant="custom" style={priorityBadgeStyle(priority)}>
      {priority}
    </AppBadge>
  );
}

/** "Overdue by 3 days", "Due today", "Due in 2 days" or the plain date, plus optional date-extension highlight & hover tooltip. */
export function DueChip({ due, done, extension }: { due: string; done?: boolean; extension?: DateExtensionInfo | null }) {
  const today = todayIST();
  const diff = Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  const chip = done ? (
    <span className="text-[12.5px] text-muted tabular-nums">{fmtDate(due)}</span>
  ) : diff < 0 ? (
    <AppBadge variant="danger">
      Overdue by {-diff} day{diff === -1 ? "" : "s"}
    </AppBadge>
  ) : diff === 0 ? (
    <AppBadge variant="warning">Due today</AppBadge>
  ) : diff <= 2 ? (
    <AppBadge variant="warning">Due in {diff} day{diff === 1 ? "" : "s"}</AppBadge>
  ) : (
    <span className="text-[12.5px] text-subtle tabular-nums">{fmtDate(due)}</span>
  );

  if (!extension?.isExtended) return chip;

  const origRange =
    extension.originalStartDate && extension.originalEndDate
      ? `${fmtDate(extension.originalStartDate)} → ${fmtDate(extension.originalEndDate)}`
      : fmtDate(extension.originalEndDate);
  const extRange =
    extension.extendedStartDate && extension.extendedEndDate
      ? `${fmtDate(extension.extendedStartDate)} → ${fmtDate(extension.extendedEndDate)}`
      : fmtDate(extension.extendedEndDate || due);
  const tip = [
    `Extended by +${extension.extendedDays} day${extension.extendedDays === 1 ? "" : "s"}${extension.extensionCount > 1 ? ` (${extension.extensionCount}×)` : ""}`,
    `Original: ${origRange}`,
    `Extended: ${extRange}`,
    extension.lastExtendedByName ? `By: ${extension.lastExtendedByName}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <span tabIndex={0} title={tip} className="group relative inline-flex items-center gap-1 focus:outline-none">
      {chip}
      <span className="rounded border border-warning-border bg-warning-soft px-1 py-0.2 text-[11px] font-semibold text-warning-text tabular-nums">
        +{extension.extendedDays}d
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-0 bottom-full z-50 mb-1.5 hidden w-64 rounded-lg border border-border bg-surface p-2.5 text-left text-[11.5px] text-foreground shadow-lg group-hover:block group-focus-within:block"
      >
        <span className="block font-semibold text-warning-text">
          Extended by +{extension.extendedDays} day{extension.extendedDays === 1 ? "" : "s"}
          {extension.extensionCount > 1 ? ` (${extension.extensionCount}×)` : ""}
        </span>
        <span className="mt-1 block text-muted">
          Original: <span className="font-medium text-foreground tabular-nums">{origRange}</span>
        </span>
        <span className="block text-muted">
          Extended: <span className="font-medium text-warning-text tabular-nums">{extRange}</span>
        </span>
        {extension.lastExtendedByName && (
          <span className="mt-0.5 block text-[11px] text-muted">By {extension.lastExtendedByName}</span>
        )}
      </span>
    </span>
  );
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
  "h-[var(--control-h,36px)] w-full rounded-[var(--radius-input)] border border-border bg-surface px-3 text-[16px] text-foreground sm:text-[13.5px] focus:outline-none focus:ring-2 focus:ring-primary/30";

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
