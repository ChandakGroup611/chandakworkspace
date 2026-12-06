export type DashboardSliceKey =
  | "all"
  | "open"
  | "overdue"
  | "due_soon"
  | "pending_approval"
  | "unassigned"
  | "stalled"
  | "on_time"
  | "recent";

export function isItemResolved(m: any): boolean {
  const s = String(m?.status || "").toLowerCase();
  return s.includes("resolv") || s.includes("done") || s.includes("clos") || s.includes("complete");
}

export function getDaysUntilDue(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const d1 = new Date();
  d1.setHours(0, 0, 0, 0);
  const d2 = new Date(dateStr);
  if (Number.isNaN(d2.getTime())) return null;
  d2.setHours(0, 0, 0, 0);
  return Math.ceil((d2.getTime() - d1.getTime()) / (1000 * 3600 * 24));
}

export function matchesDashboardSlice(m: any, slice: DashboardSliceKey): boolean {
  const resolved = isItemResolved(m);
  switch (slice) {
    case "open":
      return !resolved;
    case "overdue":
      return !resolved && Boolean(m.isOverdue || m.slaBreached);
    case "due_soon": {
      if (resolved) return false;
      const diff = getDaysUntilDue(m.dueDate);
      return diff !== null && diff >= 0 && diff <= 3;
    }
    case "pending_approval": {
      if (resolved) return false;
      const app = String(m.approvalStatus || "").toUpperCase();
      const s = String(m.status || "").toLowerCase();
      return app === "PENDING" || s.includes("approval") || s.includes("review");
    }
    case "unassigned":
      return !resolved && (Boolean(m.isUnassigned) || !m.userId || m.user === "Unassigned");
    case "stalled":
      return !resolved && Number(m.daysInStatus || 0) >= 7;
    case "on_time":
      return resolved && Boolean(m.isOnTimeResolved);
    case "recent":
    case "all":
    default:
      return true;
  }
}

export function computeOperationalHealth(metrics: any[]) {
  let open = 0;
  let overdue = 0;
  let dueSoon = 0;
  let pendingApproval = 0;
  let unassigned = 0;
  let stalled = 0;
  let resolvedWithDue = 0;
  let onTimeResolved = 0;

  for (const m of metrics) {
    const resolved = isItemResolved(m);
    if (!resolved) {
      open++;
      if (m.isOverdue || m.slaBreached) overdue++;
      const diff = getDaysUntilDue(m.dueDate);
      if (diff !== null && diff >= 0 && diff <= 3) dueSoon++;
      if (matchesDashboardSlice(m, "pending_approval")) pendingApproval++;
      if (m.isUnassigned || !m.userId || m.user === "Unassigned") unassigned++;
      if (Number(m.daysInStatus || 0) >= 7) stalled++;
    } else if (m.dueDate) {
      resolvedWithDue++;
      if (m.isOnTimeResolved) onTimeResolved++;
    }
  }

  const onTimeRate = resolvedWithDue > 0 ? Math.round((onTimeResolved / resolvedWithDue) * 100) : 100;

  return {
    open,
    overdue,
    dueSoon,
    pendingApproval,
    unassigned,
    stalled,
    onTimeRate,
  };
}

import { appendReturnTo } from "@/lib/navigation/list-state";

export function getRequiredPermissionForRecord(m: any): string | string[] | null {
  const mod = String(m?.module || "").toLowerCase();
  if (mod === "tickets") return "TICKETS_VIEW";
  if (mod === "tasks" || mod === "sub tasks") return "TASKS_VIEW";
  if (mod === "requirements") return "REQUIREMENTS_VIEW";
  if (mod === "workspaces" || mod === "sub workspaces") return "WORKSPACES_VIEW";
  if (mod === "drawings" || mod === "design") return ["DRAWINGS_VIEW", "DESIGN_PROJECTS_VIEW"];
  if (mod === "dms") return "DMS_VIEW";
  if (mod === "amc" || mod === "subscriptions") return "AMC_VIEW";
  if (mod === "meet" || mod === "meetings" || mod === "decisions") return "MEETINGS_VIEW";
  if (mod === "budget") return "BUDGET_VIEW";
  if (mod === "audit") return "AUDIT_VIEW";
  if (mod === "vehicle" || mod === "fleet" || mod === "trips" || mod === "maintenance") return "VEHICLE_VIEW";
  return null;
}

export function getModuleListHref(moduleName: string, slice?: DashboardSliceKey | string | null): string | null {
  const mod = String(moduleName || "").trim().toLowerCase();
  const s = slice && slice !== "all" ? String(slice) : "";
  if (mod === "workspaces") return "/workspaces?entityType=WORKSPACES";
  if (mod === "sub workspaces") return "/workspaces?entityType=SUB_WORKSPACES";
  if (mod === "tasks") return s ? `/workspaces/tasks?slice=${encodeURIComponent(s)}` : "/workspaces/tasks";
  if (mod === "sub tasks") return s ? `/workspaces/tasks?type=sub_tasks&slice=${encodeURIComponent(s)}` : "/workspaces/tasks?type=sub_tasks";
  if (mod === "requirements") return s ? `/requirements?slice=${encodeURIComponent(s)}` : "/requirements";
  if (mod === "tickets") return s ? `/tickets?slice=${encodeURIComponent(s)}` : "/tickets";
  if (mod === "drawings" || mod === "design") return "/design/drawings";
  if (mod === "dms") return "/design/dms";
  if (mod === "amc") return "/amc/contracts";
  if (mod === "subscriptions") return "/amc/subscriptions";
  if (mod === "meet" || mod === "meetings") return "/meet/meetings";
  if (mod === "decisions") return "/meet/decisions";
  if (mod === "budget") return "/budget/list";
  if (mod === "audit") return "/audit/engagements";
  if (mod === "vehicle" || mod === "fleet") return "/vehicle/inventory";
  if (mod === "trips") return "/vehicle/trips";
  if (mod === "maintenance") return "/vehicle/maintenance";
  return null;
}

export function getDashboardDrilldownHref(
  params: {
    slice?: string | null;
    module?: string | null;
    department?: string | null;
    user?: string | null;
    title?: string | null;
  },
  currentPathname?: string | null
): string {
  if (params.module && !params.department && !params.user) {
    const directHref = getModuleListHref(params.module, params.slice);
    if (directHref) return directHref;
  }

  const qs = new URLSearchParams();
  if (params.slice) qs.set("slice", params.slice);
  if (params.module) qs.set("module", params.module);
  if (params.department) qs.set("department", params.department);
  if (params.user) qs.set("user", params.user);
  if (params.title) qs.set("title", params.title);

  // Stay inside Chandak Workspace (/deliverables) unless already in the DASHBOARDS module
  const base = currentPathname && currentPathname.startsWith("/dashboards")
    ? "/dashboards/details"
    : "/deliverables";
  const str = qs.toString();
  return str ? `${base}?${str}` : base;
}

export function getRecordHref(m: any, returnTo?: string | null): string {
  if (!m?.id) return "/";
  const mod = String(m.module || "").toLowerCase();
  let base = "/";
  if (mod === "tickets") base = `/tickets/${m.id}`;
  else if (mod === "tasks") base = `/tasks/${m.id}`;
  else if (mod === "sub tasks") base = `/tasks/${m.parentTaskId || m.id}`;
  else if (mod === "requirements") base = `/requirements/${m.id}`;
  else if (mod === "workspaces" || mod === "sub workspaces") base = `/workspaces?workspaceId=${encodeURIComponent(String(m.id))}`;
  else if (mod === "drawings" || mod === "design") base = `/design/drawings?id=${encodeURIComponent(String(m.id))}`;
  else if (mod === "dms") base = `/design/dms?doc=${encodeURIComponent(String(m.id))}`;
  else if (mod === "amc") base = `/amc/contracts/${m.id}`;
  else if (mod === "subscriptions") base = `/amc/subscriptions/${m.id}`;
  else if (mod === "meet" || mod === "meetings") base = `/meet/meetings/${m.id}`;
  else if (mod === "decisions") base = `/meet/decisions/${m.id}`;
  else if (mod === "budget") base = `/budget/${m.id}`;
  else if (mod === "audit") base = `/audit/engagements/${m.id}`;
  else if (mod === "vehicle" || mod === "fleet") base = `/vehicle/inventory?id=${encodeURIComponent(String(m.id))}`;
  else if (mod === "trips") base = `/vehicle/trips?id=${encodeURIComponent(String(m.id))}`;
  else if (mod === "maintenance") base = `/vehicle/maintenance?id=${encodeURIComponent(String(m.id))}`;
  return appendReturnTo(base, returnTo);
}
