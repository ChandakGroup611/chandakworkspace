import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { LogActivityForm } from "@/components/liaison/LogActivityForm";
import { getLiaisonContext, getLiaisonLookups } from "@/lib/actions/liaison";
import { getDailyTrackerData } from "@/lib/actions/liaison-daily";

export const dynamic = "force-dynamic";
export const metadata = { title: "Log activity · Daily tracker · Liaison · Chandak Workspace" };

export default async function LogActivityPage() {
  const [ctx, daily, lookups] = await Promise.all([getLiaisonContext(), getDailyTrackerData(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!daily.success) return <ErrorState message={daily.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  if (!daily.data.canCreate) return <ErrorState message="Your role cannot log daily activities." />;

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-8">
      <PageHeader
        title="Log activity"
        description="Record a daily activity tied to a milestone stage or project."
        breadcrumbs={[
          { label: "Liaison", href: "/liaison" },
          { label: "Daily tracker", href: "/liaison/daily-tracker" },
          { label: "Log activity" },
        ]}
        actions={
          <Link
            href="/liaison/daily-tracker"
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover sm:h-9"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
        }
      />
      <LogActivityForm
        today={daily.data.today}
        currentUserId={ctx.data.userId}
        projects={daily.data.projects}
        subProjects={daily.data.subProjects}
        authorities={lookups.data.authorities}
        cases={lookups.data.cases}
        stages={lookups.data.stages}
        statuses={daily.data.statuses}
        priorities={daily.data.priorities}
        people={daily.data.people}
      />
    </div>
  );
}
