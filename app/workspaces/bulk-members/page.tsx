import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { checkServerPermission } from "@/lib/permissions";
import { fetchBulkMembersConsoleData } from "@/lib/actions/bulk-members";
import { AccessRestricted } from "@/components/errors/AccessRestricted";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { PageContainer } from "@/components/layout/PageContainer";
import BulkMembersClient from "./BulkMembersClient";

export const metadata = {
  title: "Bulk update members · Chandak Workspace",
};

export const dynamic = "force-dynamic";

export default async function BulkMembersPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/workspaces/bulk-members");
  }

  const canAccess = await Promise.any([
    checkServerPermission("SUPER_ADMIN"),
    checkServerPermission("TASKS_TRANSFER_VIEW"),
    checkServerPermission("WORKSPACES_UPDATE"),
    checkServerPermission("WORKSPACES_MANAGE"),
    checkServerPermission("TASKS_ASSIGN"),
    checkServerPermission("TASKS_MANAGE"),
  ].map((p) => p.then((ok) => (ok ? true : Promise.reject(new Error("no")))))).catch(() => false);

  if (!canAccess) {
    return (
      <AccessRestricted
        requiredRole="Workspace Admin"
        requiredPermission="WORKSPACES_UPDATE or TASKS_ASSIGN"
        moduleName="Workspaces"
      />
    );
  }

  const initialData = await fetchBulkMembersConsoleData();

  return (
    <PageContainer>
      <Suspense
        fallback={
          <div className="flex h-64 items-center justify-center">
            <ChandakLoader size="md" title="Loading member directory…" />
          </div>
        }
      >
        <BulkMembersClient initialData={initialData} />
      </Suspense>
    </PageContainer>
  );
}
