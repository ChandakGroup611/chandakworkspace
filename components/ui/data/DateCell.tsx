import React from "react";
import { cn } from "@/lib/utils";
import type { DateExtensionInfo } from "@/lib/utils/date-extension";
import { formatDate, toIsoDate, dueState, dueHint } from "./format";

/** Plain date: "16 Oct 2026". Same format in every column. */
export function DateCell({ value, className }: { value: unknown; className?: string }) {
  const iso = toIsoDate(value);
  if (!iso) return <span className="text-muted">—</span>;
  return (
    <time dateTime={iso} className={cn("whitespace-nowrap tabular text-foreground", className)}>
      {formatDate(value)}
    </time>
  );
}

/**
 * Due date with state and optional date-extension highlight + hover tooltip:
 * overdue in danger text, due today/soon in warning text, plus a short hint ("Overdue 3d", "In 2d").
 * Extended dates render with an amber highlight badge (+Xd) and hover/focus comparison tooltip.
 */
export function DueDateCell({
  value,
  done,
  soonDays = 3,
  className,
  extension,
}: {
  value: unknown;
  done?: boolean;
  soonDays?: number;
  className?: string;
  extension?: DateExtensionInfo | null;
}) {
  const iso = toIsoDate(value);
  if (!iso) return <span className="text-muted">—</span>;
  const state = dueState(value, { done, soonDays });
  const hint = dueHint(value, { done });
  const isExtended = Boolean(extension?.isExtended);

  if (isExtended && extension) {
    const origRange =
      extension.originalStartDate && extension.originalEndDate
        ? `${formatDate(extension.originalStartDate)} → ${formatDate(extension.originalEndDate)}`
        : formatDate(extension.originalEndDate);
    const extRange =
      extension.extendedStartDate && extension.extendedEndDate
        ? `${formatDate(extension.extendedStartDate)} → ${formatDate(extension.extendedEndDate)}`
        : formatDate(extension.extendedEndDate || value);
    const nativeTooltip = [
      `Date extended by +${extension.extendedDays} day${extension.extendedDays === 1 ? "" : "s"}${extension.extensionCount > 1 ? ` (${extension.extensionCount}×)` : ""}`,
      `Original: ${origRange}`,
      `Extended: ${extRange}`,
      extension.lastExtendedByName ? `Extended by: ${extension.lastExtendedByName}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    return (
      <span
        tabIndex={0}
        title={nativeTooltip}
        className={cn(
          "group relative inline-flex max-w-full flex-col leading-tight focus:outline-none",
          className
        )}
      >
        <span className="inline-flex max-w-full flex-nowrap items-center gap-1 whitespace-nowrap rounded-md border border-warning-border bg-warning-soft/75 px-1.5 py-0.5">
          <time
            dateTime={iso}
            className={cn(
              "whitespace-nowrap tabular font-medium",
              state === "overdue" ? "text-danger-text" : "text-warning-text"
            )}
          >
            {formatDate(value)}
          </time>
          <span className="shrink-0 rounded bg-warning-soft px-1 py-0.2 text-[10.5px] font-semibold text-warning-text tabular-nums">
            +{extension.extendedDays}d
          </span>
        </span>
        {hint && (state === "overdue" || state === "today" || state === "soon") && (
          <span className={cn("mt-0.5 whitespace-nowrap text-[11.5px]", state === "overdue" ? "text-danger-text" : "text-warning-text")}>
            {hint}
          </span>
        )}
        <span
          role="tooltip"
          className="pointer-events-none absolute right-0 sm:left-0 sm:right-auto bottom-full z-50 mb-1.5 hidden w-64 rounded-lg border border-border bg-surface p-2.5 text-left text-[11.5px] text-foreground shadow-lg group-hover:block group-focus-within:block"
        >
          <span className="block font-semibold text-warning-text">
            Extended by +{extension.extendedDays} day{extension.extendedDays === 1 ? "" : "s"}
            {extension.extensionCount > 1 ? ` (${extension.extensionCount}×)` : ""}
          </span>
          <span className="mt-1 block text-muted">
            Original:{" "}
            <span className="font-medium text-foreground tabular-nums">{origRange}</span>
          </span>
          <span className="block text-muted">
            Extended:{" "}
            <span className="font-medium text-foreground tabular-nums">{extRange}</span>
          </span>
          {extension.lastExtendedByName && (
            <span className="mt-0.5 block text-muted">
              Extended by:{" "}
              <span className="font-medium text-foreground">{extension.lastExtendedByName}</span>
            </span>
          )}
        </span>
      </span>
    );
  }

  return (
    <span className={cn("inline-flex flex-col leading-tight", className)}>
      <time
        dateTime={iso}
        className={cn(
          "whitespace-nowrap tabular",
          state === "overdue" ? "font-medium text-danger-text" : state === "today" || state === "soon" ? "text-warning-text" : "text-foreground",
          done && "text-muted"
        )}
      >
        {formatDate(value)}
      </time>
      {hint && (state === "overdue" || state === "today" || state === "soon") && (
        <span className={cn("text-[11.5px]", state === "overdue" ? "text-danger-text" : "text-warning-text")}>{hint}</span>
      )}
    </span>
  );
}
