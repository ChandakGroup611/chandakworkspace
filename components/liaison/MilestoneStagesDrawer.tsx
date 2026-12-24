"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Activity,
  CheckSquare,
  ChevronRight,
  GripVertical,
  Layers,
  Loader2,
  Pencil,
  Plus,
  PlusCircle,
  Trash2,
  X,
} from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import type { DrawerStageRow } from "@/lib/actions/liaison";
import type { ScheduledPackStage } from "@/lib/liaison/project-pack";
import { fmtDate, StatusBadge } from "./bits";

export function StageCountPill({
  count,
  onClick,
  allowAddWhenEmpty = false,
}: {
  count: number;
  onClick: () => void;
  allowAddWhenEmpty?: boolean;
}) {
  if (count <= 0 && !allowAddWhenEmpty) {
    return (
      <span className="inline-flex h-7 items-center rounded-full border border-border bg-sunken px-2.5 text-[12px] font-medium text-muted whitespace-nowrap">
        0 stages
      </span>
    );
  }
  const empty = count <= 0;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={
        empty
          ? "inline-flex h-7 items-center gap-1 rounded-full border border-border-strong bg-sunken px-2.5 text-[12px] font-semibold text-subtle transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary whitespace-nowrap cursor-pointer"
          : "inline-flex h-7 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 text-[12px] font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground whitespace-nowrap cursor-pointer"
      }
    >
      {empty ? <Plus className="h-3.5 w-3.5" aria-hidden /> : <Layers className="h-3.5 w-3.5" aria-hidden />}
      <span>{empty ? "0 · Add stage" : `${count} stage${count === 1 ? "" : "s"}`}</span>
      {!empty && <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
    </button>
  );
}

/** Overlapping right-side drawer for viewing live/saved milestone stages. */
export function LiveStagesDrawer({
  open,
  onClose,
  loading,
  error,
  caseId,
  projectId,
  caseNo,
  title,
  stages,
}: {
  open: boolean;
  onClose: () => void;
  loading: boolean;
  error: string | null;
  caseId: string | null;
  projectId?: string | null;
  caseNo: string;
  title: string;
  stages: DrawerStageRow[];
}) {
  if (!open) return null;
  const totalDays = stages.reduce((acc, s) => acc + (s.duration_days || 1), 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} stages`}
    >
      <div
        className="flex h-full w-full max-w-[540px] flex-col border-l border-border bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border bg-sunken px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
              {caseNo || "Milestone"}
            </p>
            <h2 className="truncate text-[16px] font-bold text-heading">{title}</h2>
            <p className="mt-0.5 text-[12px] text-muted">
              {loading ? "Loading stages…" : `${stages.length} stage${stages.length === 1 ? "" : "s"} · ${totalDays}d total span`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stages drawer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Loading stages…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger-text">
              {error}
            </div>
          ) : stages.length === 0 ? (
            <div className="rounded-xl border border-border bg-sunken px-4 py-8 text-center text-[13px] text-muted">
              No stages on this milestone yet.
            </div>
          ) : (
            <ol className="space-y-2.5">
              {stages.map((s) => (
                <li
                  key={s.id}
                  className="rounded-xl border border-border bg-surface p-3.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-primary/10 px-2 text-[11px] font-bold text-primary tabular-nums">
                        #{s.seq}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-heading">{s.name}</p>
                        <p className="mt-0.5 text-[12px] text-muted tabular-nums">
                          {s.responsible_party || "Internal"} · {s.duration_days}d
                          {s.planned_start && s.planned_end
                            ? ` · ${fmtDate(s.planned_start)} → ${fmtDate(s.planned_end)}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={s.status} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                    <span className="text-[12px] text-muted">
                      Owner: <strong className="font-semibold text-foreground">{s.owner_name || "Unassigned"}</strong>
                    </span>
                    {caseId && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/liaison/tasks/new?${projectId ? `project=${encodeURIComponent(projectId)}&` : ""}case=${encodeURIComponent(caseId)}&stage=${encodeURIComponent(s.id)}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11.5px] font-semibold text-foreground hover:bg-primary/5 hover:text-primary"
                        >
                          <CheckSquare className="h-3.5 w-3.5" aria-hidden />
                          Task{s.open_tasks > 0 ? ` (${s.open_tasks})` : ""}
                        </Link>
                        <Link
                          href={`/liaison/daily-tracker?${projectId ? `projectId=${encodeURIComponent(projectId)}&` : ""}q=${encodeURIComponent(caseNo)}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11.5px] font-semibold text-foreground hover:bg-success-soft hover:text-success-text"
                        >
                          <Activity className="h-3.5 w-3.5" aria-hidden />
                          Activity
                        </Link>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-sunken px-5 py-3">
          {caseId ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/liaison/tasks/new?${projectId ? `project=${encodeURIComponent(projectId)}&` : ""}case=${encodeURIComponent(caseId)}`}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-[12px] font-semibold text-foreground hover:bg-primary/5 hover:text-primary"
              >
                <CheckSquare className="h-3.5 w-3.5" aria-hidden />
                Milestone task
              </Link>
              <Link
                href={`/liaison/daily-tracker?${projectId ? `projectId=${encodeURIComponent(projectId)}&` : ""}q=${encodeURIComponent(caseNo)}`}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-[12px] font-semibold text-foreground hover:bg-success-soft hover:text-success-text"
              >
                <Activity className="h-3.5 w-3.5" aria-hidden />
                Milestone activity
              </Link>
              <Link
                href={`/liaison/cases/${caseId}`}
                className="text-[12.5px] font-semibold text-primary hover:underline"
              >
                Open full ›
              </Link>
            </div>
          ) : (
            <span />
          )}
          <AppButton size="sm" variant="secondary" onClick={onClose}>
            Close
          </AppButton>
        </div>
      </div>
    </div>
  );
}

/** Overlapping right-side drawer for editing draft template stages BEFORE saving. */
export function DraftStagesDrawer({
  open,
  onClose,
  milestoneTitle,
  plannedStart,
  plannedEnd,
  effectiveDays,
  stages,
  people,
  onMove,
  onUpdate,
  onAddAfter,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  milestoneTitle: string;
  plannedStart: string;
  plannedEnd: string;
  effectiveDays: number;
  stages: ScheduledPackStage[];
  people: { id: string; name: string }[];
  onMove: (from: number, to: number) => void;
  onUpdate: (idx: number, patch: Partial<ScheduledPackStage>) => void;
  onAddAfter: (idx: number) => void;
  onDelete: (idx: number) => void;
}) {
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${milestoneTitle} stages`}
    >
      <div
        className="flex h-full w-full max-w-[560px] flex-col border-l border-border bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border bg-sunken px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-bold text-heading">{milestoneTitle}</h2>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {stages.length} stage{stages.length === 1 ? "" : "s"} · {fmtDate(plannedStart)} → {fmtDate(plannedEnd)} ({effectiveDays}d)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stages drawer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/[0.03] px-5 py-2.5 text-[12px]">
          <span className="text-muted">Reorder, edit, add below or delete stages</span>
          <AppButton
            size="sm"
            variant="secondary"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => onAddAfter(stages.length - 1)}
          >
            Add stage
          </AppButton>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {stages.length === 0 ? (
            <div className="rounded-xl border border-border bg-sunken px-4 py-8 text-center text-[13px] text-muted">
              <p className="font-semibold text-foreground">No stages on this milestone.</p>
              <p className="mt-1 text-[12px]">Standalone milestone ({effectiveDays}d). Click Add stage above to break it into stages.</p>
            </div>
          ) : (
            <ol className="space-y-2.5">
              {stages.map((s, i) => {
                const isEditing = editingIdx === i;
                return (
                  <li
                    key={s.key}
                    draggable={!isEditing}
                    onDragStart={() => setDragIdx(i)}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragIdx !== null && dragIdx !== i) setOverIdx(i);
                    }}
                    onDragLeave={() => setOverIdx(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOverIdx(null);
                      if (dragIdx !== null && dragIdx !== i) onMove(dragIdx, i);
                      setDragIdx(null);
                    }}
                    className={`rounded-xl border bg-surface p-3.5 transition-all ${
                      dragIdx === i
                        ? "opacity-50 border-primary"
                        : overIdx === i
                          ? "border-primary shadow-sm"
                          : "border-border"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-1.5 min-w-0">
                        <span className="mt-0.5 cursor-grab text-muted hover:text-foreground" title="Drag to reorder">
                          <GripVertical className="h-4 w-4" aria-hidden />
                        </span>
                        <select
                          value={i}
                          aria-label={`Stage ${i + 1} position`}
                          onChange={(e) => onMove(i, Number(e.target.value))}
                          className="h-7 rounded-md border border-primary/25 bg-primary/10 px-1.5 text-[12px] font-bold text-primary"
                        >
                          {stages.map((_, n) => (
                            <option key={n} value={n}>
                              #{n + 1}
                            </option>
                          ))}
                        </select>
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-heading">{s.name}</p>
                          <p className="text-[12px] text-muted tabular-nums">
                            {s.responsible_party || "Internal"} · {s.duration_days}d · {fmtDate(s.planned_start)} → {fmtDate(s.planned_end)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingIdx(isEditing ? null : i)}
                          aria-label={`Edit stage ${i + 1}`}
                          title="Edit stage"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-primary/5 hover:text-primary cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onAddAfter(i);
                            setEditingIdx(i + 1);
                          }}
                          aria-label={`Add stage after ${i + 1}`}
                          title="Add stage below"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-primary/5 hover:text-primary cursor-pointer"
                        >
                          <PlusCircle className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(i)}
                          aria-label={`Delete stage ${i + 1}`}
                          title="Delete stage"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-danger-soft hover:text-danger-text cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="mt-3 grid grid-cols-1 gap-2 border-t border-border pt-3 sm:grid-cols-[1.6fr_1fr_72px]">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-muted">Stage name</label>
                          <input
                            type="text"
                            value={s.name}
                            onChange={(e) => onUpdate(i, { name: e.target.value })}
                            className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[12.5px]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-muted">Authority / party</label>
                          <input
                            type="text"
                            value={s.responsible_party}
                            onChange={(e) => onUpdate(i, { responsible_party: e.target.value })}
                            className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[12.5px]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-muted">Days</label>
                          <input
                            type="number"
                            min={1}
                            value={s.duration_days}
                            onChange={(e) => onUpdate(i, { duration_days: Math.max(1, Number(e.target.value) || 1) })}
                            className="h-8 w-full rounded-md border border-border bg-surface px-2 text-center text-[12.5px] tabular-nums"
                          />
                        </div>
                      </div>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                      <select
                        value={s.owner_id || ""}
                        aria-label={`Owner for stage ${i + 1}`}
                        onChange={(e) => onUpdate(i, { owner_id: e.target.value || null })}
                        className="h-8 rounded-md border border-border bg-surface px-2 text-[12px]"
                      >
                        <option value="">Default owner</option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <span className="text-[11.5px] text-muted">Dates update automatically</span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-sunken px-5 py-3">
          <span className="text-[12px] text-muted">
            Milestone span: <strong className="font-semibold text-foreground">{effectiveDays} days</strong>
          </span>
          <AppButton size="sm" variant="primary" onClick={onClose}>
            Done
          </AppButton>
        </div>
      </div>
    </div>
  );
}
