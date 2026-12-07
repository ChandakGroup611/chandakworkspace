"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  FolderTree,
  HardDrive,
  Link2,
  Lock,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
  AppTableHead,
  AppTableHeader,
  AppTableRow,
} from "@/components/ui/AppTable";
import { fetchDmsReportsAction, type DmsReportSummary } from "@/lib/actions/dms-enterprise";
import { formatBytes } from "./DmsDocumentPanel";
import { Dms3dFolderIcon } from "./Dms3dIcons";

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function DmsReportsView({ workspaceId = "CHANDAK_CORP" }: { workspaceId?: string }) {
  const [rangeDays, setRangeDays] = useState<number>(30);
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [report, setReport] = useState<DmsReportSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchDmsReportsAction({
      workspaceId,
      rangeDays,
      folderId: selectedFolderId || undefined,
    });
    setLoading(false);
    if (!res.success) {
      toast.error(res.error || "Could not load DMS reports.");
      return;
    }
    setReport(res.report);
  }, [workspaceId, rangeDays, selectedFolderId]);

  useEffect(() => {
    load();
  }, [load]);

  const exportFoldersCsv = () => {
    if (!report) return;
    const csv = [
      ["Folder Name", "Hierarchy Path", "QC Required", "QA Status", "Documents", "Approved", "Pending QC", "Rejected", "Storage Bytes", "Last Activity"]
        .map(csvCell)
        .join(","),
      ...report.folderRows.map((r) =>
        [
          r.name,
          r.displayPath,
          r.approvalRequired ? "Yes" : "No",
          r.qaStatus,
          r.documentCount,
          r.approvedCount,
          r.pendingCount,
          r.rejectedCount,
          r.totalBytes,
          r.lastUpdatedAt,
        ]
          .map(csvCell)
          .join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dms-folder-report-${rangeDays}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportAuditCsv = () => {
    if (!report) return;
    const csv = [
      ["Timestamp", "Action", "Entity Type", "Target", "Actor", "Actor Email"]
        .map(csvCell)
        .join(","),
      ...report.recentAudit.map((a) =>
        [a.createdAt, a.action, a.entityType, a.targetLabel, a.actorName, a.actorEmail || ""]
          .map(csvCell)
          .join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dms-audit-report-${rangeDays}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Report activity window"
            value={rangeDays}
            onChange={(e) => setRangeDays(Number(e.target.value))}
            className="h-9 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 365 days</option>
          </select>
          {report && (
            <select
              aria-label="Scope by folder"
              value={selectedFolderId}
              onChange={(e) => setSelectedFolderId(e.target.value)}
              className="h-9 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground max-w-[260px]"
            >
              <option value="">All accessible folders</option>
              {report.folderRows.map((f) => (
                <option key={f.folderId} value={f.folderId}>
                  {f.displayPath}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AppButton size="sm" variant="outline" onClick={exportFoldersCsv} disabled={!report} leftIcon={<Download className="h-3.5 w-3.5" />}>
            Folders CSV
          </AppButton>
          <AppButton size="sm" variant="outline" onClick={exportAuditCsv} disabled={!report} leftIcon={<Download className="h-3.5 w-3.5" />}>
            Audit CSV
          </AppButton>
          <AppButton size="sm" variant="outline" onClick={load} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
            Refresh
          </AppButton>
          <Link
            href="/design/dms"
            className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-sunken"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to DMS Folders</span>
          </Link>
        </div>
      </div>

      {loading && !report ? (
        <p className="py-12 text-center text-xs text-muted-foreground">Compiling DMS analytics…</p>
      ) : report ? (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <AppCard>
              <AppCardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Folders</span>
                  <FolderTree className="h-3.5 w-3.5 text-primary" />
                </div>
                <div className="text-xl font-semibold text-foreground tabular-nums">{report.totals.folders}</div>
              </AppCardContent>
            </AppCard>
            <AppCard>
              <AppCardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Documents</span>
                  <FileText className="h-3.5 w-3.5 text-primary" />
                </div>
                <div className="text-xl font-semibold text-foreground tabular-nums">{report.totals.documents}</div>
                <div className="text-[11px] text-muted-foreground">
                  {report.totals.approvedDocs} approved · {report.totals.pendingQcDocs} pending
                </div>
              </AppCardContent>
            </AppCard>
            <AppCard>
              <AppCardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Storage Used</span>
                  <HardDrive className="h-3.5 w-3.5 text-info-text" />
                </div>
                <div className="text-xl font-semibold text-foreground tabular-nums">
                  {formatBytes(report.totals.totalBytes)}
                </div>
              </AppCardContent>
            </AppCard>
            <AppCard>
              <AppCardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Checked Out</span>
                  <Lock className="h-3.5 w-3.5 text-warning-text" />
                </div>
                <div className="text-xl font-semibold text-foreground tabular-nums">{report.totals.lockedDocs}</div>
              </AppCardContent>
            </AppCard>
            <AppCard>
              <AppCardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Share Links</span>
                  <Link2 className="h-3.5 w-3.5 text-success-text" />
                </div>
                <div className="text-xl font-semibold text-foreground tabular-nums">{report.totals.activeShares} active</div>
                <div className="text-[11px] text-muted-foreground">
                  {report.totals.revokedOrExpiredShares} revoked/expired
                </div>
              </AppCardContent>
            </AppCard>
            <AppCard>
              <AppCardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Recycle Bin</span>
                  <Trash2 className="h-3.5 w-3.5 text-danger-text" />
                </div>
                <div className="text-xl font-semibold text-foreground tabular-nums">{report.totals.recycleBinDocs}</div>
              </AppCardContent>
            </AppCard>
          </div>

          {/* Folder Inventory & Health */}
          <AppCard>
            <AppCardHeader>
              <AppCardTitle>Folder Storage, QC &amp; Status Register ({report.folderRows.length})</AppCardTitle>
            </AppCardHeader>
            <AppCardContent className="p-0">
              <AppTableContainer>
                <AppTable>
                  <AppTableHeader>
                    <AppTableRow>
                      <AppTableHead>Folder</AppTableHead>
                      <AppTableHead>Hierarchy Path</AppTableHead>
                      <AppTableHead>QC Status</AppTableHead>
                      <AppTableHead className="text-right">Docs</AppTableHead>
                      <AppTableHead className="text-right">Approved</AppTableHead>
                      <AppTableHead className="text-right">Pending</AppTableHead>
                      <AppTableHead className="text-right">Size</AppTableHead>
                    </AppTableRow>
                  </AppTableHeader>
                  <AppTableBody>
                    {report.folderRows.map((row) => (
                      <AppTableRow key={row.folderId}>
                        <AppTableCell>
                          <Link
                            href={`/design/dms?folder=${encodeURIComponent(row.folderId)}`}
                            className="inline-flex items-center gap-2 font-medium text-primary hover:underline"
                          >
                            <Dms3dFolderIcon folderName={row.name} colorToken={row.colorToken} className="h-4 w-4 shrink-0" />
                            <span>{row.name}</span>
                          </Link>
                        </AppTableCell>
                        <AppTableCell className="text-muted-foreground">{row.displayPath}</AppTableCell>
                        <AppTableCell>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              row.qaStatus === "COMPLETED"
                                ? "bg-success-soft text-success-text"
                                : row.qaStatus === "NOT_REQUIRED"
                                ? "bg-sunken text-muted-foreground"
                                : "bg-warning-soft text-warning-text"
                            }`}
                          >
                            {row.qaStatus === "COMPLETED" && <CheckCircle2 className="h-3 w-3" />}
                            {row.qaStatus}
                          </span>
                        </AppTableCell>
                        <AppTableCell className="text-right font-mono tabular-nums">{row.documentCount}</AppTableCell>
                        <AppTableCell className="text-right font-mono tabular-nums text-success-text">{row.approvedCount}</AppTableCell>
                        <AppTableCell className="text-right font-mono tabular-nums text-warning-text">{row.pendingCount}</AppTableCell>
                        <AppTableCell className="text-right font-mono tabular-nums">{formatBytes(row.totalBytes)}</AppTableCell>
                      </AppTableRow>
                    ))}
                  </AppTableBody>
                </AppTable>
              </AppTableContainer>
            </AppCardContent>
          </AppCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <AppCard>
              <AppCardHeader>
                <AppCardTitle>Document Types &amp; File Formats</AppCardTitle>
              </AppCardHeader>
              <AppCardContent className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <div className="font-semibold text-muted-foreground">By Document-Set Type</div>
                  {report.docTypeBreakdown.length === 0 ? (
                    <p className="text-muted-foreground">No indexed documents yet.</p>
                  ) : (
                    report.docTypeBreakdown.map((item) => (
                      <div key={item.code} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                        <span className="font-medium text-foreground">
                          {item.name} <span className="font-mono text-muted-foreground">({item.code})</span>
                        </span>
                        <span className="font-mono text-muted-foreground tabular-nums">
                          {item.count} docs · {formatBytes(item.totalBytes)}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="font-semibold text-muted-foreground">By File Extension</div>
                  <div className="flex flex-wrap gap-2">
                    {report.formatBreakdown.map((ext) => (
                      <span key={ext.ext} className="rounded-lg border border-border bg-sunken px-2.5 py-1 text-[11px] font-mono">
                        {ext.ext}: <strong>{ext.count}</strong> ({formatBytes(ext.totalBytes)})
                      </span>
                    ))}
                  </div>
                </div>
              </AppCardContent>
            </AppCard>

            <AppCard>
              <AppCardHeader>
                <AppCardTitle>Recent Folder &amp; Document Audit Events ({report.totals.auditEventsInRange})</AppCardTitle>
              </AppCardHeader>
              <AppCardContent className="p-0 max-h-[360px] overflow-y-auto divide-y divide-border text-xs">
                {report.recentAudit.length === 0 ? (
                  <p className="p-6 text-center text-muted-foreground">No audit events recorded in this period.</p>
                ) : (
                  report.recentAudit.map((a) => (
                    <div key={a.id} className="px-4 py-2.5 space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                          <Clock className="h-3 w-3 text-primary" />
                          {a.action} &middot; {a.targetLabel}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {new Date(a.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Actor: <strong className="text-foreground">{a.actorName}</strong> ({a.entityType})
                      </div>
                    </div>
                  ))
                )}
              </AppCardContent>
            </AppCard>
          </div>
        </>
      ) : null}
    </div>
  );
}
