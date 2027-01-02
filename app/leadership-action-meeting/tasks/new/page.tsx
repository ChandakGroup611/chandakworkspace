import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TaskForm } from "@/components/hod-meet/TaskForm";
import { getHodLookups, getHodTask } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "New task · Leadership Action Meeting · Chandak Workspace" };

export default async function NewHodTaskPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const lookups = await getHodLookups();
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  const parent = sp.parent ? await getHodTask(sp.parent) : null;
  const projectId = parent?.success ? parent.data.task.project_id : sp.project && lookups.data.projects.some((p) => p.id === sp.project) ? sp.project : "";
  return (
    <div className="w-full pb-6">
      <PageHeader title={parent?.success ? "New sub-task" : "New task"} breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Tasks", href: "/leadership-action-meeting/tasks" }, { label: "New" }]} />
      <TaskForm
        mode="new"
        projects={lookups.data.projects}
        parentLabel={parent?.success ? `${parent.data.task.code} ${parent.data.task.title}` : null}
        place={sp.near && (sp.place === "above" || sp.place === "below") ? { near: sp.near, where: sp.place } : null}
        initial={{
          project_id: projectId || "",
          tasklist_id: parent?.success ? parent.data.task.tasklist_id || "" : sp.list || "",
          parent_task_id: parent?.success ? parent.data.task.id : "",
          title: "",
          description: "",
          status: "Open",
          priority: "None",
          owner_id: "",
          helper_ids: [],
          start_date: "",
          due_date: "",
        }}
      />
    </div>
  );
}
