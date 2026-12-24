"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import {
  ArrowRight,
  CalendarClock,
  Check,
  ExternalLink,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppCard } from "@/components/ui/AppCard";
import { AppInput } from "@/components/ui/AppInput";
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
  AppTableHead,
  AppTableHeader,
  AppTableRow,
} from "@/components/ui/AppTable";
import { decideModuleExtensionAction } from "@/lib/actions/extension-approvals";
import {
  diffExtDays,
  formatExtDate,
  type ExtensionEntityType,
  type ExtensionRequestItem,
} from "@/lib/tasks/extension-approvals-shared";
import { addDaysCalendar } from "@/lib/utils/date-extension";

type StatusTab = "Pending" | "Approved" | "Revised" | "Rejected" | "All";

const ENTITY_BADGE: Record<ExtensionEntityType, string> = {
  TASK: "Task",
  TICKET: "Ticket",
  REQUIREMENT: "Requirement",
};

function computeMinApproveDate(item: ExtensionRequestItem, todayStr: string): string {
  const curPlusOne = item.current_end_date ? addDaysCalendar(item.current_end_date, 1) : todayStr;
  return curPlusOne > todayStr ? curPlusOne : todayStr;
}

export default function ModuleExtensionApprovalsView({
  module,
  title,
  description,
  breadcrumbs,
  initialItems,
  todayStr,
  canEditPolicy,
  embedded = false,
}: {
  module: ExtensionEntityType;
  title?: string;
  description?: string;
  breadcrumbs?: { label: string; href?: string }[];
  initialItems: ExtensionRequestItem[];
  todayStr: string;
  canEditPolicy?: boolean;
  embedded?: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState<ExtensionRequestItem[]>(initialItems);
  const [statusTab, setStatusTab] = useState<StatusTab>("Pending");
  const [search, setSearch] = useState("");
  const [approveDates, setApproveDates] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [decidingId, setDecidingId] = useState<string | null>(null);

  React.useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let revised = 0;
    let rejected = 0;
    for (const it of items) {
      if (it.status === "Pending") pending += 1;
      else if (it.status === "Approved") approved += 1;
      else if (it.status === "Rejected") rejected += 1;
      if (it.status === "Approved" && it.date_modified_by_approver) revised += 1;
    }
    return { pending, approved, revised, rejected };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (statusTab === "Revised") {
        if (!(it.status === "Approved" && it.date_modified_by_approver)) return false;
      } else if (statusTab !== "All" && it.status !== statusTab) {
        return false;
      }
      if (!q) return true;
      return (
        it.entity_title.toLowerCase().includes(q) ||
        it.entity_code.toLowerCase().includes(q) ||
        it.requester_name.toLowerCase().includes(q) ||
        (it.entity_subtitle || "").toLowerCase().includes(q) ||
        (it.approver_name || "").toLowerCase().includes(q)
      );
    });
  }, [items, statusTab, search]);

  async function handleDecide(it: ExtensionRequestItem, decision: "Approved" | "Rejected") {
    const chosenDate = approveDates[it.id] || it.requested_end_date;
    const note = (notes[it.id] || "").trim();

    setDecidingId(it.id);
    try {
      const res = await decideModuleExtensionAction({
        requestId: it.id,
        decision,
        decisionNote: note || undefined,
        approvedEndDate: decision === "Approved" ? chosenDate : undefined,
      });
      if (res?.error) {
        toast.error(res.error);
        return;
      }

      const revised = decision === "Approved" && chosenDate !== it.requested_end_date;
      setItems((prev) =>
        prev.map((row) =>
          row.id === it.id
            ? {
                ...row,
                status: decision,
                approved_end_date: decision === "Approved" ? chosenDate : null,
                date_modified_by_approver: revised,
                decision_note: note || row.decision_note,
                can_decide: false,
              }
            : row
        )
      );

      if (decision === "Approved") {
        toast.success(
          revised
            ? `Approved with revised due date (${formatExtDate(chosenDate)}). Requester highlighted.`
            : `Extension approved until ${formatExtDate(chosenDate)}.`
        );
      } else {
        toast.success("Extension request rejected.");
      }
      router.refresh();
    } finally {
      setDecidingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div className="min-w-0 space-y-1">
            {breadcrumbs && breadcrumbs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {breadcrumbs.map((b, idx) => (
                  <React.Fragment key={b.label}>
                    {idx > 0 && <span>/</span>}
                    {b.href ? (
                      <Link href={b.href} className="hover:text-foreground hover:underline">
                        {b.label}
                      </Link>
                    ) : (
                      <span className="text-foreground font-medium">{b.label}</span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}
            <h1 className="flex items-center gap-2 text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading">
              <CalendarClock className="h-5 w-5 text-theme-btn-primary shrink-0" />
              <span>{title || "Due-date extension approvals"}</span>
            </h1>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {canEditPolicy && module === "TASK" && (
            <Link href="/settings/task-extension-policy">
              <AppButton type="button" variant="outline" size="sm" leftIcon={<Settings2 className="h-4 w-4" />}>
                Extension policy
              </AppButton>
            </Link>
          )}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusTab("Pending")}
          className={`text-left rounded-xl border p-3.5 transition-colors ${
            statusTab === "Pending"
              ? "border-warning-border bg-warning-soft/50"
              : "border-border bg-surface hover:bg-surface-hover"
          }`}
        >
          <div className="text-xs text-muted-foreground">Pending approval</div>
          <div className="mt-1 text-2xl font-semibold text-heading tabular-nums">{counts.pending}</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusTab("Approved")}
          className={`text-left rounded-xl border p-3.5 transition-colors ${
            statusTab === "Approved"
              ? "border-success-border bg-success-soft/45"
              : "border-border bg-surface hover:bg-surface-hover"
          }`}
        >
          <div className="text-xs text-muted-foreground">Approved</div>
          <div className="mt-1 text-2xl font-semibold text-heading tabular-nums">{counts.approved}</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusTab("Revised")}
          className={`text-left rounded-xl border p-3.5 transition-colors ${
            statusTab === "Revised"
              ? "border-info-border bg-info-soft/45"
              : "border-border bg-surface hover:bg-surface-hover"
          }`}
        >
          <div className="text-xs text-muted-foreground">Date revised by approver</div>
          <div className="mt-1 text-2xl font-semibold text-heading tabular-nums">{counts.revised}</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusTab("Rejected")}
          className={`text-left rounded-xl border p-3.5 transition-colors ${
            statusTab === "Rejected"
              ? "border-danger-border bg-danger-soft/45"
              : "border-border bg-surface hover:bg-surface-hover"
          }`}
        >
          <div className="text-xs text-muted-foreground">Rejected</div>
          <div className="mt-1 text-2xl font-semibold text-heading tabular-nums">{counts.rejected}</div>
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["Pending", "Approved", "Revised", "Rejected", "All"] as StatusTab[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusTab(st)}
              className={`min-h-9 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                statusTab === st
                  ? "border-theme-btn-primary bg-theme-btn-primary text-theme-btn-primary-text"
                  : "border-border bg-surface text-subtle hover:bg-surface-hover"
              }`}
            >
              {st === "Revised" ? "Revised by approver" : st}
            </button>
          ))}
        </div>
        <div className="w-full sm:w-64">
          <AppInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search code, title, requester..."
            leftIcon={<Search className="h-4 w-4 text-muted-foreground" />}
          />
        </div>
      </div>

      {/* Empty state */}
      {filtered.length === 0 ? (
        <AppCard className="py-12 text-center">
          <CalendarClock className="mx-auto h-8 w-8 text-muted-foreground/50" />
          <p className="mt-2 text-sm font-medium text-foreground">No extension requests in this view</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Switch status filters to review approved, revised, or rejected requests.
          </p>
        </AppCard>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block">
            <AppTableContainer>
              <AppTable>
                <AppTableHeader>
                  <AppTableRow>
                    <AppTableHead>Record</AppTableHead>
                    <AppTableHead>Requester &amp; tier</AppTableHead>
                    <AppTableHead>Original / current</AppTableHead>
                    <AppTableHead>Requested date</AppTableHead>
                    <AppTableHead>Approve until (editable)</AppTableHead>
                    <AppTableHead>Reason &amp; note</AppTableHead>
                    <AppTableHead className="text-right">Actions</AppTableHead>
                  </AppTableRow>
                </AppTableHeader>
                <AppTableBody>
                  {filtered.map((it) => {
                    const minApprove = computeMinApproveDate(it, todayStr);
                    const chosen = approveDates[it.id] || it.requested_end_date;
                    const isRevisedLive = chosen !== it.requested_end_date;
                    const baseOrig = it.original_end_date || it.current_end_date;
                    const liveTotalDays = baseOrig ? diffExtDays(baseOrig, chosen) : it.extension_days;
                    const vsReqDiff = diffExtDays(it.requested_end_date, chosen);
                    const isBusy = decidingId === it.id;

                    return (
                      <AppTableRow key={it.id}>
                        <AppTableCell className="max-w-[260px]">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <AppBadge variant="neutral">
                              {it.entity_subtitle || ENTITY_BADGE[module]}
                            </AppBadge>
                            <code className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                              {it.entity_code}
                            </code>
                          </div>
                          <Link
                            href={it.entity_href}
                            className="font-medium text-sm text-foreground hover:text-theme-btn-primary hover:underline line-clamp-2"
                          >
                            {it.entity_title}
                          </Link>
                        </AppTableCell>

                        <AppTableCell>
                          <div className="text-xs font-medium text-foreground">{it.requester_name}</div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            {it.approval_tier}
                            {it.approver_name ? ` · ${it.approver_name}` : ""}
                          </div>
                        </AppTableCell>

                        <AppTableCell className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                          {formatExtDate(it.current_end_date || it.original_end_date)}
                        </AppTableCell>

                        <AppTableCell className="whitespace-nowrap">
                          <div className="text-xs font-semibold text-foreground tabular-nums">
                            {formatExtDate(it.requested_end_date)}
                          </div>
                          <div className="text-[11px] font-medium text-warning-text tabular-nums">
                            +{it.extension_days}d
                          </div>
                        </AppTableCell>

                        <AppTableCell className="min-w-[190px]">
                          {it.status === "Pending" && it.can_decide ? (
                            <div className="space-y-1">
                              <input
                                type="date"
                                min={minApprove}
                                value={chosen}
                                onChange={(e) =>
                                  setApproveDates((prev) => ({ ...prev, [it.id]: e.target.value }))
                                }
                                aria-label={`Approve until date for ${it.entity_code}`}
                                className={`h-8 w-full rounded-md border px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring ${
                                  isRevisedLive
                                    ? "border-info-border bg-info-soft/45 font-semibold text-info-text"
                                    : "border-border bg-surface text-foreground"
                                }`}
                              />
                              <div
                                className={`text-[11px] tabular-nums ${
                                  isRevisedLive ? "font-semibold text-info-text" : "text-muted-foreground"
                                }`}
                              >
                                +{Math.max(0, liveTotalDays)}d
                                {isRevisedLive
                                  ? ` · Revised (${vsReqDiff > 0 ? "+" : ""}${vsReqDiff}d vs requested)`
                                  : " · As requested"}
                              </div>
                            </div>
                          ) : it.status === "Approved" ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-semibold text-foreground tabular-nums">
                                  {formatExtDate(it.approved_end_date || it.requested_end_date)}
                                </span>
                                {it.date_modified_by_approver ? (
                                  <AppBadge variant="info">Revised by approver</AppBadge>
                                ) : (
                                  <AppBadge variant="success">Approved</AppBadge>
                                )}
                              </div>
                              {it.date_modified_by_approver && (
                                <div className="text-[11px] text-muted-foreground tabular-nums">
                                  Requested: <span className="line-through">{formatExtDate(it.requested_end_date)}</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <AppBadge variant={it.status === "Rejected" ? "danger" : "warning"}>
                              {it.status}
                            </AppBadge>
                          )}
                        </AppTableCell>

                        <AppTableCell className="max-w-[230px]">
                          {it.reason && (
                            <div className="text-xs text-subtle line-clamp-2 mb-1">“{it.reason}”</div>
                          )}
                          {it.status === "Pending" && it.can_decide ? (
                            <input
                              type="text"
                              value={notes[it.id] || ""}
                              onChange={(e) => setNotes((prev) => ({ ...prev, [it.id]: e.target.value }))}
                              placeholder="Approver note (optional)..."
                              className="h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                          ) : (
                            it.decision_note && (
                              <div className="text-[11.5px] text-muted-foreground">
                                Note: {it.decision_note}
                              </div>
                            )
                          )}
                        </AppTableCell>

                        <AppTableCell className="text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {it.status === "Pending" && it.can_decide && (
                              <>
                                <AppButton
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => handleDecide(it, "Rejected")}
                                  className="text-danger-text border-danger-border hover:bg-danger-soft"
                                  leftIcon={<X className="h-3.5 w-3.5" />}
                                >
                                  Reject
                                </AppButton>
                                <AppButton
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  disabled={isBusy}
                                  isLoading={isBusy}
                                  onClick={() => handleDecide(it, "Approved")}
                                  leftIcon={<Check className="h-3.5 w-3.5" />}
                                >
                                  Approve
                                </AppButton>
                              </>
                            )}
                            <Link
                              href={it.entity_href}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-surface-hover"
                            >
                              <span>Open</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </div>
                        </AppTableCell>
                      </AppTableRow>
                    );
                  })}
                </AppTableBody>
              </AppTable>
            </AppTableContainer>
          </div>

          {/* Mobile Card List (< 768px) */}
          <div className="space-y-3 md:hidden">
            {filtered.map((it) => {
              const minApprove = computeMinApproveDate(it, todayStr);
              const chosen = approveDates[it.id] || it.requested_end_date;
              const isRevisedLive = chosen !== it.requested_end_date;
              const vsReqDiff = diffExtDays(it.requested_end_date, chosen);
              const isBusy = decidingId === it.id;

              return (
                <AppCard key={it.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <AppBadge variant="neutral">{it.entity_subtitle || ENTITY_BADGE[module]}</AppBadge>
                      <code className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {it.entity_code}
                      </code>
                    </div>
                    <AppBadge
                      variant={
                        it.status === "Approved"
                          ? it.date_modified_by_approver
                            ? "info"
                            : "success"
                          : it.status === "Rejected"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {it.status === "Approved" && it.date_modified_by_approver
                        ? "Revised by approver"
                        : it.status}
                    </AppBadge>
                  </div>

                  <div>
                    <Link
                      href={it.entity_href}
                      className="text-sm font-semibold text-foreground hover:text-theme-btn-primary hover:underline"
                    >
                      {it.entity_title}
                    </Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {it.requester_name} · {it.approval_tier}
                      {it.approver_name ? ` (${it.approver_name})` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sunken/50 px-3 py-2 text-xs tabular-nums">
                    <span className="text-muted-foreground">
                      Current: {formatExtDate(it.current_end_date || it.original_end_date)}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="font-semibold text-foreground">
                      Requested: {formatExtDate(it.requested_end_date)} (+{it.extension_days}d)
                    </span>
                  </div>

                  {it.reason && <p className="text-xs text-subtle">Reason: “{it.reason}”</p>}

                  {it.status === "Pending" && it.can_decide ? (
                    <div className="space-y-2.5 border-t border-border pt-2.5">
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-subtle">
                          Approve until (editable)
                        </label>
                        <input
                          type="date"
                          min={minApprove}
                          value={chosen}
                          onChange={(e) =>
                            setApproveDates((prev) => ({ ...prev, [it.id]: e.target.value }))
                          }
                          className={`min-h-11 w-full rounded-md border px-3 text-base sm:text-xs tabular-nums ${
                            isRevisedLive
                              ? "border-info-border bg-info-soft/45 font-semibold text-info-text"
                              : "border-border bg-surface text-foreground"
                          }`}
                        />
                        {isRevisedLive && (
                          <div className="text-xs font-semibold text-info-text tabular-nums">
                            Revised ({vsReqDiff > 0 ? "+" : ""}{vsReqDiff}d vs requested)
                          </div>
                        )}
                      </div>

                      <input
                        type="text"
                        value={notes[it.id] || ""}
                        onChange={(e) => setNotes((prev) => ({ ...prev, [it.id]: e.target.value }))}
                        placeholder="Approver note (optional)..."
                        className="min-h-11 w-full rounded-md border border-border bg-surface px-3 text-base sm:text-xs text-foreground placeholder:text-muted-foreground"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <AppButton
                          type="button"
                          variant="primary"
                          className="min-h-11 flex-1"
                          disabled={isBusy}
                          isLoading={isBusy}
                          onClick={() => handleDecide(it, "Approved")}
                          leftIcon={<Check className="h-4 w-4" />}
                        >
                          Approve
                        </AppButton>
                        <AppButton
                          type="button"
                          variant="outline"
                          className="min-h-11 flex-1 text-danger-text border-danger-border hover:bg-danger-soft"
                          disabled={isBusy}
                          onClick={() => handleDecide(it, "Rejected")}
                          leftIcon={<X className="h-4 w-4" />}
                        >
                          Reject
                        </AppButton>
                        <Link
                          href={it.entity_href}
                          className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground"
                        >
                          Open
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                      <span className="text-muted-foreground">
                        {it.status === "Approved"
                          ? `Final: ${formatExtDate(it.approved_end_date || it.requested_end_date)}`
                          : it.decision_note || it.status}
                      </span>
                      <Link
                        href={it.entity_href}
                        className="inline-flex min-h-10 items-center gap-1 rounded-md border border-border bg-surface px-3 font-medium text-foreground"
                      >
                        <span>Open record</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  )}
                </AppCard>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
