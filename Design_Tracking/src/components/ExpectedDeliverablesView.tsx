"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Edit2, ExternalLink, Link2, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import type { UploadDrawingPrefill } from "./UploadDrawingModal";
import { LiveTenderMatrixView } from "./LiveTenderMatrixView";
import { toast } from "react-toastify";
import {
  deleteExpectedDeliverableAction,
  fetchExpectedDeliverablesAction,
  matchExpectedDeliverableAction,
  saveExpectedDeliverableAction,
  type ExpectedDeliverableRow,
  type UnmatchedDrawingRow,
} from "@/lib/actions/design-cockpit";
import { useConfirmDialog } from "@/components/ui/useConfirmDialog";
import { MetricStrip } from "@/components/ui/MetricStrip";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";

const inputCls = "w-full text-xs rounded-lg bg-surface border border-border px-2.5 py-2 text-foreground";

interface ExpectedDeliverablesViewProps {
  onOpenUploadModal?: (prefill: UploadDrawingPrefill) => void;
  onOpenReviewModal?: (drawingId: string) => void;
}

export const ExpectedDeliverablesView: React.FC<ExpectedDeliverablesViewProps> = ({
  onOpenUploadModal,
  onOpenReviewModal,
}) => {
  const [askConfirm, confirmDialog] = useConfirmDialog();
  const [deliverables, setDeliverables] = useState<ExpectedDeliverableRow[]>([]);
  const [unmatched, setUnmatched] = useState<UnmatchedDrawingRow[]>([]);
  const [summary, setSummary] = useState({ totalExpected: 0, submitted: 0, pending: 0, approved: 0, overdue: 0, unmatched: 0 });
  const [masters, setMasters] = useState<{
    projects: { id: string; name: string }[];
    towers: { id: string; projectId: string; name: string }[];
    packages: { id: string; name: string }[];
    subPackages: { id: string; disciplineId: string; name: string; defaultConsultant: string | null }[];
    consultants: { id: string; name: string }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"EXPECTED" | "UNMATCHED" | "TENDER_MATRIX">("EXPECTED");

  // Add/Edit form
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState("");
  const [towerId, setTowerId] = useState("");
  const [packageId, setPackageId] = useState("");
  const [subPackageId, setSubPackageId] = useState("");
  const [consultantId, setConsultantId] = useState("");
  const [expectedRef, setExpectedRef] = useState("");
  const [title, setTitle] = useState("");
  const [plannedDate, setPlannedDate] = useState("");
  const [responsibleParty, setResponsibleParty] = useState("");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("MEDIUM");
  const [milestoneName, setMilestoneName] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchExpectedDeliverablesAction();
    setLoading(false);
    if (!res.success) return toast.error(res.error || "Could not load expected deliverables.");
    setDeliverables(res.deliverables || []);
    setUnmatched(res.unmatchedDrawings || []);
    if (res.summary) setSummary(res.summary);
    if (res.masters) {
      setMasters(res.masters);
      if (!projectId && res.masters.projects[0]) setProjectId(res.masters.projects[0].id);
      if (!packageId && res.masters.packages[0]) setPackageId(res.masters.packages[0].id);
    }
  }, [projectId, packageId]);

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return deliverables;
    return deliverables.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        (d.expectedDrawingRef || "").toLowerCase().includes(q) ||
        d.projectName.toLowerCase().includes(q) ||
        d.packageName.toLowerCase().includes(q) ||
        (d.consultantName || "").toLowerCase().includes(q)
    );
  }, [deliverables, query]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const sp = masters?.subPackages.find((s) => s.id === subPackageId);
    const cons = masters?.consultants.find((c) => c.id === consultantId);
    const res = await saveExpectedDeliverableAction({
      id: editingId || undefined,
      projectId,
      towerId: towerId || null,
      packageId,
      subPackageId: subPackageId || null,
      subPackageName: sp?.name || null,
      consultantId: consultantId || null,
      consultantName: cons?.name || null,
      expectedDrawingRef: expectedRef || null,
      title,
      plannedSubmissionDate: plannedDate || null,
      responsibleParty: responsibleParty || null,
      priority,
      milestoneName: milestoneName || null,
    });
    setSaving(false);
    if (!res.success) return toast.error(res.error || "Save failed.");
    toast.success("Expected deliverable saved.");
    setFormOpen(false);
    setEditingId(null);
    setTitle("");
    setExpectedRef("");
    load();
  };

  return (
    <div className="space-y-4 text-xs">
      {confirmDialog}
      <MetricStrip
        columns={6}
        items={[
          { id: "total", label: "Total expected", value: summary.totalExpected, tone: "neutral" },
          { id: "submitted", label: "Submitted", value: summary.submitted, tone: "accent" },
          { id: "pending", label: "Pending", value: summary.pending, tone: "warning" },
          { id: "approved", label: "Approved", value: summary.approved, tone: "success" },
          { id: "overdue", label: "Overdue", value: summary.overdue, tone: "danger" },
          { id: "unmatched", label: "Unmatched drawings", value: summary.unmatched, tone: "info" },
        ]}
      />

      <UniversalFilterBar
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search expected deliverables…"
        searchAriaLabel="Search expected deliverables"
        searchRight={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/design/tracker"
              className="inline-flex items-center gap-1.5 px-3 min-h-10 sm:h-9 rounded-[var(--radius-button)] border border-border bg-surface hover:bg-sunken font-semibold text-foreground"
            >
              <ExternalLink className="h-3.5 w-3.5 text-primary" />
              <span>Open tracker</span>
            </Link>
            <button
              type="button"
              onClick={() => load()}
              className="inline-flex items-center gap-1.5 px-3 min-h-10 sm:h-9 rounded-[var(--radius-button)] border border-border bg-surface hover:bg-sunken font-semibold cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setTitle("");
                setExpectedRef("");
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-10 sm:h-9 rounded-[var(--radius-button)] bg-theme-btn-primary text-theme-btn-primary-text font-semibold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add expected deliverable</span>
            </button>
          </div>
        }
        filters={
          <div className="flex flex-wrap items-center gap-1 bg-sunken p-1 rounded-lg border border-border">
            <button
              type="button"
              onClick={() => setTab("EXPECTED")}
              className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${tab === "EXPECTED" ? "bg-surface text-primary shadow-xs border border-border" : "text-muted-foreground"}`}
            >
              Expected Schedule ({deliverables.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("UNMATCHED")}
              className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${tab === "UNMATCHED" ? "bg-surface text-primary shadow-xs border border-border" : "text-muted-foreground"}`}
            >
              Unmatched Drawings ({unmatched.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("TENDER_MATRIX")}
              className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${tab === "TENDER_MATRIX" ? "bg-surface text-primary shadow-xs border border-border" : "text-muted-foreground"}`}
            >
              Live tender matrix
            </button>
          </div>
        }
        activeFilterCount={query.trim() ? 1 : 0}
        onResetFilters={() => setQuery("")}
        showingCount={tab === "EXPECTED" ? filtered.length : unmatched.length}
        totalCount={tab === "EXPECTED" ? deliverables.length : unmatched.length}
        countLabel={tab === "EXPECTED" ? "deliverables" : "unmatched drawings"}
      />

      {formOpen && masters && (
        <form onSubmit={handleSave} className="bg-surface border border-border rounded-xl p-4 space-y-3">
          <div className="font-semibold text-sm">{editingId ? "Edit Expected Deliverable" : "New Expected Deliverable"}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Project *</span>
              <select required value={projectId} onChange={(e) => { setProjectId(e.target.value); setTowerId(""); }} className={inputCls}>
                {masters.projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Sub-project / tower</span>
              <select value={towerId} onChange={(e) => setTowerId(e.target.value)} className={inputCls}>
                <option value="">All / site-wide</option>
                {masters.towers.filter((t) => t.projectId === projectId).map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Package (Discipline) *</span>
              <select required value={packageId} onChange={(e) => { setPackageId(e.target.value); setSubPackageId(""); }} className={inputCls}>
                {masters.packages.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Sub-package</span>
              <select
                value={subPackageId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setSubPackageId(sid);
                  const sp = masters.subPackages.find((x) => x.id === sid);
                  if (sp?.defaultConsultant && !consultantId) {
                    const c = masters.consultants.find((x) => x.name === sp.defaultConsultant);
                    if (c) setConsultantId(c.id);
                  }
                }}
                className={inputCls}
              >
                <option value="">Select sub-package…</option>
                {masters.subPackages.filter((s) => s.disciplineId === packageId).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Consultant</span>
              <select value={consultantId} onChange={(e) => setConsultantId(e.target.value)} className={inputCls}>
                <option value="">Select consultant…</option>
                {masters.consultants.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Expected drawing ref</span>
              <input value={expectedRef} onChange={(e) => setExpectedRef(e.target.value)} className={`${inputCls} font-mono`} placeholder="e.g. EXP-STR-001" />
            </label>
            <label className="space-y-1 block sm:col-span-2">
              <span className="font-semibold text-muted-foreground">Drawing Title / Description *</span>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="e.g. Podium Slab Reinforcement Plan" />
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Planned submission date</span>
              <input type="date" value={plannedDate} onChange={(e) => setPlannedDate(e.target.value)} className={inputCls} />
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Responsible party</span>
              <input value={responsibleParty} onChange={(e) => setResponsibleParty(e.target.value)} className={inputCls} placeholder="Team or contact" />
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Priority</span>
              <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className={inputCls}>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold text-muted-foreground">Milestone</span>
              <input value={milestoneName} onChange={(e) => setMilestoneName(e.target.value)} className={inputCls} placeholder="e.g. Tender / GFC Stage" />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className="px-3 py-1.5 rounded-lg border border-border cursor-pointer">Cancel</button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold cursor-pointer">
              <Check className="h-3.5 w-3.5" />
              <span>{saving ? "Saving…" : "Save Deliverable"}</span>
            </button>
          </div>
        </form>
      )}

      {tab === "TENDER_MATRIX" ? (
        <LiveTenderMatrixView />
      ) : tab === "EXPECTED" ? (
        <div className="bg-surface border border-border rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-sunken border-b border-border text-xs text-muted-foreground theme-label">
              <tr>
                <th className="py-2.5 px-3">Ref &amp; Title</th>
                <th className="py-2.5 px-3">Project / package</th>
                <th className="py-2.5 px-3">Consultant</th>
                <th className="py-2.5 px-3">Planned date</th>
                <th className="py-2.5 px-3">Matched drawing</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr><td colSpan={6} className="py-8 text-center text-muted-foreground"><ChandakLoader size="sm" /></td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">No expected deliverables configured yet.</td></tr>
              ) : (
                filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-sunken/30">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-foreground">{d.title}</div>
                      <div className="text-xs font-mono text-muted-foreground">{d.expectedDrawingRef || "—"} • {d.priority}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div>{d.projectName}{d.towerName ? ` / ${d.towerName}` : ""}</div>
                      <div className="text-xs text-muted-foreground">{d.packageName}{d.subPackageName ? ` / ${d.subPackageName}` : ""}</div>
                    </td>
                    <td className="py-2.5 px-3">{d.consultantName || "—"}</td>
                    <td className="py-2.5 px-3">
                      <span className={d.isOverdue ? "text-danger-text font-semibold" : ""}>{d.plannedSubmissionDate || "—"}</span>
                      {d.isOverdue && <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded bg-danger-soft text-danger-text">Overdue</span>}
                    </td>
                    <td className="py-2.5 px-3">
                      {d.matchedDrawingId ? (
                        <div className="space-y-0.5">
                          {onOpenReviewModal ? (
                            <button
                              type="button"
                              onClick={() => onOpenReviewModal(d.matchedDrawingId!)}
                              className="font-mono font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                              title="Open drawing review & approval"
                            >
                              <span>{d.matchedDrawingNumber} (R{d.matchedRevNo ?? 0})</span>
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          ) : (
                            <Link
                              href="/design/drawings"
                              className="font-mono font-semibold text-primary hover:underline inline-flex items-center gap-1"
                            >
                              <span>{d.matchedDrawingNumber} (R{d.matchedRevNo ?? 0})</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                          <div className="text-xs text-muted-foreground">{d.matchedDrawingStatus}</div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-warning-text font-semibold">Pending submission</span>
                          {onOpenUploadModal && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenUploadModal({
                                  projectId: d.projectId,
                                  projectName: d.projectName,
                                  packageName: d.packageName,
                                  subPackage: d.subPackageName || undefined,
                                  consultant: d.consultantName || undefined,
                                  referenceNumber: d.expectedDrawingRef || undefined,
                                  title: d.title,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-primary/40 bg-accent-soft text-primary text-xs font-semibold hover:opacity-90 cursor-pointer"
                              title="Upload drawing prefilled with this deliverable"
                            >
                              <Upload className="h-3 w-3" /> Upload
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-1">
                      <button
                        type="button"
                        aria-label={`Edit ${d.title}`}
                        onClick={() => {
                          setEditingId(d.id);
                          setProjectId(d.projectId);
                          setTowerId(d.towerId || "");
                          setPackageId(d.packageId);
                          setSubPackageId(d.subPackageId || "");
                          setConsultantId(d.consultantId || "");
                          setExpectedRef(d.expectedDrawingRef || "");
                          setTitle(d.title);
                          setPlannedDate(d.plannedSubmissionDate || "");
                          setResponsibleParty(d.responsibleParty || "");
                          setPriority(d.priority);
                          setMilestoneName(d.milestoneName || "");
                          setFormOpen(true);
                        }}
                        className="p-1 rounded border border-border hover:bg-sunken cursor-pointer"
                      >
                        <Edit2 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${d.title}`}
                        onClick={async () => {
                          if (!(await askConfirm({ title: "Delete this expected deliverable?", tone: "danger", confirmLabel: "Delete" }))) return;
                          const res = await deleteExpectedDeliverableAction(d.id);
                          if (res.success) { toast.success("Deleted."); load(); }
                          else toast.error(res.error || "Delete failed.");
                        }}
                        className="p-1 rounded border border-border text-danger-text hover:bg-danger-soft cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-sunken border-b border-border text-xs text-muted-foreground theme-label">
              <tr>
                <th className="py-2.5 px-3">Drawing</th>
                <th className="py-2.5 px-3">Project / package</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Match to expected deliverable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {unmatched.length === 0 ? (
                <tr><td colSpan={4} className="py-8 text-center text-muted-foreground">All uploaded drawings are matched.</td></tr>
              ) : (
                unmatched.map((u) => (
                  <tr key={u.drawingId}>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-semibold">{u.drawingNumber}</div>
                      <div className="text-xs text-muted-foreground">{u.title}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div>{u.projectName}</div>
                      <div className="text-xs text-muted-foreground">{u.packageName}</div>
                    </td>
                    <td className="py-2.5 px-3">{u.drawingRegisterStatus}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <select
                          defaultValue=""
                          onChange={async (e) => {
                            const eid = e.target.value;
                            if (!eid) return;
                            const res = await matchExpectedDeliverableAction({ expectedId: eid, drawingId: u.drawingId });
                            if (res.success) { toast.success("Drawing matched."); load(); }
                            else toast.error(res.error || "Match failed.");
                          }}
                          className="rounded border border-border bg-background px-2 py-1 text-xs"
                        >
                          <option value="">Link to pending expected deliverable…</option>
                          {deliverables
                            .filter((d) => !d.matchedDrawingId && d.projectId === u.projectId)
                            .map((d) => (
                              <option key={d.id} value={d.id}>{d.expectedDrawingRef ? `[${d.expectedDrawingRef}] ` : ""}{d.title}</option>
                            ))}
                        </select>
                        <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
