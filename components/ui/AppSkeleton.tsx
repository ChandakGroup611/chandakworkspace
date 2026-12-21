import React from "react";
import { cn } from "@/lib/utils";
import ChandakLoader from "@/components/ui/ChandakLoader";

/* v1 used hard-coded slate-200 / slate-800, which looked wrong on warm and tinted themes. */
export const AppSkeleton = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(({ className, ...props }, ref) => (
  <div ref={ref} aria-hidden className={cn("animate-pulse rounded-md bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]", className)} {...props} />
));
AppSkeleton.displayName = "AppSkeleton";

/*
 * Owner, 21 Dec 2026: one loader everywhere - the Chandak 40-years badge (ChandakLoader). These
 * loading shapes keep their names and props so every page and module that uses them now shows it.
 */

/** A table area while it loads: the 40-years loader in a box the size of the table. */
export function AppTableSkeleton({ rows = 6 }: { rows?: number; cols?: number }) {
  return (
    <div
      className="theme-table-structural flex w-full items-center justify-center"
      style={{ minHeight: Math.min(480, 44 + rows * 44) }}
      role="status"
      aria-label="Loading"
    >
      <ChandakLoader size="md" />
    </div>
  );
}

/** A small card while it loads. */
export function AppCardSkeleton() {
  return (
    <div className="theme-card-structural flex min-h-[104px] w-full items-center justify-center p-4" role="status" aria-label="Loading">
      <ChandakLoader size="sm" />
    </div>
  );
}

/** Whole-page loading for a module or page: the 40-years loader, centred, with what is loading. */
function PageLoader({ label }: { label: string }) {
  return (
    <div className="flex min-h-[55vh] w-full items-center justify-center" role="status" aria-live="polite" aria-label={label}>
      <ChandakLoader size="lg" subtitle={`${label}…`} />
    </div>
  );
}

export function ListPageSkeleton({ label = "Loading" }: { stats?: number; rows?: number; label?: string }) {
  return <PageLoader label={label} />;
}

export function HomePageSkeleton() {
  return <PageLoader label="Loading your home" />;
}

export function DetailPageSkeleton({ label = "Loading" }: { label?: string }) {
  return <PageLoader label={label} />;
}
