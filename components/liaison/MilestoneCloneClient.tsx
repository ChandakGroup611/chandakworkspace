"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Activity, Check, CheckSquare, ChevronRight, Copy, Diamond, Download, Layers, Loader2, Pencil, Trash2 } from "lucide-react";
import type { CaseRow } from "@/lib/liaison/case-rows";
import {
  bulkDeleteLiaisonCases,
  cloneLiaisonMilestones,
  getMilestoneStagesForDrawer,
  previewBulkDeleteLiaisonCases,
  saveProjectAsPreDefinedTemplate,
  type BulkDeleteMilestonePreview,
  type DrawerStageRow,
} from "@/lib/actions/liaison";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DeleteMilestoneButton } from "./CaseClient";
import { LiveStagesDrawer, StageCountPill } from "./MilestoneStagesDrawer";
import { MultiLineActivityModal } from "./MultiLineActivityModal";
import { PriorityBadge, StatusBadge, fmtDate } from "./bits";

interface ProjectOption {
  id: string;
  name: string;
}

interface SubProjectOption {
  id: string;
  project_id: string;
  name: string;
}

function MiniTrack({ track }: { track: CaseRow["track"] }) {
  if (!track.length) return <span className="text-xs text-muted">No stages yet</span>;
  return (
    <div className="flex flex-wrap items-center gap-1" aria-hidden>
      {track.map((s, idx) => (
        <span
          key={`${idx}-${s.name}`}
          title={s.name}
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
            s.kind === "done"
              ? "border-success bg-success text-success-foreground"
              : s.kind === "skipped"
                ? "border-border bg-sunken text-muted"
                : s.kind === "late"
                  ? "border-danger bg-danger-soft text-danger-text"
                  : s.kind === "waiting" || s.kind === "approval"
                    ? "border-warning bg-warning-soft text-warning-text"
                    : s.kind === "active" || s.current
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-surface text-muted"
          }`}
        >
          {s.kind === "done" ? (
            <Check className="h-3.5 w-3.5" />
          ) : s.key ? (
            <Diamond className="h-3 w-3" />
          ) : (
            <span className="text-xs font-semibold tabular-nums leading-none">{idx + 1}</span>
          )}
        </span>
      ))}
    </div>
  );
}

export function MilestoneCloneClient({
  rows,
  canCreate = false,
  canEdit = false,
  canDelete = false,
  canExport = false,
  projects = [],
  subProjects = [],
}: {
  rows: CaseRow[];
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canExport?: boolean;
  projects?: ProjectOption[];
  subProjects?: SubProjectOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [exporting, setExporting] = useState(false);

  // Overlapping right-side stages drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [drawerTarget, setDrawerTarget] = useState<{ id: string; project_id: string; case_no: string; title: string } | null>(null);
  const [drawerStages, setDrawerStages] = useState<DrawerStageRow[]>([]);

  // Save Project as Pre Defined Template modal
  const [packModalOpen, setPackModalOpen] = useState(false);
  const [packProjectId, setPackProjectId] = useState<string>(projects[0]?.id || "");
  const [packName, setPackName] = useState("");
  const [savingPack, setSavingPack] = useState(false);

  // Quick 2-mode Daily Activity modal
  const [actOpen, setActOpen] = useState(false);
  const [actTarget, setActTarget] = useState<{ projectId: string; caseId: string; caseNo: string } | null>(null);

  const openStagesDrawer = async (c: CaseRow) => {
    setDrawerTarget({ id: c.id, project_id: c.project_id, case_no: c.case_no, title: c.title });
    setDrawerStages([]);
    setDrawerError(null);
    setDrawerLoading(true);
    setDrawerOpen(true);
    try {
      const res = await getMilestoneStagesForDrawer(c.id);
      if (!res.success) {
        setDrawerError(res.error);
      } else {
        setDrawerStages(res.data.stages);
      }
    } catch {
      setDrawerError("Could not load stages. Please try again.");
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleSaveProjectPack = async () => {
    const cleanName = packName.trim();
    if (!packProjectId) {
      toast.error("Select a project.");
      return;
    }
    if (!cleanName) {
      toast.error("Enter a template name.");
      return;
    }
    setSavingPack(true);
    try {
      const res = await saveProjectAsPreDefinedTemplate(packProjectId, cleanName);
      if (!res.success) {
        toast.error(res.error);
      } else {
        toast.success(
          `Saved "${res.data.name}" (${res.data.milestoneCount} milestones · ${res.data.stageCount} stages).`
        );
        setPackModalOpen(false);
        setPackName("");
        router.refresh();
      }
    } catch {
      toast.error("Failed to save Pre Defined Template.");
    } finally {
      setSavingPack(false);
    }
  };

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDelOpen, setBulkDelOpen] = useState(false);
  const [bulkDelLoading, setBulkDelLoading] = useState(false);
  const [bulkDelPreview, setBulkDelPreview] = useState<BulkDeleteMilestonePreview | null>(null);
  const [bulkDelReason, setBulkDelReason] = useState("");
  const [bulkDelBusy, setBulkDelBusy] = useState(false);

  const openBulkDeleteModal = async () => {
    if (selectedIds.length === 0) return;
    setBulkDelOpen(true);
    setBulkDelLoading(true);
    setBulkDelPreview(null);
    setBulkDelReason("");
    try {
      const res = await previewBulkDeleteLiaisonCases(selectedIds);
      if (!res.success) {
        toast.error(res.error);
        setBulkDelOpen(false);
        return;
      }
      setBulkDelPreview(res.data);
    } catch {
      toast.error("Could not load milestone delete preview.");
      setBulkDelOpen(false);
    } finally {
      setBulkDelLoading(false);
    }
  };

  const confirmBulkDelete = async () => {
    if (!bulkDelPreview || !bulkDelReason.trim()) return;
    setBulkDelBusy(true);
    try {
      const ids = bulkDelPreview.items.map((x) => x.id);
      const res = await bulkDeleteLiaisonCases(ids, bulkDelReason.trim());
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `Deleted ${res.data.deletedMilestones} milestone(s), ${res.data.deletedStages} stage(s) & ${res.data.deletedActivities} activity log(s).`
      );
      setBulkDelOpen(false);
      setBulkDelPreview(null);
      setBulkDelReason("");
      setSelectedIds([]);
      router.refresh();
    } catch {
      toast.error("Bulk delete failed.");
    } finally {
      setBulkDelBusy(false);
    }
  };
  const [modalOpen, setModalOpen] = useState(false);
  const [modalSourceIds, setModalSourceIds] = useState<string[]>([]);
  const [targetProjectId, setTargetProjectId] = useState<string>(projects[0]?.id || "");
  const [targetSubProjectId, setTargetSubProjectId] = useState<string>("");
  const [includeStages, setIncludeStages] = useState(true);
  const [newStartDate, setNewStartDate] = useState("");
  const [titleSuffix, setTitleSuffix] = useState("");

  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));
  const someSelected = selectedIds.length > 0 && !allSelected;

  const filteredSubProjects = useMemo(
    () => subProjects.filter((sp) => sp.project_id === targetProjectId),
    [subProjects, targetProjectId]
  );

  const openCloneModal = (ids: string[]) => {
    if (ids.length === 0) return;
    setModalSourceIds(ids);
    const firstRow = rows.find((r) => r.id === ids[0]);
    const defaultTarget =
      projects.find((p) => p.id !== firstRow?.project_id)?.id ||
      firstRow?.project_id ||
      projects[0]?.id ||
      "";
    setTargetProjectId(defaultTarget);
    setTargetSubProjectId("");
    setIncludeStages(true);
    setNewStartDate("");
    const sameProject = Boolean(firstRow && defaultTarget === firstRow.project_id);
    setTitleSuffix(sameProject ? " (Copy)" : "");
    setModalOpen(true);
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(rows.map((r) => r.id));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConfirmClone = () => {
    if (!targetProjectId) {
      toast.error("Choose a target project.");
      return;
    }
    startTransition(async () => {
      const res = await cloneLiaisonMilestones({
        sourceCaseIds: modalSourceIds,
        targetProjectId,
        targetSubProjectId: targetSubProjectId || null,
        includeStages,
        newStartDate: newStartDate || null,
        titleSuffix,
      });
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `Cloned ${res.data.clonedCount} milestone${res.data.clonedCount === 1 ? "" : "s"}${
          res.data.stagesCount > 0 ? ` & ${res.data.stagesCount} stage${res.data.stagesCount === 1 ? "" : "s"}` : ""
        } to ${res.data.targetProjectName}.`
      );
      setModalOpen(false);
      setSelectedIds([]);
      router.refresh();
    });
  };

  const handleExportExcel = async () => {
    if (!rows.length) return;
    setExporting(true);
    try {
      const { downloadWorkbook } = await import("./excel");
      const today = new Date().toISOString().slice(0, 10);
      await downloadWorkbook(`liaison-milestones-${today}.xlsx`, [
        {
          name: "Milestones",
          columns: [
            { header: "Milestone No", key: "case_no", width: 14 },
            { header: "Title", key: "title", width: 34 },
            { header: "Project", key: "project", width: 20 },
            { header: "Type", key: "type", width: 18 },
            { header: "Status", key: "status", width: 14 },
            { header: "Priority", key: "priority", width: 12 },
            { header: "Owner", key: "owner", width: 22 },
            { header: "Stages Done", key: "stages_done", width: 12 },
            { header: "Stages Total", key: "stages_total", width: 12 },
            { header: "Current Step", key: "current_stage", width: 24 },
            { header: "Open Tasks", key: "open_tasks", width: 12 },
            { header: "Ball Is With", key: "ball", width: 20 },
            { header: "Target / Forecast End", key: "finish", width: 18 },
            { header: "Slip Days", key: "slip_days", width: 12 },
          ],
          rows: rows.map((c) => ({
            case_no: c.case_no,
            title: c.title,
            project: c.project_name || "",
            type: c.type_name || "",
            status: c.status,
            priority: c.priority || "",
            owner: c.owner_name || "",
            stages_done: c.stages_done,
            stages_total: c.stages_total,
            current_stage: c.current_stage || "",
            open_tasks: c.open_tasks,
            ball: c.ball || "",
            finish: c.forecast_end || c.target_date || "",
            slip_days: c.slip_days || 0,
          })),
        },
      ]);
      toast.success(`Exported ${rows.length} milestone${rows.length === 1 ? "" : "s"} to Excel.`);
    } catch {
      toast.error("Couldn't build the Excel file. Try again.");
    } finally {
      setExporting(false);
    }
  };

  const showActions = canCreate || canEdit || canDelete;

  return (
    <div className="space-y-2.5">
      {/* Actions Toolbar */}
      {(canExport || canCreate) && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2 shadow-xs">
          <span className="text-[12.5px] font-medium text-muted">
            Showing {rows.length} milestone{rows.length === 1 ? "" : "s"}
          </span>
          <div className="flex flex-wrap items-center gap-2">
          {canCreate && projects.length > 0 && (
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const activeProj = rows[0]?.project_id || projects[0]?.id || "";
                setPackProjectId(activeProj);
                const pName = projects.find((p) => p.id === activeProj)?.name || "";
                setPackName(pName ? `${pName} Pre Defined Template` : "");
                setPackModalOpen(true);
              }}
              leftIcon={<Layers className="h-3.5 w-3.5" aria-hidden />}
            >
              Save as Pre Defined Template
            </AppButton>
          )}
          {canExport && (
            <AppButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleExportExcel}
              isLoading={exporting}
              leftIcon={<Download className="h-3.5 w-3.5" aria-hidden />}
            >
              Export to Excel
            </AppButton>
          )}
          </div>
        </div>
      )}

      {/* Bulk Selection Bar (Delete selected milestones with stage & activity preview) */}
      {canDelete && selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft/40 px-4 py-2.5">
          <span className="text-xs sm:text-sm font-semibold text-foreground">
            {selectedIds.length} milestone{selectedIds.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedIds([])}
            >
              Clear
            </AppButton>
            <AppButton
              type="button"
              variant="destructive"
              size="sm"
              onClick={openBulkDeleteModal}
              className="gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              Delete selected ({selectedIds.length})
            </AppButton>
          </div>
        </div>
      )}

      {/* Impressive Mobile Milestone Cards (< lg) */}
      <ul className="space-y-3 lg:hidden">
        {rows.map((c) => {
          const closed = c.status === "Closed" || c.status === "Dropped";
          const late = c.slip_days > 0 && !closed;
          const isChecked = selectedIds.includes(c.id);
          return (
            <li
              key={`mob-${c.id}`}
              className={`rounded-2xl border bg-surface p-4 shadow-sm space-y-3 ${
                isChecked ? "border-primary ring-1 ring-primary/30" : "border-border"
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-start gap-2.5">
                  {canCreate && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${c.case_no}`}
                      checked={isChecked}
                      onChange={() => toggleOne(c.id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-border accent-primary cursor-pointer"
                    />
                  )}
                  <Link href={`/liaison/cases/${c.id}`} className="min-w-0">
                    <p className="text-xs font-medium text-muted">
                      {c.case_no} · {c.project_name}
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold leading-snug text-heading break-words">
                      {c.title}
                    </h3>
                  </Link>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  <StatusBadge status={c.status} />
                  {c.approval_status === "PENDING" && (
                    <AppBadge variant="warning">Pending approval</AppBadge>
                  )}
                  {c.parent_case_id && (
                    <AppBadge variant="neutral">↳ Sub-milestone</AppBadge>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-sunken/40 p-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-muted">Owner</div>
                  <div className="mt-0.5 truncate text-sm font-semibold text-foreground">
                    {c.owner_name || "No owner"}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-muted">Target date</div>
                  {c.forecast_end || c.target_date ? (
                    <>
                      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${late ? "text-danger-text" : "text-foreground"}`}>
                        {fmtDate(c.forecast_end || c.target_date)}
                      </div>
                      <div className={`text-xs font-medium ${late ? "text-danger-text" : "text-success-text"}`}>
                        {late ? `${c.slip_days}d behind plan` : closed ? "Closed" : "On plan"}
                      </div>
                    </>
                  ) : (
                    <div className="mt-0.5 text-sm font-medium text-muted">No dates</div>
                  )}
                </div>
                <div className="min-w-0 col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                  <div className="min-w-0 flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted">
                      {c.stages_total > 0 ? "Stage journey" : "Stages"}
                    </span>
                    {c.stages_total > 0 ? <MiniTrack track={c.track} /> : <span className="text-sm font-medium text-foreground">No stages yet</span>}
                  </div>
                  <StageCountPill
                    count={c.stages_total}
                    onClick={() => openStagesDrawer(c)}
                  />
                </div>
                {(c.ball || c.also_with.length > 0) && !closed && (
                  <div className="min-w-0 col-span-2 flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
                    <span className="text-xs font-medium text-muted">Ball is with</span>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        c.ball_is_authority && !c.also_with.length
                          ? "bg-warning-soft text-warning-text"
                          : "bg-primary/10 text-primary"
                      }`}
                    >
                      {c.ball}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setActTarget({ projectId: c.project_id, caseId: c.id, caseNo: c.case_no });
                    setActOpen(true);
                  }}
                  aria-label={`Log daily activity for ${c.case_no}`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-primary/35 bg-accent-soft/40 px-3.5 text-sm font-semibold text-accent-soft-text hover:bg-accent-soft cursor-pointer"
                >
                  <Activity className="h-4 w-4" aria-hidden />
                  <span>Activity</span>
                </button>
                <div className="flex items-center gap-1">
                  {canEdit && (
                    <Link
                      href={c.project_id ? `/liaison/projects/${c.project_id}/schedule` : `/liaison/milestones/${c.id}/edit`}
                      aria-label={`Edit ${c.case_no}`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border text-subtle hover:bg-surface-hover hover:text-foreground"
                    >
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Link>
                  )}
                  {canDelete && (
                    <DeleteMilestoneButton compact caseId={c.id} caseNo={c.case_no} title={c.title} />
                  )}
                  <Link
                    href={`/liaison/cases/${c.id}`}
                    aria-label={`Open ${c.case_no}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border text-muted hover:bg-surface-hover hover:text-foreground"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Desktop Structured Table (lg+) — fixed generous Journey width so circle 5 never clips */}
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm lg:block">
        <div
          className={`grid gap-3 border-b border-border bg-sunken px-4 py-2.5 text-xs font-medium text-muted items-center min-w-[1040px] ${
            canCreate
              ? "grid-cols-[24px_minmax(220px,1.4fr)_184px_minmax(180px,1.05fr)_140px_125px_190px]"
              : "grid-cols-[minmax(220px,1.4fr)_184px_minmax(180px,1.05fr)_140px_125px_190px]"
          }`}
        >
          {canCreate && (
            <input
              type="checkbox"
              aria-label="Select all milestones"
              checked={allSelected}
              ref={(el) => {
                if (el) el.indeterminate = someSelected;
              }}
              onChange={toggleAll}
              className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
            />
          )}
          <span>Milestone</span>
          <span>Journey</span>
          <span>Current step</span>
          <span>Ball is with</span>
          <span>Finish</span>
          <span className="text-right">{showActions ? "Actions" : ""}</span>
        </div>

        <ul className="divide-y divide-border min-w-[1040px]">
          {rows.map((c) => {
            const closed = c.status === "Closed" || c.status === "Dropped";
            const late = c.slip_days > 0 && !closed;
            const isChecked = selectedIds.includes(c.id);
            return (
              <li
                key={c.id}
                className={`group grid gap-3 px-4 py-3.5 items-center hover:bg-surface-hover ${
                  isChecked ? "bg-primary/5" : ""
                } ${
                  canCreate
                    ? "grid-cols-[24px_minmax(220px,1.4fr)_184px_minmax(180px,1.05fr)_140px_125px_190px]"
                    : "grid-cols-[minmax(220px,1.4fr)_184px_minmax(180px,1.05fr)_140px_125px_190px]"
                }`}
              >
                {canCreate && (
                  <input
                    type="checkbox"
                    aria-label={`Select ${c.case_no}`}
                    checked={isChecked}
                    onChange={() => toggleOne(c.id)}
                    className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                  />
                )}
                <Link href={`/liaison/cases/${c.id}`} className="min-w-0 block">
                  <p className="text-xs font-medium text-muted">
                    {c.case_no} · {c.project_name}
                    {c.type_name ? ` · ${c.type_name}` : ""}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-heading leading-snug break-words">
                    {c.title}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <StatusBadge status={c.status} />
                    {c.approval_status === "PENDING" && (
                      <AppBadge variant="warning">Pending approval</AppBadge>
                    )}
                    {c.parent_case_id && (
                      <AppBadge variant="neutral">↳ Sub-milestone</AppBadge>
                    )}
                    {c.priority === "High" && <PriorityBadge priority={c.priority} />}
                  </div>
                </Link>
                <div className="flex min-w-0 flex-col items-start gap-1.5">
                  <MiniTrack track={c.track} />
                  <StageCountPill
                    count={c.stages_total}
                    onClick={() => openStagesDrawer(c)}
                  />
                </div>
                <Link href={`/liaison/cases/${c.id}`} className="min-w-0 block">
                  <p className="text-sm font-semibold text-foreground leading-snug break-words">
                    {closed
                      ? `Milestone ${c.status.toLowerCase()}`
                      : c.current_stage
                        ? `Step ${c.current_stage}`
                        : c.stages_total
                          ? "All steps closed"
                          : "No stages yet"}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {c.owner_name || "No owner"}
                  </p>
                </Link>
                <div className="min-w-0">
                  {c.ball && !closed ? (
                    <span
                      className={`inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        c.ball_is_authority && !c.also_with.length
                          ? "bg-warning-soft text-warning-text"
                          : "bg-primary/10 text-primary"
                      }`}
                    >
                      {c.ball}
                    </span>
                  ) : (
                    <span className="text-sm text-muted">
                      {closed ? c.status : "—"}
                    </span>
                  )}
                  {c.also_with.length > 0 && (
                    <p className="mt-1 truncate text-xs font-medium text-warning-text">
                      Also with {c.also_with.join(", ")}
                    </p>
                  )}
                </div>
                <div>
                  {c.forecast_end || c.target_date ? (
                    <>
                      <p
                        className={`text-sm font-semibold tabular-nums whitespace-nowrap ${
                          late ? "text-danger-text" : "text-foreground"
                        }`}
                      >
                        {fmtDate(c.forecast_end || c.target_date)}
                      </p>
                      <p className={`text-xs font-medium ${late ? "text-danger-text" : "text-muted"}`}>
                        {late
                          ? `${c.slip_days}d behind plan`
                          : closed
                            ? "Target date"
                            : "On plan"}
                      </p>
                    </>
                  ) : (
                    <span className="text-sm text-muted">No dates</span>
                  )}
                </div>

                <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => {
                      setActTarget({ projectId: c.project_id, caseId: c.id, caseNo: c.case_no });
                      setActOpen(true);
                    }}
                    aria-label={`Log daily activity for ${c.case_no}`}
                    title="Log daily activity"
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-primary/35 bg-surface px-2.5 text-xs font-semibold text-accent-soft-text hover:bg-accent-soft/65 whitespace-nowrap cursor-pointer"
                  >
                    <Activity className="h-3.5 w-3.5" aria-hidden />
                    <span>Activity</span>
                  </button>
                  {false && canCreate && (
                    <button
                      type="button"
                      onClick={() => openCloneModal([c.id])}
                      aria-label={`Clone ${c.case_no}`}
                      title={`Clone ${c.case_no}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-subtle transition-colors hover:border-primary/40 hover:bg-surface-hover hover:text-primary"
                    >
                      <Copy className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                  {canEdit && (
                    <Link
                      href={c.project_id ? `/liaison/projects/${c.project_id}/schedule` : `/liaison/milestones/${c.id}/edit`}
                      aria-label={`Edit ${c.case_no}`}
                      title={`Edit ${c.case_no} linked schedule`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-subtle transition-colors hover:border-primary/40 hover:bg-surface-hover hover:text-primary"
                    >
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Link>
                  )}
                  {canDelete && (
                    <DeleteMilestoneButton
                      caseId={c.id}
                      caseNo={c.case_no}
                      title={c.title}
                      compact
                    />
                  )}
                  {!showActions && (
                    <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Single / Bulk Clone Dialog */}
      <Dialog open={modalOpen} onOpenChange={(o) => !pending && setModalOpen(o)}>
        <DialogContent className="max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Clone {modalSourceIds.length} milestone{modalSourceIds.length === 1 ? "" : "s"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <label
                htmlFor="clone-target-project"
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Target project *
              </label>
              <select
                id="clone-target-project"
                value={targetProjectId}
                onChange={(e) => {
                  const next = e.target.value;
                  setTargetProjectId(next);
                  setTargetSubProjectId("");
                  const firstRow = rows.find((r) => r.id === modalSourceIds[0]);
                  if (firstRow && next === firstRow.project_id && !titleSuffix) {
                    setTitleSuffix(" (Copy)");
                  } else if (firstRow && next !== firstRow.project_id && titleSuffix === " (Copy)") {
                    setTitleSuffix("");
                  }
                }}
                className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredSubProjects.length > 0 && (
              <div>
                <label
                  htmlFor="clone-target-subproject"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Sub-project (optional)
                </label>
                <select
                  id="clone-target-subproject"
                  value={targetSubProjectId}
                  onChange={(e) => setTargetSubProjectId(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">None</option>
                  {filteredSubProjects.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-sunken/40 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={includeStages}
                onChange={(e) => setIncludeStages(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              />
              <div className="text-xs">
                <span className="font-semibold text-foreground block">
                  Include child stages
                </span>
                <span className="text-muted">
                  Copies stage sequence, names, authority &amp; duration as fresh Open steps (clears completion dates &amp; approvals).
                </span>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="clone-new-start"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Shift dates from start (optional)
                </label>
                <input
                  id="clone-new-start"
                  type="date"
                  value={newStartDate}
                  onChange={(e) => setNewStartDate(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label
                  htmlFor="clone-title-suffix"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Title suffix (optional)
                </label>
                <input
                  id="clone-title-suffix"
                  type="text"
                  placeholder="e.g. (Copy)"
                  value={titleSuffix}
                  onChange={(e) => setTitleSuffix(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            <p className="text-[11px] text-muted">
              Cloned milestones always start with status <strong>Open</strong> and fresh sequential numbers (e.g. LC-028, LC-029…). Historical payments, letters &amp; documents are not copied.
            </p>
          </div>

          <DialogFooter className="gap-2">
            <AppButton
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </AppButton>
            <AppButton
              type="button"
              disabled={pending || !targetProjectId}
              onClick={handleConfirmClone}
              className="gap-1.5"
            >
              {pending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Copy className="h-4 w-4" aria-hidden />
              )}
              <span>
                {pending
                  ? "Cloning..."
                  : `Clone ${modalSourceIds.length} milestone${modalSourceIds.length === 1 ? "" : "s"}`}
              </span>
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Save Project as Pre Defined Template Dialog */}
      <Dialog open={packModalOpen} onOpenChange={(o) => !savingPack && setPackModalOpen(o)}>
        <DialogContent className="max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Save as Pre Defined Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-semibold text-foreground">
                Source project
              </label>
              <select
                value={packProjectId}
                onChange={(e) => {
                  setPackProjectId(e.target.value);
                  const pName = projects.find((p) => p.id === e.target.value)?.name || "";
                  if (pName) setPackName(`${pName} Pre Defined Template`);
                }}
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-[13.5px]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-semibold text-foreground">
                Template name
              </label>
              <input
                type="text"
                value={packName}
                onChange={(e) => setPackName(e.target.value)}
                placeholder="e.g. Kanheri Standard High-Rise"
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-[13.5px]"
              />
            </div>
            <p className="text-[12px] text-muted">
              Captures all active milestones of this project along with their nested stages (including milestones with 0 stages) and default owners.
            </p>
          </div>
          <DialogFooter className="flex-wrap gap-2">
            <AppButton
              type="button"
              variant="secondary"
              disabled={savingPack}
              onClick={() => setPackModalOpen(false)}
            >
              Cancel
            </AppButton>
            <AppButton
              type="button"
              variant="primary"
              isLoading={savingPack}
              onClick={handleSaveProjectPack}
            >
              Save template
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Impact Preview Modal */}
      <Dialog
        open={bulkDelOpen}
        onOpenChange={(open) => {
          if (!open && !bulkDelBusy) {
            setBulkDelOpen(false);
            setBulkDelPreview(null);
            setBulkDelReason("");
          }
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-danger-text">
              <Trash2 className="h-4 w-4" aria-hidden />
              Delete selected milestones?
            </DialogTitle>
          </DialogHeader>
          {bulkDelLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Checking linked stages and daily activities…
            </div>
          ) : bulkDelPreview ? (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg border border-danger-border bg-danger-soft/45 px-3 py-2.5 text-xs text-danger-text">
                Deleting{" "}
                <strong>
                  {bulkDelPreview.items.length} milestone{bulkDelPreview.items.length === 1 ? "" : "s"}
                </strong>{" "}
                will also remove{" "}
                <strong>
                  {bulkDelPreview.totalStages} stage{bulkDelPreview.totalStages === 1 ? "" : "s"}
                </strong>{" "}
                and{" "}
                <strong>
                  {bulkDelPreview.totalActivities} daily activit
                  {bulkDelPreview.totalActivities === 1 ? "y" : "ies"}
                </strong>{" "}
                linked to them.
              </div>
              <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface">
                {bulkDelPreview.items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-semibold text-primary mr-1.5">{item.case_no}</span>
                      <span className="font-medium text-heading break-words">{item.title}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-full border border-border bg-sunken px-2 py-0.5 font-semibold text-foreground tabular-nums">
                        {item.stagesCount} stage{item.stagesCount === 1 ? "" : "s"}
                      </span>
                      <span className="rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 font-semibold text-warning-text tabular-nums">
                        {item.activitiesCount} activit{item.activitiesCount === 1 ? "y" : "ies"}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-foreground">Reason for deleting *</span>
                <input
                  type="text"
                  value={bulkDelReason}
                  onChange={(e) => setBulkDelReason(e.target.value)}
                  placeholder="e.g. Duplicate milestones created during testing"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </label>
            </div>
          ) : null}
          <DialogFooter className="gap-2">
            <AppButton
              type="button"
              variant="outline"
              disabled={bulkDelBusy}
              onClick={() => {
                setBulkDelOpen(false);
                setBulkDelPreview(null);
                setBulkDelReason("");
              }}
            >
              Cancel
            </AppButton>
            <AppButton
              type="button"
              variant="destructive"
              isLoading={bulkDelBusy}
              disabled={bulkDelLoading || !bulkDelPreview || !bulkDelReason.trim()}
              onClick={confirmBulkDelete}
            >
              Delete all ({bulkDelPreview?.items.length || selectedIds.length})
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Overlapping Right-Side Stages Drawer */}
      <LiveStagesDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        loading={drawerLoading}
        error={drawerError}
        caseId={drawerTarget?.id || null}
        projectId={drawerTarget?.project_id || null}
        caseNo={drawerTarget?.case_no || ""}
        title={drawerTarget?.title || "Milestone stages"}
        stages={drawerStages}
      />

      <MultiLineActivityModal
        open={actOpen}
        onOpenChange={setActOpen}
        defaultProjectId={actTarget?.projectId || null}
        defaultCaseId={actTarget?.caseId || null}
        onSaved={() => router.refresh()}
      />
    </div>
  );
}
