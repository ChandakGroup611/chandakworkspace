"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { checkServerPermission } from "@/lib/permissions";
import { supabaseAdmin } from "@/lib/supabase/service_role";

/**
 * AMC Lifecycle Server Actions
 * Handles software_amc, amc_allocations, amc_invoices, amc_renewals, amc_transactions
 */

const ALLOWED_AMC_TABLES = new Set([
  "software_amc",
  "amc_license_allocations",
  "amc_invoices",
  "amc_renewals",
  "amc_transactions",
]);

function isAmcTable(tableName: string): boolean {
  return ALLOWED_AMC_TABLES.has(tableName);
}

export async function saveAMCEntity(tableName: string, payload: any, editId?: string) {
  if (!isAmcTable(tableName)) {
    return { success: false, error: "Invalid AMC table target." };
  }
  const { isSuperAdmin, hasModuleAccess } = await import("@/lib/permissions/module-access");
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Unauthorized" };

  const superUser = await isSuperAdmin(user.id);
  const hasMod = superUser || (await hasModuleAccess(user.id, "AMC"));
  const hasSpecificPerm = editId
    ? (await checkServerPermission("AMC_EDIT") || await checkServerPermission("AMC_UPDATE") || await checkServerPermission("AMC_MANAGE"))
    : (await checkServerPermission("AMC_CREATE") || await checkServerPermission("AMC_MANAGE"));

  if (!superUser && (!hasMod || !hasSpecificPerm)) {
    return { success: false, error: "Unauthorized: Missing AMC mutation capability." };
  }

  const targetUserIds = [payload?.assigned_to, payload?.user_id].filter(
    (v) => typeof v === "string" && v.trim().length > 0
  );
  if (targetUserIds.length > 0) {
    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    const check = await assertUsersHaveModuleAccess("AMC", targetUserIds, {
      includeSuperAdmins: true,
      label: "AMC assignee/user",
    });
    if (!check.ok) {
      return { success: false, error: check.error };
    }
  }

  // Prevent setting updated_at on tables that don't have this column
  const tablesWithoutUpdatedAt = [
    "amc_invoices",
    "amc_transactions", 
    "amc_renewals",
    "amc_license_allocations"
  ];

  let res;
  if (editId) {
    const updatePayload = { ...payload };
    if (!tablesWithoutUpdatedAt.includes(tableName)) {
      updatePayload.updated_at = new Date().toISOString();
    }

    res = await supabaseAdmin
      .from(tableName)
      .update(updatePayload)
      .eq("id", editId)
      .select()
      .single();
  } else {
    const insertPayload = {
      ...payload,
      ...(tableName === "amc_license_allocations" ? { allocated_by: user.id } : {}),
    };
    res = await supabaseAdmin
      .from(tableName)
      .insert([insertPayload])
      .select()
      .single();
  }

  if (res.error) return { success: false, error: res.error.message };
  return { success: true, data: res.data };
}

export async function deleteAMCEntity(tableName: string, id: string, hardDelete = false) {
  if (!isAmcTable(tableName)) {
    return { success: false, error: "Invalid AMC table target." };
  }
  const { isSuperAdmin, hasModuleAccess } = await import("@/lib/permissions/module-access");
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Unauthorized" };

  const superUser = await isSuperAdmin(user.id);
  const hasMod = superUser || (await hasModuleAccess(user.id, "AMC"));
  const hasDeletePerm = (await checkServerPermission("AMC_DELETE")) || (await checkServerPermission("AMC_MANAGE"));
  if (!superUser && (!hasMod || !hasDeletePerm)) {
    return { success: false, error: "Unauthorized: Missing AMC delete capability." };
  }

  // Prevent setting updated_at on tables that don't have this column
  const tablesWithoutUpdatedAt = [
    "amc_invoices",
    "amc_transactions", 
    "amc_renewals",
    "amc_license_allocations"
  ];

  // If we are deleting the main AMC, check for active transactions or invoices
  if (tableName === 'software_amc' && !hardDelete) {
    const { data: activeTx } = await supabaseAdmin.from('amc_transactions').select('id').eq('amc_id', id).eq('is_deleted', false).limit(1);
    if (activeTx && activeTx.length > 0) return { success: false, error: "Cannot delete AMC because it has active transactions." };
    
    const { data: activeInv } = await supabaseAdmin.from('amc_invoices').select('id').eq('amc_id', id).limit(1);
    if (activeInv && activeInv.length > 0) return { success: false, error: "Cannot delete AMC because it has active invoices." };
  }

  let res;
  if (hardDelete) {
    res = await supabase.from(tableName).delete().eq("id", id);
  } else {
    const updatePayload: any = { is_deleted: true };
    if (!tablesWithoutUpdatedAt.includes(tableName)) {
      updatePayload.updated_at = new Date().toISOString();
    }
    res = await supabase.from(tableName).update(updatePayload).eq("id", id);
  }

  if (res.error) return { success: false, error: res.error.message };
  return { success: true };
}
