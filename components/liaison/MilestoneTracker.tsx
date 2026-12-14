"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Diamond, MapPin, User } from "lucide-react";
import type { StepKind, TrackerSummary } from "@/lib/liaison/tracker";

/** One line of a step's exit checklist: a document, letter, payment or visit linked to the step. */
export interface StepCheck {
  label: string;
  kind: string;
  ok: boolean;
}

/** What the step panel shows, with dates already formatted on the server. */
export interface StepPanel {
  authority: string | null;
  owner: string | null;
  primaryOwner?: string | null;
  plan: string;
  actual: string;
  actualLate: boolean;
  since: string | null;
  checks: StepCheck[];
  taskHref: string | null;
  reviewHref: string | null;
}

const CARD_STYLE: Record<StepKind, { card: string; accent: string; chip: string }> = {
  done: {
    card: "border-success-border bg-success-soft/35 hover:bg-success-soft/55",
    accent: "bg-success",
    chip: "border border-success-border/70 bg-success-soft text-success-text",
  },
  skipped: {
    card: "border-border bg-sunken/60 hover:bg-sunken/80",
    accent: "bg-border",
    chip: "border border-border bg-sunken text-muted",
  },
  late: {
    card: "border-danger-border bg-danger-soft/35 hover:bg-danger-soft/55",
    accent: "bg-danger",
    chip: "border border-danger-border/70 bg-danger-soft text-danger-text",
  },
  waiting: {
    card: "border-warning-border bg-warning-soft/35 hover:bg-warning-soft/55",
    accent: "bg-warning",
    chip: "border border-warning-border/70 bg-warning-soft text-warning-text",
  },
  approval: {
    card: "border-info-border bg-info-soft/35 hover:bg-info-soft/55",
    accent: "bg-info",
    chip: "border border-info-border/70 bg-info-soft text-info-text",
  },
  active: {
    card: "border-primary/40 bg-primary/[0.04] hover:bg-primary/[0.08]",
    accent: "bg-primary",
    chip: "border border-primary/25 bg-primary/10 text-primary",
  },
  todo: {
    card: "border-border bg-surface hover:bg-surface-hover",
    accent: "bg-border",
    chip: "border border-border bg-sunken text-subtle",
  },
};

function Node({ kind, current, seq, size = 36 }: { kind: StepKind; current: boolean; seq: number; size?: number }) {
  const closed = kind === "done" || kind === "skipped";
  const cls = closed
    ? kind === "done"
      ? "bg-success text-white"
      : "bg-sunken text-muted ring-1 ring-inset ring-border"
    : kind === "late"
      ? `bg-surface text-danger-text ring-[3px] ring-inset ring-danger ${current ? "shadow-[0_0_0_4px_rgba(217,45,32,0.18)]" : ""}`
      : kind === "waiting"
        ? `bg-surface text-warning-text ring-[3px] ring-inset ring-warning-border ${current ? "shadow-[0_0_0_4px_rgba(245,158,11,0.22)]" : ""}`
        : kind === "approval"
          ? `bg-surface text-info-text ring-[3px] ring-inset ring-info-border ${current ? "shadow-[0_0_0_4px_rgba(14,165,233,0.22)]" : ""}`
          : current
            ? "bg-surface text-primary ring-[3px] ring-inset ring-primary shadow-[0_0_0_4px_rgba(67,56,202,0.18)]"
            : "bg-surface text-muted ring-2 ring-inset ring-border";
  return (
    <span className={`relative z-[1] inline-flex shrink-0 items-center justify-center rounded-full font-bold tabular-nums ${cls}`} style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {kind === "done" ? <Check className="h-1/2 w-1/2" aria-hidden /> : seq}
    </span>
  );
}

function Budget({ used, plan, late }: { used: number | null; plan: number | null; late: boolean }) {
  if (plan === null) return <span className="text-[11.5px] text-muted">No planned dates</span>;
  const u = used ?? 0;
  const pct = Math.min(100, Math.round((u / Math.max(plan, 1)) * 100));
  const over = u > plan || late;
  return (
    <span className="block w-full">
      <span className="block h-1.5 w-full overflow-hidden rounded-full bg-sunken">
        <span className={`block h-full rounded-full ${over ? "bg-danger" : u >= plan ? "bg-success" : "bg-warning-border"}`} style={{ width: `${pct}%` }} />
      </span>
      <span className={`mt-1 block text-[11.5px] tabular-nums ${over ? "font-semibold text-danger-text" : "text-muted"}`}>
        {u} of {plan} day{plan === 1 ? "" : "s"}
      </span>
    </span>
  );
}

/**
 * The milestone page's step tracker: every defined step in order, filled up to where the milestone is,
 * with a "you are here" pin, whose move it is, days used against plan and key milestones (◆).
 * Selecting a step opens its panel: who has it, planned against actual, and its exit checklist.
 */
export function MilestoneTracker({
  summary,
  panels,
  startLabel,
  plannedEndLabel,
  forecastLabel,
  nextKeyLabel,
}: {
  summary: TrackerSummary;
  panels: Record<string, StepPanel>;
  startLabel: string | null;
  plannedEndLabel: string | null;
  forecastLabel: string | null;
  nextKeyLabel: string | null;
}) {
  const { steps } = summary;
  const [sel, setSel] = useState(Math.max(0, summary.currentIndex));
  if (!steps.length) return null;
  const step = steps[Math.min(sel, steps.length - 1)];
  const p = panels[step.id];
  const cur = summary.currentIndex >= 0 ? steps[summary.currentIndex] : null;
  const isPct = summary.total ? Math.round((summary.done / summary.total) * 100) : 0;
  const shouldPct = summary.total ? Math.round((summary.shouldBeDone / summary.total) * 100) : 0;
  const behind = shouldPct > isPct;
  const okCount = p.checks.filter((c) => c.ok).length;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5" aria-label="Milestone steps">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-heading">
            {cur ? `Journey · step ${summary.currentIndex + 1} of ${summary.total}` : `Journey · all ${summary.total} steps closed`}
          </h2>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-subtle">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-success" />Done</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-primary" />Current</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-warning-border" />With authority</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-info-border" />Needs approval</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-danger" />Late</span>
            <span className="inline-flex items-center gap-1 text-warning-text"><Diamond className="h-3 w-3 fill-current" aria-hidden />Key milestone</span>
          </div>
        </div>

        {/* Laptop and tablet: horizontal journey line with spaced contained cards */}
        <div className="-mx-1 mt-4 hidden overflow-x-auto px-1 pb-2 sm:block">
          <ol className="flex min-w-max items-stretch gap-3 py-1">
            {steps.map((s, i) => {
              const on = i === sel;
              const filled = s.kind === "done" || s.kind === "skipped";
              const ownerName = panels[s.id]?.primaryOwner || panels[s.id]?.owner || null;
              const tone = CARD_STYLE[s.kind];
              const ballLabel = s.ball === "Closed" ? panels[s.id]?.owner || "—" : s.ball;
              return (
                <li key={s.id} className="relative flex w-[216px] shrink-0" aria-current={s.isCurrent ? "step" : undefined}>
                  {i < steps.length - 1 && (
                    <span
                      aria-hidden
                      className={`pointer-events-none absolute -right-3 top-[52px] z-0 h-[3px] w-3 ${
                        filled ? "bg-success" : s.isCurrent ? "bg-gradient-to-r from-warning-border/80 to-border" : "bg-border"
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setSel(i)}
                    className={`relative z-[1] flex w-full flex-col items-center overflow-hidden rounded-xl border text-center transition-all ${tone.card} ${
                      on ? "ring-2 ring-primary ring-offset-2 ring-offset-surface shadow-md" : "shadow-xs"
                    }`}
                    aria-pressed={on}
                  >
                    <span aria-hidden className={`h-1.5 w-full shrink-0 ${tone.accent}`} />
                    <div className="flex w-full flex-1 flex-col items-center px-3 pb-3 pt-2.5">
                      <div className="mb-1.5 flex h-5 items-center justify-center">
                        {s.isCurrent ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-heading px-2.5 py-0.5 text-[10.5px] font-semibold tracking-wide text-surface">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden /> You are here
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-muted">Step {s.seq}</span>
                        )}
                      </div>
                      <span className="relative inline-flex items-center justify-center">
                        <Node kind={s.kind} current={s.isCurrent} seq={s.seq} />
                        {s.isKey && <Diamond className="absolute -right-4 -top-1 h-3.5 w-3.5 fill-current text-warning-text" aria-label="Key milestone" />}
                      </span>
                      <span className="mt-2 max-w-full truncate text-[11.5px] text-muted" title={`Step ${s.seq} · ${ballLabel}`}>
                        Step {s.seq} · {ballLabel}
                      </span>
                      <span className={`mt-0.5 line-clamp-2 min-h-[36px] max-w-full break-words text-[13px] leading-snug ${s.isCurrent ? "font-bold text-heading" : "font-semibold text-foreground"}`}>
                        {s.name}
                      </span>
                      {ownerName && (
                        <span
                          className="mt-1 inline-flex max-w-full items-center justify-center gap-1 text-[11.5px] font-medium text-subtle"
                          title={`Primary owner: ${ownerName}`}
                        >
                          <User className="h-3 w-3 shrink-0 text-muted" aria-hidden />
                          <span className="truncate">{ownerName}</span>
                        </span>
                      )}
                      <span
                        className={`mt-2 inline-flex min-h-[24px] max-w-full items-center justify-center rounded-md px-2.5 py-1 text-center text-[11px] font-semibold leading-tight break-words ${tone.chip}`}
                        title={s.state}
                      >
                        {s.state}
                      </span>
                      <span className="mt-auto w-full pt-2.5">
                        <Budget used={s.usedDays} plan={s.planDays} late={s.lateDays > 0} />
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Phone: vertical journey, tap a step to open its panel below */}
        <ol className="mt-4 space-y-2 sm:hidden">
          {steps.map((s, i) => {
            const on = i === sel;
            const filled = s.kind === "done" || s.kind === "skipped";
            const ownerName = panels[s.id]?.primaryOwner || panels[s.id]?.owner || null;
            const tone = CARD_STYLE[s.kind];
            return (
              <li key={s.id} className="flex gap-3" aria-current={s.isCurrent ? "step" : undefined}>
                <span className="flex flex-col items-center pt-1.5">
                  <Node kind={s.kind} current={s.isCurrent} seq={s.seq} size={30} />
                  {i < steps.length - 1 && <span aria-hidden className={`mt-1 w-[3px] flex-1 ${filled ? "bg-success" : "bg-border"}`} />}
                </span>
                <button
                  type="button"
                  onClick={() => setSel(i)}
                  aria-pressed={on}
                  className={`min-h-[44px] flex-1 overflow-hidden rounded-xl border px-3 py-2 text-left transition-all ${tone.card} ${
                    on ? "ring-2 ring-primary ring-offset-1 ring-offset-surface shadow-sm" : ""
                  }`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className={`min-w-0 break-words text-[14px] leading-snug ${s.isCurrent ? "font-bold text-heading" : "font-semibold text-foreground"}`}>{s.name}</span>
                    {s.isKey && <Diamond className="mt-0.5 h-3.5 w-3.5 shrink-0 fill-current text-warning-text" aria-label="Key milestone" />}
                  </span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className={`inline-flex max-w-full items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-tight break-words ${tone.chip}`}>{s.state}</span>
                    {ownerName && (
                      <span className="inline-flex max-w-full items-center gap-1 text-[11.5px] font-medium text-subtle">
                        <User className="h-3 w-3 shrink-0 text-muted" aria-hidden />
                        <span className="truncate">{ownerName}</span>
                      </span>
                    )}
                    {s.planDays !== null && (
                      <span className={`text-[11.5px] tabular-nums ${s.lateDays ? "font-semibold text-danger-text" : "text-muted"}`}>
                        {s.usedDays ?? 0} of {s.planDays} day{s.planDays === 1 ? "" : "s"}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5" aria-label="Selected step">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] text-muted">Step {step.seq}{p.authority ? ` · ${p.authority}` : ""}</p>
              <h3 className="mt-0.5 text-[18px] font-semibold leading-snug text-heading">{step.name}</h3>
            </div>
            <span className={`inline-flex max-w-full shrink-0 items-center rounded-md px-3 py-1 text-[12px] font-semibold leading-tight break-words ${CARD_STYLE[step.kind].chip}`}>{step.state}</span>
          </div>
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-lg border border-border px-3 py-2.5">
              <dt className="text-[12px] text-muted">Ball is with</dt>
              <dd className={`mt-0.5 text-[14px] font-semibold ${step.ballIsAuthority ? "text-warning-text" : "text-foreground"}`}>
                {step.ball === "Closed" ? "No one, step closed" : step.ball}
                {p.primaryOwner && (
                  <span className="block text-[12px] font-normal text-subtle">Primary owner: {p.primaryOwner}</span>
                )}
                {p.since && <span className="block text-[12px] font-normal text-muted">since {p.since}</span>}
              </dd>
            </div>
            <div className="rounded-lg border border-border px-3 py-2.5">
              <dt className="text-[12px] text-muted">Planned</dt>
              <dd className="mt-0.5 text-[14px] font-semibold text-foreground tabular-nums">{p.plan}</dd>
            </div>
            <div className="rounded-lg border border-border px-3 py-2.5">
              <dt className="text-[12px] text-muted">Actual or forecast</dt>
              <dd className={`mt-0.5 text-[14px] font-semibold tabular-nums ${p.actualLate ? "text-danger-text" : "text-foreground"}`}>{p.actual}</dd>
            </div>
          </dl>
          <div>
            <p className="mb-1 text-[13px] font-semibold text-heading">
              Exit checklist{p.checks.length ? ` · ${okCount} of ${p.checks.length} done` : ""}
            </p>
            {p.checks.length ? (
              <ul>
                {p.checks.map((c, i) => (
                  <li key={i} className="flex min-h-[36px] items-center gap-2.5 border-t border-border text-[13.5px]">
                    <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${c.ok ? "bg-success text-white" : "ring-2 ring-inset ring-border"}`}>
                      {c.ok && <Check className="h-3.5 w-3.5" aria-hidden />}
                    </span>
                    <span className={c.ok ? "text-subtle line-through" : "text-foreground"}>{c.label}</span>
                    <span className="ml-auto text-[12px] text-muted">{c.kind}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">Nothing linked to this step yet. Documents, letters, payments and visits you add for this step below show here.</p>
            )}
          </div>
          {(p.taskHref || p.reviewHref) && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
              {p.taskHref && (
                <Link href={p.taskHref} className={`inline-flex h-10 items-center gap-1.5 rounded-md px-4 text-[14px] sm:h-9 ${p.reviewHref ? "border border-border bg-surface text-foreground hover:bg-surface-hover" : "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover"}`}>
                  Open step task <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              )}
              {p.reviewHref && (
                <Link href={p.reviewHref} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                  Review and approve <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              )}
            </div>
          )}
        </section>

        <div className="flex flex-col gap-4">
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
            <h3 className="text-[14.5px] font-semibold text-heading">Where it should be today, and where it is</h3>
            <div className="relative mt-9 h-3.5 rounded-full bg-sunken">
              <div className="absolute inset-y-0 left-0 rounded-full bg-[repeating-linear-gradient(135deg,rgba(67,56,202,0.25)_0_8px,rgba(67,56,202,0.1)_8px_16px)]" style={{ width: `${shouldPct}%` }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${isPct}%` }} />
              <span className="absolute -top-8 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-0.5 text-[12px] font-bold text-primary-foreground" style={{ left: `${Math.max(8, Math.min(92, isPct))}%` }}>
                Is {isPct}%
              </span>
              {shouldPct !== isPct && (
                <span className="absolute -top-8 whitespace-nowrap rounded-md border-2 border-heading bg-surface px-1.5 text-[12px] font-bold text-heading" style={{ left: `${Math.max(0, Math.min(70, shouldPct))}%` }}>
                  Should be {shouldPct}%
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-[12px] text-muted">
              <span>{startLabel ? `Start ${startLabel}` : "No start date"}</span>
              <span>
                {plannedEndLabel ? `Plan ${plannedEndLabel}` : "No planned end"}
                {forecastLabel && forecastLabel !== plannedEndLabel && (
                  <>
                    {" · forecast "}
                    <b className="text-danger-text">{forecastLabel}</b>
                  </>
                )}
              </span>
            </div>
            <p className={`mt-2 text-[12.5px] ${behind ? "text-danger-text" : "text-success-text"}`}>
              {summary.done} of {summary.total} steps done; the plan expects {summary.shouldBeDone} by today.
            </p>
          </section>
          <section className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
            <div>
              <p className="text-[12px] text-muted">Key milestones</p>
              <p className="text-[19px] font-bold text-heading">
                {summary.keyDone} of {summary.keyTotal} <Diamond className="inline h-3.5 w-3.5 fill-current text-warning-text" aria-hidden />
              </p>
            </div>
            <div>
              <p className="text-[12px] text-muted">Behind plan by</p>
              <p className={`text-[19px] font-bold ${summary.slipDays ? "text-danger-text" : "text-success-text"}`}>{summary.slipDays ? `${summary.slipDays} day${summary.slipDays === 1 ? "" : "s"}` : "On plan"}</p>
            </div>
            <div>
              <p className="text-[12px] text-muted">Next key milestone</p>
              <p className="text-[14px] font-semibold text-foreground">{nextKeyLabel || "None left"}</p>
            </div>
            <div>
              <p className="text-[12px] text-muted">Holding it up</p>
              <p className={`text-[14px] font-semibold ${cur && (cur.lateDays || cur.ballIsAuthority) ? "text-danger-text" : "text-foreground"}`}>
                {cur ? `Step ${cur.seq} · ${cur.ball}` : "Nothing, all closed"}
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
