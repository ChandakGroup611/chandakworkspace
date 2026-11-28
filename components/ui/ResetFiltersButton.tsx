"use client";

import React from "react";
import { RotateCcw } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { cn } from "@/lib/utils";

interface ResetFiltersButtonProps {
  hasFilters: boolean;
  onReset: () => void;
  label?: string;
  className?: string;
  alwaysShow?: boolean;
}

/**
 * Global Reset Filters button shared across all Report and List pages.
 * Renders consistently whenever any filter is active (or disabled when alwaysShow=true).
 */
export function ResetFiltersButton({
  hasFilters,
  onReset,
  label = "Reset filters",
  className,
  alwaysShow = false,
}: ResetFiltersButtonProps) {
  if (!hasFilters && !alwaysShow) return null;

  return (
    <AppButton
      type="button"
      variant="ghost"
      size="sm"
      disabled={!hasFilters}
      onClick={onReset}
      leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />}
      className={cn(
        "min-h-11 sm:min-h-8 shrink-0 text-muted hover:text-danger disabled:opacity-40",
        className
      )}
    >
      {label}
    </AppButton>
  );
}
