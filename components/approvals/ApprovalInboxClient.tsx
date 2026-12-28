"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { AppCard } from "@/components/ui/AppCard";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppTable, AppTableHeader, AppTableRow, AppTableHead, AppTableBody, AppTableCell } from "@/components/ui/AppTable";
import { ApprovalItem } from "@/lib/actions/approvals";
import { decideModuleExtensionAction } from "@/lib/actions/extension-approvals";
import { formatDate } from "@/components/ui/data";
import { cn } from "@/lib/utils";
import { 
  Inbox, 
  Search, 
  FolderKanban, 
  FileText, 
  Car, 
  Check,
  X
} from "lucide-react";

interface ApprovalInboxClientProps {
  initialItems: ApprovalItem[];
}

const MODULE_ICONS: Record<string, any> = {
  TASK_WORKFLOW: FolderKanban,
  REQUIREMENTS: FileText,
  VEHICLE_DESK: Car,
};

export default function ApprovalInboxClient({ initialItems }: ApprovalInboxClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<ApprovalItem[]>(initialItems);
  const [selectedModule, setSelectedModule] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [approveDates, setApproveDates] = useState<Record<string, string>>({});

  const handleExtensionDecision = async (item: ApprovalItem, decision: "Approved" | "Rejected") => {
    if (!item.requestId) return;
    setDecidingId(item.id);
    try {
      const chosenDate = approveDates[item.id] || item.requestedEndDate;
      const res = await decideModuleExtensionAction({
        requestId: item.requestId,
        decision,
        approvedEndDate: decision === "Approved" ? chosenDate : undefined,
      });
      if (res?.error) {
        toast.error(res.error);
        return;
      }
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      toast.success(
        decision === "Approved" && chosenDate && chosenDate !== item.requestedEndDate
          ? `Due-date extension approved (${chosenDate}, revised).`
          : `Due-date extension ${decision.toLowerCase()}.`
      );
      router.refresh();
    } finally {
      setDecidingId(null);
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchMod =
        selectedModule === "ALL" ||
        (selectedModule === "DUE_EXTENSION"
          ? item.kind === "DUE_EXTENSION"
          : item.module === selectedModule);
      const matchSearch =
        searchQuery === "" ||
        item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.code || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.submittedBy.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.approverName || "").toLowerCase().includes(searchQuery.toLowerCase());
      return matchMod && matchSearch;
    });
  }, [items, selectedModule, searchQuery]);

  const moduleCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: items.length, DUE_EXTENSION: 0 };
    for (const it of items) {
      counts[it.module] = (counts[it.module] || 0) + 1;
      if (it.kind === "DUE_EXTENSION") counts.DUE_EXTENSION += 1;
    }
    return counts;
  }, [items]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.01em] text-heading">Approval inbox</h1>
          <p className="mt-1 text-[13px] text-muted">Everything waiting for your decision, from every module.</p>
        </div>
        <div className="w-full sm:w-72">
          <AppInput
            placeholder="Search by code, title or person"
            aria-label="Search approvals"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search className="h-4 w-4 text-muted" />}
          />
        </div>
      </div>

      {/* Tabs by kind; the open one is highlighted */}
      <div role="tablist" aria-label="Approval type" className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-1.5 shadow-xs">
        {["ALL", "DUE_EXTENSION", "TASK_WORKFLOW", "REQUIREMENTS", "VEHICLE_DESK"].map((mod) => {
          const count = moduleCounts[mod] || 0;
          const label =
            mod === "ALL" ? "All"
            : mod === "DUE_EXTENSION" ? "Due-date extensions"
            : mod === "TASK_WORKFLOW" ? "Tasks"
            : mod === "REQUIREMENTS" ? "UAT sign-offs"
            : "Vehicle trips";
          const on = selectedModule === mod;
          return (
            <button
              key={mod}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setSelectedModule(mod)}
              className={cn(
                "inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-[13px] transition-colors",
                on ? "bg-accent-soft font-semibold text-accent-soft-text" : "text-subtle hover:bg-surface-hover hover:text-foreground"
              )}
            >
              <span>{label}</span>
              <span className={cn(
                "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular",
                on ? "bg-primary text-primary-foreground" : "bg-sunken text-subtle"
              )}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <AppCard className="overflow-hidden p-0">
        {filteredItems.length === 0 ? (
          <div className="space-y-2 py-12 text-center text-sm text-muted">
            <Inbox className="mx-auto h-8 w-8 text-muted/50" aria-hidden />
            <p className="font-medium text-foreground">Nothing waiting for you</p>
            <p className="text-xs">New requests for your decision will show here.</p>
          </div>
        ) : (
          <AppTable cardsOnPhone>
            <AppTableHeader>
              <AppTableRow>
                <AppTableHead>Request</AppTableHead>
                <AppTableHead>Module</AppTableHead>
                <AppTableHead>Raised by</AppTableHead>
                <AppTableHead className="whitespace-nowrap">Waiting since</AppTableHead>
                <AppTableHead>Status</AppTableHead>
                <AppTableHead>Your decision</AppTableHead>
              </AppTableRow>
            </AppTableHeader>
            <AppTableBody>
              {filteredItems.map((item) => {
                const Icon = MODULE_ICONS[item.module] || FolderKanban;
                const isExt = item.kind === "DUE_EXTENSION";
                const title = isExt ? item.title.replace(/\s*\(\+\d+d -> [^)]*\)\s*$/, "") : item.title;
                const waitDays = Math.max(0, Math.floor((Date.now() - new Date(item.createdAt).getTime()) / 86400000));
                return (
                  <AppTableRow key={`${item.module}:${item.id}`} className="align-top">
                    <AppTableCell className="min-w-[240px] align-top">
                      <div className="text-[12px] text-muted tabular">{item.code || item.id.substring(0, 8)}</div>
                      <Link href={item.href} className="mt-0.5 block text-[14px] font-semibold text-foreground hover:text-primary hover:underline">
                        {title}
                      </Link>
                      <div className="mt-1.5 space-y-0.5 text-[12.5px] text-subtle">
                        {isExt && (item.currentEndDate || item.requestedEndDate) && (
                          <div>
                            Due date{" "}
                            <span className="font-semibold text-foreground tabular">
                              {formatDate(item.currentEndDate)} → {formatDate(item.requestedEndDate)}
                            </span>
                            {item.extensionDays ? ` (+${item.extensionDays} ${item.extensionDays === 1 ? "day" : "days"})` : ""}
                          </div>
                        )}
                        {item.reason && <div>Reason: {item.reason}</div>}
                        {item.approverName && <div>Approver: {item.approverName}</div>}
                      </div>
                    </AppTableCell>
                    <AppTableCell className="align-top">
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-foreground">
                        <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                        {sentence(item.moduleName)}
                      </span>
                    </AppTableCell>
                    <AppTableCell className="align-top text-[13px] text-foreground">{item.submittedBy}</AppTableCell>
                    <AppTableCell className="align-top">
                      <div className="whitespace-nowrap text-[13px] text-foreground tabular">{formatDate(item.createdAt)}</div>
                      <div className="text-[12px] text-muted">{waitDays === 0 ? "Today" : `${waitDays} ${waitDays === 1 ? "day" : "days"}`}</div>
                    </AppTableCell>
                    <AppTableCell className="align-top">
                      <AppBadge variant="warning">{sentence(item.status)}</AppBadge>
                    </AppTableCell>
                    <AppTableCell className="align-top">
                      <div className="flex w-full flex-col gap-2 sm:w-52">
                        {isExt && item.canDecide && (
                          <>
                            <label className="flex flex-col gap-1 text-[12px] text-muted">
                              Approve until
                              <input
                                type="date"
                                aria-label={`Approve until date for ${item.code || item.title}`}
                                value={approveDates[item.id] || item.requestedEndDate || ""}
                                min={item.currentEndDate || undefined}
                                onChange={(e) =>
                                  setApproveDates((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                                className="h-9 w-full rounded-lg border border-border-strong bg-surface px-2.5 text-[13px] tabular text-foreground"
                              />
                            </label>
                          </>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {isExt && item.canDecide && (
                            <>
                              <AppButton
                                type="button"
                                size="sm"
                                variant="primary"
                                disabled={decidingId === item.id}
                                onClick={() => handleExtensionDecision(item, "Approved")}
                                className="flex-1"
                                leftIcon={<Check className="h-3.5 w-3.5" />}
                              >
                                Approve
                              </AppButton>
                              <AppButton
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={decidingId === item.id}
                                onClick={() => handleExtensionDecision(item, "Rejected")}
                                className="flex-1 border-danger-border text-danger-text hover:bg-danger-soft"
                                leftIcon={<X className="h-3.5 w-3.5" />}
                              >
                                Reject
                              </AppButton>
                            </>
                          )}
                          <Link
                            href={item.href}
                            className="inline-flex h-8 basis-full items-center justify-center rounded-lg border border-border bg-surface px-3 text-[13px] font-medium text-foreground hover:bg-surface-hover"
                          >
                            Review
                          </Link>
                        </div>
                      </div>
                    </AppTableCell>
                  </AppTableRow>
                );
              })}
            </AppTableBody>
          </AppTable>
        )}
      </AppCard>
    </div>
  );
}

/** Sentence case for labels that arrive in capitals, e.g. "MANAGER Approval" -> "Manager approval". */
function sentence(v: string | undefined | null) {
  const t = String(v || "").trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}
