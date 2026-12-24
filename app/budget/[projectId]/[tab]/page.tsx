import BudgetLearningGuide from "@/components/budget/BudgetLearningGuide";
import { notFound, redirect } from "next/navigation";
import * as D from "@/lib/budget/data";
import { loadSession } from "../../_components/page-data";
import { Shell, TABS, screenLabel } from "../../_components/shell";
import { createClient } from "@/lib/budget/supabase";
import * as V from "../../_components/views";
import { GetStarted } from "../../_components/start";
import { CreateBudget } from "../../_components/create";
import { BudgetRecord } from "../../_components/budget-record";

export const dynamic = "force-dynamic";

// Browser tab: "Greenairy · Budget details · Chandak Workspace" (was "Organization Budget" everywhere), 1 Dec 2026
export async function generateMetadata({ params }: { params: Promise<{ projectId: string; tab: string }> }) {
  const { projectId, tab } = await params;
  let name = "";
  try {
    const sb = await createClient();
    const { data } = await sb.from("budget_projects").select("name").eq("id", Number(projectId)).maybeSingle();
    name = (data as { name?: string } | null)?.name || "";
  } catch { /* the tab name is a nicety; never block the page */ }
  return { title: `${name ? `${name} · ` : ""}${screenLabel(tab)} · Chandak Workspace` };
}

// One page per screen: /budget/<project>/<screen>?v=<version number>
export default async function BudgetScreen({ params, searchParams }: {
  params: Promise<{ projectId: string; tab: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { projectId, tab } = await params;
  const search = await searchParams;
  if (!TABS.some(([k]) => k === tab)) notFound();
  const { sb, me, block } = await loadSession();
  if (block || !me) return block;
  const [projects, names] = await Promise.all([D.getProjects(sb), D.getMemberNames(sb)]);
  let project = projects.find((p) => String(p.id) === projectId);
  if (!project && projects.length > 0) {
    redirect(`/budget/${projects[0].id}/${tab}${search.v ? `?v=${search.v}` : ""}`);
  }
  if (!project) redirect(`/budget?needProject=${encodeURIComponent(tab)}`);
  const versions = await D.getVersions(sb, project.id);
  const version = versions.find((v) => String(v.number) === search.v) ?? versions[versions.length - 1] ?? null;

  // Enforce explicit tab-level RBAC gate so viewers/unauthorized roles cannot deep-link protected routes
  const canOpenTab = (() => {
    if (tab === "setup") return D.can(me, "project.setup", project.id);
    if (["create", "edit", "start", "entry", "workings", "schedules", "import"].includes(tab)) {
      return (
        D.can(me, "budget.edit", project.id) ||
        D.can(me, "version.open", project.id) ||
        D.can(me, "budget.import", project.id) ||
        D.can(me, "project.setup", project.id)
      );
    }
    if (tab === "incurred") {
      return D.can(me, "cost.enter", project.id) || D.can(me, "cost.import", project.id) || D.can(me, "cost.view", project.id);
    }
    return (
      D.can(me, "budget.view", project.id) ||
      D.can(me, "project.view", project.id) ||
      D.can(me, "report.view", project.id) ||
      D.can(me, "version.view", project.id)
    );
  })();

  if (!canOpenTab) {
    return (
      <Shell me={me} projects={projects} project={project} versions={versions} version={version} tab={tab}>
        <section className="panel">
          <p className="text-sm font-medium text-danger-text">
            Access denied: you do not have permission to open this budget screen for {project.name}.
          </p>
        </section>
      </Shell>
    );
  }

  const ctx: V.Ctx = { sb, me, projects, project, versions, version, names, search };

  // One record, one page: an existing budget is opened on its own page and changed in Edit budget,
  // never in the Create form. /create with a draft open goes to Edit; old "view in form" links go to the page.
  const openDraft = versions.find((x) => x.status === "draft") ?? null;
  if (tab === "create" && search.mode === "view" && search.v) redirect(`/budget/${project.id}/view?v=${search.v}`);
  if (tab === "create" && openDraft && D.canChangeDraft(me, openDraft)) redirect(`/budget/${project.id}/edit?v=${openDraft.number}`);

  let body: React.ReactNode;
  if (tab === "start") body = await GetStarted(ctx);
  else if (tab === "create") body = await CreateBudget(ctx, "create");
  else if (tab === "edit") body = await CreateBudget(ctx, "edit");
  else if (tab === "import") body = await V.ImportTab(ctx);
  else if (tab === "setup") body = await V.Setup(ctx);
  else if (tab === "guide") body = <BudgetLearningGuide projectId={project.id} version={version} />;
  else if (tab === "incurred") body = await V.Incurred(ctx);
  else if (tab === "periods") body = await V.Periods(ctx);
  else if (tab === "budgets") body = await V.BudgetsRegistry(ctx);
  else if (!version) body = D.can(me, "project.setup", project.id) || D.can(me, "version.open", project.id) ? await GetStarted(ctx) : V.NoVersion(ctx);
  else {
    const c = { ...ctx, version };
    body = await ({ view: BudgetRecord, overview: V.Overview, entry: V.Entry, workings: V.Workings, schedules: V.Schedules, line: V.LineView, summary: V.Summary, detail: V.Detail, compare: V.Compare } as Record<string, (c: V.Ctx & { version: D.Version }) => Promise<React.ReactNode>>)[tab](c);
  }
  return <Shell me={me} projects={projects} project={project} versions={versions} version={version} tab={tab}>{body}</Shell>;
}
