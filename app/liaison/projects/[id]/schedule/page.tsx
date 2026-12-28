import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { ErrorState } from "@/components/ui/feedback/States";
import { ProjectScheduleEditor } from "@/components/liaison/ProjectScheduleEditor";
import { getProjectScheduleEditorData } from "@/lib/actions/liaison-schedule-batch";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Project Schedule · Liaison · Chandak Workspace" };

export default async function LiaisonProjectSchedulePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireLiaisonPage("LIAISON_MILESTONE_VIEW");
  const { id } = await params;
  const res = await getProjectScheduleEditorData(id);
  if (!res.success) {
    return (
      <div className="space-y-4">
        <BackButton fallback="/liaison/masters" />
        <ErrorState message={res.error} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <BackButton fallback={`/liaison/projects/${id}`} />
      </div>
      <PageHeader
        title={`${res.data.project.name} · Schedule`}
        description="Edit linked milestones and open stages in one place. Downstream date impacts submit as a single batch approval."
        breadcrumbs={[
          { label: "Liaison", href: "/liaison" },
          { label: res.data.project.name, href: `/liaison/projects/${id}` },
          { label: "Schedule" },
        ]}
      />
      <ProjectScheduleEditor initial={res.data} />
    </div>
  );
}
