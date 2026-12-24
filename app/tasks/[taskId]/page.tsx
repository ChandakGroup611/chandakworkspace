import { ShieldAlert } from "lucide-react";
import TaskExecutionController from "@/components/tasks/TaskExecutionController";
import { getTaskDetails, getTaskStatuses, getDepartments } from "@/lib/actions/tasks";
import { notFound } from "next/navigation";

interface TaskPageProps {
  params: Promise<{
    taskId: string;
  }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function TaskDetailsPage({ params, searchParams }: TaskPageProps) {
  const { taskId } = await params;
  const sp = await searchParams;
  const isViewMode = sp?.mode === 'view';
  let task;
  let statuses: any[] = [];
  let departments: any[] = [];
  let priorities: any[] = [];

  try {
    const { fetchPriorities } = await import("@/lib/actions/workspaces");
    task = await getTaskDetails(taskId);
    if (task && !task.error) {
      [statuses, departments, priorities] = await Promise.all([
        getTaskStatuses(task.workspace_id || null),
        getDepartments(),
        fetchPriorities(),
      ]);
    }
  } catch (error) {
    task = null;
  }

  if (!task || task.error) {
    notFound();
  }

  const { hasPermission } = await import("@/lib/permissions");
  const { cookies } = await import("next/headers");
  const { createClient } = await import("@/utils/supabase/server");

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();

  const isSuperAdmin = user ? await hasPermission(user.id, "SUPER_ADMIN") : false;
  const isTaskAssigneeOrOwner = user ? (task.assigned_to === user.id || task.owner_id === user.id) : false;
  const isExecutor = user ? (task.task_assignees?.some((a: any) => a.id === user.id)) : false;
  const canManageClosedTask = isSuperAdmin || isTaskAssigneeOrOwner;

  const isClosed = task.status?.is_closed === true;
  const isFrozen = isClosed && !canManageClosedTask;
  const effectiveReadOnly = isViewMode || isFrozen;
  const canEditTitle = !effectiveReadOnly && (isSuperAdmin || isTaskAssigneeOrOwner || isExecutor);

  return (
    <div className="space-y-5 pb-6 pt-2">

      <div className="space-y-5">

        <div className="w-full">
          {isFrozen && (
            <div role="status" className="mb-4 flex items-start gap-3 rounded-md border border-warning-border bg-warning-soft p-4">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning-text" aria-hidden />
              <div>
                <h4 className="text-[13.5px] font-semibold text-warning-text">This task is closed and locked</h4>
                <p className="mt-1 text-[13px] text-warning-text">
                  Only a super admin or the task owner can edit or reopen it.
                </p>
              </div>
            </div>
          )}
          <TaskExecutionController
            taskId={taskId}
            initialTask={task}
            initialStatuses={statuses}
            initialDepartments={departments}
            initialPriorities={priorities}
            readOnly={effectiveReadOnly}
          />
        </div>
      </div>
    </div>
  );
}
