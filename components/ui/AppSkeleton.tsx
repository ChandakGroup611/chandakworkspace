import React from "react";
import { cn } from "@/lib/utils";

/* v1 used hard-coded slate-200 / slate-800, which looked wrong on warm and tinted themes. */
export const AppSkeleton = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(({ className, ...props }, ref) => (
  <div ref={ref} aria-hidden className={cn("animate-pulse rounded-md bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]", className)} {...props} />
));
AppSkeleton.displayName = "AppSkeleton";

export function AppTableSkeleton({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="theme-table-structural w-full" role="status" aria-label="Loading">
      <div className="flex gap-4 border-b border-border bg-sunken px-4 py-3">
        {Array.from({ length: cols }).map((_, i) => <AppSkeleton key={i} className="h-3 flex-1" />)}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-border px-4 h-[var(--row-h,44px)] last:border-0">
          {Array.from({ length: cols }).map((_, c) => <AppSkeleton key={c} className={cn("h-3", c === 0 ? "w-16" : "flex-1")} />)}
        </div>
      ))}
    </div>
  );
}

export function AppCardSkeleton() {
  return (
    <div className="theme-card-structural w-full space-y-3 p-4" role="status" aria-label="Loading">
      <div className="flex items-center justify-between">
        <AppSkeleton className="h-3 w-24" />
        <AppSkeleton className="h-7 w-7 rounded-md" />
      </div>
      <AppSkeleton className="h-6 w-20" />
      <AppSkeleton className="h-2 w-full" />
    </div>
  );
}

/**
 * Page-shaped placeholder for list pages while data loads: title, a row of stat boxes,
 * a filter bar and table rows. Keeps the page's shape on screen instead of a spinner.
 */
export function ListPageSkeleton({ stats = 4, rows = 8, label = "Loading" }: { stats?: number; rows?: number; label?: string }) {
  return (
    <div className="w-full space-y-5 p-1" role="status" aria-live="polite" aria-label={label}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <AppSkeleton className="h-3 w-32" />
          <AppSkeleton className="h-6 w-56" />
        </div>
        <AppSkeleton className="h-9 w-28 rounded-[var(--radius-button)]" />
      </div>
      {stats > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: stats }).map((_, i) => (
            <div key={i} className="theme-card-structural space-y-2 p-4">
              <AppSkeleton className="h-3 w-20" />
              <AppSkeleton className="h-7 w-14" />
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <AppSkeleton className="h-9 w-64" />
        <AppSkeleton className="h-9 w-28" />
        <AppSkeleton className="h-9 w-28" />
      </div>
      <AppTableSkeleton rows={rows} cols={6} />
      <span className="sr-only">{label}…</span>
    </div>
  );
}

/** Home while it loads (1 Dec 2026): greeting, chips, the hero tile and cards, instead of a spinner. */
export function HomePageSkeleton() {
  return (
    <div className="flex w-full flex-col gap-4 px-3 py-4 sm:px-6" role="status" aria-label="Loading your home">
      <div className="flex flex-col gap-2">
        <AppSkeleton className="h-3 w-28" />
        <AppSkeleton className="h-7 w-48" />
      </div>
      <div className="flex gap-2 overflow-hidden">
        {[112, 120, 96, 80].map((w, i) => <AppSkeleton key={i} className="h-8 shrink-0 rounded-full" style={{ width: w }} />)}
      </div>
      <AppSkeleton className="h-[148px] w-full rounded-[20px]" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <AppCardSkeleton key={i} />)}
      </div>
      <AppSkeleton className="h-64 w-full rounded-[var(--radius-card)]" />
    </div>
  );
}

/** A record page (task, ticket, requirement) while it loads: header card, update box, side column. */
export function DetailPageSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex w-full flex-col gap-4 pt-2" role="status" aria-label={label}>
      <div className="theme-card-structural flex flex-col gap-3 p-5">
        <AppSkeleton className="h-3 w-40" />
        <div className="flex gap-2"><AppSkeleton className="h-5 w-28" /><AppSkeleton className="h-5 w-24 rounded-full" /></div>
        <AppSkeleton className="h-7 w-3/4 max-w-xl" />
        <AppSkeleton className="h-3 w-full max-w-2xl" />
        <AppSkeleton className="h-3 w-2/3 max-w-xl" />
      </div>
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="theme-card-structural flex flex-col gap-3 p-5"><AppSkeleton className="h-4 w-32" /><AppSkeleton className="h-24 w-full" /></div>
        <div className="theme-card-structural flex flex-col gap-3 p-5">{Array.from({ length: 4 }).map((_, i) => <AppSkeleton key={i} className="h-4 w-full" />)}</div>
      </div>
    </div>
  );
}
