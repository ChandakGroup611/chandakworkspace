"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CalendarClock, Check, Clock, Info, X } from "lucide-react";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { resolveExtensionApprovalTier, type TaskExtensionPolicy } from "@/lib/tasks/extension-policy";
import { pickApproverForTier, type ReportingLeader, type ReportingLevel } from "@/lib/tasks/reporting-level-meta";
import { diffExtDays, formatExtDate } from "@/lib/tasks/extension-approvals-shared";
import { addDaysCalendar } from "@/lib/utils/date-extension";

export interface BannerExtensionRequest {
  id: string;
  requested_by: string;
  requester_name?: string | null;
  approver_id?: string | null;
  approver_name?: string | null;
  decider_name?: string | null;
  approval_tier?: string | null;
  original_end_date?: string | null;
  current_end_date?: string | null;
  requested_end_date: string;
  approved_end_date?: string | null;
  date_modified_by_approver?: boolean | null;
  extension_days: number;
  reason?: string | null;
  decision_note?: string | null;
  status: string;
  can_decide?: boolean;
}

export function EntityExtensionBanners({
  requests,
  currentUid,
  isAdmin,
  todayStr,
  decidingId,
  onDecide,
  queueHref = "/workspaces/approvals",
}: {
  requests?: BannerExtensionRequest[] | null;
  currentUid: string;
  isAdmin: boolean;
  todayStr: string;
  decidingId: string | null;
  onDecide: (params: {
    requestId: string;
    decision: "Approved" | "Rejected";
    decisionNote?: string;
    approvedEndDate?: string;
  }) => Promise<void>;
  queueHref?: string;
}) {
  const [approveDates, setApproveDates] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  if (!requests || requests.length === 0) return null;

  const pending = requests.filter((r) => r.status === "Pending");
  const latestDecided = requests.find((r) => r.status === "Approved" || r.status === "Rejected");
  const showRevisedApproved =
    latestDecided?.status === "Approved" &&
    Boolean(
      latestDecided.date_modified_by_approver ||
        (latestDecided.approved_end_date &&
          latestDecided.approved_end_date !== latestDecided.requested_end_date)
    );
  const showLatestRejected = pending.length === 0 && latestDecided?.status === "Rejected";

  if (pending.length === 0 && !showRevisedApproved && !showLatestRejected) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      {pending.map((req) => {
        const canDecide = Boolean(req.can_decide || isAdmin || (currentUid && req.approver_id === currentUid));
        const curPlusOne = req.current_end_date ? addDaysCalendar(req.current_end_date, 1) : todayStr;
        const minDate = curPlusOne > todayStr ? curPlusOne : todayStr;
        const chosenDate = approveDates[req.id] || req.requested_end_date;
        const isRevisedLive = chosenDate !== req.requested_end_date;
        const deltaVsReq = diffExtDays(req.requested_end_date, chosenDate);
        const tierLabel = req.approval_tier === "MANAGER" ? "Manager" : "TL";

        return (
          <div
            key={req.id}
            className="flex flex-col gap-2.5 rounded-lg border border-warning-border bg-warning-soft/50 px-3.5 py-2.5 text-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-warning-text">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Due-date extension pending {tierLabel} approval ({req.approver_name || "Approver"})
                  </span>
                </div>
                <p className="text-foreground">
                  {req.requester_name || "Requester"} requested{" "}
                  <strong>+{req.extension_days}d</strong> →{" "}
                  <strong className="tabular-nums">{formatExtDate(req.requested_end_date)}</strong>
                  {req.reason ? <span className="text-muted"> · “{req.reason}”</span> : null}
                </p>
              </div>
              <Link
                href={queueHref}
                className="text-[11px] font-medium text-theme-btn-primary hover:underline shrink-0"
              >
                Open extension queue
              </Link>
            </div>

            {canDecide && (
              <div className="flex flex-wrap items-center gap-2 border-t border-warning-border/60 pt-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="text-[11px] font-medium text-subtle">Approve until:</label>
                  <input
                    type="date"
                    min={minDate}
                    value={chosenDate}
                    onChange={(e) =>
                      setApproveDates((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    className={`h-8 rounded-md border px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring ${
                      isRevisedLive
                        ? "border-info-border bg-info-soft/55 font-semibold text-info-text"
                        : "border-border bg-surface text-foreground"
                    }`}
                  />
                  {isRevisedLive && (
                    <AppBadge variant="info">
                      Revised ({deltaVsReq > 0 ? "+" : ""}
                      {deltaVsReq}d)
                    </AppBadge>
                  )}
                </div>

                <input
                  type="text"
                  value={notes[req.id] || ""}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  placeholder="Approver note (optional)..."
                  className="h-8 min-w-[160px] flex-1 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-ring"
                />

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <AppButton
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={decidingId === req.id}
                    onClick={() =>
                      onDecide({
                        requestId: req.id,
                        decision: "Rejected",
                        decisionNote: (notes[req.id] || "").trim() || undefined,
                      })
                    }
                    leftIcon={<X className="h-3.5 w-3.5" />}
                  >
                    Reject
                  </AppButton>
                  <AppButton
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={decidingId === req.id}
                    isLoading={decidingId === req.id}
                    onClick={() =>
                      onDecide({
                        requestId: req.id,
                        decision: "Approved",
                        decisionNote: (notes[req.id] || "").trim() || undefined,
                        approvedEndDate: chosenDate,
                      })
                    }
                    leftIcon={<Check className="h-3.5 w-3.5" />}
                  >
                    Approve
                  </AppButton>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {showRevisedApproved && latestDecided && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-info-border bg-info-soft/50 px-3.5 py-2.5 text-xs">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5 font-semibold text-info-text">
              <Info className="h-3.5 w-3.5 shrink-0" />
              <span>Extended due date approved with approver revision</span>
            </div>
            <p className="text-foreground">
              <strong>{latestDecided.decider_name || latestDecided.approver_name || "Approver"}</strong>{" "}
              set the final due date to{" "}
              <strong className="tabular-nums text-info-text">
                {formatExtDate(latestDecided.approved_end_date)}
              </strong>{" "}
              (revised from requested{" "}
              <span className="line-through tabular-nums text-muted">
                {formatExtDate(latestDecided.requested_end_date)}
              </span>
              {(() => {
                const diff = diffExtDays(
                  latestDecided.requested_end_date,
                  latestDecided.approved_end_date
                );
                return diff !== 0 ? `, ${diff > 0 ? "+" : ""}${diff}d` : "";
              })()}
              ).
              {latestDecided.decision_note ? (
                <span className="text-muted"> · Note: “{latestDecided.decision_note}”</span>
              ) : null}
            </p>
          </div>
          <AppBadge variant="info">Revised by approver</AppBadge>
        </div>
      )}

      {showLatestRejected && latestDecided && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft/40 px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-danger-text">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
            <span>
              Last extension request to{" "}
              <strong className="tabular-nums">{formatExtDate(latestDecided.requested_end_date)}</strong>{" "}
              was rejected by {latestDecided.decider_name || latestDecided.approver_name || "Approver"}
              {latestDecided.decision_note ? ` (“${latestDecided.decision_note}”)` : ""}.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function ExtensionRoutingHint({
  currentDueStr,
  extendDueDateValue,
  todayStr,
  policy,
  reportingLevel,
  tlUser,
  headUser,
  execUser,
  wsOwnerUser,
  currentUid,
  canBypassPolicy,
}: {
  currentDueStr?: string | null;
  extendDueDateValue: string;
  todayStr: string;
  policy?: TaskExtensionPolicy | null;
  reportingLevel?: ReportingLevel | null;
  tlUser?: ReportingLeader | null;
  headUser?: ReportingLeader | null;
  execUser?: ReportingLeader | null;
  wsOwnerUser?: ReportingLeader | null;
  currentUid: string;
  canBypassPolicy: boolean;
}) {
  if (!extendDueDateValue || !policy) return null;
  const compareBase = currentDueStr || todayStr;
  const deltaDays = Math.max(0, diffExtDays(compareBase, extendDueDateValue));
  const tier = resolveExtensionApprovalTier(deltaDays, policy);
  const lvl: ReportingLevel = reportingLevel || "L1";
  const routed = pickApproverForTier(
    tier,
    {
      reportingLevel: lvl,
      tlUser: tlUser || null,
      headUser: headUser || null,
      execUser: execUser || null,
      wsOwnerUser: wsOwnerUser || null,
    },
    currentUid
  );

  let routeText = `<= ${policy.self_extend_max_days}d: Self-extends immediately`;
  if (tier !== "SELF") {
    if (!routed.requiresApproval) {
      routeText = `+${deltaDays}d (${lvl}): Auto-approved directly`;
    } else {
      const standardLabel = `${tier === "TL" ? "TL" : "Manager"} approval (${routed.approver?.full_name || "Approver"})`;
      routeText =
        canBypassPolicy && policy.super_admin_can_direct_extend
          ? `+${deltaDays}d: Admin direct extend (policy tier: ${standardLabel})`
          : `+${deltaDays}d (${lvl}): Routes to ${standardLabel}`;
    }
  }

  return <div className="text-[11px] font-medium text-foreground/80 tabular-nums">{routeText}</div>;
}
