import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { SettingsForm } from "@/components/hod-meet/SettingsForm";
import { WorkingDaysSettings } from "@/components/hod-meet/WorkingDaysSettings";
import { MastersSettings } from "@/components/hod-meet/MastersSettings";
import { BackupCard } from "@/components/hod-meet/BackupButton";
import { ReasonTypesSettings } from "@/components/hod-meet/ReasonTypesSettings";
import { SetupSettings } from "@/components/hod-meet/SetupSettings";
import { MyAlerts } from "@/components/hod-meet/MyAlerts";
import { SettingsSections } from "@/components/hod-meet/SettingsSections";
import { EmailRules } from "@/components/hod-meet/EmailRules";
import { getHodCalendarSettings, getHodMasters, getHodReasonTypes, getHodMyPrefs, getHodSettings, getHodSetup, listHodEmailRules } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leadership Action Meeting settings · Chandak Workspace" };

export default async function HodSettingsPage() {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_SETTINGS_VIEW"], noAccessModuleCode: "HOD_MEET" });
  const [res, cal, reasons, masters, setup, mine, rules] = await Promise.all([getHodSettings(), getHodCalendarSettings(), getHodReasonTypes(), getHodMasters(), getHodSetup(), getHodMyPrefs(), listHodEmailRules()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const { can_edit, ...s } = res.data;
  return (
    <div className="w-full pb-6">
      <PageHeader
        title="Settings"
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Settings" }]}
        actions={can_edit ? <Link href="/leadership-action-meeting/settings/rbac" className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">Access and roles</Link> : undefined}
      />
      <SettingsSections
        sections={[
          ...(mine.success ? [{ id: "alerts", title: "My alerts", hint: "What you hear about, and how often", content: <MyAlerts prefs={mine.data} /> }] : []),
          { id: "general", title: "General", hint: "Module-wide rules", content: <SettingsForm initial={s} canEdit={can_edit} /> },
          ...(rules.success ? [{ id: "email-rules", title: "Email alerts", hint: "Build your own: what to watch, which tasks, who gets it, what it shows and when", content: <EmailRules rules={rules.data.rules} people={rules.data.people} projects={rules.data.projects} emailOn={rules.data.emailOn} ready={rules.data.ready} /> }] : []),
          ...(cal.success ? [{ id: "calendar", title: "Working days and holidays", content: <WorkingDaysSettings data={cal.data} /> }] : []),
          ...(reasons.success ? [{ id: "reasons", title: "Reasons for moving a due date", content: <ReasonTypesSettings key={reasons.data.types.join("|")} types={reasons.data.types} ready={reasons.data.ready} canEdit={reasons.data.canEdit} /> }] : []),
          ...(masters.success ? [{ id: "lists", title: "Statuses, priorities and alerts", content: <MastersSettings data={masters.data} /> }] : []),
          ...(setup.success ? [{ id: "setup", title: "Project stages and custom fields", content: <SetupSettings stages={setup.data.stages} customFields={setup.data.customFields} canEdit={setup.data.canEdit} /> }] : []),
          ...(reasons.success && reasons.data.canEdit ? [{ id: "backup", title: "Backup", content: <BackupCard /> }] : []),
        ]}
      />
    </div>
  );
}
