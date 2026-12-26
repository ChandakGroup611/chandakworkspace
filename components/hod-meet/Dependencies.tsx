"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, HodStatus, fieldClass, fmtDate } from "@/components/hod-meet/bits";
import { addHodDependency, removeHodDependency, setHodDependency, type HodDepTask } from "@/lib/actions/hod-meet";
import { DEP_TYPES, depLabel, isDone } from "@/lib/hod-meet/constants";

function Row({ t, onRemove, onType, pending }: { t: HodDepTask; onRemove?: () => void; onType?: (type: string, lag: number) => void; pending: boolean }) {
  return (
    <li className="flex items-start gap-2 py-1.5 text-[13.5px]">
      <span className="min-w-0 flex-1">
        <Link href={`/hod-meet/tasks/${t.id}`} className="font-medium hover:underline">{t.code} {t.title}</Link>
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-muted">
          <HodStatus status={t.status} />
          {t.due_date && <span>Due {fmtDate(t.due_date)}</span>}
          {t.owner_name && <span>{t.owner_name}</span>}
          {t.dep_type && !onType && <span>{depLabel(t.dep_type, t.lag_days)}</span>}
        </span>
        {onType && t.dep_type && (
          <span className="mt-1 flex flex-wrap items-center gap-2">
            <select value={t.dep_type} disabled={pending} onChange={(e) => onType(e.target.value, t.lag_days || 0)} aria-label={`Link type to ${t.code}`} className="h-8 rounded-md border border-border bg-surface px-2 text-[12.5px]">
              {DEP_TYPES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
            <label className="inline-flex items-center gap-1 text-[12px] text-muted">
              Lag
              <input type="number" min={-365} max={365} defaultValue={t.lag_days || 0} disabled={pending} onBlur={(e) => Number(e.target.value) !== (t.lag_days || 0) && onType(t.dep_type!, Number(e.target.value))} className="h-8 w-16 rounded-md border border-border bg-surface px-2 text-[12.5px]" />
              days
            </label>
          </span>
        )}
      </span>
      {onRemove && (
        <button type="button" aria-label={`Remove the link to ${t.code}`} disabled={pending} onClick={onRemove} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:text-danger-text">
          <X className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

/** Tasks this one waits for, and tasks waiting for this one. */
export function DependenciesCard({ taskId, waitsFor, blocks, options, canEdit }: { taskId: string; waitsFor: HodDepTask[]; blocks: HodDepTask[]; options: HodDepTask[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pick, setPick] = useState("");
  const [type, setType] = useState("FS");
  const [lag, setLag] = useState(0);
  const open = waitsFor.filter((w) => !isDone(w.status));
  const run = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.success) return showActionError(r.error || "Couldn't save.");
      setPick("");
      router.refresh();
    });
  return (
    <Card title="Depends on">
      {open.length > 0 && (
        <p className="mb-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
          Waiting for {open.length} task{open.length === 1 ? "" : "s"} to finish.
        </p>
      )}
      {waitsFor.length === 0 ? <p className="text-[13px] text-muted">This task doesn&apos;t wait for any other task.</p> : (
        <ul className="divide-y divide-border">{waitsFor.map((w) => <Row key={w.id} t={w} pending={pending} onRemove={canEdit ? () => run(() => removeHodDependency(taskId, w.id)) : undefined} onType={canEdit ? (ty, lg) => run(() => setHodDependency(taskId, w.id, ty, lg)) : undefined} />)}</ul>
      )}
      {canEdit && options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Task this one waits for" className={`${fieldClass} min-w-0 flex-1 basis-full sm:basis-auto`}>
            <option value="">Waits for…</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.code} {o.title.slice(0, 70)}</option>)}
          </select>
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Link type" className="h-10 rounded-md border border-border bg-surface px-2 text-[13px] sm:h-9">
            {DEP_TYPES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          <label className="inline-flex items-center gap-1 text-[12.5px] text-muted">
            Lag <input type="number" min={-365} max={365} value={lag} onChange={(e) => setLag(Number(e.target.value))} className="h-10 w-16 rounded-md border border-border bg-surface px-2 text-[13px] sm:h-9" /> days
          </label>
          <button type="button" disabled={!pick || pending} onClick={() => run(() => addHodDependency(taskId, pick, type, lag))} className="inline-flex h-10 shrink-0 items-center rounded-md border border-border px-3 text-[13.5px] disabled:opacity-50 sm:h-9">Add</button>
        </div>
      )}
      {blocks.length > 0 && (
        <div className="mt-3 border-t border-border pt-2">
          <p className="text-[12.5px] text-muted">Waiting for this task</p>
          <ul className="divide-y divide-border">{blocks.map((b) => <Row key={b.id} t={b} pending={pending} />)}</ul>
        </div>
      )}
    </Card>
  );
}
