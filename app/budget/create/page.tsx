import Link from "next/link";
import * as D from "@/lib/budget/data";
import { dmy } from "@/lib/budget/format";
import { CreateBudgetProjectPicker, type ProjectBudgetOption } from "../_components/CreateBudgetProjectPicker";
import { loadSession } from "../_components/page-data";
import { Shell } from "../_components/shell";

export const dynamic = "force-dynamic";

function budgetLabel(versionNumber: number): string {
  return versionNumber <= 1 ? "Original budget" : `Revision R${versionNumber - 1}`;
}

function optionFor(
  me: D.Me,
  p: D.Project,
  versions: D.Version[],
  towerCount: number
): ProjectBudgetOption | null {
  const open = versions.find((v) => v.status !== "approved") ?? null;
  const approved = versions.filter((v) => v.status === "approved").pop() ?? null;
  const next = Math.max(0, ...versions.map((v) => v.number)) + 1;
  const canOpen = D.can(me, "version.open", p.id);

  if (open?.status === "in_review") {
    const lbl = budgetLabel(open.number);
    return {
      id: p.id,
      name: p.name,
      code: p.code,
      location: p.location,
      towerCount,
      tone: "locked",
      label: `${lbl} under sign-off`,
      detail: `As on ${dmy(open.as_on)}. Figures are locked until it is approved or taken back.`,
      cta: "View sign-off",
      href: `/budget/${p.id}/overview?v=${open.number}`,
    };
  }
  if (open) {
    if (!D.canChangeDraft(me, open) && !D.can(me, "budget.edit", p.id)) return null;
    const lbl = budgetLabel(open.number);
    return {
      id: p.id,
      name: p.name,
      code: p.code,
      location: p.location,
      towerCount,
      tone: "draft",
      label: `${lbl} draft in progress`,
      detail: `As on ${dmy(open.as_on)}. Pick up where you left off.`,
      cta: open.number <= 1 ? "Continue draft" : `Continue R${open.number - 1}`,
      href: D.canChangeDraft(me, open)
        ? `/budget/${p.id}/create`
        : `/budget/${p.id}/entry?v=${open.number}&mode=form`,
    };
  }
  if (!canOpen) return null;
  if (approved) {
    const approvedLbl = budgetLabel(approved.number);
    const nextRevNo = next - 1;
    return {
      id: p.id,
      name: p.name,
      code: p.code,
      location: p.location,
      towerCount,
      tone: "next",
      label: `${approvedLbl} approved`,
      detail: `Start Revision R${nextRevNo} from ${approvedLbl}'s figures so you only change what moved.`,
      cta: `Create revision R${nextRevNo}`,
      href: `/budget/${p.id}/create`,
    };
  }
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    location: p.location,
    towerCount,
    tone: "new",
    label: "No budget yet",
    detail: "Create the original budget for this project.",
    cta: "Create budget",
    href: `/budget/${p.id}/create`,
  };
}

export const metadata = { title: "Create budget · Chandak Workspace" };

export default async function CreateBudgetHome() {
  const { sb, me, block } = await loadSession();
  if (block || !me) return block;
  const [projects, versions, towersRes] = await Promise.all([
    D.getProjects(sb),
    D.getVersions(sb),
    sb.from("budget_subprojects").select("project_id"),
  ]);
  const towerCounts = new Map<number, number>();
  for (const row of towersRes.data ?? []) {
    const pid = Number(row.project_id);
    towerCounts.set(pid, (towerCounts.get(pid) ?? 0) + 1);
  }

  const options = projects
    .map((p) =>
      optionFor(
        me,
        p,
        versions.filter((v) => v.project_id === p.id),
        towerCounts.get(p.id) ?? 0
      )
    )
    .filter((x): x is ProjectBudgetOption => x !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Shell me={me} projects={projects} project={null} versions={[]} version={null} tab="create">
      <section className="panel guide-head cb-head">
        <div>
          <h2 className="sr-only">Create budget</h2>
          <p className="sub">
            Select a project below to create its budget or start a new revision for the next cycle.
          </p>
        </div>
        <ol className="cb-how" aria-label="How it works">
          <li><span aria-hidden>1</span>Select the project</li>
          <li><span aria-hidden>2</span>Fill the guided steps: details, areas, towers, budget lines, GST, review</li>
          <li><span aria-hidden>3</span>Save as draft, then send for sign-off</li>
        </ol>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Select a project</h2>
        </div>
        <CreateBudgetProjectPicker options={options} hasAnyProjects={projects.length > 0} />
      </section>

      <p className="note">
        Already have the budget in a detail budget workbook?{" "}
        <Link href="/budget/import">Import it from Excel</Link> instead. Typed and imported figures land in the same draft.
      </p>
    </Shell>
  );
}
