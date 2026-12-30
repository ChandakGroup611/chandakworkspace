"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Lock, Plus, RotateCcw, Send, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  submitProjectScheduleBatch,
  type ProjectScheduleEditorData,
} from "@/lib/actions/liaison-schedule-batch";
import { submitLiaisonMilestonesForApproval } from "@/lib/actions/liaison";
import { milestonePhase } from "@/lib/liaison/milestone-metrics";
import { describeScheduleChange } from "@/lib/liaison/change-reason";
import { fmtDate } from "./bits";
import { useAutoReason } from "./useAutoReason";
import {
  computeCascadeChain,
  earliestStart,
  diffIsoDays,
  fmtShortDate,
  relinkBatchItems,
  type BatchMilestoneItem,
} from "@/lib/liaison/schedule-batch";

const COLOR_LEGEND = [
  { label: "Edited", bg: "bg-primary/10", border: "border-primary/40 border-l-primary" },
  { label: "Cascaded", bg: "bg-warning-soft", border: "border-warning-border border-l-warning" },
  { label: "Owner changed", bg: "bg-info-soft", border: "border-info-border border-l-info" },
  { label: "+ Added", bg: "bg-success/10", border: "border-success/40 border-l-success" },
  { label: "Removed", bg: "bg-danger-soft", border: "border-danger-border border-l-danger" },
  { label: "Closed (Locked)", bg: "bg-sunken", border: "border-border border-l-subtle" },
];

export function ProjectScheduleEditor({ initial }: { initial: ProjectScheduleEditorData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [items, setItems] = useState<BatchMilestoneItem[]>(() => initial.items);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [triggerId, setTriggerId] = useState<string>(() => initial.items.find((x) => !x.closed)?.id || "");
  const [pendingRemove, setPendingRemove] = useState<BatchMilestoneItem | null>(null);
  const [newSeqCounter, setNewSeqCounter] = useState(1);

  const computed = useMemo(
    () => computeCascadeChain(items, initial.baseStartDate),
    [items, initial.baseStartDate]
  );
  const [reason, setReason] = useAutoReason(useMemo(() => describeScheduleChange(computed.chain, fmtDate), [computed.chain]));

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetAll = () => {
    setItems(initial.items.map((x) => ({ ...x, stages: x.stages.map((s) => ({ ...s })) })));
    setExpanded(new Set());
  };

  const bulkAssignOwner = (ownerId: string) => {
    if (!ownerId) return;
    const owner = initial.people.find((p) => p.id === ownerId);
    if (!owner) return;
    setItems((prev) =>
      prev.map((x) => (x.closed || x.removed ? x : { ...x, owner_id: owner.id, owner_name: owner.name }))
    );
  };

  const addMilestone = (afterId: string | null) => {
    const id = `new-${newSeqCounter}`;
    setNewSeqCounter((n) => n + 1);
    const defaultOwner = initial.people[0] || { id: "", name: "Unassigned" };
    const nextItem: BatchMilestoneItem = {
      id,
      case_no: "NEW",
      title: `New milestone ${newSeqCounter}`,
      status: "Open",
      owner_id: defaultOwner.id || null,
      owner_name: defaultOwner.name,
      dep_id: null,
      parent_case_id: afterId && !afterId.startsWith("new-") ? afterId : null,
      base_start: null,
      base_end: null,
      base_days: 0,
      base_owner_id: null,
      base_owner_name: "",
      days: 30,
      start: null,
      end: null,
      closed: false,
      added: true,
      removed: false,
      reordered: false,
      activity_count: 0,
      stages: [
        {
          id: `${id}-s1`,
          seq: 1,
          name: "Initial stage",
          status: "Not started",
          planned_start: null,
          planned_end: null,
          days: 30,
          closed: false,
        },
      ],
    };
    setItems((prev) => {
      const next = [...prev];
      if (afterId) {
        const idx = next.findIndex((x) => x.id === afterId);
        if (idx >= 0) next.splice(idx + 1, 0, nextItem);
        else next.push(nextItem);
      } else {
        next.push(nextItem);
      }
      return relinkBatchItems(next);
    });
    setTriggerId(id);
  };

  const moveItem = (id: string, dir: -1 | 1) => {
    setItems((prev) => {
      const idx = prev.findIndex((x) => x.id === id);
      const tgt = idx + dir;
      if (idx < 0 || tgt < 0 || tgt >= prev.length) return prev;
      if (prev[idx].closed || prev[tgt].closed) return prev;
      const next = [...prev];
      const moved = { ...next[idx], reordered: true };
      next[idx] = next[tgt];
      next[tgt] = moved;
      return relinkBatchItems(next);
    });
    setTriggerId(id);
  };

  const updateDays = (id: string, rawDays: number) => {
    const days = Math.max(0, Math.min(2000, Math.round(Number.isFinite(rawDays) ? rawDays : 0)));
    setItems((prev) => prev.map((x) => (x.id === id && !x.closed ? { ...x, days } : x)));
    setTriggerId(id);
  };

  const updateStartDate = (id: string, nextStart: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextStart)) return;
    setItems((prev) =>
      prev.map((x) => (x.id === id && !x.closed ? { ...x, start: nextStart, manual_start: true } : x))
    );
    setTriggerId(id);
  };

  const updateEndDate = (id: string, currentStart: string | null, nextEnd: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextEnd) || !currentStart) return;
    if (nextEnd < currentStart) {
      toast.error("Due date cannot be before the start date.");
      return;
    }
    const nextDays = Math.max(0, Math.min(2000, diffIsoDays(currentStart, nextEnd)));
    setItems((prev) =>
      prev.map((x) => (x.id === id && !x.closed ? { ...x, days: nextDays } : x))
    );
    setTriggerId(id);
  };

  const updateOwner = (id: string, ownerId: string) => {
    const owner = initial.people.find((p) => p.id === ownerId);
    if (!owner) return;
    setItems((prev) =>
      prev.map((x) => (x.id === id && !x.closed ? { ...x, owner_id: owner.id, owner_name: owner.name } : x))
    );
  };

  const updateTitle = (id: string, title: string) => {
    setItems((prev) => prev.map((x) => (x.id === id && x.added ? { ...x, title } : x)));
  };

  const confirmRemove = () => {
    if (!pendingRemove) return;
    const target = pendingRemove;
    setPendingRemove(null);
    setItems((prev) => {
      const next = target.added
        ? prev.filter((x) => x.id !== target.id)
        : prev.map((x) => (x.id === target.id ? { ...x, removed: true } : x));
      return relinkBatchItems(next);
    });
    setTriggerId(target.id);
  };

  const undoRemove = (id: string) => {
    setItems((prev) => relinkBatchItems(prev.map((x) => (x.id === id ? { ...x, removed: false } : x))));
  };

  const submitBatch = () => {
    if (computed.openImpactedCount === 0) {
      toast.info("Change at least one open milestone’s days, owner, order, add, or remove first.");
      return;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) {
      toast.error("Add a reason for this schedule revision before submitting.");
      return;
    }
    start(async () => {
      const res = await submitProjectScheduleBatch({
        projectId: initial.project.id,
        projectName: initial.project.name,
        baseVersionNo: initial.currentVersionNo,
        baseStartDate: initial.baseStartDate,
        triggerCaseId: triggerId,
        reason: cleanReason,
        items: computed.chain,
        baseItems: initial.items,
      });
      if (!res.success) return void toast.error(res.error);
      toast.success(
        res.data.applied
          ? res.data.version ? `Schedule saved as v${res.data.version}. No approval was needed.` : "Schedule saved."
          : `Submitted revision ${res.data.requestNo} (v${nextVer}) for approval.`
      );
      router.push(res.data.applied ? "/liaison/milestones" : "/liaison/approvals");
    });
  };

  const nextVer = initial.currentVersionNo + 1;
  const isApproved = (x: BatchMilestoneItem) => !x.added && milestonePhase(x.approval_status) === "approved";
  const isChanged = (x: BatchMilestoneItem) => x.added || x.removed || x.reordered || x.start !== x.base_start || x.end !== x.base_end || x.owner_id !== x.base_owner_id;
  // Only a change to an approved milestone follows the approval day limits and makes a version.
  const needsVersion = computed.chain.some((x) => !x.closed && isApproved(x) && isChanged(x));
  const hasApproved = initial.items.some(isApproved);
  const notSent = initial.items.filter((x) => !x.closed && milestonePhase(x.approval_status) === "open");

  const sendForApproval = () => {
    if (computed.openImpactedCount > 0) return void toast.info("Save the changes first, then send for approval.");
    start(async () => {
      const res = await submitLiaisonMilestonesForApproval(notSent.map((x) => x.id));
      if (!res.success) return void toast.error(res.error);
      toast.success(res.data.message);
      router.push("/liaison/milestones");
    });
  };

  return (
    <div className="space-y-4 pb-20 lg:pb-6">
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15.5px] font-semibold text-heading">
                {initial.project.name} · Linked Project Schedule
              </h2>
              {hasApproved && <AppBadge variant="info">Current: v{initial.currentVersionNo}</AppBadge>}
            </div>
            <p className="mt-0.5 text-[12.5px] text-muted">
              Edit Days, Owner, Reorder (▲▼), Add (+ After), or Remove. Closed milestones &amp; Done stages stay locked.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AppButton size="sm" variant="outline" onClick={resetAll} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>
              Reset
            </AppButton>
            {initial.canEdit && notSent.length > 0 && (
              <AppButton size="sm" variant="outline" isLoading={pending} onClick={sendForApproval} leftIcon={<Send className="h-3.5 w-3.5" />}>
                Send {notSent.length} for approval
              </AppButton>
            )}
            {initial.canEdit && (
              <AppButton size="sm" variant="primary" onClick={() => addMilestone(null)} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Add milestone
              </AppButton>
            )}
          </div>
        </div>

        {/* Color Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border bg-surface px-4 py-2 text-[11.5px] font-semibold text-muted sm:px-5">
          {COLOR_LEGEND.map((c) => (
            <span key={c.label} className="inline-flex items-center gap-1.5">
              <span className={`h-2.5 w-3.5 rounded-[3px] border border-l-4 ${c.bg} ${c.border}`} aria-hidden />
              {c.label}
            </span>
          ))}
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-sunken/30 px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold text-subtle">Project start:</span>
            <span className="rounded-md border border-border bg-surface px-2.5 py-1 text-[12.5px] font-semibold tabular-nums text-foreground">
              {fmtShortDate(initial.baseStartDate)}
            </span>
            {initial.canEdit && (
              <select
                aria-label="Change all open owners"
                defaultValue=""
                onChange={(e) => {
                  bulkAssignOwner(e.target.value);
                  e.target.value = "";
                }}
                className="h-9 rounded-md border border-border bg-surface px-2.5 text-[12.5px] text-foreground"
              >
                <option value="">Change open owners…</option>
                {initial.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    All open → {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <AppBadge variant={computed.openImpactedCount > 0 ? "warning" : "success"}>
            {computed.openImpactedCount} open impacted · {computed.closedCount} closed locked
          </AppBadge>
        </div>

        {/* Desktop Column Header */}
        <div className="hidden grid-cols-[96px_minmax(190px,1.25fr)_minmax(135px,0.85fr)_minmax(345px,1.55fr)_225px] gap-3 border-b border-border bg-sunken/70 px-4 py-2 text-[10.5px] font-bold uppercase tracking-wider text-muted lg:grid">
          <span>Order</span>
          <span>Milestone &amp; Link</span>
          <span>Owner</span>
          <span>Start Date · Days · Due Date</span>
          <span className="text-right">Actions</span>
        </div>

        {/* Responsive Card Grid */}
        <div className="space-y-2.5 bg-sunken/20 p-3 sm:p-4">
          {computed.chain.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted">No milestones in this project yet.</p>
          ) : (
            computed.chain.map((r, idx) => {
              const daysChanged = !r.closed && !r.added && !r.removed && r.days !== r.base_days;
              const delta = r.shift_days ?? 0;
              const shifted = !r.closed && !r.added && !r.removed && delta !== 0;
              const ownerChanged = !r.closed && !r.added && !r.removed && r.owner_id !== r.base_owner_id;
              const depIdx = r.dep_id ? computed.chain.findIndex((x) => x.id === r.dep_id) : -1;
              const canUp = initial.canEdit && !r.closed && idx > 0 && !computed.chain[idx - 1].closed;
              const canDn = initial.canEdit && !r.closed && idx < computed.chain.length - 1 && !computed.chain[idx + 1].closed;
              const isExp = expanded.has(r.id);
              const closedStages = r.stages.filter((s) => s.closed).length;
              const openStagesShifted = r.stages.filter((s) => !s.closed && (s.shifted || s.stretched)).length;

              const cardTone = r.closed
                ? "border-border border-l-subtle bg-sunken/70 text-subtle"
                : r.removed
                  ? "border-danger-border border-l-danger bg-danger-soft/60 opacity-80"
                  : r.added
                    ? "border-success/40 border-l-success bg-success/10"
                    : daysChanged || r.reordered
                      ? "border-primary/40 border-l-primary bg-primary/5"
                      : shifted
                        ? "border-warning-border border-l-warning bg-warning-soft/60"
                        : ownerChanged
                          ? "border-info-border border-l-info bg-info-soft/60"
                          : "border-border border-l-border bg-surface";

              return (
                <article
                  key={r.id}
                  className={`overflow-hidden rounded-xl border border-l-4 shadow-xs transition-shadow hover:shadow-sm ${cardTone}`}
                >
                  <div className="grid grid-cols-2 items-center gap-3 p-3 sm:p-3.5 lg:grid-cols-[96px_minmax(190px,1.25fr)_minmax(135px,0.85fr)_minmax(345px,1.55fr)_225px]">
                    {/* Order */}
                    <div className="col-span-2 flex items-center justify-between lg:col-span-1 lg:justify-start">
                      <div className="flex items-center gap-1">
                        <AppBadge variant={r.closed ? "neutral" : "info"}>#{idx + 1}</AppBadge>
                        {!r.closed && initial.canEdit && (
                          <>
                            <button
                              type="button"
                              disabled={!canUp}
                              onClick={() => moveItem(r.id, -1)}
                              aria-label="Move up"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-foreground hover:border-primary hover:text-primary disabled:opacity-35 lg:h-7 lg:w-7"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!canDn}
                              onClick={() => moveItem(r.id, 1)}
                              aria-label="Move down"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-foreground hover:border-primary hover:text-primary disabled:opacity-35 lg:h-7 lg:w-7"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Title & Meta */}
                    <div className="col-span-2 min-w-0 lg:col-span-1">
                      {r.added ? (
                        <input
                          type="text"
                          value={r.title}
                          onChange={(e) => updateTitle(r.id, e.target.value)}
                          className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13.5px] font-semibold text-heading"
                        />
                      ) : (
                        <Link
                          href={`/liaison/milestones/${r.id}/edit`}
                          className={`text-[13.5px] font-semibold text-heading hover:text-primary hover:underline ${r.removed ? "line-through" : ""}`}
                        >
                          {r.title}
                        </Link>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                        <span className="font-mono">{r.case_no}</span>
                        {r.parent_case_id && (
                          <AppBadge variant="neutral">↳ Sub-milestone</AppBadge>
                        )}
                        <AppBadge variant="neutral">
                          {depIdx >= 0 ? `↗ After #${depIdx + 1}` : "No parent"}
                        </AppBadge>
                        {r.closed && (
                          <AppBadge variant="neutral">
                            <Lock className="h-3 w-3" /> Closed
                          </AppBadge>
                        )}
                        {!r.closed && milestonePhase(r.approval_status) === "waiting" && <AppBadge variant="warning">Waiting for approval</AppBadge>}
                        {r.removed && <AppBadge variant="danger">Removed</AppBadge>}
                        {r.added && <AppBadge variant="success">+ New</AppBadge>}
                        {daysChanged && (
                          <AppBadge variant="info">
                            Edited {delta >= 0 ? "+" : ""}{delta}d
                          </AppBadge>
                        )}
                        {!daysChanged && shifted && (
                          <AppBadge variant="warning">
                            Cascaded {delta >= 0 ? "+" : ""}{delta}d
                          </AppBadge>
                        )}
                        {ownerChanged && !daysChanged && !shifted && (
                          <AppBadge variant="info">Owner changed</AppBadge>
                        )}
                      </div>
                    </div>

                    {/* Owner */}
                    <div>
                      <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-muted lg:hidden">
                        Owner
                      </span>
                      <select
                        disabled={!initial.canEdit || r.closed || r.removed}
                        value={r.owner_id || ""}
                        onChange={(e) => updateOwner(r.id, e.target.value)}
                        className={`h-10 w-full rounded-md border px-2 text-[13px] lg:h-9 ${
                          ownerChanged
                            ? "border-info-border bg-info-soft/50 font-semibold text-info-text"
                            : "border-border bg-surface text-foreground"
                        } disabled:bg-sunken disabled:text-muted`}
                      >
                        <option value="">Unassigned</option>
                        {initial.people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Editable Start Date · Days · Due Date */}
                    <div className="col-span-2 lg:col-span-1">
                      <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-muted lg:hidden">
                        Start Date · Days · Due Date
                      </span>
                      {r.removed ? (
                        <AppBadge variant="danger">Deleted on approval</AppBadge>
                      ) : (
                        (() => {
                          const pIds =
                            r.parent_case_ids && r.parent_case_ids.length
                              ? r.parent_case_ids
                              : r.parent_case_id
                                ? [r.parent_case_id]
                                : [];
                          const parentEnd = pIds.reduce<string | undefined>((maxEnd, pid) => {
                            const pe = computed.chain.find((p) => p.id === pid)?.end || undefined;
                            return pe && (!maxEnd || pe > maxEnd) ? pe : maxEnd;
                          }, undefined);
                          const beforeParent = Boolean(parentEnd && r.start && r.start < earliestStart(parentEnd, r.base_start));
                          return (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
                                <input
                                  type="date"
                                  aria-label={`Start date for ${r.case_no}`}
                                  disabled={!initial.canEdit || r.closed || r.removed}
                                  value={r.start || ""}
                                  onChange={(e) => updateStartDate(r.id, e.target.value)}
                                  className={`h-9 min-w-[126px] flex-1 rounded-md border px-2 text-[12px] font-medium tabular-nums ${
                                    beforeParent
                                      ? "border-danger bg-danger-soft text-danger-text"
                                      : r.manual_start && r.start !== r.base_start
                                        ? "border-primary bg-primary/10 text-primary"
                                        : "border-border bg-surface text-foreground"
                                  } disabled:bg-sunken disabled:text-muted`}
                                />
                                <input
                                  type="number"
                                  aria-label={`Days for ${r.case_no}`}
                                  min={0}
                                  max={2000}
                                  disabled={!initial.canEdit || r.closed || r.removed}
                                  value={r.days}
                                  onChange={(e) => updateDays(r.id, Number(e.target.value))}
                                  className={`h-9 w-[64px] shrink-0 rounded-md border px-1.5 text-center text-[12.5px] font-bold tabular-nums ${
                                    daysChanged
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "border-border bg-surface text-foreground"
                                  } disabled:bg-sunken disabled:text-muted`}
                                />
                                <input
                                  type="date"
                                  aria-label={`Due date for ${r.case_no}`}
                                  disabled={!initial.canEdit || r.closed || r.removed}
                                  min={r.start || undefined}
                                  value={r.end || ""}
                                  onChange={(e) => updateEndDate(r.id, r.start, e.target.value)}
                                  className={`h-9 min-w-[126px] flex-1 rounded-md border px-2 text-[12px] font-medium tabular-nums ${
                                    !r.added && r.end !== r.base_end
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "border-border bg-surface text-foreground"
                                  } disabled:bg-sunken disabled:text-muted`}
                                />
                              </div>
                              {beforeParent && parentEnd && (
                                <div className="text-[11px] font-medium text-danger-text tabular-nums">
                                  Must be on or after parent end ({fmtShortDate(parentEnd)})
                                </div>
                              )}
                              {!beforeParent && !r.added && (r.start !== r.base_start || r.end !== r.base_end) && (
                                <div className="text-[11px] text-muted tabular-nums">
                                  {isApproved(r) ? `v${initial.currentVersionNo}` : "Saved"}: {fmtShortDate(r.base_start)} → {fmtShortDate(r.base_end)}
                                </div>
                              )}
                            </div>
                          );
                        })()
                      )}
                    </div>

                    {/* Actions */}
                    <div className="col-span-2 flex flex-wrap items-center justify-end gap-1.5 lg:col-span-1">
                      {!r.added && (
                        <Link
                          href={`/liaison/milestones/${r.id}/edit?returnTo=${encodeURIComponent(`/liaison/projects/${initial.project.id}/schedule`)}`}
                          className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-2.5 text-[12px] font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                        >
                          Change in details
                        </Link>
                      )}
                      {r.closed ? (
                        <AppBadge variant="neutral">Locked</AppBadge>
                      ) : initial.canEdit ? (
                        <>
                          <AppButton size="sm" variant="outline" onClick={() => addMilestone(r.id)}>
                            + After
                          </AppButton>
                          {r.removed ? (
                            <AppButton size="sm" variant="secondary" onClick={() => undoRemove(r.id)}>
                              Undo
                            </AppButton>
                          ) : (
                            <AppButton
                              size="sm"
                              variant="outline"
                              onClick={() => setPendingRemove(r)}
                              leftIcon={<Trash2 className="h-3.5 w-3.5 text-danger-text" />}
                            >
                              Remove
                            </AppButton>
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>

                  {/* Stages Toggle Bar */}
                  {r.stages.length > 0 && (
                    <div className="border-t border-border/80 bg-surface/60">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[12px]">
                        <button
                          type="button"
                          onClick={() => toggleExpand(r.id)}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[12px] font-semibold text-foreground hover:bg-surface-hover"
                        >
                          {isExp ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          {r.stages.length} stage{r.stages.length === 1 ? "" : "s"}
                        </button>
                        <span className="text-[11.5px] text-muted">
                          {closedStages > 0 ? `${closedStages} done locked` : "All open"}
                          {openStagesShifted > 0 ? ` · ${openStagesShifted} open shifted` : ""}
                        </span>
                      </div>
                      {isExp && (
                        <div className="space-y-1.5 border-t border-border/60 bg-surface/80 p-2.5 sm:px-4">
                          {r.stages.map((s) => {
                            const bs = r.base_stages?.find((x) => x.id === s.id);
                            const stTone = s.closed
                              ? "border-l-subtle bg-sunken/70 text-subtle"
                              : s.stretched
                                ? "border-l-primary bg-primary/5"
                                : s.shifted
                                  ? "border-l-warning bg-warning-soft/60"
                                  : "border-l-border bg-surface";
                            return (
                              <div
                                key={s.id}
                                className={`grid grid-cols-1 items-center gap-1.5 rounded-lg border border-border border-l-4 px-3 py-2 text-[12px] sm:grid-cols-[1.4fr_110px_1.1fr_1.1fr_auto] ${stTone}`}
                              >
                                <span className="font-semibold text-heading">
                                  {s.seq}. {s.name}
                                </span>
                                <span>
                                  <AppBadge variant="neutral">{s.status}</AppBadge>
                                </span>
                                <span className="tabular-nums text-muted">
                                  {bs ? `v${initial.currentVersionNo}: ${fmtShortDate(bs.planned_start)} → ${fmtShortDate(bs.planned_end)}` : "New stage"}
                                </span>
                                <span className="font-semibold tabular-nums text-foreground">
                                  {fmtShortDate(s.planned_start)} → {fmtShortDate(s.planned_end)}
                                </span>
                                <span>
                                  {s.closed ? (
                                    <AppBadge variant="neutral">Done (Locked)</AppBadge>
                                  ) : s.stretched ? (
                                    <AppBadge variant="info">Extended</AppBadge>
                                  ) : s.shifted ? (
                                    <AppBadge variant="warning">
                                      {bs?.planned_end && s.planned_end
                                        ? `${diffIsoDays(bs.planned_end, s.planned_end) >= 0 ? "+" : ""}${diffIsoDays(bs.planned_end, s.planned_end)}d`
                                        : "Shifted"}
                                    </AppBadge>
                                  ) : (
                                    <AppBadge variant="neutral">Same</AppBadge>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        {/* Footer Submit Bar */}
        {initial.canEdit && (
          <div className="flex flex-col gap-3 border-t border-border bg-warning-soft/60 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
            <div className="text-[12.5px] font-semibold text-warning-text">
              {computed.openImpactedCount > 0
                ? `${computed.openImpactedCount} open milestone${computed.openImpactedCount === 1 ? "" : "s"} & ${computed.openStagesShifted} open stage${computed.openStagesShifted === 1 ? "" : "s"} impacted (max ${computed.maxShiftDays >= 0 ? "+" : ""}${computed.maxShiftDays}d)`
                : "No open schedule changes yet."}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-label="Reason for the change"
                title={reason}
                placeholder="Reason for the change"
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-[13px] sm:h-9 sm:w-96"
              />
              <AppButton
                variant="primary"
                isLoading={pending}
                disabled={computed.openImpactedCount === 0}
                onClick={submitBatch}
                leftIcon={<Send className="h-3.5 w-3.5" />}
              >
                {needsVersion ? `Send revision for approval (v${nextVer})` : "Save changes"}
              </AppButton>
            </div>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      <Dialog open={Boolean(pendingRemove)} onOpenChange={(o) => !o && setPendingRemove(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-danger-text">Confirm remove milestone</DialogTitle>
          </DialogHeader>
          {pendingRemove && (
            <div className="space-y-3 py-1 text-[13px]">
              <p>
                Remove <strong>{pendingRemove.case_no} · {pendingRemove.title}</strong> and its linked records?
              </p>
              <div className="grid grid-cols-3 gap-2 rounded-lg border border-danger-border bg-danger-soft/40 p-3 text-center">
                <div>
                  <div className="text-[18px] font-bold text-danger-text">1</div>
                  <div className="text-[11px] text-muted">Milestone</div>
                </div>
                <div>
                  <div className="text-[18px] font-bold text-danger-text">{pendingRemove.stages.length}</div>
                  <div className="text-[11px] text-muted">Stages</div>
                </div>
                <div>
                  <div className="text-[18px] font-bold text-danger-text">{pendingRemove.activity_count}</div>
                  <div className="text-[11px] text-muted">Activities</div>
                </div>
              </div>
              <p className="text-[12px] text-muted">
                On approval of this batch, this milestone and its linked stages &amp; daily activities are moved to the Recycle Bin, and downstream open milestones re-link automatically.
              </p>
            </div>
          )}
          <DialogFooter className="gap-2">
            <AppButton variant="outline" onClick={() => setPendingRemove(null)}>
              Cancel
            </AppButton>
            <AppButton variant="destructive" onClick={confirmRemove}>
              Yes, remove
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
