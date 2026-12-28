import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TimelineExplorer } from "@/components/liaison/CaseTimeline";
import { getLiaisonContext, getLiaisonTimeline } from "@/lib/actions/liaison";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison timeline · Chandak Workspace" };

export default async function LiaisonTimelinePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireLiaisonPage("LIAISON_TIMELINE_VIEW");
  const sp = await searchParams;
  const [ctx, res] = await Promise.all([getLiaisonContext(), getLiaisonTimeline()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canExport = ctx.data.permissions.includes("LIAISON_EXPORT") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const canCreateTemplate = ctx.data.permissions.includes("LIAISON_TEMPLATE_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Timeline" description="Every milestone and its stages on a calendar." breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Timeline" }]} />
      <TimelineExplorer
        timelines={res.data.timelines}
        calendar={res.data.calendar}
        canExport={canExport}
        canCreateTemplate={canCreateTemplate}
        initialFilters={{
          project: sp.project || "",
          owner: sp.owner || "",
          scope: sp.scope === "open" ? "open" : "all",
          view: sp.view === "stages" || sp.view === "tasks" ? sp.view : "milestones",
        }}
      />
    </div>
  );
}
