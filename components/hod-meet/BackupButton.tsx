"use client";

import React, { useTransition } from "react";
import { Download } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card } from "@/components/hod-meet/bits";
import { downloadWorkbook } from "@/components/hod-meet/shared/excel";
import { getHodBackup } from "@/lib/actions/hod-meet";
import { todayIST } from "@/lib/utils/date-utils";

const sheet = (name: string, rows: Record<string, string | number | null>[]) => ({
  name,
  columns: Object.keys(rows[0] || { "No rows": "" }).map((k) => ({ header: k, key: k, width: ["Title", "Description", "Update", "Item", "Reason", "Name"].includes(k) ? 40 : 16 })),
  rows,
});

/** One Excel file with every project, task, update, due-date change and checklist item. */
export function BackupCard() {
  const [pending, start] = useTransition();
  return (
    <Card title="Backup">
      <p className="mb-2 text-[13px] text-subtle">Download everything in Leadership Action Meeting as one Excel file, with a sheet for projects, tasks, updates, due-date changes and checklists. Keep a copy weekly, or before big changes.</p>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await getHodBackup();
            if (!r.success) return showActionError(r.error);
            const d = r.data;
            await downloadWorkbook(`Leadership Action Meeting backup ${todayIST()}.xlsx`, [sheet("Projects", d.projects), sheet("Tasks", d.tasks), sheet("Updates", d.updates), sheet("Due date changes", d.dueChanges), sheet("Checklists", d.checklist)]);
          })
        }
        className="inline-flex h-10 items-center gap-2 rounded-md border border-border px-3 text-[13.5px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9"
      >
        <Download className="h-4 w-4" /> {pending ? "Preparing…" : "Download full backup"}
      </button>
    </Card>
  );
}
