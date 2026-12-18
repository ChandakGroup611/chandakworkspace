import { supabaseAdmin } from "@/lib/supabase/service_role";

export const WS_LEADER_ROLES = new Set(["manager", "owner", "WORKSPACE_MANAGER", "WORKSPACE_OWNER"]);

/**
 * Checks whether `userId` is the owner or manager/leader of `workspaceId`
 * or any of its non-deleted ancestor workspaces.
 */
export async function isUserWorkspaceOrAncestorLeader(
  userId: string,
  workspaceId: string
): Promise<boolean> {
  if (!userId || !workspaceId) return false;
  let cursor: string | null = workspaceId;
  const visited = new Set<string>();

  while (cursor && !visited.has(cursor) && visited.size < 50) {
    visited.add(cursor);
    const { data: wsData } = await supabaseAdmin
      .from("workspaces")
      .select("workspace_owner_id, parent_workspace_id")
      .eq("id", cursor)
      .eq("is_deleted", false)
      .maybeSingle();

    const ws = wsData as { workspace_owner_id: string | null; parent_workspace_id: string | null } | null;
    if (!ws) break;
    if (ws.workspace_owner_id === userId) return true;

    const { data: member } = await supabaseAdmin
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", cursor)
      .eq("user_id", userId)
      .eq("is_deleted", false)
      .maybeSingle();

    if (member?.role && WS_LEADER_ROLES.has(member.role)) {
      return true;
    }

    cursor = ws.parent_workspace_id || null;
  }

  return false;
}
