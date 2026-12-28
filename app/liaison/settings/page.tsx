import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { SettingsClient } from "@/components/liaison/SettingsClient";
import { ReportSchedulesClient } from "@/components/liaison/ReportSchedulesClient";
import { getLiaisonContext, getLiaisonHolidayImpact, getLiaisonLookups, getLiaisonSettings } from "@/lib/actions/liaison";
import { getLiaisonExtendedSettings, listLiaisonWorkflows } from "@/lib/actions/liaison-daily";
import { DEFAULT_EXTENDED_SETTINGS } from "@/lib/liaison/constants";
import { listLiaisonReportSchedules } from "@/lib/actions/liaison-reports";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison settings · Chandak Workspace" };

export default async function LiaisonSettingsPage() {
  await requireLiaisonPage("LIAISON_SETTINGS_VIEW");
  const [res, extRes, wfRes, impact, lookups, reports, ctx] = await Promise.all([
    getLiaisonSettings(),
    getLiaisonExtendedSettings(),
    listLiaisonWorkflows(),
    getLiaisonHolidayImpact(),
    getLiaisonLookups(),
    listLiaisonReportSchedules(),
    getLiaisonContext(),
  ]);
  if (!res.success) return <ErrorState message={res.error} />;
  const { can_edit, ...settings } = res.data;
  const canManageAccess = ctx.success && ctx.data.permissions.includes("LIAISON_MANAGE");
  const projects = lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, name: p.name })) : [];
  const people = lookups.success ? lookups.data.people.map((p) => ({ id: p.id, name: p.name, email: p.email })) : [];
  const reportLookups = lookups.success
    ? {
        people,
        projects: lookups.data.projects.map((p) => ({ id: p.id, label: p.name })),
        cases: lookups.data.cases.map((c) => ({ id: c.id, label: `${c.case_no} · ${c.title}`, project_id: c.project_id })),
      }
    : undefined;

  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Settings"
        description="Rules, approval workflows, capacity targets, working days and alerts for Liaison Tracker."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Settings" }]}
        actions={
          canManageAccess ? (
            <Link
              href="/liaison/settings/rbac"
              className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover sm:h-9"
            >
              Access and roles
            </Link>
          ) : undefined
        }
      />
      <SettingsClient
        settings={settings}
        extendedSettings={extRes.success ? extRes.data : DEFAULT_EXTENDED_SETTINGS}
        workflows={wfRes.success ? wfRes.data : []}
        canEdit={can_edit}
        canManageAccess={canManageAccess}
        impact={impact.success ? impact.data : []}
        projects={projects}
        people={people}
        emailReportsNode={
          reports.success && reportLookups ? (
            <ReportSchedulesClient schedules={reports.data.schedules} me={reports.data.me} lookups={reportLookups} />
          ) : null
        }
      />
    </div>
  );
}
