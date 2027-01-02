import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TaskForm } from "@/components/hod-meet/TaskForm";
import { getHodLookups, getHodTask } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit task · Leadership Action Meeting · Chandak Workspace" };

export default async function EditHodTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [res, lookups] = await Promise.all([getHodTask(id), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  if (!res.data.can.edit) return <ErrorState title="You can't edit this task" message="Ask a project manager for edit access, or post an update on the task." />;
  const t = res.data.task;
  return (
    <div className="w-full pb-6">
      <PageHeader title={`Edit ${t.code}`} breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: t.code, href: `/leadership-action-meeting/tasks/${t.id}` }, { label: "Edit" }]} />
      <TaskForm
        mode="edit"
        taskId={t.id}
        projects={lookups.data.projects}
        parentLabel={res.data.parent ? `${res.data.parent.code} ${res.data.parent.title}` : null}
        initial={{
          project_id: t.project_id,
          tasklist_id: t.tasklist_id || "",
          parent_task_id: t.parent_task_id || "",
          title: t.title,
          description: t.description || "",
          status: t.status,
          priority: t.priority,
          owner_id: t.owner_id || "",
          helper_ids: t.helper_ids,
          start_date: t.start_date || "",
          due_date: t.due_date || "",
          original_due_date: t.original_due_date || null,
          weight: t.weight ?? 1,
          tags: t.tags || [],
          completion_pct: t.completion_pct ?? null,
          follow_up: !!t.follow_up,
          team_id: t.team_id || null,
        }}
      />
    </div>
  );
}
