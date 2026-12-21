"use server";

import { executeGlobalSearch, type SearchResult } from "@/lib/repositories/search";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

export async function globalSearch(
  query: string,
  activeModule?: string | null
): Promise<SearchResult[]> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const resolvedModule = activeModule || cookieStore.get("active_module")?.value || "TASK_WORKFLOW";
  return await executeGlobalSearch(user.id, query, resolvedModule);
}
