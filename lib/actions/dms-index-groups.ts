"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { dmsActor, dmsError, isUuid, resolveWorkspaceId } from "@/lib/dms/access";
import { resolveUserDesignDepartmentId } from "@/lib/dmac/design-users-internal";
import { hasAnyPermission } from "@/lib/permissions";

export type DmsIndexFieldDataType =
  | "text"
  | "textarea"
  | "number"
  | "date"
  | "dropdown"
  | "boolean";

export interface DmsIndexFieldItem {
  id: string;
  fieldGroupId: string;
  fieldKey: string;
  fieldLabel: string;
  dataType: DmsIndexFieldDataType;
  isRequired: boolean;
  defaultValue: string;
  placeholder: string;
  dropdownOptions: string[];
  sortOrder: number;
  showOnUpload: boolean;
  showInList: boolean;
  showInDetail: boolean;
  showInSearch: boolean;
  isActive: boolean;
  valueCount?: number;
}

export interface DmsIndexGroupItem {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  isCommon: boolean;
  isActive: boolean;
  departmentIds: string[];
  departmentNames: string[];
  fields: DmsIndexFieldItem[];
  createdAt?: string;
}

const VALID_DATA_TYPES = new Set<DmsIndexFieldDataType>([
  "text",
  "textarea",
  "number",
  "date",
  "dropdown",
  "boolean",
]);

function slugifyFieldKey(label: string): string {
  const s = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return s || `field_${Date.now().toString(36)}`;
}

async function resolveCallerContext() {
  const actor = await dmsActor();
  const isSuperAdmin = Boolean(actor.base.admin);
  const canManage =
    isSuperAdmin ||
    (await hasAnyPermission(actor.id, [
      "DMS_INDEX_GROUPS_MANAGE",
      "DMS_MASTERS_MANAGE",
      "DESIGN_MASTERS_MANAGE",
    ]));
  const userDepartmentId = await resolveUserDesignDepartmentId(actor.id);
  return { actor, isSuperAdmin, canManage, userDepartmentId };
}

function assertGroupDepartmentScope(
  isSuperAdmin: boolean,
  userDepartmentId: string | null,
  groupIsCommon: boolean,
  groupDeptIds: string[]
) {
  if (isSuperAdmin) return;
  if (!userDepartmentId) {
    throw new Error("Your user profile is not assigned to a department. Contact an administrator.");
  }
  if (groupIsCommon || !groupDeptIds.includes(userDepartmentId)) {
    throw new Error("You can only manage index groups assigned to your department.");
  }
}

export async function fetchIndexGroupsAction(workspaceId?: string): Promise<{
  success: boolean;
  groups?: DmsIndexGroupItem[];
  departments?: { id: string; code: string; name: string }[];
  isSuperAdmin?: boolean;
  canManage?: boolean;
  userDepartmentId?: string | null;
  userDepartmentName?: string | null;
  error?: string;
}> {
  try {
    const { isSuperAdmin, canManage, userDepartmentId } = await resolveCallerContext();
    const wsId = await resolveWorkspaceId(workspaceId);
    if (!wsId) return { success: false, error: "DMS workspace not found." };

    const [groupsRes, fieldsRes, deptMapsRes, deptsRes, valsRes] = await Promise.all([
      supabaseAdmin
        .from("dms_field_groups")
        .select("id, workspace_id, name, description, is_common, is_active, created_at")
        .eq("workspace_id", wsId)
        .is("deleted_at", null)
        .order("name"),
      supabaseAdmin
        .from("dms_field_definitions")
        .select(
          "id, field_group_id, field_key, field_label, data_type, is_required, default_value, placeholder, dropdown_options, sort_order, show_on_upload, show_in_list, show_in_detail, show_in_search, is_active"
        )
        .is("deleted_at", null)
        .order("sort_order", { ascending: true })
        .order("field_label", { ascending: true }),
      supabaseAdmin.from("dms_field_group_departments").select("field_group_id, department_id"),
      supabaseAdmin
        .from("design_departments")
        .select("id, code, name")
        .eq("is_deleted", false)
        .eq("is_active", true)
        .order("sort_order")
        .order("name"),
      supabaseAdmin.from("dms_field_values").select("field_definition_id"),
    ]);

    if (groupsRes.error) throw groupsRes.error;
    if (fieldsRes.error) throw fieldsRes.error;

    const departments = (deptsRes.data || []).map((d: any) => ({
      id: String(d.id),
      code: String(d.code || ""),
      name: String(d.name || ""),
    }));
    const deptNameMap = new Map<string, string>(departments.map((d) => [d.id, d.name]));
    const userDepartmentName = userDepartmentId ? deptNameMap.get(userDepartmentId) || null : null;

    const deptIdsByGroup = new Map<string, string[]>();
    for (const m of deptMapsRes.data || []) {
      const gid = String(m.field_group_id);
      const list = deptIdsByGroup.get(gid) || [];
      list.push(String(m.department_id));
      deptIdsByGroup.set(gid, list);
    }

    const valueCountByField = new Map<string, number>();
    for (const v of valsRes.data || []) {
      const fid = String(v.field_definition_id);
      valueCountByField.set(fid, (valueCountByField.get(fid) || 0) + 1);
    }

    const fieldsByGroup = new Map<string, DmsIndexFieldItem[]>();
    for (const f of fieldsRes.data || []) {
      const gid = String(f.field_group_id);
      const rawType = String(f.data_type || "text").toLowerCase() as DmsIndexFieldDataType;
      const item: DmsIndexFieldItem = {
        id: String(f.id),
        fieldGroupId: gid,
        fieldKey: String(f.field_key || ""),
        fieldLabel: String(f.field_label || ""),
        dataType: VALID_DATA_TYPES.has(rawType) ? rawType : "text",
        isRequired: Boolean(f.is_required),
        defaultValue: f.default_value ? String(f.default_value) : "",
        placeholder: f.placeholder ? String(f.placeholder) : "",
        dropdownOptions: Array.isArray(f.dropdown_options)
          ? f.dropdown_options.map((x: any) => String(x)).filter(Boolean)
          : [],
        sortOrder: Number(f.sort_order ?? 0),
        showOnUpload: f.show_on_upload !== false,
        showInList: Boolean(f.show_in_list),
        showInDetail: f.show_in_detail !== false,
        showInSearch: f.show_in_search !== false,
        isActive: f.is_active !== false,
        valueCount: valueCountByField.get(String(f.id)) || 0,
      };
      const arr = fieldsByGroup.get(gid) || [];
      arr.push(item);
      fieldsByGroup.set(gid, arr);
    }

    let groups: DmsIndexGroupItem[] = (groupsRes.data || []).map((g: any) => {
      const gid = String(g.id);
      const deptIds = deptIdsByGroup.get(gid) || [];
      return {
        id: gid,
        workspaceId: String(g.workspace_id),
        name: String(g.name || ""),
        description: g.description ? String(g.description) : "",
        isCommon: Boolean(g.is_common),
        isActive: g.is_active !== false,
        departmentIds: deptIds,
        departmentNames: deptIds.map((id) => deptNameMap.get(id) || id),
        fields: fieldsByGroup.get(gid) || [],
        createdAt: g.created_at || undefined,
      };
    });

    // Non-Super-Admin users see their department's groups + Common groups
    if (!isSuperAdmin && userDepartmentId) {
      groups = groups.filter(
        (g) => g.isCommon || g.departmentIds.includes(userDepartmentId)
      );
    }

    return {
      success: true,
      groups,
      departments,
      isSuperAdmin,
      canManage,
      userDepartmentId,
      userDepartmentName,
    };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not load DMS index groups.") };
  }
}

export async function saveIndexGroupAction(input: {
  id?: string | null;
  workspaceId?: string;
  name: string;
  description?: string;
  isCommon?: boolean;
  departmentIds?: string[];
  isActive?: boolean;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  try {
    const { actor, isSuperAdmin, canManage, userDepartmentId } = await resolveCallerContext();
    if (!canManage) {
      return { success: false, error: "You do not have permission to manage DMS index groups." };
    }
    const name = (input.name || "").trim();
    if (!name) return { success: false, error: "Enter an index group name." };

    const wsId = await resolveWorkspaceId(input.workspaceId);
    if (!wsId) return { success: false, error: "DMS workspace not found." };

    let targetCommon = false;
    let targetDeptIds: string[] = [];

    if (isSuperAdmin) {
      targetCommon = Boolean(input.isCommon);
      targetDeptIds = targetCommon
        ? []
        : Array.from(new Set((input.departmentIds || []).filter((id) => isUuid(id))));
      if (!targetCommon && targetDeptIds.length === 0) {
        return { success: false, error: "Select at least one department, or mark as Common (All departments)." };
      }
    } else {
      if (!userDepartmentId) {
        return {
          success: false,
          error: "Your user account has no department assigned. Ask an administrator to assign your department first.",
        };
      }
      targetCommon = false;
      targetDeptIds = [userDepartmentId];
    }

    const description = (input.description || "").trim() || null;
    const isActive = input.isActive !== false;
    const now = new Date().toISOString();

    let groupId = input.id && isUuid(input.id) ? input.id : null;

    if (groupId) {
      const [{ data: existing }, { data: existingDepts }] = await Promise.all([
        supabaseAdmin
          .from("dms_field_groups")
          .select("id, is_common")
          .eq("id", groupId)
          .is("deleted_at", null)
          .maybeSingle(),
        supabaseAdmin
          .from("dms_field_group_departments")
          .select("department_id")
          .eq("field_group_id", groupId),
      ]);
      if (!existing) return { success: false, error: "Index group not found." };
      assertGroupDepartmentScope(
        isSuperAdmin,
        userDepartmentId,
        Boolean(existing.is_common),
        (existingDepts || []).map((d: any) => String(d.department_id))
      );

      const { error: updErr } = await supabaseAdmin
        .from("dms_field_groups")
        .update({
          name,
          description,
          is_common: targetCommon,
          is_active: isActive,
          updated_at: now,
        })
        .eq("id", groupId);
      if (updErr) throw updErr;
    } else {
      const { data: created, error: insErr } = await supabaseAdmin
        .from("dms_field_groups")
        .insert({
          workspace_id: wsId,
          name,
          description,
          is_common: targetCommon,
          is_active: isActive,
          created_by: actor.id,
          created_at: now,
          updated_at: now,
        })
        .select("id")
        .single();
      if (insErr) throw insErr;
      groupId = String(created.id);
    }

    // Sync department mappings
    await supabaseAdmin.from("dms_field_group_departments").delete().eq("field_group_id", groupId);
    if (targetDeptIds.length > 0) {
      const { error: mapErr } = await supabaseAdmin
        .from("dms_field_group_departments")
        .insert(targetDeptIds.map((deptId) => ({ field_group_id: groupId, department_id: deptId })));
      if (mapErr) throw mapErr;
    }

    revalidatePath("/design");
    return { success: true, id: groupId };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not save index group.") };
  }
}

export async function cloneIndexGroupAction(input: {
  sourceGroupId: string;
  newName: string;
  description?: string;
  isCommon?: boolean;
  departmentIds?: string[];
}): Promise<{ success: boolean; id?: string; clonedFields?: number; error?: string }> {
  try {
    const { actor, isSuperAdmin, canManage, userDepartmentId } = await resolveCallerContext();
    if (!canManage) {
      return { success: false, error: "You do not have permission to clone DMS index groups." };
    }
    if (!isUuid(input.sourceGroupId)) {
      return { success: false, error: "Invalid source index group." };
    }
    const newName = (input.newName || "").trim();
    if (!newName) return { success: false, error: "Enter a name for the cloned index group." };

    const [{ data: srcGroup }, { data: srcFields }] = await Promise.all([
      supabaseAdmin
        .from("dms_field_groups")
        .select("id, workspace_id, description")
        .eq("id", input.sourceGroupId)
        .is("deleted_at", null)
        .maybeSingle(),
      supabaseAdmin
        .from("dms_field_definitions")
        .select(
          "field_key, field_label, data_type, is_required, default_value, placeholder, dropdown_options, sort_order, show_on_upload, show_in_list, show_in_detail, show_in_search, is_active"
        )
        .eq("field_group_id", input.sourceGroupId)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true }),
    ]);

    if (!srcGroup) return { success: false, error: "Source index group not found." };

    let targetCommon = false;
    let targetDeptIds: string[] = [];
    if (isSuperAdmin) {
      targetCommon = Boolean(input.isCommon);
      targetDeptIds = targetCommon
        ? []
        : Array.from(new Set((input.departmentIds || []).filter((id) => isUuid(id))));
      if (!targetCommon && targetDeptIds.length === 0) {
        return { success: false, error: "Select at least one department, or mark as Common." };
      }
    } else {
      if (!userDepartmentId) {
        return { success: false, error: "Your user account has no department assigned." };
      }
      targetCommon = false;
      targetDeptIds = [userDepartmentId];
    }

    const now = new Date().toISOString();
    const { data: clonedGroup, error: grpErr } = await supabaseAdmin
      .from("dms_field_groups")
      .insert({
        workspace_id: srcGroup.workspace_id,
        name: newName,
        description: (input.description ?? srcGroup.description ?? "").trim() || null,
        is_common: targetCommon,
        is_active: true,
        created_by: actor.id,
        created_at: now,
        updated_at: now,
      })
      .select("id")
      .single();
    if (grpErr) throw grpErr;

    const newGroupId = String(clonedGroup.id);

    if (targetDeptIds.length > 0) {
      const { error: mapErr } = await supabaseAdmin
        .from("dms_field_group_departments")
        .insert(targetDeptIds.map((deptId) => ({ field_group_id: newGroupId, department_id: deptId })));
      if (mapErr) throw mapErr;
    }

    const fieldsToInsert = (srcFields || []).map((f: any) => ({
      field_group_id: newGroupId,
      field_key: f.field_key,
      field_label: f.field_label,
      data_type: f.data_type,
      is_required: Boolean(f.is_required),
      default_value: f.default_value ?? null,
      placeholder: f.placeholder ?? null,
      dropdown_options: f.dropdown_options ?? null,
      sort_order: Number(f.sort_order ?? 0),
      show_on_upload: f.show_on_upload !== false,
      show_in_list: Boolean(f.show_in_list),
      show_in_detail: f.show_in_detail !== false,
      show_in_search: f.show_in_search !== false,
      is_active: f.is_active !== false,
    }));

    if (fieldsToInsert.length > 0) {
      const { error: fldErr } = await supabaseAdmin.from("dms_field_definitions").insert(fieldsToInsert);
      if (fldErr) throw fldErr;
    }

    revalidatePath("/design");
    return { success: true, id: newGroupId, clonedFields: fieldsToInsert.length };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not clone index group.") };
  }
}

export async function deleteIndexGroupAction(
  groupId: string
): Promise<{ success: boolean; mode?: "deleted" | "deactivated"; error?: string }> {
  try {
    const { isSuperAdmin, canManage, userDepartmentId } = await resolveCallerContext();
    if (!canManage) {
      return { success: false, error: "You do not have permission to delete DMS index groups." };
    }
    if (!isUuid(groupId)) return { success: false, error: "Invalid index group ID." };

    const [{ data: existing }, { data: existingDepts }, { data: groupFields }] = await Promise.all([
      supabaseAdmin
        .from("dms_field_groups")
        .select("id, is_common")
        .eq("id", groupId)
        .is("deleted_at", null)
        .maybeSingle(),
      supabaseAdmin
        .from("dms_field_group_departments")
        .select("department_id")
        .eq("field_group_id", groupId),
      supabaseAdmin
        .from("dms_field_definitions")
        .select("id")
        .eq("field_group_id", groupId)
        .is("deleted_at", null),
    ]);
    if (!existing) return { success: false, error: "Index group not found." };
    assertGroupDepartmentScope(
      isSuperAdmin,
      userDepartmentId,
      Boolean(existing.is_common),
      (existingDepts || []).map((d: any) => String(d.department_id))
    );

    const fieldIds = (groupFields || []).map((f: any) => String(f.id));
    let hasValues = false;
    if (fieldIds.length > 0) {
      const { data: vals } = await supabaseAdmin
        .from("dms_field_values")
        .select("id")
        .in("field_definition_id", fieldIds)
        .limit(1);
      hasValues = (vals || []).length > 0;
    }

    const now = new Date().toISOString();
    if (hasValues) {
      const { error } = await supabaseAdmin
        .from("dms_field_groups")
        .update({ is_active: false, updated_at: now })
        .eq("id", groupId);
      if (error) throw error;
      revalidatePath("/design");
      return { success: true, mode: "deactivated" };
    }

    await supabaseAdmin
      .from("dms_field_definitions")
      .update({ deleted_at: now })
      .eq("field_group_id", groupId)
      .is("deleted_at", null);
    const { error } = await supabaseAdmin
      .from("dms_field_groups")
      .update({ deleted_at: now, is_active: false, updated_at: now })
      .eq("id", groupId);
    if (error) throw error;

    revalidatePath("/design");
    return { success: true, mode: "deleted" };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not delete index group.") };
  }
}

export async function saveIndexFieldAction(input: {
  id?: string | null;
  fieldGroupId: string;
  fieldLabel: string;
  fieldKey?: string;
  dataType: DmsIndexFieldDataType;
  isRequired?: boolean;
  defaultValue?: string;
  placeholder?: string;
  dropdownOptions?: string[];
  sortOrder?: number;
  showOnUpload?: boolean;
  showInList?: boolean;
  showInDetail?: boolean;
  showInSearch?: boolean;
  isActive?: boolean;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  try {
    const { isSuperAdmin, canManage, userDepartmentId } = await resolveCallerContext();
    if (!canManage) {
      return { success: false, error: "You do not have permission to manage index fields." };
    }
    if (!isUuid(input.fieldGroupId)) {
      return { success: false, error: "Invalid index group." };
    }
    const fieldLabel = (input.fieldLabel || "").trim();
    if (!fieldLabel) return { success: false, error: "Enter a field label." };

    const dataType = VALID_DATA_TYPES.has(input.dataType) ? input.dataType : "text";
    const dropdownOptions =
      dataType === "dropdown"
        ? Array.from(new Set((input.dropdownOptions || []).map((o) => o.trim()).filter(Boolean)))
        : [];
    if (dataType === "dropdown" && dropdownOptions.length === 0) {
      return { success: false, error: "Add at least one dropdown option." };
    }

    const [{ data: grp }, { data: grpDepts }] = await Promise.all([
      supabaseAdmin
        .from("dms_field_groups")
        .select("id, is_common")
        .eq("id", input.fieldGroupId)
        .is("deleted_at", null)
        .maybeSingle(),
      supabaseAdmin
        .from("dms_field_group_departments")
        .select("department_id")
        .eq("field_group_id", input.fieldGroupId),
    ]);
    if (!grp) return { success: false, error: "Index group not found." };
    assertGroupDepartmentScope(
      isSuperAdmin,
      userDepartmentId,
      Boolean(grp.is_common),
      (grpDepts || []).map((d: any) => String(d.department_id))
    );

    const fieldKey = (input.fieldKey || "").trim()
      ? slugifyFieldKey(input.fieldKey!)
      : slugifyFieldKey(fieldLabel);

    const payload = {
      field_group_id: input.fieldGroupId,
      field_key: fieldKey,
      field_label: fieldLabel,
      data_type: dataType,
      is_required: Boolean(input.isRequired),
      default_value: (input.defaultValue || "").trim() || null,
      placeholder: (input.placeholder || "").trim() || null,
      dropdown_options: dropdownOptions.length > 0 ? dropdownOptions : null,
      sort_order: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0,
      show_on_upload: input.showOnUpload !== false,
      show_in_list: Boolean(input.showInList),
      show_in_detail: input.showInDetail !== false,
      show_in_search: input.showInSearch !== false,
      is_active: input.isActive !== false,
    };

    let fieldId = input.id && isUuid(input.id) ? input.id : null;
    if (fieldId) {
      const { error } = await supabaseAdmin
        .from("dms_field_definitions")
        .update(payload)
        .eq("id", fieldId)
        .eq("field_group_id", input.fieldGroupId);
      if (error) throw error;
    } else {
      const { data: created, error } = await supabaseAdmin
        .from("dms_field_definitions")
        .insert(payload)
        .select("id")
        .single();
      if (error) throw error;
      fieldId = String(created.id);
    }

    revalidatePath("/design");
    return { success: true, id: fieldId };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not save index field.") };
  }
}

export async function deleteIndexFieldAction(
  fieldId: string
): Promise<{ success: boolean; mode?: "deleted" | "deactivated"; error?: string }> {
  try {
    const { isSuperAdmin, canManage, userDepartmentId } = await resolveCallerContext();
    if (!canManage) {
      return { success: false, error: "You do not have permission to delete index fields." };
    }
    if (!isUuid(fieldId)) return { success: false, error: "Invalid field ID." };

    const { data: fld } = await supabaseAdmin
      .from("dms_field_definitions")
      .select("id, field_group_id")
      .eq("id", fieldId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!fld) return { success: false, error: "Field not found." };

    const [{ data: grp }, { data: grpDepts }, { data: vals }] = await Promise.all([
      supabaseAdmin.from("dms_field_groups").select("id, is_common").eq("id", fld.field_group_id).maybeSingle(),
      supabaseAdmin.from("dms_field_group_departments").select("department_id").eq("field_group_id", fld.field_group_id),
      supabaseAdmin.from("dms_field_values").select("id").eq("field_definition_id", fieldId).limit(1),
    ]);

    assertGroupDepartmentScope(
      isSuperAdmin,
      userDepartmentId,
      Boolean(grp?.is_common),
      (grpDepts || []).map((d: any) => String(d.department_id))
    );

    if ((vals || []).length > 0) {
      const { error } = await supabaseAdmin
        .from("dms_field_definitions")
        .update({ is_active: false })
        .eq("id", fieldId);
      if (error) throw error;
      revalidatePath("/design");
      return { success: true, mode: "deactivated" };
    }

    const { error } = await supabaseAdmin
      .from("dms_field_definitions")
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq("id", fieldId);
    if (error) throw error;

    revalidatePath("/design");
    return { success: true, mode: "deleted" };
  } catch (err: any) {
    return { success: false, error: dmsError(err, "Could not delete index field.") };
  }
}

