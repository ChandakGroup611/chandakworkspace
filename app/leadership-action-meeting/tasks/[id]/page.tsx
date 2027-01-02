import React, { cache } from "react";
import { ErrorState } from "@/components/ui/feedback/States";
import { TaskRecord } from "@/components/hod-meet/TaskRecord";
import { FollowersCard } from "@/components/hod-meet/FollowersCard";
import { FilesPanel } from "@/components/hod-meet/FilesPanel";
import { ChecklistCard, RepeatCard } from "@/components/hod-meet/Checklist";
import { DependenciesCard } from "@/components/hod-meet/Dependencies";
import { PhotosCard } from "@/components/hod-meet/Photos";
import { CustomFieldsCard } from "@/components/hod-meet/CustomFields";
import { RemindersCard } from "@/components/hod-meet/Reminders";
import { getHodDependencies, getHodFollowers, getHodLookups, getHodTask, getHodSetup, listHodChecklist, listHodFiles, listHodPhotos, listHodReminders, listHodTasks } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";

// the title and the page both need the record: load it once per request
const load = cache(getHodTask);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await load(id);
  return { title: `${r.success ? `${r.data.task.code} ${r.data.task.title}` : "Task"} · Leadership Action Meeting · Chandak Workspace` };
}

export default async function HodTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await load(id);
  if (!res.success) return <ErrorState message={res.error} />;
  const [fol, lookups, filesRes, checkRes, depRes, photoRes, setupRes, remRes, sibRes] = await Promise.all([
    getHodFollowers(id),
    res.data.can.edit ? getHodLookups(res.data.task.project_id) : Promise.resolve(null),
    listHodFiles({ taskId: id }),
    listHodChecklist(id),
    getHodDependencies(id),
    listHodPhotos(id),
    getHodSetup(),
    listHodReminders(id),
    listHodTasks({ project: res.data.task.project_id, status: "all" }),
  ]);
  const siblings = sibRes.success
    ? sibRes.data.map((s) => ({
        id: s.id,
        code: s.code,
        title: s.title,
        status: s.status,
        priority: s.priority,
        owner_name: s.owner_name,
        legacy_owner_names: s.legacy_owner_names,
        due_date: s.due_date,
        work_days: s.work_days,
        tasklist_name: s.tasklist_name,
      }))
    : [];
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
  const deps =
    depRes.success && depRes.data.ready && (depRes.data.canEdit || depRes.data.waitsFor.length || depRes.data.blocks.length) ? (
      <DependenciesCard taskId={id} waitsFor={depRes.data.waitsFor} blocks={depRes.data.blocks} options={depRes.data.options} canEdit={depRes.data.canEdit} />
    ) : null;
  const photos = photoRes.success && photoRes.data.ready ? <PhotosCard taskId={id} photos={photoRes.data.photos} canAdd={photoRes.data.canAdd} /> : null;
  const more = setupRes.success && setupRes.data.customFields.length ? <CustomFieldsCard taskId={id} fields={setupRes.data.customFields} values={res.data.task.custom || {}} canEdit={res.data.can.edit || res.data.can.due} /> : null;
  const reminders = remRes.success && remRes.data.ready ? <RemindersCard taskId={id} reminders={remRes.data.reminders} due={res.data.task.due_date} /> : null;
  return <TaskRecord data={res.data} siblings={siblings} followers={followers} files={files} checklist={checklist} repeat={repeat} deps={deps} photos={photos} more={more} reminders={reminders} />;
}
