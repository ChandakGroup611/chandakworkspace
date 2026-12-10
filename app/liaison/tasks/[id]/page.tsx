import React from "react";
import { ErrorState } from "@/components/ui/feedback/States";
import { TaskRecord } from "@/components/liaison/TaskRecord";
import { getLiaisonTask } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getLiaisonTask(id);
  return { title: res.success ? `T-${res.data.task.task_no} ${res.data.task.title} · Chandak Workspace` : "Task · Chandak Workspace" };
}

export default async function LiaisonTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getLiaisonTask(id);
  if (!res.success) return <ErrorState title="Couldn't open this task" message={res.error} />;
  return <TaskRecord detail={res.data} />;
}
