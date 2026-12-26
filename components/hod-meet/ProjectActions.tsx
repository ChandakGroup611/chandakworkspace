"use client";

import React, { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { promptAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { addHodTaskList, saveHodGroup } from "@/lib/actions/hod-meet";

export function AddTaskListButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        const name = await promptAction({ title: "Add task list", label: "Task list name", placeholder: "For example: Approvals", confirmLabel: "Add" });
        if (!name) return;
        start(async () => {
          const r = await addHodTaskList(projectId, name);
          if (!r.success) return showActionError(r.error);
          toast.success("Task list added");
          router.refresh();
        });
      }}
      className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9"
    >
      Add task list
    </button>
  );
}

export function GroupButton({ id, name }: { id?: string; name?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        const v = await promptAction({ title: id ? "Rename group" : "Add project group", label: "Group name", defaultValue: name, confirmLabel: id ? "Save" : "Add" });
        if (!v) return;
        start(async () => {
          const r = await saveHodGroup(id || null, v);
          if (!r.success) return showActionError(r.error);
          toast.success(id ? "Group renamed" : "Group added");
          router.refresh();
        });
      }}
      className={id ? "text-[12.5px] font-medium text-primary hover:underline" : "inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9"}
    >
      {id ? "Rename" : "Add group"}
    </button>
  );
}
