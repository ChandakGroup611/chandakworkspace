"use client";

import React, { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import { MultiSelectList } from "@/components/ui/MultiSelectList";

/** Several internal departments on one activity. The button shows their names; the list opens under it, inside the dialog. */
export function DepartmentsField({
  id,
  options,
  value,
  onChange,
  disabled,
}: {
  id: string;
  options: { id: string; name: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const names = options.filter((o) => value.includes(o.id)).map((o) => o.name);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          className="flex h-9 w-full items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-left text-[13px] text-foreground focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:bg-sunken"
          title={names.join(", ") || undefined}
        >
          <span className={`min-w-0 flex-1 truncate ${names.length ? "" : "text-muted"}`}>{names.join(", ") || (disabled ? "—" : "Select departments")}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Content
        align="start"
        sideOffset={4}
        // Inside a dialog the Escape key does not reach the popover by itself
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        className="z-[var(--z-popover)] w-72 max-w-[calc(100vw-48px)] overflow-hidden rounded-[10px] border border-border bg-elevated text-foreground shadow-lg outline-none"
      >
        <MultiSelectList options={options.map((o) => ({ value: o.id, label: o.name }))} selectedValues={value} onChange={onChange} />
      </Popover.Content>
    </Popover.Root>
  );
}
