import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { MilestoneEditorPage } from "@/components/liaison/MilestoneEditorPage";
import { getLiaisonContext, getLiaisonLookups, getLiaisonMilestone } from "@/lib/actions/liaison";
import { getMilestoneScheduleData } from "@/lib/actions/liaison-schedule-batch";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getLiaisonMilestone(id);
  return { title: `${res.success ? `${res.data.case_no} ${res.data.title}` : "Milestone"} · Edit · Chandak Workspace` };
}

export default async function EditLiaisonMilestonePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  await requireLiaisonPage("LIAISON_MILESTONE_VIEW");
  const [{ id }, { returnTo }] = await Promise.all([params, searchParams]);
  const [ctx, lookups, res] = await Promise.all([getLiaisonContext(), getLiaisonLookups(), getLiaisonMilestone(id)]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  if (!res.success) return <EmptyState title="Milestone not found" description={res.error} />;
  const perms = ctx.data.permissions;
  if (!perms.includes("LIAISON_CASE_EDIT") && !perms.includes("LIAISON_MANAGE")) return <EmptyState kind="empty" title="Your role cannot edit milestones" description="Ask your liaison admin for “Edit milestones, cases and their stages”." />;
  const m = res.data;
  const schedule = await getMilestoneScheduleData(m.project_id);
  const safeReturnTo = returnTo && returnTo.startsWith("/liaison/") && !returnTo.startsWith("//") ? returnTo : undefined;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title={`Edit ${m.case_no}`}
        description={m.title}
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Milestones", href: "/liaison/milestones" }, { label: m.case_no, href: `/liaison/cases/${m.id}` }, { label: "Edit" }]}
        actions={<BackButton fallback={safeReturnTo || `/liaison/cases/${m.id}`} />}
      />
      <MilestoneEditorPage
        milestone={m}
        returnTo={safeReturnTo}
        me={ctx.data.userId}
        projects={lookups.data.projects.map((p) => ({ id: p.id, name: p.name }))}
        subProjects={lookups.data.subProjects}
        types={lookups.data.types.map((t) => ({ id: t.id, name: t.name }))}
        authorities={lookups.data.authorities.map((a) => ({ id: a.id, name: a.name }))}
        people={lookups.data.people.map((p) => ({ id: p.id, name: p.name }))}
        parentMilestones={lookups.data.cases
          .filter((c) => c.id !== m.id)
          .map((c) => ({
            id: c.id,
            case_no: c.case_no,
            title: c.title,
            project_id: c.project_id,
            start_date: c.start_date || null,
            end_date: c.end_date || c.target_date || null,
          }))}
        extensionPolicy={m.extension_policy}
        schedule={schedule.success ? schedule.data : null}
        templates={[]}
      />
    </div>
  );
}
