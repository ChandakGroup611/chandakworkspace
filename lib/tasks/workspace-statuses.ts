import { supabaseAdmin } from "@/lib/supabase/service_role";
import { inferStatusCategory, type StatusCategory } from "./status-category-meta";

export interface ResolvedTaskStatusRow {
  id: string;
  name: string;
  code: string;
  color: string;
  scope_id: string | null;
  status_order: number;
  is_closed: boolean;
  is_terminal: boolean;
  is_reopen: boolean;
  is_default: boolean;
  status_category: StatusCategory;
}

const STATUS_SELECT =
  "id, name:status_name, code:status_code, color:status_color, scope_id, status_order, is_closed, is_terminal, is_reopen, is_default, status_category";

function mapStatusRow(row: any): ResolvedTaskStatusRow {
  return {
    id: row.id,
    name: row.name,
    code: row.code || row.name,
    color: row.color || "#64748b",
    scope_id: row.scope_id ?? null,
    status_order: Number(row.status_order || 0),
    is_closed: Boolean(row.is_closed),
    is_terminal: Boolean(row.is_terminal),
    is_reopen: Boolean(row.is_reopen),
    is_default: Boolean(row.is_default),
    status_category: inferStatusCategory({
      status_category: row.status_category,
      is_closed: row.is_closed,
      is_terminal: row.is_terminal,
      is_default: row.is_default,
      status_code: row.code,
      status_name: row.name,
    }),
  };
}

/**
 * Resolves active TASK statuses top-down:
 * Custom statuses on workspaceId -> Custom statuses on ancestor workspace -> Global TASK defaults (scope_id IS NULL).
 */
export async function resolveTaskStatusesForWorkspace(workspaceId?: string | null): Promise<{
  sourceType: "workspace" | "parent" | "global";
  sourceWorkspaceId: string | null;
  sourceWorkspaceName: string | null;
  statuses: ResolvedTaskStatusRow[];
}> {
  const { data: allTaskStatuses, error } = await supabaseAdmin
    .from("status_master")
    .select(STATUS_SELECT)
    .eq("scope_type", "TASK")
    .eq("is_active", true)
    .eq("is_deleted", false)
    .order("status_order", { ascending: true });

  if (error || !allTaskStatuses) {
    return {
      sourceType: "global",
      sourceWorkspaceId: null,
      sourceWorkspaceName: null,
      statuses: [],
    };
  }

  const byScope = new Map<string, ResolvedTaskStatusRow[]>();
  const globalList: ResolvedTaskStatusRow[] = [];

  for (const raw of allTaskStatuses) {
    const mapped = mapStatusRow(raw);
    if (mapped.scope_id) {
      const bucket = byScope.get(mapped.scope_id) || [];
      bucket.push(mapped);
      byScope.set(mapped.scope_id, bucket);
    } else {
      globalList.push(mapped);
    }
  }

  if (workspaceId && byScope.size > 0) {
    let cursor: string | null = workspaceId;
    const seen = new Set<string>();
    let depth = 0;

    while (cursor && !seen.has(cursor) && depth < 6) {
      seen.add(cursor);
      const custom = byScope.get(cursor);
      if (custom && custom.length > 0) {
        const { data: wsMeta } = await supabaseAdmin
          .from("workspaces")
          .select("id, workspace_name")
          .eq("id", cursor)
          .maybeSingle();
        return {
          sourceType: cursor === workspaceId ? "workspace" : "parent",
          sourceWorkspaceId: cursor,
          sourceWorkspaceName: wsMeta?.workspace_name || null,
          statuses: custom.sort((a, b) => a.status_order - b.status_order),
        };
      }

      const { data: wsRow }: { data: { parent_workspace_id: string | null } | null } = await supabaseAdmin
        .from("workspaces")
        .select("parent_workspace_id")
        .eq("id", cursor)
        .maybeSingle();
      cursor = wsRow?.parent_workspace_id ?? null;
      depth += 1;
    }
  }

  if (globalList.length > 0) {
    return {
      sourceType: "global",
      sourceWorkspaceId: null,
      sourceWorkspaceName: null,
      statuses: globalList.sort((a, b) => a.status_order - b.status_order),
    };
  }

  // Fallback deduplicated org statuses if no unscoped globals exist
  const dedupSeen = new Set<string>();
  const fallback = allTaskStatuses
    .map(mapStatusRow)
    .filter((st) => {
      const k = st.code.toUpperCase();
      if (dedupSeen.has(k)) return false;
      dedupSeen.add(k);
      return true;
    })
    .sort((a, b) => a.status_order - b.status_order);

  return {
    sourceType: "global",
    sourceWorkspaceId: null,
    sourceWorkspaceName: null,
    statuses: fallback,
  };
}
