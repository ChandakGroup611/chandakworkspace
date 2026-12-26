"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "react-toastify";
import { CalendarClock } from "lucide-react";
import { promptAction } from "@/components/ui/feedback/confirm";
import { addHodScheduledExport } from "@/lib/actions/hod-meet";
import { Download } from "lucide-react";
import { downloadWorkbook } from "@/components/hod-meet/shared/excel";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { daysLate, durationDays, isDone, type HodTaskRow } from "@/lib/hod-meet/constants";
import { useHodLists } from "@/components/hod-meet/ListsContext";
import { todayIST } from "@/lib/utils/date-utils";

/** Downloads the tasks on screen (with the current filters) as an Excel file. */
export function ExportTasksButton({ rows, fileLabel, autoStart = false }: { rows: HodTaskRow[]; fileLabel: string; autoStart?: boolean }) {
  const [busy, setBusy] = useState(false);
  const { fields = [] } = useHodLists();
  const btn = useRef<HTMLButtonElement>(null);
  const started = useRef(false);
  useEffect(() => {
    // a scheduled export's link opens this page with export=1: download once
    if (autoStart && !started.current && rows.length) {
      started.current = true;
      btn.current?.click();
    }
  }, [autoStart, rows.length]);
  return (
    <button
      ref={btn}
      type="button"
      disabled={busy || rows.length === 0}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadWorkbook(`Leadership Action Meeting ${fileLabel} ${todayIST()}.xlsx`, [
            {
              name: "Tasks",
              columns: [
                { header: "Code", key: "code", width: 12 },
                { header: "Task", key: "title", width: 48 },
                { header: "Project", key: "project", width: 30 },
                { header: "Task list", key: "list", width: 22 },
                { header: "Owner", key: "owner", width: 24 },
                { header: "Other owners", key: "helpers", width: 30 },
                { header: "Status", key: "status", width: 14 },
                { header: "Priority", key: "priority", width: 10 },
                { header: "Start", key: "start", width: 13 },
                { header: "Due date", key: "first", width: 13 },
                { header: "Updated due date", key: "due", width: 15 },
                { header: "Times moved", key: "moved", width: 12 },
                { header: "Last reason", key: "reason", width: 36 },
                { header: "Done on", key: "done", width: 13 },
                { header: "Updates", key: "updates", width: 9 },
                { header: "Days overdue", key: "late", width: 12 },
                { header: "Duration (days)", key: "dur", width: 14 },
                { header: "Completion %", key: "pct", width: 12 },
                { header: "Tags", key: "tags", width: 24 },
                { header: "Follow-up", key: "fu", width: 10 },
                { header: "Weight", key: "weight", width: 8 },
                ...fields.map((f) => ({ header: f.label, key: `cf_${f.id}`, width: 18 })),
              ],
              rows: rows.map((r) => ({
                code: r.code,
                title: r.title,
                project: r.project_name,
                list: r.tasklist_name || "",
                owner: ownerLabel(r),
                helpers: r.helper_names.join(", "),
                status: r.status,
                priority: r.priority,
                start: r.start_date ? fmtDate(r.start_date) : "",
                // Zoho's columns: Due date is the first date; Updated due date is filled once the date has moved
                first: r.original_due_date || r.due_date ? fmtDate((r.original_due_date || r.due_date) as string) : "",
                due: r.due_date && r.original_due_date && r.original_due_date !== r.due_date ? fmtDate(r.due_date) : "",
                moved: r.due_change_count,
                reason: r.last_due_change_reason || "",
                done: r.completed_on ? fmtDate(r.completed_on) : "",
                updates: r.comment_count,
                late: daysLate(r.due_date, todayIST(), isDone(r.status)) || "",
                dur: r.work_duration ?? durationDays(r.start_date, r.due_date) ?? "",
                pct: r.completion_pct ?? (isDone(r.status) ? 100 : ""),
                tags: (r.tags || []).join(", "),
                fu: r.follow_up ? "Yes" : "",
                weight: r.weight ?? 1,
                ...Object.fromEntries(fields.map((f) => [`cf_${f.id}`, r.custom?.[f.id] || ""])),
              })),
            },
          ]);
        } catch (e) {
          showActionError(e instanceof Error ? e.message : "Couldn't build the Excel file.");
        } finally {
          setBusy(false);
        }
      }}
      className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9"
    >
      <Download className="h-4 w-4" /> {busy ? "Preparing…" : "Export to Excel"}
    </button>
  );
}

/** Saves the current filters as an export sent to you daily, weekly (Monday) or monthly (1st). */
export function ScheduleExportButton() {
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        const name = await promptAction({ title: "Schedule this export", description: "You get a link to the Excel file with these filters. Manage scheduled exports in Settings, under My alerts.", label: "Name", defaultValue: "My tasks export", confirmLabel: "Next" });
        if (!name) return;
        const freq = await promptAction({ title: "How often?", label: "Frequency", options: ["Daily", "Weekly (Monday)", "Monthly (1st)"], defaultValue: "Weekly (Monday)", confirmLabel: "Schedule" });
        if (!freq) return;
        const q = new URLSearchParams(sp.toString());
        q.delete("export");
        start(async () => {
          const r = await addHodScheduledExport(name, q.toString(), freq.startsWith("Daily") ? "daily" : freq.startsWith("Monthly") ? "monthly" : "weekly");
          if (!r.success) return showActionError(r.error);
          toast.success("Export scheduled");
        });
      }}
      className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9"
    >
      <CalendarClock className="h-4 w-4" /> Schedule
    </button>
  );
}
