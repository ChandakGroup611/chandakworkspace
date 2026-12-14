import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TimelineExplorer } from "@/components/liaison/CaseTimeline";
import { getLiaisonTimeline } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison timeline · Chandak Workspace" };

export default async function LiaisonTimelinePage() {
  const res = await getLiaisonTimeline();
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Timeline" description="Every milestone and its stages on a calendar, plus your open tasks." breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Timeline" }]} />
      <TimelineExplorer timelines={res.data.timelines} calendar={res.data.calendar} />
    </div>
  );
}
