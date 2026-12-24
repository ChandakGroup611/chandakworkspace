import React from "react";
import { Metadata } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { hasAnyPermission } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/permissions/module-access";
import AccessMatrixClient from "@/components/settings/AccessMatrixClient";
import { fetchAccessMatrixData } from "@/lib/actions/iam";

export const metadata: Metadata = {
  title: "Access Matrix | Settings | Chandak Workspace",
  description: "Read-only access matrix and per-user module capability inspector",
};

export const dynamic = "force-dynamic";

export default async function AccessMatrixPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const allowed = (await isSuperAdmin(user.id)) || (await hasAnyPermission(user.id, ["USERS_MANAGE", "IAM_VIEW", "IAM_MANAGE"]));
  if (!allowed) redirect("/no-access");

  const { moduleRoles, users } = await fetchAccessMatrixData();

  return (
    <div className="w-full max-w-7xl mx-auto py-4 px-4 sm:px-6 space-y-6">
      <AccessMatrixClient moduleRoles={moduleRoles} users={users} />
    </div>
  );
}
