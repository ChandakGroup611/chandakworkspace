"use client";

import React, { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { fmtDateTime } from "@/components/hod-meet/bits";
import { restoreHodTask, type HodDeletedRow } from "@/lib/actions/hod-meet";

export function BinTable({ rows }: { rows: HodDeletedRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
          <div className="min-w-0 flex-1 basis-64">
            <p className="font-medium">{r.title} <span className="font-normal text-muted">{r.code} · {r.project_name}{r.is_subtask ? " · sub-task" : ""}</span></p>
            <p className="text-[12px] text-muted">Deleted {r.deleted_at ? fmtDateTime(r.deleted_at) : ""}{r.deleted_by_name ? ` by ${r.deleted_by_name}` : ""}{r.reason ? ` · ${r.reason}` : ""}</p>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await restoreHodTask(r.id);
                if (!res.success) return showActionError(res.error);
                toast.success(res.data.restored > 1 ? `Restored with ${res.data.restored - 1} related task${res.data.restored === 2 ? "" : "s"}` : "Task restored");
                router.refresh();
              })
            }
            className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9"
          >
            Restore
          </button>
        </li>
      ))}
    </ul>
  );
}
