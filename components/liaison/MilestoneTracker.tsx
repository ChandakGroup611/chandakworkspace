"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Diamond, MapPin } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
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

const CARD_STYLE: Record<StepKind, { card: string; accent: string; chip: string; inspector: string }> = {
  done: {
    card: "border-success-border bg-success-soft/30 hover:bg-success-soft/50",
    accent: "bg-success",
    chip: "border border-success-border/70 bg-success-soft text-success-text",
    inspector: "border-l-4 border-l-success",
  },
  skipped: {
    card: "border-border bg-sunken/60 hover:bg-sunken/80",
    accent: "bg-border",
    chip: "border border-border bg-sunken text-muted",
    inspector: "border-l-4 border-l-border",
  },
  late: {
    card: "border-danger-border bg-danger-soft/30 hover:bg-danger-soft/50",
    accent: "bg-danger",
    chip: "border border-danger-border/70 bg-danger-soft text-danger-text",
    inspector: "border-l-4 border-l-danger",
  },
  waiting: {
    card: "border-warning-border bg-warning-soft/30 hover:bg-warning-soft/50",
    accent: "bg-warning",
    chip: "border border-warning-border/70 bg-warning-soft text-warning-text",
    inspector: "border-l-4 border-l-warning",
  },
  approval: {
    card: "border-info-border bg-info-soft/30 hover:bg-info-soft/50",
    accent: "bg-info",
    chip: "border border-info-border/70 bg-info-soft text-info-text",
    inspector: "border-l-4 border-l-info",
  },
  active: {
    card: "border-primary/40 bg-primary/[0.04] hover:bg-primary/[0.08]",
    accent: "bg-primary",
    chip: "border border-primary/25 bg-primary/10 text-primary",
    inspector: "border-l-4 border-l-primary",
  },
  todo: {
    card: "border-border bg-surface hover:bg-surface-hover",
    accent: "bg-border",
    chip: "border border-border bg-sunken text-subtle",
    inspector: "border-l-4 border-l-border",
  },
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function Node({ kind, current, seq, size = 34 }: { kind: StepKind; current: boolean; seq: number; size?: number }) {
  const closed = kind === "done" || kind === "skipped";
  const cls = closed
    ? kind === "done"
      ? "bg-success text-white ring-1 ring-inset ring-success"
      : "bg-sunken text-muted ring-1 ring-inset ring-border"
    : kind === "late"
      ? `bg-surface text-danger-text ring-[3px] ring-inset ring-danger ${current ? "shadow-[0_0_0_4px_rgba(217,45,32,0.16)]" : ""}`
      : kind === "waiting"
        ? `bg-surface text-warning-text ring-[3px] ring-inset ring-warning-border ${current ? "shadow-[0_0_0_4px_rgba(245,158,11,0.20)]" : ""}`
        : kind === "approval"
          ? `bg-surface text-info-text ring-[3px] ring-inset ring-info-border ${current ? "shadow-[0_0_0_4px_rgba(14,165,233,0.20)]" : ""}`
          : current
            ? "bg-surface text-primary ring-[3px] ring-inset ring-primary shadow-[0_0_0_4px_rgba(67,56,202,0.16)]"
            : "bg-surface text-muted ring-2 ring-inset ring-border";
  return (
    <span className={`relative z-[1] inline-flex shrink-0 items-center justify-center rounded-full font-bold tabular-nums ${cls}`} style={{ width: size, height: size, fontSize: size * 0.39 }}>
      {kind === "done" ? <Check className="h-1/2 w-1/2" aria-hidden /> : seq}
    </span>
  );
}

function Budget({ used, plan, lateDays, kind }: { used: number | null; plan: number | null; lateDays: number; kind: StepKind }) {
  if (plan === null) return <span className="text-[11px] text-muted">No planned dates</span>;
  const u = used ?? 0;
  const pct = Math.min(100, Math.round((u / Math.max(plan, 1)) * 100));
  const over = u > plan || lateDays > 0;
  return (
    <span className="block w-full">
      <span className="block h-1.5 w-full overflow-hidden rounded-full bg-sunken">
        <span className={`block h-full rounded-full ${over ? "bg-danger" : kind === "done" || u >= plan ? "bg-success" : "bg-warning-border"}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="mt-1.5 flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted">
        <span>{u} of {plan} day{plan === 1 ? "" : "s"}</span>
        {over ? <span className="font-bold text-danger-text">{lateDays ? `+${lateDays}d late` : "Over"}</span> : <span>{pct}%</span>}
      </span>
    </span>
  );
}

/**
 * Executive Ribbon Journey: two-zone connected step rail above elevated left-aligned step cards,
 * completion progress ribbon, mobile connected vertical spine, non-overlapping pace gauge, and
 * selected step inspector with exit checklist.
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
  const railRef = useRef<HTMLDivElement>(null);
  if (!steps.length) return null;
  const step = steps[Math.min(sel, steps.length - 1)];
  const p = panels[step.id];
  const cur = summary.currentIndex >= 0 ? steps[summary.currentIndex] : null;
  const isPct = summary.total ? Math.round((summary.done / summary.total) * 100) : 0;
  const shouldPct = summary.total ? Math.round((summary.shouldBeDone / summary.total) * 100) : 0;
  const behind = shouldPct > isPct;
  const okCount = p.checks.filter((c) => c.ok).length;

  const scrollRail = (dx: number) => {
    railRef.current?.scrollBy({ left: dx, behavior: "smooth" });
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5" aria-label="Milestone steps">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[15.5px] font-bold tracking-tight text-heading">
              {cur ? `Journey · step ${summary.currentIndex + 1} of ${summary.total}` : `Journey · all ${summary.total} steps closed`}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[12px] font-bold tabular-nums text-primary">
              {isPct}% complete · {summary.done} of {summary.total} closed
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[11.5px] font-medium text-subtle">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-success" />Done</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-primary" />Current</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-warning-border" />With authority</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-info-border" />Needs approval</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-danger" />Late</span>
              <span className="inline-flex items-center gap-1 text-warning-text"><Diamond className="h-3 w-3 fill-current" aria-hidden />Key milestone</span>
            </div>
            <div className="hidden items-center gap-1 sm:inline-flex">
              <AppButton size="icon" variant="outline" className="h-7 w-7" aria-label="Scroll steps left" onClick={() => scrollRail(-260)}>
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </AppButton>
              <AppButton size="icon" variant="outline" className="h-7 w-7" aria-label="Scroll steps right" onClick={() => scrollRail(260)}>
                <ChevronRight className="h-4 w-4" aria-hidden />
              </AppButton>
            </div>
          </div>
        </div>

        {/* Sleek overall completion ribbon */}
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-sunken" aria-hidden="true">
          <div
            className="h-full rounded-full bg-gradient-to-r from-success to-primary transition-all duration-300"
            style={{ width: `${isPct}%` }}
          />
        </div>

        {/* Laptop and tablet: Two-zone connected node rail above elevated left-aligned step cards */}
        <div ref={railRef} className="-mx-1 mt-3.5 hidden overflow-x-auto px-1 pb-2 sm:block">
          <ol className="flex min-w-max items-stretch gap-3.5 py-1">
            {steps.map((s, i) => {
              const on = i === sel;
              const filled = s.kind === "done" || s.kind === "skipped";
              const ownerName = panels[s.id]?.primaryOwner || panels[s.id]?.owner || null;
              const tone = CARD_STYLE[s.kind];
              return (
                <li key={s.id} className="flex w-[228px] shrink-0 flex-col" aria-current={s.isCurrent ? "step" : undefined}>
                  {/* Zone 1: Connected circular node rail */}
                  <div className="relative flex h-[60px] flex-col items-center justify-end pb-2.5">
                    {i < steps.length - 1 && (
                      <span
                        aria-hidden
                        className={`pointer-events-none absolute left-1/2 right-[calc(-50%-14px)] bottom-[26px] z-0 h-[3px] ${
                          filled ? "bg-success" : s.isCurrent ? "bg-gradient-to-r from-warning-border to-border" : "bg-border"
                        }`}
                      />
                    )}
                    {s.isCurrent && (
                      <span className="absolute top-0 inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-heading px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide text-surface shadow-xs">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden /> You are here
                      </span>
                    )}
                    <span className="relative inline-flex items-center justify-center">
                      <Node kind={s.kind} current={s.isCurrent} seq={s.seq} />
                      {s.isKey && <Diamond className="absolute -right-4 -top-1 h-3.5 w-3.5 fill-current text-warning-text" aria-label="Key milestone" />}
                    </span>
                  </div>

                  {/* Zone 2: Elevated left-aligned card */}
                  <button
                    type="button"
                    onClick={() => setSel(i)}
                    aria-pressed={on}
                    className={`group relative flex flex-1 flex-col overflow-hidden rounded-xl border text-left transition-all ${tone.card} ${
                      on ? "ring-2 ring-primary ring-offset-2 ring-offset-surface shadow-md" : "shadow-xs hover:shadow-md"
                    }`}
                  >
                    <span aria-hidden className={`h-1 w-full shrink-0 ${tone.accent}`} />
                    <div className="flex w-full flex-1 flex-col gap-2 px-3.5 py-3">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-muted">
                        <span>Step {String(s.seq).padStart(2, "0")}</span>
                        {s.isKey && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-warning-text">
                            <Diamond className="h-3 w-3 fill-current" aria-hidden /> Key
                          </span>
                        )}
                      </div>
                      <p className={`line-clamp-2 min-h-[38px] max-w-full break-words text-[13.5px] leading-snug ${s.isCurrent ? "font-bold text-heading" : "font-semibold text-foreground"}`}>
                        {s.name}
                      </p>
                      {ownerName && (
                        <div className="flex min-w-0 items-center gap-2" title={`Primary owner: ${ownerName}`}>
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-[9.5px] font-bold text-primary">
                            {initialsOf(ownerName)}
                          </span>
                          <span className="truncate text-[12px] font-medium text-subtle">{ownerName}</span>
                        </div>
                      )}
                      <span
                        className={`inline-flex max-w-full self-start rounded-md px-2.5 py-1 text-[11px] font-semibold leading-tight break-words ${tone.chip}`}
                        title={s.state}
                      >
                        {s.state}
                      </span>
                      <div className="mt-auto border-t border-border/70 pt-2">
                        <Budget used={s.usedDays} plan={s.planDays} lateDays={s.lateDays} kind={s.kind} />
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Phone: connected vertical spine + full-width elevated cards */}
        <ol className="mt-4 space-y-2.5 sm:hidden">
          {steps.map((s, i) => {
            const on = i === sel;
            const filled = s.kind === "done" || s.kind === "skipped";
            const ownerName = panels[s.id]?.primaryOwner || panels[s.id]?.owner || null;
            const tone = CARD_STYLE[s.kind];
            return (
              <li key={s.id} className="flex items-stretch gap-2.5" aria-current={s.isCurrent ? "step" : undefined}>
                <span className="flex flex-col items-center pt-2">
                  <Node kind={s.kind} current={s.isCurrent} seq={s.seq} size={28} />
                  {i < steps.length - 1 && <span aria-hidden className={`mt-1 w-[2.5px] flex-1 ${filled ? "bg-success" : "bg-border"}`} />}
                </span>
                <button
                  type="button"
                  onClick={() => setSel(i)}
                  aria-pressed={on}
                  className={`min-h-[44px] min-w-0 flex-1 overflow-hidden rounded-xl border text-left transition-all ${tone.card} ${
                    on ? "ring-2 ring-primary ring-offset-1 ring-offset-surface shadow-sm" : ""
                  }`}
                >
                  <span aria-hidden className={`block h-1 w-full ${tone.accent}`} />
                  <span className="flex flex-col gap-1.5 px-3 py-2.5">
                    <span className="flex items-center justify-between gap-2 text-[11px] font-semibold text-muted">
                      <span>Step {String(s.seq).padStart(2, "0")}{s.isCurrent ? " · You are here" : ""}</span>
                      {s.isKey && (
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-warning-text">
                          <Diamond className="h-3 w-3 fill-current" aria-hidden /> Key
                        </span>
                      )}
                    </span>
                    <span className={`max-w-full break-words text-[13.5px] leading-snug ${s.isCurrent ? "font-bold text-heading" : "font-semibold text-foreground"}`}>{s.name}</span>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex max-w-full items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-tight break-words ${tone.chip}`}>{s.state}</span>
                      {ownerName && <span className="truncate text-[11.5px] font-medium text-subtle">· {ownerName}</span>}
                      {s.planDays !== null && (
                        <span className={`text-[11px] tabular-nums ${s.lateDays ? "font-semibold text-danger-text" : "text-muted"}`}>
                          {s.usedDays ?? 0} of {s.planDays} day{s.planDays === 1 ? "" : "s"}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
        <section
          className={`flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5 ${CARD_STYLE[step.kind].inspector}`}
          aria-label="Selected step"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-muted">Step {step.seq}{p.authority ? ` · ${p.authority}` : ""}</p>
              <h3 className="mt-0.5 text-[18px] font-bold leading-snug text-heading">{step.name}</h3>
            </div>
            <span className={`inline-flex max-w-full shrink-0 items-center rounded-md px-3 py-1 text-[12px] font-semibold leading-tight break-words ${CARD_STYLE[step.kind].chip}`}>
              {step.state}
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-surface-hover/50 px-3 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Ball is with</dt>
              <dd className={`mt-1 text-[13.5px] font-bold ${step.ballIsAuthority ? "text-warning-text" : "text-heading"}`}>
                {step.ball === "Closed" ? "No one, step closed" : step.ball}
                {p.primaryOwner && (
                  <span className="mt-0.5 block text-[11.5px] font-medium text-subtle">Primary owner: {p.primaryOwner}</span>
                )}
                {p.since && <span className="block text-[11.5px] font-normal text-muted">since {p.since}</span>}
              </dd>
            </div>
            <div className="rounded-lg border border-border bg-surface-hover/50 px-3 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Planned window</dt>
              <dd className="mt-1 text-[13.5px] font-bold tabular-nums text-heading">{p.plan}</dd>
            </div>
            <div className="rounded-lg border border-border bg-surface-hover/50 px-3 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Actual or forecast</dt>
              <dd className={`mt-1 text-[13.5px] font-bold tabular-nums ${p.actualLate ? "text-danger-text" : "text-heading"}`}>{p.actual}</dd>
            </div>
          </dl>
          <div>
            <p className="mb-1.5 text-[13px] font-bold text-heading">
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
            <div className="mt-auto flex flex-wrap justify-end gap-2 border-t border-border pt-3">
              {p.taskHref && (
                <Link href={p.taskHref} className={`inline-flex h-10 items-center gap-1.5 rounded-md px-4 text-[13.5px] sm:h-9 ${p.reviewHref ? "border border-border bg-surface text-foreground hover:bg-surface-hover" : "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover"}`}>
                  Open step task <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              )}
              {p.reviewHref && (
                <Link href={p.reviewHref} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                  Review and approve <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              )}
            </div>
          )}
        </section>

        <div className="flex flex-col gap-4">
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
            <h3 className="text-[14.5px] font-bold text-heading">Pace vs plan</h3>
            <div className="relative mb-8 mt-9 h-3.5 rounded-full bg-sunken">
              <div className="absolute inset-y-0 left-0 rounded-full border-r-2 border-heading bg-[repeating-linear-gradient(135deg,rgba(67,56,202,0.22)_0_8px,rgba(67,56,202,0.08)_8px_14px)]" style={{ width: `${shouldPct}%` }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${isPct}%` }} />
              <span
                className="absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-0.5 text-[11.5px] font-bold tabular-nums text-primary-foreground shadow-xs"
                style={{ left: `${Math.max(10, Math.min(90, isPct))}%` }}
              >
                Is {isPct}%
              </span>
              {shouldPct !== isPct && (
                <span
                  className="absolute -bottom-7 -translate-x-1/2 whitespace-nowrap rounded-md border border-heading bg-surface px-2 py-0.5 text-[11.5px] font-bold tabular-nums text-heading shadow-xs"
                  style={{ left: `${Math.max(14, Math.min(86, shouldPct))}%` }}
                >
                  Expected {shouldPct}%
                </span>
              )}
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-[12px] text-muted">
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
            <p className={`mt-2 text-[12.5px] font-medium ${behind ? "text-danger-text" : "text-success-text"}`}>
              {summary.done} of {summary.total} steps done; the plan expects {summary.shouldBeDone} by today.
            </p>
          </section>
          <section className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
            <div className="rounded-lg border border-border bg-surface-hover/50 p-3">
              <p className="text-[11.5px] font-semibold text-muted">Key milestones</p>
              <p className="mt-1 text-[18px] font-bold tabular-nums text-heading">
                {summary.keyTotal ? (
                  <>
                    {summary.keyDone} of {summary.keyTotal} <Diamond className="inline h-3.5 w-3.5 fill-current text-warning-text" aria-hidden />
                  </>
                ) : (
                  <span className="text-[14px] font-semibold text-muted">None marked</span>
                )}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface-hover/50 p-3">
              <p className="text-[11.5px] font-semibold text-muted">Behind plan by</p>
              <p className={`mt-1 text-[18px] font-bold tabular-nums ${summary.slipDays ? "text-danger-text" : "text-success-text"}`}>
                {summary.slipDays ? `${summary.slipDays} day${summary.slipDays === 1 ? "" : "s"}` : "On plan"}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface-hover/50 p-3">
              <p className="text-[11.5px] font-semibold text-muted">Next key milestone</p>
              <p className="mt-1 text-[13.5px] font-semibold leading-snug text-foreground">{nextKeyLabel || (summary.keyTotal ? "None left" : "—")}</p>
            </div>
            <div className="rounded-lg border border-border bg-surface-hover/50 p-3">
              <p className="text-[11.5px] font-semibold text-muted">Holding it up</p>
              <p className={`mt-1 text-[13.5px] font-semibold leading-snug ${cur && (cur.lateDays || cur.ballIsAuthority) ? "text-danger-text" : "text-foreground"}`}>
                {cur ? `Step ${cur.seq} · ${cur.ball}` : "Nothing, all closed"}
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
