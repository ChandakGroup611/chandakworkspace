import React from "react";
import { ArrowRight, CalendarClock } from "lucide-react";
import type { ConfirmOptions } from "@/components/ui/feedback/confirm";
import { fmtDate } from "./bits";

export interface BoundaryConfirmInput {
  exceedsStart: boolean;
  exceedsEnd: boolean;
  stageLabel: string;
  stageStart?: string | null;
  stageEnd?: string | null;
  milestoneStart?: string | null;
  milestoneEnd?: string | null;
  nextMilestoneStart?: string | null;
  nextMilestoneEnd?: string | null;
  requiresWorkflow: boolean;
  reasonSummary: string;
}

/** Builds a theme-aware, unclipped Rule 1 confirmation dialog highlighting exact Milestone date impacts. */
export function buildBoundaryConfirmOptions(input: BoundaryConfirmInput): ConfirmOptions {
  const {
    exceedsStart,
    exceedsEnd,
    stageLabel,
    stageStart,
    stageEnd,
    milestoneStart,
    milestoneEnd,
    nextMilestoneStart,
    nextMilestoneEnd,
    requiresWorkflow,
    reasonSummary,
  } = input;

  const title =
    exceedsStart && exceedsEnd
      ? "Stage dates fall outside the Milestone schedule. Do you want to continue?"
      : exceedsStart
        ? "Start date is going to be less than the Milestone start date. Do you want to continue?"
        : "End date is going to be greater than the Milestone end date. Do you want to continue?";

  const targetStart = nextMilestoneStart || stageStart || milestoneStart;
  const targetEnd = nextMilestoneEnd || stageEnd || milestoneEnd;

  return {
    tone: "warning",
    widthClass: "max-w-lg",
    title,
    confirmLabel: "Yes, continue",
    cancelLabel: "No, revert",
    content: (
      <div className="space-y-3 text-[13px] text-foreground">
        <div className="rounded-lg border border-warning-border bg-warning-soft/55 p-3 space-y-2">
          {exceedsStart && (
            <p className="leading-snug">
              <span className="font-semibold text-warning-text">{stageLabel} start date</span>{" "}
              (<span className="font-semibold tabular-nums text-heading">{fmtDate(stageStart)}</span>) is earlier than the current{" "}
              <span className="font-semibold text-heading">Milestone start date</span>{" "}
              (<span className="font-semibold tabular-nums text-heading">{fmtDate(milestoneStart)}</span>).
            </p>
          )}
          {exceedsEnd && (
            <p className="leading-snug">
              <span className="font-semibold text-warning-text">{stageLabel} due date</span>{" "}
              (<span className="font-semibold tabular-nums text-heading">{fmtDate(stageEnd)}</span>) is greater than the current{" "}
              <span className="font-semibold text-heading">Milestone end date</span>{" "}
              (<span className="font-semibold tabular-nums text-heading">{fmtDate(milestoneEnd)}</span>).
            </p>
          )}
        </div>

        <div className="rounded-lg border border-border bg-surface p-3 space-y-2">
          <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-warning-text">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {requiresWorkflow ? "Milestone dates will update after approval" : "Milestone dates will update automatically"}
          </p>

          {exceedsStart && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning-border/70 bg-warning-soft/30 px-2.5 py-2">
              <span className="text-[12.5px] font-medium text-subtle">Milestone start date:</span>
              <span className="tabular-nums text-muted line-through">{fmtDate(milestoneStart)}</span>
              <ArrowRight className="h-3.5 w-3.5 text-warning-text" aria-hidden />
              <span className="font-semibold tabular-nums text-warning-text">{fmtDate(targetStart)}</span>
            </div>
          )}

          {exceedsEnd && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning-border/70 bg-warning-soft/30 px-2.5 py-2">
              <span className="text-[12.5px] font-medium text-subtle">Milestone end date:</span>
              <span className="tabular-nums text-muted line-through">{fmtDate(milestoneEnd)}</span>
              <ArrowRight className="h-3.5 w-3.5 text-warning-text" aria-hidden />
              <span className="font-semibold tabular-nums text-warning-text">{fmtDate(targetEnd)}</span>
            </div>
          )}

          <p className="text-[12.5px] leading-relaxed text-subtle">
            {requiresWorkflow
              ? `${reasonSummary} Current Milestone dates remain locked until approved; once approved, the Milestone schedule updates automatically and logs this change in remarks.`
              : `Based on the selected ${stageLabel.toLowerCase()} schedule, the Milestone date will adjust automatically and be noted in remarks.`}
          </p>
        </div>
      </div>
    ),
  };
}

/** Builds a standardized audit remark noting automatic Milestone date adjustment from Stage dates. */
export function buildBoundaryRemarkText(input: {
  exceedsStart: boolean;
  exceedsEnd: boolean;
  stageLabel: string;
  milestoneStart?: string | null;
  milestoneEnd?: string | null;
  nextMilestoneStart?: string | null;
  nextMilestoneEnd?: string | null;
}): string {
  const parts: string[] = [];
  if (input.exceedsStart && input.nextMilestoneStart) {
    parts.push(
      `Milestone start date updated (${fmtDate(input.milestoneStart)} → ${fmtDate(input.nextMilestoneStart)}) based on ${input.stageLabel} start date`
    );
  }
  if (input.exceedsEnd && input.nextMilestoneEnd) {
    parts.push(
      `Milestone end date extended (${fmtDate(input.milestoneEnd)} → ${fmtDate(input.nextMilestoneEnd)}) based on ${input.stageLabel} due date`
    );
  }
  return parts.join("; ");
}

/** Blocking alert shown whenever a Sub-milestone stage attempts a date earlier than Parent milestone end date. */
export function buildParentFloorAlertOptions(input: {
  stageLabel: string;
  stageDate?: string | null;
  parentLabel: string;
  parentEnd: string;
  /** First day allowed: the day after the parent ends. */
  minStart: string;
}): ConfirmOptions {
  return {
    tone: "danger",
    widthClass: "max-w-lg",
    title: "This stage starts too early",
    confirmLabel: "OK, revert date",
    hideCancel: true,
    content: (
      <div className="space-y-3 text-[13px] text-foreground">
        <div className="rounded-lg border border-danger-border bg-danger-soft/60 p-3 space-y-1.5">
          <p className="leading-snug">
            <span className="font-semibold text-danger-text">{input.stageLabel}</span>{" "}
            date (<span className="font-semibold tabular-nums text-heading">{fmtDate(input.stageDate)}</span>) is before{" "}
            <span className="font-semibold tabular-nums text-heading">{fmtDate(input.minStart)}</span>, the first day after its parent milestone.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface p-3 space-y-2">
          <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-danger-text">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Parent milestone rule enforced
          </p>
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-danger-border/70 bg-danger-soft/30 px-2.5 py-2">
            <span className="text-[12.5px] font-medium text-subtle">Parent milestone:</span>
            <span className="font-semibold text-heading">{input.parentLabel}</span>
            <span className="text-[12.5px] text-muted">· Ends</span>
            <span className="font-semibold tabular-nums text-danger-text">{fmtDate(input.parentEnd)}</span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-subtle">
            Parent milestone dates always take precedence. Sub-milestones and their stages can start only on or after{" "}
            <strong className="text-heading">{fmtDate(input.minStart)}</strong>. Update the Parent milestone&apos;s end date first if an earlier start is needed.
          </p>
        </div>
      </div>
    ),
  };
}
