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

export function getRecordHref(m: any): string {
  if (!m?.id) return "/";
  if (m.module === "Tickets") return `/tickets/${m.id}`;
  if (m.module === "Tasks" || m.module === "Sub Tasks") return `/tasks/${m.id}`;
  if (m.module === "Requirements") return `/requirements/${m.id}`;
  if (m.module === "Workspaces" || m.module === "Sub Workspaces") return `/workspaces`;
  return "/";
}
