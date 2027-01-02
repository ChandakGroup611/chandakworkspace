import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TeamsList } from "@/components/hod-meet/Teams";
import { getHodLookups, listHodTeams } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Teams · Leadership Action Meeting · Chandak Workspace" };

export default async function HodTeamsPage() {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_TEAMS_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const [res, lookups] = await Promise.all([listHodTeams(), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const l = lookups.success ? lookups.data : { projects: [], people: [] };
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Teams" description="Groups of people, with a lead and the projects they work on. Filter tasks by team from here." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Teams" }]} />
      {!res.data.ready ? <p className="text-[13px] text-muted">Teams are not set up in the database yet.</p> : <TeamsList teams={res.data.teams} canEdit={res.data.canEdit} people={l.people} projects={l.projects.map((p) => ({ id: p.id, name: p.name }))} />}
    </div>
  );
}
