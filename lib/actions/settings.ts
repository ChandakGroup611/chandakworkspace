"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { checkServerPermission } from "@/lib/permissions";

/**
 * Generic Settings Actions
 * Requires SUPER_ADMIN permissions.
 */

export async function saveSettingsEntity(tableName: string, payload: any, editId?: string, pathToRevalidate?: string) {
  const isSuperAdmin = await checkServerPermission("SUPER_ADMIN");
  const isSettingsManager = await checkServerPermission("SYSTEM_SETTINGS_MANAGE");
  const isAuthorized = isSuperAdmin || isSettingsManager;
  if (!isAuthorized) return { success: false, error: "Unauthorized." };

  const { supabaseAdmin } = await import("@/lib/supabase/service_role");

  let res;
  if (editId) {
    res = await supabaseAdmin
      .from(tableName)
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq("id", editId)
      .select()
      .single();
  } else {
    res = await supabaseAdmin
      .from(tableName)
      .insert([payload])
      .select()
      .single();
  }

  if (res.error) return { success: false, error: res.error.message };
  
  if (pathToRevalidate) {
    revalidatePath(pathToRevalidate);
  }
  
  return { success: true, data: res.data };
}

export async function getTemplates() {
  const isSuperAdmin = await checkServerPermission("SUPER_ADMIN");
  const isSettingsManager = await checkServerPermission("SYSTEM_SETTINGS_MANAGE");
  const isAuthorized = isSuperAdmin || isSettingsManager;
  if (!isAuthorized) return { success: false, error: "Unauthorized." };

  const { supabaseAdmin } = await import("@/lib/supabase/service_role");
  
  // 1. Fetch Templates
  const { data: templates, error } = await supabaseAdmin
    .from("email_templates")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) return { success: false, error: error.message };

  // 2. Fetch Rules to map recipient_types
  const { data: rules } = await supabaseAdmin
    .from("notification_rules")
    .select("module, event, recipient_type");

  // 3. Map Rules into templates
  const enrichedTemplates = (templates || []).map((t: any) => {
    const tMod = (t.module || '').trim().toLowerCase();
    const tEv = (t.event || '').trim().toLowerCase();

    const matchingRule = (rules || []).find(r => {
      const rMod = (r.module || '').trim().toLowerCase();
      const rEv = (r.event || '').trim().toLowerCase();
      if (rMod !== tMod) return false;
      if (rEv === tEv) return true;
      // Companion fallback for Created / Assigned
      if ((tEv === 'assigned' || tEv === 'created') && (rEv === 'assigned' || rEv === 'created')) return true;
      return false;
    });

    return {
      ...t,
      recipient_types: matchingRule ? matchingRule.recipient_type || [] : []
    };
  });

  return { success: true, data: enrichedTemplates };
}

/**
 * Saves both the email template and its associated notification rule
 */
export async function saveTemplateAndRules(payload: any, editId?: string) {
  const isSuperAdmin = await checkServerPermission("SUPER_ADMIN");
  const isSettingsManager = await checkServerPermission("SYSTEM_SETTINGS_MANAGE");
  const isAuthorized = isSuperAdmin || isSettingsManager;
  if (!isAuthorized) return { success: false, error: "Unauthorized." };

  const { recipient_types, ...templatePayload } = payload;
  const { supabaseAdmin } = await import("@/lib/supabase/service_role");

  // 1. Save email_template
  let tplRes;
  const nowIso = new Date().toISOString();
  if (editId) {
    tplRes = await supabaseAdmin
      .from("email_templates")
      .update({ ...templatePayload, updated_at: nowIso })
      .eq("id", editId)
      .select()
      .single();
  } else {
    tplRes = await supabaseAdmin
      .from("email_templates")
      .insert([{ ...templatePayload, created_at: nowIso, updated_at: nowIso }])
      .select()
      .single();
  }

  if (tplRes.error) return { success: false, error: tplRes.error.message };

  // 2. Upsert notification_rule (synchronizing companion events such as Created and Assigned)
  const modLower = (templatePayload.module || '').toLowerCase();
  const ev = templatePayload.event || '';
  const eventsToSync: string[] = [ev];

  if ((modLower === 'task' || modLower === 'workspace') && (ev === 'Assigned' || ev === 'Created')) {
    eventsToSync.push('Assigned', 'Created');
  }

  const uniqueEvents = Array.from(new Set(eventsToSync));
  for (const targetEvent of uniqueEvents) {
    const { data: matchedRules } = await supabaseAdmin
      .from("notification_rules")
      .select("id")
      .ilike("module", templatePayload.module)
      .ilike("event", targetEvent);

    if (matchedRules && matchedRules.length > 0) {
      for (const rule of matchedRules) {
        await supabaseAdmin
          .from("notification_rules")
          .update({ 
            recipient_type: recipient_types || [],
            is_active: templatePayload.is_active ?? true,
            updated_at: nowIso 
          })
          .eq("id", rule.id);
      }
    } else {
      await supabaseAdmin
        .from("notification_rules")
        .insert({
          module: templatePayload.module,
          event: targetEvent,
          recipient_type: recipient_types || [],
          is_active: templatePayload.is_active ?? true
        });
    }
  }

  revalidatePath("/settings/communication/templates");
  return { success: true, data: tplRes.data };
}

export async function deleteSettingsEntity(tableName: string, id: string, hardDelete = false, pathToRevalidate?: string) {
  const isSuperAdmin = await checkServerPermission("SUPER_ADMIN");
  const isSettingsManager = await checkServerPermission("SYSTEM_SETTINGS_MANAGE");
  const isAuthorized = isSuperAdmin || isSettingsManager;
  if (!isAuthorized) return { success: false, error: "Unauthorized." };

  const { supabaseAdmin } = await import("@/lib/supabase/service_role");

  let res;
  if (hardDelete) {
    res = await supabaseAdmin.from(tableName).delete().eq("id", id);
  } else {
    res = await supabaseAdmin.from(tableName).update({ is_deleted: true, updated_at: new Date().toISOString() }).eq("id", id);
  }

  if (res.error) return { success: false, error: res.error.message };
  
  if (pathToRevalidate) {
    revalidatePath(pathToRevalidate);
  }
  
  return { success: true };
}

/** What a person may change on their own profile. Their manager is not here: only the Super Admin sets it. */
const MY_PROFILE_FIELDS = ["profile_photo", "department_id", "designation_id"] as const;

export async function updateMyProfile(payload: Partial<Record<(typeof MY_PROFILE_FIELDS)[number], string | null>>) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { success: false, error: "Unauthenticated." };
  const changes = Object.fromEntries(MY_PROFILE_FIELDS.filter((k) => payload?.[k] !== undefined).map((k) => [k, payload[k]]));

  const { error } = await supabase
    .from("user_master")
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq("id", user.id);

  if (error) return { success: false, error: error.message };
  return { success: true };
}
