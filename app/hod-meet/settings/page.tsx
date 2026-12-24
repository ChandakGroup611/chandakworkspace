import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { SettingsForm } from "@/components/hod-meet/SettingsForm";
import { WorkingDaysSettings } from "@/components/hod-meet/WorkingDaysSettings";
import { getHodCalendarSettings, getHodSettings } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "HOD Meet settings · Chandak Workspace" };

export default async function HodSettingsPage() {
  const [res, cal] = await Promise.all([getHodSettings(), getHodCalendarSettings()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const { can_edit, ...s } = res.data;
  return (
    <div className="w-full pb-6">
      <PageHeader
        title="Settings"
        breadcrumbs={[{ label: "HOD Meet", href: "/hod-meet" }, { label: "Settings" }]}
        actions={can_edit ? <Link href="/hod-meet/settings/rbac" className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">Access and roles</Link> : undefined}
      />
      <SettingsForm initial={s} canEdit={can_edit} />
      {cal.success && <WorkingDaysSettings data={cal.data} />}
    </div>
  );
}
