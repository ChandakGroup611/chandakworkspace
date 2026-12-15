import React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { BackButton } from "./BackButton";

export interface Crumb {
  label: string;
  href?: string;
}

/**
 * The one header every Liaison record page uses: a path back up (Liaison › project › case),
 * the title, at most two chips, actions on the right, and a strip of 4–5 key facts.
 */
export function RecordHero({
  crumbs,
  title,
  chips,
  actions,
  facts,
  children,
}: {
  crumbs: Crumb[];
  title: string;
  chips?: React.ReactNode;
  actions?: React.ReactNode;
  facts?: [string, React.ReactNode][];
  children?: React.ReactNode;
}) {
  return (
    <section className="relative rounded-xl border border-border bg-surface shadow-xs">
      <div className="absolute inset-x-0 top-0 h-0.5 rounded-t-xl bg-gradient-to-r from-primary via-primary/70 to-accent" aria-hidden />
      <div className="px-3.5 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <BackButton fallback={[...crumbs].reverse().find((c) => c.href)?.href || "/liaison"} />
            <nav aria-label="Path" className="flex min-w-0 flex-wrap items-center gap-1 text-[12.5px] text-muted">
              {crumbs.map((c, i) => (
                <React.Fragment key={`${c.label}-${i}`}>
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                  {c.href ? (
                    <Link href={c.href} className="max-w-[16rem] truncate hover:text-foreground hover:underline">
                      {c.label}
                    </Link>
                  ) : (
                    <span className="max-w-[16rem] truncate font-medium text-subtle">{c.label}</span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="min-w-0 text-[19px] font-bold leading-tight text-heading sm:text-[20px]">{title}</h1>
          {chips && <div className="flex flex-wrap items-center gap-2">{chips}</div>}
        </div>
        {facts && facts.length > 0 && (
          <dl className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border pt-2 text-[13px]">
            {facts.map(([k, v]) => (
              <div key={k} className="flex min-w-0 max-w-full items-baseline gap-1.5">
                <dt className="shrink-0 text-[12px] text-muted">{k}</dt>
                <dd className="min-w-0 truncate font-medium text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {children}
      </div>
    </section>
  );
}

/** Initials avatar for people lists. */
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-semibold text-accent-soft-text" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials || "?"}
    </span>
  );
}

/** Horizontal stage dots for a case: done, current, upcoming. */
export function StageDots({ stages }: { stages: { seq: number; name: string; status: string; is_current?: boolean; is_linked?: boolean }[] }) {
  if (!stages.length) return null;
  return (
    <ol className="flex items-center gap-1" aria-label="Milestone stages">
      {stages.map((s) => {
        const done = s.status === "Done" || s.status === "Skipped";
        const cls = done ? "bg-[var(--status-closed)]" : s.is_current ? "bg-[var(--status-in-progress)] ring-2 ring-[var(--status-in-progress-border)]" : "bg-sunken border border-border";
        return (
          <li key={s.seq} title={`${s.seq}. ${s.name} · ${s.status}`} className="flex items-center">
            <span className={`block h-2.5 rounded-full ${s.is_linked ? "w-5" : "w-2.5"} ${cls}`} />
          </li>
        );
      })}
    </ol>
  );
}
