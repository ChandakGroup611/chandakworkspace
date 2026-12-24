import { checkServerPermission } from "@/lib/permissions";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getVisibleWorkspaces } from "@/lib/repositories/workspaces";
import TransferTasksClient from "./Client"; 
import ChandakLoader from "@/components/ui/ChandakLoader";
import { AccessRestricted } from "@/components/errors/AccessRestricted";

export const dynamic = 'force-dynamic';

export default async function TransferTasksPage() {
  const canAccess = await checkServerPermission("TASKS_TRANSFER_VIEW");
  if (!canAccess) {
    return (
      <AccessRestricted
        requiredRole="Workspace Admin"
        requiredPermission="TASKS_TRANSFER_VIEW"
        moduleName="Workspaces"
      />
    );
  }

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <div>Unauthorised</div>;

  // Fetch workspaces the user can access
  const workspaces = await getVisibleWorkspaces(user.id);

  // Fetch all tasks the user can access
  // In a real scenario, this would likely be paginated or limited, but for bulk transfer we fetch what we can
  const { data: tasks, error } = await supabase
    .from('tasks')
    .select(`
      id,
      subject,
      task_code,
      description,
      workspace_id,
      parent_task_id,
      status:status_master(status_name, status_code),
      priority:priority_master(priority_name, priority_code),
      created_at,
      assigned_to,
      owner_id,
      workspace:workspaces!tasks_workspace_id_fkey(workspace_name, workspace_code)
    `)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false });

  if (error) {
    console.error("Error fetching tasks for transfer:", error);
  }

  // Fetch ONLY active users granted TASK_WORKFLOW module access for assignee dropdowns
  const { getModuleScopedUsers } = await import("@/lib/permissions/module-users");
  const allUsers = await getModuleScopedUsers("TASK_WORKFLOW");

  // Fetch workspace members to know who is in what workspace
  const { data: wsMembers } = await supabase
    .from('workspace_members')
    .select('workspace_id, user_id, role');

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-col space-y-2">
        <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading ">Transfer tasks</h1>
        <p className="text-sm text-muted">
          Bulk move tasks between workspaces and reassign owners or watchers if needed.
        </p>
      </div>

      <Suspense fallback={<div className="flex h-64 items-center justify-center"><ChandakLoader size="md" title="Loading transfer console…" /></div>}>
        <TransferTasksClient 
          initialTasks={tasks || []} 
          workspaces={workspaces || []} 
          allUsers={allUsers || []}
          wsMembers={wsMembers || []}
        />
      </Suspense>
    </div>
  );
}
