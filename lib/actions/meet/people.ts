"use server";

import { requireMeet } from "@/lib/permissions/meet";
import { getModuleScopedUsers } from "@/lib/permissions/module-users";

/** Active users granted Chandak Meet access, for person pickers. */
export async function getPeopleForPicker(): Promise<{ id: string; full_name: string; email: string | null }[]> {
  await requireMeet("MEET_VIEW");
  const scoped = await getModuleScopedUsers("CHANDAK_MEET", { limit: 2000 });
  return scoped.map((u) => ({ id: u.id, full_name: u.full_name, email: u.email }));
}
