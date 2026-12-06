import { supabaseAdmin } from "@/lib/supabase/service_role";
import type { ParsedMilestoneRow, ParsedRedFlagRow } from "@/lib/meet/tracker-excel";

function normalizeKey(s: string) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchSite(name: string, sites: any[]): any | null {
  const n = normalizeKey(name);
  if (!n) return null;
  const exact = sites.find((s) => normalizeKey(s.name) === n || normalizeKey(s.code) === n);
  if (exact) return exact;
  if (n.includes("malad") || n.includes("treesour")) return sites.find((s) => s.code === "TREESOURUS_MLD") || null;
  if (n.includes("greenair") || n.includes("magathane")) return sites.find((s) => s.code === "GREENAIRY_MAG") || null;
  if (n.includes("chembur") || n.includes("highscape")) return sites.find((s) => s.code === "HIGHSCAPE_CHM") || null;
  if (n.includes("sarvam") || n.includes("jb nagar")) return sites.find((s) => s.code === "SARVAM_JBN") || null;
  if (n.includes("vansham") || n.includes("kripa")) return sites.find((s) => s.code === "VANSHAM_KRN") || null;
  if (n.includes("kalina 2")) return sites.find((s) => s.code === "KALINA_2") || null;
  if (n.includes("kalina")) return sites.find((s) => s.code === "KALINA_TRACK") || null;
  if (n.includes("nishchay")) return sites.find((s) => s.code === "NISHCHAY") || null;
  if (n.includes("safety")) return sites.find((s) => s.code === "SAFETY") || null;
  if (n.includes("quality")) return sites.find((s) => s.code === "QUALITY") || null;
  return null;
}

function matchTeams(actionByLabel: string, teams: any[]): { primaryId: string | null; secondaryId: string | null } {
  const parts = String(actionByLabel || "")
    .split(/[\/,&]+/)
    .map((x) => normalizeKey(x))
    .filter(Boolean);
  const resolveOne = (p: string): string | null => {
    if (!p) return null;
    if (p.includes("mep")) return teams.find((t) => t.code === "MEP_DESIGN")?.id || null;
    if (p.includes("design")) return teams.find((t) => t.code === "DESIGN")?.id || null;
    if (p.includes("liason") || p.includes("liaison")) return teams.find((t) => t.code === "LIAISONING")?.id || null;
    if (p.includes("contract")) return teams.find((t) => t.code === "CONTRACTS")?.id || null;
    if (p.includes("purchase")) return teams.find((t) => t.code === "PURCHASE")?.id || null;
    if (p.includes("safety")) return teams.find((t) => t.code === "SAFETY")?.id || null;
    if (p.includes("quality")) return teams.find((t) => t.code === "QUALITY")?.id || null;
    if (p.includes("site")) return teams.find((t) => t.code === "SITE_TEAM")?.id || null;
    return null;
  };
  return {
    primaryId: parts[0] ? resolveOne(parts[0]) : null,
    secondaryId: parts[1] ? resolveOne(parts[1]) : null,
  };
}

function inferCategoryId(title: string, actionBy: string, categories: any[]): string | null {
  const txt = normalizeKey(`${title} ${actionBy}`);
  if (txt.includes("drawing") || txt.includes("gfc") || txt.includes("alu form")) {
    return categories.find((c) => c.code === "DRAWING_REQ")?.id || null;
  }
  if (txt.includes("vendor") || txt.includes("work order") || txt.includes("contract") || txt.includes("consultant") || txt.includes("agency") || txt.includes("boq")) {
    return categories.find((c) => c.code === "VENDOR_WO")?.id || null;
  }
  if (txt.includes("hutment") || txt.includes("tree") || txt.includes("mgl") || txt.includes("entry")) {
    return categories.find((c) => c.code === "HUTMENT_UTILITY")?.id || null;
  }
  if (txt.includes("sample") || txt.includes("paint") || txt.includes("sign off")) {
    return categories.find((c) => c.code === "SAMPLE_SIGNOFF")?.id || null;
  }
  if (txt.includes("safety") || txt.includes("staircase") || txt.includes("hose") || txt.includes("stability") || txt.includes("water")) {
    return categories.find((c) => c.code === "SAFETY_DIR")?.id || null;
  }
  if (txt.includes("quality") || txt.includes("weighment") || txt.includes("concrete")) {
    return categories.find((c) => c.code === "QUALITY_COMP")?.id || null;
  }
  if (txt.includes("liaison") || txt.includes("liason") || txt.includes("local")) {
    return categories.find((c) => c.code === "LIAISONING_NOC")?.id || null;
  }
  return categories.find((c) => c.code === "SITE_EXECUTION")?.id || null;
}

/** Upserts parsed Red Flag and Readiness Milestone rows idempotently with sub-items and timeline logs. */
export async function importTrackerParsedWorkbook(params: {
  redFlags: ParsedRedFlagRow[];
  milestones: ParsedMilestoneRow[];
  actorId?: string | null;
  asOfDate?: string;
}): Promise<{ insertedFlags: number; insertedMilestones: number; insertedSubItems: number }> {
  const [{ data: sites }, { data: teams }, { data: categories }, { data: existingItems }] = await Promise.all([
    supabaseAdmin.from("meet_tracker_sites").select("*").eq("is_deleted", false),
    supabaseAdmin.from("meet_tracker_teams").select("*").eq("is_deleted", false),
    supabaseAdmin.from("meet_tracker_categories").select("*").eq("is_deleted", false),
    supabaseAdmin.from("meet_tracker_items").select("id, code, site_id, item_kind, title, serial_no").eq("is_deleted", false),
  ]);

  const siteList = [...(sites || [])];
  const existing = existingItems || [];
  let rfSeq = existing.filter((i: any) => i.code.startsWith("RF-")).length;
  let msSeq = existing.filter((i: any) => i.code.startsWith("MS-")).length;

  let insertedFlags = 0;
  let insertedMilestones = 0;
  let insertedSubItems = 0;
  const asOf = params.asOfDate || new Date().toISOString().slice(0, 10);

  for (const row of params.redFlags) {
    let site = matchSite(row.siteName, siteList);
    if (!site) {
      const code = row.siteName.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28);
      const { data: createdSite } = await supabaseAdmin
        .from("meet_tracker_sites")
        .insert({
          code,
          name: row.siteName,
          site_type: "PROJECT",
          sort_order: (siteList.length + 1) * 10,
          created_by: params.actorId || null,
        })
        .select("*")
        .single();
      if (createdSite) {
        site = createdSite;
        siteList.push(createdSite);
      }
    }
    if (!site) continue;

    const already = existing.find(
      (e: any) =>
        e.item_kind === "RED_FLAG" &&
        e.site_id === site.id &&
        (normalizeKey(e.title) === normalizeKey(row.title) || e.serial_no === row.serialNo)
    );
    if (already) continue;

    rfSeq++;
    const code = `RF-${String(rfSeq).padStart(4, "0")}`;
    const { primaryId, secondaryId } = matchTeams(row.actionByLabel, teams || []);
    const categoryId = inferCategoryId(row.title, row.actionByLabel, categories || []);
    const struckRevs = row.targetRevisions.filter((d) => d.struck);
    const revCount = struckRevs.length > 0 ? struckRevs.length : Math.max(0, row.targetRevisions.length - 1);

    const { data: item, error: iErr } = await supabaseAdmin
      .from("meet_tracker_items")
      .insert({
        code,
        item_kind: "RED_FLAG",
        site_id: site.id,
        serial_no: row.serialNo,
        title: row.title,
        category_id: categoryId,
        primary_team_id: primaryId,
        secondary_team_id: secondaryId,
        action_by_label: row.actionByLabel,
        impact_code: row.impactCode,
        status_code: row.statusCode,
        raised_on: row.raisedOn || asOf,
        original_target_date: row.originalTargetDate,
        current_target_date: row.currentTargetDate,
        target_mode: row.targetMode,
        target_revisions_count: revCount,
        latest_remarks: row.remarks || null,
        remarks_as_of: asOf,
        progress_percent: row.statusCode === "CLOSED" ? 100 : 0,
        created_by: params.actorId || null,
        updated_by: params.actorId || null,
      })
      .select("id")
      .single();
    if (iErr || !item) throw iErr || new Error("Failed inserting Red Flag item.");

    insertedFlags++;

    const timelineRows: any[] = [
      {
        item_id: item.id,
        event_type: "RAISED",
        event_date: row.raisedOn || asOf,
        new_value: row.title,
        note: `Imported Red Flag #${row.serialNo} (${row.actionByLabel})`,
        actor_id: params.actorId || null,
      },
    ];

    if (row.targetRevisions.length > 1) {
      for (let idx = 1; idx < row.targetRevisions.length; idx++) {
        const prev = row.targetRevisions[idx - 1];
        const next = row.targetRevisions[idx];
        if (prev.date === next.date) continue;
        const diffDays = Math.round(
          (new Date(next.date).getTime() - new Date(prev.date).getTime()) / 86400000
        );
        timelineRows.push({
          item_id: item.id,
          event_type: "TARGET_REVISED",
          event_date: asOf,
          old_value: prev.date,
          new_value: next.date,
          slippage_days: diffDays,
          note: "Imported historical target date revision",
          actor_id: params.actorId || null,
        });
      }
    }

    if (row.remarks) {
      timelineRows.push({
        item_id: item.id,
        event_type: "REMARK_ADDED",
        event_date: asOf,
        new_value: row.remarks.slice(0, 1000),
        note: `Status snapshot as of ${asOf}`,
        actor_id: params.actorId || null,
      });
    }

    await supabaseAdmin.from("meet_tracker_timeline_logs").insert(timelineRows);

    if (row.subItems.length > 0) {
      const subPayload = row.subItems.map((s) => ({
        item_id: item.id,
        seq_no: s.seqNo,
        wing_group: s.wingGroup,
        title: s.title,
        team_id: primaryId,
        raised_on: row.raisedOn || asOf,
        original_target_date: s.originalTargetDate,
        current_target_date: s.currentTargetDate,
        revised_dates_history: s.revisedDatesHistory,
        status_code: row.statusCode === "CLOSED" ? "CLOSED" : "OPEN",
        remarks: s.rawText,
      }));
      await supabaseAdmin.from("meet_tracker_subitems").insert(subPayload);
      insertedSubItems += subPayload.length;
    }
  }

  const ocCatId = (categories || []).find((c) => c.code === "READINESS_OC")?.id || null;
  for (const ms of params.milestones) {
    const site = matchSite(ms.siteName, siteList);
    if (!site) continue;
    const already = existing.find(
      (e: any) =>
        e.item_kind === "READINESS_MILESTONE" &&
        e.site_id === site.id &&
        normalizeKey(e.title) === normalizeKey(ms.title)
    );
    if (already) continue;

    msSeq++;
    const code = `MS-${String(msSeq).padStart(4, "0")}`;
    const { data: item } = await supabaseAdmin
      .from("meet_tracker_items")
      .insert({
        code,
        item_kind: "READINESS_MILESTONE",
        site_id: site.id,
        serial_no: ms.serialNo,
        title: ms.title,
        category_id: ocCatId,
        impact_code: "HIGH",
        status_code: "OPEN",
        raised_on: asOf,
        original_target_date: ms.currentTargetDate,
        current_target_date: ms.currentTargetDate,
        target_mode: ms.targetMode,
        latest_remarks: ms.remarks || null,
        remarks_as_of: asOf,
        created_by: params.actorId || null,
      })
      .select("id")
      .single();
    if (item) {
      insertedMilestones++;
      await supabaseAdmin.from("meet_tracker_timeline_logs").insert({
        item_id: item.id,
        event_type: "RAISED",
        event_date: asOf,
        new_value: ms.currentTargetDate || "TBD",
        note: "Imported project readiness milestone",
        actor_id: params.actorId || null,
      });
    }
  }

  return { insertedFlags, insertedMilestones, insertedSubItems };
}
