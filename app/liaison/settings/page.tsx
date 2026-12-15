import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { SettingsClient } from "@/components/liaison/SettingsClient";
import { getLiaisonHolidayImpact, getLiaisonLookups, getLiaisonSettings } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison settings · Chandak Workspace" };

export default async function LiaisonSettingsPage() {
  const [res, impact, lookups] = await Promise.all([getLiaisonSettings(), getLiaisonHolidayImpact(), getLiaisonLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const { can_edit, ...settings } = res.data;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Settings"
        description="Rules that apply to every Liaison project."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Settings" }]}
        actions={
          can_edit ? (
            <Link
              href="/liaison/settings/rbac"
              className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover sm:h-9"
            >
              Access and roles
            </Link>
          ) : undefined
        }
      />
      <SettingsClient settings={settings} canEdit={can_edit} impact={impact.success ? impact.data : []} projects={lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, name: p.name })) : []} />
    </div>
  );
}
