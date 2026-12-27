"use client";

import React from "react";
import { Search, X, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { ResultCount } from "./ResultCount";

export interface UniversalFilterBarProps {
  /** Row 2: Controlled search query */
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
  /** Optional controls placed cleanly at the right end of the Search row (e.g. View switcher, Columns) */
  searchRight?: React.ReactNode;
  /** Row 3: Grouped horizontal filters aligned left */
  filters?: React.ReactNode;
  /** Count of active filters (excluding search or including total active); displays Reset button when > 0 */
  activeFilterCount?: number;
  onResetFilters?: () => void;
  resetLabel?: string;
  /** Result counter aligned to the right edge of Row 3 */
  showingCount?: number;
  totalCount?: number;
  countLabel?: string;
  /** Optional removable active filter chips rendered cleanly below Row 3 */
  activeChips?: React.ReactNode;
  className?: string;
}

/**
 * Universal Search & Filter Framework (Design Approvals blueprint)
 * Row 2: Search input (left) + optional view/column actions (right)
 * Row 3: Horizontal grouped filters + Reset (left) + ResultCount (right)
 */
export function UniversalFilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search…",
  searchAriaLabel = "Search records",
  searchRight,
  filters,
  activeFilterCount = 0,
  onResetFilters,
  resetLabel,
  showingCount,
  totalCount,
  countLabel = "items",
  activeChips,
  className,
}: UniversalFilterBarProps) {
  const showSearchRow = typeof onSearchChange === "function" || Boolean(searchRight);
  const showFilterRow =
    Boolean(filters) ||
    (showingCount !== undefined && totalCount !== undefined);

  return (
    <section
      data-uds="true"
      aria-label="Search and filters"
      className={cn(
        "rounded-[var(--radius-card)] border border-border bg-surface p-3.5 sm:p-4 shadow-xs space-y-3",
        className
      )}
    >
      {showSearchRow && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {typeof onSearchChange === "function" ? (
            <div className="relative w-full sm:w-80 lg:w-96">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden
              />
              <input
                type="search"
                value={searchValue ?? ""}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchAriaLabel}
                className="h-[var(--control-h,36px)] w-full rounded-[var(--radius-input)] border border-input bg-surface pl-9 pr-8 text-[13.5px] text-foreground placeholder:text-muted focus:outline-none focus:border-primary"
              />
              {searchValue && (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          {searchRight && (
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              {searchRight}
            </div>
          )}
        </div>
      )}

      {showFilterRow && (
        <div
          className={cn(
            "flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
            showSearchRow && "border-t border-border pt-3"
          )}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            {filters}

            {activeFilterCount > 0 && onResetFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex h-[var(--control-h,36px)] items-center gap-1.5 rounded-[var(--radius-button)] border border-danger-border bg-danger-soft px-3 text-[13px] font-medium text-danger-text hover:opacity-90 transition-colors cursor-pointer shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                <span>
                  {resetLabel || `Reset filters (${activeFilterCount})`}
                </span>
              </button>
            )}
          </div>

          {showingCount !== undefined && totalCount !== undefined && (
            <ResultCount
              showing={showingCount}
              total={totalCount}
              label={countLabel}
              className="sm:ml-auto shrink-0"
            />
          )}
        </div>
      )}

      {activeChips && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5 text-xs">
          {activeChips}
        </div>
      )}
    </section>
  );
}
