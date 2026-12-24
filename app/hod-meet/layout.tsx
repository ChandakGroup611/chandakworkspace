import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";
import { PageContainer } from "@/components/layout/PageContainer";

export const metadata = { title: "HOD Meet · Chandak Workspace" };

export default async function HodMeetLayout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(["HOD_MEET"], ["HOD_MEET_VIEW", "HOD_MEET_MANAGE"], "HOD_MEET");
  return <PageContainer className="px-3 py-4 sm:px-5 sm:py-5">{children}</PageContainer>;
}
