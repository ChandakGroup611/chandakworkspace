"use client";

import React, { useState } from "react";
import { Download } from "lucide-react";
import { downloadWorkbook } from "@/components/liaison/excel";
import { showActionError } from "@/components/liaison/actionError";
import { fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import type { HodTaskRow } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";

/** Downloads the tasks on screen (with the current filters) as an Excel file. */
export function ExportTasksButton({ rows, fileLabel }: { rows: HodTaskRow[]; fileLabel: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy || rows.length === 0}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadWorkbook(`HOD Meet ${fileLabel} ${todayIST()}.xlsx`, [
            {
              name: "Tasks",
              columns: [
                { header: "Code", key: "code", width: 12 },
                { header: "Task", key: "title", width: 48 },
                { header: "Project", key: "project", width: 30 },
                { header: "Task list", key: "list", width: 22 },
                { header: "Owner", key: "owner", width: 24 },
                { header: "Helpers", key: "helpers", width: 30 },
                { header: "Status", key: "status", width: 14 },
                { header: "Priority", key: "priority", width: 10 },
                { header: "Start", key: "start", width: 13 },
                { header: "Due", key: "due", width: 13 },
                { header: "First due date", key: "first", width: 14 },
                { header: "Times moved", key: "moved", width: 12 },
                { header: "Last reason", key: "reason", width: 36 },
                { header: "Done on", key: "done", width: 13 },
                { header: "Updates", key: "updates", width: 9 },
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
                due: r.due_date ? fmtDate(r.due_date) : "",
                first: r.original_due_date ? fmtDate(r.original_due_date) : "",
                moved: r.due_change_count,
                reason: r.last_due_change_reason || "",
                done: r.completed_on ? fmtDate(r.completed_on) : "",
                updates: r.comment_count,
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
