import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ApprovalsTable } from "@/components/hod-meet/Approvals";
import { getHodLookups, listHodApprovals } from "@/lib/actions/hod-meet";
import { APPROVAL_STAGES } from "@/lib/hod-meet/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approvals · Leadership Action Meeting · Chandak Workspace" };

export default async function HodApprovalsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_APPROVALS_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const [res, lookups] = await Promise.all([listHodApprovals({ project: sp.project, stage: sp.stage, due: sp.due }), getHodLookups(sp.project || null)]);
  if (!res.success) return <ErrorState message={res.error} />;
  const l = lookups.success ? lookups.data : { projects: [], people: [] };
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Approvals" description="RERA, CC, OC and other statutory approvals for each project, with expected dates and validity." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Approvals" }]} />
      {!res.data.ready ? (
        <p className="text-[13px] text-muted">The approval tracker is not set up in the database yet.</p>
      ) : (
        <>
          <ListFilters
            action="/leadership-action-meeting/approvals"
            resultLabel={`${res.data.rows.length} approval${res.data.rows.length === 1 ? "" : "s"}`}
            fields={[
              { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: l.projects.map((p) => ({ id: p.id, label: p.name })) },
              { name: "stage", label: "Stage", type: "select", value: sp.stage, anyLabel: "Any stage", options: [{ id: "open", label: "Still pending" }, ...APPROVAL_STAGES.map((s) => ({ id: s, label: s }))] },
              { name: "due", label: "Flag", type: "select", value: sp.due, anyLabel: "Any", options: [{ id: "late", label: "Past expected date" }, { id: "expiring", label: "Expiring in 60 days or expired" }] },
            ]}
          />
          <ApprovalsTable rows={res.data.rows} canEdit={res.data.canEdit} projects={l.projects.map((p) => ({ id: p.id, name: p.name }))} people={l.people} defaultProject={sp.project} />
          {!sp.project && res.data.canEdit && <p className="text-[12.5px] text-muted">Pick a project in the filter to choose owners from that project&apos;s people.</p>}
        </>
      )}
    </div>
  );
}
