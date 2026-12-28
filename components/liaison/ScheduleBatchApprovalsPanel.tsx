"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Lock, RotateCcw, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { todayIST } from "@/lib/utils/date-utils";
import { decideScheduleBatchRequest } from "@/lib/actions/liaison-schedule-batch";
import {
  computeCascadeChain,
  computeWorkingStats,
  diffIsoDays,
  fmtShortDate,
  type BatchMilestoneItem,
  type BatchStageItem,
  type PendingScheduleBatchRow,
} from "@/lib/liaison/schedule-batch";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function buildMonthTicks(minD: string, maxD: string, holidays: string[], today: string) {
  const out: { start: string; end: string; days: number; label: string; year: string; hols: string[]; isToday: boolean }[] = [];
  let y = Number(minD.slice(0, 4));
  let m = Number(minD.slice(5, 7)) - 1;
  for (let i = 0; i < 60; i++) {
    const start = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    if (start > maxD) break;
    const end = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
    const days = diffIsoDays(start, end) + 1;
    out.push({
      start,
      end,
      days,
      label: MONTHS[m] || "",
      year: String(y).slice(2),
      hols: holidays.filter((h) => h >= start && h <= end),
      isToday: today >= start && today <= end,
    });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return out;
}

function BatchCard({ req }: { req: PendingScheduleBatchRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const p = req.payload;
  const targetVer = p.target_version_no || (p.base_version_no || 1) + 1;
  const [apDays, setApDays] = useState<number>(p.trigger_requested_days || 1);
  const [remark, setRemark] = useState("");
  const [showCompare, setShowCompare] = useState(true);
  const [showHol, setShowHol] = useState(true);
  const [showStages, setShowStages] = useState(false);
  const [fromVer, setFromVer] = useState<number>(p.base_version_no || 1);
  const [toVer, setToVer] = useState<number>(targetVer);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const today = todayIST();

  const live = useMemo(
    () =>
      computeCascadeChain(p.items || [], p.base_start_date || today, {
        caseId: p.trigger_case_id,
        days: Math.max(1, apDays),
      }),
    [p.items, p.base_start_date, p.trigger_case_id, apDays, today]
  );

  const fromMap = useMemo(() => {
    const out = new Map<string, { start: string | null; end: string | null; stages: BatchStageItem[] }>();
    if (fromVer === targetVer) {
      for (const it of live.chain) out.set(it.id, { start: it.start, end: it.end, stages: it.stages });
      return out;
    }
    const snap = req.version_map[fromVer];
    if (snap) {
      for (const it of live.chain) {
        const s = snap[it.id];
        out.set(it.id, s || { start: it.base_start, end: it.base_end, stages: it.base_stages || it.stages });
      }
      return out;
    }
    for (const it of p.base_items || p.items || []) {
      out.set(it.id, { start: it.base_start, end: it.base_end, stages: it.base_stages || it.stages });
    }
    return out;
  }, [fromVer, targetVer, live.chain, req.version_map, p.base_items, p.items]);

  const toMap = useMemo(() => {
    const out = new Map<string, { start: string | null; end: string | null; stages: BatchStageItem[] }>();
    if (toVer === targetVer) {
      for (const it of live.chain) out.set(it.id, { start: it.start, end: it.end, stages: it.stages });
      return out;
    }
    const snap = req.version_map[toVer];
    if (snap) {
      for (const it of live.chain) {
        const s = snap[it.id];
        out.set(it.id, s || { start: it.base_start, end: it.base_end, stages: it.base_stages || it.stages });
      }
      return out;
    }
    for (const it of p.base_items || p.items || []) {
      out.set(it.id, { start: it.base_start, end: it.base_end, stages: it.base_stages || it.stages });
    }
    return out;
  }, [toVer, targetVer, live.chain, req.version_map, p.base_items, p.items]);

  const { minD, maxD, span, ticks, holsInWindow } = useMemo(() => {
    const allDates = [
      ...Array.from(fromMap.values()).flatMap((x) => [x.start, x.end]),
      ...Array.from(toMap.values()).flatMap((x) => [x.start, x.end]),
    ]
      .filter((x): x is string => Boolean(x))
      .sort();
    const rawMin = allDates[0] || today;
    const rawMax = allDates[allDates.length - 1] || today;
    const tks = buildMonthTicks(rawMin, rawMax, req.calendar.holidays || [], today);
    const mn = tks[0]?.start || rawMin;
    const mx = tks[tks.length - 1]?.end || rawMax;
    const sp = Math.max(1, diffIsoDays(mn, mx));
    const hCnt = (req.calendar.holidays || []).filter((h) => h >= mn && h <= mx).length;
    return { minD: mn, maxD: mx, span: sp, ticks: tks, holsInWindow: hCnt };
  }, [fromMap, toMap, req.calendar.holidays, today]);

  const pct = (d: string) => Math.max(0, Math.min(100, (diffIsoDays(minD, d) / span) * 100));

  const holSet = useMemo(() => new Set(req.calendar.holidays || []), [req.calendar.holidays]);
  const offSet = useMemo(() => new Set(req.calendar.weekly_off || [0]), [req.calendar.weekly_off]);
  const collisions = useMemo(
    () =>
      live.chain.filter((r) => {
        if (r.closed || r.removed || !r.end) return false;
        const dow = new Date(`${r.end}T00:00:00Z`).getUTCDay();
        return holSet.has(r.end) || offSet.has(dow);
      }),
    [live.chain, holSet, offSet]
  );

  const mgrMaxDays = req.manager_extend_max_days ?? 10;
  const isAdjusted = apDays !== p.trigger_requested_days;
  // Same rule as the server: more days than L1 may approve alone also need L2.
  const escalates = isAdjusted && live.maxShiftDays > mgrMaxDays && !req.steps.some((st) => st.approver_type === "LIAISON_MANAGEMENT");

  const toggleExp = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const act = (decision: "Approved" | "SendBack" | "Rejected") => {
    const clean = remark.trim();
    if ((decision !== "Approved" || isAdjusted) && !clean) {
      toast.error(
        decision === "Approved"
          ? "Add an approver remark when adjusting requested days."
          : "Enter a reason before sending back or rejecting."
      );
      return;
    }
    start(async () => {
      const res = await decideScheduleBatchRequest(req.id, decision, clean || undefined, apDays);
      if (!res.success) return void toast.error(res.error);
      toast.success(
        decision === "Approved"
          ? `Approved batch ${req.request_no} — stamped v${res.data.targetVersionNo || targetVer}.`
          : decision === "SendBack"
            ? "Batch sent back for edits."
            : "Batch rejected."
      );
      router.refresh();
    });
  };

  const allVersionOptions = Array.from(new Set([...req.available_versions, targetVer])).sort((a, b) => a - b);
  const openQueue: BatchMilestoneItem[] = live.chain.filter((r) => !r.closed);

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] font-bold text-primary">{req.request_no}</span>
            <h3 className="text-[15px] font-semibold text-heading">{req.title}</h3>
            <AppBadge variant="warning">Pending L{req.current_step_seq}</AppBadge>
          </div>
          <p className="mt-0.5 text-[12px] text-muted">
            Requested by <strong className="text-foreground">{req.requester_name}</strong>
            {req.reason ? ` · "${req.reason}"` : ""}
          </p>
        </div>
        <AppButton size="sm" variant="outline" onClick={() => setShowCompare((v) => !v)}>
          {showCompare ? "▾ Hide Live Compare" : "▸ Show Live Compare"}
        </AppButton>
      </div>

      {/* Multi-step Trail */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-surface px-4 py-2 text-[11.5px] sm:px-5">
        <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 font-semibold text-success-text">
          ✓ 1. Requested ({req.requester_name})
        </span>
        {req.steps.map((st) => (
          <React.Fragment key={st.id}>
            <span className="text-muted">→</span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${
                st.decision === "Approved"
                  ? "border-success/40 bg-success/10 text-success-text"
                  : st.decision === "Pending"
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-sunken text-muted"
              }`}
            >
              {st.step_label}
              {st.approver_name ? ` (${st.approver_name})` : ""}
            </span>
          </React.Fragment>
        ))}
        {escalates && (
          <>
            <span className="text-muted">→</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-danger-border bg-danger-soft px-2.5 py-0.5 font-semibold text-danger-text">
              ↑ Goes to L2 next (+{live.maxShiftDays}d &gt; {mgrMaxDays}d)
            </span>
          </>
        )}
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-2 border-b border-border bg-sunken/30 px-4 py-2.5 sm:grid-cols-3 lg:grid-cols-6 sm:px-5">
        <div className="rounded-lg border border-border bg-surface px-3 py-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">Compare</div>
          <div className="text-[14.5px] font-extrabold tabular-nums text-primary">
            v{fromVer} → v{toVer}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">Open Impacted</div>
          <div className="text-[14.5px] font-extrabold tabular-nums text-heading">{live.openImpactedCount}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">Max Shift</div>
          <div className={`text-[14.5px] font-extrabold tabular-nums ${live.maxShiftDays > mgrMaxDays ? "text-danger-text" : live.maxShiftDays > 0 ? "text-warning-text" : "text-success-text"}`}>
            {live.maxShiftDays > 0 ? `+${live.maxShiftDays}d` : "0d"}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">Closed Locked</div>
          <div className="text-[14.5px] font-extrabold tabular-nums text-subtle">{live.closedCount}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">Holidays</div>
          <div className="text-[14.5px] font-extrabold tabular-nums text-warning-text">{holsInWindow}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">Routing</div>
          <div className={`text-[13px] font-extrabold ${escalates || req.total_steps > 1 ? "text-danger-text" : "text-success-text"}`}>
            {escalates || req.total_steps > 1 ? `L${req.current_step_seq} → L${Math.max(2, req.total_steps)}` : `L${req.current_step_seq} Final`}
          </div>
        </div>
      </div>

      {/* Holiday Collision Banner */}
      {showHol && collisions.length > 0 && (
        <div className="mx-4 mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-[12px] font-medium text-warning-text sm:mx-5">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Calendar alert:{" "}
            {collisions
              .map((c) => {
                const nm = c.end ? req.calendar.holiday_names[c.end] : "";
                return `${c.case_no} ends on ${nm ? `${nm} (${fmtShortDate(c.end)})` : `weekly off (${fmtShortDate(c.end)})`}`;
              })
              .join(" · ")}
          </span>
          <AppBadge variant="warning">Holiday check</AppBadge>
        </div>
      )}

      {/* Approver Flexible Days Bar */}
      {req.can_act && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <strong className="text-primary">
              Trigger: {p.trigger_case_no} · {p.trigger_case_title}
            </strong>
            <AppBadge variant="warning">Req: {p.trigger_requested_days}d</AppBadge>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="text-[12px] font-semibold text-primary">Approved days:</label>
            <input
              type="number"
              min={1}
              max={2000}
              value={apDays}
              onChange={(e) => setApDays(Math.max(1, Number(e.target.value) || 1))}
              className="h-9 w-[72px] rounded-md border border-primary bg-primary/10 px-2 text-center text-[13px] font-bold tabular-nums text-primary"
            />
            <AppButton size="sm" variant="outline" onClick={() => setApDays((d) => Math.max(1, d - 5))}>
              -5d
            </AppButton>
            <AppButton size="sm" variant="outline" onClick={() => setApDays(p.trigger_requested_days)}>
              Req
            </AppButton>
            <AppButton size="sm" variant="outline" onClick={() => setApDays((d) => d + 5)}>
              +5d
            </AppButton>
            <AppBadge variant={isAdjusted ? (apDays < p.trigger_requested_days ? "warning" : "info") : "success"}>
              {isAdjusted
                ? apDays < p.trigger_requested_days
                  ? `Reduced (${apDays}d)`
                  : `Increased (${apDays}d)`
                : "Matches req"}
            </AppBadge>
          </div>
        </div>
      )}

      {/* Any-vs-Any Calendar Version Compare */}
      {showCompare && (
        <div className="border-b border-border bg-sunken/20 px-4 py-3 sm:px-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="text-primary">Calendar Version Compare:</strong>
              <select
                aria-label="Compare from version"
                value={fromVer}
                onChange={(e) => setFromVer(Number(e.target.value))}
                className="h-8 rounded-md border border-border bg-surface px-2 text-[12px]"
              >
                {allVersionOptions.map((v) => (
                  <option key={v} value={v}>
                    v{v}{v === 1 ? " Baseline" : v === targetVer ? " Proposed" : ""}
                  </option>
                ))}
              </select>
              <span className="font-semibold text-muted">vs</span>
              <select
                aria-label="Compare to version"
                value={toVer}
                onChange={(e) => setToVer(Number(e.target.value))}
                className="h-8 rounded-md border border-border bg-surface px-2 text-[12px]"
              >
                {allVersionOptions.map((v) => (
                  <option key={v} value={v}>
                    v{v}{v === 1 ? " Baseline" : v === targetVer ? " Proposed" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11.5px] font-medium text-muted">
              <label className="inline-flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={showHol} onChange={(e) => setShowHol(e.target.checked)} />
                Holidays &amp; Sundays
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={showStages} onChange={(e) => setShowStages(e.target.checked)} />
                Show stages
              </label>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="min-w-[680px] space-y-1.5">
              {/* Calendar Axis */}
              <div className="grid grid-cols-[230px_1fr_110px] items-center gap-2 rounded-lg border border-border bg-sunken px-3 py-1 text-[10.5px] font-bold text-muted">
                <span>Milestone (Cal / Work)</span>
                <div className="flex h-7 overflow-hidden rounded border border-border bg-surface">
                  {ticks.map((tk) => (
                    <div
                      key={`${tk.start}-${tk.end}`}
                      style={{ width: `${(tk.days / span) * 100}%` }}
                      title={`${tk.label} 20${tk.year}${tk.hols.length ? ` · Holidays: ${tk.hols.map((h) => req.calendar.holiday_names[h] || h).join(", ")}` : ""}`}
                      className={`flex flex-col items-center justify-center overflow-hidden border-r border-border text-[9.5px] leading-tight last:border-r-0 ${
                        showHol && tk.hols.length
                          ? "bg-warning-soft font-bold text-warning-text"
                          : tk.isToday
                            ? "bg-primary/10 font-bold text-primary"
                            : ""
                      }`}
                    >
                      <span>{tk.label}</span>
                      <span className="text-[8px] opacity-80">{tk.year}</span>
                    </div>
                  ))}
                </div>
                <span className="text-right">Shift</span>
              </div>

              {/* Rows */}
              {live.chain.map((r) => {
                const f = fromMap.get(r.id);
                const t = toMap.get(r.id) || { start: r.start, end: r.end, stages: r.stages };
                const ws = computeWorkingStats(t.start, t.end, req.calendar);
                const dE = f?.end && t.end ? diffIsoDays(f.end, t.end) : r.days;
                const isTrig = r.id === p.trigger_case_id;
                const holBands = showHol
                  ? (req.calendar.holidays || [])
                      .filter((h) => h >= minD && h <= maxD)
                      .map((h) => (
                        <span
                          key={h}
                          style={{ left: `${pct(h)}%` }}
                          title={`Holiday: ${fmtShortDate(h)} ${req.calendar.holiday_names[h] || ""}`}
                          className="pointer-events-none absolute inset-y-0 z-10 w-1 border-l border-warning bg-warning/25"
                        />
                      ))
                  : null;
                const todayLine =
                  today >= minD && today <= maxD ? (
                    <span
                      style={{ left: `${pct(today)}%` }}
                      title={`Today: ${fmtShortDate(today)}`}
                      className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-primary/70"
                    />
                  ) : null;

                return (
                  <React.Fragment key={r.id}>
                    <div
                      className={`grid grid-cols-[230px_1fr_110px] items-center gap-2 rounded-lg border border-l-4 px-3 py-2 ${
                        r.closed
                          ? "border-border border-l-subtle bg-sunken/70"
                          : r.removed
                            ? "border-danger-border border-l-danger bg-danger-soft/60"
                            : r.added
                              ? "border-success/40 border-l-success bg-success/10"
                              : isTrig
                                ? "border-primary/40 border-l-primary bg-primary/5"
                                : dE !== 0
                                  ? "border-warning-border border-l-warning bg-warning-soft/60"
                                  : "border-border border-l-border bg-surface"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-semibold text-heading">
                          {r.case_no} · {r.title}
                        </div>
                        <div className="text-[10.5px] text-muted tabular-nums">
                          {ws.cal}d cal · {ws.work}d work
                          {ws.hols > 0 ? ` · ${ws.hols} hol` : ""}
                        </div>
                      </div>
                      <div className="relative h-8 overflow-hidden rounded border border-border bg-surface">
                        {holBands}
                        {todayLine}
                        {r.closed && t.start && t.end && (
                          <div
                            className="absolute top-2.5 z-20 h-2.5 rounded bg-subtle"
                            style={{ left: `${pct(t.start)}%`, width: `${Math.max(2, pct(t.end) - pct(t.start))}%` }}
                          />
                        )}
                        {!r.closed && !r.removed && f?.start && f?.end && (
                          <div
                            className="absolute top-1 z-20 h-2 rounded bg-muted/60"
                            style={{ left: `${pct(f.start)}%`, width: `${Math.max(2, pct(f.end) - pct(f.start))}%` }}
                            title={`v${fromVer}: ${fmtShortDate(f.start)} → ${fmtShortDate(f.end)}`}
                          />
                        )}
                        {!r.closed && !r.removed && t.start && t.end && (
                          <div
                            className="absolute top-4 z-20 h-2.5 rounded bg-primary"
                            style={{ left: `${pct(t.start)}%`, width: `${Math.max(2, pct(t.end) - pct(t.start))}%` }}
                            title={`v${toVer}: ${fmtShortDate(t.start)} → ${fmtShortDate(t.end)}`}
                          />
                        )}
                      </div>
                      <div className="text-right">
                        {r.closed ? (
                          <AppBadge variant="neutral">
                            <Lock className="h-3 w-3" /> Locked
                          </AppBadge>
                        ) : r.removed ? (
                          <AppBadge variant="danger">Removed</AppBadge>
                        ) : (
                          <AppBadge variant={r.added ? "success" : dE > 0 ? "warning" : "success"}>
                            {r.added ? `+New (${r.days}d)` : dE > 0 ? `+${dE}d` : dE < 0 ? `${dE}d` : "Same"}
                          </AppBadge>
                        )}
                      </div>
                    </div>
                    {showStages &&
                      !r.closed &&
                      (t.stages || [])
                        .filter((s) => !s.closed && s.planned_start && s.planned_end)
                        .map((s) => {
                          const bs = f?.stages?.find((x) => x.id === s.id);
                          const sd = bs?.planned_end && s.planned_end ? diffIsoDays(bs.planned_end, s.planned_end) : 0;
                          return (
                            <div
                              key={s.id}
                              className="ml-5 grid grid-cols-[210px_1fr_110px] items-center gap-2 rounded-md border border-border border-l-4 border-l-warning bg-surface px-3 py-1.5 text-[11px]"
                            >
                              <span className="truncate font-medium text-subtle">↳ {s.name}</span>
                              <div className="relative h-6 overflow-hidden rounded border border-border bg-sunken/40">
                                {holBands}
                                {bs?.planned_start && bs?.planned_end && (
                                  <div
                                    className="absolute top-0.5 h-1.5 rounded bg-muted/60"
                                    style={{
                                      left: `${pct(bs.planned_start)}%`,
                                      width: `${Math.max(1.5, pct(bs.planned_end) - pct(bs.planned_start))}%`,
                                    }}
                                  />
                                )}
                                <div
                                  className="absolute top-3 h-2 rounded bg-primary"
                                  style={{
                                    left: `${pct(s.planned_start as string)}%`,
                                    width: `${Math.max(1.5, pct(s.planned_end as string) - pct(s.planned_start as string))}%`,
                                  }}
                                />
                              </div>
                              <div className="text-right">
                                <AppBadge variant={sd > 0 ? "warning" : "neutral"}>
                                  {sd > 0 ? `+${sd}d` : `${sd}d`}
                                </AppBadge>
                              </div>
                            </div>
                          );
                        })}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Open Impacted Milestone Cards */}
      <div className="space-y-2 p-3 sm:p-4">
        {openQueue.map((r) => {
          const isT = r.id === p.trigger_case_id;
          const dEnd = r.shift_days ?? 0;
          const openSt = r.stages.filter((s) => !s.closed);
          const isExp = expanded.has(r.id);
          return (
            <div
              key={r.id}
              className={`overflow-hidden rounded-lg border border-l-4 ${
                r.removed
                  ? "border-danger-border border-l-danger bg-danger-soft/60"
                  : r.added
                    ? "border-success/40 border-l-success bg-success/10"
                    : isT
                      ? "border-primary/40 border-l-primary bg-primary/5"
                      : dEnd !== 0
                        ? "border-warning-border border-l-warning bg-warning-soft/60"
                        : "border-border border-l-border bg-surface"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[12.5px]">
                <div className="min-w-0">
                  <div className="font-semibold text-heading">
                    {r.case_no} · {r.title}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                    <AppBadge variant={r.removed ? "danger" : r.added ? "success" : isT ? "info" : dEnd !== 0 ? "warning" : "neutral"}>
                      {r.removed ? "Removed" : r.added ? "+ New" : isT ? "Trigger" : dEnd !== 0 ? `Cascaded ${dEnd > 0 ? "+" : ""}${dEnd}d` : "Same"}
                    </AppBadge>
                    <span>{r.owner_name}</span>
                  </div>
                </div>
                <div className="text-left text-[12px] tabular-nums sm:text-right">
                  {!r.added && (
                    <div className="text-muted">
                      v{p.base_version_no}: {fmtShortDate(r.base_start)} → {fmtShortDate(r.base_end)}
                    </div>
                  )}
                  <div className="font-semibold text-heading">
                    {r.removed ? "Deleted on approval" : `v${targetVer}: ${fmtShortDate(r.start)} → ${fmtShortDate(r.end)}`}
                  </div>
                </div>
              </div>
              {openSt.length > 0 && (
                <div className="border-t border-border px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => toggleExp(r.id)}
                    className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary hover:underline"
                  >
                    {isExp ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    {openSt.length} open stage{openSt.length === 1 ? "" : "s"}
                  </button>
                  {isExp && (
                    <div className="mt-1.5 space-y-1">
                      {openSt.map((s) => (
                        <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-surface px-2.5 py-1 text-[11.5px]">
                          <span className="font-medium text-foreground">{s.name}</span>
                          <span className="tabular-nums text-muted">
                            {fmtShortDate(s.planned_start)} → {fmtShortDate(s.planned_end)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Action Footer */}
      {req.can_act && (
        <div className="flex flex-col gap-2 border-t border-border bg-sunken/20 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:px-5">
          <input
            type="text"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            placeholder={
              isAdjusted
                ? "Approver remark (required because days were adjusted)..."
                : "Approver remark (required for send back / reject)..."
            }
            className="h-10 flex-1 rounded-md border border-border bg-surface px-3 text-[13px] sm:h-9"
          />
          <div className="flex flex-wrap items-center gap-2">
            <AppButton size="sm" variant="outline" disabled={pending} onClick={() => act("SendBack")} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>
              Send back
            </AppButton>
            <AppButton size="sm" variant="outline" disabled={pending} onClick={() => act("Rejected")} leftIcon={<X className="h-3.5 w-3.5 text-danger-text" />}>
              Reject
            </AppButton>
            <AppButton size="sm" variant="primary" isLoading={pending} onClick={() => act("Approved")} leftIcon={<Check className="h-3.5 w-3.5" />}>
              Approve ({openQueue.length}) → v{targetVer}
            </AppButton>
          </div>
        </div>
      )}
    </section>
  );
}

export function ScheduleBatchApprovalsPanel({ requests }: { requests: PendingScheduleBatchRow[] }) {
  if (!requests.length) return null;
  return (
    <div className="space-y-4">
      {requests.map((r) => (
        <BatchCard key={r.id} req={r} />
      ))}
    </div>
  );
}
