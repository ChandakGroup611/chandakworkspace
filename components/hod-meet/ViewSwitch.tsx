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
