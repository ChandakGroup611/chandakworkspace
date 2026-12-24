import React from "react";
import { ErrorState } from "@/components/ui/feedback/States";
import { TaskRecord } from "@/components/hod-meet/TaskRecord";
import { getHodTask } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await getHodTask(id);
  return { title: `${r.success ? `${r.data.task.code} ${r.data.task.title}` : "Task"} · HOD Meet · Chandak Workspace` };
}

export default async function HodTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getHodTask(id);
  if (!res.success) return <ErrorState message={res.error} />;
  return <TaskRecord data={res.data} />;
}
