"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { checkServerPermission } from "@/lib/permissions";
import { revalidatePath } from "next/cache";

/**
 * Enterprise Master Data Server Actions
 * Architecture: Scope-Driven, Relational, Real-time safe
 */

const CANONICAL_SCOPES = [
  {
    id: "e1f8e8e8-e1e1-4e1e-a1e1-e1e1e1e1e1e1",
    code: "INFRA",
    name: "IT Infrastructure",
    description: "Server issues, hardware faults, network connectivity, and assigned asset support.",
  },
  {
    id: "e2f8e8e8-e2e2-4e2e-a2e2-e2e2e2e2e2e2",
    code: "ERP",
    name: "ERP & Software Systems",
    description: "SAP, Salesforce, internal modules, bugs, and software requirement requests.",
  },
  {
    id: "e3f8e8e8-e3e3-4e3e-a3e3-e3e3e3e3e3e3",
    code: "OTHERS",
    name: "General Inquiries",
    description: "General support, access requests, and other non-technical operational help.",
  }
];

let cachedScopes: any[] | null = null;
let scopesCachedAt = 0;

export async function fetchScopes() {
  const now = Date.now();
  if (cachedScopes && now - scopesCachedAt < 300_000) {
    return cachedScopes;
  }

  try {
    const { supabaseAdmin } = await import("@/lib/supabase/service_role");
    const { data, error } = await supabaseAdmin
      .from("ticket_scopes")
      .select("*")
      .order("name");
    
    if (!error && data && data.length > 0) {
      const supported = data.filter((s: any) => ["INFRA", "ERP", "OTHERS"].includes(String(s?.code || "").toUpperCase()));
      const result = supported.length > 0 ? supported : CANONICAL_SCOPES;
      cachedScopes = result;
      scopesCachedAt = now;
      return result;
    }
  } catch (err) {
    console.error("[fetchScopes] error fetching ticket scopes, using canonical fallback:", err);
  }

  return cachedScopes || CANONICAL_SCOPES;
}

const mastersCacheByScope = new Map<string, { data: Record<string, any[]>; timestamp: number }>();

/**
 * Fetches all baseline masters mapped to a specific scope.
 * Target performance: <20ms (in-memory cached for 5 minutes)
 */
export async function fetchMastersByScope(scopeId: string) {
  if (!scopeId) return {};
  const { getCachedUser } = await import("@/lib/auth/cached-user");
  const { user: authUser } = await getCachedUser();
  if (!authUser) return {};

  const now = Date.now();
  const cached = mastersCacheByScope.get(scopeId);
  // Cache disabled: a master saved or edited must show immediately (the 5-minute cache hid new values).
  // The last good result is still used as a fallback if the mapping query fails.
  if (Boolean(cached) && false && now - (cached?.timestamp ?? 0) < 300_000) {
    return cached?.data;
  }
  
  const { supabaseAdmin } = await import("@/lib/supabase/service_role");
  
  // 1. Resolve architectural mapping for the scope
  const { data: mappings, error: mapError } = await supabaseAdmin
    .from("scope_master_mapping")
    .select("master_key")
    .eq("scope_id", scopeId);
  
  if (mapError) {
    console.error(`Error fetching mappings for scope ${scopeId}:`, mapError);
    return cached?.data || {};
  }
  
  const masterKeys = (mappings || []).map(m => m.master_key);
  
  // 2. Parallelized Execution of Scoped Master Queries using supabaseAdmin for high performance
  const masterData = await Promise.all(masterKeys.map(async (key) => {
    let tableName = "";
    switch (key) {
      case "issue_type": tableName = "issue_types"; break;
      case "issue_subtype": tableName = "issue_subtypes"; break;
      case "ticket_category": tableName = "ticket_categories"; break;
      case "ticket_subcategory": tableName = "ticket_subcategories"; break;
      case "workflow_state": tableName = "status_master"; break;
      case "master_priority": tableName = "priority_master"; break;
      case "asset": tableName = "assets"; break;
      case "software_system": tableName = "software_systems"; break;
      case "software_module": tableName = "software_modules"; break;
      case "software_submodule": tableName = "software_submodules"; break;
    }
    
    if (!tableName) return { key, data: [] };

    let query = supabaseAdmin.from(tableName).select("*");
    
    // Enforce STRICT scope isolation across all master tables
    query = query.eq("scope_id", scopeId);

    const { data, error } = await query
      .eq("is_active", true)
      .eq("is_deleted", false);
    
    if (error) {
      console.warn(`[Masters] Failed to fetch ${key}:`, error.message);
      return { key, data: [] };
    }
    
    // Polyfill renamed columns from Phase 4 Migration
    let finalData = data || [];
    if (tableName === "priority_master") {
      finalData = finalData.map(d => ({ 
        ...d, 
        name: d.priority_name || d.name, 
        code: d.priority_code || d.code,
        sla_target_minutes: d.max_sla_hours ? d.max_sla_hours * 60 : undefined
      }));
    }
    if (tableName === "status_master") {
      finalData = finalData.map(d => ({ ...d, name: d.status_name || d.name, code: d.status_code || d.code }));
    }
    
    return { key, data: finalData };
  }));

  const results: Record<string, any[]> = {};
  masterData.forEach(item => {
    if (item) results[item.key] = item.data;
  });

  // Include active departments and strictly TASK_WORKFLOW module-scoped users for origin pickers
  const [{ getModuleScopedUsers }] = await Promise.all([
    import("@/lib/permissions/module-users"),
  ]);
  const [deptsRes, scopedUsers] = await Promise.all([
    supabaseAdmin.from("departments").select("id, name").eq("is_deleted", false).order("name"),
    getModuleScopedUsers("TASK_WORKFLOW"),
  ]);
  results.departments = deptsRes.data || [];
  results.users = (scopedUsers || []).map((u) => ({
    id: u.id,
    full_name: u.full_name,
    department_id: u.department_id,
  }));

  mastersCacheByScope.set(scopeId, { data: results, timestamp: now });
  return results;
}

/**
 * Real-time Dependency Filtering (Cascading Masters)
 */
export async function fetchDependentMasters(masterKey: string, parentId: string) {
  if (!parentId) return [];
  
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  let query: any = null;
  
  switch (masterKey) {
    case "issue_subtype":
      query = supabase.from("issue_subtypes").select("*").eq("issue_type_id", parentId);
      break;
    case "ticket_subcategory":
      query = supabase.from("ticket_subcategories").select("*").eq("category_id", parentId);
      break;
    case "software_module":
      query = supabase.from("software_modules").select("*").eq("system_id", parentId);
      break;
    case "software_submodule":
      query = supabase.from("software_submodules").select("*").eq("module_id", parentId);
      break;
    default:
      return [];
  }
  
  const { data, error } = await query
    .eq("is_active", true)
    .eq("is_deleted", false);
    
  if (error) {
    console.error(`Error fetching dependent master ${masterKey}:`, error);
    return [];
  }
  return data || [];
}

const ALLOWED_MASTER_TABLES = new Set([
  "issue_types",
  "issue_subtypes",
  "ticket_categories",
  "ticket_subcategories",
  "assets",
  "asset_master",
  "software_systems",
  "system_modules",
  "system_submodules",
  "software_modules",
  "software_submodules",
  "company_master",
  "vendors",
  "vendor_master",
  "fleet_insurance_vendors",
  "departments",
  "designations",
  "status_master",
  "priority_master",
  "sla_holidays",
  "ticket_scopes",
  "master_cities",
  "master_industry_types",
  "master_vendor_types",
]);

const TABLES_WITHOUT_SCOPE_ID = new Set([
  "company_master",
  "vendor_master",
  "vendors",
  "fleet_insurance_vendors",
  "master_cities",
  "master_industry_types",
  "master_vendor_types",
]);

function sanitizeMasterPayload(tableName: string, rawPayload: any, isCreate: boolean): Record<string, any> {
  const payload = rawPayload && typeof rawPayload === "object" ? { ...rawPayload } : {};
  if (TABLES_WITHOUT_SCOPE_ID.has(tableName)) {
    delete payload.scope_id;
  }
  if (tableName === "company_master" && isCreate && !String(payload.company_code || "").trim()) {
    const prefix = String(payload.company_name || "COMP")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 4) || "COMP";
    payload.company_code = `CO-${prefix}-${Date.now().toString().slice(-4)}`;
  }
  return payload;
}

const MASTER_UNIQUENESS_SPEC: Record<string, {
  codeField?: string;
  nameField?: string;
  parentKey?: string;
  hasScope?: boolean;
  scopeTypeField?: string;
  hasSoftDelete?: boolean;
}> = {
  issue_types: { codeField: "code", nameField: "name", hasScope: true, hasSoftDelete: true },
  issue_subtypes: { codeField: "code", nameField: "name", parentKey: "issue_type_id", hasScope: true, hasSoftDelete: true },
  ticket_categories: { codeField: "code", nameField: "name", hasScope: true, hasSoftDelete: true },
  ticket_subcategories: { codeField: "code", nameField: "name", parentKey: "category_id", hasScope: true, hasSoftDelete: true },
  assets: { codeField: "code", nameField: "name", hasScope: true, hasSoftDelete: true },
  software_systems: { codeField: "code", nameField: "name", hasScope: true, hasSoftDelete: true },
  software_modules: { codeField: "code", nameField: "name", parentKey: "system_id", hasScope: true, hasSoftDelete: true },
  software_submodules: { codeField: "code", nameField: "name", parentKey: "module_id", hasScope: true, hasSoftDelete: true },
  departments: { codeField: "code", nameField: "name", hasScope: true, hasSoftDelete: true },
  designations: { codeField: "code", nameField: "name", parentKey: "department_id", hasScope: true, hasSoftDelete: true },
  status_master: { codeField: "status_code", nameField: "status_name", hasScope: true, scopeTypeField: "scope_type", hasSoftDelete: true },
  priority_master: { codeField: "priority_code", nameField: "priority_name", hasScope: true, scopeTypeField: "scope_type", hasSoftDelete: true },
  company_master: { codeField: "company_code", nameField: "company_name", hasScope: false, hasSoftDelete: true },
  fleet_insurance_vendors: { codeField: "code", nameField: "name", hasScope: false, hasSoftDelete: true },
  vendor_master: { nameField: "name", hasScope: false, hasSoftDelete: false },
};

/** Validates uniqueness strictly within the same (scope_id, parentKey) for active rows; allows identical values in other scopes/parents. */
async function assertNoDuplicateMasterRecord(
  supabaseAdmin: any,
  tableName: string,
  payload: Record<string, any>,
  excludeId?: string
): Promise<string | null> {
  const spec = MASTER_UNIQUENESS_SPEC[tableName];
  if (!spec) return null;

  const incomingCode = spec.codeField && payload[spec.codeField] !== undefined
    ? String(payload[spec.codeField] || "").trim().toUpperCase()
    : "";
  const incomingName = spec.nameField && payload[spec.nameField] !== undefined
    ? String(payload[spec.nameField] || "").trim().toLowerCase()
    : "";
  if (!incomingCode && !incomingName) return null;

  let existingRecord: Record<string, any> | null = null;
  if (excludeId) {
    const { data } = await supabaseAdmin.from(tableName).select("*").eq("id", excludeId).maybeSingle();
    existingRecord = data || null;
  }

  const effectiveScope = spec.hasScope
    ? (payload.scope_id !== undefined ? payload.scope_id : existingRecord?.scope_id ?? null)
    : null;
  const effectiveScopeType = spec.scopeTypeField
    ? (payload[spec.scopeTypeField] !== undefined
        ? payload[spec.scopeTypeField]
        : existingRecord?.[spec.scopeTypeField] ?? null)
    : undefined;
  const effectiveParent = spec.parentKey
    ? (payload[spec.parentKey] !== undefined ? payload[spec.parentKey] : existingRecord?.[spec.parentKey] ?? null)
    : null;

  const selectCols = Array.from(new Set(["id", spec.codeField, spec.nameField].filter(Boolean))).join(", ");
  let q = supabaseAdmin.from(tableName).select(selectCols);
  if (spec.hasSoftDelete) {
    q = q.eq("is_deleted", false);
  }
  if (spec.hasScope) {
    q = effectiveScope !== null && effectiveScope !== undefined && effectiveScope !== ""
      ? q.eq("scope_id", effectiveScope)
      : q.is("scope_id", null);
  }
  if (spec.scopeTypeField && effectiveScopeType !== undefined) {
    q = effectiveScopeType !== null && effectiveScopeType !== ""
      ? q.eq(spec.scopeTypeField, effectiveScopeType)
      : q.is(spec.scopeTypeField, null);
  }
  if (spec.parentKey) {
    q = effectiveParent !== null && effectiveParent !== undefined && effectiveParent !== ""
      ? q.eq(spec.parentKey, effectiveParent)
      : q.is(spec.parentKey, null);
  }

  const { data: rows } = await q;
  for (const row of rows || []) {
    if (excludeId && row.id === excludeId) continue;
    if (incomingCode && spec.codeField && String(row[spec.codeField] || "").trim().toUpperCase() === incomingCode) {
      return `A record with code "${incomingCode}" already exists in this scope.`;
    }
    if (incomingName && spec.nameField && String(row[spec.nameField] || "").trim().toLowerCase() === incomingName) {
      return `A record with name "${String(payload[spec.nameField]).trim()}" already exists in this scope.`;
    }
  }
  return null;
}

/**
 * Generic Master Action
 */
export async function saveMasterEntity(tableName: string, payload: any, editId?: string) {
  if (!ALLOWED_MASTER_TABLES.has(tableName)) {
    return { success: false, error: `Invalid or protected master table '${tableName}'.` };
  }
  const isAuthorized = await checkServerPermission("SUPER_ADMIN") || 
                       await checkServerPermission("MASTERS_MANAGE") || 
                       await checkServerPermission("SYSTEM_MASTERS_MANAGE") ||
                       (editId ? (await checkServerPermission("MASTERS_UPDATE") || await checkServerPermission("MASTERS_EDIT")) : await checkServerPermission("MASTERS_CREATE"));
  if (!isAuthorized) return { success: false, error: "Unauthorized." };

  const { supabaseAdmin } = await import("@/lib/supabase/service_role");
  const cleanPayload = sanitizeMasterPayload(tableName, payload, !editId);
  const dupError = await assertNoDuplicateMasterRecord(supabaseAdmin, tableName, cleanPayload, editId);
  if (dupError) return { success: false, error: dupError };

  let res;
  if (editId) {
    res = await supabaseAdmin.from(tableName).update(cleanPayload).eq("id", editId).select().maybeSingle();
  } else {
    res = await supabaseAdmin.from(tableName).insert([cleanPayload]).select().single();
  }

  if (res.error) return { success: false, error: res.error.message };
  revalidatePath("/masters");
  return { success: true, data: res.data };
}

export async function deleteMasterEntity(tableName: string, id: string, hardDelete = false) {
  if (!ALLOWED_MASTER_TABLES.has(tableName)) {
    return { success: false, error: `Invalid or protected master table '${tableName}'.` };
  }
  const isAuthorized = await checkServerPermission("SUPER_ADMIN") || 
                       await checkServerPermission("MASTERS_MANAGE") || 
                       await checkServerPermission("SYSTEM_MASTERS_MANAGE") ||
                       await checkServerPermission("MASTERS_DELETE");
  if (!isAuthorized) return { success: false, error: "Unauthorized." };

  const { supabaseAdmin } = await import("@/lib/supabase/service_role");

  let res;
  if (hardDelete) {
    res = await supabaseAdmin.from(tableName).delete().eq("id", id);
  } else {
    res = await supabaseAdmin.from(tableName).update({ is_deleted: true }).eq("id", id);
  }

  if (res.error) return { success: false, error: res.error.message };
  revalidatePath("/masters");
  return { success: true };
}

/**
 * Handles Dynamic Masters (with audit & notifications)
 */
export async function executeMasterMutation(table: string, payload: any, action: "CREATE" | "UPDATE" | "ACTIVATE" | "DEACTIVATE" | "DELETE", editId?: string, originalRecord?: any) {
  if (!ALLOWED_MASTER_TABLES.has(table)) {
    return { success: false, error: `Invalid or protected master table '${table}'.` };
  }
  const isAuthorized = await checkServerPermission("SUPER_ADMIN") || 
                       await checkServerPermission("MASTERS_MANAGE") || 
                       await checkServerPermission("SYSTEM_MASTERS_MANAGE") ||
                       (action === "CREATE" ? await checkServerPermission("MASTERS_CREATE") : 
                        action === "DELETE" ? await checkServerPermission("MASTERS_DELETE") : 
                        (await checkServerPermission("MASTERS_UPDATE") || await checkServerPermission("MASTERS_EDIT")));
  if (!isAuthorized) return { success: false, error: "Unauthorized." };

  const cookieStore = await cookies();
  const supabaseUser = createClient(cookieStore);
  const { data: { user: actor } } = await supabaseUser.auth.getUser().catch(() => ({ data: { user: null } }));
  const { supabaseAdmin } = await import("@/lib/supabase/service_role");
  const cleanPayload = sanitizeMasterPayload(table, payload, action === "CREATE");
  
  let recordId = editId;
  
  try {
    // 1. Core Mutation
    if (action === "CREATE" || action === "UPDATE") {
      const dupError = await assertNoDuplicateMasterRecord(supabaseAdmin, table, cleanPayload, action === "UPDATE" ? editId : undefined);
      if (dupError) return { success: false, error: dupError };
    }
    if (action === "CREATE") {
      const { data, error } = await supabaseAdmin.from(table).insert([cleanPayload]).select().single();
      if (error) throw error;
      recordId = data?.id;
    } else if (action === "DELETE") {
      const { data, error } = await supabaseAdmin.from(table).delete().eq('id', editId!).select();
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Deletion failed. It may have already been deleted, or you don't have permission.");
    } else {
      let updateRes = await supabaseAdmin.from(table).update({ ...cleanPayload, updated_at: new Date().toISOString() }).eq('id', editId!);
      if (updateRes.error && updateRes.error.message?.includes('updated_at')) {
        updateRes = await supabaseAdmin.from(table).update(cleanPayload).eq('id', editId!);
      }
      if (updateRes.error) throw updateRes.error;
    }

    // 2. Audit Log & Notification (non-blocking ancillary logging)
    try {
      const auditPayload: any = {
        master_table: table,
        record_id: recordId || editId || "00000000-0000-0000-0000-000000000000",
        operation: action,
        actor_id: actor?.id || null,
      };
      if (action === "CREATE" || action === "UPDATE") auditPayload.after_values = cleanPayload;
      if (action === "DELETE") auditPayload.before_values = originalRecord;
      if (action === "ACTIVATE" || action === "DEACTIVATE") {
        auditPayload.before_values = { is_active: action === "DEACTIVATE" };
        auditPayload.after_values = { is_active: action === "ACTIVATE" };
      }
      await supabaseAdmin.from("master_audit_logs").insert([auditPayload]);

      if (action !== "DELETE") {
        const actionType = action === "CREATE" ? "create" : "update";
        let msg = `Master record status modified to '${action === "ACTIVATE" ? "ACTIVE" : "DISABLED"}' on relation '${table}'.`;
        if (action === "CREATE" || action === "UPDATE") {
          msg = `Master record '${cleanPayload.code || cleanPayload.status_code || cleanPayload.priority_code || cleanPayload.name}' ${action.toLowerCase()}d in relation '${table}'.`;
        }
        
        await supabaseAdmin.from("notification_queue").insert([{
          entity_type: table,
          entity_id: cleanPayload?.code || cleanPayload?.name || recordId || editId || "00000000-0000-0000-0000-000000000000",
          module: "masters",
          action_type: actionType,
          actor: "System Administrator",
          target_user_id: "GLOBAL_OPS",
          payload: { message: msg, values: cleanPayload },
          redirect_url: `/masters?scope=OTHER`,
          priority_level: "MEDIUM",
          is_read: false
        }]);
      }
    } catch (ancillaryErr) {
      console.warn("[executeMasterMutation] Ancillary log skipped:", ancillaryErr);
    }

    mastersCacheByScope.clear();
    revalidatePath("/masters");
    revalidatePath("/workspaces/tasks");
    revalidatePath("/workspaces");
    revalidatePath("/tasks");
    return { success: true, data: { id: recordId } };
  } catch (err: any) {
    return { success: false, error: err.message || JSON.stringify(err) };
  }
}

export async function fetchBusinessValues() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data, error } = await supabase
    .from('business_values')
    .select('*')
    .eq('is_deleted', false)
    .order('name');
  if (error) {
    console.error('Error fetching business values:', error);
    return [];
  }
  return data;
}

export async function createBusinessValue(name: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { data, error } = await supabase
    .from('business_values')
    .insert([{ name }])
    .select()
    .single();
    
  if (error) {
    console.error('Error creating business value:', error);
    throw new Error(error.message);
  }
  return data;
}

export async function createIssueType(name: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { data, error } = await supabase
    .from('issue_types')
    .insert([{ name, code: name.toUpperCase().replace(/[^A-Z0-9]/g, '_').substring(0, 30) }])
    .select()
    .single();
    
  if (error) {
    console.error('Error creating issue type:', error);
    throw new Error(error.message);
  }
  return data;
}

/**
 * Bulk Import Master Records from Spreadsheet (.xlsx / .csv)
 * Handles auto-mapping, parent resolution, and duplicate strategies
 */
export async function bulkImportMasterRecords(
  table: string,
  records: Array<{
    code?: string;
    name?: string;
    description?: string;
    parent_id?: string;
    parent_code?: string;
    parent_name?: string;
    asset_tag?: string;
    status_color?: string;
    priority_color?: string;
    sla_minutes?: number;
    scope_id?: string | null;
    [key: string]: any;
  }>,
  duplicateStrategy: "SKIP" | "OVERWRITE" = "SKIP",
  scopeId?: string | null,
  parentKey?: string | null,
  parentTable?: string | null
): Promise<{ success: boolean; added: number; updated: number; skipped: number; error?: string }> {
  try {
    const isAuthorized = await checkServerPermission("SUPER_ADMIN") || 
                         await checkServerPermission("MASTERS_MANAGE") || 
                         await checkServerPermission("SYSTEM_MASTERS_MANAGE") ||
                         await checkServerPermission("MASTERS_CREATE");
    if (!isAuthorized) {
      return { success: false, added: 0, updated: 0, skipped: 0, error: "Unauthorized. Missing master administration privileges." };
    }

    if (!records || records.length === 0) {
      return { success: false, added: 0, updated: 0, skipped: 0, error: "No records to import." };
    }

    const { supabaseAdmin: supabase } = await import("@/lib/supabase/service_role");

    // 1. Fetch existing records for duplicate resolution
    let existingQuery = supabase.from(table).select("*");
    if (scopeId && !TABLES_WITHOUT_SCOPE_ID.has(table)) {
      existingQuery = existingQuery.eq("scope_id", scopeId);
    }
    const { data: existingData, error: fetchErr } = await existingQuery;
    if (fetchErr) {
      console.warn(`[BulkImport] Could not fetch existing records for ${table}:`, fetchErr.message);
    }
    const existingList = (existingData || []).filter((r: any) => r.is_deleted !== true);

    // 2. Fetch parent records map if parent lookup is needed
    let parentMap: Map<string, string> = new Map();
    if (parentKey && parentTable) {
      try {
        const { data: pData } = await supabase.from(parentTable).select("id, code, name").eq("is_deleted", false);
        if (pData) {
          pData.forEach((p: any) => {
            if (p.id) parentMap.set(String(p.id).toLowerCase(), p.id);
            if (p.code) parentMap.set(String(p.code).toLowerCase(), p.id);
            if (p.name) parentMap.set(String(p.name).toLowerCase(), p.id);
          });
        }
      } catch (err) {
        console.warn(`[BulkImport] Parent lookup failed for ${parentTable}:`, err);
      }
    }

    let added = 0;
    let updated = 0;
    let skipped = 0;

    for (const raw of records) {
      const cleanCode = (raw.code || "").trim().toUpperCase();
      const cleanName = (raw.name || "").trim();
      if (!cleanCode && !cleanName) {
        skipped++;
        continue;
      }

      // Resolve parent key BEFORE duplicate check so identical codes in different parents are preserved
      let resolvedParentId = raw.parent_id || null;
      if (!resolvedParentId && (raw.parent_code || raw.parent_name) && parentMap.size > 0) {
        resolvedParentId = parentMap.get((raw.parent_code || raw.parent_name || "").trim().toLowerCase()) || null;
      }

      // Check existing duplicate by code or name within the same scope & parent
      const targetScopeId = !TABLES_WITHOUT_SCOPE_ID.has(table) ? (scopeId || raw.scope_id || null) : null;
      const existing = existingList.find((ex: any) => {
        if (!TABLES_WITHOUT_SCOPE_ID.has(table) && (ex.scope_id ?? null) !== (targetScopeId ?? null)) return false;
        if (parentKey && (ex[parentKey] ?? null) !== (resolvedParentId ?? null)) return false;
        const exCode = (ex.code || ex.status_code || ex.priority_code || ex.company_code || "").trim().toUpperCase();
        const exName = (ex.name || ex.status_name || ex.priority_name || ex.company_name || "").trim().toLowerCase();
        if (cleanCode && exCode && exCode === cleanCode) return true;
        if (cleanName && exName && exName === cleanName.toLowerCase()) return true;
        return false;
      });

      const payload: Record<string, any> = {
        description: raw.description ? String(raw.description).trim() : null,
        is_active: raw.is_active !== undefined ? Boolean(raw.is_active) : true,
      };
      if (!TABLES_WITHOUT_SCOPE_ID.has(table)) {
        payload.scope_id = scopeId || raw.scope_id || null;
      }

      if (table === "status_master") {
        payload.status_code = cleanCode || cleanName.slice(0, 4).toUpperCase();
        payload.status_name = cleanName || cleanCode;
        payload.status_color = raw.status_color || raw.color || "#808080";
        if (scopeId === "e1f8e8e8-e1e1-4e1e-a1e1-e1e1e1e1e1e1") {
          payload.module = "infra"; payload.scope_type = "INFRA";
        } else if (scopeId === "e2f8e8e8-e2e2-4e2e-a2e2-e2e2e2e2e2e2") {
          payload.module = "erp"; payload.scope_type = "ERP";
        } else if (scopeId === "e3f8e8e8-e3e3-4e3e-a3e3-e3e3e3e3e3e3") {
          payload.module = "workspaces"; payload.scope_type = "TASK";
        } else {
          payload.module = "requirements"; payload.scope_type = "REQUIREMENT";
        }
      } else if (table === "priority_master") {
        payload.priority_code = cleanCode || cleanName.slice(0, 4).toUpperCase();
        payload.priority_name = cleanName || cleanCode;
        payload.priority_color = raw.priority_color || raw.color || "#808080";
        const standardMinutes = Number(raw.sla_minutes) || 120;
        payload.max_sla_hours = Math.ceil(standardMinutes / 60);
        payload.warning_sla_hours = Math.max(1, Math.floor(standardMinutes / 60));
        payload.min_sla_hours = Math.max(1, Math.floor(standardMinutes * 0.5 / 60));
      } else if (table === "assets") {
        payload.code = cleanCode;
        payload.name = cleanName;
        payload.asset_tag = (raw.asset_tag || cleanCode).trim().toUpperCase();
        payload.status = raw.status || "OPERATIONAL";
        if (resolvedParentId) payload.department_id = resolvedParentId;
      } else if (table === "company_master") {
        payload.company_code = cleanCode || `CO-${Date.now().toString().slice(-6)}`;
        payload.company_name = cleanName;
        payload.industry = raw.industry || raw.short_name || null;
        payload.contact_person = raw.contact_person || null;
        payload.email = raw.email || null;
        payload.phone = raw.phone || null;
        payload.status = raw.status || "ACTIVE";
      } else if (table === "fleet_insurance_vendors") {
        payload.name = cleanName || cleanCode;
        payload.code = cleanCode || (cleanName ? cleanName.toUpperCase().replace(/[^A-Z0-9]/g, "_").slice(0, 30) : `VEND_${Date.now().toString().slice(-4)}`);
        payload.contact_person = raw.contact_person || raw.contact_name || null;
        payload.contact_phone = raw.contact_phone || raw.phone || null;
        payload.contact_email = raw.contact_email || raw.email || null;
        payload.toll_free_number = raw.toll_free_number || raw.support_toll_free || null;
        payload.website = raw.website || null;
        payload.claim_portal_url = raw.claim_portal_url || null;
        payload.address = raw.address || raw.description || null;
        payload.is_active = raw.is_active !== undefined ? raw.is_active : true;
        payload.is_deleted = false;
      } else if (table === "vendor_master") {
        delete payload.description;
        delete payload.is_active;
        payload.name = cleanName || cleanCode;
        payload.website = raw.website || null;
        payload.contact_name = raw.contact_name || raw.contact_person || null;
        payload.contact_email = raw.contact_email || raw.email || null;
        payload.phone = raw.phone || null;
        payload.address_line1 = raw.address_line1 || raw.address || null;
        payload.city = raw.city || null;
        payload.state = raw.state || null;
        payload.pincode = raw.pincode || null;
        payload.tax_gstin = raw.tax_gstin || raw.gstin || null;
        payload.tax_pan = raw.tax_pan || raw.pan || null;
      } else {
        payload.code = cleanCode;
        payload.name = cleanName;
        if (parentKey && resolvedParentId) {
          payload[parentKey] = resolvedParentId;
        }
      }

      if (existing) {
        if (duplicateStrategy === "OVERWRITE") {
          const { error: updErr } = await supabase.from(table).update({ ...payload, updated_at: new Date().toISOString() }).eq("id", existing.id);
          if (!updErr) {
            updated++;
          } else {
            console.error(`[BulkImport] Update error on ${table}:`, updErr);
            skipped++;
          }
        } else {
          skipped++;
        }
      } else {
        const { error: insErr } = await supabase.from(table).insert([payload]);
        if (!insErr) {
          added++;
        } else {
          console.error(`[BulkImport] Insert error on ${table}:`, insErr);
          skipped++;
        }
      }
    }

    // 3. Audit Log
    try {
      await supabase.from("master_audit_logs").insert([{
        master_table: table,
        record_id: "00000000-0000-0000-0000-000000000000",
        operation: "BULK_IMPORT",
        after_values: { added, updated, skipped, totalRows: records.length, duplicateStrategy }
      }]);
    } catch (auditErr) {
      console.warn("[BulkImport] Audit log non-blocking error:", auditErr);
    }

    return { success: true, added, updated, skipped };
  } catch (err: any) {
    console.error(`[BulkImport] Fatal error on ${table}:`, err);
    return { success: false, added: 0, updated: 0, skipped: 0, error: err.message || "Failed to process bulk import." };
  }
}

