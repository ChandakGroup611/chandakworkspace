"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import { GfcRelease } from "../types";
import {
  ShieldCheck,
  Printer,
  Building2,
  X,
  FileSpreadsheet,
  ExternalLink,
  Send,
  QrCode,
} from "lucide-react";
import { DesignMultiSelectDropdown } from "./DesignMultiSelectDropdown";
import { EmptyState } from "@/components/ui/feedback/States";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";
import { designDate } from "../utils/designDate";
import { fetchLiveGfcHandoverAction } from "@/lib/actions/dmac-drawings";

interface GfcHandoverViewProps {
  releases: GfcRelease[];
  onRecordNewHandover?: () => void;
}

export const GfcHandoverView: React.FC<GfcHandoverViewProps> = ({
  releases: propReleases
}) => {
  const [liveReleases, setLiveReleases] = useState<GfcRelease[] | null>(null);

  useEffect(() => {
    let active = true;
    fetchLiveGfcHandoverAction()
      .then((res) => {
        if (active && res.success) {
          setLiveReleases(res.releases);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [propReleases.length]);

  const releases = useMemo(() => {
    if (liveReleases !== null) return liveReleases;
    return propReleases;
  }, [liveReleases, propReleases]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedContractors, setSelectedContractors] = useState<string[]>([]);
  const [selectedRevisions, setSelectedRevisions] = useState<string[]>([]);

  const contractorOptions = useMemo(() => {
    const list = Array.from(new Set(releases.map(r => r.contractorFirm).filter(Boolean)));
    return list.map(c => ({
      value: c,
      label: c,
      count: releases.filter(r => r.contractorFirm === c).length
    }));
  }, [releases]);

  const revisionOptions = useMemo(() => {
    const list = Array.from(new Set(releases.map(r => r.revisionNumber).filter(Boolean)));
    return list.map(rev => ({
      value: rev,
      label: `${rev} GFC Release`,
      count: releases.filter(r => r.revisionNumber === rev).length
    }));
  }, [releases]);

  const filteredReleases = useMemo(() => {
    return releases.filter(r => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch = 
        !q ||
        r.drawingCode.toLowerCase().includes(q) ||
        r.drawingTitle.toLowerCase().includes(q) ||
        r.contractorFirm.toLowerCase().includes(q) ||
        r.siteEngineerName.toLowerCase().includes(q);

      const matchesContractor = selectedContractors.length === 0 || selectedContractors.includes(r.contractorFirm);
      const matchesRevision = selectedRevisions.length === 0 || selectedRevisions.includes(r.revisionNumber);

      return matchesSearch && matchesContractor && matchesRevision;
    });
  }, [releases, searchQuery, selectedContractors, selectedRevisions]);

  const totalCopies = useMemo(() => {
    return filteredReleases.reduce((acc, curr) => acc + (curr.physicalCopiesIssued || 0), 0);
  }, [filteredReleases]);

  const handleExportCsv = () => {
    const safeCell = (val: unknown) => {
      const raw = String(val ?? "").replace(/"/g, '""');
      const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${neutralized}"`;
    };
    const headers = ["GFC Release ID", "Drawing Code", "Title", "Certified Revision", "Site Engineer", "Contractor Firm", "Handover Date", "Physical Sets"];
    const rows = filteredReleases.map(r => [
      safeCell(r.id),
      safeCell(r.drawingCode),
      safeCell(r.drawingTitle),
      safeCell(r.revisionNumber),
      safeCell(r.siteEngineerName),
      safeCell(r.contractorFirm),
      safeCell(r.handoverDate),
      safeCell(r.physicalCopiesIssued),
    ].join(","));

    const csvContent = "\uFEFF" + [headers.map(safeCell).join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `GFC_Handover_Manifest_${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* Header Banner */}
      <div className="p-4 sm:p-5 rounded-lg border border-border bg-surface shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-success-soft text-success-text flex items-center justify-center border border-success-border shrink-0">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">
              GFC site handover manifest
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/design/transmittals"
            className="h-8 px-3 rounded-lg bg-theme-btn-primary text-theme-btn-primary-text text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity hover:opacity-90"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Issue Transmittal</span>
          </Link>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-8 px-3 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-success-text" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-8 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print manifest</span>
          </button>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-lg bg-card border border-border">
          <div className="text-[11px] font-semibold text-muted-foreground">Total GFC dispatches</div>
          <div className="text-xl font-semibold text-foreground mt-1">{releases.length}</div>
        </div>

        <div className="p-4 rounded-lg bg-card border border-border">
          <div className="text-[11px] font-semibold text-success-text">Physical sets issued</div>
          <div className="text-xl font-semibold text-success-text mt-1">{totalCopies}</div>
        </div>

        <div className="p-4 rounded-lg bg-card border border-border">
          <div className="text-[11px] font-semibold text-info-text">Contractor firms</div>
          <div className="text-xl font-semibold text-info-text mt-1">{contractorOptions.length}</div>
        </div>

        <div className="p-4 rounded-lg bg-card border border-border">
          <div className="text-[11px] font-semibold text-accent-soft-text dark:text-muted-foreground">Filtered records</div>
          <div className="text-xl font-semibold text-accent-soft-text dark:text-muted-foreground mt-1">{filteredReleases.length}</div>
        </div>
      </div>

      <UniversalFilterBar
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search drawing, contractor, engineer"
        searchAriaLabel="Search drawing, contractor, engineer"
        filters={
          <>
            <DesignMultiSelectDropdown
              label="Contractor"
              options={contractorOptions}
              selectedValues={selectedContractors}
              onChange={setSelectedContractors}
              placeholder="All contractors"
            />

            <DesignMultiSelectDropdown
              label="Revision"
              options={revisionOptions}
              selectedValues={selectedRevisions}
              onChange={setSelectedRevisions}
              placeholder="All revisions"
            />
          </>
        }
        activeFilterCount={selectedContractors.length + selectedRevisions.length + (searchQuery.trim() ? 1 : 0)}
        onResetFilters={() => {
          setSelectedContractors([]);
          setSelectedRevisions([]);
          setSearchQuery("");
        }}
        showingCount={filteredReleases.length}
        totalCount={releases.length}
        countLabel="releases"
        activeChips={
          selectedContractors.length > 0 || selectedRevisions.length > 0 ? (
            <>
              <span className="text-[11px] font-semibold text-muted-foreground mr-1">Active:</span>
              {selectedContractors.map(c => (
                <span
                  key={c}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-info-soft text-info-text border border-info-border text-[11px] font-medium"
                >
                  <span>Contractor: {c}</span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setSelectedContractors(selectedContractors.filter(x => x !== c))}
                    className="hover:text-info-text"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
              {selectedRevisions.map(rev => (
                <span
                  key={rev}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-success-soft text-success-text border border-success-border text-[11px] font-medium"
                >
                  <span>Revision: {rev}</span>
                  <button
                    aria-label="Close"
                    type="button"
                    onClick={() => setSelectedRevisions(selectedRevisions.filter(x => x !== rev))}
                    className="hover:text-success-text"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </>
          ) : undefined
        }
      />

      <div className="rounded-lg border border-border bg-surface overflow-hidden shadow-xs">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-sunken border-b border-border text-[11px] text-muted-foreground font-semibold">
                <th className="p-3.5 whitespace-nowrap min-w-[120px]">GFC release ID</th>
                <th className="p-3.5 whitespace-nowrap min-w-[280px]">Drawing code & title</th>
                <th className="p-3.5 text-center whitespace-nowrap min-w-[130px]">Certified revision</th>
                <th className="p-3.5 whitespace-nowrap min-w-[160px]">Site engineer</th>
                <th className="p-3.5 whitespace-nowrap min-w-[190px]">Civil contractor firm</th>
                <th className="p-3.5 whitespace-nowrap min-w-[130px]">Handover date</th>
                <th className="p-3.5 text-center whitespace-nowrap min-w-[120px]">Physical prints</th>
                <th className="p-3.5 text-right whitespace-nowrap min-w-[140px]">Certificate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredReleases.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-0">
                    <EmptyState compact kind="no-results" title="No GFC handover records match current filter criteria." />
                  </td>
                </tr>
              ) : (
                filteredReleases.map((rel) => (
                  <tr key={rel.id} className="hover:bg-sunken transition-colors">
                    <td className="p-3.5 font-mono font-semibold text-muted-foreground whitespace-nowrap min-w-[120px]">
                      #{rel.id}
                    </td>
                    <td className="p-3.5 min-w-[280px]">
                      <div className="font-mono font-semibold text-foreground whitespace-nowrap select-all">{rel.drawingCode}</div>
                      <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">{rel.drawingTitle}</div>
                    </td>
                    <td className="p-3.5 text-center whitespace-nowrap min-w-[130px]">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-success-soft text-success-text border border-success-border whitespace-nowrap">
                        {rel.revisionNumber} GFC
                      </span>
                    </td>
                    <td className="p-3.5 font-medium text-foreground whitespace-nowrap min-w-[160px]">
                      {rel.siteEngineerName}
                    </td>
                    <td className="p-3.5 text-foreground font-semibold whitespace-nowrap min-w-[190px]">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span>{rel.contractorFirm}</span>
                      </div>
                    </td>
                    <td className="p-3.5 font-mono text-muted-foreground whitespace-nowrap min-w-[130px]">
                      {rel.handoverDate ? designDate(rel.handoverDate) : "—"}
                    </td>
                    <td className="p-3.5 text-center font-mono font-semibold text-foreground whitespace-nowrap min-w-[120px]">
                      {rel.physicalCopiesIssued > 0 ? `${rel.physicalCopiesIssued} Sets` : "Pending dispatch"}
                    </td>
                    <td className="p-3.5 text-right whitespace-nowrap min-w-[160px]">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!rel.isDispatched && (
                          <Link
                            href="/design/transmittals"
                            className="h-7 px-2.5 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground font-semibold text-xs inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Send className="h-3 w-3 text-primary shrink-0" />
                            <span>Dispatch</span>
                          </Link>
                        )}
                        {rel.qrCodeToken ? (
                          <a
                            href={`/verify-drawing/${encodeURIComponent(rel.qrCodeToken)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-7 px-2.5 rounded-lg border border-success-border bg-success-soft text-success-text font-semibold text-xs inline-flex items-center gap-1 hover:opacity-90 transition-opacity whitespace-nowrap"
                          >
                            <QrCode className="h-3.5 w-3.5 shrink-0" />
                            <span>GFC pass</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toast.info(`No QR verification token generated yet for ${rel.drawingCode}. Open Approvals to issue GFC.`)}
                            className="h-7 px-2.5 rounded-lg border border-border bg-sunken text-muted-foreground font-semibold text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <QrCode className="h-3.5 w-3.5 shrink-0" />
                            <span>Pending QR</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
