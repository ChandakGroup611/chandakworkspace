"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireDesign } from "@/lib/permissions/design-guard";

// Design administrators can clear a person's authenticator (lost or replaced phone). The person
// sets it up again at their next sign-in.
export async function resetTwoFactorAction(userId: string): Promise<{ success: true; removed: number } | { success: false; error: string }> {
  try {
    await requireDesign("admin");
    if (!userId) return { success: false, error: "Choose a person." };
    const { data, error } = await supabaseAdmin.auth.admin.mfa.listFactors({ userId });
    if (error) return { success: false, error: error.message };
    let removed = 0;
    for (const f of data?.factors || []) {
      const { error: delErr } = await supabaseAdmin.auth.admin.mfa.deleteFactor({ id: f.id, userId });
      if (delErr) return { success: false, error: delErr.message };
      removed++;
    }
    return { success: true, removed };
  } catch (e: any) {
    return { success: false, error: e?.message || "Two-step sign-in could not be reset." };
  }
}
