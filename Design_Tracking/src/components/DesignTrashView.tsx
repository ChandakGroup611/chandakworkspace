"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckSquare, RotateCcw, Search, ShieldAlert, Trash2, X } from "lucide-react";
import { toast } from "react-toastify";
import {
  bulkPurgeDesignTrashBatchesAction,
  bulkRestoreDesignTrashBatchesAction,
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
  const [bulkBusy, setBulkBusy] = useState<"restore" | "purge" | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchDesignTrashAction(activeTab);
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Could not load Design trash.");
      return;
    }
    const nextItems = res.items || [];
    setItems(nextItems);
    const validIds = new Set(nextItems.map((it) => it.batchId));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
      });
      return next;
    });
  }, [activeTab]);

  useEffect(() => {
    setSelectedIds(new Set());
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.drawingNumber.toLowerCase().includes(q) ||
        it.drawingTitle.toLowerCase().includes(q) ||
        it.projectName.toLowerCase().includes(q) ||
        it.reason.toLowerCase().includes(q)
    );
  }, [items, query]);

  const filteredIds = useMemo(() => filtered.map((it) => it.batchId), [filtered]);
  const selectedCount = selectedIds.size;
  const selectedFilteredCount = useMemo(
    () => filteredIds.reduce((acc, id) => (selectedIds.has(id) ? acc + 1 : acc), 0),
    [filteredIds, selectedIds]
  );
  const allFilteredSelected =
    filteredIds.length > 0 && selectedFilteredCount === filteredIds.length;
  const someFilteredSelected =
    selectedFilteredCount > 0 && selectedFilteredCount < filteredIds.length;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const isBusy = busyBatchId !== null || bulkBusy !== null;

  const toggleItem = (batchId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(batchId)) next.delete(batchId);
      else next.add(batchId);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const handleClearAll = () => {
    setSelectedIds(new Set());
  };

  const handleToggleMaster = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      handleSelectAll();
    }
  };

  const handleRestore = async (item: DesignTrashBatchItem) => {
    const ok = await confirmAction({
      title: `Restore "${item.drawingNumber}"?`,
      description:
        "Restores this drawing along with its trashed trackers, linked tasks, transmittals, RFIs, and deliverables.",
      confirmLabel: "Restore all",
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
      title: `Move "${item.drawingNumber}" to purged records?`,
      description:
        "Purged records stay hidden everywhere in the app (and free up the drawing number) and remain accessible only in purged records until restored.",
      confirmLabel: "Move to purged records",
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
    toast.success(`"${item.drawingNumber}" moved to purged records.`);
    await load();
    await onChanged?.();
  };

  const handleBulkRestore = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const label = ids.length === 1 ? "1 drawing" : `${ids.length} drawings`;
    const ok = await confirmAction({
      title: `Restore ${label}?`,
      description:
        "Restores the selected drawings along with their trashed trackers, linked tasks, transmittals, RFIs, and deliverables.",
      confirmLabel: `Restore ${label}`,
    });
    if (!ok) return;
    setBulkBusy("restore");
    const res = await bulkRestoreDesignTrashBatchesAction(ids);
    setBulkBusy(null);

    if (res.restoredCount > 0) {
      toast.success(
        `${res.restoredCount} ${res.restoredCount === 1 ? "drawing" : "drawings"} restored.`
      );
    }
    if (res.failed.length > 0) {
      const firstErr = res.failed[0].error;
      toast.error(
        `${res.failed.length} ${res.failed.length === 1 ? "drawing" : "drawings"} could not be restored: ${firstErr}`
      );
      setSelectedIds(new Set(res.failed.map((f) => f.batchId)));
    } else if (!res.success) {
      toast.error(res.error || "Bulk restore failed.");
    } else {
      setSelectedIds(new Set());
    }

    if (res.restoredCount > 0) {
      await load();
      await onChanged?.();
    }
  };

  const handleBulkPurge = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const label = ids.length === 1 ? "1 drawing" : `${ids.length} drawings`;
    const ok = await confirmAction({
      title: `Move ${label} to purged records?`,
      description:
        "Purged records stay hidden everywhere in the app (and free up their drawing numbers) and remain accessible only in purged records until restored.",
      confirmLabel: `Purge ${label}`,
      tone: "danger",
    });
    if (!ok) return;
    setBulkBusy("purge");
    const res = await bulkPurgeDesignTrashBatchesAction(ids);
    setBulkBusy(null);

    if (res.purgedCount > 0) {
      toast.success(
        `${res.purgedCount} ${res.purgedCount === 1 ? "drawing" : "drawings"} moved to purged records.`
      );
    }
    if (res.failed.length > 0) {
      const firstErr = res.failed[0].error;
      toast.error(
        `${res.failed.length} ${res.failed.length === 1 ? "drawing" : "drawings"} could not be purged: ${firstErr}`
      );
      setSelectedIds(new Set(res.failed.map((f) => f.batchId)));
    } else if (!res.success) {
      toast.error(res.error || "Bulk purge failed.");
    } else {
      setSelectedIds(new Set());
    }

    if (res.purgedCount > 0) {
      await load();
      await onChanged?.();
    }
  };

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
                ? `Purged records (${items.length})`
                : `Design drawing trash (${items.length})`}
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
              disabled={isBusy}
              onClick={() => setActiveTab("TRASHED")}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                activeTab === "TRASHED"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Trash bin
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setActiveTab("PURGED")}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                activeTab === "PURGED"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Purged records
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

      {!loading && filtered.length > 0 && (
        <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 min-h-10 sm:min-h-8 pr-1 cursor-pointer select-none text-xs font-medium text-foreground">
              <input
                ref={selectAllCheckboxRef}
                type="checkbox"
                checked={allFilteredSelected}
                disabled={isBusy}
                onChange={handleToggleMaster}
                aria-label="Select all visible drawings"
                className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
              />
              <span className="tabular-nums">
                {selectedCount > 0
                  ? `${selectedCount} of ${items.length} selected`
                  : `${filtered.length} ${filtered.length === 1 ? "drawing" : "drawings"}`}
              </span>
            </label>

            {!allFilteredSelected && (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSelectAll}
                className="h-10 sm:h-8 px-3 rounded-lg border border-border bg-surface hover:bg-sunken text-xs font-medium text-foreground inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>Select all</span>
              </button>
            )}

            {selectedCount > 0 && (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleClearAll}
                className="h-10 sm:h-8 px-3 rounded-lg border border-border bg-surface hover:bg-sunken text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
                <span>Clear all</span>
              </button>
            )}
          </div>

          {selectedCount > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleBulkRestore}
                className="h-10 sm:h-8 px-3.5 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text hover:opacity-95 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>
                  {bulkBusy === "restore"
                    ? "Restoring…"
                    : `Restore selected (${selectedCount})`}
                </span>
              </button>
              {activeTab === "TRASHED" && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleBulkPurge}
                  className="h-10 sm:h-8 px-3.5 rounded-lg border border-danger-border bg-danger-soft hover:brightness-95 text-danger-text text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {bulkBusy === "purge"
                      ? "Deleting…"
                      : `Delete selected (${selectedCount})`}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-xs text-muted-foreground">
          {activeTab === "PURGED" ? "Loading purged records…" : "Loading Design trash…"}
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
            const busy = busyBatchId === it.batchId || bulkBusy !== null;
            const checked = selectedIds.has(it.batchId);
            return (
              <div
                key={it.batchId}
                className={`p-4 rounded-lg border shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                  checked
                    ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                    : "border-border bg-surface"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <label className="inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 -m-2 sm:-m-1 shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isBusy}
                      onChange={() => toggleItem(it.batchId)}
                      aria-label={`Select ${it.drawingNumber}`}
                      className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                    />
                  </label>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">{it.drawingNumber}</span>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-sunken border border-border font-mono">
                        R{it.latestRevNo}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-warning-soft text-warning-text border border-warning-border font-semibold">
                        {it.statusAtDelete}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {it.projectName} · {it.disciplineName}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-foreground">{it.drawingTitle}</div>
                    <div className="text-xs text-muted-foreground">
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
                    <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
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
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRestore(it)}
                    className="h-10 px-3.5 rounded-lg border border-border bg-surface hover:bg-sunken text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{busyBatchId === it.batchId ? "Working…" : "Restore"}</span>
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
