"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  Columns,
  Download,
  Filter,
  Loader2,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  fetchAuditDatasetAction,
  fetchAuditDatasetPresetsAction,
  lookupAuditDocumentAction,
  type AuditDatasetMeta,
  type AuditDatasetViewResult,
  type AuditLookupResult,
  type AuditPresetMeta,
} from "@/lib/actions/audit-drilldown";
import { useAudit } from "../../context/AuditContext";

function formatInrCompact(val: unknown): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function formatColTitle(col: string): string {
  return col.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

export const AuditDatasetExplorer: React.FC = () => {
  const { datasetViewSpec, openDatasetView, openRecordModal } = useAudit();

  const [presets, setPresets] = useState<AuditPresetMeta[]>([]);
  const [datasetsMeta, setDatasetsMeta] = useState<AuditDatasetMeta[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);

  const [activeDataset, setActiveDataset] = useState<string>(datasetViewSpec?.dataset || "expense_bills");
  const [activePreset, setActivePreset] = useState<string | null>(datasetViewSpec?.preset || null);
  const [quickFilters, setQuickFilters] = useState<Record<string, string>>(datasetViewSpec?.filters || {});
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState<string>(datasetViewSpec?.search || "");
  const [groupBy, setGroupBy] = useState<string>("");
  const [visibleCols, setVisibleCols] = useState<string[] | null>(null);
  const [isColPickerOpen, setIsColPickerOpen] = useState(false);

  const [viewData, setViewData] = useState<AuditDatasetViewResult | null>(null);
  const [loadingView, setLoadingView] = useState(false);

  // Document Lookup Bar state
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupRes, setLookupRes] = useState<AuditLookupResult | null>(null);

  // Sync external KPI/chart deep-links into explorer state
  useEffect(() => {
    if (!datasetViewSpec) return;
    if (datasetViewSpec.dataset) setActiveDataset(datasetViewSpec.dataset);
    setActivePreset(datasetViewSpec.preset || null);
    setQuickFilters(datasetViewSpec.filters || {});
    setSearch(datasetViewSpec.search || "");
    setVisibleCols(null);
    setColFilters({});
  }, [datasetViewSpec]);

  useEffect(() => {
    let cancelled = false;
    setLoadingMeta(true);
    fetchAuditDatasetPresetsAction()
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setPresets(res.presets);
          setDatasetsMeta(res.datasets);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadDataset = useCallback(async () => {
    setLoadingView(true);
    try {
      const res = await fetchAuditDatasetAction({
        dataset: activeDataset,
        preset: activePreset,
        filters: quickFilters,
        col_filters: colFilters,
        search,
        group_by: groupBy || null,
        limit: 400,
      });
      setViewData(res);
    } finally {
      setLoadingView(false);
    }
  }, [activeDataset, activePreset, quickFilters, colFilters, search, groupBy]);

  useEffect(() => {
    void loadDataset();
  }, [loadDataset]);

  const displayedCols = useMemo(() => {
    if (visibleCols && visibleCols.length > 0) return visibleCols;
    return viewData?.default_columns || [];
  }, [visibleCols, viewData]);

  const toggleColumn = (col: string) => {
    const base = displayedCols;
    if (base.includes(col)) {
      if (base.length <= 2) return;
      setVisibleCols(base.filter((c) => c !== col));
    } else {
      setVisibleCols([...base, col]);
    }
  };

  const handleSelectDataset = (dsKey: string) => {
    setActiveDataset(dsKey);
    setActivePreset(null);
    setQuickFilters({});
    setColFilters({});
    setVisibleCols(null);
    setGroupBy("");
    openDatasetView({ dataset: dsKey });
  };

  const handleSelectPreset = (p: AuditPresetMeta) => {
    setActiveDataset(p.dataset);
    setActivePreset(p.key);
    setQuickFilters({});
    setColFilters({});
    setVisibleCols(null);
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = lookupQuery.trim();
    if (!q) return;
    setLookupLoading(true);
    try {
      const res = await lookupAuditDocumentAction(q);
      setLookupRes(res);
    } finally {
      setLookupLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (!viewData?.rows || viewData.rows.length === 0) return;
    const cols = displayedCols.length > 0 ? displayedCols : viewData.columns;
    const lines = [
      cols.join(","),
      ...viewData.rows.map((r) =>
        cols
          .map((c) => {
            const val = String(r[c] ?? "").replace(/"/g, '""');
            return `"${val}"`;
          })
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-lens-${activeDataset}${activePreset ? `-${activePreset}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Document Number Chain Lookup Bar */}
      <div className="cal-card p-3.5 sm:p-4 space-y-3">
        <form onSubmit={handleLookup} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={lookupQuery}
              onChange={(e) => setLookupQuery(e.target.value)}
              placeholder="Lookup document chain: WO, EXP bill, Invoice, UTR, SFDC Booking (BK-...) or Receipt..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border bg-transparent min-h-10"
              style={{ borderColor: "var(--cal-border)" }}
            />
          </div>
          <button
            type="submit"
            disabled={lookupLoading || !lookupQuery.trim()}
            className="px-4 py-2 rounded-lg text-sm font-semibold bg-theme-btn-primary text-theme-btn-primary-text min-h-10 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>Trace Chain</span>
          </button>
          {lookupRes && (
            <button
              type="button"
              onClick={() => {
                setLookupRes(null);
                setLookupQuery("");
              }}
              className="px-2.5 py-2 rounded-lg text-xs border min-h-10 hover:bg-slate-100 dark:hover:bg-slate-800"
              style={{ borderColor: "var(--cal-border)" }}
            >
              Clear
            </button>
          )}
        </form>

        {lookupRes && (
          <div className="space-y-3 pt-1">
            {lookupRes.cards && lookupRes.cards.length > 0 ? (
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Chain stages {lookupRes.root ? `· Root: ${lookupRes.root.title}` : ""}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {lookupRes.cards.map((st, idx) => (
                    <button
                      key={`${st.kind}-${st.id}-${idx}`}
                      type="button"
                      onClick={() => openRecordModal(st.kind, st.id)}
                      className="text-left rounded-lg border p-2.5 hover:border-indigo-500 transition-colors"
                      style={{ borderColor: "var(--cal-border)" }}
                    >
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
                        <span>{st.stage}</span>
                        <ChevronRight className="w-3 h-3" />
                      </div>
                      <div className="mt-1 text-xs font-extrabold truncate">{st.no || st.id}</div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>{st.status || st.date || "—"}</span>
                        <span className="font-bold tabular-nums">{formatInrCompact(st.amount)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {lookupRes.matches && lookupRes.matches.length > 1 && (
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Matching documents ({lookupRes.matches.length}) — click to open record card
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {lookupRes.matches.slice(0, 14).map((m, i) => (
                    <button
                      key={`${m.kind}-${m.id}-${i}`}
                      type="button"
                      onClick={() => openRecordModal(m.kind, m.id)}
                      className="px-2.5 py-1 rounded-md border text-xs font-medium hover:border-indigo-500 transition-colors"
                      style={{ borderColor: "var(--cal-border)" }}
                    >
                      <span className="font-bold">{m.title}</span>
                      {m.subtitle ? <span className="opacity-70"> · {m.subtitle}</span> : null}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {lookupRes.mode === "empty" && (
              <p className="text-xs text-slate-500">
                {lookupRes.error || `No cached IN4 or SFDC document found matching "${lookupQuery}".`}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Presets & Dataset Selector */}
      <div className="cal-card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
            Audit presets:
          </span>
          {presets.map((p) => {
            const active = activePreset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => handleSelectPreset(p)}
                title={p.description}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors min-h-8 ${
                  active
                    ? "bg-theme-btn-primary text-theme-btn-primary-text border-transparent"
                    : "hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
                style={active ? undefined : { borderColor: "var(--cal-border)" }}
              >
                {p.label}
              </button>
            );
          })}
          {activePreset && (
            <button
              type="button"
              onClick={() => setActivePreset(null)}
              className="px-2 py-1 text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
            >
              <X className="w-3 h-3" /> Reset preset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5" style={{ borderColor: "var(--cal-border)" }}>
          {loadingMeta ? (
            <span className="text-xs text-slate-500">Loading datasets...</span>
          ) : (
            datasetsMeta.map((ds) => {
              const active = activeDataset === ds.key && !activePreset;
              return (
                <button
                  key={ds.key}
                  type="button"
                  onClick={() => handleSelectDataset(ds.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors min-h-9 ${
                    active
                      ? "border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                      : "hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                  style={active ? undefined : { borderColor: "var(--cal-border)" }}
                >
                  {ds.label}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Filter Bar, Column Picker & Totals */}
      <div className="cal-card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[200px] flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search vendor, invoice, project, UTR..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border bg-transparent min-h-9"
                style={{ borderColor: "var(--cal-border)" }}
              />
            </div>

            {viewData?.quick_columns?.slice(0, 4).map((qc) => {
              const opts = viewData.quick_options?.[qc] || [];
              return (
                <select
                  key={qc}
                  value={quickFilters[qc] || ""}
                  onChange={(e) =>
                    setQuickFilters((prev) => ({
                      ...prev,
                      [qc]: e.target.value,
                    }))
                  }
                  className="text-xs rounded-lg border px-2.5 py-1.5 bg-transparent min-h-9"
                  style={{ borderColor: "var(--cal-border)" }}
                >
                  <option value="">{formatColTitle(qc)}: All</option>
                  {opts.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              );
            })}

            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value)}
              className="text-xs rounded-lg border px-2.5 py-1.5 bg-transparent min-h-9"
              style={{ borderColor: "var(--cal-border)" }}
            >
              <option value="">Group by: None</option>
              {(viewData?.quick_columns || []).map((qc) => (
                <option key={qc} value={qc}>
                  Group: {formatColTitle(qc)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsColPickerOpen((o) => !o)}
                className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 min-h-9 hover:bg-slate-100 dark:hover:bg-slate-800"
                style={{ borderColor: "var(--cal-border)" }}
              >
                <Columns className="w-3.5 h-3.5" />
                <span>Columns ({displayedCols.length})</span>
              </button>
              {isColPickerOpen && viewData && (
                <div
                  className="absolute right-0 mt-1 w-64 max-h-72 overflow-y-auto rounded-lg border p-2.5 shadow-xl z-30 space-y-1"
                  style={{ background: "var(--cal-surface)", borderColor: "var(--cal-border)" }}
                >
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-500 pb-1 border-b" style={{ borderColor: "var(--cal-border)" }}>
                    <span>Pick columns</span>
                    <button type="button" onClick={() => setIsColPickerOpen(false)} className="text-xs">
                      Done
                    </button>
                  </div>
                  {viewData.columns.map((col) => (
                    <label key={col} className="flex items-center gap-2 text-xs py-0.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={displayedCols.includes(col)}
                        onChange={() => toggleColumn(col)}
                      />
                      <span className="truncate">{formatColTitle(col)}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!viewData?.rows?.length}
              className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 min-h-9 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              style={{ borderColor: "var(--cal-border)" }}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Metrics Summary Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              Showing <strong className="text-slate-900 dark:text-slate-100">{viewData?.returned_rows ?? 0}</strong> of{" "}
              <strong className="text-slate-900 dark:text-slate-100">{viewData?.total_rows ?? 0}</strong> records
            </span>
            {viewData?.amount_col && (
              <span>
                Total ({formatColTitle(viewData.amount_col)}):{" "}
                <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatInrCompact(viewData.total_amount_inr)}
                </strong>
              </span>
            )}
          </div>
          <span className="text-[11px]">Click any row to open full parent chain & audit history</span>
        </div>

        {/* Group By Breakdown */}
        {viewData?.grouped && viewData.grouped.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 pt-1">
            {viewData.grouped.slice(0, 12).map((g) => (
              <button
                key={g.group}
                type="button"
                onClick={() =>
                  groupBy &&
                  setQuickFilters((prev) => ({
                    ...prev,
                    [groupBy]: g.group === "(blank)" ? "" : g.group,
                  }))
                }
                className="text-left rounded-lg border px-2.5 py-2 hover:border-indigo-500 transition-colors"
                style={{ borderColor: "var(--cal-border)" }}
              >
                <div className="text-[11px] font-semibold truncate">{g.group}</div>
                <div className="text-xs font-extrabold tabular-nums mt-0.5">{formatInrCompact(g.amount)}</div>
                <div className="text-[10px] text-slate-500">{g.count} records</div>
              </button>
            ))}
          </div>
        )}

        {/* Results Table */}
        <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--cal-border)" }}>
          {loadingView ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading cached dataset rows...
            </div>
          ) : viewData && !viewData.ok ? (
            <div className="p-6 text-center text-xs text-rose-600">
              {viewData.error || "Unable to fetch dataset from Audit Lens engine."}
            </div>
          ) : !viewData?.rows?.length ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No records match the current filters within your permitted projects.
            </div>
          ) : (
            <table className="cal-table w-full text-xs">
              <thead>
                <tr>
                  {displayedCols.map((col) => (
                    <th key={col} className="text-left px-3 py-2 whitespace-nowrap">
                      {formatColTitle(col)}
                    </th>
                  ))}
                </tr>
                <tr className="border-t" style={{ borderColor: "var(--cal-border)" }}>
                  {displayedCols.map((col) => (
                    <th key={`flt-${col}`} className="px-2 py-1 font-normal">
                      <div className="flex items-center gap-1">
                        <Filter className="w-3 h-3 text-slate-400 shrink-0" />
                        <input
                          type="text"
                          value={colFilters[col] || ""}
                          onChange={(e) =>
                            setColFilters((prev) => ({
                              ...prev,
                              [col]: e.target.value,
                            }))
                          }
                          placeholder="Filter"
                          className="w-full min-w-[64px] px-1.5 py-0.5 text-[11px] rounded border bg-transparent"
                          style={{ borderColor: "var(--cal-border)" }}
                        />
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {viewData.rows.map((row, idx) => {
                  const recId = String(row[viewData.id_col] ?? "");
                  return (
                    <tr
                      key={`${recId}-${idx}`}
                      onClick={() => recId && openRecordModal(viewData.kind, recId)}
                      className="border-t cursor-pointer hover:bg-indigo-500/5 transition-colors"
                      style={{ borderColor: "var(--cal-border)" }}
                    >
                      {displayedCols.map((col) => {
                        const val = row[col];
                        const isNum =
                          typeof val === "number" &&
                          /amount|value|tds|gross|payable|outstanding|collection|received|variance|retention|debit|advance/i.test(col);
                        return (
                          <td
                            key={col}
                            className={`px-3 py-2 whitespace-nowrap ${
                              isNum ? "text-right font-semibold tabular-nums" : ""
                            }`}
                          >
                            {val === null || val === undefined || val === ""
                              ? "—"
                              : isNum
                              ? formatInrCompact(val)
                              : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
