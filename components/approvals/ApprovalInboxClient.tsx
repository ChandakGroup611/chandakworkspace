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
import { 
  Inbox, 
  Search, 
  FolderKanban, 
  FileText, 
  Car, 
  Clock, 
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading flex items-center gap-2">
            <Inbox className="h-6 w-6 text-theme-btn-primary" />
            Approval Inbox
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Centralized queue of sign-offs, reviews, and authorizations awaiting your review across modules.
          </p>
        </div>

        <div className="w-full sm:w-64">
          <AppInput
            placeholder="Search approvals..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search className="h-4 w-4 text-muted-foreground" />}
          />
        </div>
      </div>

      {/* Module Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
        {["ALL", "DUE_EXTENSION", "TASK_WORKFLOW", "REQUIREMENTS", "VEHICLE_DESK"].map((mod) => {
          const count = moduleCounts[mod] || 0;
          const label =
            mod === "ALL"
              ? "All Approvals"
              : mod === "DUE_EXTENSION"
              ? "Due-Date Extensions"
              : mod === "TASK_WORKFLOW"
              ? "Tasks & Extensions"
              : mod === "REQUIREMENTS"
              ? "UAT Sign-offs"
              : "Vehicle Dispatches";

          return (
            <button
              key={mod}
              type="button"
              onClick={() => setSelectedModule(mod)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                selectedModule === mod
                  ? "bg-foreground text-background font-semibold shadow-sm"
                  : "bg-surface border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{label}</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[11px] ${
                selectedModule === mod ? "bg-background text-foreground" : "bg-sunken text-muted-foreground"
              }`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Approvals Table */}
      <AppCard className="overflow-hidden p-0">
        {filteredItems.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground space-y-2">
            <Inbox className="h-8 w-8 text-muted-foreground/50 mx-auto" />
            <p className="font-medium text-foreground">No pending approvals</p>
            <p className="text-xs">Your inbox is clear. All reviews and sign-offs have been processed.</p>
          </div>
        ) : (
          <AppTable cardsOnPhone>
            <AppTableHeader>
              <AppTableRow>
                <AppTableHead className="w-36">Module</AppTableHead>
                <AppTableHead className="w-32">Identifier</AppTableHead>
                <AppTableHead>Request Title</AppTableHead>
                <AppTableHead className="w-36">Submitted By</AppTableHead>
                <AppTableHead className="w-32">Status</AppTableHead>
                <AppTableHead className="w-32">Submitted</AppTableHead>
                <AppTableHead className="w-48 text-right">Actions</AppTableHead>
              </AppTableRow>
            </AppTableHeader>
            <AppTableBody>
              {filteredItems.map((item) => {
                const Icon = MODULE_ICONS[item.module] || FolderKanban;

                return (
                  <AppTableRow key={`${item.module}:${item.id}`}>
                    <AppTableCell>
                      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <Icon className="h-4 w-4 text-theme-btn-primary shrink-0" />
                        <span>{item.moduleName}</span>
                      </div>
                    </AppTableCell>
                    <AppTableCell>
                      <code className="text-xs bg-sunken px-1.5 py-0.5 rounded font-mono text-muted-foreground">
                        {item.code || item.id.substring(0, 8)}
                      </code>
                    </AppTableCell>
                    <AppTableCell>
                      <Link
                        href={item.href}
                        className="font-medium text-sm text-foreground hover:text-theme-btn-primary hover:underline line-clamp-1"
                      >
                        {item.title}
                      </Link>
                      {(item.approverName || item.reason) && (
                        <div className="mt-0.5 text-[11.5px] text-muted-foreground line-clamp-1">
                          {item.approverName ? `Approver: ${item.approverName}` : ""}
                          {item.approverName && item.reason ? " · " : ""}
                          {item.reason ? `Reason: "${item.reason}"` : ""}
                        </div>
                      )}
                    </AppTableCell>
                    <AppTableCell className="text-xs text-muted-foreground">
                      {item.submittedBy}
                    </AppTableCell>
                    <AppTableCell>
                      <AppBadge variant="warning" className="text-[11px]">
                        {item.status}
                      </AppBadge>
                    </AppTableCell>
                    <AppTableCell className="text-xs text-muted-foreground">
                      <div className="flex items-center gap-1">
                        <Clock className="h-3 w-3 text-muted-foreground shrink-0" />
                        <span>{item.createdAt.split("T")[0]}</span>
                      </div>
                    </AppTableCell>
                    <AppTableCell className="text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {item.kind === "DUE_EXTENSION" && item.canDecide && (
                          <>
                            <input
                              type="date"
                              aria-label={`Approve until date for ${item.code || item.title}`}
                              value={approveDates[item.id] || item.requestedEndDate || ""}
                              min={item.currentEndDate || undefined}
                              onChange={(e) =>
                                setApproveDates((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              className="h-7 rounded border border-border bg-surface px-1.5 text-[11px] tabular-nums text-foreground"
                            />
                            <AppButton
                              type="button"
                              size="sm"
                              variant="primary"
                              disabled={decidingId === item.id}
                              onClick={() => handleExtensionDecision(item, "Approved")}
                              className="h-7 px-2 text-xs"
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
                              className="h-7 px-2 text-xs text-danger-text border-danger-border hover:bg-danger-soft"
                              leftIcon={<X className="h-3.5 w-3.5" />}
                            >
                              Reject
                            </AppButton>
                          </>
                        )}
                        <Link
                          href={item.href}
                          className="inline-flex items-center justify-center px-2.5 py-1 rounded-md text-xs font-medium border border-border bg-surface text-foreground hover:bg-surface-hover"
                        >
                          Review
                        </Link>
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
