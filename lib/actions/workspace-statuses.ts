"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { hasPermission } from "@/lib/permissions";
import {
  flagsForStatusCategory,
  inferStatusCategory,
  type CustomStatusItemInput,
  type StatusTemplateRecord,
} from "@/lib/tasks/status-category-meta";
import { resolveTaskStatusesForWorkspace } from "@/lib/tasks/workspace-statuses";

async function canManageWorkspaceStatuses(userId: string, workspaceId?: string): Promise<boolean> {
  if (
    (await hasPermission(userId, "SUPER_ADMIN")) ||
    (await hasPermission(userId, "WORKSPACES_MANAGE")) ||
    (await hasPermission(userId, "WORKSPACES_UPDATE")) ||
    (await hasPermission(userId, "SYSTEM_MASTERS_VIEW"))
  ) {
    return true;
  }
  if (!workspaceId) return false;

  const [{ data: wsRow }, { data: memberRow }] = await Promise.all([
    supabaseAdmin
      .from("workspaces")
      .select("workspace_owner_id")
      .eq("id", workspaceId)
      .maybeSingle(),
    supabaseAdmin
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (wsRow?.workspace_owner_id === userId) return true;
  const roleUpper = String(memberRow?.role || "").toUpperCase();
  return roleUpper === "OWNER" || roleUpper === "ADMIN" || roleUpper === "LEAD";
}

/** Loads status configuration (inherit vs custom) + reusable templates for a workspace/sub-workspace. */
export async function getWorkspaceStatusConfigAction(workspaceId: string): Promise<{
  ok: boolean;
  error?: string;
  workspaceName?: string;
  isSubWorkspace?: boolean;
  parentWorkspaceName?: string | null;
  mode?: "inherit" | "custom";
  inheritSourceLabel?: string;
  statuses?: CustomStatusItemInput[];
  inheritedStatuses?: CustomStatusItemInput[];
  templates?: StatusTemplateRecord[];
}> {
  const cookieStore = await cookies();
  const {
    data: { user },
  } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  const { data: ws, error: wsErr } = await supabaseAdmin
    .from("workspaces")
    .select("id, workspace_name, parent_workspace_id")
    .eq("id", workspaceId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (wsErr || !ws) return { ok: false, error: "Workspace not found" };

  const [parentRes, ownCustomRes, inheritedResolved, tplRes] = await Promise.all([
    ws.parent_workspace_id
      ? supabaseAdmin
          .from("workspaces")
          .select("id, workspace_name")
          .eq("id", ws.parent_workspace_id)
          .maybeSingle()
      : Promise.resolve({ data: null as any }),
    supabaseAdmin
      .from("status_master")
      .select("id, status_name, status_code, status_color, status_category, status_order, is_closed, is_terminal, is_default")
      .eq("scope_type", "TASK")
      .eq("scope_id", workspaceId)
      .eq("is_active", true)
      .eq("is_deleted", false)
      .order("status_order", { ascending: true }),
    resolveTaskStatusesForWorkspace(ws.parent_workspace_id || null),
    supabaseAdmin
      .from("task_status_templates")
      .select("id, name, description, statuses, is_system")
      .eq("is_active", true)
      .eq("is_deleted", false)
      .order("is_system", { ascending: false })
      .order("name", { ascending: true }),
  ]);

  const ownRows = ownCustomRes.data || [];
  const mode: "inherit" | "custom" = ownRows.length > 0 ? "custom" : "inherit";

  const inheritedList: CustomStatusItemInput[] = inheritedResolved.statuses.map((s) => ({
    id: s.id,
    name: String(s.name || s.code).toUpperCase(),
    color: s.color || "#64748b",
    category: s.status_category,
  }));

  const currentList: CustomStatusItemInput[] =
    mode === "custom"
      ? ownRows.map((r: any) => ({
          id: r.id,
          name: String(r.status_name || r.status_code).toUpperCase(),
          color: r.status_color || "#64748b",
          category: inferStatusCategory(r),
        }))
      : inheritedList;

  const inheritSourceLabel = inheritedResolved.sourceWorkspaceName
    ? `Inherit from ${inheritedResolved.sourceWorkspaceName}`
    : ws.parent_workspace_id && parentRes.data?.workspace_name
      ? `Inherit from ${parentRes.data.workspace_name} (Global)`
      : "Inherit global defaults";

  return {
    ok: true,
    workspaceName: ws.workspace_name,
    isSubWorkspace: Boolean(ws.parent_workspace_id),
    parentWorkspaceName: parentRes.data?.workspace_name || null,
    mode,
    inheritSourceLabel,
    statuses: currentList,
    inheritedStatuses: inheritedList,
    templates: (tplRes.data || []).map((t: any) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      is_system: Boolean(t.is_system),
      statuses: Array.isArray(t.statuses) ? t.statuses : [],
    })),
  };
}

async function remapOrphanedTaskStatuses(
  removedIds: string[],
  replacementCandidates: Array<{ id: string; code: string; category: string }>
) {
  if (removedIds.length === 0 || replacementCandidates.length === 0) return;

  const { data: affectedTasks } = await supabaseAdmin
    .from("tasks")
    .select("id, status_id")
    .in("status_id", removedIds)
    .eq("is_deleted", false);

  if (!affectedTasks || affectedTasks.length === 0) return;

  const { data: oldStatusRows } = await supabaseAdmin
    .from("status_master")
    .select("id, status_code, status_name, status_category, is_closed, is_terminal, is_default")
    .in("id", removedIds);

  const oldMap = new Map((oldStatusRows || []).map((s: any) => [s.id, s]));
  const fallbackDefault =
    replacementCandidates.find((r) => r.category === "not_started") ||
    replacementCandidates.find((r) => r.category === "active") ||
    replacementCandidates[0];

  const byTargetStatus = new Map<string, string[]>();
  for (const t of affectedTasks as any[]) {
    const oldMeta = oldMap.get(t.status_id);
    const oldCode = String(oldMeta?.status_code || oldMeta?.status_name || "").toUpperCase();
    const oldCat = oldMeta ? inferStatusCategory(oldMeta) : "not_started";
    const match =
      replacementCandidates.find((r) => r.code.toUpperCase() === oldCode) ||
      replacementCandidates.find((r) => r.category === oldCat) ||
      fallbackDefault;
    const list = byTargetStatus.get(match.id) || [];
    list.push(t.id);
    byTargetStatus.set(match.id, list);
  }

  const nowIso = new Date().toISOString();
  await Promise.all(
    Array.from(byTargetStatus.entries()).map(([newStatusId, taskIds]) =>
      supabaseAdmin
        .from("tasks")
        .update({ status_id: newStatusId, updated_at: nowIso })
        .in("id", taskIds)
    )
  );
}

/** Saves Inherit vs Custom statuses for a Workspace or Sub-workspace safely without orphaning existing tasks. */
export async function saveWorkspaceCustomStatusesAction(input: {
  workspaceId: string;
  mode: "inherit" | "custom";
  statuses?: CustomStatusItemInput[];
}): Promise<{ ok: boolean; error?: string }> {
  const cookieStore = await cookies();
  const {
    data: { user },
  } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  if (!(await canManageWorkspaceStatuses(user.id, input.workspaceId))) {
    return { ok: false, error: "You do not have permission to edit statuses for this workspace." };
  }

  const { data: ws } = await supabaseAdmin
    .from("workspaces")
    .select("id, parent_workspace_id")
    .eq("id", input.workspaceId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (!ws) return { ok: false, error: "Workspace not found." };

  const { data: existingCustom } = await supabaseAdmin
    .from("status_master")
    .select("id")
    .eq("scope_type", "TASK")
    .eq("scope_id", input.workspaceId)
    .eq("is_deleted", false);

  const existingIds = (existingCustom || []).map((r: any) => r.id);
  const nowIso = new Date().toISOString();

  if (input.mode === "inherit") {
    if (existingIds.length > 0) {
      const inherited = await resolveTaskStatusesForWorkspace(ws.parent_workspace_id || null);
      await remapOrphanedTaskStatuses(
        existingIds,
        inherited.statuses.map((s) => ({ id: s.id, code: s.code, category: s.status_category }))
      );
      const { error: delErr } = await supabaseAdmin
        .from("status_master")
        .update({ is_deleted: true, is_active: false, updated_at: nowIso })
        .in("id", existingIds);
      if (delErr) return { ok: false, error: delErr.message };
    }

    revalidatePath("/workspaces");
    revalidatePath("/workspaces/tasks");
    revalidatePath("/masters");
    return { ok: true };
  }

  const cleaned = (input.statuses || [])
    .map((s) => ({
      id: s.id,
      name: String(s.name || "").trim().toUpperCase(),
      color: s.color || "#64748b",
      category: s.category,
      is_reopen: Boolean(s.is_reopen),
    }))
    .filter((s) => s.name.length > 0);

  if (cleaned.length === 0) {
    return { ok: false, error: "Please define at least one status." };
  }
  const hasOpen = cleaned.some((s) => s.category === "not_started" || s.category === "active");
  if (!hasOpen) {
    return { ok: false, error: "At least one Not started or Active status is required." };
  }

  const existingIdSet = new Set(existingIds);
  const keptIds: string[] = [];
  const savedCandidates: Array<{ id: string; code: string; category: string }> = [];

  let firstDefaultAssigned = false;
  const firstOpenIdx = cleaned.findIndex((s) => s.category === "not_started");
  const fallbackOpenIdx = firstOpenIdx >= 0 ? firstOpenIdx : cleaned.findIndex((s) => s.category === "active");

  for (let idx = 0; idx < cleaned.length; idx++) {
    const item = cleaned[idx];
    const isDefault = !firstDefaultAssigned && idx === fallbackOpenIdx;
    if (isDefault) firstDefaultAssigned = true;

    const flags = flagsForStatusCategory(item.category, isDefault, Boolean(item.is_reopen));
    const baseRow = {
      status_name: item.name,
      status_code: item.name,
      status_color: item.color,
      status_category: item.category,
      status_order: idx + 1,
      module: "workspaces",
      scope_type: "TASK",
      scope_id: input.workspaceId,
      is_active: true,
      is_deleted: false,
      is_default: isDefault,
      is_closed: flags.is_closed,
      is_terminal: flags.is_terminal,
      is_reopen: flags.is_reopen,
      updated_at: nowIso,
    };

    if (item.id && existingIdSet.has(item.id)) {
      const { error: updErr } = await supabaseAdmin
        .from("status_master")
        .update(baseRow)
        .eq("id", item.id);
      if (updErr) return { ok: false, error: updErr.message };
      keptIds.push(item.id);
      savedCandidates.push({ id: item.id, code: item.name, category: item.category });
    } else {
      const { data: inserted, error: insErr } = await supabaseAdmin
        .from("status_master")
        .insert(baseRow)
        .select("id")
        .single();
      if (insErr || !inserted) return { ok: false, error: insErr?.message || "Failed to create custom status." };
      keptIds.push(inserted.id);
      savedCandidates.push({ id: inserted.id, code: item.name, category: item.category });
    }
  }

  const keptSet = new Set(keptIds);
  const removedIds = existingIds.filter((id) => !keptSet.has(id));
  if (removedIds.length > 0) {
    await remapOrphanedTaskStatuses(removedIds, savedCandidates);
    await supabaseAdmin
      .from("status_master")
      .update({ is_deleted: true, is_active: false, updated_at: nowIso })
      .in("id", removedIds);
  }

  revalidatePath("/workspaces");
  revalidatePath("/workspaces/tasks");
  revalidatePath("/masters");
  return { ok: true };
}

/** Saves the current status set as a reusable template in task_status_templates. */
export async function saveTaskStatusTemplateAction(input: {
  name: string;
  description?: string;
  statuses: Array<{ name: string; color: string; category: string }>;
}): Promise<{ ok: boolean; error?: string; template?: StatusTemplateRecord }> {
  const cookieStore = await cookies();
  const {
    data: { user },
  } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  if (!(await canManageWorkspaceStatuses(user.id))) {
    return { ok: false, error: "You do not have permission to save status templates." };
  }

  const cleanName = String(input.name || "").trim();
  if (cleanName.length < 2) return { ok: false, error: "Template name must be at least 2 characters." };

  const cleanStatuses = (input.statuses || [])
    .map((s) => ({
      name: String(s.name || "").trim().toUpperCase(),
      color: s.color || "#64748b",
      category: (["not_started", "active", "done", "closed"].includes(s.category) ? s.category : "active") as any,
    }))
    .filter((s) => s.name.length > 0);

  if (cleanStatuses.length === 0) return { ok: false, error: "Template must include at least one status." };

  const { data: existing } = await supabaseAdmin
    .from("task_status_templates")
    .select("id, is_system")
    .ilike("name", cleanName)
    .eq("is_deleted", false)
    .maybeSingle();

  const nowIso = new Date().toISOString();
  if (existing && !existing.is_system) {
    const { data: updated, error } = await supabaseAdmin
      .from("task_status_templates")
      .update({
        name: cleanName,
        description: input.description?.trim() || null,
        statuses: cleanStatuses,
        updated_at: nowIso,
      })
      .eq("id", existing.id)
      .select()
      .single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, template: updated };
  }

  const finalName = existing?.is_system ? `${cleanName} (Custom)` : cleanName;
  const { data: inserted, error } = await supabaseAdmin
    .from("task_status_templates")
    .insert({
      name: finalName,
      description: input.description?.trim() || null,
      statuses: cleanStatuses,
      is_system: false,
      created_by: user.id,
    })
    .select()
    .single();

  if (error) return { ok: false, error: error.message };
  return { ok: true, template: inserted };
}

/** Loads Global TASK statuses (`scope_type = 'TASK'` & `scope_id IS NULL`) + templates for System Masters. */
export async function getGlobalTaskStatusesConfigAction(): Promise<{
  ok: boolean;
  error?: string;
  statuses?: CustomStatusItemInput[];
  templates?: StatusTemplateRecord[];
}> {
  const cookieStore = await cookies();
  const {
    data: { user },
  } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  const [rowsRes, tplRes] = await Promise.all([
    supabaseAdmin
      .from("status_master")
      .select("id, status_name, status_code, status_color, status_category, status_order, is_closed, is_terminal, is_default, is_reopen")
      .eq("scope_type", "TASK")
      .is("scope_id", null)
      .eq("is_active", true)
      .eq("is_deleted", false)
      .order("status_order", { ascending: true }),
    supabaseAdmin
      .from("task_status_templates")
      .select("id, name, description, statuses, is_system")
      .eq("is_active", true)
      .eq("is_deleted", false)
      .order("is_system", { ascending: false })
      .order("name", { ascending: true }),
  ]);

  if (rowsRes.error) return { ok: false, error: rowsRes.error.message };

  const statuses: CustomStatusItemInput[] = (rowsRes.data || []).map((r: any) => ({
    id: r.id,
    name: String(r.status_name || r.status_code).toUpperCase(),
    color: r.status_color || "#64748b",
    category: inferStatusCategory(r),
    is_reopen: Boolean(r.is_reopen),
  }));

  return {
    ok: true,
    statuses,
    templates: (tplRes.data || []) as StatusTemplateRecord[],
  };
}

/** Saves the Global TASK status lifecycle (grouped by Not started / Active / Done / Closed) safely remapping removed statuses. */
export async function saveGlobalTaskStatusesAction(input: {
  statuses: CustomStatusItemInput[];
}): Promise<{ ok: boolean; error?: string }> {
  const cookieStore = await cookies();
  const {
    data: { user },
  } = await createClient(cookieStore).auth.getUser();
  if (!user?.id) return { ok: false, error: "Unauthenticated" };

  const hasAuth =
    (await hasPermission(user.id, "SUPER_ADMIN")) ||
    (await hasPermission(user.id, "SYSTEM_MASTERS_MANAGE")) ||
    (await hasPermission(user.id, "MASTERS_MANAGE")) ||
    (await hasPermission(user.id, "MASTERS_UPDATE")) ||
    (await canManageWorkspaceStatuses(user.id));
  if (!hasAuth) {
    return { ok: false, error: "Unauthorized: Missing permission to update Task Status Master." };
  }

  const cleaned = (input.statuses || [])
    .map((s) => ({
      id: s.id,
      name: String(s.name || "").trim().toUpperCase(),
      color: s.color || "#64748b",
      category: s.category,
      is_reopen: Boolean(s.is_reopen),
    }))
    .filter((s) => s.name.length > 0);

  if (cleaned.length === 0) return { ok: false, error: "Please define at least one status." };
  if (!cleaned.some((s) => s.category === "not_started" || s.category === "active")) {
    return { ok: false, error: "At least one Not started or Active status is required." };
  }

  const { data: existingGlobal } = await supabaseAdmin
    .from("status_master")
    .select("id")
    .eq("scope_type", "TASK")
    .is("scope_id", null)
    .eq("is_deleted", false);

  const existingIds = (existingGlobal || []).map((r: any) => r.id);
  const existingSet = new Set(existingIds);
  const nowIso = new Date().toISOString();
  const keptIds: string[] = [];
  const savedCandidates: Array<{ id: string; code: string; category: string }> = [];

  const firstNotStartedIdx = cleaned.findIndex((s) => s.category === "not_started");
  const fallbackOpenIdx = firstNotStartedIdx >= 0 ? firstNotStartedIdx : cleaned.findIndex((s) => s.category === "active");

  for (let idx = 0; idx < cleaned.length; idx++) {
    const item = cleaned[idx];
    const isDefault = idx === fallbackOpenIdx;
    const flags = flagsForStatusCategory(item.category, isDefault, item.is_reopen);
    const baseRow = {
      status_name: item.name,
      status_code: item.name,
      status_color: item.color,
      status_category: item.category,
      status_order: idx + 1,
      module: "workspaces",
      scope_type: "TASK",
      scope_id: null,
      is_active: true,
      is_deleted: false,
      is_default: isDefault,
      is_closed: flags.is_closed,
      is_terminal: flags.is_terminal,
      is_reopen: flags.is_reopen,
      updated_at: nowIso,
    };

    if (item.id && existingSet.has(item.id)) {
      const { error: updErr } = await supabaseAdmin
        .from("status_master")
        .update(baseRow)
        .eq("id", item.id);
      if (updErr) return { ok: false, error: updErr.message };
      keptIds.push(item.id);
      savedCandidates.push({ id: item.id, code: item.name, category: item.category });
    } else {
      const { data: inserted, error: insErr } = await supabaseAdmin
        .from("status_master")
        .insert(baseRow)
        .select("id")
        .single();
      if (insErr || !inserted) return { ok: false, error: insErr?.message || "Failed to create global task status." };
      keptIds.push(inserted.id);
      savedCandidates.push({ id: inserted.id, code: item.name, category: item.category });
    }
  }

  const keptSet = new Set(keptIds);
  const removedIds = existingIds.filter((id) => !keptSet.has(id));
  if (removedIds.length > 0) {
    await remapOrphanedTaskStatuses(removedIds, savedCandidates);
    await supabaseAdmin
      .from("status_master")
      .update({ is_deleted: true, is_active: false, updated_at: nowIso })
      .in("id", removedIds);
  }

  revalidatePath("/masters");
  revalidatePath("/workspaces");
  revalidatePath("/workspaces/tasks");
  revalidatePath("/tasks");
  return { ok: true };
}
