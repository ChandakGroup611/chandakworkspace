import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { fmtDateTime } from "@/components/hod-meet/bits";
import { getHodLookups, listHodFeedAll } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Feed · Leadership Action Meeting · Chandak Workspace" };

const KIND_LABEL = { post: "Project post", update: "Task update", change: "Change" } as const;

export default async function HodFeedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_FEED_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const [res, lookups] = await Promise.all([listHodFeedAll({ project: sp.project, kind: sp.kind, before: sp.before }), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const q = (sp.q || "").trim().toLowerCase();
  const items = q ? res.data.filter((f) => `${f.who} ${f.text} ${f.project_name} ${f.task?.code || ""} ${f.task?.title || ""}`.toLowerCase().includes(q)) : res.data;
  const older = res.data.length >= 80 ? res.data[res.data.length - 1].at : null;
  const keep = new URLSearchParams(Object.entries({ project: sp.project, kind: sp.kind, q: sp.q }).filter(([, v]) => v) as [string, string][]);
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader title="Feed" description="Project posts, task updates and changes from every project you can see, newest first." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Feed" }]} />
      <ListFilters
        compact
        action="/leadership-action-meeting/feed"
        search={sp.q}
        searchPlaceholder="Search people, tasks or text"
        resultLabel={`${items.length} item${items.length === 1 ? "" : "s"}`}
        fields={[
          { name: "kind", label: "Show", type: "select", value: sp.kind, anyLabel: "Everything", options: [{ id: "post", label: "Project posts" }, { id: "update", label: "Task updates" }, { id: "change", label: "Changes" }] },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
        ]}
      />
      {items.length === 0 ? (
        <EmptyState title="Nothing here yet" description="Updates and changes show here as people work on tasks." />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm">
          {items.map((f) => (
            <li key={f.key} className="px-4 py-3 text-[13.5px]">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-medium">{f.who}</span>
                <span className="text-[12px] text-muted">{KIND_LABEL[f.kind]} · {fmtDateTime(f.at)}</span>
              </div>
              <div className="mt-0.5 text-[12.5px] text-subtle">
                <Link href={`/leadership-action-meeting/projects/${f.project_id}${f.kind === "post" ? "?tab=feed" : ""}`} className="hover:underline">{f.project_name}</Link>
                {f.task && (
                  <>
                    {" · "}
                    <Link href={`/leadership-action-meeting/tasks/${f.task.id}`} className="hover:underline">{f.task.code} {f.task.title}</Link>
                  </>
                )}
              </div>
              <p className={`mt-1 line-clamp-4 whitespace-pre-line ${f.kind === "change" ? "text-subtle" : "text-foreground"}`}>{f.text}</p>
            </li>
          ))}
        </ul>
      )}
      {older && (
        <div className="flex justify-center">
          <Link href={`/leadership-action-meeting/feed?${keep.toString() ? `${keep.toString()}&` : ""}before=${encodeURIComponent(older)}`} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-4 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">Older items</Link>
        </div>
      )}
    </div>
  );
}
