"use server";

import { createClient as createServerClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { cookies } from "next/headers";
import {
  normalizeAccent,
  normalizeDensity,
  normalizeFont,
  normalizeLineHeight,
  normalizeModePref,
  normalizeTheme,
  normalizeWeight,
} from "@/components/theme/theme-registry";

const clampNum = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

export async function saveDesignPreferences(payload: Record<string, unknown>) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return { success: false, error: "Unauthenticated request. Please log in." };
  }

  // Strictly validate and normalize every appearance preference server-side
  const sanitized = {
    ...(payload && typeof payload === "object" ? payload : {}),
    theme: normalizeTheme(payload?.theme),
    modePref: normalizeModePref(payload?.modePref),
    density: normalizeDensity(payload?.density),
    tactileFeedback: typeof payload?.tactileFeedback === "boolean" ? payload.tactileFeedback : true,
    fontFamily: normalizeFont(payload?.fontFamily),
    fontWeightProfile: normalizeWeight(payload?.fontWeightProfile),
    lineHeight: normalizeLineHeight(payload?.lineHeight),
    accentColor: normalizeAccent(payload?.accentColor),
    baseFontSize: clampNum(payload?.baseFontSize, 12, 20, 16),
    subtextFontSize: clampNum(payload?.subtextFontSize, 10, 18, 14),
    configVersion: 2,
  };

  const { error: dbError } = await supabaseAdmin
    .from("user_dashboard_preferences")
    .upsert(
      {
        user_id: user.id,
        selected_theme: sanitized.theme,
        widget_layout: sanitized,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );

  if (dbError) {
    console.error("[Server Action] Preference save error:", dbError);
    return { success: false, error: `Failed to save preferences: ${dbError.message}` };
  }

  // Synchronize server-side cookies for instant rendering awareness
  try {
    const opts = { path: "/", maxAge: 31536000, sameSite: "lax" as const };
    cookieStore.set("chandak_theme_id", sanitized.theme, opts);
    cookieStore.set("chandak_density", sanitized.density, opts);
    cookieStore.set("chandak_font", sanitized.fontFamily, opts);
    cookieStore.set("chandak_weight", sanitized.fontWeightProfile, opts);
    cookieStore.set("chandak_line_height", sanitized.lineHeight, opts);
    cookieStore.set("chandak_accent", sanitized.accentColor, opts);
    cookieStore.set("chandak_base_size", String(sanitized.baseFontSize), opts);
    cookieStore.set("chandak_subtext_size", String(sanitized.subtextFontSize), opts);
  } catch {}

  return { success: true, data: sanitized };
}

export async function fetchDesignPreferences() {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return { success: false, data: null };
  }

  const { data, error } = await supabaseAdmin
    .from("user_dashboard_preferences")
    .select("widget_layout, selected_theme")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) {
    return { success: true, data: null };
  }

  const layout = (data.widget_layout as Record<string, unknown>) || {};
  if (!layout.theme && data.selected_theme) {
    layout.theme = data.selected_theme;
  }

  return { success: true, data: layout };
}
