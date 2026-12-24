import React from "react";
import { getModuleUserMasterBootstrapAction } from "@/lib/actions/module-users";
import { ModuleUserMasterClient } from "@/components/masters/ModuleUserMasterClient";
import { ErrorState, NoAccessState } from "@/components/ui/feedback/States";

export const dynamic = "force-dynamic";

export default async function ModuleUserMasterPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string }>;
}) {
  const sp = await searchParams;
  const res = await getModuleUserMasterBootstrapAction();

  if (!res.success || !res.modules) {
    if (res.error?.toLowerCase().includes("permission") || res.error?.toLowerCase().includes("unauthenticated")) {
      return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
          <NoAccessState module="Module User Master" />
        </div>
      );
    }
    return (
      <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
        <ErrorState title="Could not load Module User Master" message={res.error} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] pb-6">
      <ModuleUserMasterClient
        initialCanManage={!!res.canManage}
        initialModules={res.modules}
        initialCandidates={res.allActiveUsers || []}
        initialSelectedModule={sp.module}
      />
    </div>
  );
}
