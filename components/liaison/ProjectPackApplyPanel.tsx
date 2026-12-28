"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { GripVertical, Pencil, Plus, PlusCircle, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { applyProjectPackTemplate } from "@/lib/actions/liaison";
import {
  diffDaysIso,
  schedulePackMilestones,
  type PackMilestoneDraft,
  type ScheduledPackStage,
} from "@/lib/liaison/project-pack";
import { fmtDate } from "./bits";
import { DraftStagesDrawer, StageCountPill } from "./MilestoneStagesDrawer";

export function ProjectPackApplyPanel({
  templateId,
  templateName,
  initialMilestones,
  projectId,
  subProjectId,
  initialStartDate,
  people,
  onClear,
}: {
  templateId: string;
  templateName: string;
  initialMilestones: PackMilestoneDraft[];
  projectId: string;
  subProjectId?: string | null;
  initialStartDate: string;
  people: { id: string; name: string }[];
  onClear: () => void;
}) {
  const router = useRouter();
  const [startDate, setStartDate] = useState(
    initialStartDate || new Date().toISOString().slice(0, 10)
  );
  const [milestones, setMilestones] = useState<PackMilestoneDraft[]>(() =>
    JSON.parse(JSON.stringify(initialMilestones))
  );
  const [ownerMode, setOwnerMode] = useState<"default" | "custom">("default");
  const [bulkOwnerId, setBulkOwnerId] = useState<string>(people[0]?.id || "");
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [drawerIdx, setDrawerIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const scheduled = useMemo(
    () => schedulePackMilestones(startDate, milestones),
    [startDate, milestones]
  );

  const totalStages = useMemo(
    () => milestones.reduce((acc, m) => acc + (m.stages?.length || 0), 0),
    [milestones]
  );
  const lastEnd = useMemo(() => {
    if (!scheduled.length) return startDate;
    return scheduled.reduce((max, m) => (m.planned_end > max ? m.planned_end : max), scheduled[0].planned_end);
  }, [scheduled, startDate]);
  const totalDays = useMemo(
    () => Math.max(0, diffDaysIso(startDate, lastEnd)),
    [startDate, lastEnd]
  );
  const hasExplicitDeps = useMemo(
    () => milestones.some((m) => Array.isArray(m.parent_keys)),
    [milestones]
  );
  const keyToOrder = useMemo(() => {
    const map = new Map<string, number>();
    milestones.forEach((m, idx) => map.set(m.key, idx + 1));
    return map;
  }, [milestones]);

  const moveMilestone = (from: number, to: number) => {
    if (from === to || to < 0 || to >= milestones.length) return;
    setMilestones((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const updateMilestone = (idx: number, patch: Partial<PackMilestoneDraft>) => {
    setMilestones((prev) => prev.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };

  const addMilestoneAfter = (idx: number) => {
    const owner = ownerMode === "custom" ? bulkOwnerId || null : people[0]?.id || null;
    const prevKey = idx >= 0 ? milestones[idx]?.key : undefined;
    const nextItem: PackMilestoneDraft = {
      key: `m-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: "New milestone",
      liaison_type_id: null,
      priority: "Medium",
      owner_id: owner,
      default_owner_id: owner,
      duration_days: 5,
      ...(hasExplicitDeps
        ? {
            parent_keys: prevKey ? [prevKey] : [],
            gap_days: 0,
            start_offset_days: 0,
          }
        : {}),
      stages: [],
    };
    setMilestones((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, nextItem);
      return next;
    });
    setEditingIdx(idx + 1);
  };

  const deleteMilestone = (idx: number) => {
    if (milestones.length <= 1) {
      toast.error("Keep at least 1 milestone in the plan.");
      return;
    }
    const removedKey = milestones[idx]?.key;
    setMilestones((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((m) =>
          Array.isArray(m.parent_keys) && removedKey
            ? { ...m, parent_keys: m.parent_keys.filter((pk) => pk !== removedKey) }
            : m
        )
    );
    if (drawerIdx === idx) setDrawerIdx(null);
    if (editingIdx === idx) setEditingIdx(null);
  };

  const setMode = (mode: "default" | "custom") => {
    setOwnerMode(mode);
    setMilestones((prev) =>
      prev.map((m) => ({
        ...m,
        owner_id: mode === "default" ? m.default_owner_id : bulkOwnerId || null,
      }))
    );
  };

  const applyBulk = (ownerId: string) => {
    setBulkOwnerId(ownerId);
    setMilestones((prev) => prev.map((m) => ({ ...m, owner_id: ownerId || null })));
  };

  // Nested stage edits inside DraftStagesDrawer
  const moveStage = (mIdx: number, from: number, to: number) => {
    setMilestones((prev) =>
      prev.map((m, i) => {
        if (i !== mIdx) return m;
        const st = [...(m.stages || [])];
        if (from === to || to < 0 || to >= st.length) return m;
        const [item] = st.splice(from, 1);
        st.splice(to, 0, item);
        return { ...m, stages: st };
      })
    );
  };

  const updateStage = (mIdx: number, sIdx: number, patch: Partial<ScheduledPackStage>) => {
    setMilestones((prev) =>
      prev.map((m, i) => {
        if (i !== mIdx) return m;
        const st = (m.stages || []).map((s, j) => (j === sIdx ? { ...s, ...patch } : s));
        return { ...m, stages: st };
      })
    );
  };

  const addStageAfter = (mIdx: number, sIdx: number) => {
    setMilestones((prev) =>
      prev.map((m, i) => {
        if (i !== mIdx) return m;
        const st = [...(m.stages || [])];
        st.splice(sIdx + 1, 0, {
          key: `s-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: "New stage",
          responsible_party: "Internal",
          authority_id: null,
          owner_id: m.owner_id || null,
          duration_days: 3,
        });
        return { ...m, stages: st };
      })
    );
  };

  const deleteStage = (mIdx: number, sIdx: number) => {
    setMilestones((prev) =>
      prev.map((m, i) => {
        if (i !== mIdx) return m;
        return { ...m, stages: (m.stages || []).filter((_, j) => j !== sIdx) };
      })
    );
  };

  const handleSaveAll = async () => {
    if (!projectId) {
      toast.error("Select a target project first.");
      return;
    }
    setSaving(true);
    try {
      const res = await applyProjectPackTemplate({
        projectId,
        subProjectId: subProjectId || null,
        templateId,
        startDate,
        milestones,
      });
      if (!res.success) {
        toast.error(res.error);
      } else {
        toast.success(
          `Created ${res.data.createdCount} milestone${res.data.createdCount === 1 ? "" : "s"} (${res.data.stageCount} stage${res.data.stageCount === 1 ? "" : "s"}).`
        );
        router.push(`/liaison/milestones?project=${encodeURIComponent(projectId)}`);
        router.refresh();
      }
    } catch {
      toast.error("Failed to create milestones from template.");
    } finally {
      setSaving(false);
    }
  };

  const activeDrawer = drawerIdx !== null ? scheduled[drawerIdx] : null;

  return (
    <div className="space-y-3 rounded-xl border border-primary/25 bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11.5px] font-semibold uppercase tracking-wide text-primary">
            Use Pre Defined Template
          </p>
          <h3 className="text-[15.5px] font-bold text-heading">{templateName}</h3>
          <p className="mt-0.5 text-[12.5px] text-muted tabular-nums">
            {milestones.length} milestone{milestones.length === 1 ? "" : "s"} · {totalStages} stage{totalStages === 1 ? "" : "s"} · {fmtDate(startDate)} → {fmtDate(lastEnd)} ({totalDays}d)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppButton size="sm" variant="secondary" onClick={onClear}>
            Switch to single milestone
          </AppButton>
          <AppButton size="sm" variant="primary" isLoading={saving} onClick={handleSaveAll}>
            Save all to project
          </AppButton>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-sunken px-3.5 py-2.5 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 font-semibold text-foreground">
            <span>Start date</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-8 rounded-md border border-border bg-surface px-2 text-[12.5px]"
            />
          </label>
          <span className="hidden h-4 w-px bg-border sm:inline-block" />
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              checked={ownerMode === "default"}
              onChange={() => setMode("default")}
            />
            <span>Keep defaults</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              checked={ownerMode === "custom"}
              onChange={() => setMode("custom")}
            />
            <span>Change all:</span>
          </label>
          <select
            value={bulkOwnerId}
            disabled={ownerMode !== "custom"}
            onChange={(e) => applyBulk(e.target.value)}
            className="h-8 rounded-md border border-border bg-surface px-2 text-[12px] disabled:opacity-60"
          >
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <AppButton
          size="sm"
          variant="outline"
          leftIcon={<Plus className="h-3.5 w-3.5" />}
          onClick={() => addMilestoneAfter(milestones.length - 1)}
        >
          Add milestone
        </AppButton>
      </div>

      {/* Milestone rows */}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[760px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border bg-sunken text-left text-[11px] font-semibold uppercase tracking-wide text-muted">
              <th className="px-3 py-2.5 w-[108px]">Order</th>
              <th className="px-3 py-2.5">Milestone &amp; link</th>
              <th className="px-3 py-2.5 w-[112px]">Depends on</th>
              <th className="px-3 py-2.5 w-[142px]">Stages</th>
              <th className="px-3 py-2.5 w-[166px]">Owner</th>
              <th className="px-3 py-2.5 w-[76px] text-center">Days</th>
              <th className="px-3 py-2.5 w-[196px]">Planned dates</th>
              <th className="px-3 py-2.5 w-[112px] text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {scheduled.map((m, i) => {
              const hasStages = (m.stages?.length || 0) > 0;
              const isEditing = editingIdx === i;
              return (
                <React.Fragment key={m.key}>
                  <tr
                    draggable={!isEditing}
                    onDragStart={() => setDragIdx(i)}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragIdx !== null && dragIdx !== i) setOverIdx(i);
                    }}
                    onDragLeave={() => setOverIdx(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOverIdx(null);
                      if (dragIdx !== null && dragIdx !== i) moveMilestone(dragIdx, i);
                      setDragIdx(null);
                    }}
                    className={
                      dragIdx === i
                        ? "opacity-50 bg-primary/5"
                        : overIdx === i
                          ? "bg-primary/5"
                          : "hover:bg-surface-hover"
                    }
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1">
                        <span className="cursor-grab text-muted hover:text-foreground" title="Drag to reorder">
                          <GripVertical className="h-4 w-4" aria-hidden />
                        </span>
                        <select
                          value={i}
                          aria-label={`Milestone ${i + 1} order`}
                          onChange={(e) => moveMilestone(i, Number(e.target.value))}
                          className="h-7 rounded-md border border-primary/25 bg-primary/10 px-1.5 text-[12px] font-bold text-primary"
                        >
                          {milestones.map((_, n) => (
                            <option key={n} value={n}>
                              #{n + 1}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    {(() => {
                      const parentOrders = hasExplicitDeps
                        ? (m.parent_keys || [])
                            .map((pk) => keyToOrder.get(pk))
                            .filter((n): n is number => typeof n === "number")
                        : i > 0
                          ? [i]
                          : [];
                      const depLabel =
                        parentOrders.length > 0
                          ? `After ${parentOrders.map((n) => `#${n}`).join(", ")}`
                          : null;
                      const gapNote =
                        hasExplicitDeps && parentOrders.length > 0 && (m.gap_days || 0) > 0
                          ? ` · +${m.gap_days}d gap`
                          : "";
                      return (
                        <>
                          <td className="px-3 py-2.5">
                            <div className="flex items-start gap-2">
                              {depLabel && (
                                <span
                                  className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-accent-soft text-xs font-bold text-primary"
                                  title={`Starts automatically ${depLabel.toLowerCase()} ends${gapNote}`}
                                >
                                  ↳
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-heading">{m.title}</p>
                                <p className="text-[11.5px] text-muted">
                                  {m.priority || "Medium"} priority
                                  {depLabel
                                    ? ` · Auto-starts ${depLabel.toLowerCase()} ends${gapNote}`
                                    : " · Starts on project start date"}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            {depLabel ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-primary/25 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
                                ↗ {depLabel}
                              </span>
                            ) : (
                              <span className="text-[11.5px] text-muted">Project start</span>
                            )}
                          </td>
                        </>
                      );
                    })()}
                    <td className="px-3 py-2.5">
                      <StageCountPill
                        count={m.stages?.length || 0}
                        allowAddWhenEmpty
                        onClick={() => setDrawerIdx(i)}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={m.owner_id || ""}
                        aria-label={`Owner for milestone ${i + 1}`}
                        onChange={(e) => updateMilestone(i, { owner_id: e.target.value || null })}
                        className="h-8 w-full rounded-md border border-border bg-surface px-2 text-[12px]"
                      >
                        <option value="">Default owner</option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {hasStages ? (
                        <span
                          className="inline-flex h-7 items-center rounded-full border border-border bg-sunken px-2 text-[12px] font-semibold tabular-nums text-muted"
                          title="Stage span (parallel-aware)"
                        >
                          {m.effective_days}d
                        </span>
                      ) : (
                        <input
                          type="number"
                          min={1}
                          value={m.duration_days}
                          onChange={(e) =>
                            updateMilestone(i, { duration_days: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className="h-8 w-14 rounded-md border border-border bg-surface px-1.5 text-center text-[12px] tabular-nums"
                        />
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[12.5px] tabular-nums text-muted">
                      {fmtDate(m.planned_start)} →{" "}
                      <strong className="font-semibold text-foreground">{fmtDate(m.planned_end)}</strong>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingIdx(isEditing ? null : i)}
                          aria-label={`Edit milestone ${i + 1}`}
                          title="Edit milestone"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-primary/5 hover:text-primary cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => addMilestoneAfter(i)}
                          aria-label={`Add milestone after ${i + 1}`}
                          title="Add milestone below"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-primary/5 hover:text-primary cursor-pointer"
                        >
                          <PlusCircle className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMilestone(i)}
                          aria-label={`Delete milestone ${i + 1}`}
                          title="Delete milestone"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-danger-soft hover:text-danger-text cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {isEditing && (
                    <tr className="bg-primary/[0.03]">
                      <td colSpan={7} className="px-3 py-3">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_90px_auto] sm:items-end">
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">Milestone title</label>
                            <input
                              type="text"
                              value={m.title}
                              onChange={(e) => updateMilestone(i, { title: e.target.value })}
                              className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[12.5px]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">Priority</label>
                            <select
                              value={m.priority || "Medium"}
                              onChange={(e) => updateMilestone(i, { priority: e.target.value })}
                              className="h-8 w-full rounded-md border border-border bg-surface px-2 text-[12.5px]"
                            >
                              <option value="Low">Low</option>
                              <option value="Medium">Medium</option>
                              <option value="High">High</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">Days</label>
                            <input
                              type="number"
                              min={1}
                              disabled={hasStages}
                              value={m.effective_days}
                              onChange={(e) =>
                                updateMilestone(i, { duration_days: Math.max(1, Number(e.target.value) || 1) })
                              }
                              className="h-8 w-full rounded-md border border-border bg-surface px-2 text-center text-[12.5px] tabular-nums disabled:opacity-60"
                            />
                          </div>
                          <AppButton size="sm" variant="primary" onClick={() => setEditingIdx(null)}>
                            Done
                          </AppButton>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Draft nested stages drawer */}
      {activeDrawer && drawerIdx !== null && (
        <DraftStagesDrawer
          open
          onClose={() => setDrawerIdx(null)}
          milestoneTitle={activeDrawer.title}
          plannedStart={activeDrawer.planned_start}
          plannedEnd={activeDrawer.planned_end}
          effectiveDays={activeDrawer.effective_days}
          stages={activeDrawer.scheduled_stages}
          people={people}
          onMove={(from, to) => moveStage(drawerIdx, from, to)}
          onUpdate={(sIdx, patch) => updateStage(drawerIdx, sIdx, patch)}
          onAddAfter={(sIdx) => addStageAfter(drawerIdx, sIdx)}
          onDelete={(sIdx) => deleteStage(drawerIdx, sIdx)}
        />
      )}
    </div>
  );
}
