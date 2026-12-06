"use server";

import { revalidatePath } from "next/cache";
import { requireDesign } from "@/lib/permissions/design-guard";
import { getCachedUser } from "@/lib/auth/cached-user";
import { hasAnyPermission } from "@/lib/permissions";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getDesignModuleUsers, type DesignScopedUserRow } from "@/lib/dmac/design-users-internal";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DesignDepartmentMasterRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
}

export type DesignStatusScope = "DRAWING" | "TRANSMITTAL" | "RFI";

export interface DesignStatusMasterRow {
  id: string;
  scope: DesignStatusScope;
  code: string;
  name: string;
  color: string;
  isDefault: boolean;
  isTerminal: boolean;
  sortOrder: number;
  isActive: boolean;
}

/** Fetches dedicated Design & Tracking operational departments (independent from Chandak Workspace). */
export async function fetchDesignDepartmentsAction(
  includeInactive = false
): Promise<{ success: boolean; departments?: DesignDepartmentMasterRow[]; error?: string }> {
  try {
    try {
      await requireDesign("any");
    } catch {
      const { user } = await getCachedUser();
      const canManageUsers =
        user &&
        (await hasAnyPermission(user.id, [
          "SUPER_ADMIN",
          "USERS_MANAGE",
          "USERS_CREATE",
          "USERS_UPDATE",
          "USERS_VIEW",
        ]));
      if (!canManageUsers) {
        return { success: false, error: "Unauthorized to load Design departments." };
      }
    }
    let query = supabaseAdmin
      .from("design_departments")
      .select("id, code, name, description, sort_order, is_active")
      .eq("is_deleted", false)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (!includeInactive) {
      query = query.eq("is_active", true);
    }
    const { data, error } = await query;
    if (error) throw error;
    return {
      success: true,
      departments: (data || []).map((d: any) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        description: d.description || null,
        sortOrder: Number(d.sort_order ?? 10),
        isActive: d.is_active !== false,
      })),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load Design departments." };
  }
}

/** Creates or updates a dedicated Design & Tracking operational department. */
export async function saveDesignDepartmentAction(params: {
  id?: string;
  code: string;
  name: string;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; department?: DesignDepartmentMasterRow; error?: string }> {
  try {
    const actor = await requireDesign("masters");
    const name = String(params.name || "").trim();
    const code = String(params.code || name)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!name || !code) {
      return { success: false, error: "Department code and name are required." };
    }

    const row = {
      code,
      name,
      description: params.description?.trim() || null,
      sort_order: Number.isFinite(Number(params.sortOrder)) ? Number(params.sortOrder) : 10,
      is_active: params.isActive !== false,
      updated_by: actor.id,
      updated_at: new Date().toISOString(),
    };

    let data: any;
    if (params.id && UUID_RE.test(params.id)) {
      const res = await supabaseAdmin
        .from("design_departments")
        .update(row)
        .eq("id", params.id)
        .eq("is_deleted", false)
        .select("id, code, name, description, sort_order, is_active")
        .single();
      if (res.error) throw res.error;
      data = res.data;
    } else {
      const { data: dup } = await supabaseAdmin
        .from("design_departments")
        .select("id")
        .ilike("code", code)
        .eq("is_deleted", false)
        .maybeSingle();
      if (dup) {
        return { success: false, error: `A Design department with code "${code}" already exists.` };
      }
      const res = await supabaseAdmin
        .from("design_departments")
        .insert({ ...row, created_by: actor.id })
        .select("id, code, name, description, sort_order, is_active")
        .single();
      if (res.error) throw res.error;
      data = res.data;
    }

    revalidatePath("/design");
    return {
      success: true,
      department: {
        id: data.id,
        code: data.code,
        name: data.name,
        description: data.description || null,
        sortOrder: Number(data.sort_order ?? 10),
        isActive: data.is_active !== false,
      },
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save Design department." };
  }
}

/** Soft-deletes a Design & Tracking department master record. */
export async function deleteDesignDepartmentAction(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await requireDesign("masters");
    if (!UUID_RE.test(id)) return { success: false, error: "Invalid department ID." };
    const { error } = await supabaseAdmin
      .from("design_departments")
      .update({
        is_deleted: true,
        is_active: false,
        updated_by: actor.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) throw error;
    revalidatePath("/design");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to remove Design department." };
  }
}

/** Fetches dedicated Design & Tracking status masters across Drawing, Transmittal, and RFI scopes. */
export async function fetchDesignStatusesAction(
  includeInactive = false
): Promise<{ success: boolean; statuses?: DesignStatusMasterRow[]; error?: string }> {
  try {
    await requireDesign("any");
    let query = supabaseAdmin
      .from("design_statuses")
      .select("id, scope, code, name, color, is_default, is_terminal, sort_order, is_active")
      .eq("is_deleted", false)
      .order("scope", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (!includeInactive) {
      query = query.eq("is_active", true);
    }
    const { data, error } = await query;
    if (error) throw error;
    return {
      success: true,
      statuses: (data || []).map((s: any) => ({
        id: s.id,
        scope: (String(s.scope || "DRAWING").toUpperCase() as DesignStatusScope),
        code: s.code,
        name: s.name,
        color: s.color || "#64748B",
        isDefault: Boolean(s.is_default),
        isTerminal: Boolean(s.is_terminal),
        sortOrder: Number(s.sort_order ?? 10),
        isActive: s.is_active !== false,
      })),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load Design statuses." };
  }
}

/** Creates or updates a dedicated Design & Tracking status master entry. */
export async function saveDesignStatusAction(params: {
  id?: string;
  scope: DesignStatusScope;
  code: string;
  name: string;
  color?: string;
  isDefault?: boolean;
  isTerminal?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<{ success: boolean; status?: DesignStatusMasterRow; error?: string }> {
  try {
    const actor = await requireDesign("masters");
    const scope = String(params.scope || "DRAWING").toUpperCase() as DesignStatusScope;
    const name = String(params.name || "").trim();
    const code = String(params.code || name)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!name || !code) {
      return { success: false, error: "Status code and label are required." };
    }

    const row = {
      scope,
      code,
      name,
      color: params.color?.trim() || "#64748B",
      is_default: Boolean(params.isDefault),
      is_terminal: Boolean(params.isTerminal),
      sort_order: Number.isFinite(Number(params.sortOrder)) ? Number(params.sortOrder) : 10,
      is_active: params.isActive !== false,
      updated_by: actor.id,
      updated_at: new Date().toISOString(),
    };

    let data: any;
    if (params.id && UUID_RE.test(params.id)) {
      const res = await supabaseAdmin
        .from("design_statuses")
        .update(row)
        .eq("id", params.id)
        .eq("is_deleted", false)
        .select("id, scope, code, name, color, is_default, is_terminal, sort_order, is_active")
        .single();
      if (res.error) throw res.error;
      data = res.data;
    } else {
      const { data: dup } = await supabaseAdmin
        .from("design_statuses")
        .select("id")
        .ilike("scope", scope)
        .ilike("code", code)
        .eq("is_deleted", false)
        .maybeSingle();
      if (dup) {
        return { success: false, error: `Status code "${code}" already exists under ${scope}.` };
      }
      const res = await supabaseAdmin
        .from("design_statuses")
        .insert({ ...row, created_by: actor.id })
        .select("id, scope, code, name, color, is_default, is_terminal, sort_order, is_active")
        .single();
      if (res.error) throw res.error;
      data = res.data;
    }

    revalidatePath("/design");
    return {
      success: true,
      status: {
        id: data.id,
        scope: data.scope as DesignStatusScope,
        code: data.code,
        name: data.name,
        color: data.color || "#64748B",
        isDefault: Boolean(data.is_default),
        isTerminal: Boolean(data.is_terminal),
        sortOrder: Number(data.sort_order ?? 10),
        isActive: data.is_active !== false,
      },
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save Design status." };
  }
}

/** Soft-deletes a Design & Tracking status master entry. */
export async function deleteDesignStatusAction(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await requireDesign("masters");
    if (!UUID_RE.test(id)) return { success: false, error: "Invalid status ID." };
    const { error } = await supabaseAdmin
      .from("design_statuses")
      .update({
        is_deleted: true,
        is_active: false,
        updated_by: actor.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) throw error;
    revalidatePath("/design");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to remove Design status." };
  }
}

/** Fetches active users assigned to DESIGN_TRACKING alongside their Design Department mapping. */
export async function fetchDesignModuleUsersAction(): Promise<{
  success: boolean;
  users?: DesignScopedUserRow[];
  error?: string;
}> {
  try {
    await requireDesign("any");
    const users = await getDesignModuleUsers();
    return { success: true, users };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load Design module users." };
  }
}

/** Assigns or updates a Design user's dedicated Design Department inside Design & Tracking. */
export async function assignDesignUserDepartmentAction(
  userId: string,
  designDepartmentId: string | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await requireDesign("masters");
    if (!UUID_RE.test(userId)) return { success: false, error: "Invalid user ID." };
    if (designDepartmentId && !UUID_RE.test(designDepartmentId)) {
      return { success: false, error: "Invalid Design department ID." };
    }

    const { data: existing } = await supabaseAdmin
      .from("design_user_access")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();

    if (existing) {
      const { error } = await supabaseAdmin
        .from("design_user_access")
        .update({
          design_department_id: designDepartmentId || null,
          updated_by: actor.email || actor.id,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userId);
      if (error) throw error;
    } else {
      const { data: uma } = await supabaseAdmin
        .from("user_module_access")
        .select("role_code, scope")
        .eq("user_id", userId)
        .eq("module_code", "DESIGN_TRACKING")
        .maybeSingle();
      if (!uma) {
        return { success: false, error: "User does not have access to Design & Tracking." };
      }
      const rc = String(uma.role_code || "VIEWER").toUpperCase();
      const isAdmin = rc === "DESIGN_ADMIN";
      const isLead = isAdmin || rc === "DESIGN_LEAD";
      const isContrib = isLead || rc === "CONTRIBUTOR" || rc === "STANDARD";
      const { error } = await supabaseAdmin.from("design_user_access").insert({
        user_id: userId,
        design_role: isAdmin ? "DESIGN_ADMIN" : isLead ? "DESIGN_LEAD" : isContrib ? "DESIGN_COORDINATOR" : "VIEWER",
        project_access_type: uma.scope?.type === "projects" ? "SPECIFIC" : "ALL",
        assigned_project_ids: Array.isArray(uma.scope?.project_ids) ? uma.scope.project_ids : [],
        design_department_id: designDepartmentId || null,
        can_matrix_edit: isContrib,
        can_drawings_upload: isContrib,
        can_drawings_approve_gfc: isLead,
        can_transmittals_create: isContrib,
        can_rfis_manage: isContrib,
        can_masters_manage: isAdmin,
        updated_by: actor.email || actor.id,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    }

    revalidatePath("/design");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to assign Design department." };
  }
}
