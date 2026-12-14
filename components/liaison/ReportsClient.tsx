"use client";

import React, { useState } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import { Download } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import type { LiaisonReports } from "@/lib/actions/liaison";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { StatusBadge, fmtDate } from "./bits";
import { downloadWorkbook, type SheetSpec } from "./excel";
import { CaseTimelinePanel } from "./CaseTimeline";

type Key = "stages" | "letters" | "payments" | "followups" | "risks";
type Tab = Key | "timeline";
type Col<T> = { header: string; value: (r: T) => string | number; width?: number; cell?: (r: T) => React.ReactNode; num?: boolean };

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const caseLink = (id: string, no: string) => <Link href={`/liaison/cases/${id}`} className="whitespace-nowrap font-medium text-primary hover:underline">{no}</Link>;

function columns(today: string) {
  const stages: Col<LiaisonReports["stages"][number]>[] = [
    { header: "Case", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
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
    { header: "Case", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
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
    { header: "Case", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "Title", value: (r) => r.case_title, width: 40 },
    { header: "Planned (₹)", value: (r) => Math.round(r.planned), cell: (r) => inr.format(r.planned), num: true, width: 14 },
    { header: "Paid before tax (₹)", value: (r) => Math.round(r.paid), cell: (r) => inr.format(r.paid), num: true, width: 16 },
    { header: "GST paid (₹)", value: (r) => Math.round(r.gst), cell: (r) => inr.format(r.gst), num: true, width: 14 },
    { header: "TDS deducted (₹)", value: (r) => Math.round(r.tds), cell: (r) => inr.format(r.tds), num: true, width: 14 },
    { header: "Net paid (₹)", value: (r) => Math.round(r.paid + r.gst - r.tds), cell: (r) => inr.format(r.paid + r.gst - r.tds), num: true, width: 14 },
    { header: "Refunded (₹)", value: (r) => Math.round(r.refunded), cell: (r) => inr.format(r.refunded), num: true, width: 14 },
  ];
  const followups: Col<LiaisonReports["followups"][number]>[] = [
    { header: "Case", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "Date", value: (r) => fmtDate(r.held_on), width: 13 },
    { header: "Type", value: (r) => r.kind, width: 10 },
    { header: "Met with", value: (r) => r.met_with || "", width: 22 },
    { header: "What happened", value: (r) => r.outcome, width: 48 },
    { header: "Next step", value: (r) => r.next_action || "", width: 30 },
    { header: "Next step by", value: (r) => fmtDate(r.next_date), width: 13, cell: (r) => <span className={r.next_date && r.next_date < today ? "font-semibold text-danger-text" : ""}>{fmtDate(r.next_date)}</span> },
  ];
  const risks: Col<LiaisonReports["risks"][number]>[] = [
    { header: "Case", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { header: "Risk", value: (r) => r.risk, width: 48 },
    { header: "Impact", value: (r) => r.impact, width: 10 },
    { header: "Likelihood", value: (r) => r.likelihood, width: 11 },
    { header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} />, width: 11 },
    { header: "Mitigation", value: (r) => r.mitigation || "", width: 40 },
  ];
  return { stages, letters, payments, followups, risks };
}

const TITLES: Record<Key, { tab: string; note: string; file: string }> = {
  stages: { tab: "Stage delays", note: "Every case stage against its plan. Open stages count delay up to today.", file: "stage-delays" },
  letters: { tab: "Letters awaiting reply", note: "Open letters with a reply due date, most overdue first.", file: "letters-awaiting-reply" },
  payments: { tab: "Payments", note: "By case. GST is added and TDS deducted on paid amounts.", file: "payments" },
  followups: { tab: "Visits and calls", note: "Latest first. A late next step is shown in red.", file: "visits" },
  risks: { tab: "Risks", note: "Open and watched risks first.", file: "risks" },
};

export function ReportsClient({ data, initialTab }: { data: LiaisonReports; initialTab?: string }) {
  const [tab, setTab] = useState<Tab>(initialTab === "timeline" || (initialTab && initialTab in TITLES) ? (initialTab as Tab) : "stages");
  const [caseScope, setCaseScope] = useState<"open" | "all">("open");
  const [project, setProject] = useState("");
  const [onlyLate, setOnlyLate] = useState(true);
  const [busy, setBusy] = useState(false);
  const cols = columns(data.today);

  const rowsFor = (k: Key): Record<string, unknown>[] => {
    if (k === "stages") return onlyLate ? data.stages.filter((r) => (r.delay_days ?? 0) > 0) : data.stages;
    if (k === "letters") return data.letters.filter((r) => r.status === "Open" && r.reply_due).sort((a, b) => (b.days_overdue ?? -1) - (a.days_overdue ?? -1));
    if (k === "risks") return [...data.risks].sort((a, b) => (a.status === "Closed" ? 1 : 0) - (b.status === "Closed" ? 1 : 0));
    return data[k] as unknown as Record<string, unknown>[];
  };
  const rows = tab === "timeline" ? [] : rowsFor(tab);
  const c = (tab === "timeline" ? [] : cols[tab]) as unknown as Col<Record<string, unknown>>[];
  const projects = Array.from(new Set(data.timelines.map((t) => t.project_name))).sort();
  const timelines = data.timelines.filter(
    (t) =>
      t.stages.some((s) => s.planned_start && s.planned_end) &&
      (caseScope === "all" || (t.status !== "Closed" && t.status !== "Dropped")) &&
      (!project || t.project_name === project)
  );

  async function exportAll() {
    setBusy(true);
    try {
      const sheets: SheetSpec[] = (Object.keys(TITLES) as Key[]).map((k) => {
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
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" className="flex gap-1 overflow-x-auto">
          {(Object.keys(TITLES) as Key[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-[44px] shrink-0 rounded-full border px-4 text-[13px] sm:min-h-[36px] ${tab === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}>
              {TITLES[k].tab} ({rowsFor(k).length})
            </button>
          ))}
          <button type="button" role="tab" aria-selected={tab === "timeline"} onClick={() => setTab("timeline")} className={`min-h-[44px] shrink-0 rounded-full border px-4 text-[13px] sm:min-h-[36px] ${tab === "timeline" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}>
            Timeline
          </button>
        </div>
        {data.can_export && (
          <AppButton variant="secondary" onClick={exportAll} isLoading={busy} leftIcon={<Download className="h-4 w-4" />}>Export to Excel</AppButton>
        )}
      </div>
      {tab === "timeline" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-muted">Cases on one timeline, from each case&apos;s first planned start to its last planned or actual end. Pick a case to see its stages. Days off follow Settings.</p>
            <div className="flex flex-wrap gap-2">
              <select aria-label="Cases" value={caseScope} onChange={(e) => setCaseScope(e.target.value as "open" | "all")} className="h-10 rounded-md border border-border bg-surface px-3 text-[16px] sm:h-9 sm:text-[13.5px]">
                <option value="open">Cases in progress</option>
                <option value="all">All cases, closed too</option>
              </select>
              <select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)} className="h-10 rounded-md border border-border bg-surface px-3 text-[16px] sm:h-9 sm:text-[13.5px]">
                <option value="">Any project</option>
                {projects.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>
          <CaseTimelinePanel key={`${caseScope}-${project}`} timelines={timelines} calendar={data.calendar} title="Case timeline" />
        </>
      ) : (
      <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted">{TITLES[tab].note}</p>
        {tab === "stages" && (
          <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[13px]">
            <input type="checkbox" className="h-4 w-4" checked={onlyLate} onChange={(e) => setOnlyLate(e.target.checked)} /> Only stages behind plan
          </label>
        )}
      </div>
      {!rows.length ? (
        <p className="rounded-xl border border-border bg-surface p-6 text-center text-[13.5px] text-muted">Nothing to show.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead className="text-[12px] text-muted">
              <tr className="border-b border-border">
                {c.map((x) => <th key={x.header} className={`px-3 py-2.5 font-medium ${x.num ? "text-right" : ""}`}>{x.header}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-border align-top last:border-0">
                  {c.map((x) => <td key={x.header} className={`px-3 py-2 ${x.num ? "text-right tabular-nums" : ""}`}>{x.cell ? x.cell(r) : x.value(r) || "—"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>
      )}
    </div>
  );
}
