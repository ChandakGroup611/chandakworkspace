import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { ErrorState } from "@/components/ui/feedback/States";
import { TaskForm } from "@/components/liaison/TaskForm";
import { getLiaisonContext, getLiaisonLookups, getLiaisonTask, listLiaisonTasks, getLiaisonSettings } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit liaison task · Chandak Workspace" };

export default async function EditLiaisonTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [settings, ctx, res, lookups, tasks] = await Promise.all([getLiaisonSettings(), getLiaisonContext(), getLiaisonTask(id), getLiaisonLookups(), listLiaisonTasks({ status: "all" })]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState title="Couldn't open this task" message={res.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  if (!res.data.can_edit) return <ErrorState title="You cannot edit this task" message="Only its owner, co-owners, creator or a liaison manager can edit it." />;
  const t = res.data.task;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <BackButton fallback={`/liaison/tasks/${t.id}`} />
      <PageHeader title="Edit task" breadcrumbs={[{ label: "Tasks", href: "/liaison/tasks" }, { label: `T-${t.task_no}`, href: `/liaison/tasks/${t.id}` }, { label: "Edit" }]} />
      <TaskForm
        lookups={lookups.data}
        task={t}
        me={ctx.data.userId}
        approvalMandatory={settings.success && settings.data.approval_mandatory}
        canRemoveApproval={res.data.can_approve}
        dependencyOptions={(tasks.success ? tasks.data : []).map((x) => ({ id: x.id, label: `T-${x.task_no} ${x.title}`, project_id: x.project_id }))}
      />
    </div>
  );
}
