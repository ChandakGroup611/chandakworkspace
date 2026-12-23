import React from "react";
import { Metadata } from "next";
import { redirect } from "next/navigation";
import ModuleExtensionApprovalsView from "@/components/approvals/ModuleExtensionApprovalsView";
import { fetchModuleExtensionApprovalsAction } from "@/lib/actions/extension-approvals";
import { hasPermission } from "@/lib/permissions";
import { getSessionUser } from "@/lib/permissions/authorize";
import { isSuperAdmin } from "@/lib/permissions/module-access";
import { todayIST } from "@/lib/utils/date-utils";

export const metadata: Metadata = {
  title: "Ticket Extension Approvals | Chandak Workspace",
  description: "Due-date extension approval queue scoped strictly to Ticket Tracking.",
};

export const dynamic = "force-dynamic";

export default async function TicketExtensionApprovalsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const canView = (await isSuperAdmin(user.id)) || (await hasPermission(user.id, "TICKETS_VIEW")) || (await hasPermission(user.id, "TICKETS_MANAGE"));
  if (!canView) redirect("/");

  const res = await fetchModuleExtensionApprovalsAction("TICKET", "All");

  return (
    <div className="w-full max-w-7xl mx-auto py-4 px-4 sm:px-6 space-y-6">
      <ModuleExtensionApprovalsView
        module="TICKET"
        title="Ticket extension approvals"
        description="Review due-date extension requests strictly within Ticket Tracking. Approvers can revise the extended due date before approving."
        breadcrumbs={[
          { label: "Ticket tracking", href: "/tickets" },
          { label: "Extension approvals" },
        ]}
        initialItems={res.items || []}
        todayStr={todayIST()}
      />
    </div>
  );
}
