"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { AppBadge } from "@/components/ui/AppBadge";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fieldClass, fmtDateTime } from "@/components/hod-meet/bits";
import { checkInHodTask } from "@/lib/actions/hod-meet";
import { HOD_HEALTH } from "@/lib/hod-meet/constants";

const TONE: Record<string, "success" | "warning" | "danger"> = { "On track": "success", "At risk": "warning", Blocked: "danger" };

export function HealthBadge({ health }: { health: string | null }) {
  if (!health) return null;
  return <AppBadge variant={TONE[health] || "warning"}>{health}</AppBadge>;
}

/** Weekly check-in: on track, at risk or blocked, plus one line. Older than 7 days is flagged. */
export function CheckInCard({ taskId, health, note, at, canCheckIn }: { taskId: string; health: string | null; note: string | null; at: string | null; canCheckIn: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [h, setH] = useState(health || "");
  const [line, setLine] = useState("");
  const stale = !at || Date.now() - Date.parse(at) > 7 * 86400000;
  return (
    <Card title="Weekly check-in">
      {health ? (
        <div className="space-y-1 text-[13.5px]">
          <HealthBadge health={health} />
          {note && <p>{note}</p>}
          <p className={`text-[12px] ${stale ? "text-warning-text" : "text-muted"}`}>{at ? fmtDateTime(at) : ""}{stale ? " · due for a new check-in" : ""}</p>
        </div>
      ) : (
        <p className="text-[13px] text-muted">No check-in yet.</p>
      )}
      {canCheckIn && (
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="How does the task stand?">
            {HOD_HEALTH.map((x) => (
              <button key={x} type="button" role="radio" aria-checked={h === x} onClick={() => setH(x)} className={`h-9 rounded-md border px-3 text-[13px] ${h === x ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border"}`}>
                {x}
              </button>
            ))}
          </div>
          <input value={line} onChange={(e) => setLine(e.target.value)} placeholder="One line on where it stands" aria-label="Check-in note" className={fieldClass} />
          <button
            type="button"
            disabled={pending || !h || !line.trim()}
            onClick={() =>
              start(async () => {
                const r = await checkInHodTask(taskId, h, line);
                if (!r.success) return showActionError(r.error);
                toast.success("Check-in saved");
                setLine("");
                router.refresh();
              })
            }
            className="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9"
          >
            Save check-in
          </button>
        </div>
      )}
    </Card>
  );
}
