import { allPeople, NO_PEOPLE, peopleText, readPeople, type AuthorityPeople } from "@/lib/liaison/authority-people";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { ACTIVITY_CATEGORIES, CASE_STATUSES, LEAVE_CATEGORY, PRIORITIES, type LiaisonActivityCategory } from "@/lib/liaison/constants";

export interface LiaisonActiveStatus {
  id: string;
  name: string;
  code: string;
  category: string;
  color: string;
  is_default: boolean;
  sort_order: number;
}

export interface LiaisonActivePriority {
  id: string;
  name: string;
  code: string;
  color: string;
  default_sla_days: number;
  is_default: boolean;
  sort_order: number;
}

/** Active non-deleted statuses from liaison_task_statuses master, ordered by sort_order. */
export async function getLiaisonMasterStatuses(): Promise<LiaisonActiveStatus[]> {
  const { data, error } = await supabaseAdmin
    .from("liaison_task_statuses")
    .select("id, name, code, category, color, is_default, sort_order")
    .eq("is_deleted", false)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error || !data || data.length === 0) {
    return CASE_STATUSES.map((name, i) => ({
      id: `fallback-${i}`,
      name,
      code: name.toUpperCase().replace(/[^A-Z0-9]+/g, "_"),
      category: name === "Closed" ? "Done" : name,
      color: "slate",
      is_default: i === 0,
      sort_order: i + 1,
    }));
  }
  return data.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    code: String(r.code || ""),
    category: String(r.category || "Open"),
    color: String(r.color || "slate"),
    is_default: Boolean(r.is_default),
    sort_order: Number(r.sort_order) || 0,
  }));
}

/** Active non-deleted priorities from liaison_task_priorities master, ordered by sort_order. */
export async function getLiaisonMasterPriorities(): Promise<LiaisonActivePriority[]> {
  const { data, error } = await supabaseAdmin
    .from("liaison_task_priorities")
    .select("id, name, code, color, default_sla_days, is_default, sort_order")
    .eq("is_deleted", false)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error || !data || data.length === 0) {
    return PRIORITIES.map((name, i) => ({
      id: `fallback-${i}`,
      name,
      code: name.toUpperCase(),
      color: name === "High" ? "rose" : name === "Low" ? "emerald" : "amber",
      default_sla_days: name === "High" ? 2 : name === "Low" ? 10 : 5,
      is_default: name === "Medium",
      sort_order: i + 1,
    }));
  }
  return data.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    code: String(r.code || ""),
    color: String(r.color || "amber"),
    default_sla_days: Number(r.default_sla_days) || 5,
    is_default: Boolean(r.is_default),
    sort_order: Number(r.sort_order) || 0,
  }));
}

export async function getDefaultLiaisonStatusName(): Promise<string> {
  const list = await getLiaisonMasterStatuses();
  return (list.find((s) => s.is_default) || list[0])?.name || "Not Started";
}

export async function getDefaultLiaisonPriorityName(): Promise<string> {
  const list = await getLiaisonMasterPriorities();
  return (list.find((p) => p.is_default) || list[0])?.name || "Medium";
}

export async function isValidLiaisonMasterStatus(name: string): Promise<boolean> {
  const target = (name || "").trim().toLowerCase();
  if (!target) return false;
  const list = await getLiaisonMasterStatuses();
  return list.some((s) => s.name.trim().toLowerCase() === target);
}

/**
 * Activity categories master, in its own order, inactive ones included. `ready` is false while the
 * database script for this master has not been run: the seven built-in names are used until then.
 */
const defaultLinkedMasters = (name: string): string[] => {
  const n = name.trim().toLowerCase();
  if (n === "authority visit") return ["authority_contacts"];
  if (n === "internal meeting") return ["departments"];
  return [];
};

export async function getLiaisonActivityCategories(): Promise<{ ready: boolean; rows: LiaisonActivityCategory[] }> {
  const { data, error } = await supabaseAdmin
    .from("liaison_activity_categories")
    .select("id, name, sort_order, is_protected, is_active, linked_masters")
    .eq("is_deleted", false)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) {
    // Fallback gracefully if linked_masters column migration hasn't been applied yet
    const base = await supabaseAdmin
      .from("liaison_activity_categories")
      .select("id, name, sort_order, is_protected, is_active")
      .eq("is_deleted", false)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (base.error) {
      return {
        ready: false,
        rows: ACTIVITY_CATEGORIES.map((name, i) => ({
          id: `fallback-${i}`,
          name,
          sort_order: i + 1,
          is_protected: name === LEAVE_CATEGORY,
          is_active: true,
          linked_masters: defaultLinkedMasters(name),
        })),
      };
    }
    return {
      ready: true,
      rows: (base.data || []).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        sort_order: Number(r.sort_order) || 0,
        is_protected: Boolean(r.is_protected),
        is_active: Boolean(r.is_active),
        linked_masters: defaultLinkedMasters(String(r.name)),
      })),
    };
  }
  return {
    ready: true,
    rows: (data || []).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      sort_order: Number(r.sort_order) || 0,
      is_protected: Boolean(r.is_protected),
      is_active: Boolean(r.is_active),
      linked_masters: Array.isArray(r.linked_masters) ? (r.linked_masters as string[]).map(String) : [],
    })),
  };
}

export interface ActivityExtra {
  authority_contact_id: string | null;
  authority_person: string;
  /** Typed names for each part of the day. An older activity has a person from the master instead, in `authority_names`. */
  authority_people: AuthorityPeople;
  authority_names: string[];
  internal_department_ids: string[];
  internal_departments: string[];
}
export const NO_ACTIVITY_EXTRA: ActivityExtra = { authority_contact_id: null, authority_person: "", authority_people: NO_PEOPLE, authority_names: [], internal_department_ids: [], internal_departments: [] };

/** Authority person and internal departments of saved activities, with names. Archived people and departments keep theirs. */
export async function getActivityExtras(logIds: string[]): Promise<Map<string, ActivityExtra>> {
  const out = new Map<string, ActivityExtra>();
  const chunks: string[][] = [];
  for (let i = 0; i < logIds.length; i += 150) chunks.push(logIds.slice(i, i + 150));
  type Row = { id: string; authority_contact_id: string | null; internal_department_ids: string[] | null; authority_people?: unknown };
  const parts = await Promise.all(
    chunks.map(async (ids) => {
      const { data, error } = await supabaseAdmin.from("liaison_daily_work_logs").select("id, authority_contact_id, internal_department_ids, authority_people").in("id", ids);
      if (!error) return (data || []) as Row[];
      // The script that adds the typed names has not been run yet
      const before = await supabaseAdmin.from("liaison_daily_work_logs").select("id, authority_contact_id, internal_department_ids").in("id", ids);
      return (before.data || []) as Row[];
    })
  );
  const rows = parts.flat().filter((r) => r.authority_contact_id || (r.internal_department_ids || []).length || allPeople(readPeople(r.authority_people)).length);
  if (!rows.length) return out;
  const contactIds = Array.from(new Set(rows.map((r) => r.authority_contact_id).filter(Boolean).map(String)));
  const deptIds = Array.from(new Set(rows.flatMap((r) => (r.internal_department_ids || []) as string[]).map(String)));
  const [contacts, depts] = await Promise.all([
    contactIds.length ? supabaseAdmin.from("liaison_authority_contacts").select("id, name, designation").in("id", contactIds) : Promise.resolve({ data: [] }),
    deptIds.length ? supabaseAdmin.from("departments").select("id, name").in("id", deptIds) : Promise.resolve({ data: [] }),
  ]);
  const contactName = new Map(
    ((contacts.data || []) as { id: string; name: string; designation: string | null }[]).map((c) => [String(c.id), [c.name, c.designation].filter(Boolean).join(", ")])
  );
  const deptName = new Map(((depts.data || []) as { id: string; name: string }[]).map((d) => [String(d.id), String(d.name)]));
  for (const r of rows) {
    const ids = ((r.internal_department_ids || []) as string[]).map(String);
    const people = readPeople(r.authority_people);
    const typed = allPeople(people);
    const fromMaster = r.authority_contact_id ? contactName.get(String(r.authority_contact_id)) || "" : "";
    out.set(String(r.id), {
      authority_contact_id: r.authority_contact_id ? String(r.authority_contact_id) : null,
      authority_person: typed.length ? peopleText(people) : fromMaster,
      authority_people: people,
      authority_names: typed.length ? typed : fromMaster ? [fromMaster] : [],
      internal_department_ids: ids,
      internal_departments: ids.map((id) => deptName.get(id)).filter((n): n is string => Boolean(n)).sort((a, b) => a.localeCompare(b)),
    });
  }
  return out;
}
