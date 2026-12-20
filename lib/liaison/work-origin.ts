/**
 * Server-side loader for where each task came from (see work-kind.ts).
 * Reads the task's "Created" history row: the Daily tracker writes field "Daily activity",
 * milestone stages write "Made from stage …", repeating tasks write "Repeat …".
 */

import { supabaseAdmin } from "@/lib/supabase/service_role";
import type { WorkOrigin } from "@/lib/liaison/work-kind";

export async function loadTaskOrigins(taskIds: string[], stageByTask: Map<string, string | null> = new Map()): Promise<Map<string, WorkOrigin>> {
  const ids = Array.from(new Set(taskIds.filter(Boolean)));
  const out = new Map<string, WorkOrigin>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await supabaseAdmin
      .from("liaison_task_audit_logs")
      .select("task_id, field_label, new_display")
      .eq("action", "Created")
      .in("task_id", ids.slice(i, i + 300));
    for (const r of (data || []) as { task_id: string; field_label: string | null; new_display: string | null }[]) {
      const nd = String(r.new_display || "");
      const origin: WorkOrigin =
        r.field_label === "Daily activity" ? "daily" : nd.startsWith("Made from stage") ? "stage" : nd.startsWith("Repeat") ? "repeat" : "task";
      out.set(String(r.task_id), origin);
    }
  }
  // No history row (older data): a task on a stage counts as a stage task, the rest as planned tasks.
  for (const id of ids) if (!out.has(id)) out.set(id, stageByTask.get(id) ? "stage" : "task");
  return out;
}
