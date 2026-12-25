import React from "react";
import { ErrorState } from "@/components/ui/feedback/States";
import { TaskRecord } from "@/components/hod-meet/TaskRecord";
import { FollowersCard } from "@/components/hod-meet/FollowersCard";
import { FilesPanel } from "@/components/hod-meet/FilesPanel";
import { ChecklistCard, RepeatCard } from "@/components/hod-meet/Checklist";
import { getHodFollowers, getHodLookups, getHodTask, listHodChecklist, listHodFiles } from "@/lib/actions/hod-meet";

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
  const [fol, lookups, filesRes, checkRes] = await Promise.all([getHodFollowers(id), res.data.can.edit ? getHodLookups(res.data.task.project_id) : Promise.resolve(null), listHodFiles({ taskId: id }), listHodChecklist(id)]);
  const followers = fol.success ? (
    <FollowersCard
      taskId={id}
      followers={fol.data.people}
      following={fol.data.following}
      ready={fol.data.ready}
      people={lookups && lookups.success ? lookups.data.people : []}
      canPick={res.data.can.edit}
    />
  ) : null;
  const files = filesRes.success ? (
    <FilesPanel files={filesRes.data.files} ready={filesRes.data.ready} canUpload={filesRes.data.canUpload} projectId={res.data.task.project_id} taskId={id} canRemoveAny={res.data.can.delete} />
  ) : null;
  const checklist = checkRes.success && checkRes.data.ready ? <ChecklistCard taskId={id} items={checkRes.data.items} canTick={checkRes.data.canTick} canEdit={checkRes.data.canEdit} /> : null;
  const repeat = res.data.repeat.ready && !res.data.parent ? <RepeatCard taskId={id} every={res.data.repeat.every} until={res.data.repeat.until} canEdit={res.data.can.edit} /> : null;
  return <TaskRecord data={res.data} followers={followers} files={files} checklist={checklist} repeat={repeat} />;
}
