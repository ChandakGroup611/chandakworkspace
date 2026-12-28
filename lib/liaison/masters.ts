import { supabaseAdmin } from "@/lib/supabase/service_role";
import { CASE_STATUSES, PRIORITIES } from "@/lib/liaison/constants";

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
      category: name === "Closed" || name === "Done" ? "Done" : name,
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
