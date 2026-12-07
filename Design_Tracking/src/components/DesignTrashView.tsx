"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RotateCcw, Search, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import {
  fetchDesignTrashAction,
  purgeDesignTrashBatchAction,
  restoreDesignTrashBatchAction,
  type DesignTrashBatchItem,
} from "@/lib/actions/design-trash";
import { designDate } from "../utils/designDate";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { EmptyState } from "@/components/ui/feedback/States";

/** Super-Admin-only Design & Tracking Trash Bin with full downstream cascade restore and permanent purge. */
export function DesignTrashView({
  onChanged,
}: {
  onChanged?: () => void | Promise<void>;
}) {
  const [items, setItems] = useState<DesignTrashBatchItem[]>([]);
  const [activeTab, setActiveTab] = useState<"TRASHED" | "PURGED">("TRASHED");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [busyBatchId, setBusyBatchId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchDesignTrashAction(activeTab);
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Could not load Design trash.");
      return;
    }
    setItems(res.items || []);
  }, [activeTab]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRestore = async (item: DesignTrashBatchItem) => {
    const ok = await confirmAction({
      title: `Restore "${item.drawingNumber}"?`,
      description:
        "Restores this drawing along with its trashed trackers, linked tasks, transmittals, RFIs, and deliverables.",
      confirmLabel: "Restore All",
    });
    if (!ok) return;
    setBusyBatchId(item.batchId);
    const res = await restoreDesignTrashBatchAction(item.batchId);
    setBusyBatchId(null);
    if (!res.success) {
      toast.error(res.error || "Restore failed.");
      return;
    }
    toast.success(`"${item.drawingNumber}" and linked references restored.`);
    await load();
    await onChanged?.();
  };

  const handlePurge = async (item: DesignTrashBatchItem) => {
    const ok = await confirmAction({
      title: `Move "${item.drawingNumber}" to Purged Records?`,
      description:
        "Purged records stay hidden everywhere in the app (and free up the drawing number) and remain accessible only in Purged Records until restored.",
      confirmLabel: "Move to Purged Records",
      tone: "danger",
    });
    if (!ok) return;
    setBusyBatchId(item.batchId);
    const res = await purgeDesignTrashBatchAction(item.batchId);
    setBusyBatchId(null);
    if (!res.success) {
      toast.error(res.error || "Purge failed.");
      return;
    }
    toast.success(`"${item.drawingNumber}" moved to Purged Records.`);
    await load();
    await onChanged?.();
  };

  const filtered = items.filter((it) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      it.drawingNumber.toLowerCase().includes(q) ||
      it.drawingTitle.toLowerCase().includes(q) ||
      it.projectName.toLowerCase().includes(q) ||
      it.reason.toLowerCase().includes(q)
    );
  });

  if (error) {
    return (
      <div className="rounded-lg border border-danger-border bg-danger-soft p-6 text-center space-y-2">
        <ShieldAlert className="h-8 w-8 mx-auto text-danger-text" />
        <p className="text-sm font-semibold text-danger-text">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Trash2 className="h-4 w-4 text-danger-text" />
            <span>
              {activeTab === "PURGED"
                ? `Purged Records (${items.length})`
                : `Design Drawing Trash (${items.length})`}
            </span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {activeTab === "PURGED"
              ? "Purged records remain hidden everywhere else in the system until restored here by a Super Admin."
              : "Super Admin recovery bin for soft-deleted drawings and their cascaded downstream records."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-sunken p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("TRASHED")}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                activeTab === "TRASHED"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Trash Bin
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("PURGED")}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                activeTab === "PURGED"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Purged Records
            </button>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search drawing code, title, reason…"
              className="w-full text-xs rounded-lg bg-surface border border-border pl-8 pr-3 py-1.5 text-foreground"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-muted-foreground">
          {activeTab === "PURGED" ? "Loading Purged Records…" : "Loading Design trash…"}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={activeTab === "PURGED" ? "No purged records" : "Design trash is empty"}
          description={
            activeTab === "PURGED"
              ? "Purged drawing batches appear exclusively here and stay hidden everywhere else until restored."
              : "Drawings trashed by a Super Admin appear here with their linked trackers, tasks, transmittals, RFIs, and deliverables."
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((it) => {
            const busy = busyBatchId === it.batchId;
            return (
              <div
                key={it.batchId}
                className="p-4 rounded-lg border border-border bg-surface shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{it.drawingNumber}</span>
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-sunken border border-border font-mono">
                      R{it.latestRevNo}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-warning-soft text-warning-text border border-warning-border font-semibold">
                      {it.statusAtDelete}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {it.projectName} · {it.disciplineName}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-foreground">{it.drawingTitle}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {activeTab === "PURGED" && it.purgedAt ? (
                      <>
                        Purged on {designDate(it.purgedAt)} · Originally trashed by{" "}
                        <span className="font-semibold text-foreground">{it.deletedByName}</span> on{" "}
                        {designDate(it.deletedAt)}
                      </>
                    ) : (
                      <>
                        Trashed by <span className="font-semibold text-foreground">{it.deletedByName}</span> on{" "}
                        {designDate(it.deletedAt)}
                      </>
                    )}
                    {it.reason ? ` · Reason: "${it.reason}"` : ""}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-sunken border border-border">
                      Trackers: {it.counts.trackers}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sunken border border-border">
                      Tasks: {it.counts.tasks}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sunken border border-border">
                      Transmittals: {it.counts.dmacTransmittals + it.counts.designTransmittals}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sunken border border-border">
                      RFIs: {it.counts.rfis}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sunken border border-border">
                      Deliverables: {it.counts.deliverables}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRestore(it)}
                    className="h-10 px-3.5 rounded-lg border border-border bg-surface hover:bg-sunken text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{busy ? "Working…" : "Restore"}</span>
                  </button>
                  {it.batchStatus === "TRASHED" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePurge(it)}
                      className="h-10 px-3.5 rounded-lg border border-danger-border bg-danger-soft hover:brightness-95 text-danger-text text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Purge</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
