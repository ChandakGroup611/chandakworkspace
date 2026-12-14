import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { SettingsClient } from "@/components/liaison/SettingsClient";
import { getLiaisonSettings } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison settings · Chandak Workspace" };

export default async function LiaisonSettingsPage() {
  const res = await getLiaisonSettings();
  if (!res.success) return <ErrorState message={res.error} />;
  const { can_edit, ...settings } = res.data;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 pb-6">
      <PageHeader
        title="Settings"
        description="Rules that apply to every Liaison project."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Settings" }]}
        actions={can_edit ? <Link href="/liaison/settings/rbac" className="text-[13.5px] font-medium text-primary hover:underline">Access and roles</Link> : undefined}
      />
      <SettingsClient settings={settings} canEdit={can_edit} />
    </div>
  );
}
