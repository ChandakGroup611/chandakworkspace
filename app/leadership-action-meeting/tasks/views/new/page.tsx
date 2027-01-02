import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ViewEditor } from "@/components/hod-meet/ViewEditor";
import { getHodContext } from "@/lib/actions/hod-meet";
import { viewFields } from "../fields";

export const dynamic = "force-dynamic";
export const metadata = { title: "New view · Leadership Action Meeting · Chandak Workspace" };

export default async function NewHodViewPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getHodContext();
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  const can = (p: string) => ctx.data.permissions.includes(p as never) || ctx.data.permissions.includes("HOD_MEET_MANAGE");
  const fields = await viewFields();
  return (
    <div className="w-full pb-6">
      <PageHeader title="New view" description="Pick the tasks this view shows. It starts from the filters you had open." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Tasks", href: "/leadership-action-meeting/tasks" }, { label: "New view" }]} />
      <ViewEditor mode="new" fields={fields} initialQuery={sp.from || ""} initialName="" initialShared={false} canShare={can("HOD_MEET_PROJECT_EDIT")} />
    </div>
  );
}
