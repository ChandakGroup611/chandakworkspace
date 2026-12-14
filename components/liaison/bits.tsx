import React from "react";
import { AppBadge } from "@/components/ui/AppBadge";
import { formatTenantDate, todayIST } from "@/lib/utils/date-utils";

export function fmtDate(d: string | null | undefined): string {
  return d ? formatTenantDate(d) : "—";
}

export function fmtDateTime(d: string | null | undefined): string {
  return d ? formatTenantDate(d, { withTime: true }) : "—";
}

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "info" | "neutral" | "accent"> = {
  Open: "neutral",
  "In progress": "info",
  "Waiting on authority": "warning",
  "On hold": "neutral",
  Done: "success",
  "Not started": "neutral",
  Skipped: "neutral",
  Closed: "success",
  Dropped: "neutral",
  Active: "success",
  Completed: "success",
  Archived: "neutral",
  Replied: "info",
  Needed: "warning",
  Collected: "info",
  Submitted: "info",
  Accepted: "success",
  Returned: "danger",
  Planned: "neutral",
  Paid: "success",
  Refunded: "neutral",
  Watching: "warning",
  Pending: "warning",
  Approved: "success",
  Rejected: "danger",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <AppBadge variant={STATUS_TONE[status] || "neutral"} withDot>
      {status}
    </AppBadge>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const v = priority === "High" ? "danger" : priority === "Medium" ? "warning" : "neutral";
  return <AppBadge variant={v}>{priority}</AppBadge>;
}

/** "Overdue by 3 days", "Due today", "Due in 2 days" or the plain date. */
export function DueChip({ due, done }: { due: string; done?: boolean }) {
  if (done) return <span className="text-[12.5px] text-muted tabular-nums">{fmtDate(due)}</span>;
  const today = todayIST();
  const diff = Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  if (diff < 0)
    return (
      <AppBadge variant="danger">
        Overdue by {-diff} day{diff === -1 ? "" : "s"}
      </AppBadge>
    );
  if (diff === 0) return <AppBadge variant="warning">Due today</AppBadge>;
  if (diff <= 2) return <AppBadge variant="warning">Due in {diff} day{diff === 1 ? "" : "s"}</AppBadge>;
  return <span className="text-[12.5px] text-subtle tabular-nums">{fmtDate(due)}</span>;
}

export function Card({ title, action, children, className = "" }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-border bg-surface shadow-sm ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          {title && <h2 className="text-[15px] font-semibold text-heading">{title}</h2>}
          {action}
        </div>
      )}
      <div className="p-4">{children}</div>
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
