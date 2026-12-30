"use client";

import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React, { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Activity, ArrowDown, ArrowUp, Check, CheckSquare, ChevronRight, Columns3, Copy, Diamond, Download, GripVertical, Layers, Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import type { CaseRow } from "@/lib/liaison/case-rows";
import { getMilestoneExtensionInfo, getMilestoneOverdueDays, getMilestoneWindow } from "@/lib/liaison/milestone-metrics";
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

interface MilestoneColDef {
  key: MilestoneColKey;
  label: string;
  width: number;
  visible: boolean;
  locked?: boolean;
  align?: "left" | "right";
}

type MilestoneColKey =
  | "case_no"
  | "milestone"
  | "project"
  | "status"
  | "journey"
  | "current_step"
  | "owner"
  | "schedule"
  | "extended"
  | "actions";

const MIN_COL_WIDTH = 60;
const MAX_COL_WIDTH = 480;
const CHECK_COL_WIDTH = 40;

const DEFAULT_MILESTONE_COLS: MilestoneColDef[] = [
  { key: "case_no", label: "No.", width: 92, visible: true },
  { key: "milestone", label: "Milestone", width: 255, visible: true, locked: true },
  { key: "project", label: "Project", width: 110, visible: true },
  { key: "status", label: "Status", width: 145, visible: true },
  { key: "journey", label: "Journey", width: 208, visible: true },
  { key: "current_step", label: "Current step", width: 205, visible: true },
  { key: "owner", label: "Owner", width: 130, visible: true },
  { key: "schedule", label: "Schedule", width: 185, visible: true },
  { key: "extended", label: "Extended date", width: 140, visible: true },
  { key: "actions", label: "Actions", width: 165, visible: true, locked: true, align: "right" },
];

export function MilestoneCloneClient({
  rows,
  today,
  currentUserId = "anon",
  caseNoById = {},
  canCreate = false,
  canSavePack = false,
  canEdit = false,
  canDelete = false,
  canExport = false,
  projects = [],
  subProjects = [],
}: {
  rows: CaseRow[];
  today?: string;
  currentUserId?: string;
  caseNoById?: Record<string, string>;
  canCreate?: boolean;
  canSavePack?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canExport?: boolean;
  projects?: ProjectOption[];
  subProjects?: SubProjectOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [exporting, setExporting] = useState(false);

  // Per-user customizable columns: show/hide (incl. No.), drag-to-reorder, resize widths, save/reset
  const viewStorageKey = `liaison:milestones:view:${currentUserId || "anon"}`;
  const [cols, setCols] = useState<MilestoneColDef[]>(DEFAULT_MILESTONE_COLS);
  const [colsOpen, setColsOpen] = useState(false);
  const [layoutDirty, setLayoutDirty] = useState(false);
  const [dragColKey, setDragColKey] = useState<MilestoneColKey | null>(null);
  const [dragOverKey, setDragOverKey] = useState<MilestoneColKey | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const colsBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(viewStorageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as { key: MilestoneColKey; width: number; visible: boolean }[];
      if (!Array.isArray(saved) || !saved.length) return;
      const byKey = new Map(DEFAULT_MILESTONE_COLS.map((c) => [c.key, c]));
      const merged: MilestoneColDef[] = [];
      for (const s of saved) {
        const def = byKey.get(s.key);
        if (!def) continue;
        byKey.delete(s.key);
        merged.push({
          ...def,
          width: Number.isFinite(s.width) ? Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, s.width)) : def.width,
          visible: def.locked ? true : Boolean(s.visible),
        });
      }
      for (const rest of byKey.values()) merged.push(rest);
      setCols(merged);
    } catch {
      // Ignore corrupt saved preferences
    }
  }, [viewStorageKey]);

  useEffect(() => {
    if (!colsOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popoverRef.current?.contains(t) || colsBtnRef.current?.contains(t)) return;
      setColsOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setColsOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [colsOpen]);

  const saveView = (nextCols: MilestoneColDef[] = cols) => {
    try {
      localStorage.setItem(
        viewStorageKey,
        JSON.stringify(nextCols.map((c) => ({ key: c.key, width: c.width, visible: c.visible })))
      );
      setLayoutDirty(false);
      toast.success("Column view saved.");
    } catch {
      toast.error("Could not save column preferences.");
    }
  };

  const resetView = () => {
    setCols(DEFAULT_MILESTONE_COLS);
    setLayoutDirty(false);
    try {
      localStorage.removeItem(viewStorageKey);
    } catch {
      // ignore
    }
    toast.info("Default columns restored.");
  };

  const toggleCol = (key: MilestoneColKey, checked: boolean) => {
    setCols((prev) => prev.map((c) => (c.key === key && !c.locked ? { ...c, visible: checked } : c)));
    setLayoutDirty(true);
  };

  const moveCol = (index: number, delta: number) => {
    setCols((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setLayoutDirty(true);
  };

  const handleColDrop = (targetKey: MilestoneColKey) => {
    if (!dragColKey || dragColKey === targetKey) {
      setDragColKey(null);
      setDragOverKey(null);
      return;
    }
    setCols((prev) => {
      const from = prev.findIndex((c) => c.key === dragColKey);
      const to = prev.findIndex((c) => c.key === targetKey);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setLayoutDirty(true);
    setDragColKey(null);
    setDragOverKey(null);
  };

  const startColResize = (e: React.MouseEvent, key: MilestoneColKey) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    // Until a width is changed the table sizes itself, so start from the widths on screen.
    const shown = new Map<string, number>();
    e.currentTarget.closest("tr")?.querySelectorAll<HTMLTableCellElement>("th[data-col]").forEach((th) => {
      shown.set(String(th.dataset.col), th.offsetWidth);
    });
    const startW = shown.get(key) ?? cols.find((c) => c.key === key)?.width ?? 140;
    let moved = false;
    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientX - startX) < 2) return;
      moved = true;
      const w = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, Math.round(startW + (ev.clientX - startX))));
      setCols((prev) => prev.map((c) => ({ ...c, width: c.key === key ? w : shown.get(c.key) ?? c.width })));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (moved) setLayoutDirty(true);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const visibleCols = useMemo(() => cols.filter((c) => c.visible), [cols]);
  // Once any width is changed, every column keeps its exact width and the table scrolls sideways.
  const fixedWidths = cols.some((c) => c.width !== DEFAULT_MILESTONE_COLS.find((d) => d.key === c.key)?.width);
  const tableWidth = visibleCols.reduce((sum, c) => sum + c.width, canCreate ? CHECK_COL_WIDTH : 0);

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
            { header: "Overdue Days", key: "overdue_days", width: 14 },
            { header: "Extended Date", key: "extended_date", width: 16 },
            { header: "Extended Days", key: "extended_days", width: 14 },
          ],
          rows: rows.map((c) => {
            const ext = getMilestoneExtensionInfo(c);
            return {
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
              finish: c.forecast_end || c.end_date || c.target_date || "",
              overdue_days: getMilestoneOverdueDays(c, today),
              extended_date: ext.extendedDate || "",
              extended_days: ext.extendedDays || 0,
            };
          }),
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
      {/* Unified Toolbar: count + Columns popover + Save view + Template + Export */}
      {rows.length > 0 && (
        <div className="relative flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] font-medium text-muted">
              Showing {rows.length} milestone{rows.length === 1 ? "" : "s"}
            </span>
            {layoutDirty && (
              <span className="inline-flex items-center rounded-md border border-warning-border bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-text">
                Unsaved column layout
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={colsBtnRef}
              type="button"
              onClick={() => setColsOpen((o) => !o)}
              className="hidden h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-surface-hover lg:inline-flex"
            >
              <Columns3 className="h-3.5 w-3.5 text-muted" aria-hidden />
              <span>Columns ({visibleCols.length})</span>
            </button>
            <button
              type="button"
              onClick={() => saveView()}
              className={`hidden h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] font-medium transition-colors lg:inline-flex ${
                layoutDirty
                  ? "border-primary bg-primary text-primary-foreground hover:bg-primary-hover"
                  : "border-border bg-surface text-foreground hover:bg-surface-hover"
              }`}
            >
              <Save className="h-3.5 w-3.5" aria-hidden />
              <span>Save view</span>
            </button>
            {canSavePack && projects.length > 0 && (
              <AppButton
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const activeProj = rows[0]?.project_id || projects[0]?.id || "";
                  setPackProjectId(activeProj);
                  const pName = projects.find((p) => p.id === activeProj)?.name || "";
                  setPackName(pName ? `${pName} template` : "");
                  setPackModalOpen(true);
                }}
                leftIcon={<Layers className="h-3.5 w-3.5" aria-hidden />}
              >
                Save as template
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

          {colsOpen && (
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Customize columns"
              className="absolute right-3 top-12 z-40 w-[300px] rounded-xl border border-border bg-surface p-3 shadow-lg"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold text-heading">Customize columns</span>
                <button
                  type="button"
                  onClick={resetView}
                  className="text-[11.5px] font-medium text-primary hover:underline"
                >
                  Reset defaults
                </button>
              </div>
              <div className="space-y-0.5 max-h-[320px] overflow-y-auto">
                {cols.map((col, idx) => (
                  <div
                    key={col.key}
                    className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[12.5px] hover:bg-surface-hover"
                  >
                    <label className="flex flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={col.visible}
                        disabled={Boolean(col.locked)}
                        onChange={(e) => toggleCol(col.key, e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-border accent-primary disabled:opacity-50"
                      />
                      <span className="text-foreground">
                        {col.label}
                        {col.locked && <span className="ml-1 text-[10.5px] text-muted">(required)</span>}
                      </span>
                    </label>
                    <div className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveCol(idx, -1)}
                        aria-label={`Move ${col.label} up`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted hover:bg-primary/10 hover:text-primary disabled:opacity-35"
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden />
                      </button>
                      <button
                        type="button"
                        disabled={idx === cols.length - 1}
                        onClick={() => moveCol(idx, 1)}
                        aria-label={`Move ${col.label} down`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted hover:bg-primary/10 hover:text-primary disabled:opacity-35"
                      >
                        <ArrowDown className="h-3 w-3" aria-hidden />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border pt-2">
                <span className="text-[11px] text-muted">Saved per user</span>
                <button
                  type="button"
                  onClick={() => {
                    saveView();
                    setColsOpen(false);
                  }}
                  className="inline-flex h-7 items-center rounded-md bg-primary px-2.5 text-[12px] font-medium text-primary-foreground hover:bg-primary-hover"
                >
                  Save &amp; close
                </button>
              </div>
            </div>
          )}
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
          const closed = isClosedCaseStatus(c.status);
          const overdueDays = getMilestoneOverdueDays(c, today);
          const late = overdueDays > 0 && !closed;
          const ext = getMilestoneExtensionInfo(c);
          const win = getMilestoneWindow(c);
          const parentNo = (
            c.parent_case_ids && c.parent_case_ids.length
              ? c.parent_case_ids
              : c.parent_case_id
                ? [c.parent_case_id]
                : []
          )
            .map((pid) => caseNoById[pid])
            .filter(Boolean)
            .join(", ");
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
                  {c.approval_status === "DRAFT" && (
                    <AppBadge variant="neutral">Draft</AppBadge>
                  )}
                  {c.approval_status === "PENDING" && (
                    <AppBadge variant="warning">Pending approval</AppBadge>
                  )}
                  {c.parent_case_id && (
                    <AppBadge variant="neutral">
                      ↳ {parentNo ? `Sub-milestone of ${parentNo}` : "Sub-milestone"}
                    </AppBadge>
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
                  <div className="text-xs font-medium text-muted">Schedule</div>
                  {win.end ? (
                    <>
                      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${late ? "text-danger-text" : "text-foreground"}`}>
                        {fmtDate(win.end)}
                      </div>
                      <div className={`text-xs font-medium ${late ? "text-danger-text" : c.approval_status === "PENDING" ? "text-warning-text" : c.approval_status === "DRAFT" || closed ? "text-muted" : "text-success-text"}`}>
                        {closed
                          ? "Closed"
                          : c.approval_status === "DRAFT"
                            ? "Draft plan"
                            : c.approval_status === "PENDING"
                              ? "Awaiting approval"
                              : late
                                ? `${overdueDays}d overdue`
                                : "On plan"}
                        {win.days !== null ? ` · ${win.days}d` : ""}
                      </div>
                      {ext.isExtended && ext.extendedDate && (
                        <div className="mt-0.5 text-xs font-medium text-warning-text tabular-nums">
                          Ext. {fmtDate(ext.extendedDate)} ({ext.extendedDays > 0 ? `+${ext.extendedDays}d` : `${ext.extendedDays}d`})
                        </div>
                      )}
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

      {/* Desktop Customizable Table (lg+) — zero vertical column lines, drag-reorder & resize */}
      <div className="hidden overflow-hidden rounded-xl border border-border bg-surface shadow-sm lg:block">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken/50 px-3.5 py-1.5 text-[11.5px] text-muted">
          <span>Drag any column header to reorder · Drag the right edge to resize (double-click edge to reset)</span>
          <button
            type="button"
            onClick={resetView}
            className="font-medium text-primary hover:underline"
          >
            Reset layout
          </button>
        </div>
        <div className="overflow-x-auto">
          <table
            className={`min-w-full border-collapse ${fixedWidths ? "table-fixed [&_td]:overflow-hidden" : ""}`}
            style={fixedWidths ? { width: `${tableWidth}px` } : undefined}
          >
            {fixedWidths && (
              <colgroup>
                {canCreate && <col style={{ width: `${CHECK_COL_WIDTH}px` }} />}
                {visibleCols.map((col) => (
                  <col key={col.key} style={{ width: `${col.width}px` }} />
                ))}
                {/* Takes any space left over, so the other columns never stretch. */}
                <col />
              </colgroup>
            )}
            <thead>
              <tr className="border-b border-border bg-surface">
                {canCreate && (
                  <th className="w-[40px] px-3 py-2.5 text-left">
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
                  </th>
                )}
                {visibleCols.map((col) => (
                  <th
                    key={col.key}
                    data-col={col.key}
                    draggable
                    onDragStart={(e) => {
                      setDragColKey(col.key);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragColKey && dragColKey !== col.key) setDragOverKey(col.key);
                    }}
                    onDragLeave={() => {
                      if (dragOverKey === col.key) setDragOverKey(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleColDrop(col.key);
                    }}
                    onDragEnd={() => {
                      setDragColKey(null);
                      setDragOverKey(null);
                    }}
                    style={{ width: `${col.width}px` }}
                    className={`relative select-none whitespace-nowrap px-3 py-2.5 text-[11.5px] font-semibold text-muted cursor-grab active:cursor-grabbing ${
                      col.align === "right" ? "text-right" : "text-left"
                    } ${dragOverKey === col.key ? "bg-primary/10 shadow-[inset_2px_0_0_var(--color-primary)]" : ""}`}
                  >
                    <div
                      className={`flex items-center gap-1 overflow-hidden ${
                        col.align === "right" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <GripVertical className="h-3 w-3 shrink-0 text-muted/60" aria-hidden />
                      <span className="truncate">{col.label}</span>
                    </div>
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      title="Drag to resize column width (double-click to reset)"
                      onMouseDown={(e) => startColResize(e, col.key)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        const def = DEFAULT_MILESTONE_COLS.find((d) => d.key === col.key);
                        if (def) {
                          setCols((prev) => prev.map((c) => (c.key === col.key ? { ...c, width: def.width } : c)));
                          setLayoutDirty(true);
                        }
                      }}
                      className="absolute right-[-3px] top-0 bottom-0 z-10 w-[7px] cursor-col-resize hover:after:absolute hover:after:left-[3px] hover:after:top-1 hover:after:bottom-1 hover:after:w-[2px] hover:after:rounded hover:after:bg-primary"
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((c) => {
                const closed = isClosedCaseStatus(c.status);
                const overdueDays = getMilestoneOverdueDays(c, today);
                const late = overdueDays > 0 && !closed;
                const ext = getMilestoneExtensionInfo(c);
                const win = getMilestoneWindow(c);
                const parentNo = (
            c.parent_case_ids && c.parent_case_ids.length
              ? c.parent_case_ids
              : c.parent_case_id
                ? [c.parent_case_id]
                : []
          )
            .map((pid) => caseNoById[pid])
            .filter(Boolean)
            .join(", ");
                const isChecked = selectedIds.includes(c.id);

                return (
                  <tr
                    key={c.id}
                    className={`transition-colors hover:bg-surface-hover ${isChecked ? "bg-primary/5" : ""}`}
                  >
                    {canCreate && (
                      <td className="px-3 py-3 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select ${c.case_no}`}
                          checked={isChecked}
                          onChange={() => toggleOne(c.id)}
                          className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                        />
                      </td>
                    )}
                    {visibleCols.map((col) => {
                      switch (col.key) {
                        case "case_no":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle whitespace-nowrap">
                              <Link
                                href={`/liaison/cases/${c.id}`}
                                className="text-[12px] font-semibold text-primary tabular-nums hover:underline"
                              >
                                {c.case_no}
                              </Link>
                            </td>
                          );
                        case "milestone":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              <Link
                                href={`/liaison/cases/${c.id}`}
                                className="block text-[13px] font-semibold leading-snug text-heading hover:text-primary hover:underline break-words"
                              >
                                {c.title}
                              </Link>
                              {c.parent_case_id && (
                                <p className="mt-0.5 text-[11.5px] text-muted">
                                  ↳ {parentNo ? `Sub-milestone of ${parentNo}` : "Sub-milestone"}
                                </p>
                              )}
                            </td>
                          );
                        case "project":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              <span className="text-[12.5px] font-medium text-foreground break-words">
                                {c.project_name || "—"}
                              </span>
                            </td>
                          );
                        case "status":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              <div className="flex flex-col items-start gap-1">
                                <StatusBadge status={c.status} />
                                {c.approval_status === "DRAFT" && (
                                  <AppBadge variant="neutral">Draft</AppBadge>
                                )}
                                {c.approval_status === "PENDING" && (
                                  <AppBadge variant="warning">Pending approval</AppBadge>
                                )}
                                {c.priority === "High" && <PriorityBadge priority={c.priority} />}
                              </div>
                            </td>
                          );
                        case "journey":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              {c.stages_total > 0 ? (
                                <div className="flex flex-col items-start gap-1.5">
                                  <MiniTrack track={c.track} />
                                  <StageCountPill count={c.stages_total} onClick={() => openStagesDrawer(c)} />
                                </div>
                              ) : (
                                <div className="flex flex-col items-start gap-0.5">
                                  <span className="text-[11.5px] text-muted">0 stages</span>
                                  {canEdit && (
                                    <Link
                                      href={`/liaison/milestones/${c.id}/edit?returnTo=${encodeURIComponent("/liaison/milestones")}`}
                                      className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-primary hover:underline"
                                    >
                                      <Plus className="h-3 w-3" aria-hidden />
                                      Add stages
                                    </Link>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        case "current_step":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              <Link href={`/liaison/cases/${c.id}`} className="block">
                                <p
                                  className={`text-[12.5px] leading-snug break-words ${
                                    c.current_stage && !closed
                                      ? "font-semibold text-foreground"
                                      : "text-muted"
                                  }`}
                                >
                                  {closed
                                    ? `Milestone ${c.status.toLowerCase()}`
                                    : c.current_stage
                                      ? `Step ${c.current_stage}`
                                      : c.stages_total
                                        ? "All steps closed"
                                        : "Stages not added"}
                                </p>
                              </Link>
                            </td>
                          );
                        case "owner":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              {c.owner_name ? (
                                <span className="inline-flex max-w-full items-center truncate rounded-md bg-primary/10 px-2 py-0.5 text-[11.5px] font-medium text-primary">
                                  {c.owner_name}
                                </span>
                              ) : (
                                <span className="text-[12.5px] text-muted">—</span>
                              )}
                            </td>
                          );
                        case "schedule":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              {win.end ? (
                                <>
                                  <p
                                    className={`text-[12px] font-semibold tabular-nums whitespace-nowrap ${
                                      late ? "text-danger-text" : "text-heading"
                                    }`}
                                  >
                                    {win.start ? `${fmtDate(win.start)} → ` : ""}
                                    {fmtDate(win.end)}
                                  </p>
                                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] tabular-nums whitespace-nowrap">
                                    {win.days !== null && <span className="text-muted">{win.days}d</span>}
                                    {win.days !== null && <span className="text-muted">·</span>}
                                    <span className={late ? "font-semibold text-danger-text" : c.approval_status === "PENDING" ? "font-medium text-warning-text" : c.approval_status === "DRAFT" || closed ? "text-muted" : "font-medium text-success-text"}>
                                      {closed
                                        ? "Closed"
                                        : c.approval_status === "DRAFT"
                                          ? "Draft plan"
                                          : c.approval_status === "PENDING"
                                            ? "Awaiting approval"
                                            : late
                                              ? `${overdueDays}d overdue`
                                              : "On plan"}
                                    </span>
                                  </p>
                                </>
                              ) : (
                                <span className="text-[12.5px] text-muted">No dates</span>
                              )}
                            </td>
                          );
                        case "extended":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
                              {ext.isExtended && ext.extendedDate ? (
                                <>
                                  <p className="text-[12px] font-semibold text-warning-text tabular-nums whitespace-nowrap">
                                    {fmtDate(ext.extendedDate)}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-muted tabular-nums whitespace-nowrap">
                                    {ext.extendedDays > 0 ? `+${ext.extendedDays}d` : `${ext.extendedDays}d`} extended
                                  </p>
                                </>
                              ) : (
                                <span className="text-[12.5px] text-muted">—</span>
                              )}
                            </td>
                          );
                        case "actions":
                          return (
                            <td key={col.key} style={{ width: `${col.width}px` }} className="px-3 py-3 align-middle">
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
                                {canEdit && (
                                  <Link
                                    href={c.project_id ? `/liaison/projects/${c.project_id}/schedule` : `/liaison/milestones/${c.id}/edit`}
                                    aria-label={`Edit ${c.case_no}`}
                                    title={`Edit ${c.case_no} linked schedule`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-subtle transition-colors hover:border-primary/40 hover:bg-surface-hover hover:text-primary"
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden />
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
                            </td>
                          );
                      }
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-sunken/40 px-3.5 py-2 text-[11.5px] text-muted">
          <span>Showing {rows.length} milestone{rows.length === 1 ? "" : "s"}</span>
          {today && <span>Today: {fmtDate(today)}</span>}
        </div>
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
