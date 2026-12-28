import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/auth/cached-user";
import { canLiaison, type LiaisonPermission } from "@/lib/permissions/modules/liaison";

/** Each Liaison sidebar page and the permission that opens it, in sidebar order. */
export const LIAISON_PAGES: { href: string; permission: LiaisonPermission }[] = [
  { href: "/liaison", permission: "LIAISON_DASHBOARD_VIEW" },
  { href: "/liaison/daily-tracker", permission: "LIAISON_DAILY_TRACKER_VIEW" },
  { href: "/liaison/milestones", permission: "LIAISON_MILESTONE_VIEW" },
  { href: "/liaison/approvals", permission: "LIAISON_APPROVALS_VIEW" },
  { href: "/liaison/timeline", permission: "LIAISON_TIMELINE_VIEW" },
  { href: "/liaison/pre-defined-templates", permission: "LIAISON_PACK_VIEW" },
  { href: "/liaison/performance", permission: "LIAISON_PERFORMANCE_VIEW" },
  { href: "/liaison/reports", permission: "LIAISON_REPORT_VIEW" },
  { href: "/liaison/masters", permission: "LIAISON_MASTERS_VIEW" },
  { href: "/liaison/masters/templates", permission: "LIAISON_TEMPLATE_VIEW" },
  { href: "/liaison/recycle-bin", permission: "LIAISON_DELETE" },
  { href: "/liaison/settings", permission: "LIAISON_SETTINGS_VIEW" },
  { href: "/liaison/settings/rbac", permission: "LIAISON_MANAGE" },
  { href: "/liaison/learning", permission: "LIAISON_LEARNING_VIEW" },
];

/**
 * Stops a Liaison page that the person's role has not been given. Module access itself is checked
 * in app/liaison/layout.tsx. The Dashboard is where the module opens, so someone without it goes to
 * the first page they do have.
 */
export async function requireLiaisonPage(permission: LiaisonPermission): Promise<void> {
  const { user } = await getCachedUser();
  if (!user) redirect("/login");
  if (await canLiaison(user.id, permission)) return;
  if (permission === "LIAISON_DASHBOARD_VIEW") {
    for (const page of LIAISON_PAGES) {
      if (await canLiaison(user.id, page.permission)) redirect(page.href);
    }
  }
  redirect("/no-access?module=LIAISON&reason=missing_permission");
}
