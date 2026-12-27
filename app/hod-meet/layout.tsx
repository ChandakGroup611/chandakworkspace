import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";
import { PageContainer } from "@/components/layout/PageContainer";
import { HodListsProvider } from "@/components/hod-meet/ListsContext";
import { getHodLists } from "@/lib/actions/hod-meet";
import { PRIORITIES, TASK_STATUSES } from "@/lib/hod-meet/constants";

export const metadata = { title: "Leadership Action Meeting · Chandak Workspace" };

export default async function HodMeetLayout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(["HOD_MEET"], ["HOD_MEET_VIEW", "HOD_MEET_MANAGE"], "HOD_MEET");
  const lists = await getHodLists();
  return (
    <HodListsProvider lists={lists.success ? lists.data : { statuses: [...TASK_STATUSES], priorities: [...PRIORITIES] }}>
      <PageContainer size="wide" className="hod-ui px-3 py-4 sm:px-6 sm:py-5">{children}</PageContainer>
    </HodListsProvider>
  );
}
