"use client";

import React from "react";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown, X } from "lucide-react";
import { MultiSelectList } from "./MultiSelectList";

const fieldClass =
  "h-[var(--control-h,36px)] w-full rounded-[var(--radius-input)] border border-border bg-surface px-3 text-[16px] text-foreground sm:text-[13.5px] focus:outline-none focus:ring-2 focus:ring-primary/30";

/**
 * Multi-select filter for list pages (Liaison first, 21 Dec 2026). Looks like the dropdowns next to it;
 * opens a tick list. Nothing ticked (or everything ticked) means "all". Values go in the URL as a
 * comma list (projectId=a,b), so an old link with one value still works.
 */

export const splitIds = (v?: string | null): string[] => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);
export const joinIds = (v: string[]) => v.join(",");
/** true when the row value passes a multi filter (empty filter = everything passes) */
export const pass = (picked: string[], v: string | null | undefined) => picked.length === 0 || (!!v && picked.includes(v));

export function MultiPick({
  allLabel,
  noun,
  options,
  value,
  onChange,
  ariaLabel,
  onOpenChange,
}: {
  /** shown when nothing is picked, e.g. "All projects" */
  allLabel: string;
  /** plural noun for "3 projects" */
  noun: string;
  options: { id: string; label: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  ariaLabel: string;
  /** e.g. a GET form submits when the list closes, not on every tick */
  onOpenChange?: (open: boolean) => void;
}) {
  const known = value.filter((v) => options.some((o) => o.id === v));
  const all = known.length === 0 || (options.length > 1 && known.length === options.length);
  const text = all ? allLabel : known.length === 1 ? options.find((o) => o.id === known[0])?.label || allLabel : `${known.length} ${noun}`;
  return (
    <Popover.Root onOpenChange={onOpenChange}>
      <div className="relative min-w-0">
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={`${ariaLabel}${all ? "" : `, ${known.length} picked`}`}
            className={`${fieldClass} flex items-center gap-1.5 text-left ${all ? "" : "border-primary/50 bg-primary/5 pr-8 font-medium text-primary"}`}
          >
            <span className="min-w-0 flex-1 truncate">{text}</span>
            {all && <ChevronDown className="h-4 w-4 shrink-0 opacity-60" aria-hidden />}
          </button>
        </Popover.Trigger>
        {!all && (
          <button
            type="button"
            onClick={() => onChange([])}
            aria-label={`Clear ${ariaLabel.toLowerCase()}`}
            className="absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-primary hover:bg-primary/10"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          className="z-[var(--z-popover)] w-64 max-w-[calc(100vw-24px)] overflow-hidden rounded-[10px] border border-border bg-elevated text-foreground shadow-lg outline-none"
        >
          <MultiSelectList
            options={options.map((o) => ({ value: o.id, label: o.label }))}
            selectedValues={known}
            onChange={(next) => onChange(next.length === options.length ? [] : next)}
            showSelectAll
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
