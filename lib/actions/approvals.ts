"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getSessionUser } from "@/lib/permissions/authorize";
import { hasAnyPermission } from "@/lib/permissions";
import { can } from "@/lib/permissions/module-access";
import { getVisibleRequirements } from "@/lib/repositories/requirements";
import { getVisibleTasks } from "@/lib/repositories/tasks";

export interface ApprovalItem {
  id: string;
  module: "TASK_WORKFLOW" | "REQUIREMENTS" | "VEHICLE_DESK";
  moduleName: string;
  title: string;
  code?: string;
  submittedBy: string;
  status: string;
  createdAt: string;
  href: string;
}

export async function fetchPendingApprovals(): Promise<ApprovalItem[]> {
  const user = await getSessionUser();
  if (!user) return [];

  const items: ApprovalItem[] = [];
  const [canApproveReqs, canReviewTasks, canApproveTrips] = await Promise.all([
    hasAnyPermission(user.id, ["SUPER_ADMIN", "REQUIREMENTS_APPROVE", "REQUIREMENTS_MANAGE", "REQUIREMENTS_VIEW"]),
    hasAnyPermission(user.id, ["SUPER_ADMIN", "TASKS_APPROVE", "TASKS_MANAGE", "TASKS_VIEW"]),
    Promise.all([
      can(user.id, "VEHICLE_DESK", "TRIPS_APPROVE"),
      hasAnyPermission(user.id, ["SUPER_ADMIN", "TRIPS_APPROVE", "FLEET_MANAGE"]),
    ]).then(([a, b]) => a || b),
  ]);

  // 1. Requirements awaiting sign-off (scoped via repository)
  if (canApproveReqs) {
    try {
      const reqs = await getVisibleRequirements(user.id, undefined, { limit: 60 });
      for (const r of reqs as any[]) {
        const sName = (r.status?.status_name || "").toUpperCase();
        if (sName.includes("UAT") || sName.includes("CHECK") || sName.includes("REVIEW")) {
          items.push({
            id: r.id,
            module: "REQUIREMENTS",
            moduleName: "Requirements",
            title: r.title,
            code: r.code || r.requirement_code,
            submittedBy: r.creator?.full_name || (r.created_by ? "Requester" : "System"),
            status: r.status?.status_name,
            createdAt: r.created_at,
            href: `/requirements/${r.id}`,
          });
        }
      }
    } catch (e) {
      console.error("[fetchPendingApprovals] Requirements error:", e);
    }
  }

  // 2. Tasks awaiting review / closure (scoped via repository)
  if (canReviewTasks) {
    try {
      const tasks = await getVisibleTasks(user.id, undefined, { limit: 60 });
      for (const t of tasks as any[]) {
        const sName = (t.status?.status_name || "").toUpperCase();
        if (sName.includes("CHECK") || sName.includes("REVIEW")) {
          items.push({
            id: t.id,
            module: "TASK_WORKFLOW",
            moduleName: "Tasks",
            title: t.subject,
            code: t.task_code || t.code,
            submittedBy: t.assigned_user?.full_name || "Assignee",
            status: t.status?.status_name,
            createdAt: t.created_at,
            href: `/tasks/${t.id}`,
          });
        }
      }
    } catch (e) {
      console.error("[fetchPendingApprovals] Tasks error:", e);
    }
  }

  // 3. Trip plans awaiting dispatch (only when authorized for VEHICLE_DESK trip approvals)
  if (canApproveTrips) {
    try {
      const { data: trips } = await supabaseAdmin
        .from("trip_plans")
        .select("id, destination, plan_date, traveler_name, status, created_at")
        .in("status", ["PLANNED", "PENDING", "REQUESTED"])
        .limit(20);

      if (trips) {
        for (const tr of trips) {
          items.push({
            id: tr.id,
            module: "VEHICLE_DESK",
            moduleName: "Vehicle Desk",
            title: `Trip requisition to ${tr.destination || "Destination"}`,
            code: tr.id.substring(0, 8),
            submittedBy: tr.traveler_name || "Traveler",
            status: tr.status,
            createdAt: tr.created_at,
            href: `/vehicle`,
          });
        }
      }
    } catch (e) {
      console.error("[fetchPendingApprovals] Trips error:", e);
    }
  }

  return items;
}
