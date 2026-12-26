"use server";

import { cookies } from "next/headers";
import { unstable_noStore as noStore } from "next/cache";
import { createClient } from "@/utils/supabase/server";

export interface DmsColumnPrefItem {
  key: string;
  visible: boolean;
  order: number;
}

const DEFAULT_LAYOUT_KEY = "DMS_FOLDER_DOCS_DEFAULT";
const FOLDER_KEY_PREFIX = "DMS_FOLDER_DOCS:";

function sanitizeLayout(raw: unknown): DmsColumnPrefItem[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: DmsColumnPrefItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<DmsColumnPrefItem> | null;
    if (!item || typeof item.key !== "string" || !item.key.trim()) continue;
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    out.push({
      key: item.key,
      visible: item.visible !== false,
      order: typeof item.order === "number" && Number.isFinite(item.order) ? item.order : i,
    });
  }
  out.sort((a, b) => a.order - b.order);
  return out.map((x, idx) => ({ ...x, order: idx }));
}

export async function getDmsColumnPrefsAction(folderId?: string | null): Promise<{
  globalDefault: DmsColumnPrefItem[] | null;
  folderOverride: DmsColumnPrefItem[] | null;
}> {
  noStore();
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return { globalDefault: null, folderOverride: null };
    }

    const { data } = await supabase
      .from("user_dashboard_preferences")
      .select("report_layouts")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    const layouts = (data?.report_layouts || {}) as Record<string, unknown>;
    const globalDefault = sanitizeLayout(layouts[DEFAULT_LAYOUT_KEY]);
    const folderOverride = folderId
      ? sanitizeLayout(layouts[`${FOLDER_KEY_PREFIX}${folderId}`])
      : null;

    return { globalDefault, folderOverride };
  } catch (err) {
    console.error("[getDmsColumnPrefsAction] error:", err);
    return { globalDefault: null, folderOverride: null };
  }
}

export async function saveDmsColumnPrefsAction(
  scope: "default" | "folder",
  folderId: string | null,
  layout: DmsColumnPrefItem[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const cleaned = sanitizeLayout(layout);
    if (!cleaned) return { success: false, error: "Invalid column layout." };

    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return { success: false, error: "Unauthenticated." };
    }

    const targetKey =
      scope === "folder" && folderId ? `${FOLDER_KEY_PREFIX}${folderId}` : DEFAULT_LAYOUT_KEY;

    const { data } = await supabase
      .from("user_dashboard_preferences")
      .select("report_layouts")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    const existingLayouts =
      data?.report_layouts && typeof data.report_layouts === "object"
        ? { ...(data.report_layouts as Record<string, unknown>) }
        : {};

    existingLayouts[targetKey] = cleaned;

    const { error: upsertErr } = await supabase.from("user_dashboard_preferences").upsert(
      {
        user_id: userData.user.id,
        report_layouts: existingLayouts,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );

    if (upsertErr) {
      console.error("[saveDmsColumnPrefsAction] upsert error:", upsertErr);
      return { success: false, error: upsertErr.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save column view." };
  }
}

export async function resetDmsColumnPrefsAction(
  scope: "default" | "folder",
  folderId: string | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return { success: false, error: "Unauthenticated." };
    }

    const targetKey =
      scope === "folder" && folderId ? `${FOLDER_KEY_PREFIX}${folderId}` : DEFAULT_LAYOUT_KEY;

    const { data } = await supabase
      .from("user_dashboard_preferences")
      .select("report_layouts")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    if (!data?.report_layouts || typeof data.report_layouts !== "object") {
      return { success: true };
    }

    const existingLayouts = { ...(data.report_layouts as Record<string, unknown>) };
    if (targetKey in existingLayouts) {
      delete existingLayouts[targetKey];
      const { error: updateErr } = await supabase
        .from("user_dashboard_preferences")
        .update({
          report_layouts: existingLayouts,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userData.user.id);
      if (updateErr) {
        return { success: false, error: updateErr.message };
      }
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to reset column view." };
  }
}

export interface DmsQuickSearchChip {
  id: string;
  label: string;
  query: string;
  scope: "THIS" | "SUBFOLDERS" | "ALL";
}

const QUICK_CHIPS_KEY = "DMS_QUICK_SEARCH_CHIPS";

function sanitizeQuickChips(raw: unknown): DmsQuickSearchChip[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: DmsQuickSearchChip[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const x = item as Partial<DmsQuickSearchChip>;
    const query = String(x.query || "").trim().slice(0, 80);
    if (!query) continue;
    const scope: "THIS" | "SUBFOLDERS" | "ALL" =
      x.scope === "THIS" || x.scope === "ALL" ? x.scope : "SUBFOLDERS";
    const key = `${query.toLowerCase()}|${scope}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: typeof x.id === "string" && x.id.trim() ? x.id.trim().slice(0, 48) : `chip-${out.length + 1}`,
      label: String(x.label || query).trim().slice(0, 40),
      query,
      scope,
    });
    if (out.length >= 20) break;
  }
  return out;
}

export async function getDmsQuickChipsAction(): Promise<DmsQuickSearchChip[]> {
  noStore();
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) return [];
    const { data } = await supabase
      .from("user_dashboard_preferences")
      .select("report_layouts")
      .eq("user_id", userData.user.id)
      .maybeSingle();
    const layouts = (data?.report_layouts || {}) as Record<string, unknown>;
    return sanitizeQuickChips(layouts[QUICK_CHIPS_KEY]);
  } catch (err) {
    console.error("[getDmsQuickChipsAction] error:", err);
    return [];
  }
}

export async function saveDmsQuickChipsAction(
  chips: DmsQuickSearchChip[]
): Promise<{ success: boolean; chips: DmsQuickSearchChip[]; error?: string }> {
  try {
    const cleaned = sanitizeQuickChips(chips);
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return { success: false, chips: cleaned, error: "Unauthenticated." };
    }
    const { data } = await supabase
      .from("user_dashboard_preferences")
      .select("report_layouts")
      .eq("user_id", userData.user.id)
      .maybeSingle();
    const existingLayouts =
      data?.report_layouts && typeof data.report_layouts === "object"
        ? { ...(data.report_layouts as Record<string, unknown>) }
        : {};
    existingLayouts[QUICK_CHIPS_KEY] = cleaned;
    const { error: upsertErr } = await supabase.from("user_dashboard_preferences").upsert(
      {
        user_id: userData.user.id,
        report_layouts: existingLayouts,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
    if (upsertErr) {
      return { success: false, chips: cleaned, error: upsertErr.message };
    }
    return { success: true, chips: cleaned };
  } catch (err: any) {
    return { success: false, chips: [], error: err?.message || "Failed to save quick try chips." };
  }
}
