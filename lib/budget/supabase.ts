import { cookies } from "next/headers";
import { createClient as createWorkspaceClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";

// The budget module uses the workspace's own Supabase client, signed in as the current user, so Row
// Level Security decides what each person may read and change.
export async function createClient() {
  return createWorkspaceClient(await cookies());
}

/** Resolves Supabase client for budget mutations: Workspace Super Admins bypass per-row restrictions safely. */
export async function getEffectiveClient() {
  const sbUser = await createClient();
  const { data: { user } } = await sbUser.auth.getUser();
  if (!user) return { sb: sbUser, user: null, isSuper: false };

  try {
    const { data: um } = await supabaseAdmin
      .from("user_master")
      .select("role:roles(code)")
      .eq("id", user.id)
      .maybeSingle();
    const role = um?.role as { code?: string } | { code?: string }[] | null | undefined;
    const roleCode = (Array.isArray(role) ? role[0]?.code : role?.code)?.toUpperCase();
    if (roleCode && ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(roleCode)) {
      return { sb: supabaseAdmin, user, isSuper: true };
    }
  } catch {}

  return { sb: sbUser, user, isSuper: false };
}
