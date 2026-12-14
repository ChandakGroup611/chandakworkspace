"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireMeet, assertMeetUsers } from "@/lib/permissions/meet";
import { sendMeetEmail } from "@/lib/utils/meet-email";
import { todayIST } from "@/lib/utils/date-utils";
import {
  buildRedFlagExportWorkbook,
  parseRedFlagWorkbook,
} from "@/lib/meet/tracker-excel";
import { importTrackerParsedWorkbook } from "@/lib/meet/tracker-import-internal";
import {
  dispatchTrackerWeeklyDigest,
  readTrackerMailConfig,
  type TrackerMailConfig,
} from "@/lib/meet/tracker-jobs-internal";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://chandakgroup.tech";

export interface TrackerSiteRow {
  id: string;
  code: string;
  name: string;
  siteType: "PROJECT" | "CROSS_SITE";
  wings: string[];
  siteHeadId: string | null;
  siteHeadName: string | null;
  coordinatorId: string | null;
  coordinatorName: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface TrackerTeamRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  leadUserId: string | null;
  leadUserName: string | null;
  escalationUserId: string | null;
  escalationUserName: string | null;
  memberUserIds: string[];
  sortOrder: number;
  isActive: boolean;
}

export interface TrackerCategoryRow {
  id: string;
  code: string;
  name: string;
  defaultImpactCode: string;
  defaultTatDays: number;
  sortOrder: number;
  isActive: boolean;
}

export interface TrackerImpactRow {
  id: string;
  code: string;
  name: string;
  colorHex: string;
  remindBeforeDays: number;
  escalateAfterDays: number;
  digestFrequency: string;
  sortOrder: number;
  isActive: boolean;
}

export interface TrackerStatusRow {
  id: string;
  code: string;
  name: string;
  colorHex: string;
  isDefault: boolean;
  isTerminal: boolean;
  sortOrder: number;
  isActive: boolean;
}

export interface TrackerTargetModeRow {
  id: string;
  code: string;
  name: string;
  requiresDate: boolean;
  sortOrder: number;
  isActive: boolean;
}

export interface TrackerItemKindRow {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface TrackerUserOption {
  id: string;
  fullName: string;
  email: string;
  roleCode: string;
}

export interface TrackerSubItemRow {
  id: string;
  itemId: string;
  seqNo: number;
  wingGroup: string | null;
  title: string;
  teamId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  raisedOn: string | null;
  originalTargetDate: string | null;
  currentTargetDate: string | null;
  revisedDatesHistory: Array<{ date: string; label?: string; reason?: string }>;
  statusCode: string;
  remarks: string | null;
}

export interface TrackerItemRow {
  id: string;
  code: string;
  itemKind: "RED_FLAG" | "READINESS_MILESTONE";
  siteId: string;
  siteName: string;
  siteType: string;
  serialNo: number;
  wingLabel: string | null;
  title: string;
  description: string | null;
  categoryId: string | null;
  categoryName: string | null;
  primaryTeamId: string | null;
  primaryTeamName: string | null;
  secondaryTeamId: string | null;
  secondaryTeamName: string | null;
  actionByLabel: string;
  ownerId: string | null;
  ownerName: string | null;
  secondaryOwnerId: string | null;
  secondaryOwnerName: string | null;
  raisedById: string | null;
  impactCode: string;
  statusCode: string;
  raisedOn: string;
  originalTargetDate: string | null;
  currentTargetDate: string | null;
  targetMode: "DATE" | "ACTION" | "INFO_ACTION" | "TBD";
  targetRevisionsCount: number;
  revisedDates: string[];
  latestRemarks: string | null;
  remarksAsOf: string | null;
  progressPercent: number;
  escalationLevel: number;
  subItems: TrackerSubItemRow[];
}

export interface TrackerTimelineLogRow {
  id: string;
  itemId: string;
  subitemId: string | null;
  eventType: string;
  eventDate: string;
  oldValue: string | null;
  newValue: string | null;
  slippageDays: number | null;
  note: string | null;
  actorName: string;
  createdAt: string;
}

async function getMeetScopedUsers(): Promise<TrackerUserOption[]> {
  const { getModuleScopedUsers } = await import("@/lib/permissions/module-users");
  const scoped = await getModuleScopedUsers("CHANDAK_MEET", { limit: 1500 });
  return scoped.map((u) => ({
    id: u.id,
    fullName: u.full_name,
    email: u.email || "",
    roleCode: u.role_code || "STANDARD",
  }));
}

/** Loads complete Task Tracker workspace state (Red Flags, Milestones, Masters, Meet Users, Mail Config). */
export async function getTaskTrackerBootstrapAction(): Promise<{
  success: boolean;
  currentUserId?: string;
  canManage?: boolean;
  canAdmin?: boolean;
  sites?: TrackerSiteRow[];
  teams?: TrackerTeamRow[];
  categories?: TrackerCategoryRow[];
  impacts?: TrackerImpactRow[];
  statuses?: TrackerStatusRow[];
  targetModes?: TrackerTargetModeRow[];
  itemKinds?: TrackerItemKindRow[];
  users?: TrackerUserOption[];
  items?: TrackerItemRow[];
  mailConfig?: TrackerMailConfig;
  error?: string;
}> {
  try {
    const auth = await requireMeet("MEET_VIEW");
    let canManage = auth.isSuperAdmin || auth.isMeetAdmin;
    if (!canManage) {
      try {
        await requireMeet("MEET_TASK_MANAGE");
        canManage = true;
      } catch {
        try {
          await requireMeet("MEET_POINT_MANAGE");
          canManage = true;
        } catch {
          canManage = false;
        }
      }
    }

    const [
      sitesRes,
      teamsRes,
      catsRes,
      impRes,
      stRes,
      tmRes,
      ikRes,
      users,
      allNamesRes,
      itemsRes,
      subsRes,
      revsRes,
      mailConfig,
    ] = await Promise.all([
      supabaseAdmin.from("meet_tracker_sites").select("*").eq("is_deleted", false).order("sort_order").order("name"),
      supabaseAdmin.from("meet_tracker_teams").select("*").eq("is_deleted", false).order("sort_order").order("name"),
      supabaseAdmin.from("meet_tracker_categories").select("*").eq("is_deleted", false).order("sort_order").order("name"),
      supabaseAdmin.from("meet_tracker_impacts").select("*").eq("is_deleted", false).order("sort_order"),
      supabaseAdmin.from("meet_tracker_statuses").select("*").eq("is_deleted", false).order("sort_order"),
      supabaseAdmin.from("meet_tracker_target_modes").select("*").eq("is_deleted", false).order("sort_order"),
      supabaseAdmin.from("meet_tracker_item_kinds").select("*").eq("is_deleted", false).order("sort_order"),
      getMeetScopedUsers(),
      supabaseAdmin.from("user_master").select("id, full_name").limit(3000),
      supabaseAdmin
        .from("meet_tracker_items")
        .select("*")
        .eq("is_deleted", false)
        .order("serial_no", { ascending: true })
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("meet_tracker_subitems")
        .select("*")
        .eq("is_deleted", false)
        .order("seq_no", { ascending: true }),
      supabaseAdmin
        .from("meet_tracker_timeline_logs")
        .select("item_id, old_value")
        .eq("event_type", "TARGET_REVISED")
        .order("created_at", { ascending: true }),
      readTrackerMailConfig(),
    ]);

    const uName = new Map<string, string>([
      ...(allNamesRes.data || []).map((u: any): [string, string] => [u.id, u.full_name || "User"]),
      ...users.map((u): [string, string] => [u.id, u.fullName]),
    ]);
    const siteMap = new Map<string, any>((sitesRes.data || []).map((s: any) => [s.id, s]));
    const teamMap = new Map<string, any>((teamsRes.data || []).map((t: any) => [t.id, t]));
    const catMap = new Map<string, any>((catsRes.data || []).map((c: any) => [c.id, c]));

    const revisedByItem = new Map<string, string[]>();
    for (const r of revsRes.data || []) {
      if (!r.old_value) continue;
      const list = revisedByItem.get(r.item_id) || [];
      if (!list.includes(r.old_value)) list.push(r.old_value);
      revisedByItem.set(r.item_id, list);
    }

    const subsByItem = new Map<string, TrackerSubItemRow[]>();
    for (const s of subsRes.data || []) {
      const list = subsByItem.get(s.item_id) || [];
      list.push({
        id: s.id,
        itemId: s.item_id,
        seqNo: Number(s.seq_no ?? 1),
        wingGroup: s.wing_group || null,
        title: s.title,
        teamId: s.team_id || null,
        ownerId: s.owner_id || null,
        ownerName: s.owner_id ? uName.get(s.owner_id) || null : null,
        raisedOn: s.raised_on || null,
        originalTargetDate: s.original_target_date || null,
        currentTargetDate: s.current_target_date || null,
        revisedDatesHistory: Array.isArray(s.revised_dates_history) ? s.revised_dates_history : [],
        statusCode: s.status_code || "OPEN",
        remarks: s.remarks || null,
      });
      subsByItem.set(s.item_id, list);
    }

    const sites: TrackerSiteRow[] = (sitesRes.data || []).map((s: any) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      siteType: s.site_type === "CROSS_SITE" ? "CROSS_SITE" : "PROJECT",
      wings: Array.isArray(s.wings) ? s.wings : [],
      siteHeadId: s.site_head_id || null,
      siteHeadName: s.site_head_id ? uName.get(s.site_head_id) || null : null,
      coordinatorId: s.coordinator_id || null,
      coordinatorName: s.coordinator_id ? uName.get(s.coordinator_id) || null : null,
      sortOrder: Number(s.sort_order ?? 10),
      isActive: s.is_active !== false,
    }));

    const teams: TrackerTeamRow[] = (teamsRes.data || []).map((t: any) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      description: t.description || null,
      leadUserId: t.lead_user_id || null,
      leadUserName: t.lead_user_id ? uName.get(t.lead_user_id) || null : null,
      escalationUserId: t.escalation_user_id || null,
      escalationUserName: t.escalation_user_id ? uName.get(t.escalation_user_id) || null : null,
      memberUserIds: Array.isArray(t.member_user_ids) ? t.member_user_ids : [],
      sortOrder: Number(t.sort_order ?? 10),
      isActive: t.is_active !== false,
    }));

    const items: TrackerItemRow[] = (itemsRes.data || []).map((i: any) => {
      const site = siteMap.get(i.site_id);
      const pTeam = i.primary_team_id ? teamMap.get(i.primary_team_id) : null;
      const sTeam = i.secondary_team_id ? teamMap.get(i.secondary_team_id) : null;
      const cat = i.category_id ? catMap.get(i.category_id) : null;
      const derivedActionLabel =
        i.action_by_label ||
        [pTeam?.name, sTeam?.name].filter(Boolean).join(" / ") ||
        "Unassigned";
      return {
        id: i.id,
        code: i.code,
        itemKind: i.item_kind === "READINESS_MILESTONE" ? "READINESS_MILESTONE" : "RED_FLAG",
        siteId: i.site_id,
        siteName: site?.name || "—",
        siteType: site?.site_type || "PROJECT",
        serialNo: Number(i.serial_no ?? 1),
        wingLabel: i.wing_label || null,
        title: i.title,
        description: i.description || null,
        categoryId: i.category_id || null,
        categoryName: cat?.name || null,
        primaryTeamId: i.primary_team_id || null,
        primaryTeamName: pTeam?.name || null,
        secondaryTeamId: i.secondary_team_id || null,
        secondaryTeamName: sTeam?.name || null,
        actionByLabel: derivedActionLabel,
        ownerId: i.owner_id || null,
        ownerName: i.owner_id ? uName.get(i.owner_id) || null : null,
        secondaryOwnerId: i.secondary_owner_id || null,
        secondaryOwnerName: i.secondary_owner_id ? uName.get(i.secondary_owner_id) || null : null,
        raisedById: i.raised_by_id || null,
        impactCode: i.impact_code || "HIGH",
        statusCode: i.status_code || "OPEN",
        raisedOn: i.raised_on || todayIST(),
        originalTargetDate: i.original_target_date || null,
        currentTargetDate: i.current_target_date || null,
        targetMode: (i.target_mode || "DATE") as TrackerItemRow["targetMode"],
        targetRevisionsCount: Number(i.target_revisions_count ?? 0),
        revisedDates: revisedByItem.get(i.id) || [],
        latestRemarks: i.latest_remarks || null,
        remarksAsOf: i.remarks_as_of || null,
        progressPercent: Number(i.progress_percent ?? 0),
        escalationLevel: Number(i.escalation_level ?? 0),
        subItems: subsByItem.get(i.id) || [],
      };
    });

    return {
      success: true,
      currentUserId: auth.userId,
      canManage,
      canAdmin: auth.isSuperAdmin || auth.isMeetAdmin,
      sites,
      teams,
      categories: (catsRes.data || []).map((c: any) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        defaultImpactCode: c.default_impact_code || "HIGH",
        defaultTatDays: Number(c.default_tat_days ?? 7),
        sortOrder: Number(c.sort_order ?? 10),
        isActive: c.is_active !== false,
      })),
      impacts: (impRes.data || []).map((imp: any) => ({
        id: imp.id,
        code: imp.code,
        name: imp.name,
        colorHex: imp.color_hex || "#EF4444",
        remindBeforeDays: Number(imp.remind_before_days ?? 2),
        escalateAfterDays: Number(imp.escalate_after_days ?? 1),
        digestFrequency: imp.digest_frequency || "WEEKLY",
        sortOrder: Number(imp.sort_order ?? 10),
        isActive: imp.is_active !== false,
      })),
      statuses: (stRes.data || []).map((st: any) => ({
        id: st.id,
        code: st.code,
        name: st.name,
        colorHex: st.color_hex || "#64748B",
        isDefault: Boolean(st.is_default),
        isTerminal: Boolean(st.is_terminal),
        sortOrder: Number(st.sort_order ?? 10),
        isActive: st.is_active !== false,
      })),
      targetModes: (tmRes.data || []).map((tm: any) => ({
        id: tm.id,
        code: tm.code,
        name: tm.name,
        requiresDate: Boolean(tm.requires_date),
        sortOrder: Number(tm.sort_order ?? 10),
        isActive: tm.is_active !== false,
      })),
      itemKinds: (ikRes.data || []).map((ik: any) => ({
        id: ik.id,
        code: ik.code,
        name: ik.name,
        sortOrder: Number(ik.sort_order ?? 10),
        isActive: ik.is_active !== false,
      })),
      users,
      items,
      mailConfig,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not load Task Tracker." };
  }
}

/** Loads complete chronological timeline & revision trail for a Red Flag or Milestone. */
export async function getTrackerItemTimelineAction(itemId: string): Promise<{
  success: boolean;
  logs?: TrackerTimelineLogRow[];
  error?: string;
}> {
  try {
    await requireMeet("MEET_VIEW");
    if (!UUID_RE.test(itemId)) return { success: false, error: "Invalid item ID." };
    const { data, error } = await supabaseAdmin
      .from("meet_tracker_timeline_logs")
      .select("*, actor:user_master!meet_tracker_timeline_logs_actor_id_fkey(full_name)")
      .eq("item_id", itemId)
      .order("created_at", { ascending: false })
      .limit(150);
    if (error) throw error;
    return {
      success: true,
      logs: (data || []).map((r: any) => ({
        id: r.id,
        itemId: r.item_id,
        subitemId: r.subitem_id || null,
        eventType: r.event_type,
        eventDate: r.event_date,
        oldValue: r.old_value || null,
        newValue: r.new_value || null,
        slippageDays: r.slippage_days !== null && r.slippage_days !== undefined ? Number(r.slippage_days) : null,
        note: r.note || null,
        actorName: (Array.isArray(r.actor) ? r.actor[0]?.full_name : r.actor?.full_name) || "System",
        createdAt: r.created_at,
      })),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not load timeline." };
  }
}

async function resolveTrackerActorWithOwnership(itemId?: string) {
  try {
    return await requireMeet("MEET_TASK_MANAGE");
  } catch {
    try {
      return await requireMeet("MEET_POINT_MANAGE");
    } catch (permErr) {
      if (itemId && UUID_RE.test(itemId)) {
        const viewAuth = await requireMeet("MEET_VIEW");
        const { data: item } = await supabaseAdmin
          .from("meet_tracker_items")
          .select("owner_id, secondary_owner_id, raised_by_id, primary_team_id, site_id")
          .eq("id", itemId)
          .maybeSingle();
        if (item) {
          const isDirectOwner =
            item.owner_id === viewAuth.userId ||
            item.secondary_owner_id === viewAuth.userId ||
            item.raised_by_id === viewAuth.userId;
          if (isDirectOwner) return viewAuth;
          if (item.primary_team_id) {
            const { data: team } = await supabaseAdmin
              .from("meet_tracker_teams")
              .select("lead_user_id, escalation_user_id")
              .eq("id", item.primary_team_id)
              .maybeSingle();
            if (team?.lead_user_id === viewAuth.userId || team?.escalation_user_id === viewAuth.userId) {
              return viewAuth;
            }
          }
          if (item.site_id) {
            const { data: site } = await supabaseAdmin
              .from("meet_tracker_sites")
              .select("site_head_id, coordinator_id")
              .eq("id", item.site_id)
              .maybeSingle();
            if (site?.site_head_id === viewAuth.userId || site?.coordinator_id === viewAuth.userId) {
              return viewAuth;
            }
          }
        }
      }
      throw permErr;
    }
  }
}

/** Loads complete Task Tracker detail view state (item, sub-items, timeline logs, masters, users). */
export async function getTrackerItemDetailAction(itemId: string): Promise<{
  success: boolean;
  item?: TrackerItemRow;
  logs?: TrackerTimelineLogRow[];
  canManage?: boolean;
  canWork?: boolean;
  canAdmin?: boolean;
  currentUserId?: string;
  sites?: TrackerSiteRow[];
  teams?: TrackerTeamRow[];
  categories?: TrackerCategoryRow[];
  impacts?: TrackerImpactRow[];
  statuses?: TrackerStatusRow[];
  targetModes?: TrackerTargetModeRow[];
  itemKinds?: TrackerItemKindRow[];
  users?: TrackerUserOption[];
  error?: string;
}> {
  try {
    if (!UUID_RE.test(itemId)) return { success: false, error: "Invalid Task Tracker record ID." };
    const [boot, timeline] = await Promise.all([
      getTaskTrackerBootstrapAction(),
      getTrackerItemTimelineAction(itemId),
    ]);
    if (!boot.success || !boot.items) {
      return { success: false, error: boot.error || "Could not load Task Tracker record." };
    }
    const item = boot.items.find((i) => i.id === itemId);
    if (!item) return { success: false, error: "Task Tracker record not found or deleted." };

    const uid = boot.currentUserId || "";
    const team = boot.teams?.find((t) => t.id === item.primaryTeamId);
    const site = boot.sites?.find((s) => s.id === item.siteId);
    const canWork = Boolean(
      boot.canManage ||
        (uid &&
          (item.ownerId === uid ||
            item.secondaryOwnerId === uid ||
            item.raisedById === uid ||
            team?.leadUserId === uid ||
            team?.escalationUserId === uid ||
            site?.siteHeadId === uid ||
            site?.coordinatorId === uid))
    );

    return {
      success: true,
      item,
      logs: timeline.success && timeline.logs ? timeline.logs : [],
      canManage: boot.canManage,
      canWork,
      canAdmin: boot.canAdmin,
      currentUserId: boot.currentUserId,
      sites: boot.sites,
      teams: boot.teams,
      categories: boot.categories,
      impacts: boot.impacts,
      statuses: boot.statuses,
      targetModes: boot.targetModes,
      itemKinds: boot.itemKinds,
      users: boot.users,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not load Task Tracker record." };
  }
}

/** Updates workflow state (status, owner/team assignment, target date, progress, remark) and maintains audit trail. */
export async function updateTrackerWorkflowAction(params: {
  itemId: string;
  statusCode?: string;
  ownerId?: string | null;
  secondaryOwnerId?: string | null;
  primaryTeamId?: string | null;
  secondaryTeamId?: string | null;
  currentTargetDate?: string | null;
  targetMode?: "DATE" | "ACTION" | "INFO_ACTION" | "TBD";
  revisionReason?: string | null;
  progressPercent?: number;
  remark?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(params.itemId)) return { success: false, error: "Invalid record ID." };
    const auth = await resolveTrackerActorWithOwnership(params.itemId);
    const today = todayIST();

    const { data: prev } = await supabaseAdmin
      .from("meet_tracker_items")
      .select("*")
      .eq("id", params.itemId)
      .eq("is_deleted", false)
      .single();
    if (!prev) return { success: false, error: "Task Tracker record not found." };

    const [{ data: site }, { data: teams }, { data: impactRow }, { data: statuses }, { data: usersRows }] =
      await Promise.all([
        supabaseAdmin.from("meet_tracker_sites").select("*").eq("id", prev.site_id).maybeSingle(),
        supabaseAdmin.from("meet_tracker_teams").select("*").eq("is_deleted", false),
        supabaseAdmin.from("meet_tracker_impacts").select("name").eq("code", prev.impact_code).maybeSingle(),
        supabaseAdmin.from("meet_tracker_statuses").select("code, name, is_terminal").eq("is_deleted", false),
        supabaseAdmin.from("user_master").select("id, full_name").eq("is_deleted", false),
      ]);

    const userName = new Map<string, string>((usersRows || []).map((u: any) => [u.id, u.full_name || "User"]));
    const teamMap = new Map<string, any>((teams || []).map((t: any) => [t.id, t]));
    const statusMap = new Map<string, any>((statuses || []).map((s: any) => [s.code, s]));

    const nextStatus = params.statusCode ?? prev.status_code;
    const targetStatusRow = statusMap.get(nextStatus);
    const isTerminal = Boolean(targetStatusRow?.is_terminal || nextStatus === "CLOSED" || nextStatus === "DROPPED");

    const nextPrimaryTeamId =
      params.primaryTeamId !== undefined
        ? UUID_RE.test(params.primaryTeamId || "")
          ? params.primaryTeamId!
          : null
        : prev.primary_team_id;
    const nextSecondaryTeamId =
      params.secondaryTeamId !== undefined
        ? UUID_RE.test(params.secondaryTeamId || "")
          ? params.secondaryTeamId!
          : null
        : prev.secondary_team_id;
    const nextOwnerId =
      params.ownerId !== undefined
        ? UUID_RE.test(params.ownerId || "")
          ? params.ownerId!
          : null
        : prev.owner_id;
    const nextSecondaryOwnerId =
      params.secondaryOwnerId !== undefined
        ? UUID_RE.test(params.secondaryOwnerId || "")
          ? params.secondaryOwnerId!
          : null
        : prev.secondary_owner_id;

    const ownerCheck = await assertMeetUsers(
      [
        nextOwnerId && nextOwnerId !== prev.owner_id ? nextOwnerId : null,
        nextSecondaryOwnerId && nextSecondaryOwnerId !== prev.secondary_owner_id ? nextSecondaryOwnerId : null,
      ],
      "Tracker owner(s)"
    );
    if (!ownerCheck.ok) return { success: false, error: ownerCheck.error };

    const pTeam = nextPrimaryTeamId ? teamMap.get(nextPrimaryTeamId) : null;
    const sTeam = nextSecondaryTeamId ? teamMap.get(nextSecondaryTeamId) : null;
    const derivedActionLabel =
      params.primaryTeamId !== undefined || params.secondaryTeamId !== undefined
        ? [pTeam?.name, sTeam?.name].filter(Boolean).join(" / ") || prev.action_by_label || "Unassigned"
        : prev.action_by_label;

    const nextTargetMode = params.targetMode ?? prev.target_mode;
    const nextTargetDate =
      params.currentTargetDate !== undefined
        ? params.currentTargetDate
          ? String(params.currentTargetDate).trim()
          : null
        : prev.current_target_date;

    const targetChanged = Boolean(nextTargetDate && prev.current_target_date && nextTargetDate !== prev.current_target_date);
    if (targetChanged && !String(params.revisionReason || "").trim()) {
      return { success: false, error: "Provide a revision reason when modifying the target date." };
    }

    const revCount = targetChanged ? Number(prev.target_revisions_count ?? 0) + 1 : Number(prev.target_revisions_count ?? 0);
    const originalTarget = prev.original_target_date || nextTargetDate;
    const remarkTrim = params.remark?.trim() || null;
    const nextProgress = isTerminal
      ? 100
      : params.progressPercent !== undefined
      ? Math.min(100, Math.max(0, Number(params.progressPercent)))
      : Number(prev.progress_percent ?? 0);

    const { error: uErr } = await supabaseAdmin
      .from("meet_tracker_items")
      .update({
        status_code: nextStatus,
        primary_team_id: nextPrimaryTeamId,
        secondary_team_id: nextSecondaryTeamId,
        action_by_label: derivedActionLabel,
        owner_id: nextOwnerId,
        secondary_owner_id: nextSecondaryOwnerId,
        original_target_date: originalTarget,
        current_target_date: nextTargetMode === "DATE" ? nextTargetDate : null,
        target_mode: nextTargetDate ? "DATE" : nextTargetMode,
        target_revisions_count: revCount,
        progress_percent: nextProgress,
        latest_remarks: remarkTrim || prev.latest_remarks,
        remarks_as_of: remarkTrim ? today : prev.remarks_as_of,
        closed_at: isTerminal ? prev.closed_at || new Date().toISOString() : null,
        closed_by: isTerminal ? prev.closed_by || auth.userId : null,
        closure_remarks: isTerminal ? params.revisionReason?.trim() || remarkTrim || prev.closure_remarks : null,
        updated_by: auth.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", prev.id);

    if (uErr) throw uErr;

    const logs: any[] = [];

    if (prev.status_code !== nextStatus) {
      logs.push({
        item_id: prev.id,
        event_type: isTerminal ? "CLOSED" : "STATUS_CHANGED",
        event_date: today,
        old_value: statusMap.get(prev.status_code)?.name || prev.status_code,
        new_value: targetStatusRow?.name || nextStatus,
        note: remarkTrim || params.revisionReason?.trim() || null,
        actor_id: auth.userId,
      });
      if (isTerminal) {
        await sendMeetEmail("Tracker closed", {
          entityId: prev.id,
          actorId: auth.userId,
          recipients: {
            "Site head": [site?.site_head_id],
            "Raised by": [prev.raised_by_id],
            "Tracker owner": [nextOwnerId],
          },
          link: `/meet/tracker/${prev.id}`,
          data: {
            task_code: prev.code,
            task_title: prev.title,
            site_name: site?.name || "",
            reason: remarkTrim || params.revisionReason?.trim() || "Completed",
            link: `${SITE_URL}/meet/tracker/${prev.id}`,
          },
        });
      }
    }

    if (nextOwnerId !== prev.owner_id || nextSecondaryOwnerId !== prev.secondary_owner_id || nextPrimaryTeamId !== prev.primary_team_id) {
      const oldOwnerLabel = prev.owner_id ? userName.get(prev.owner_id) || "Previous Owner" : "Unassigned";
      const newOwnerLabel = nextOwnerId ? userName.get(nextOwnerId) || "New Owner" : "Unassigned";
      logs.push({
        item_id: prev.id,
        event_type: "ASSIGNED",
        event_date: today,
        old_value: oldOwnerLabel,
        new_value: `${newOwnerLabel} (${derivedActionLabel})`,
        note:
          nextSecondaryOwnerId && nextSecondaryOwnerId !== prev.secondary_owner_id
            ? `Secondary owner: ${userName.get(nextSecondaryOwnerId) || "Assigned"}`
            : null,
        actor_id: auth.userId,
      });
      if (nextOwnerId && nextOwnerId !== prev.owner_id) {
        await sendMeetEmail("Tracker assigned", {
          entityId: prev.id,
          actorId: auth.userId,
          recipients: {
            "Tracker owner": [nextOwnerId],
            "Secondary owner": [nextSecondaryOwnerId],
            "Team lead": [pTeam?.lead_user_id],
          },
          link: `/meet/tracker/${prev.id}`,
          data: {
            task_code: prev.code,
            task_title: prev.title,
            site_name: site?.name || "",
            action_team: derivedActionLabel,
            impact_label: impactRow?.name || prev.impact_code,
            due_date: nextTargetDate || nextTargetMode || "TBD",
            remarks: remarkTrim || prev.latest_remarks || "—",
            link: `${SITE_URL}/meet/tracker/${prev.id}`,
          },
        });
      }
    }

    if (targetChanged && nextTargetDate) {
      const slippageDays = Math.round(
        (new Date(`${nextTargetDate}T00:00:00Z`).getTime() - new Date(`${prev.current_target_date}T00:00:00Z`).getTime()) /
          86400000
      );
      logs.push({
        item_id: prev.id,
        event_type: "TARGET_REVISED",
        event_date: today,
        old_value: prev.current_target_date,
        new_value: nextTargetDate,
        slippage_days: slippageDays,
        note: params.revisionReason?.trim() || "Target date revised",
        actor_id: auth.userId,
      });
      const cfg = await readTrackerMailConfig();
      if (cfg.target_revision_alert_enabled) {
        await sendMeetEmail("Tracker target revised", {
          entityId: prev.id,
          actorId: auth.userId,
          recipients: {
            "Tracker owner": [nextOwnerId],
            "Team lead": [pTeam?.lead_user_id],
            "Site head": [site?.site_head_id],
            "Escalation head": [pTeam?.escalation_user_id],
          },
          link: `/meet/tracker/${prev.id}`,
          data: {
            task_code: prev.code,
            task_title: prev.title,
            site_name: site?.name || "",
            old_due_date: prev.current_target_date,
            due_date: nextTargetDate,
            revision_count: revCount,
            slippage_days: slippageDays,
            reason: params.revisionReason?.trim() || "Updated schedule",
            link: `${SITE_URL}/meet/tracker/${prev.id}`,
          },
        });
      }
    }

    if (params.progressPercent !== undefined && nextProgress !== Number(prev.progress_percent ?? 0) && prev.status_code === nextStatus) {
      logs.push({
        item_id: prev.id,
        event_type: "PROGRESS_UPDATED",
        event_date: today,
        old_value: `${Number(prev.progress_percent ?? 0)}%`,
        new_value: `${nextProgress}%`,
        note: remarkTrim || null,
        actor_id: auth.userId,
      });
    }

    if (remarkTrim && prev.status_code === nextStatus && !targetChanged) {
      logs.push({
        item_id: prev.id,
        event_type: "REMARK_ADDED",
        event_date: today,
        new_value: remarkTrim,
        actor_id: auth.userId,
      });
    } else if (remarkTrim && (prev.status_code !== nextStatus || targetChanged)) {
      logs.push({
        item_id: prev.id,
        event_type: "REMARK_ADDED",
        event_date: today,
        new_value: remarkTrim,
        note: "Logged alongside workflow update",
        actor_id: auth.userId,
      });
    }

    if (logs.length > 0) {
      await supabaseAdmin.from("meet_tracker_timeline_logs").insert(logs);
    }

    revalidatePath("/meet/tracker");
    revalidatePath(`/meet/tracker/${prev.id}`);
    revalidatePath("/meet/tracker/report");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update Task Tracker workflow." };
  }
}

/** Creates or updates a Task Tracker Red Flag / Milestone, logging timeline events and firing mail triggers. */
export async function saveTrackerItemAction(params: {
  id?: string;
  itemKind: "RED_FLAG" | "READINESS_MILESTONE";
  siteId: string;
  wingLabel?: string | null;
  title: string;
  description?: string | null;
  categoryId?: string | null;
  primaryTeamId?: string | null;
  secondaryTeamId?: string | null;
  actionByLabel?: string | null;
  ownerId?: string | null;
  secondaryOwnerId?: string | null;
  impactCode: string;
  statusCode: string;
  raisedOn?: string | null;
  currentTargetDate?: string | null;
  targetMode?: "DATE" | "ACTION" | "INFO_ACTION" | "TBD";
  latestRemarks?: string | null;
  revisionReason?: string | null;
  progressPercent?: number;
}): Promise<{ success: boolean; itemId?: string; error?: string }> {
  try {
    let auth;
    try {
      auth = await requireMeet("MEET_TASK_MANAGE");
    } catch {
      auth = await requireMeet("MEET_POINT_MANAGE");
    }

    if (!UUID_RE.test(params.siteId)) return { success: false, error: "Select a site or track." };
    const title = String(params.title || "").trim();
    if (!title) return { success: false, error: "Issue description / title is required." };
    const trackerOwnerCheck = await assertMeetUsers([params.ownerId, params.secondaryOwnerId], "Tracker owner(s)");
    if (!trackerOwnerCheck.ok) return { success: false, error: trackerOwnerCheck.error };

    const today = todayIST();
    const [{ data: site }, { data: teams }, { data: impactRow }, { data: statusRow }] = await Promise.all([
      supabaseAdmin.from("meet_tracker_sites").select("*").eq("id", params.siteId).single(),
      supabaseAdmin.from("meet_tracker_teams").select("*").eq("is_deleted", false),
      supabaseAdmin.from("meet_tracker_impacts").select("name").eq("code", params.impactCode).maybeSingle(),
      supabaseAdmin.from("meet_tracker_statuses").select("is_terminal").eq("code", params.statusCode).maybeSingle(),
    ]);

    const pTeam = params.primaryTeamId ? (teams || []).find((t: any) => t.id === params.primaryTeamId) : null;
    const sTeam = params.secondaryTeamId ? (teams || []).find((t: any) => t.id === params.secondaryTeamId) : null;
    const actionLabel =
      String(params.actionByLabel || "").trim() ||
      [pTeam?.name, sTeam?.name].filter(Boolean).join(" / ") ||
      "Site Team";

    const cleanTarget = params.currentTargetDate ? String(params.currentTargetDate).trim() || null : null;
    const isTerminal = Boolean(statusRow?.is_terminal) || ["CLOSED", "DROPPED"].includes(params.statusCode);

    if (!params.id) {
      const prefix = params.itemKind === "READINESS_MILESTONE" ? "MS" : "RF";
      const [{ count: totalCnt }, { data: siteLast }] = await Promise.all([
        supabaseAdmin.from("meet_tracker_items").select("id", { count: "exact", head: true }),
        supabaseAdmin
          .from("meet_tracker_items")
          .select("serial_no")
          .eq("site_id", params.siteId)
          .eq("item_kind", params.itemKind)
          .eq("is_deleted", false)
          .order("serial_no", { ascending: false })
          .limit(1),
      ]);
      const code = `${prefix}-${String((totalCnt || 0) + 1).padStart(4, "0")}`;
      const nextSerial = ((siteLast?.[0]?.serial_no as number) || 0) + 1;

      const { data: created, error } = await supabaseAdmin
        .from("meet_tracker_items")
        .insert({
          code,
          item_kind: params.itemKind,
          site_id: params.siteId,
          serial_no: nextSerial,
          wing_label: params.wingLabel?.trim() || null,
          title,
          description: params.description?.trim() || null,
          category_id: UUID_RE.test(params.categoryId || "") ? params.categoryId : null,
          primary_team_id: UUID_RE.test(params.primaryTeamId || "") ? params.primaryTeamId : null,
          secondary_team_id: UUID_RE.test(params.secondaryTeamId || "") ? params.secondaryTeamId : null,
          action_by_label: actionLabel,
          owner_id: UUID_RE.test(params.ownerId || "") ? params.ownerId : pTeam?.lead_user_id || null,
          secondary_owner_id: UUID_RE.test(params.secondaryOwnerId || "") ? params.secondaryOwnerId : sTeam?.lead_user_id || null,
          raised_by_id: auth.userId,
          impact_code: params.impactCode || "HIGH",
          status_code: params.statusCode || "OPEN",
          raised_on: params.raisedOn || today,
          original_target_date: cleanTarget,
          current_target_date: cleanTarget,
          target_mode: cleanTarget ? "DATE" : params.targetMode || "TBD",
          latest_remarks: params.latestRemarks?.trim() || null,
          remarks_as_of: params.latestRemarks?.trim() ? today : null,
          progress_percent: isTerminal ? 100 : Number(params.progressPercent ?? 0),
          closed_at: isTerminal ? new Date().toISOString() : null,
          closed_by: isTerminal ? auth.userId : null,
          created_by: auth.userId,
          updated_by: auth.userId,
        })
        .select("*")
        .single();
      if (error || !created) throw error || new Error("Could not create tracker item.");

      const logs: any[] = [
        {
          item_id: created.id,
          event_type: "RAISED",
          event_date: created.raised_on,
          new_value: title,
          note: `Created under ${site?.name || "Site"} (${actionLabel})`,
          actor_id: auth.userId,
        },
      ];
      if (created.owner_id) {
        logs.push({
          item_id: created.id,
          event_type: "ASSIGNED",
          event_date: today,
          new_value: created.owner_id,
          note: `Assigned to ${actionLabel}`,
          actor_id: auth.userId,
        });
      }
      if (created.latest_remarks) {
        logs.push({
          item_id: created.id,
          event_type: "REMARK_ADDED",
          event_date: today,
          new_value: created.latest_remarks,
          actor_id: auth.userId,
        });
      }
      await supabaseAdmin.from("meet_tracker_timeline_logs").insert(logs);

      await sendMeetEmail("Tracker assigned", {
        entityId: created.id,
        actorId: auth.userId,
        recipients: {
          "Tracker owner": [created.owner_id],
          "Secondary owner": [created.secondary_owner_id],
          "Team lead": [pTeam?.lead_user_id],
          "Site head": [site?.site_head_id],
        },
        link: `/meet/tracker/${created.id}`,
        data: {
          task_code: created.code,
          task_title: created.title,
          site_name: site?.name || "",
          action_team: actionLabel,
          impact_label: impactRow?.name || created.impact_code,
          due_date: created.current_target_date || created.target_mode,
          remarks: created.latest_remarks || "—",
          link: `${SITE_URL}/meet/tracker/${created.id}`,
        },
      });

      revalidatePath("/meet/tracker");
      revalidatePath("/meet/tracker/report");
      return { success: true, itemId: created.id };
    }

    // Existing Item Update
    if (!UUID_RE.test(params.id)) return { success: false, error: "Invalid item ID." };
    const { data: prev } = await supabaseAdmin.from("meet_tracker_items").select("*").eq("id", params.id).single();
    if (!prev) return { success: false, error: "Tracker item not found." };

    const nextOwnerId = UUID_RE.test(params.ownerId || "") ? params.ownerId! : null;
    const targetChanged = Boolean(cleanTarget && prev.current_target_date && cleanTarget !== prev.current_target_date);
    if (targetChanged && !String(params.revisionReason || "").trim()) {
      return { success: false, error: "Provide a reason when revising the target date." };
    }

    const revCount = targetChanged ? Number(prev.target_revisions_count ?? 0) + 1 : Number(prev.target_revisions_count ?? 0);
    const originalTarget = prev.original_target_date || cleanTarget;
    const remarksTrim = params.latestRemarks?.trim() || null;

    const { error: uErr } = await supabaseAdmin
      .from("meet_tracker_items")
      .update({
        item_kind: params.itemKind,
        site_id: params.siteId,
        wing_label: params.wingLabel?.trim() || null,
        title,
        description: params.description?.trim() || null,
        category_id: UUID_RE.test(params.categoryId || "") ? params.categoryId : null,
        primary_team_id: UUID_RE.test(params.primaryTeamId || "") ? params.primaryTeamId : null,
        secondary_team_id: UUID_RE.test(params.secondaryTeamId || "") ? params.secondaryTeamId : null,
        action_by_label: actionLabel,
        owner_id: nextOwnerId,
        secondary_owner_id: UUID_RE.test(params.secondaryOwnerId || "") ? params.secondaryOwnerId : null,
        impact_code: params.impactCode,
        status_code: params.statusCode,
        raised_on: params.raisedOn || prev.raised_on,
        original_target_date: originalTarget,
        current_target_date: cleanTarget,
        target_mode: cleanTarget ? "DATE" : params.targetMode || prev.target_mode,
        target_revisions_count: revCount,
        latest_remarks: remarksTrim,
        remarks_as_of: remarksTrim !== prev.latest_remarks ? today : prev.remarks_as_of,
        progress_percent: isTerminal ? 100 : Number(params.progressPercent ?? prev.progress_percent ?? 0),
        closed_at: isTerminal ? prev.closed_at || new Date().toISOString() : null,
        closed_by: isTerminal ? prev.closed_by || auth.userId : null,
        closure_remarks: isTerminal ? params.revisionReason?.trim() || remarksTrim : null,
        updated_by: auth.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", prev.id);
    if (uErr) throw uErr;

    const timelineLogs: any[] = [];
    if (targetChanged) {
      const slippageDays = Math.round(
        (new Date(`${cleanTarget}T00:00:00Z`).getTime() - new Date(`${prev.current_target_date}T00:00:00Z`).getTime()) /
          86400000
      );
      timelineLogs.push({
        item_id: prev.id,
        event_type: "TARGET_REVISED",
        event_date: today,
        old_value: prev.current_target_date,
        new_value: cleanTarget,
        slippage_days: slippageDays,
        note: params.revisionReason?.trim() || "Target date revised",
        actor_id: auth.userId,
      });

      const cfg = await readTrackerMailConfig();
      if (cfg.target_revision_alert_enabled) {
        await sendMeetEmail("Tracker target revised", {
          entityId: prev.id,
          actorId: auth.userId,
          recipients: {
            "Tracker owner": [nextOwnerId],
            "Team lead": [pTeam?.lead_user_id],
            "Site head": [site?.site_head_id],
            "Escalation head": [pTeam?.escalation_user_id],
          },
          link: `/meet/tracker/${prev.id}`,
          data: {
            task_code: prev.code,
            task_title: title,
            site_name: site?.name || "",
            old_due_date: prev.current_target_date,
            due_date: cleanTarget!,
            revision_count: revCount,
            slippage_days: slippageDays,
            reason: params.revisionReason?.trim() || "Updated schedule",
            link: `${SITE_URL}/meet/tracker/${prev.id}`,
          },
        });
      }
    }

    if (prev.status_code !== params.statusCode) {
      timelineLogs.push({
        item_id: prev.id,
        event_type: isTerminal ? "CLOSED" : "STATUS_CHANGED",
        event_date: today,
        old_value: prev.status_code,
        new_value: params.statusCode,
        note: params.revisionReason?.trim() || remarksTrim || null,
        actor_id: auth.userId,
      });
      if (isTerminal) {
        await sendMeetEmail("Tracker closed", {
          entityId: prev.id,
          actorId: auth.userId,
          recipients: {
            "Site head": [site?.site_head_id],
            "Raised by": [prev.raised_by_id],
            "Tracker owner": [nextOwnerId],
          },
          link: `/meet/tracker/${prev.id}`,
          data: {
            task_code: prev.code,
            task_title: title,
            site_name: site?.name || "",
            reason: params.revisionReason?.trim() || remarksTrim || "Completed",
            link: `${SITE_URL}/meet/tracker/${prev.id}`,
          },
        });
      }
    }

    if (nextOwnerId && nextOwnerId !== prev.owner_id) {
      timelineLogs.push({
        item_id: prev.id,
        event_type: "ASSIGNED",
        event_date: today,
        old_value: prev.owner_id,
        new_value: nextOwnerId,
        note: `Owner updated (${actionLabel})`,
        actor_id: auth.userId,
      });
      await sendMeetEmail("Tracker assigned", {
        entityId: prev.id,
        actorId: auth.userId,
        recipients: { "Tracker owner": [nextOwnerId], "Team lead": [pTeam?.lead_user_id] },
        link: `/meet/tracker/${prev.id}`,
        data: {
          task_code: prev.code,
          task_title: title,
          site_name: site?.name || "",
          action_team: actionLabel,
          impact_label: impactRow?.name || params.impactCode,
          due_date: cleanTarget || params.targetMode || "TBD",
          remarks: remarksTrim || "—",
          link: `${SITE_URL}/meet/tracker/${prev.id}`,
        },
      });
    }

    if (remarksTrim && remarksTrim !== prev.latest_remarks) {
      timelineLogs.push({
        item_id: prev.id,
        event_type: "REMARK_ADDED",
        event_date: today,
        new_value: remarksTrim,
        actor_id: auth.userId,
      });
    }

    if (timelineLogs.length > 0) {
      await supabaseAdmin.from("meet_tracker_timeline_logs").insert(timelineLogs);
    }

    revalidatePath("/meet/tracker");
    revalidatePath(`/meet/tracker/${prev.id}`);
    revalidatePath("/meet/tracker/report");
    return { success: true, itemId: prev.id };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save Task Tracker item." };
  }
}

/** Adds, updates, or revises a numbered Sub-Item under a Red Flag, recalculating parent progress cleanly. */
export async function saveTrackerSubItemAction(params: {
  id?: string;
  itemId: string;
  wingGroup?: string | null;
  title: string;
  ownerId?: string | null;
  teamId?: string | null;
  currentTargetDate?: string | null;
  statusCode: string;
  remarks?: string | null;
  revisionReason?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await resolveTrackerActorWithOwnership(params.itemId);
    if (!UUID_RE.test(params.itemId)) return { success: false, error: "Invalid parent item." };
    const title = String(params.title || "").trim();
    if (!title) return { success: false, error: "Deliverable title is required." };
    const subOwnerCheck = await assertMeetUsers([params.ownerId], "Sub-item owner");
    if (!subOwnerCheck.ok) return { success: false, error: subOwnerCheck.error };

    const today = todayIST();
    const target = params.currentTargetDate ? String(params.currentTargetDate).trim() || null : null;

    if (!params.id) {
      const { data: last } = await supabaseAdmin
        .from("meet_tracker_subitems")
        .select("seq_no")
        .eq("item_id", params.itemId)
        .eq("is_deleted", false)
        .order("seq_no", { ascending: false })
        .limit(1);
      const nextSeq = ((last?.[0]?.seq_no as number) || 0) + 1;
      const { data: inserted, error } = await supabaseAdmin
        .from("meet_tracker_subitems")
        .insert({
          item_id: params.itemId,
          seq_no: nextSeq,
          wing_group: params.wingGroup?.trim() || null,
          title,
          owner_id: UUID_RE.test(params.ownerId || "") ? params.ownerId : null,
          team_id: UUID_RE.test(params.teamId || "") ? params.teamId : null,
          raised_on: today,
          original_target_date: target,
          current_target_date: target,
          status_code: params.statusCode || "OPEN",
          remarks: params.remarks?.trim() || null,
          completed_at: params.statusCode === "CLOSED" ? new Date().toISOString() : null,
        })
        .select("id")
        .single();
      if (error) throw error;

      await supabaseAdmin.from("meet_tracker_timeline_logs").insert({
        item_id: params.itemId,
        subitem_id: inserted?.id || null,
        event_type: "SUBITEM_ADDED",
        event_date: today,
        new_value: title,
        note: target ? `Target: ${target}` : null,
        actor_id: auth.userId,
      });
    } else {
      const { data: prev } = await supabaseAdmin.from("meet_tracker_subitems").select("*").eq("id", params.id).single();
      if (!prev) return { success: false, error: "Sub-item not found." };

      const history: any[] = Array.isArray(prev.revised_dates_history) ? [...prev.revised_dates_history] : [];
      if (target && prev.current_target_date && target !== prev.current_target_date) {
        history.push({ date: prev.current_target_date, label: prev.current_target_date, reason: params.revisionReason || "" });
        await supabaseAdmin.from("meet_tracker_timeline_logs").insert({
          item_id: params.itemId,
          subitem_id: prev.id,
          event_type: "TARGET_REVISED",
          event_date: today,
          old_value: prev.current_target_date,
          new_value: target,
          note: `Sub-item "${title}": ${params.revisionReason || "Target revised"}`,
          actor_id: auth.userId,
        });
      }

      const subDone = ["CLOSED", "COMPLETED"].includes(String(params.statusCode || "").toUpperCase());
      const prevDone = ["CLOSED", "COMPLETED"].includes(String(prev.status_code || "").toUpperCase());

      await supabaseAdmin
        .from("meet_tracker_subitems")
        .update({
          wing_group: params.wingGroup?.trim() || null,
          title,
          owner_id: UUID_RE.test(params.ownerId || "") ? params.ownerId : null,
          team_id: UUID_RE.test(params.teamId || "") ? params.teamId : null,
          original_target_date: prev.original_target_date || target,
          current_target_date: target,
          revised_dates_history: history,
          status_code: params.statusCode,
          remarks: params.remarks?.trim() || null,
          completed_at: subDone ? prev.completed_at || new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", prev.id);

      if (!prevDone && subDone) {
        await supabaseAdmin.from("meet_tracker_timeline_logs").insert({
          item_id: params.itemId,
          subitem_id: prev.id,
          event_type: "SUBITEM_COMPLETED",
          event_date: today,
          new_value: title,
          actor_id: auth.userId,
        });
      }
    }

    // Recalculate parent completion progress based on active sub-items
    const { data: allSubs } = await supabaseAdmin
      .from("meet_tracker_subitems")
      .select("status_code")
      .eq("item_id", params.itemId)
      .eq("is_deleted", false);
    if (allSubs && allSubs.length > 0) {
      const done = allSubs.filter((s: any) =>
        ["CLOSED", "COMPLETED"].includes(String(s.status_code || "").toUpperCase())
      ).length;
      const pct = Math.round((done / allSubs.length) * 100);
      await supabaseAdmin
        .from("meet_tracker_items")
        .update({ progress_percent: pct, updated_at: new Date().toISOString() })
        .eq("id", params.itemId);
    }

    revalidatePath("/meet/tracker");
    revalidatePath(`/meet/tracker/${params.itemId}`);
    revalidatePath("/meet/tracker/report");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save sub-item." };
  }
}

/** Soft-deletes a Task Tracker item (Admin/Manager only). */
export async function deleteTrackerItemAction(itemId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireMeet("MEET_ADMIN", { requireAdmin: true });
    if (!UUID_RE.test(itemId)) return { success: false, error: "Invalid item ID." };
    await supabaseAdmin
      .from("meet_tracker_items")
      .update({ is_deleted: true, updated_at: new Date().toISOString() })
      .eq("id", itemId);
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not remove tracker item." };
  }
}

/** Creates or updates a Task Tracker Site / Functional Track master. */
export async function saveTrackerSiteAction(params: {
  id?: string;
  code: string;
  name: string;
  siteType: "PROJECT" | "CROSS_SITE";
  wings?: string[];
  siteHeadId?: string | null;
  coordinatorId?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const name = String(params.name || "").trim();
    const code = String(params.code || name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
    if (!name || !code) return { success: false, error: "Site code and name are required." };
    const siteUserCheck = await assertMeetUsers([params.siteHeadId, params.coordinatorId], "Site head/coordinator");
    if (!siteUserCheck.ok) return { success: false, error: siteUserCheck.error };

    const row = {
      code,
      name,
      site_type: params.siteType || "PROJECT",
      wings: params.wings || [],
      site_head_id: UUID_RE.test(params.siteHeadId || "") ? params.siteHeadId : null,
      coordinator_id: UUID_RE.test(params.coordinatorId || "") ? params.coordinatorId : null,
      sort_order: Number(params.sortOrder ?? 10),
      is_active: params.isActive !== false,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    };
    if (params.id && UUID_RE.test(params.id)) {
      const { error } = await supabaseAdmin.from("meet_tracker_sites").update(row).eq("id", params.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("meet_tracker_sites").insert({ ...row, created_by: auth.userId });
      if (error) throw error;
    }
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save site master." };
  }
}

/** Creates or updates a Functional Action Team master. */
export async function saveTrackerTeamAction(params: {
  id?: string;
  code: string;
  name: string;
  description?: string | null;
  leadUserId?: string | null;
  escalationUserId?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const name = String(params.name || "").trim();
    const code = String(params.code || name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
    if (!name || !code) return { success: false, error: "Team code and name are required." };
    const teamUserCheck = await assertMeetUsers([params.leadUserId, params.escalationUserId], "Team lead/escalation user");
    if (!teamUserCheck.ok) return { success: false, error: teamUserCheck.error };
    const row = {
      code,
      name,
      description: params.description?.trim() || null,
      lead_user_id: UUID_RE.test(params.leadUserId || "") ? params.leadUserId : null,
      escalation_user_id: UUID_RE.test(params.escalationUserId || "") ? params.escalationUserId : null,
      sort_order: Number(params.sortOrder ?? 10),
      is_active: params.isActive !== false,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    };
    if (params.id && UUID_RE.test(params.id)) {
      const { error } = await supabaseAdmin.from("meet_tracker_teams").update(row).eq("id", params.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("meet_tracker_teams").insert({ ...row, created_by: auth.userId });
      if (error) throw error;
    }
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save team master." };
  }
}

/** Saves (creates or updates) an Impact SLA rule (remind before days & escalation trigger days). */
export async function saveTrackerImpactAction(params: {
  id?: string;
  code?: string;
  name: string;
  colorHex: string;
  remindBeforeDays: number;
  escalateAfterDays: number;
  digestFrequency: string;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const name = String(params.name || "").trim();
    const code = String(params.code || name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
    if (!name || !code) return { success: false, error: "Impact code and name are required." };

    const row = {
      code,
      name,
      color_hex: params.colorHex || "#EF4444",
      remind_before_days: Math.max(0, Number(params.remindBeforeDays) || 0),
      escalate_after_days: Math.max(0, Number(params.escalateAfterDays) || 0),
      digest_frequency: params.digestFrequency || "WEEKLY",
      sort_order: Number(params.sortOrder ?? 10),
      is_active: params.isActive !== false,
      updated_at: new Date().toISOString(),
    };
    if (params.id && UUID_RE.test(params.id)) {
      const { error } = await supabaseAdmin.from("meet_tracker_impacts").update(row).eq("id", params.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("meet_tracker_impacts").insert(row);
      if (error) throw error;
    }
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update Impact SLA rule." };
  }
}

/** Creates or updates a Task Tracker Status master row. */
export async function saveTrackerStatusAction(params: {
  id?: string;
  code: string;
  name: string;
  colorHex?: string;
  isDefault?: boolean;
  isTerminal?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const name = String(params.name || "").trim();
    const code = String(params.code || name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
    if (!name || !code) return { success: false, error: "Status code and name are required." };

    if (params.isDefault) {
      await supabaseAdmin.from("meet_tracker_statuses").update({ is_default: false }).eq("is_deleted", false);
    }

    const row = {
      code,
      name,
      color_hex: params.colorHex || "#64748B",
      is_default: Boolean(params.isDefault),
      is_terminal: Boolean(params.isTerminal),
      sort_order: Number(params.sortOrder ?? 20),
      is_active: params.isActive !== false,
      updated_at: new Date().toISOString(),
    };
    if (params.id && UUID_RE.test(params.id)) {
      const { error } = await supabaseAdmin.from("meet_tracker_statuses").update(row).eq("id", params.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("meet_tracker_statuses").insert(row);
      if (error) throw error;
    }
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save status master." };
  }
}

/** Creates or updates a Task Tracker Target Mode master row. */
export async function saveTrackerTargetModeAction(params: {
  id?: string;
  code: string;
  name: string;
  requiresDate?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const name = String(params.name || "").trim();
    const code = String(params.code || name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
    if (!name || !code) return { success: false, error: "Target mode code and name are required." };

    const row = {
      code,
      name,
      requires_date: Boolean(params.requiresDate),
      sort_order: Number(params.sortOrder ?? 20),
      is_active: params.isActive !== false,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    };
    if (params.id && UUID_RE.test(params.id)) {
      const { error } = await supabaseAdmin.from("meet_tracker_target_modes").update(row).eq("id", params.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("meet_tracker_target_modes").insert({ ...row, created_by: auth.userId });
      if (error) throw error;
    }
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save target mode master." };
  }
}

/** Creates or updates a Task Tracker Record Kind / Item Type master row. */
export async function saveTrackerItemKindAction(params: {
  id?: string;
  code: string;
  name: string;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const name = String(params.name || "").trim();
    const code = String(params.code || name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
    if (!name || !code) return { success: false, error: "Item type code and name are required." };

    const row = {
      code,
      name,
      sort_order: Number(params.sortOrder ?? 20),
      is_active: params.isActive !== false,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    };
    if (params.id && UUID_RE.test(params.id)) {
      const { error } = await supabaseAdmin.from("meet_tracker_item_kinds").update(row).eq("id", params.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("meet_tracker_item_kinds").insert({ ...row, created_by: auth.userId });
      if (error) throw error;
    }
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save item type master." };
  }
}

/** Creates or updates a Task Tracker Category or Status master. */
export async function saveTrackerCategoryAction(params: {
  id?: string;
  code: string;
  name: string;
  defaultImpactCode: string;
  defaultTatDays: number;
  isActive?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const name = String(params.name || "").trim();
    const code = String(params.code || name).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
    if (!name || !code) return { success: false, error: "Category code and name are required." };
    const row = {
      code,
      name,
      default_impact_code: params.defaultImpactCode || "HIGH",
      default_tat_days: Math.max(1, Number(params.defaultTatDays) || 7),
      is_active: params.isActive !== false,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    };
    if (params.id && UUID_RE.test(params.id)) {
      const { error } = await supabaseAdmin.from("meet_tracker_categories").update(row).eq("id", params.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("meet_tracker_categories").insert({ ...row, created_by: auth.userId });
      if (error) throw error;
    }
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save category." };
  }
}

/** Updates Weekly Digest & Automated Mail Trigger configuration for Task Tracker. */
export async function saveTrackerMailConfigAction(
  config: TrackerMailConfig
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const { error } = await supabaseAdmin.from("core_module_settings").upsert(
      {
        module_key: "meet",
        key: "tracker_mail_config",
        value_json: config,
        updated_by: auth.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "module_key,key" }
    );
    if (error) throw error;
    revalidatePath("/meet/tracker");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save mail automation config." };
  }
}

/** Triggers an immediate Weekly Red Flag Digest email across configured recipients. */
export async function sendTrackerWeeklyDigestNowAction(): Promise<{
  success: boolean;
  recipientsCount?: number;
  openCount?: number;
  error?: string;
}> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const res = await dispatchTrackerWeeklyDigest({ force: true, actorId: auth.userId });
    return { success: true, recipientsCount: res.recipientsCount, openCount: res.openCount };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to send Weekly Digest." };
  }
}

/** Imports an uploaded Chandak Group Red Flag .xlsx workbook into Task Tracker. */
export async function importTrackerExcelAction(formData: FormData): Promise<{
  success: boolean;
  insertedFlags?: number;
  insertedMilestones?: number;
  insertedSubItems?: number;
  error?: string;
}> {
  try {
    const auth = await requireMeet("MEET_ADMIN", { requireAdmin: true });
    const file = formData.get("file") as File | null;
    if (!file) return { success: false, error: "Choose an .xlsx workbook to import." };
    const buf = Buffer.from(await file.arrayBuffer());
    const parsed = await parseRedFlagWorkbook(buf);
    const res = await importTrackerParsedWorkbook({
      redFlags: parsed.redFlags,
      milestones: parsed.milestones,
      actorId: auth.userId,
    });
    revalidatePath("/meet/tracker");
    return { success: true, ...res };
  } catch (err: any) {
    return { success: false, error: err?.message || "Excel import failed." };
  }
}

/** Exports live Task Tracker Red Flags and Readiness Milestones as an .xlsx workbook (base64). */
export async function exportTrackerExcelAction(): Promise<{
  success: boolean;
  fileName?: string;
  base64?: string;
  error?: string;
}> {
  try {
    const boot = await getTaskTrackerBootstrapAction();
    if (!boot.success || !boot.items) return { success: false, error: boot.error || "Could not load tracker data." };
    const redFlags = boot.items.filter((i) => i.itemKind === "RED_FLAG");
    const milestones = boot.items.filter((i) => i.itemKind === "READINESS_MILESTONE");
    const today = todayIST();
    const buf = await buildRedFlagExportWorkbook({
      asOfLabel: today,
      items: redFlags.map((i) => ({
        code: i.code,
        siteName: i.siteName,
        serialNo: i.serialNo,
        title: i.title,
        actionByLabel: i.actionByLabel,
        impactCode: i.impactCode,
        statusCode: i.statusCode,
        raisedOn: i.raisedOn,
        latestRemarks: i.latestRemarks,
        originalTargetDate: i.originalTargetDate,
        currentTargetDate: i.currentTargetDate,
        targetMode: i.targetMode,
        revisedHistoryDates: i.revisedDates,
      })),
      milestones: milestones.map((m) => ({
        siteName: m.siteName,
        serialNo: m.serialNo,
        title: m.title,
        currentTargetDate: m.currentTargetDate,
        latestRemarks: m.latestRemarks,
      })),
    });
    return {
      success: true,
      fileName: `All_Sites_Red_Flags_${today}.xlsx`,
      base64: buf.toString("base64"),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Excel export failed." };
  }
}
