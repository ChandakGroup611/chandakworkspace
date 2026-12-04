import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";

export const metadata = { title: "Tickets · Chandak Workspace" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(["TASK_WORKFLOW"], ["TICKETS_VIEW"], "TASK_WORKFLOW");
  return <>{children}</>;
}
