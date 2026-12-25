"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RowLink } from "./RowLink";
import { toast } from "react-toastify";
import { MultiPick, pass } from "@/components/ui/MultiPick";
import { ArrowLeft, Download, Eye, Flag, GanttChart, Search } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState } from "@/components/ui/feedback/States";
import type { LiaisonReports } from "@/lib/actions/liaison";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { StatusBadge, fmtDate } from "./bits";
import { downloadWorkbook, type SheetSpec } from "./excel";
import { MultiLineActivityModal, type ActivityModalRecord } from "./MultiLineActivityModal";

type Key = "daily" | "stages" | "letters" | "payments" | "risks";
type Tab = Key | "followups";
type Col<T> = { header: string; value: (r: T) => string | number; width?: number; cell?: (r: T) => React.ReactNode; num?: boolean };

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
/** Every report row opens what it is about: its task, else its milestone (round 2 rule 1). */
const rowHref = (r: object): string => {
  const x = r as { task_id?: string | null; case_id?: string | null };
  return x.task_id ? `/liaison/tasks/${x.task_id}` : x.case_id ? `/liaison/cases/${x.case_id}` : "/liaison/milestones";
};
const caseLink = (id: string, no: string) => <Link href={`/liaison/cases/${id}`} className="whitespace-nowrap font-medium text-primary hover:underline">{no}</Link>;

function columns(
  today: string,
  onOpenActivity?: (r: LiaisonReports["daily_activities"][number]) => void,
  returnHref?: string
) {
  const qs = (base: string) =>
    returnHref ? `${base}${base.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(returnHref)}` : base;

  const daily: Col<LiaisonReports["daily_activities"][number]>[] = [
    { header: "Date", value: (r) => fmtDate(r.log_date), width: 13 },
    {
      header: "Project / Milestone / Stage",
      value: (r) =>
        [r.project_name, r.case_title, r.stage_name].filter(Boolean).join(" / "),
      cell: (r) => (
        <div className="space-y-0.5 min-w-[170px]">
          <div className="font-semibold text-heading">{r.project_name}</div>
          {r.case_title && (
            <div className="text-[12px] font-medium text-primary">{r.case_title}</div>
          )}
          {r.stage_name && (
            <div className="text-[12px] text-info-text">{r.stage_name}</div>
          )}
        </div>
      ),
      width: 34,
    },
    {
      header: "Status",
      value: (r) => {
        const parts: string[] = [];
        if (r.case_id && r.case_status) parts.push(`Milestone: ${r.case_status}`);
        if (r.stage_id && r.stage_status) parts.push(`Stage: ${r.stage_status}`);
        return parts.length ? parts.join(" | ") : "—";
      },
      cell: (r) =>
        r.case_id || r.stage_id ? (
          <div className="flex flex-col items-start gap-1">
            {r.case_id && r.case_status && (
              <span className="inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-primary whitespace-nowrap">
                Milestone: {r.case_status}
              </span>
            )}
            {r.stage_id && r.stage_status && (
              <span className="inline-flex items-center rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-semibold text-info-text whitespace-nowrap">
                Stage: {r.stage_status}
              </span>
            )}
          </div>
        ) : (
          <span className="text-[12px] text-muted">—</span>
        ),
      width: 24,
    },
    { header: "Owner", value: (r) => r.user_name, width: 18 },
    {
      header: "1st Half (Category + Note)",
      value: (r) => (r.h1_note ? (r.h1_cat ? `${r.h1_cat} · ${r.h1_note}` : r.h1_note) : "—"),
      cell: (r) =>
        r.h1_note ? (
          <div className="space-y-0.5 max-w-[220px]">
            {r.h1_cat && (
              <span className="inline-flex items-center rounded-full bg-sunken px-2 py-0.5 text-[10.5px] font-semibold text-muted">
                {r.h1_cat}
              </span>
            )}
            <div className="text-[12px] text-foreground whitespace-pre-wrap">{r.h1_note}</div>
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
      width: 30,
    },
    {
      header: "2nd Half (Category + Note)",
      value: (r) => (r.h2_note ? (r.h2_cat ? `${r.h2_cat} · ${r.h2_note}` : r.h2_note) : "—"),
      cell: (r) =>
        r.h2_note ? (
          <div className="space-y-0.5 max-w-[220px]">
            {r.h2_cat && (
              <span className="inline-flex items-center rounded-full bg-sunken px-2 py-0.5 text-[10.5px] font-semibold text-muted">
                {r.h2_cat}
              </span>
            )}
            <div className="text-[12px] text-foreground whitespace-pre-wrap">{r.h2_note}</div>
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
      width: 30,
    },
    {
      header: "Full Day (Category + Note)",
      value: (r) => (r.fd_note ? (r.fd_cat ? `${r.fd_cat} · ${r.fd_note}` : r.fd_note) : "—"),
      cell: (r) =>
        r.fd_note ? (
          <div className="space-y-0.5 max-w-[220px]">
            {r.fd_cat && (
              <span className="inline-flex items-center rounded-full bg-sunken px-2 py-0.5 text-[10.5px] font-semibold text-muted">
                {r.fd_cat}
              </span>
            )}
            <div className="text-[12px] text-foreground whitespace-pre-wrap">{r.fd_note}</div>
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
      width: 30,
    },
    {
      header: "Actions",
      value: () => "",
      cell: (r) => (
        <div
          className="flex flex-wrap items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          {onOpenActivity && (
            <AppButton
              type="button"
              size="sm"
              variant="primary"
              onClick={() => onOpenActivity(r)}
              leftIcon={<Eye className="h-3.5 w-3.5" />}
            >
              View
            </AppButton>
          )}
          <Link
            href={qs(
              `/liaison/timeline?project=${encodeURIComponent(r.project_id)}`
            )}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-primary/35 bg-surface px-2 text-[11.5px] font-semibold text-primary hover:bg-accent-soft"
          >
            <GanttChart className="h-3 w-3" aria-hidden />
            Timeline
          </Link>
          <Link
            href={qs(
              r.case_id
                ? `/liaison/cases/${r.case_id}`
                : `/liaison/milestones?projectId=${encodeURIComponent(r.project_id)}`
            )}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-primary/35 bg-surface px-2 text-[11.5px] font-semibold text-primary hover:bg-accent-soft"
          >
            <Flag className="h-3 w-3" aria-hidden />
            Milestones
          </Link>
        </div>
      ),
      width: 24,
    },
  ];
  const stages: Col<LiaisonReports["stages"][number]>[] = [
    { header: "Milestone", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "Project", value: (r) => r.project_name, width: 20 },
    { header: "Stage", value: (r) => `${r.seq}. ${r.name}`, width: 40 },
    { header: "Responsibility", value: (r) => r.responsible_party || "", width: 20 },
    {
      header: "Plan end",
      value: (r) => {
        const ext = extractDateExtension(r);
        if (ext?.isExtended && ext.originalEndDate) {
          return `${fmtDate(r.planned_end)} (Extended +${ext.extendedDays}d from ${fmtDate(ext.originalEndDate)})`;
        }
        return fmtDate(r.planned_end);
      },
      cell: (r) => (
        <DueDateCell
          value={r.planned_end}
          done={r.status === "Done" || r.status === "Skipped"}
          extension={extractDateExtension(r)}
        />
      ),
      width: 16,
    },
    { header: "Actual end", value: (r) => fmtDate(r.actual_end), width: 13 },
    { header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} />, width: 14 },
    { header: "Delay (days)", value: (r) => r.delay_days ?? "", num: true, width: 12, cell: (r) => (r.delay_days && r.delay_days > 0 ? <span className="font-semibold text-danger-text">{r.delay_days}</span> : r.delay_days ?? "—") },
  ];
  const letters: Col<LiaisonReports["letters"][number]>[] = [
    { header: "Milestone", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "In or out", value: (r) => r.direction, width: 10 },
    { header: "Ref no.", value: (r) => r.ref_no || "", width: 18 },
    { header: "Date", value: (r) => fmtDate(r.letter_date), width: 13 },
    { header: "Subject", value: (r) => r.subject, width: 44 },
    { header: "From / to", value: (r) => r.party || "", width: 22 },
    { header: "Reply due", value: (r) => fmtDate(r.reply_due), width: 13 },
    { header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} />, width: 10 },
    { header: "Days overdue", value: (r) => r.days_overdue ?? "", num: true, width: 12, cell: (r) => (r.days_overdue ? <span className="font-semibold text-danger-text">{r.days_overdue}</span> : "—") },
  ];
  const payments: Col<LiaisonReports["payments"][number]>[] = [
    { header: "Milestone", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "Title", value: (r) => r.case_title, width: 40 },
    { header: "Planned (₹)", value: (r) => Math.round(r.planned), cell: (r) => inr.format(r.planned), num: true, width: 14 },
    { header: "Paid before tax (₹)", value: (r) => Math.round(r.paid), cell: (r) => inr.format(r.paid), num: true, width: 16 },
    { header: "GST paid (₹)", value: (r) => Math.round(r.gst), cell: (r) => inr.format(r.gst), num: true, width: 14 },
    { header: "TDS deducted (₹)", value: (r) => Math.round(r.tds), cell: (r) => inr.format(r.tds), num: true, width: 14 },
    { header: "Net paid (₹)", value: (r) => Math.round(r.paid + r.gst - r.tds), cell: (r) => inr.format(r.paid + r.gst - r.tds), num: true, width: 14 },
    { header: "Refunded (₹)", value: (r) => Math.round(r.refunded), cell: (r) => inr.format(r.refunded), num: true, width: 14 },
  ];
  const followups: Col<LiaisonReports["followups"][number]>[] = [
    { header: "Milestone", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "Date", value: (r) => fmtDate(r.held_on), width: 13 },
    { header: "Type", value: (r) => r.kind, width: 10 },
    { header: "Met with", value: (r) => r.met_with || "", width: 22 },
    { header: "What happened", value: (r) => r.outcome, width: 48 },
    { header: "Next step", value: (r) => r.next_action || "", width: 30 },
    { header: "Next step by", value: (r) => fmtDate(r.next_date), width: 13, cell: (r) => <span className={r.next_date && r.next_date < today ? "font-semibold text-danger-text" : ""}>{fmtDate(r.next_date)}</span> },
  ];
  const risks: Col<LiaisonReports["risks"][number]>[] = [
    { header: "Milestone", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "Risk", value: (r) => r.risk, width: 48 },
    { header: "Impact", value: (r) => r.impact, width: 10 },
    { header: "Likelihood", value: (r) => r.likelihood, width: 11 },
    { header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} />, width: 11 },
    { header: "Mitigation", value: (r) => r.mitigation || "", width: 40 },
  ];
  return { daily, stages, letters, payments, followups, risks };
}

const TITLES: Record<Tab, { tab: string; note: string; file: string }> = {
  daily: { tab: "Daily Activity", note: "Task-Based and General daily work logs with 1st / 2nd half sessions.", file: "daily-activity" },
  stages: { tab: "Stage delays", note: "Every milestone stage against its plan. Open stages count delay up to today.", file: "stage-delays" },
  letters: { tab: "Letters awaiting reply", note: "Open letters with a reply due date, most overdue first.", file: "letters-awaiting-reply" },
  payments: { tab: "Payments", note: "By milestone. GST is added and TDS deducted on paid amounts.", file: "payments" },
  risks: { tab: "Risks", note: "Open and watched risks first.", file: "risks" },
  followups: { tab: "Visits and calls (legacy)", note: "Legacy follow-up records. New visits and calls are logged under Daily Activity.", file: "visits" },
};

const VISIBLE_TABS: Key[] = ["daily", "stages", "letters", "payments", "risks"];

export function ReportsClient({
  data,
  initialTab,
  returnTo,
}: {
  data: LiaisonReports;
  initialTab?: string;
  returnTo?: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(
    initialTab && initialTab in TITLES ? (initialTab as Tab) : "daily"
  );
  const [onlyLate, setOnlyLate] = useState(true);
  const [actModeFilter, setActModeFilter] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [caseIds, setCaseIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"view" | "edit">("view");
  const [modalRecord, setModalRecord] = useState<ActivityModalRecord | null>(null);

  const safeReturnTo =
    returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : null;
  const selfReturn = `/liaison/reports?tab=${tab}`;

  const openActivityModal = (r: LiaisonReports["daily_activities"][number]) => {
    setModalMode("view");
    setModalRecord({
      id: r.id,
      log_date: r.log_date,
      project_id: r.project_id,
      case_id: r.case_id,
      stage_id: r.stage_id,
      status: r.stage_id ? r.stage_status : r.case_status,
      activity_type: r.category,
      notes: r.notes,
      first_half_log: r.first_half_log,
      second_half_log: r.second_half_log,
      due_date: r.due_date,
      user_name: r.user_name,
      can_edit: r.can_edit,
    });
    setModalOpen(true);
  };

  const cols = columns(data.today, openActivityModal, selfReturn);

  const selectTab = (next: Tab) => {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url.toString());
    }
  };

  // One milestone across every tab (each report row belongs to a milestone).
  const milestones = Array.from(
    new Map(
      [...data.daily_activities.filter((d) => d.case_id), ...data.stages, ...data.letters, ...data.payments, ...data.followups, ...data.risks].map((r) => [r.case_id as string, { id: r.case_id as string, no: r.case_no, title: (r as { case_title?: string }).case_title || "" }] as const)
    ).values()
  ).sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
  const byMilestone = <T extends { case_id: string | null }>(xs: T[]): T[] =>
    caseIds.length ? xs.filter((r) => Boolean(r.case_id) && pass(caseIds, r.case_id as string)) : xs;
  const rowsFor = (k: Tab): Record<string, unknown>[] => {
    if (k === "daily") {
      const base = byMilestone(data.daily_activities);
      return (actModeFilter.length ? base.filter((r) => pass(actModeFilter, r.mode)) : base) as unknown as Record<string, unknown>[];
    }
    if (k === "stages") return byMilestone(onlyLate ? data.stages.filter((r) => (r.delay_days ?? 0) > 0) : data.stages);
    if (k === "letters") return byMilestone(data.letters.filter((r) => r.status === "Open" && r.reply_due).sort((a, b) => (b.days_overdue ?? -1) - (a.days_overdue ?? -1)));
    if (k === "risks") return byMilestone([...data.risks].sort((a, b) => (a.status === "Closed" ? 1 : 0) - (b.status === "Closed" ? 1 : 0)));
    return byMilestone(data[k] as { case_id: string }[]) as unknown as Record<string, unknown>[];
  };
  const allRows = rowsFor(tab);
  const c = cols[tab] as unknown as Col<Record<string, unknown>>[];
  const query = q.trim().toLowerCase();
  const rows = query
    ? allRows.filter((r) => c.some((col) => String(col.value(r) ?? "").toLowerCase().includes(query)))
    : allRows;

  async function exportAll() {
    setBusy(true);
    try {
      const sheets: SheetSpec[] = VISIBLE_TABS.map((k) => {
        const cs = cols[k] as unknown as Col<Record<string, unknown>>[];
        return { name: TITLES[k].tab, columns: cs.map((x, i) => ({ header: x.header, key: `c${i}`, width: x.width })), rows: rowsFor(k).map((r) => Object.fromEntries(cs.map((x, i) => [`c${i}`, x.value(r)]))) };
      });
      await downloadWorkbook(`liaison-reports-${data.today}.xlsx`, sheets);
    } catch {
      toast.error("Couldn't build the Excel file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {safeReturnTo && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-accent-soft/50 px-3 py-2 text-[12.5px] text-primary">
          <span>Viewing filtered report records opened from Timeline.</span>
          <Link
            href={safeReturnTo}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-primary/35 bg-surface px-2.5 text-[12px] font-semibold text-primary hover:bg-accent-soft"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            Back to Timeline
          </Link>
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" className="flex gap-1 overflow-x-auto pb-0.5">
          {VISIBLE_TABS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => selectTab(k)} className={`min-h-[40px] shrink-0 rounded-full border px-3.5 text-[13px] font-medium sm:min-h-[36px] ${tab === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}>
              {TITLES[k].tab} ({rowsFor(k).length})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/liaison/timeline?returnTo=${encodeURIComponent(selfReturn)}`}
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-primary/35 bg-surface px-3 text-[13.5px] font-semibold text-primary hover:bg-accent-soft sm:h-9"
          >
            <GanttChart className="h-4 w-4" aria-hidden />
            Open Timeline
          </Link>
          <Link
            href={`/liaison/milestones?returnTo=${encodeURIComponent(selfReturn)}`}
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-primary/35 bg-surface px-3 text-[13.5px] font-semibold text-primary hover:bg-accent-soft sm:h-9"
          >
            <Flag className="h-4 w-4" aria-hidden />
            Open Milestones
          </Link>
          {data.can_export && (
            <AppButton variant="secondary" onClick={exportAll} isLoading={busy} leftIcon={<Download className="h-4 w-4" />}>Export to Excel</AppButton>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-2.5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <label className="relative block w-full sm:w-64 sm:shrink-0">
          <span className="sr-only">Search report rows</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${TITLES[tab].tab.toLowerCase()}...`}
            className="h-10 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13.5px] text-foreground focus:border-primary focus:outline-none sm:h-9"
          />
        </label>
        {tab === "daily" && (
          <MultiPick
            ariaLabel="Filter by activity type"
            allLabel="All activities"
            noun="types"
            value={actModeFilter}
            onChange={setActModeFilter}
            options={[
              { id: "Task-Based", label: "Task-Based only" },
              { id: "General", label: "General only" },
            ]}
          />
        )}
        {milestones.length > 1 && (
          <MultiPick
            ariaLabel="Filter by milestone"
            allLabel="All milestones"
            noun="milestones"
            value={caseIds}
            onChange={setCaseIds}
            options={milestones.map((m) => ({
              id: m.id,
              label: m.title ? `${m.no} · ${m.title}` : m.no,
            }))}
          />
        )}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:justify-end">
          <p className="min-w-0 text-[12.5px] text-muted">{TITLES[tab].note}</p>
          {tab === "stages" && (
            <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[13px]">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={onlyLate} onChange={(e) => setOnlyLate(e.target.checked)} /> Only stages behind plan
            </label>
          )}
        </div>
      </div>
      {!rows.length ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState
            compact
            title={query || caseIds.length > 0 ? "No matching report rows" : `No ${TITLES[tab].tab.toLowerCase()} to show`}
            description={tab === "stages" && onlyLate && !query ? "Every milestone stage is currently on plan." : undefined}
            action={
              tab === "stages" && onlyLate && !query ? (
                <AppButton size="sm" variant="secondary" onClick={() => setOnlyLate(false)}>
                  Show all stages
                </AppButton>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm md:block">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-border bg-sunken text-[12px] font-semibold text-subtle">
                <tr>
                  {c.map((x) => <th key={x.header} className={`px-3 py-2.5 font-semibold ${x.num ? "text-right" : ""}`}>{x.header}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) =>
                  tab === "daily" ? (
                    <tr
                      key={i}
                      onClick={() => openActivityModal(r as unknown as LiaisonReports["daily_activities"][number])}
                      className="cursor-pointer border-b border-border align-top last:border-0 hover:bg-surface-hover"
                    >
                      {c.map((x) => (
                        <td key={x.header} className={`px-3 py-2 ${x.num ? "text-right tabular-nums" : ""}`}>
                          {x.cell ? x.cell(r) : x.value(r) || "—"}
                        </td>
                      ))}
                    </tr>
                  ) : (
                    <RowLink key={i} href={rowHref(r)} className="border-b border-border align-top last:border-0">
                      {c.map((x) => (
                        <td key={x.header} className={`px-3 py-2 ${x.num ? "text-right tabular-nums" : ""}`}>
                          {x.cell ? x.cell(r) : x.value(r) || "—"}
                        </td>
                      ))}
                    </RowLink>
                  )
                )}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((r, i) => (
              <li key={i} className="rounded-xl border border-border bg-surface p-3 shadow-xs">
                <Link href={rowHref(r)} className="block space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
                    <span className="font-semibold text-primary">{String(c[0]?.value(r) || "—")}</span>
                    {c[c.length - 1] && (
                      <span className="font-medium text-foreground">
                        {c[c.length - 1].cell ? c[c.length - 1].cell!(r) : c[c.length - 1].value(r) || "—"}
                      </span>
                    )}
                  </div>
                  {c[1] && (
                    <p className="text-[13.5px] font-semibold text-heading">
                      {c[2]?.value(r) ? `${c[1].value(r)} · ${c[2].value(r)}` : String(c[1].value(r) || "—")}
                    </p>
                  )}
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
                    {c.slice(3, -1).map((col) => (
                      <div key={col.header} className="min-w-0">
                        <dt className="text-muted">{col.header}</dt>
                        <dd className="truncate font-medium text-foreground tabular-nums">
                          {col.cell ? col.cell(r) : col.value(r) || "—"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <MultiLineActivityModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        mode={modalMode}
        initialRecord={modalRecord}
        onSaved={() => router.refresh()}
        onSwitchToEdit={(rec) => {
          setModalMode(rec.can_edit ? "edit" : "view");
          setModalRecord(rec);
        }}
      />
    </div>
  );
}
