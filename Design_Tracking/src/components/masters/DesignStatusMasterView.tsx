"use client";
/* ui-audit-allow hex-literal: HTML5 color input expects #rrggbb hex string default state */

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useState } from "react";
import { Activity, Check, Edit2, Plus, Trash2, X } from "lucide-react";
import { toast } from "react-toastify";
import {
  deleteDesignStatusAction,
  fetchDesignStatusesAction,
  saveDesignStatusAction,
  type DesignStatusMasterRow,
  type DesignStatusScope,
} from "@/lib/actions/design-masters";
import { confirmAction } from "@/components/ui/feedback/confirm";

const inputCls =
  "w-full text-xs rounded-lg bg-surface border border-border px-2.5 py-1.5 text-foreground";

const SCOPES: { id: DesignStatusScope; label: string }[] = [
  { id: "DRAWING", label: "Drawing register" },
  { id: "TRANSMITTAL", label: "Transmittals" },
  { id: "RFI", label: "RFIs" },
];

/** Dedicated Design & Tracking Status Master independent from Chandak Workspace status_master. */
export function DesignStatusMasterView() {
  const [scopeTab, setScopeTab] = useState<DesignStatusScope>("DRAWING");
  const [statuses, setStatuses] = useState<DesignStatusMasterRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState("#3B82F6");
  const [isDefault, setIsDefault] = useState(false);
  const [isTerminal, setIsTerminal] = useState(false);
  const [sortOrder, setSortOrder] = useState(10);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchDesignStatusesAction(true);
    setLoading(false);
    if (!res.success) {
      toast.error(res.error || "Could not load Design statuses.");
      return;
    }
    setStatuses(res.statuses || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setCode("");
    setName("");
    setColor("#3B82F6");
    setIsDefault(false);
    setIsTerminal(false);
    setSortOrder(10);
    setIsActive(true);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) {
      toast.error("Status label is required.");
      return;
    }
    setSaving(true);
    const res = await saveDesignStatusAction({
      id: editingId || undefined,
      scope: scopeTab,
      code: code.trim() || name.trim(),
      name: name.trim(),
      color,
      isDefault,
      isTerminal,
      sortOrder,
      isActive,
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not save status.");
      return;
    }
    toast.success(editingId ? "Status updated." : "Status created.");
    resetForm();
    load();
  };

  const handleDelete = async (row: DesignStatusMasterRow) => {
    const ok = await confirmAction({
      title: `Remove "${row.name}"?`,
      description: "Deactivates this Design status for new workflows.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    const res = await deleteDesignStatusAction(row.id);
    if (!res.success) {
      toast.error(res.error || "Could not remove status.");
      return;
    }
    toast.success("Status removed.");
    load();
  };

  const scopedRows = statuses.filter((s) => s.scope === scopeTab);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <span>Design &amp; Tracking Status Master</span>
          </h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            Dedicated status stages for Drawings, Transmittals, and RFIs inside Design &amp; Tracking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setScopeTab(s.id);
                resetForm();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border ${
                scopeTab === s.id
                  ? "bg-accent-soft text-accent-soft-text border-border-active"
                  : "bg-surface text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              {s.label} ({statuses.filter((st) => st.scope === s.id).length})
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="p-3.5 rounded-lg border border-border bg-surface-elevated/40 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="text-xs font-semibold text-muted-foreground block mb-1">Code *</label>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
            placeholder="UNDER_REVIEW"
            className={`${inputCls} font-mono`}
          />
        </div>
        <div className="lg:col-span-2">
          <label className="text-xs font-semibold text-muted-foreground block mb-1">Status Label *</label>
          <input
            value={name}
            onChange={(e) => {
              const v = e.target.value;
              setName(v);
              if (!editingId && !code) {
                setCode(v.toUpperCase().replace(/[^A-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32));
              }
            }}
            placeholder="Under review"
            className={inputCls}
            required
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-muted-foreground block mb-1">Badge Color &amp; Order</label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Status color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-8 w-10 rounded border border-border bg-surface cursor-pointer"
            />
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(Number(e.target.value) || 10)}
              className={inputCls}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 pb-1 text-xs">
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
            <span>Default</span>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={isTerminal} onChange={(e) => setIsTerminal(e.target.checked)} />
            <span>Terminal</span>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active</span>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 h-9 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {editingId ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{saving ? "Saving…" : editingId ? "Update" : "Add Status"}</span>
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="h-9 px-2.5 rounded-lg border border-border bg-surface text-xs"
              aria-label="Cancel edit"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </form>

      {loading ? (
        <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading Design statuses…" /></div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-xs text-left">
            <thead className="bg-sunken/60 border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 font-semibold">Code</th>
                <th className="px-3 py-2 font-semibold">Flags</th>
                <th className="px-3 py-2 font-semibold">Order</th>
                <th className="px-3 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {scopedRows.map((s) => (
                <tr key={s.id} className="hover:bg-sunken/30">
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span>{s.name}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{s.code}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {s.isDefault && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-info-soft text-info-text border border-info-border">
                          Default
                        </span>
                      )}
                      {s.isTerminal && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-success-soft text-success-text border border-success-border">
                          Terminal
                        </span>
                      )}
                      {!s.isActive && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-sunken text-muted-foreground">
                          Inactive
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono">{s.sortOrder}</td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(s.id);
                          setCode(s.code);
                          setName(s.name);
                          setColor(s.color || "#3B82F6");
                          setIsDefault(s.isDefault);
                          setIsTerminal(s.isTerminal);
                          setSortOrder(s.sortOrder);
                          setIsActive(s.isActive);
                        }}
                        aria-label={`Edit ${s.name}`}
                        className="p-1.5 rounded-md hover:bg-sunken text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(s)}
                        aria-label={`Remove ${s.name}`}
                        className="p-1.5 rounded-md hover:bg-danger-soft text-muted-foreground hover:text-danger-text cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {scopedRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                    No statuses defined under this scope yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
