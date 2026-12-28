import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ExtendDueDateForm } from "@/components/liaison/ExtendDueDateForm";
import { getLiaisonTaskForExtension } from "@/lib/actions/liaison-daily";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Extend due date · Daily tracker · Liaison · Chandak Workspace" };

export default async function ExtendDueDatePage({ params }: { params: Promise<{ taskId: string }> }) {
  await requireLiaisonPage("LIAISON_DAILY_TRACKER_VIEW");
  const { taskId } = await params;
  const res = await getLiaisonTaskForExtension(taskId);
  if (!res.success) return <ErrorState message={res.error} />;

  return (
    <div className="w-full space-y-4 pb-8">
      <PageHeader
        title={`Extend due date · T-${res.data.task_no}`}
        description="Baseline dates stay locked. Requested extensions route through the configured approval workflow."
        breadcrumbs={[
          { label: "Liaison", href: "/liaison" },
          { label: "Daily tracker", href: "/liaison/daily-tracker" },
          { label: `Extend T-${res.data.task_no}` },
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
      <ExtendDueDateForm task={res.data} />
    </div>
  );
}
