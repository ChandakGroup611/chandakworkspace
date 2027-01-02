import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ViewEditor } from "@/components/hod-meet/ViewEditor";
import { getHodContext, listHodSavedViews } from "@/lib/actions/hod-meet";
import { viewFields } from "../fields";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit view · Leadership Action Meeting · Chandak Workspace" };

export default async function EditHodViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [ctx, views] = await Promise.all([getHodContext(), listHodSavedViews()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!views.success) return <ErrorState message={views.error} />;
  const can = (p: string) => ctx.data.permissions.includes(p as never) || ctx.data.permissions.includes("HOD_MEET_MANAGE");
  const v = views.data.views.find((x) => x.id === id);
  if (!v) return <ErrorState message="This view doesn't exist or isn't shared with you." />;
  if (!v.mine && !can("HOD_MEET_MANAGE")) return <ErrorState message="Only the person who saved this view can change it." />;
  const fields = await viewFields();
  return (
    <div className="w-full pb-6">
      <PageHeader title="Edit view" description={v.name} breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Tasks", href: "/leadership-action-meeting/tasks" }, { label: "Edit view" }]} />
      <ViewEditor mode="edit" id={v.id} fields={fields} initialQuery={v.query} initialName={v.name} initialShared={v.shared} canShare={can("HOD_MEET_PROJECT_EDIT")} />
    </div>
  );
}
