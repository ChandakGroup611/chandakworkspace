import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { TaskForm } from "@/components/liaison/TaskForm";
import { getLiaisonContext, getLiaisonLookups, listLiaisonTasks, getLiaisonSettings } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "New liaison task · Chandak Workspace" };

export default async function NewLiaisonTaskPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [settings, ctx, lookups, tasks] = await Promise.all([getLiaisonSettings(), getLiaisonContext(), getLiaisonLookups(), listLiaisonTasks({ status: "open" })]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  if (!ctx.data.permissions.includes("LIAISON_TASK_CREATE") && !ctx.data.permissions.includes("LIAISON_MANAGE")) {
    return <EmptyState kind="empty" title="Your role cannot add tasks" description="Ask your liaison manager to add it, or to change your role." />;
  }
  if (!lookups.data.projects.length) {
    return <EmptyState title="No projects yet" description="Add a project in Masters first, or ask to be given access to one." />;
  }
  return (
    <div className="mx-auto max-w-6xl space-y-3 pb-6">
      <PageHeader
        title="New task"
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Tasks", href: "/liaison/tasks" }, { label: "New task" }]}
        actions={<BackButton fallback="/liaison/tasks" />}
      />
      <TaskForm
        lookups={lookups.data}
        task={null}
        me={ctx.data.userId}
        approvalMandatory={settings.success && settings.data.approval_mandatory}
        defaults={{ project_id: sp.project, case_id: sp.case, stage_id: sp.stage }}
        dependencyOptions={(tasks.success ? tasks.data : []).map((t) => ({ id: t.id, label: `T-${t.task_no} ${t.title}`, project_id: t.project_id }))}
      />
    </div>
  );
}
