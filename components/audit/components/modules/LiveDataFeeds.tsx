"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Database,
  RefreshCw,
  ShieldCheck,
  Search,
  Download,
  Camera,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Lock,
  Loader2,
  Eye,
  X,
  Server,
} from "lucide-react";
import { useAudit } from "../../context/AuditContext";
import {
  fetchAuditEngineCatalogAction,
  queryAuditEngineAction,
  saveAuditEvidenceSnapshotAction,
  listAuditEvidenceSnapshotsAction,
  refreshAuditEngineAction,
  testAuditEngineConnectionAction,
} from "@/lib/actions/audit-engine";
import type {
  AuditCatalogItem,
  AuditEngineStatus,
  AuditQueryResult,
} from "@/lib/audit/engine";

interface EvidenceSnapshotRow {
  id: string;
  source: "IN4" | "SFDC";
  query_key: string;
  query_title: string;
  row_count: number;
  sha256_hash: string;
  fetched_at: string;
  fetched_by_name: string;
  finding_id?: string | null;
  engagement_id?: string | null;
  summary?: Record<string, unknown>;
  result_data?: Record<string, unknown>[];
}

function formatCellValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return String(v);
}

export const LiveDataFeeds: React.FC = () => {
  const {
    hasAuditPermission,
    engagements,
    findings,
    projects,
    createFinding,
    setActiveTab,
    addToast,
  } = useAudit();

  const canQueryData = hasAuditPermission("AUDIT_DATA_ACCESS");
  const canQueryHr = hasAuditPermission("AUDIT_HR_DATA_ACCESS");
  const canManageFindings = hasAuditPermission("AUDIT_FINDINGS_MANAGE");
  const isAuditAdmin = hasAuditPermission("AUDIT_SETTINGS");

  const [catalog, setCatalog] = useState<AuditCatalogItem[]>([]);
  const [engineStatus, setEngineStatus] = useState<AuditEngineStatus | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const [sourceFilter, setSourceFilter] = useState<"ALL" | "SFDC" | "IN4">("ALL");
  const [selectedQueryKey, setSelectedQueryKey] = useState<string>("sfdc.summary");
  const [projectFilter, setProjectFilter] = useState<string>("ALL");
  const [searchInput, setSearchInput] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("2026-04-01");
  const [toDate, setToDate] = useState<string>("2027-03-31");

  const [queryResult, setQueryResult] = useState<AuditQueryResult | null>(null);
  const [runningQuery, setRunningQuery] = useState(false);

  const [snapshots, setSnapshots] = useState<EvidenceSnapshotRow[]>([]);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [targetEngagementId, setTargetEngagementId] = useState<string>(engagements[0]?.id || "");
  const [targetFindingId, setTargetFindingId] = useState<string>("");
  const [previewSnapshot, setPreviewSnapshot] = useState<EvidenceSnapshotRow | null>(null);

  const [testingConn, setTestingConn] = useState(false);
  const [refreshingSource, setRefreshingSource] = useState<string | null>(null);

  const loadCatalogAndSnapshots = useCallback(async () => {
    if (!canQueryData) return;
    setLoadingCatalog(true);
    setEngineError(null);
    try {
      const [catRes, snapRes] = await Promise.all([
        fetchAuditEngineCatalogAction(),
        listAuditEvidenceSnapshotsAction(40),
      ]);
      if (catRes.ok) {
        setCatalog(catRes.items);
        setEngineStatus(catRes.status);
        if (catRes.items.length > 0 && !catRes.items.some((i) => i.query_key === selectedQueryKey)) {
          setSelectedQueryKey(catRes.items[0].query_key);
        }
      } else {
        setEngineError(catRes.error || "Audit Lens Data Engine is unreachable.");
      }
      if (snapRes.success) {
        setSnapshots((snapRes.items || []) as EvidenceSnapshotRow[]);
      }
    } catch (err: unknown) {
      setEngineError(err instanceof Error ? err.message : "Failed to load Audit Lens Data Engine.");
    } finally {
      setLoadingCatalog(false);
    }
  }, [canQueryData, selectedQueryKey]);

  useEffect(() => {
    void loadCatalogAndSnapshots();
  }, [loadCatalogAndSnapshots]);

  const visibleCatalog = useMemo(() => {
    return catalog.filter((c) => {
      if (c.requires_hr && !canQueryHr) return false;
      if (sourceFilter !== "ALL" && c.source !== sourceFilter) return false;
      return true;
    });
  }, [catalog, canQueryHr, sourceFilter]);

  const activeCatalogItem = useMemo(
    () => catalog.find((c) => c.query_key === selectedQueryKey) || visibleCatalog[0] || null,
    [catalog, selectedQueryKey, visibleCatalog]
  );

  const handleRunQuery = async (overrideKey?: string) => {
    const key = overrideKey || selectedQueryKey;
    if (!key) return;
    setRunningQuery(true);
    try {
      const res = await queryAuditEngineAction(key, {
        project: projectFilter === "ALL" ? undefined : projectFilter,
        search: searchInput.trim() || undefined,
        from_date: key === "sfdc.summary" ? fromDate : undefined,
        to_date: key === "sfdc.summary" ? toDate : undefined,
        limit: 250,
      });
      if (!res.ok || !res.data) {
        addToast("Query Failed", res.error || "Could not fetch data from engine.", "ERROR");
        return;
      }
      setQueryResult(res.data);
      addToast(
        `${res.data.source} Data Loaded`,
        `${res.data.returned_rows} of ${res.data.total_rows} row(s) returned (${res.data.sha256_hash.slice(0, 14)}…).`,
        "SUCCESS"
      );
    } finally {
      setRunningQuery(false);
    }
  };

  const handleSaveSnapshot = async () => {
    if (!queryResult) return;
    setSavingSnapshot(true);
    try {
      const res = await saveAuditEvidenceSnapshotAction({
        source: queryResult.source,
        queryKey: queryResult.query_key,
        queryTitle: activeCatalogItem?.title || queryResult.query_key,
        params: {
          project: projectFilter,
          search: searchInput.trim(),
          from_date: fromDate,
          to_date: toDate,
        },
        summary: queryResult.summary,
        rows: queryResult.rows,
        engagementId: targetEngagementId || null,
        findingId: targetFindingId || null,
      });
      if (!res.success || !res.data) {
        addToast("Snapshot Failed", res.error || "Could not persist evidence snapshot.", "ERROR");
        return;
      }
      setSnapshots((prev) => [res.data as EvidenceSnapshotRow, ...prev]);
      addToast("Evidence Snapshot Saved", `Immutable ${queryResult.source} snapshot stored with SHA-256 hash.`, "SUCCESS");
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleExportCsv = () => {
    if (!queryResult || queryResult.rows.length === 0) return;
    const cols = queryResult.columns;
    const escape = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const lines = [
      cols.map(escape).join(","),
      ...queryResult.rows.map((r) => cols.map((c) => escape(r[c])).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${queryResult.query_key.replace(/\./g, "_")}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePromoteRow = async (row: Record<string, unknown>) => {
    const title =
      String(row.title || row.booking_no || row.cert_no || row.expense_no || row.receipt_no || queryResult?.query_key || "Live Source Exception");
    const exposure = Number(row.exposure_inr ?? row.in4_variance_inr ?? row.gross_amount ?? row.amount ?? row.agreement_value ?? 0) || 0;
    const ok = await createFinding({
      title: `[${queryResult?.source || "LIVE"}] ${title}`,
      riskRating: String(row.severity || "HIGH").toUpperCase() === "CRITICAL" ? "CRITICAL" : "HIGH",
      criteria: `Live ${queryResult?.source || "ERP/CRM"} reconciliation check (${queryResult?.query_key}).`,
      condition: JSON.stringify(row).slice(0, 800),
      cause: `Exception identified during live ${queryResult?.source} query (${queryResult?.sha256_hash}).`,
      consequence: exposure > 0 ? `Potential financial exposure of ₹${exposure.toLocaleString("en-IN")}.` : "Control or reconciliation exception.",
      correctiveAction: "Verify source transaction in IN4 / Salesforce and record management remediation.",
      financialExposureINR: Math.abs(exposure),
    });
    if (ok) {
      setActiveTab("FINDINGS_MANAGER");
    }
  };

  const handleTestConnections = async () => {
    setTestingConn(true);
    try {
      const res = await testAuditEngineConnectionAction();
      if (!res.success || !res.result) {
        addToast("Connection Check Failed", res.error || "Engine unreachable.", "ERROR");
        return;
      }
      const sfdcMsg = res.result.sfdc ? `SFDC: ${res.result.sfdc.ok ? "OK" : res.result.sfdc.message}` : "";
      const in4Msg = res.result.in4 ? `IN4: ${res.result.in4.ok ? "OK" : res.result.in4.message}` : "";
      addToast("Engine Connection Check", [sfdcMsg, in4Msg].filter(Boolean).join(" | "), res.result.sfdc?.ok || res.result.in4?.ok ? "SUCCESS" : "WARNING");
    } finally {
      setTestingConn(false);
    }
  };

  const handleRefreshEngine = async (source: "all" | "sfdc" | "in4") => {
    setRefreshingSource(source);
    try {
      const res = await refreshAuditEngineAction(source, false);
      if (!res.success) {
        addToast("Refresh Failed", res.error || "Could not trigger refresh.", "ERROR");
        return;
      }
      addToast("Refresh Started", res.message || `Refreshing ${source.toUpperCase()} cache.`, "INFO");
      setTimeout(() => void loadCatalogAndSnapshots(), 2500);
    } finally {
      setRefreshingSource(null);
    }
  };

  if (!canQueryData) {
    return (
      <div className="cal-card" style={{ padding: 32, textAlign: "center" }}>
        <Lock size={36} style={{ margin: "0 auto 12px", opacity: 0.6 }} />
        <h3 style={{ margin: "0 0 8px" }}>Data Access Permission Required</h3>
        <p style={{ color: "var(--text-secondary)", maxWidth: 460, margin: "0 auto" }}>
          Your Audit Lens role does not include <code>AUDIT_DATA_ACCESS</code> to query live IN4 ERP or Salesforce feeds.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="badge badge-gold">
              <Database size={12} /> Read-Only Live Feeds
            </span>
            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
              Signed Portal Tunnel · IN4 (auditlens_reader) &amp; Salesforce (auditlens.reader)
            </span>
          </div>
          <h2 style={{ fontSize: "1.5rem", margin: 0 }}>Live IN4 ERP &amp; Salesforce Audit Feeds</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
            onClick={() => void loadCatalogAndSnapshots()}
            disabled={loadingCatalog}
          >
            <RefreshCw size={14} className={loadingCatalog ? "spin" : ""} />
            <span>Reload Status</span>
          </button>
          {isAuditAdmin && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
                onClick={handleTestConnections}
                disabled={testingConn}
              >
                <Server size={14} />
                <span>{testingConn ? "Testing..." : "Test Connections"}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
                onClick={() => void handleRefreshEngine("sfdc")}
                disabled={refreshingSource !== null}
              >
                <RefreshCw size={14} className={refreshingSource === "sfdc" ? "spin" : ""} />
                <span>Refresh SFDC</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
                onClick={() => void handleRefreshEngine("in4")}
                disabled={refreshingSource !== null}
              >
                <RefreshCw size={14} className={refreshingSource === "in4" ? "spin" : ""} />
                <span>Refresh IN4</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Engine Connection Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="cal-card" style={{ padding: 16 }}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <strong style={{ fontSize: "0.9rem" }}>Salesforce Production (chandak-group)</strong>
            {engineStatus?.sfdc_ready ? (
              <span className="badge badge-pass"><CheckCircle2 size={12} /> Ready</span>
            ) : (
              <span className="badge badge-critical"><XCircle size={12} /> Offline / Pending</span>
            )}
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            {engineStatus?.sfdc_ready
              ? `Bookings: ${(engineStatus.sfdc_counts?.sfdc_bookings ?? 0).toLocaleString("en-IN")} · Receipts: ${(engineStatus.sfdc_counts?.sfdc_receipts ?? 0).toLocaleString("en-IN")} · Updated: ${engineStatus.sfdc_refreshed_at?.slice(0, 19).replace("T", " ") || "—"}`
              : engineStatus?.sfdc_error || engineError || "Waiting for Audit Lens Data Engine (port 8087)."}
          </div>
        </div>

        <div className="cal-card" style={{ padding: 16 }}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <strong style={{ fontSize: "0.9rem" }}>IN4 ERP SQL Server (INTERNAL_WORK)</strong>
            {engineStatus?.in4_ready ? (
              <span className="badge badge-pass"><CheckCircle2 size={12} /> Ready</span>
            ) : (
              <span className="badge badge-critical"><XCircle size={12} /> Offline / Pending</span>
            )}
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            {engineStatus?.in4_ready
              ? `RA Certs: ${(engineStatus.in4_counts?.in4_engg_certificates ?? 0).toLocaleString("en-IN")} · Expense Bills: ${(engineStatus.in4_counts?.in4_expense_bills ?? 0).toLocaleString("en-IN")} · Updated: ${engineStatus.in4_refreshed_at?.slice(0, 19).replace("T", " ") || "—"}`
              : engineStatus?.in4_error || engineError || "Waiting for Audit Lens Data Engine (port 8087)."}
          </div>
        </div>
      </div>

      {engineError && (
        <div
          className="cal-card"
          style={{
            padding: 14,
            borderColor: "var(--risk-high)",
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: "0.85rem",
          }}
        >
          <AlertTriangle size={18} color="var(--risk-high)" className="shrink-0" />
          <span>{engineError}</span>
        </div>
      )}

      {/* Query Builder */}
      <div className="cal-card" style={{ padding: 18 }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
          <div>
            <label className="form-label">Source</label>
            <select
              className="form-select"
              value={sourceFilter}
              onChange={(e) => {
                const next = e.target.value as "ALL" | "SFDC" | "IN4";
                setSourceFilter(next);
                const first = catalog.find((c) => (!c.requires_hr || canQueryHr) && (next === "ALL" || c.source === next));
                if (first) setSelectedQueryKey(first.query_key);
              }}
            >
              <option value="ALL">All Sources (SFDC + IN4)</option>
              <option value="SFDC">Salesforce</option>
              <option value="IN4">IN4 ERP</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="form-label">Audit Dataset / Check</label>
            <select
              className="form-select"
              value={selectedQueryKey}
              onChange={(e) => setSelectedQueryKey(e.target.value)}
            >
              {visibleCatalog.length === 0 ? (
                <option value={selectedQueryKey}>
                  {selectedQueryKey} (connect engine to load full catalog)
                </option>
              ) : (
                visibleCatalog.map((item) => (
                  <option key={item.query_key} value={item.query_key}>
                    [{item.source}] {item.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="form-label">Project Filter</label>
            <select
              className="form-select"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="ALL">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label className="form-label">Search Text</label>
            <input
              type="text"
              className="form-input"
              placeholder="Booking no, vendor, contractor, bill no..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          {selectedQueryKey === "sfdc.summary" && (
            <>
              <div>
                <label className="form-label">From Date</label>
                <input
                  type="date"
                  className="form-input"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </div>
              <div>
                <label className="form-label">To Date</label>
                <input
                  type="date"
                  className="form-input"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            </>
          )}

          <button
            type="button"
            className="btn btn-primary min-h-11 sm:min-h-0"
            onClick={() => void handleRunQuery()}
            disabled={runningQuery}
          >
            {runningQuery ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
            <span>{runningQuery ? "Fetching..." : "Pull Live Data"}</span>
          </button>
        </div>

        {activeCatalogItem && (
          <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "10px 0 0" }}>
            {activeCatalogItem.description}
          </p>
        )}
      </div>

      {/* Live Query Output */}
      {queryResult && (
        <div className="cal-card" style={{ padding: 18 }}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge badge-gold">{queryResult.source}</span>
                <strong>{queryResult.query_key}</strong>
                <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                  Showing {queryResult.returned_rows} of {queryResult.total_rows.toLocaleString("en-IN")} rows
                </span>
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>
                Integrity Hash: <code>{queryResult.sha256_hash}</code> · Fetched {queryResult.fetched_at.slice(0, 19).replace("T", " ")} UTC
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className="form-select"
                style={{ width: "auto", minWidth: 160 }}
                value={targetEngagementId}
                onChange={(e) => setTargetEngagementId(e.target.value)}
                aria-label="Link engagement"
              >
                <option value="">No Engagement Link</option>
                {engagements.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.engagementCode}
                  </option>
                ))}
              </select>

              <select
                className="form-select"
                style={{ width: "auto", minWidth: 160 }}
                value={targetFindingId}
                onChange={(e) => setTargetFindingId(e.target.value)}
                aria-label="Link finding"
              >
                <option value="">No Finding Link</option>
                {findings.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.findingCode}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="btn btn-primary btn-sm min-h-11 sm:min-h-0"
                onClick={handleSaveSnapshot}
                disabled={savingSnapshot}
              >
                <Camera size={14} />
                <span>{savingSnapshot ? "Saving..." : "Save Evidence Snapshot"}</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
                onClick={handleExportCsv}
                disabled={queryResult.rows.length === 0}
              >
                <Download size={14} />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {Object.keys(queryResult.summary || {}).length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
              {Object.entries(queryResult.summary).map(([k, v]) => (
                <div
                  key={k}
                  style={{
                    padding: "10px 12px",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--border-subtle)",
                    background: "var(--bg-elevated)",
                  }}
                >
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {k.replace(/_/g, " ")}
                  </div>
                  <div style={{ fontSize: "1rem", fontWeight: 700, marginTop: 2 }}>{formatCellValue(v)}</div>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="cal-table" style={{ width: "100%", fontSize: "0.8rem" }}>
              <thead>
                <tr>
                  {queryResult.columns.slice(0, 10).map((col) => (
                    <th key={col} style={{ textAlign: "left", whiteSpace: "nowrap" }}>
                      {col}
                    </th>
                  ))}
                  {canManageFindings && <th style={{ textAlign: "right" }}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {queryResult.rows.length === 0 ? (
                  <tr>
                    <td colSpan={Math.min(10, queryResult.columns.length) + (canManageFindings ? 1 : 0)} style={{ textAlign: "center", padding: 24 }}>
                      No matching records found.
                    </td>
                  </tr>
                ) : (
                  queryResult.rows.slice(0, 100).map((row, idx) => (
                    <tr key={idx}>
                      {queryResult.columns.slice(0, 10).map((col) => (
                        <td key={col} style={{ maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {formatCellValue(row[col])}
                        </td>
                      ))}
                      {canManageFindings && (
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handlePromoteRow(row)}
                          >
                            Log Finding
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Immutable Saved Evidence Snapshots */}
      <div className="cal-card" style={{ padding: 18 }}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} color="var(--accent-teal)" />
            <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Saved IN4 &amp; Salesforce Evidence Snapshots ({snapshots.length})</h3>
          </div>
          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
            Immutable point-in-time extracts anchored in Supabase
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="cal-table" style={{ width: "100%", fontSize: "0.8rem" }}>
            <thead>
              <tr>
                <th>Source</th>
                <th>Query</th>
                <th>Rows</th>
                <th>SHA-256 Hash</th>
                <th>Pulled By</th>
                <th>Fetched At</th>
                <th style={{ textAlign: "right" }}>Inspect</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: 20, color: "var(--text-muted)" }}>
                    No evidence snapshots saved yet. Pull a live query above and click Save Evidence Snapshot.
                  </td>
                </tr>
              ) : (
                snapshots.map((snap) => (
                  <tr key={snap.id}>
                    <td>
                      <span className="badge badge-gold">{snap.source}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{snap.query_title || snap.query_key}</div>
                      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{snap.query_key}</div>
                    </td>
                    <td>{snap.row_count}</td>
                    <td>
                      <code>{snap.sha256_hash}</code>
                    </td>
                    <td>{snap.fetched_by_name}</td>
                    <td>{String(snap.fetched_at || "").slice(0, 19).replace("T", " ")}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setPreviewSnapshot(snap)}
                      >
                        <Eye size={13} /> View
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Snapshot Preview Modal */}
      {previewSnapshot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
        >
          <div
            className="cal-card"
            style={{
              width: "100%",
              maxWidth: 920,
              maxHeight: "calc(100dvh - 2rem)",
              overflowY: "auto",
              padding: 20,
            }}
          >
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h3 style={{ margin: 0 }}>{previewSnapshot.query_title}</h3>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 4 }}>
                  {previewSnapshot.source} · {previewSnapshot.row_count} rows · <code>{previewSnapshot.sha256_hash}</code>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm min-h-11 min-w-11 sm:min-h-0 sm:min-w-0"
                onClick={() => setPreviewSnapshot(null)}
                aria-label="Close snapshot preview"
              >
                <X size={15} />
              </button>
            </div>
            <div className="overflow-x-auto">
              <pre style={{ fontSize: "0.75rem", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {JSON.stringify((previewSnapshot.result_data || []).slice(0, 25), null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
