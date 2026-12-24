import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const metadata = { title: "People · Chandak Workspace" };

export default async function UsersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePageModuleAccess(["TASK_WORKFLOW"], ["USERS_VIEW"], "TASK_WORKFLOW");
  return <>{children}</>;
}
