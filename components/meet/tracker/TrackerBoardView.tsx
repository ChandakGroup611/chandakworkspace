"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlertCircle, Clock, ListChecks } from "lucide-react";
import type { TrackerItemRow, TrackerStatusRow } from "@/lib/actions/meet/tracker";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppCard } from "@/components/ui/AppCard";
import { EmptyState } from "@/components/ui/feedback/States";
import { cn } from "@/lib/utils";
import {
  fmtShortDate,
  getImpactBadgeTone,
  getTargetModeLabel,
  isItemClosed,
  isItemOverdue,
  todayIsoLocal,
} from "./tracker-ui-utils";

interface TrackerBoardViewProps {
  items: TrackerItemRow[];
  statuses: TrackerStatusRow[];
  mode: "RED_FLAG" | "READINESS_MILESTONE";
  canManage: boolean;
  currentUserId?: string;
  onMoveStatus: (item: TrackerItemRow, nextStatusCode: string) => Promise<void>;
  onOpenTimeline: (item: TrackerItemRow) => void;
}

const DEFAULT_BOARD_COLUMNS: { code: string; name: string }[] = [
  { code: "OPEN", name: "Open" },
  { code: "IN_PROGRESS", name: "In Progress" },
  { code: "ON_HOLD", name: "On Hold" },
  { code: "COMPLETED", name: "Completed" },
  { code: "CLOSED", name: "Closed" },
];

function columnDotClass(statusCode: string): string {
  switch (statusCode) {
    case "IN_PROGRESS":
      return "bg-accent";
    case "ON_HOLD":
      return "bg-warning-text";
    case "COMPLETED":
    case "CLOSED":
      return "bg-success-text";
    case "DROPPED":
      return "bg-danger-text";
    default:
      return "bg-info-text";
  }
}

export function TrackerBoardView({
  items,
  statuses,
  mode,
  canManage,
  currentUserId,
  onMoveStatus,
  onOpenTimeline,
}: TrackerBoardViewProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const todayIso = todayIsoLocal();

  const canMoveItem = (item: TrackerItemRow) =>
    canManage ||
    (Boolean(currentUserId) &&
      (item.ownerId === currentUserId ||
        item.secondaryOwnerId === currentUserId ||
        item.raisedById === currentUserId));

  const orderedStatuses = useMemo(() => {
    const active = statuses.filter((s) => s.isActive !== false);
    const base = active.length > 0
      ? [...active].sort((a, b) => a.sortOrder - b.sortOrder).map((s) => ({ code: s.code, name: s.name }))
      : DEFAULT_BOARD_COLUMNS;
    return base.filter((st) => st.code !== "DROPPED" || items.some((i) => i.statusCode === "DROPPED"));
  }, [statuses, items]);

  const columns = useMemo(() => {
    return orderedStatuses.map((st) => ({
      ...st,
      rows: items.filter((item) => item.statusCode === st.code),
    }));
  }, [orderedStatuses, items]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const activeItem = useMemo(() => items.find((i) => i.id === activeId) || null, [activeId, items]);

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8">
        <EmptyState
          title={mode === "RED_FLAG" ? "No Red Flags match these filters" : "No Readiness Milestones match these filters"}
          description="Try clearing a filter or switching back to List view."
        />
      </div>
    );
  }

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;

    const draggedId = String(active.id);
    const overId = String(over.id);

    let nextStatusCode = "";
    const directColumn = columns.find((col) => `col:${col.code}` === overId || col.code === overId);
    if (directColumn) {
      nextStatusCode = directColumn.code;
    } else {
      const overItem = items.find((i) => i.id === overId);
      if (overItem) nextStatusCode = overItem.statusCode;
    }

    const draggedItem = items.find((i) => i.id === draggedId);
    if (!draggedItem || !canMoveItem(draggedItem) || !nextStatusCode || draggedItem.statusCode === nextStatusCode) return;

    setMovingId(draggedItem.id);
    try {
      await onMoveStatus(draggedItem, nextStatusCode);
    } finally {
      setMovingId(null);
    }
  };

  const handleQuickMove = async (item: TrackerItemRow, nextStatusCode: string) => {
    if (!canMoveItem(item) || !nextStatusCode || item.statusCode === nextStatusCode) return;
    setMovingId(item.id);
    try {
      await onMoveStatus(item, nextStatusCode);
    } finally {
      setMovingId(null);
    }
  };

  return (
    <div className="w-full min-w-0 overflow-x-auto pb-3">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex min-w-max items-start gap-3.5">
          {columns.map((col) => (
            <BoardColumn
              key={col.code}
              column={col}
              statusOptions={orderedStatuses}
              canMoveItem={canMoveItem}
              movingId={movingId}
              todayIso={todayIso}
              onQuickMove={handleQuickMove}
              onOpenTimeline={onOpenTimeline}
            />
          ))}
        </div>

        <DragOverlay>
          {activeItem ? (
            <div className="w-[290px] rotate-2 opacity-95">
              <BoardCardContent
                item={activeItem}
                statusOptions={orderedStatuses}
                canManage={false}
                moving={false}
                todayIso={todayIso}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function BoardColumn({
  column,
  statusOptions,
  canMoveItem,
  movingId,
  todayIso,
  onQuickMove,
  onOpenTimeline,
}: {
  column: { code: string; name: string; rows: TrackerItemRow[] };
  statusOptions: { code: string; name: string }[];
  canMoveItem: (item: TrackerItemRow) => boolean;
  movingId: string | null;
  todayIso: string;
  onQuickMove: (item: TrackerItemRow, nextStatusCode: string) => Promise<void>;
  onOpenTimeline: (item: TrackerItemRow) => void;
}) {
  const { setNodeRef } = useSortable({
    id: `col:${column.code}`,
    data: { type: "Column", statusCode: column.code },
  });

  return (
    <div className="flex w-[275px] shrink-0 flex-col sm:w-[304px]">
      <div className="flex items-center justify-between gap-2 rounded-t-xl border border-border bg-sunken/70 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", columnDotClass(column.code))} aria-hidden />
          <span className="truncate text-[13px] font-semibold text-heading">{column.name}</span>
        </div>
        <AppBadge variant="neutral" className="tabular-nums">
          {column.rows.length}
        </AppBadge>
      </div>

      <div
        ref={setNodeRef}
        className="min-h-[240px] max-h-[70vh] space-y-2.5 overflow-y-auto rounded-b-xl border-x border-b border-border bg-sunken/30 p-2.5"
      >
        <SortableContext items={column.rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
          {column.rows.map((item) => (
            <SortableBoardCard
              key={item.id}
              item={item}
              statusOptions={statusOptions}
              canManage={canMoveItem(item)}
              moving={movingId === item.id}
              todayIso={todayIso}
              onQuickMove={onQuickMove}
              onOpenTimeline={onOpenTimeline}
            />
          ))}
        </SortableContext>

        {column.rows.length === 0 && (
          <div className="flex h-24 items-center justify-center rounded-lg border border-border bg-surface/50 text-[12px] text-muted">
            Drop record here
          </div>
        )}
      </div>
    </div>
  );
}

function SortableBoardCard({
  item,
  statusOptions,
  canManage,
  moving,
  todayIso,
  onQuickMove,
  onOpenTimeline,
}: {
  item: TrackerItemRow;
  statusOptions: { code: string; name: string }[];
  canManage: boolean;
  moving: boolean;
  todayIso: string;
  onQuickMove: (item: TrackerItemRow, nextStatusCode: string) => Promise<void>;
  onOpenTimeline: (item: TrackerItemRow) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !canManage,
    data: { type: "TrackerItem", item },
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={cn("min-w-0", canManage ? "cursor-grab active:cursor-grabbing" : "")}
    >
      <BoardCardContent
        item={item}
        statusOptions={statusOptions}
        canManage={canManage}
        moving={moving}
        todayIso={todayIso}
        onQuickMove={onQuickMove}
        onOpenTimeline={onOpenTimeline}
      />
    </div>
  );
}

function BoardCardContent({
  item,
  statusOptions,
  canManage,
  moving,
  todayIso,
  onQuickMove,
  onOpenTimeline,
}: {
  item: TrackerItemRow;
  statusOptions: { code: string; name: string }[];
  canManage: boolean;
  moving: boolean;
  todayIso: string;
  onQuickMove?: (item: TrackerItemRow, nextStatusCode: string) => Promise<void>;
  onOpenTimeline?: (item: TrackerItemRow) => void;
}) {
  const impact = getImpactBadgeTone(item.impactCode, item.statusCode);
  const overdue = isItemOverdue(item, todayIso);
  const closed = isItemClosed(item);
  const targetModeText = getTargetModeLabel(item.targetMode);
  const doneSubs = item.subItems.filter((s) => s.statusCode === "COMPLETED").length;

  return (
    <AppCard
      className="group space-y-2 border-border bg-surface p-3 shadow-xs transition-colors hover:border-border-active"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href={`/meet/tracker/${item.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            className="rounded border border-primary/20 bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-soft-text hover:underline"
          >
            {item.code}
          </Link>
          <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-medium", impact.pillClass)}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
            {impact.label}
          </span>
        </div>
        <span className="max-w-[115px] truncate text-[10.5px] font-medium text-muted">{item.siteName}</span>
      </div>

      <div>
        {item.wingLabel && (
          <div className="mb-0.5 text-[10.5px] font-medium text-subtle">{item.wingLabel}</div>
        )}
        <Link
          href={`/meet/tracker/${item.id}`}
          onPointerDown={(e) => e.stopPropagation()}
          className="line-clamp-2 block text-[13px] font-semibold leading-snug text-heading hover:text-primary hover:underline"
        >
          {item.title}
        </Link>
      </div>

      {item.latestRemarks && (
        <p className="line-clamp-2 rounded-md border border-border bg-sunken/40 px-2 py-1 text-[11.5px] text-subtle">
          {item.latestRemarks}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 text-[11.5px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {item.targetMode === "DATE" && item.currentTargetDate ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 font-medium tabular-nums",
                closed ? "text-success-text" : overdue ? "text-danger-text" : "text-foreground"
              )}
            >
              {overdue && !closed && <AlertCircle className="h-3 w-3 shrink-0" aria-hidden />}
              {fmtShortDate(item.currentTargetDate)}
            </span>
          ) : (
            <span className="rounded border border-border bg-sunken px-1.5 py-0.5 text-[10.5px] text-subtle">
              {targetModeText || "TBD"}
            </span>
          )}
          {item.targetRevisionsCount > 0 && (
            <span className="rounded border border-warning-border bg-warning-soft px-1 py-0.5 text-[10px] font-medium text-warning-text tabular-nums">
              Rev ×{item.targetRevisionsCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {item.subItems.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-soft-text tabular-nums">
              <ListChecks className="h-3 w-3" aria-hidden />
              {doneSubs}/{item.subItems.length}
            </span>
          )}
          {item.ownerName && (
            <span
              title={item.ownerName}
              className="inline-flex h-5 max-w-[100px] items-center truncate rounded-full border border-border bg-sunken px-1.5 text-[10.5px] font-medium text-foreground"
            >
              {item.ownerName.split(" ")[0]}
            </span>
          )}
        </div>
      </div>

      {(canManage || onOpenTimeline) && (
        <div
          className="flex items-center justify-between gap-2 pt-1"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {canManage && onQuickMove ? (
            <select
              aria-label={`Move ${item.code} status`}
              disabled={moving}
              value={item.statusCode}
              onChange={(e) => onQuickMove(item, e.target.value)}
              className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-[11.5px] text-foreground focus:border-primary focus:outline-none"
            >
              {statusOptions.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-[11px] text-muted">{item.actionByLabel}</span>
          )}

          {onOpenTimeline && (
            <AppButton
              type="button"
              variant="ghost"
              size="icon-sm"
              title="View Timeline"
              onClick={() => onOpenTimeline(item)}
            >
              <Clock className="h-3.5 w-3.5" aria-hidden />
            </AppButton>
          )}
        </div>
      )}
    </AppCard>
  );
}
