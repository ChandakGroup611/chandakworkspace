import React from "react";
import Link from "next/link";

/** Pill links that switch one search parameter and keep the others (for list, board and timeline views, or tabs). */
export function ViewSwitch({
  base,
  params,
  name,
  value,
  options,
  label,
  defaultId,
}: {
  base: string;
  params: Record<string, string | undefined>;
  name: string;
  value: string;
  options: { id: string; label: string }[];
  label: string;
  /** The option used when the parameter is missing (default: the first). */
  defaultId?: string;
}) {
  const href = (id: string) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v && k !== name && q.set(k, v));
    if (id !== (defaultId ?? options[0].id)) q.set(name, id);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-1.5 text-[13px]">
      {options.map((o) => (
        <Link
          key={o.id}
          href={href(o.id)}
          aria-current={value === o.id ? "page" : undefined}
          className={`inline-flex h-9 items-center rounded-full border px-3 ${value === o.id ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border text-subtle hover:bg-surface-hover"}`}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}

function hrefFor(base: string, params: Record<string, string | undefined>, name: string, id: string, def: string) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && k !== name && q.set(k, v));
  if (id !== def) q.set(name, id);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

type SwitchProps = { base: string; params: Record<string, string | undefined>; name: string; value: string; options: { id: string; label: string }[]; label: string; defaultId?: string };

/** Underlined tabs (List, Board, Timeline) from the owner's redesign. */
export function TabSwitch({ base, params, name, value, options, label, defaultId }: SwitchProps) {
  return (
    <nav aria-label={label} className="-mb-px flex items-center gap-1 text-[14px]">
      {options.map((o) => (
        <Link
          key={o.id}
          href={hrefFor(base, params, name, o.id, defaultId ?? options[0].id)}
          aria-current={value === o.id ? "page" : undefined}
          className={`inline-flex h-10 items-center border-b-2 px-3 ${value === o.id ? "border-primary font-semibold text-primary" : "border-transparent text-subtle hover:text-foreground"}`}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}

/** Segmented control (Group by: No grouping, Task list, Project). */
export function Segmented({ base, params, name, value, options, label, defaultId }: SwitchProps) {
  return (
    <nav aria-label={label} className="inline-flex items-center gap-0.5 rounded-lg bg-surface-hover p-1 text-[13px]">
      {options.map((o) => (
        <Link
          key={o.id}
          href={hrefFor(base, params, name, o.id, defaultId ?? options[0].id)}
          aria-current={value === o.id ? "page" : undefined}
          className={`inline-flex h-8 items-center rounded-md px-3 ${value === o.id ? "bg-surface font-semibold text-foreground shadow-sm" : "text-subtle hover:text-foreground"}`}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}
