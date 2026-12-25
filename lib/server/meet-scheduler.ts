import { supabaseAdmin } from "@/lib/supabase/service_role";

/**
 * Runs the Chandak Meet jobs (reminders, update requests, minutes nudges, Outlook sync, room
 * release, overdue tracking) every 10 minutes inside the app server itself.
 *
 * GitHub's scheduled workflows run hours late on this repository (the every-5-minutes keepalive fires every
 * few hours), so they can't carry a "1 hour before" reminder. The GitHub schedule stays as a
 * backup. When several server processes run, a short lock row in meet_activity_log makes sure
 * only one of them runs each round; the jobs themselves never send the same thing twice.
 */

const EVERY_MS = 10 * 60 * 1000;
const LOCK_ID = "00000000-0000-0000-0000-000000000000";

declare global {
  var __meetSchedulerStarted: boolean | undefined;
}

async function tick() {
  try {
    const since = new Date(Date.now() - 8 * 60 * 1000).toISOString();
    const { data: recent } = await supabaseAdmin
      .from("meet_activity_log")
      .select("id")
      .eq("entity_type", "system")
      .eq("entity_id", LOCK_ID)
      .eq("action", "jobs_tick")
      .gt("created_at", since)
      .limit(1)
      .maybeSingle();
    if (recent) return; // another process (or the GitHub backup) ran this round

    await supabaseAdmin.from("meet_activity_log").insert({ entity_type: "system", entity_id: LOCK_ID, action: "jobs_tick", channel: "system" });
    // Chandak Meet reminders and nudges stop while the module is switched off (lib/module-gate.ts).
    // The other jobs below keep running on the same 10-minute round.
    const { isModuleDisabled } = await import("@/lib/module-gate");
    if (!isModuleDisabled("CHANDAK_MEET")) {
      const { runMeetJobs } = await import("@/workers/meet_jobs");
      const r = await runMeetJobs();
      if (r.errors?.length) console.warn("[meet-scheduler] finished with errors:", r.errors.join(" | "));
    }
    const { processDueDrawingCoordinationTasksAndSlaAction } = await import("@/lib/dmac/coordination-internal");
    await processDueDrawingCoordinationTasksAndSlaAction().catch((e) =>
      console.warn("[meet-scheduler] drawing coordination tick failed:", e)
    );
    // Drawing review escalations (once per drawing per day) and the daily digest (once per day)
    const { runDmacDailyJobs } = await import("@/lib/dmac/sla-jobs");
    await runDmacDailyJobs().catch((e) => console.warn("[meet-scheduler] drawing SLA jobs failed:", e));
    // Liaison Tracker: one reminder per person per day (overdue, due soon, stages behind plan)
    const { runLiaisonDailyReminders } = await import("@/lib/liaison/reminders");
    await runLiaisonDailyReminders().catch((e) => console.warn("[meet-scheduler] liaison reminders failed:", e));
    // Liaison Tracker: scheduled email reports (each schedule once per slot, India time)
    const { runDueReportSchedules } = await import("@/lib/liaison/report-schedules");
    await runDueReportSchedules().catch((e) => console.warn("[meet-scheduler] liaison report schedules failed:", e));
    // Leadership Action Meeting: one reminder per person per day (due soon, due today, overdue, escalation)
    const { runHodMeetDailyReminders } = await import("@/lib/hod-meet/reminders");
    await runHodMeetDailyReminders().catch((e) => console.warn("[meet-scheduler] Leadership Action Meeting reminders failed:", e));
    // Recurring Tasks & Sub-tasks: spawn any due occurrences up to end_date
    const { processDueRecurringTasks } = await import("@/lib/tasks/recurrence");
    await processDueRecurringTasks().catch((e) =>
      console.warn("[meet-scheduler] recurring tasks failed:", e)
    );
  } catch (err) {
    console.error("[meet-scheduler] round failed:", err);
  }
}

export function startMeetScheduler() {
  if (globalThis.__meetSchedulerStarted) return;
  globalThis.__meetSchedulerStarted = true;
  // First round 1–3 minutes after start, spread so several processes don't start together
  const first = 60000 + Math.floor(Math.random() * 120000);
  setTimeout(() => {
    void tick();
    setInterval(() => void tick(), EVERY_MS).unref?.();
  }, first).unref?.();
  console.log("[meet-scheduler] Chandak Meet jobs will run every 10 minutes");
}
