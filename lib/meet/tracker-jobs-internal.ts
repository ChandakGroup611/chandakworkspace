import { supabaseAdmin } from "@/lib/supabase/service_role";
import { sendMeetEmail } from "@/lib/utils/meet-email";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://chandakgroup.tech";

export interface TrackerMailConfig {
  weekly_digest_enabled: boolean;
  weekly_digest_weekday: "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";
  weekly_digest_time_ist: string;
  due_soon_enabled: boolean;
  overdue_escalation_enabled: boolean;
  target_revision_alert_enabled: boolean;
  recipient_user_ids: string[];
}

export const DEFAULT_TRACKER_MAIL_CONFIG: TrackerMailConfig = {
  weekly_digest_enabled: true,
  weekly_digest_weekday: "MONDAY",
  weekly_digest_time_ist: "09:00",
  due_soon_enabled: true,
  overdue_escalation_enabled: true,
  target_revision_alert_enabled: true,
  recipient_user_ids: [],
};

export async function readTrackerMailConfig(): Promise<TrackerMailConfig> {
  const { data } = await supabaseAdmin
    .from("core_module_settings")
    .select("value_json")
    .eq("module_key", "meet")
    .eq("key", "tracker_mail_config")
    .maybeSingle();
  const raw = (data?.value_json || {}) as Partial<TrackerMailConfig>;
  return {
    ...DEFAULT_TRACKER_MAIL_CONFIG,
    ...raw,
    recipient_user_ids: Array.isArray(raw.recipient_user_ids) ? raw.recipient_user_ids.map(String) : [],
  };
}

async function claimDailyTrackerJob(entityId: string, actionKey: string, dateKey: string): Promise<boolean> {
  const { data: existing } = await supabaseAdmin
    .from("meet_activity_log")
    .select("id")
    .eq("entity_type", "tracker_item")
    .eq("entity_id", entityId)
    .eq("action", actionKey)
    .eq("new_value", dateKey)
    .limit(1);
  if (existing && existing.length > 0) return false;

  const { error } = await supabaseAdmin.from("meet_activity_log").insert({
    entity_type: "tracker_item",
    entity_id: entityId,
    action: actionKey,
    new_value: dateKey,
    channel: "cron",
  });
  return !error;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

function getISTWeekdayAndTime(now: Date): { weekday: string; hhmm: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return {
    weekday: get("weekday").toUpperCase(),
    hhmm: `${get("hour").padStart(2, "0")}:${get("minute").padStart(2, "0")}`,
  };
}

/**
 * Dispatches consolidated weekly summary email for all open Red Flags and pending Milestones.
 * Reusable by both the scheduled cron worker and the admin "Send Weekly Digest Now" trigger.
 */
export async function dispatchTrackerWeeklyDigest(opts?: {
  force?: boolean;
  actorId?: string | null;
  now?: Date;
}): Promise<{ sent: boolean; recipientsCount: number; openCount: number }> {
  const now = opts?.now || new Date();
  const today = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const cfg = await readTrackerMailConfig();

  if (!opts?.force) {
    if (!cfg.weekly_digest_enabled) return { sent: false, recipientsCount: 0, openCount: 0 };
    const ist = getISTWeekdayAndTime(now);
    if (ist.weekday !== cfg.weekly_digest_weekday || ist.hhmm < cfg.weekly_digest_time_ist) {
      return { sent: false, recipientsCount: 0, openCount: 0 };
    }
    const claimed = await claimDailyTrackerJob(
      "00000000-0000-0000-0000-000000000001",
      "tracker_weekly_digest",
      today
    );
    if (!claimed) return { sent: false, recipientsCount: 0, openCount: 0 };
  }

  const [{ data: items }, { data: sites }, { data: teams }, { data: umaAdmins }] = await Promise.all([
    supabaseAdmin
      .from("meet_tracker_items")
      .select("id, code, site_id, title, action_by_label, impact_code, status_code, current_target_date, item_kind, owner_id")
      .eq("is_deleted", false)
      .not("status_code", "in", '("CLOSED","DROPPED")')
      .order("current_target_date", { ascending: true, nullsFirst: false }),
    supabaseAdmin.from("meet_tracker_sites").select("id, name, site_head_id, coordinator_id").eq("is_deleted", false),
    supabaseAdmin.from("meet_tracker_teams").select("id, lead_user_id, escalation_user_id").eq("is_deleted", false),
    supabaseAdmin.from("user_module_access").select("user_id").eq("module_code", "CHANDAK_MEET").eq("role_code", "MEET_ADMIN"),
  ]);

  const openItems = items || [];
  if (openItems.length === 0) return { sent: false, recipientsCount: 0, openCount: 0 };

  const siteMap = new Map<string, any>((sites || []).map((s: any) => [s.id, s]));
  const siteHeadIds = (sites || []).map((s: any) => s.site_head_id).filter(Boolean);
  const escIds = (teams || []).map((t: any) => t.escalation_user_id).filter(Boolean);
  const fallbackAdmins = (umaAdmins || []).map((u: any) => u.user_id).filter(Boolean);
  const digestRecipients = Array.from(
    new Set([
      ...(cfg.recipient_user_ids || []),
      ...siteHeadIds,
      ...escIds,
      ...(cfg.recipient_user_ids?.length ? [] : fallbackAdmins),
    ])
  );
  if (digestRecipients.length === 0) return { sent: false, recipientsCount: 0, openCount: openItems.length };

  const highCount = openItems.filter((i: any) => i.impact_code === "HIGH").length;
  const overdueItems = openItems.filter((i: any) => i.current_target_date && i.current_target_date < today);

  const bySite = new Map<string, any[]>();
  for (const row of openItems) {
    const sName = siteMap.get(row.site_id)?.name || "General";
    const list = bySite.get(sName) || [];
    list.push(row);
    bySite.set(sName, list);
  }

  const lines: string[] = [];
  for (const [sName, rows] of bySite.entries()) {
    const overdueForSite = rows.filter((r) => r.current_target_date && r.current_target_date < today).length;
    lines.push(`• ${sName}: ${rows.length} open (${overdueForSite} overdue)`);
    for (const r of rows.slice(0, 5)) {
      const flag = r.current_target_date && r.current_target_date < today ? "OVERDUE" : r.current_target_date || "Action";
      lines.push(`   - [${r.code}] ${r.title} (${r.action_by_label || "Team"}) — ${flag}`);
    }
  }
  lines.push(`\nTotal Open: ${openItems.length} | High Impact: ${highCount} | Overdue: ${overdueItems.length}`);

  await sendMeetEmail("Tracker weekly digest", {
    entityId: "00000000-0000-0000-0000-000000000001",
    actorId: opts?.actorId || null,
    recipients: {
      "Digest recipients": digestRecipients,
      "Site head": siteHeadIds,
      "Escalation head": escIds,
    },
    link: "/meet/tracker",
    data: {
      open_count: openItems.length,
      high_impact_count: highCount,
      summary_list: lines.join("\n"),
      link: `${SITE_URL}/meet/tracker`,
    },
  });

  return { sent: true, recipientsCount: digestRecipients.length, openCount: openItems.length };
}

/**
 * Scheduled Chandak Meet Task Tracker automation worker:
 * 1. Sends T-N "Due soon" alerts based on Impact SLA rules.
 * 2. Sends Overdue & multi-level Escalation emails (L1 Owner -> L2 Team Lead/Site Head -> L3 Escalation Head).
 * 3. Sends scheduled Weekly Review Digest.
 */
export async function runTaskTrackerMailJobs(now = new Date()): Promise<{
  dueSoonSent: number;
  overdueSent: number;
  digestSent: boolean;
}> {
  const cfg = await readTrackerMailConfig();
  const today = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  const [{ data: items }, { data: sites }, { data: teams }, { data: impacts }] = await Promise.all([
    supabaseAdmin
      .from("meet_tracker_items")
      .select("*")
      .eq("is_deleted", false)
      .not("status_code", "in", '("CLOSED","DROPPED")')
      .not("current_target_date", "is", null),
    supabaseAdmin.from("meet_tracker_sites").select("*").eq("is_deleted", false),
    supabaseAdmin.from("meet_tracker_teams").select("*").eq("is_deleted", false),
    supabaseAdmin.from("meet_tracker_impacts").select("*").eq("is_deleted", false),
  ]);

  const siteMap = new Map<string, any>((sites || []).map((s: any) => [s.id, s]));
  const teamMap = new Map<string, any>((teams || []).map((t: any) => [t.id, t]));
  const impactMap = new Map<string, any>((impacts || []).map((i: any) => [String(i.code).toUpperCase(), i]));

  let dueSoonSent = 0;
  let overdueSent = 0;

  for (const item of items || []) {
    const targetDate = String(item.current_target_date || "");
    if (!targetDate) continue;

    const imp = impactMap.get(String(item.impact_code || "HIGH").toUpperCase());
    const remindDays = Number(imp?.remind_before_days ?? 2);
    const escalateDays = Number(imp?.escalate_after_days ?? 1);
    const site = siteMap.get(item.site_id);
    const team = item.primary_team_id ? teamMap.get(item.primary_team_id) : null;
    const daysRemaining = daysBetween(today, targetDate);

    // 1. Due Soon Alert (0 <= daysRemaining <= remindDays)
    if (cfg.due_soon_enabled && daysRemaining >= 0 && daysRemaining <= remindDays) {
      const claimed = await claimDailyTrackerJob(item.id, "tracker_due_soon", `${targetDate}:${today}`);
      if (claimed) {
        await sendMeetEmail("Tracker due soon", {
          entityId: item.id,
          recipients: {
            "Tracker owner": [item.owner_id],
            "Secondary owner": [item.secondary_owner_id],
            "Team lead": [team?.lead_user_id],
          },
          link: `/meet/tracker?item=${item.id}`,
          data: {
            task_code: item.code,
            task_title: item.title,
            site_name: site?.name || "Site",
            action_team: item.action_by_label || team?.name || "Team",
            impact_label: imp?.name || item.impact_code,
            due_date: targetDate,
            remarks: item.latest_remarks || "Pending action",
            link: `${SITE_URL}/meet/tracker?item=${item.id}`,
          },
        });
        dueSoonSent++;
      }
    }

    // 2. Overdue & Escalation (daysOverdue >= 1)
    if (cfg.overdue_escalation_enabled && daysRemaining < 0) {
      const daysOverdue = Math.abs(daysRemaining);
      const nextLevel =
        daysOverdue >= escalateDays * 3
          ? 3
          : daysOverdue >= escalateDays * 2
          ? 2
          : 1;
      const prevLevel = Number(item.escalation_level || 0);
      const claimed = await claimDailyTrackerJob(item.id, `tracker_overdue_L${nextLevel}`, today);
      if (claimed) {
        await sendMeetEmail("Tracker overdue", {
          entityId: item.id,
          recipients: {
            "Tracker owner": [item.owner_id],
            "Team lead": [team?.lead_user_id],
            "Site head": nextLevel >= 2 ? [site?.site_head_id] : [],
            "Escalation head": nextLevel >= 3 ? [team?.escalation_user_id] : [],
          },
          link: `/meet/tracker?item=${item.id}`,
          data: {
            task_code: item.code,
            task_title: item.title,
            site_name: site?.name || "Site",
            action_team: item.action_by_label || team?.name || "Team",
            impact_label: imp?.name || item.impact_code,
            due_date: targetDate,
            slippage_days: daysOverdue,
            remarks: item.latest_remarks || "No recent remarks logged",
            link: `${SITE_URL}/meet/tracker?item=${item.id}`,
          },
        });

        if (nextLevel > prevLevel) {
          await supabaseAdmin
            .from("meet_tracker_items")
            .update({
              escalation_level: nextLevel,
              last_escalated_at: now.toISOString(),
            })
            .eq("id", item.id);
          await supabaseAdmin.from("meet_tracker_timeline_logs").insert({
            item_id: item.id,
            event_type: "ESCALATED",
            event_date: today,
            old_value: `L${prevLevel}`,
            new_value: `L${nextLevel}`,
            slippage_days: daysOverdue,
            note: `Auto-escalated (${daysOverdue} day(s) past target ${targetDate})`,
          });
        }
        overdueSent++;
      }
    }
  }

  const digestRes = await dispatchTrackerWeeklyDigest({ force: false, now });
  return { dueSoonSent, overdueSent, digestSent: digestRes.sent };
}
