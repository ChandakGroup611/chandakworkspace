import React from "react";
import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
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
    <section className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-xs">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-primary/70 to-accent" aria-hidden />
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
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
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold leading-tight text-heading sm:text-[24px]">{title}</h1>
            {chips && <div className="mt-2 flex flex-wrap items-center gap-2">{chips}</div>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {facts && facts.length > 0 && (
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4 sm:grid-cols-3 lg:grid-cols-5">
            {facts.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[12px] text-muted">{k}</dt>
                <dd className="mt-0.5 truncate text-[13.5px] font-medium text-foreground">{v}</dd>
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
    <ol className="flex items-center gap-1" aria-label="Case stages">
      {stages.map((s) => {
        const done = s.status === "Done" || s.status === "Skipped";
        const cls = done ? "bg-success" : s.is_current ? "bg-primary ring-2 ring-primary/30" : "bg-sunken border border-border";
        return (
          <li key={s.seq} title={`${s.seq}. ${s.name} · ${s.status}`} className="flex items-center">
            <span className={`block h-2.5 rounded-full ${s.is_linked ? "w-5" : "w-2.5"} ${cls}`} />
          </li>
        );
      })}
    </ol>
  );
}

type StepStage = { id?: string; seq: number; name: string; status: string; responsible_party?: string | null; planned_start?: string | null; planned_end?: string | null; href?: string };

/**
 * Labelled stage tracker for a case: done (tick), current (ring, red when past its planned end), next.
 * Each step shows who acts and the planned dates. Scrolls sideways inside its own row on phones.
 */
export function StageStepper({ stages, today, fmt }: { stages: StepStage[]; today: string; fmt: (d: string) => string }) {
  if (!stages.length) return null;
  const closed = (s: StepStage) => s.status === "Done" || s.status === "Skipped";
  const currentSeq = stages.find((s) => !closed(s))?.seq;
  const dates = (s: StepStage) =>
    s.planned_start && s.planned_end && s.planned_start !== s.planned_end
      ? `${fmt(s.planned_start)} – ${fmt(s.planned_end)}`
      : s.planned_end || s.planned_start
        ? fmt((s.planned_end || s.planned_start) as string)
        : null;
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol aria-label="Case stages" className="flex min-w-max gap-0">
        {stages.map((s, i) => {
          const done = closed(s);
          const cur = s.seq === currentSeq;
          const late = cur && !!s.planned_end && s.planned_end < today;
          const dot = done
            ? "bg-primary text-primary-foreground"
            : cur
              ? late
                ? "bg-surface text-danger-text ring-2 ring-inset ring-danger"
                : "bg-surface text-primary ring-2 ring-inset ring-primary"
              : "bg-sunken text-muted";
          const when = dates(s);
          const body = (
            <>
              <span className="flex items-center">
                <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold tabular-nums ${dot}`}>
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : s.seq}
                </span>
                <span className={`h-[3px] flex-1 ${i === stages.length - 1 ? "bg-transparent" : done ? "bg-primary" : "bg-border"}`} aria-hidden />
              </span>
              <span className={`mt-2 block pr-3 text-[12.5px] leading-snug ${cur ? (late ? "font-semibold text-danger-text" : "font-semibold text-heading") : done ? "text-subtle" : "text-foreground"}`}>
                {s.name}
              </span>
              {(s.responsible_party || when) && (
                <span className="mt-0.5 block pr-3 text-[11.5px] text-muted tabular-nums">
                  {[s.responsible_party, when].filter(Boolean).join(" · ")}
                </span>
              )}
              <span className="sr-only">{done ? "Done" : cur ? (late ? "Current stage, behind plan" : "Current stage") : "Not started"}</span>
            </>
          );
          return (
            <li key={s.id || s.seq} className="w-[120px] shrink-0 sm:w-[132px]" aria-current={cur ? "step" : undefined}>
              {s.href ? <Link href={s.href} className="block rounded-md hover:bg-surface-hover">{body}</Link> : body}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
