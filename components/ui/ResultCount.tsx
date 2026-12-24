"use client";

import React from "react";
import { cn } from "@/lib/utils";

export interface ResultCountProps {
  showing: number;
  total: number;
  label?: string;
  className?: string;
}

export function ResultCount({
  showing,
  total,
  label = "items",
  className,
}: ResultCountProps) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 text-xs text-muted whitespace-nowrap tabular-nums",
        className
      )}
    >
      <span>Showing</span>
      <strong className="font-semibold text-foreground">{showing.toLocaleString("en-IN")}</strong>
      <span>of</span>
      <span className="font-medium text-foreground">{total.toLocaleString("en-IN")}</span>
      <span>{label}</span>
    </div>
  );
}
