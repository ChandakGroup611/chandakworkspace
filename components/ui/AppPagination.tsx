"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AppPaginationProps {
  /** Current 1-based page */
  page: number;
  /** Page size (0 represents 'All' rows when enabled) */
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
  allowAll?: boolean;
  /** Supports 'paged', 'virtual', or 'summary' listing patterns seamlessly */
  mode?: "paged" | "virtual" | "summary";
  label?: string;
  className?: string;
}

export function AppPagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  allowAll = true,
  mode = "paged",
  label = "records",
  className,
}: AppPaginationProps) {
  if (mode === "virtual" || mode === "summary") {
    return (
      <div
        data-uds="true"
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface px-4 py-2.5 text-xs text-muted",
          className
        )}
      >
        <span className="tabular-nums">
          Total <strong className="font-semibold text-foreground">{totalItems.toLocaleString("en-IN")}</strong> {label}
          {mode === "virtual" ? " · virtual scroll active" : ""}
        </span>
      </div>
    );
  }

  const effectiveSize = pageSize <= 0 ? Math.max(totalItems, 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalItems / effectiveSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * effectiveSize + 1;
  const end = totalItems === 0 ? 0 : Math.min(totalItems, safePage * effectiveSize);

  return (
    <div
      data-uds="true"
      className={cn(
        "flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-border bg-surface px-4 py-2.5 text-xs text-muted",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="tabular-nums">
          Showing <strong className="font-semibold text-foreground">{start}</strong>–
          <strong className="font-semibold text-foreground">{end}</strong> of{" "}
          <strong className="font-semibold text-foreground">{totalItems.toLocaleString("en-IN")}</strong> {label}
        </span>

        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>Rows:</span>
            <select
              aria-label="Rows per page"
              value={String(pageSize)}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              className="h-8 rounded-[var(--radius-input)] border border-input bg-surface px-2 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={String(opt)}>
                  {opt}
                </option>
              ))}
              {allowAll && <option value="0">All</option>}
            </select>
          </label>
        )}
      </div>

      {pageSize > 0 && totalPages > 1 && (
        <div className="flex items-center gap-1.5 self-end sm:self-auto">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Previous page"
            className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-button)] border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
            <span>Prev</span>
          </button>

          <span className="px-2 text-xs font-medium text-foreground tabular-nums">
            Page {safePage} of {totalPages}
          </span>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Next page"
            className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-button)] border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
