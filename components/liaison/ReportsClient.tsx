"use client";

import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RowLink } from "./RowLink";
import { toast } from "react-toastify";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookmarkCheck,
  Columns3,
  Download,
  Filter,
  Flag,
  GanttChart,
  GripVertical,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { MultiPick, pass } from "@/components/ui/MultiPick";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState } from "@/components/ui/feedback/States";
import type { LiaisonReports } from "@/lib/actions/liaison";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { StatusBadge, fmtDate } from "./bits";
import { statusBadgeStyle } from "@/components/liaison/statusColors";
import { downloadWorkbook, type SheetSpec } from "./excel";
import { MultiLineActivityModal, type ActivityModalRecord } from "./MultiLineActivityModal";

type Key = "daily" | "stages" | "letters";
type RangePreset = "7d" | "30d" | "90d" | "this_month" | "custom" | "all";
type Col<T> = {
  key: string;
  header: string;
  value: (r: T) => string | number;
  width?: number;
  pxWidth?: number;
  filterValues?: (r: T) => string[];
  cell?: (r: T) => React.ReactNode;
  num?: boolean;
};

interface SavedDailyFilter {
  range: RangePreset;
  month: string;
  from: string;
  to: string;
  q: string;
  projectIds: string[];
  ownerNames: string[];
  caseIds: string[];
  links: string[];
  statuses: string[];
  sessions: string[];
}

interface ColPref {
  order: string[];
  hidden: string[];
}

const FILTER_STORAGE_KEY = "liaison_reports_daily_filter_v1";
const COL_STORAGE_PREFIX = "liaison_reports_cols_v1_";
const COL_WIDTHS_PREFIX = "liaison_reports_col_widths_v1_";

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function spanDays(start?: string | null, end?: string | null): number | null {
  if (!start || !end) return null;
  const a = Date.parse(`${start.slice(0, 10)}T12:00:00Z`);
  const b = Date.parse(`${end.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

const rowHref = (r: object): string => {
  const x = r as { task_id?: string | null; case_id?: string | null };
  return x.task_id ? `/liaison/tasks/${x.task_id}` : x.case_id ? `/liaison/cases/${x.case_id}` : "/liaison/milestones";
};

const caseLink = (id: string, no: string) => (
  <Link href={`/liaison/cases/${id}`} className="whitespace-nowrap font-medium text-primary hover:underline">
    {no}
  </Link>
);

function buildColumns(today: string) {
  const daily: Col<LiaisonReports["daily_activities"][number]>[] = [
    {
      key: "date",
      header: "Activity date",
      value: (r) => fmtDate(r.log_date),
      filterValues: (r) => [fmtDate(r.log_date)],
      width: 13,
      pxWidth: 112,
    },
    {
      key: "project",
      header: "Project",
      value: (r) => r.project_name || "—",
      filterValues: (r) => (r.project_name ? [r.project_name] : ["—"]),
      cell: (r) => (
        <div className="min-w-0 break-words font-semibold text-heading leading-snug">
          {r.project_name || "—"}
        </div>
      ),
      width: 18,
      pxWidth: 136,
    },
    {
      key: "hierarchy",
      header: "Milestone & Stage",
      value: (r) => [r.case_title, r.stage_name].filter(Boolean).join(" / ") || "Project level",
      filterValues: (r) => {
        const vals: string[] = [];
        if (r.case_status) vals.push(r.case_status);
        if (r.stage_status) vals.push(r.stage_status);
        if (vals.length === 0) vals.push("Project level");
        return vals;
      },
      cell: (r) =>
        r.case_title || r.stage_name ? (
          <div className="min-w-0 space-y-2">
            {r.case_title && (
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0 flex-1 break-words text-[12.5px] font-semibold leading-snug text-heading">
                  {r.case_title}
                </div>
                {r.case_status && (
                  <span
                    className="mt-0.5 inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={statusBadgeStyle(r.case_status)}
                  >
                    {r.case_status}
                  </span>
                )}
              </div>
            )}
            {r.stage_name && (
              <div className="flex min-w-0 items-start justify-between gap-2 border-l-2 border-border pl-2.5">
                <div className="min-w-0 flex-1 break-words text-[12px] leading-snug text-muted">
                  <span className="font-medium text-subtle">Stage:</span>{" "}
                  <span className="text-foreground">{r.stage_name}</span>
                </div>
                {r.stage_status && (
                  <span
                    className="mt-0.5 inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={statusBadgeStyle(r.stage_status)}
                  >
                    {r.stage_status}
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <span className="text-[12px] text-muted">Project level</span>
        ),
      width: 42,
      pxWidth: 330,
    },
    {
      key: "status",
      header: "Status",
      value: (r) => {
        const parts: string[] = [];
        if (r.case_id && r.case_status) parts.push(`Milestone: ${r.case_status}`);
        if (r.stage_id && r.stage_status) parts.push(`Stage: ${r.stage_status}`);
        return parts.length ? parts.join(" | ") : "—";
      },
      filterValues: (r) => {
        const vals: string[] = [];
        if (r.case_status) vals.push(r.case_status);
        if (r.stage_status) vals.push(r.stage_status);
        return vals.length ? vals : ["—"];
      },
      cell: (r) =>
        r.case_id || r.stage_id ? (
          <div className="flex flex-col items-start gap-1">
            {r.case_id && r.case_status && (
              <span className="inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={statusBadgeStyle(r.case_status)}>
                Milestone: {r.case_status}
              </span>
            )}
            {r.stage_id && r.stage_status && (
              <span className="inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={statusBadgeStyle(r.stage_status)}>
                Stage: {r.stage_status}
              </span>
            )}
          </div>
        ) : (
          <span className="text-[12px] text-muted">—</span>
        ),
      width: 24,
      pxWidth: 165,
    },
    {
      key: "timeline",
      header: "Milestone timeline",
      value: (r) => {
        if (!r.case_id) return "—";
        const s = r.case_start ? fmtDate(r.case_start) : "";
        const e = r.case_end ? fmtDate(r.case_end) : "";
        const d = spanDays(r.case_start, r.case_end);
        if (!s && !e) return "Open timeline";
        return `${s || "?"} → ${e || "?"}${d ? ` (${d}d)` : ""}`;
      },
      cell: (r) => {
        if (!r.case_id) return <span className="text-[12px] text-muted">—</span>;
        const s = r.case_start ? fmtDate(r.case_start) : "";
        const e = r.case_end ? fmtDate(r.case_end) : "";
        const d = spanDays(r.case_start, r.case_end);
        const endPassed = Boolean(r.case_end && r.case_end.slice(0, 10) < today && !isClosedCaseStatus(r.case_status));
        return (
          <Link
            href={`/liaison/timeline?project=${encodeURIComponent(r.project_id)}`}
            onClick={(ev) => ev.stopPropagation()}
            className={`inline-flex flex-col gap-0.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors hover:border-primary ${
              endPassed
                ? "border-danger/30 bg-danger-soft/40 text-danger-text"
                : "border-border bg-sunken/50 text-foreground"
            }`}
          >
            <span className="flex items-center gap-1 whitespace-nowrap font-semibold">
              <GanttChart className="h-3 w-3 shrink-0" aria-hidden />
              {s || e ? `${s || "—"} → ${e || "—"}` : "View timeline"}
            </span>
            {d && (
              <span className="text-[10.5px] opacity-80">
                {d} days{endPassed ? " · Behind plan" : ""}
              </span>
            )}
          </Link>
        );
      },
      width: 24,
    },
    {
      key: "owner",
      header: "Owner",
      value: (r) => r.user_name,
      filterValues: (r) => (r.user_name ? [r.user_name] : ["—"]),
      cell: (r) => <div className="min-w-0 break-words font-medium text-foreground">{r.user_name || "—"}</div>,
      width: 18,
      pxWidth: 140,
    },
    {
      key: "h1",
      header: "1st Half",
      value: (r) => (r.h1_note ? (r.h1_cat ? `${r.h1_cat} · ${r.h1_note}` : r.h1_note) : "—"),
      cell: (r) =>
        r.h1_note ? (
          <div className="min-w-0 space-y-1 break-words">
            {r.h1_cat && (
              <span className="inline-flex items-center rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-primary">
                {r.h1_cat}
              </span>
            )}
            <div className="whitespace-pre-wrap break-words text-[12.5px] leading-snug text-foreground">{r.h1_note}</div>
          </div>
        ) : (
          <span className="text-[12.5px] text-muted">—</span>
        ),
      width: 30,
      pxWidth: 230,
    },
    {
      key: "h2",
      header: "2nd Half",
      value: (r) => (r.h2_note ? (r.h2_cat ? `${r.h2_cat} · ${r.h2_note}` : r.h2_note) : "—"),
      cell: (r) =>
        r.h2_note ? (
          <div className="min-w-0 space-y-1 break-words">
            {r.h2_cat && (
              <span className="inline-flex items-center rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-primary">
                {r.h2_cat}
              </span>
            )}
            <div className="whitespace-pre-wrap break-words text-[12.5px] leading-snug text-foreground">{r.h2_note}</div>
          </div>
        ) : (
          <span className="text-[12.5px] text-muted">—</span>
        ),
      width: 30,
      pxWidth: 230,
    },
    {
      key: "fd",
      header: "Full Day",
      value: (r) => (r.fd_note ? (r.fd_cat ? `${r.fd_cat} · ${r.fd_note}` : r.fd_note) : "—"),
      cell: (r) =>
        r.fd_note ? (
          <div className="min-w-0 space-y-1 break-words">
            {r.fd_cat && (
              <span className="inline-flex items-center rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-primary">
                {r.fd_cat}
              </span>
            )}
            <div className="whitespace-pre-wrap break-words text-[12.5px] leading-snug text-foreground">{r.fd_note}</div>
          </div>
        ) : (
          <span className="text-[12.5px] text-muted">—</span>
        ),
      width: 30,
      pxWidth: 220,
    },
    {
      key: "authority_person",
      header: "Authority person",
      value: (r) => r.authority_person || "—",
      filterValues: (r) => [r.authority_person || "—"],
      width: 24,
      pxWidth: 150,
    },
    {
      key: "departments",
      header: "Internal departments",
      value: (r) => r.internal_departments.join(", ") || "—",
      filterValues: (r) => (r.internal_departments.length ? r.internal_departments : ["—"]),
      width: 24,
      pxWidth: 160,
    },
    {
      key: "ext_info",
      header: "Original / Extended due",
      value: (r) => {
        const ext = extractDateExtension(r as unknown as Record<string, unknown>);
        if (ext?.isExtended && ext.originalEndDate && ext.extendedEndDate) {
          return `${fmtDate(ext.originalEndDate)} → ${fmtDate(ext.extendedEndDate)} (+${ext.extendedDays}d)`;
        }
        return "—";
      },
      filterValues: (r) => {
        const ext = extractDateExtension(r as unknown as Record<string, unknown>);
        return ext?.isExtended && ext.extendedEndDate ? ["Extended"] : ["Not extended"];
      },
      cell: (r) => {
        const ext = extractDateExtension(r as unknown as Record<string, unknown>);
        if (ext?.isExtended && ext.originalEndDate && ext.extendedEndDate) {
          return (
            <div className="flex flex-col items-start gap-0.5 text-[12px]">
              <span className="text-[11px] text-muted line-through tabular-nums">{fmtDate(ext.originalEndDate)}</span>
              <span className="font-semibold text-warning-text tabular-nums">{fmtDate(ext.extendedEndDate)}</span>
              <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-warning-text">
                +{ext.extendedDays}d ext
              </span>
            </div>
          );
        }
        return <span className="text-[12px] text-muted">—</span>;
      },
      width: 20,
      pxWidth: 155,
    },
  ];

  const stages: Col<LiaisonReports["stages"][number]>[] = [
    { key: "milestone", header: "Milestone", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { key: "project", header: "Project", value: (r) => r.project_name, width: 20 },
    { key: "stage", header: "Stage", value: (r) => `${r.seq}. ${r.name}`, width: 40 },
    { key: "resp", header: "Responsibility", value: (r) => r.responsible_party || "", width: 20 },
    {
      key: "plan_end",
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
    { key: "actual_end", header: "Actual end", value: (r) => fmtDate(r.actual_end), width: 13 },
    {
      key: "orig_end",
      header: "Original end",
      value: (r) => {
        const ext = extractDateExtension(r);
        return fmtDate(ext?.originalEndDate || r.planned_end);
      },
      cell: (r) => {
        const ext = extractDateExtension(r);
        if (ext?.isExtended && ext.originalEndDate) {
          return <span className="text-muted line-through tabular-nums">{fmtDate(ext.originalEndDate)}</span>;
        }
        return <span className="tabular-nums">{fmtDate(r.planned_end) || "—"}</span>;
      },
      width: 14,
      pxWidth: 120,
    },
    {
      key: "ext_end",
      header: "Extended end",
      value: (r) => {
        const ext = extractDateExtension(r);
        return ext?.isExtended ? fmtDate(ext.extendedEndDate || r.planned_end) : "—";
      },
      cell: (r) => {
        const ext = extractDateExtension(r);
        return ext?.isExtended ? (
          <span className="font-semibold text-warning-text tabular-nums">
            {fmtDate(ext.extendedEndDate || r.planned_end)}
          </span>
        ) : (
          <span className="text-muted">—</span>
        );
      },
      width: 14,
      pxWidth: 120,
    },
    {
      key: "ext_days",
      header: "Ext. days",
      value: (r) => {
        const ext = extractDateExtension(r);
        return ext?.isExtended ? `+${ext.extendedDays}d` : "—";
      },
      filterValues: (r) => {
        const ext = extractDateExtension(r);
        return ext?.isExtended ? ["Extended"] : ["Not extended"];
      },
      cell: (r) => {
        const ext = extractDateExtension(r);
        if (!ext?.isExtended) return <span className="text-muted">—</span>;
        return (
          <span className="inline-flex items-center whitespace-nowrap rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-text tabular-nums">
            +{ext.extendedDays}d{ext.extensionCount > 1 ? ` (${ext.extensionCount}×)` : ""}
          </span>
        );
      },
      width: 13,
      pxWidth: 112,
    },
    { key: "status", header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} />, width: 14 },
    {
      key: "delay",
      header: "Delay (days)",
      value: (r) => r.delay_days ?? "",
      num: true,
      width: 12,
      cell: (r) =>
        r.delay_days && r.delay_days > 0 ? (
          <span className="font-semibold text-danger-text">{r.delay_days}</span>
        ) : (
          r.delay_days ?? "—"
        ),
    },
  ];

  const letters: Col<LiaisonReports["letters"][number]>[] = [
    { key: "milestone", header: "Milestone", value: (r) => r.case_no, cell: (r) => caseLink(r.case_id, r.case_no), width: 10 },
    { key: "dir", header: "In or out", value: (r) => r.direction, width: 10 },
    { key: "ref", header: "Ref no.", value: (r) => r.ref_no || "", width: 18 },
    { key: "date", header: "Date", value: (r) => fmtDate(r.letter_date), width: 13 },
    { key: "subject", header: "Subject", value: (r) => r.subject, width: 44 },
    { key: "party", header: "From / to", value: (r) => r.party || "", width: 22 },
    { key: "due", header: "Reply due", value: (r) => fmtDate(r.reply_due), width: 13 },
    { key: "status", header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} />, width: 10 },
    {
      key: "overdue",
      header: "Days overdue",
      value: (r) => r.days_overdue ?? "",
      num: true,
      width: 12,
      cell: (r) => (r.days_overdue ? <span className="font-semibold text-danger-text">{r.days_overdue}</span> : "—"),
    },
  ];

  return { daily, stages, letters };
}

const TITLES: Record<Key, { tab: string; note: string; file: string }> = {
  daily: {
    tab: "Daily Activity",
    note: "Click any row to view/edit activity. Drag headers or use Columns to customize.",
    file: "daily-activity",
  },
  stages: {
    tab: "Stage delays",
    note: "Every milestone stage against its plan. Open stages count delay up to today.",
    file: "stage-delays",
  },
  letters: {
    tab: "Letters awaiting reply",
    note: "Open letters with a reply due date, most overdue first.",
    file: "letters-awaiting-reply",
  },
};

const VISIBLE_TABS: Key[] = ["daily", "stages", "letters"];

function defaultFilter(today: string): SavedDailyFilter {
  return {
    range: "7d",
    month: today.slice(0, 7),
    from: addDaysIso(today, -6),
    to: today,
    q: "",
    projectIds: [],
    ownerNames: [],
    caseIds: [],
    links: [],
    statuses: [],
    sessions: [],
  };
}

export function ReportsClient({
  data,
  initialTab,
  returnTo,
  initialProjectId,
  initialOwner,
  initialCaseId,
  initialQ,
}: {
  data: LiaisonReports;
  initialTab?: string;
  returnTo?: string;
  initialProjectId?: string;
  initialOwner?: string;
  initialCaseId?: string;
  initialQ?: string;
}) {
  const hasUrlFilter = Boolean(initialProjectId || initialOwner || initialCaseId || initialQ);
  const router = useRouter();
  const [tab, setTab] = useState<Key>(
    initialTab && initialTab in TITLES ? (initialTab as Key) : "daily"
  );
  const [onlyLate, setOnlyLate] = useState(true);
  const [q, setQ] = useState(initialQ || "");
  const [caseIds, setCaseIds] = useState<string[]>(initialCaseId ? [initialCaseId] : []);
  const [busy, setBusy] = useState(false);

  // By Activity multi-select filters + Date range presets
  const [range, setRange] = useState<RangePreset>(hasUrlFilter ? "all" : "7d");
  const [month, setMonth] = useState(() => data.today.slice(0, 7));
  const [customFrom, setCustomFrom] = useState(() => addDaysIso(data.today, -6));
  const [customTo, setCustomTo] = useState(() => data.today);
  const [projectIds, setProjectIds] = useState<string[]>(initialProjectId ? [initialProjectId] : []);
  const [ownerNames, setOwnerNames] = useState<string[]>(initialOwner ? [initialOwner] : []);
  const [links, setLinks] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [sessions, setSessions] = useState<string[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  // Per-tab custom column order, visibility, Excel-style widths & header multi-select filters
  const [colPrefs, setColPrefs] = useState<Partial<Record<Key, ColPref>>>({});
  const [colWidths, setColWidths] = useState<Partial<Record<Key, Record<string, number>>>>({});
  const [dragColKey, setDragColKey] = useState<string | null>(null);
  const [resizingKey, setResizingKey] = useState<string | null>(null);
  const [headerFilters, setHeaderFilters] = useState<Record<string, string[]>>({});
  const [headerFilterSearch, setHeaderFilterSearch] = useState<string>("");

  // Inline Activity modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"view" | "edit">("view");
  const [modalRecord, setModalRecord] = useState<ActivityModalRecord | null>(null);

  const safeReturnTo =
    returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : null;
  const selfReturn = `/liaison/reports?tab=${tab}`;

  // Restore saved filters & column preferences from localStorage once on mount
  // (Skip overriding filters when explicit drill-down URL params are supplied, e.g. from Timeline.)
  useEffect(() => {
    try {
      if (!hasUrlFilter) {
        const rawF = localStorage.getItem(FILTER_STORAGE_KEY);
        if (rawF) {
          const f = JSON.parse(rawF) as Partial<SavedDailyFilter>;
          if (f.range) setRange(f.range);
          if (f.month) setMonth(f.month);
          if (f.from) setCustomFrom(f.from);
          if (f.to) setCustomTo(f.to);
          if (typeof f.q === "string") setQ(f.q);
          if (Array.isArray(f.projectIds)) setProjectIds(f.projectIds);
          if (Array.isArray(f.ownerNames)) setOwnerNames(f.ownerNames);
          if (Array.isArray(f.caseIds)) setCaseIds(f.caseIds);
          if (Array.isArray(f.links)) setLinks(f.links);
          if (Array.isArray(f.statuses)) setStatuses(f.statuses);
          if (Array.isArray(f.sessions)) setSessions(f.sessions);
        }
      }
      const loadedPrefs: Partial<Record<Key, ColPref>> = {};
      const loadedWidths: Partial<Record<Key, Record<string, number>>> = {};
      for (const k of VISIBLE_TABS) {
        const rawC = localStorage.getItem(`${COL_STORAGE_PREFIX}${k}`);
        if (rawC) loadedPrefs[k] = JSON.parse(rawC) as ColPref;
        const rawW = localStorage.getItem(`${COL_WIDTHS_PREFIX}${k}`);
        if (rawW) loadedWidths[k] = JSON.parse(rawW) as Record<string, number>;
      }
      setColPrefs(loadedPrefs);
      setColWidths(loadedWidths);
    } catch {
      // ignore corrupted storage
    }
  }, [hasUrlFilter]);

  const persistColPref = (k: Key, next: ColPref) => {
    setColPrefs((prev) => ({ ...prev, [k]: next }));
    try {
      localStorage.setItem(`${COL_STORAGE_PREFIX}${k}`, JSON.stringify(next));
    } catch {
      // ignore quota
    }
  };

  const saveCurrentFilter = () => {
    const payload: SavedDailyFilter = {
      range,
      month,
      from: customFrom,
      to: customTo,
      q,
      projectIds,
      ownerNames,
      caseIds,
      links,
      statuses,
      sessions,
    };
    try {
      localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(payload));
      setSavedNotice(true);
      toast.success("Filters saved.");
      setTimeout(() => setSavedNotice(false), 2000);
    } catch {
      toast.error("Could not save filters.");
    }
  };

  const resetFilters = () => {
    const d = defaultFilter(data.today);
    setRange(d.range);
    setMonth(d.month);
    setCustomFrom(d.from);
    setCustomTo(d.to);
    setQ("");
    setProjectIds([]);
    setOwnerNames([]);
    setCaseIds([]);
    setLinks([]);
    setStatuses([]);
    setSessions([]);
    setHeaderFilters({});
    try {
      localStorage.removeItem(FILTER_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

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

  const selectTab = (next: Key) => {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const allColsMap = useMemo(() => buildColumns(data.today), [data.today]);

  // Apply saved column order & visibility for a given tab
  const orderedColsFor = (k: Key) => {
    const raw = allColsMap[k] as unknown as Col<Record<string, unknown>>[];
    const pref = colPrefs[k];
    if (!pref) {
      // On daily report, hide redundant standalone status column by default since status sits inline beside Milestone & Stage
      const defaultHidden = k === "daily" ? new Set<string>(["status"]) : new Set<string>();
      const visible = raw.filter((c) => !defaultHidden.has(c.key));
      return { ordered: raw, visible: visible.length ? visible : raw, hiddenSet: defaultHidden };
    }
    const byKey = new Map(raw.map((c) => [c.key, c]));
    const ordered: Col<Record<string, unknown>>[] = [];
    for (const key of pref.order || []) {
      const found = byKey.get(key);
      if (found) {
        ordered.push(found);
        byKey.delete(key);
      }
    }
    for (const rest of byKey.values()) ordered.push(rest);
    const hiddenSet = new Set(pref.hidden || []);
    const visible = ordered.filter((c) => !hiddenSet.has(c.key));
    return { ordered, visible: visible.length ? visible : ordered, hiddenSet };
  };

  const { ordered: orderedCols, visible: visibleCols, hiddenSet } = orderedColsFor(tab);

  const moveCol = (key: string, dir: -1 | 1) => {
    const list = orderedCols.map((c) => c.key);
    const idx = list.indexOf(key);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    persistColPref(tab, { order: list, hidden: Array.from(hiddenSet) });
  };

  const toggleCol = (key: string) => {
    const nextHidden = new Set(hiddenSet);
    if (nextHidden.has(key)) nextHidden.delete(key);
    else if (orderedCols.length - nextHidden.size > 1) nextHidden.add(key);
    persistColPref(tab, { order: orderedCols.map((c) => c.key), hidden: Array.from(nextHidden) });
  };

  const dropColOn = (targetKey: string) => {
    if (!dragColKey || dragColKey === targetKey) {
      setDragColKey(null);
      return;
    }
    const list = orderedCols.map((c) => c.key);
    const fromIdx = list.indexOf(dragColKey);
    const toIdx = list.indexOf(targetKey);
    if (fromIdx >= 0 && toIdx >= 0) {
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      persistColPref(tab, { order: list, hidden: Array.from(hiddenSet) });
    }
    setDragColKey(null);
  };

  const resetCols = () => {
    setColPrefs((prev) => {
      const next = { ...prev };
      delete next[tab];
      return next;
    });
    try {
      localStorage.removeItem(`${COL_STORAGE_PREFIX}${tab}`);
    } catch {
      // ignore
    }
  };

  // Computed active date bounds for Daily Activity
  const activeBounds = useMemo(() => {
    if (range === "all") return { from: "", to: "" };
    if (range === "7d") return { from: addDaysIso(data.today, -6), to: data.today };
    if (range === "30d") return { from: addDaysIso(data.today, -29), to: data.today };
    if (range === "90d") return { from: addDaysIso(data.today, -89), to: data.today };
    if (range === "this_month" && /^\d{4}-\d{2}$/.test(month)) {
      const [yr, mo] = month.split("-").map(Number);
      const last = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
      return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
    }
    const a = customFrom || "";
    const b = customTo || "";
    return a && b && a > b ? { from: b, to: a } : { from: a, to: b };
  }, [range, month, customFrom, customTo, data.today]);

  // Distinct multi-select options
  const projectOptions = useMemo(
    () =>
      Array.from(
        new Map([
          // A picked project keeps its name here even when it has no activities yet
          ...data.timelines.filter((t) => t.project_id && projectIds.includes(t.project_id)).map((t) => [t.project_id as string, { id: t.project_id as string, label: t.project_name }] as const),
          ...data.daily_activities.map((d) => [d.project_id, { id: d.project_id, label: d.project_name }] as const),
        ]).values()
      ).sort((a, b) => a.label.localeCompare(b.label)),
    [data.daily_activities, data.timelines, projectIds]
  );

  const ownerOptions = useMemo(
    () =>
      Array.from(new Set([...ownerNames, ...data.daily_activities.map((d) => d.user_name).filter((n) => n && n !== "—")]))
        .sort((a, b) => a.localeCompare(b))
        .map((n) => ({ id: n, label: n })),
    [data.daily_activities, ownerNames]
  );

  const statusOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of data.daily_activities) {
      if (d.case_status) set.add(d.case_status);
      if (d.stage_status) set.add(d.stage_status);
    }
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b))
      .map((s) => ({ id: s, label: s }));
  }, [data.daily_activities]);

  const milestones = useMemo(
    () =>
      Array.from(
        new Map(
          [
            ...data.timelines.filter((t) => caseIds.includes(t.id)).map((t) => [t.id, { id: t.id, label: t.title || t.case_no }] as const),
            ...data.daily_activities
              .filter((d) => d.case_id)
              .map((d) => [d.case_id as string, { id: d.case_id as string, label: d.case_title || d.case_no }] as const),
            ...data.stages.map((s) => [s.case_id, { id: s.case_id, label: s.case_title || s.case_no }] as const),
            ...data.letters.map((l) => [l.case_id, { id: l.case_id, label: l.case_no }] as const),
          ]
        ).values()
      ).sort((a, b) => a.label.localeCompare(b.label)),
    [data.daily_activities, data.stages, data.letters, data.timelines, caseIds]
  );

  const rowsFor = (k: Key): Record<string, unknown>[] => {
    if (k === "daily") {
      return data.daily_activities.filter((r) => {
        if (activeBounds.from && r.log_date < activeBounds.from) return false;
        if (activeBounds.to && r.log_date > activeBounds.to) return false;
        if (!pass(projectIds, r.project_id)) return false;
        if (!pass(ownerNames, r.user_name)) return false;
        if (caseIds.length > 0 && (!r.case_id || !pass(caseIds, r.case_id))) return false;
        if (links.length > 0) {
          const rk = r.stage_id ? "stage" : r.case_id ? "milestone" : "project";
          if (!links.includes(rk)) return false;
        }
        if (statuses.length > 0) {
          const okMs = r.case_status && statuses.includes(r.case_status);
          const okSt = r.stage_status && statuses.includes(r.stage_status);
          if (!okMs && !okSt) return false;
        }
        if (sessions.length > 0) {
          const ok1 = sessions.includes("1st") && Boolean(r.h1_note);
          const ok2 = sessions.includes("2nd") && Boolean(r.h2_note);
          const ok3 = sessions.includes("full") && Boolean(r.fd_note);
          if (!ok1 && !ok2 && !ok3) return false;
        }
        return true;
      }) as unknown as Record<string, unknown>[];
    }
    if (k === "stages") {
      const base = caseIds.length ? data.stages.filter((r) => pass(caseIds, r.case_id)) : data.stages;
      return (onlyLate ? base.filter((r) => (r.delay_days ?? 0) > 0) : base) as unknown as Record<string, unknown>[];
    }
    const base = caseIds.length ? data.letters.filter((r) => pass(caseIds, r.case_id)) : data.letters;
    return base
      .filter((r) => r.status === "Open" && r.reply_due)
      .sort((a, b) => (b.days_overdue ?? -1) - (a.days_overdue ?? -1)) as unknown as Record<string, unknown>[];
  };

  const startColResize = (e: React.MouseEvent, colKey: string, defaultWidth: number) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidths[tab]?.[colKey] ?? defaultWidth;
    setResizingKey(colKey);
    const onMove = (ev: MouseEvent) => {
      const nextW = Math.max(90, Math.min(680, startW + (ev.clientX - startX)));
      setColWidths((prev) => ({
        ...prev,
        [tab]: { ...(prev[tab] || {}), [colKey]: nextW },
      }));
    };
    const onUp = (ev: MouseEvent) => {
      const finalW = Math.max(90, Math.min(680, startW + (ev.clientX - startX)));
      setResizingKey(null);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setColWidths((prev) => {
        const nextTab = { ...(prev[tab] || {}), [colKey]: finalW };
        try {
          localStorage.setItem(`${COL_WIDTHS_PREFIX}${tab}`, JSON.stringify(nextTab));
        } catch {
          // ignore
        }
        return { ...prev, [tab]: nextTab };
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const resetColWidths = () => {
    setColWidths((prev) => {
      const next = { ...prev };
      delete next[tab];
      return next;
    });
    try {
      localStorage.removeItem(`${COL_WIDTHS_PREFIX}${tab}`);
    } catch {
      // ignore
    }
  };

  const allRows = rowsFor(tab);
  const query = q.trim().toLowerCase();
  const baseSearchedRows = query
    ? allRows.filter((r) => orderedCols.some((col) => String(col.value(r) ?? "").toLowerCase().includes(query)))
    : allRows;

  // Apply column header multi-select filters
  const headerFilterCount = Object.values(headerFilters).filter((arr) => arr && arr.length > 0).length;
  const rows = headerFilterCount
    ? baseSearchedRows.filter((r) => {
        for (const [colKey, selected] of Object.entries(headerFilters)) {
          if (!selected || selected.length === 0) continue;
          const col = orderedCols.find((c) => c.key === colKey);
          if (!col || !col.filterValues) continue;
          const vals = col.filterValues(r);
          if (!vals.some((v) => selected.includes(v))) return false;
        }
        return true;
      })
    : baseSearchedRows;

  const activeFilterCount = [
    query,
    range !== "all" ? range : "",
    projectIds.length,
    ownerNames.length,
    caseIds.length,
    links.length,
    statuses.length,
    sessions.length,
    headerFilterCount,
  ].filter(Boolean).length;

  async function exportAll() {
    setBusy(true);
    try {
      const sheets: SheetSpec[] = VISIBLE_TABS.map((k) => {
        const cs = orderedColsFor(k).visible;
        return {
          name: TITLES[k].tab,
          columns: cs.map((x, i) => ({ header: x.header, key: `c${i}`, width: x.width })),
          rows: rowsFor(k).map((r) => Object.fromEntries(cs.map((x, i) => [`c${i}`, x.value(r)]))),
        };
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

      {/* Header tabs & top actions */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" className="flex gap-1 overflow-x-auto pb-0.5">
          {VISIBLE_TABS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => selectTab(k)}
              className={`inline-flex h-[var(--control-h,36px)] shrink-0 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors ${
                tab === k
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface text-subtle hover:bg-surface-hover"
              }`}
            >
              {TITLES[k].tab} ({rowsFor(k).length})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={projectIds.length === 1 ? `/liaison/timeline?project=${encodeURIComponent(projectIds[0])}` : "/liaison/timeline"}
            className="inline-flex h-[var(--control-h,36px)] items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-button)] border border-primary/35 bg-surface px-3.5 text-[13.5px] font-medium text-accent-soft-text shadow-xs transition-colors hover:border-primary/65 hover:bg-accent-soft/65"
          >
            <GanttChart className="h-4 w-4" aria-hidden />
            Open Timeline
          </Link>
          <Link
            href={`/liaison/milestones?returnTo=${encodeURIComponent(selfReturn)}`}
            className="inline-flex h-[var(--control-h,36px)] items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-button)] border border-primary/35 bg-surface px-3.5 text-[13.5px] font-medium text-accent-soft-text shadow-xs transition-colors hover:border-primary/65 hover:bg-accent-soft/65"
          >
            <Flag className="h-4 w-4" aria-hidden />
            Open Milestones
          </Link>
          <Popover.Root>
            <Popover.Trigger asChild>
              <AppButton type="button" size="md" variant="outline" leftIcon={<Columns3 className="h-4 w-4" />}>
                Columns
              </AppButton>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={6}
                className="z-[var(--z-popover)] w-72 rounded-xl border border-border bg-elevated p-3 shadow-lg outline-none"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12.5px] font-bold text-foreground">Customize columns</span>
                  <button
                    type="button"
                    onClick={resetCols}
                    className="text-[11.5px] font-semibold text-primary hover:underline"
                  >
                    Reset
                  </button>
                </div>
                <ul className="max-h-72 space-y-1 overflow-y-auto">
                  {orderedCols.map((col, idx) => {
                    const checked = !hiddenSet.has(col.key);
                    return (
                      <li
                        key={col.key}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface px-2 py-1.5 text-[12px]"
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCol(col.key)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span className="truncate font-medium text-foreground">{col.header}</span>
                        </label>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveCol(col.key, -1)}
                            aria-label={`Move ${col.header} up`}
                            className="rounded p-1 text-muted hover:bg-sunken hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === orderedCols.length - 1}
                            onClick={() => moveCol(col.key, 1)}
                            aria-label={`Move ${col.header} down`}
                            className="rounded p-1 text-muted hover:bg-sunken hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          {data.can_export && (
            <AppButton
              type="button"
              size="md"
              variant="outline"
              onClick={exportAll}
              isLoading={busy}
              leftIcon={<Download className="h-4 w-4" />}
            >
              Export to Excel
            </AppButton>
          )}
        </div>
      </div>

      {/* Filters bar (matches Performance > Daily Timeline > By Activity) */}
      <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3 shadow-xs">
        {tab === "daily" && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "7d", label: "7 days" },
                  { id: "30d", label: "30 days" },
                  { id: "90d", label: "90 days" },
                  { id: "this_month", label: "This month" },
                  { id: "custom", label: "Date range" },
                  { id: "all", label: "All dates" },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setRange(preset.id)}
                  className={`inline-flex h-[var(--control-h,36px)] items-center rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
                    range === preset.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface text-subtle hover:bg-surface-hover"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              {range === "this_month" && (
                <input
                  id="reports-month"
                  name="month"
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="h-[var(--control-h,36px)] rounded-md border border-border bg-surface px-2 text-[12.5px]"
                />
              )}
              {range === "custom" && (
                <div className="flex items-center gap-1.5">
                  <input
                    id="reports-from"
                    name="from"
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="h-[var(--control-h,36px)] rounded-md border border-border bg-surface px-2 text-[12.5px]"
                  />
                  <span className="text-[12px] text-muted">to</span>
                  <input
                    id="reports-to"
                    name="to"
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="h-[var(--control-h,36px)] rounded-md border border-border bg-surface px-2 text-[12.5px]"
                  />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <AppButton
                type="button"
                size="md"
                variant="outline"
                onClick={saveCurrentFilter}
                leftIcon={<BookmarkCheck className="h-4 w-4" />}
              >
                {savedNotice ? "Saved!" : "Save filter"}
              </AppButton>
              {activeFilterCount > 0 && (
                <AppButton
                  type="button"
                  size="md"
                  variant="outline"
                  onClick={resetFilters}
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                >
                  Reset
                </AppButton>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative block sm:col-span-2 lg:col-span-2 xl:col-span-2">
            <span className="sr-only">Search report rows</span>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <input
              id="reports-search"
              name="q"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Search ${TITLES[tab].tab.toLowerCase()}...`}
              className="h-[var(--control-h,36px)] w-full rounded-[var(--radius-button)] border border-border bg-surface pl-8 pr-3 text-[13.5px] text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          {tab === "daily" && (
            <>
              <MultiPick
                ariaLabel="Filter by project"
                allLabel="All projects"
                noun="projects"
                value={projectIds}
                onChange={setProjectIds}
                options={projectOptions}
              />
              <MultiPick
                ariaLabel="Filter by owner"
                allLabel="All owners"
                noun="owners"
                value={ownerNames}
                onChange={setOwnerNames}
                options={ownerOptions}
              />
              <MultiPick
                ariaLabel="Filter by linked level"
                allLabel="Any link"
                noun="links"
                value={links}
                onChange={setLinks}
                options={[
                  { id: "milestone", label: "Milestone" },
                  { id: "stage", label: "Stage" },
                  { id: "project", label: "Project only" },
                ]}
              />
              <MultiPick
                ariaLabel="Filter by status"
                allLabel="All statuses"
                noun="statuses"
                value={statuses}
                onChange={setStatuses}
                options={statusOptions}
              />
              <MultiPick
                ariaLabel="Filter by session"
                allLabel="All sessions"
                noun="sessions"
                value={sessions}
                onChange={setSessions}
                options={[
                  { id: "1st", label: "1st Half" },
                  { id: "2nd", label: "2nd Half" },
                  { id: "full", label: "Full Day" },
                ]}
              />
            </>
          )}

          {milestones.length > 0 && (
            <MultiPick
              ariaLabel="Filter by milestone"
              allLabel="All milestones"
              noun="milestones"
              value={caseIds}
              onChange={setCaseIds}
              options={milestones}
            />
          )}

          {tab === "stages" && (
            <label className="flex items-center gap-2 whitespace-nowrap px-1 text-[13px]">
              <input
                id="reports-only-late"
                name="onlyLate"
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={onlyLate}
                onChange={(e) => setOnlyLate(e.target.checked)}
              />
              Only stages behind plan
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
          <span>
            Showing <strong className="text-foreground">{rows.length}</strong> of {allRows.length} records
            {tab === "daily" && activeBounds.from && activeBounds.to
              ? ` · ${fmtDate(activeBounds.from)} to ${fmtDate(activeBounds.to)}`
              : ""}
          </span>
          <span>{TITLES[tab].note}</span>
        </div>
      </div>

      {/* Table */}
      {!rows.length ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState
            compact
            title={
              tab === "daily" && (query || activeFilterCount > 0)
                ? "No matching daily activities"
                : tab === "letters" && !query && caseIds.length === 0
                  ? "No letters awaiting reply right now"
                  : tab === "stages" && !query && caseIds.length === 0
                    ? "No stage delays to show"
                    : `No ${TITLES[tab].tab.toLowerCase()} to show`
            }
            action={
              (tab === "daily" && activeFilterCount > 0) || (tab !== "daily" && (query || caseIds.length > 0)) ? (
                <AppButton size="sm" variant="secondary" onClick={resetFilters}>
                  Reset filters
                </AppButton>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm md:block">
            {(headerFilterCount > 0 || (colWidths[tab] && Object.keys(colWidths[tab] || {}).length > 0)) && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-b border-border bg-sunken/40 px-3 py-1.5 text-[11.5px]">
                {headerFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setHeaderFilters({})}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 font-semibold text-primary hover:bg-accent-soft cursor-pointer"
                  >
                    <X className="h-3 w-3" /> Clear header filters ({headerFilterCount})
                  </button>
                )}
                {colWidths[tab] && Object.keys(colWidths[tab] || {}).length > 0 && (
                  <button
                    type="button"
                    onClick={resetColWidths}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 font-semibold text-muted hover:text-foreground cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset widths
                  </button>
                )}
              </div>
            )}
            <table className="w-max min-w-full table-fixed border-collapse text-left text-[13px]">
              <colgroup>
                {visibleCols.map((x) => {
                  const defaultW = x.pxWidth ?? Math.max(115, (x.width || 18) * 7);
                  const w = colWidths[tab]?.[x.key] ?? defaultW;
                  return <col key={x.key} style={{ width: `${w}px` }} />;
                })}
              </colgroup>
              <thead className="border-b border-border bg-sunken text-[12px] font-bold text-heading">
                <tr>
                  {visibleCols.map((x) => {
                    const defaultW = x.pxWidth ?? Math.max(115, (x.width || 18) * 7);
                    const activeVals = headerFilters[x.key] || [];
                    const hasFilter = activeVals.length > 0;
                    const uniqueOpts = x.filterValues
                      ? Array.from(new Set(baseSearchedRows.flatMap((row) => x.filterValues!(row)))).sort()
                      : [];
                    return (
                      <th
                        key={x.key}
                        draggable={resizingKey !== x.key}
                        onDragStart={() => setDragColKey(x.key)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => dropColOn(x.key)}
                        onDragEnd={() => setDragColKey(null)}
                        title="Drag header to reorder · Drag right edge to resize"
                        className={`relative select-none border-r border-border px-2.5 py-2.5 font-semibold last:border-r-0 ${
                          x.num ? "text-right" : ""
                        } ${dragColKey === x.key ? "bg-accent-soft opacity-70" : ""}`}
                      >
                        <div className={`flex items-center gap-1 min-w-0 ${x.num ? "justify-end" : "justify-between"}`}>
                          <span className="inline-flex min-w-0 cursor-grab items-center gap-1 active:cursor-grabbing">
                            <GripVertical className="h-3 w-3 shrink-0 text-muted/60" aria-hidden />
                            <span className="truncate">{x.header}</span>
                            {hasFilter && (
                              <span className="shrink-0 text-[10.5px] font-bold text-primary">
                                ({activeVals.length})
                              </span>
                            )}
                          </span>
                          {x.filterValues && (
                            <Popover.Root onOpenChange={(o) => { if (o) setHeaderFilterSearch(""); }}>
                              <Popover.Trigger asChild>
                                <button
                                  type="button"
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`Filter ${x.header}`}
                                  title={`Filter ${x.header}`}
                                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors cursor-pointer ${
                                    hasFilter
                                      ? "bg-primary text-primary-foreground"
                                      : "text-muted hover:bg-surface hover:text-primary"
                                  }`}
                                >
                                  <Filter className="h-3 w-3" />
                                </button>
                              </Popover.Trigger>
                              <Popover.Portal>
                                <Popover.Content
                                  side="bottom"
                                  align="end"
                                  sideOffset={6}
                                  className="z-[95] w-60 rounded-xl border border-border bg-elevated p-2.5 shadow-xl text-xs"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="mb-2 font-semibold text-foreground">
                                    {x.key === "hierarchy" ? "Filter status" : `Filter ${x.header}`}
                                  </div>
                                  <input
                                    id={`reports-hdr-search-${x.key}`}
                                    name={`headerFilterSearch-${x.key}`}
                                    type="text"
                                    value={headerFilterSearch}
                                    onChange={(e) => setHeaderFilterSearch(e.target.value)}
                                    placeholder="Search options…"
                                    className="mb-2 h-7 w-full rounded-md border border-border bg-surface px-2 text-xs text-foreground"
                                  />
                                  <div className="max-h-48 space-y-0.5 overflow-y-auto">
                                    {uniqueOpts
                                      .filter((opt) =>
                                        !headerFilterSearch.trim()
                                          ? true
                                          : opt.toLowerCase().includes(headerFilterSearch.trim().toLowerCase())
                                      )
                                      .map((opt) => {
                                        const checked = activeVals.includes(opt);
                                        return (
                                          <label
                                            key={opt}
                                            className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-sunken"
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={(e) => {
                                                setHeaderFilters((prev) => {
                                                  const cur = prev[x.key] || [];
                                                  const next = e.target.checked
                                                    ? Array.from(new Set([...cur, opt]))
                                                    : cur.filter((v) => v !== opt);
                                                  if (next.length === 0) {
                                                    const copy = { ...prev };
                                                    delete copy[x.key];
                                                    return copy;
                                                  }
                                                  return { ...prev, [x.key]: next };
                                                });
                                              }}
                                              className="h-3.5 w-3.5 accent-primary"
                                            />
                                            <span className="truncate text-foreground">{opt}</span>
                                          </label>
                                        );
                                      })}
                                  </div>
                                  {hasFilter && (
                                    <div className="mt-2 flex justify-end border-t border-border pt-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setHeaderFilters((prev) => {
                                            const copy = { ...prev };
                                            delete copy[x.key];
                                            return copy;
                                          })
                                        }
                                        className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                                      >
                                        Clear filter
                                      </button>
                                    </div>
                                  )}
                                </Popover.Content>
                              </Popover.Portal>
                            </Popover.Root>
                          )}
                        </div>
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          onMouseDown={(e) => startColResize(e, x.key, defaultW)}
                          onClick={(e) => e.stopPropagation()}
                          title="Drag to resize column"
                          className={`absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/40 ${
                            resizingKey === x.key ? "bg-primary/60" : ""
                          }`}
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) =>
                  tab === "daily" ? (
                    <tr
                      key={i}
                      onClick={() => openActivityModal(r as unknown as LiaisonReports["daily_activities"][number])}
                      className="cursor-pointer border-b border-border align-top transition-colors last:border-0 hover:bg-surface-hover"
                    >
                      {visibleCols.map((x) => (
                        <td
                          key={x.key}
                          className={`border-r border-border/50 px-2.5 py-2.5 align-top break-words last:border-r-0 ${
                            x.num ? "text-right tabular-nums" : ""
                          }`}
                        >
                          {x.cell ? x.cell(r) : x.value(r) || "—"}
                        </td>
                      ))}
                    </tr>
                  ) : (
                    <RowLink key={i} href={rowHref(r)} className="border-b border-border align-top last:border-0">
                      {visibleCols.map((x) => (
                        <td
                          key={x.key}
                          className={`border-r border-border/50 px-2.5 py-2.5 align-top break-words last:border-r-0 ${
                            x.num ? "text-right tabular-nums" : ""
                          }`}
                        >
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
            {rows.map((r, i) => {
              const cardContent = (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
                    <span className="font-semibold text-primary">{String(visibleCols[0]?.value(r) || "—")}</span>
                    {visibleCols[2] && (
                      <span className="font-medium text-foreground">
                        {visibleCols[2].cell ? visibleCols[2].cell(r) : visibleCols[2].value(r) || "—"}
                      </span>
                    )}
                  </div>
                  {visibleCols[1] && (
                    <div className="text-[13.5px] font-semibold text-heading">
                      {visibleCols[1].cell ? visibleCols[1].cell(r) : visibleCols[1].value(r) || "—"}
                    </div>
                  )}
                  <dl className="grid grid-cols-1 gap-1.5 pt-1 text-[12px] sm:grid-cols-2">
                    {visibleCols.slice(3).map((col) => (
                      <div key={col.key} className="min-w-0">
                        <dt className="text-muted">{col.header}</dt>
                        <dd className="break-words font-medium text-foreground tabular-nums">
                          {col.cell ? col.cell(r) : col.value(r) || "—"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
              return (
                <li key={i} className="rounded-xl border border-border bg-surface p-3 shadow-xs">
                  {tab === "daily" ? (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => openActivityModal(r as unknown as LiaisonReports["daily_activities"][number])}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openActivityModal(r as unknown as LiaisonReports["daily_activities"][number]);
                        }
                      }}
                      className="cursor-pointer"
                    >
                      {cardContent}
                    </div>
                  ) : (
                    <Link href={rowHref(r)} className="block">
                      {cardContent}
                    </Link>
                  )}
                </li>
              );
            })}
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
