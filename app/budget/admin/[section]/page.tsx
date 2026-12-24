import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import * as D from "@/lib/budget/data";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { AccessSettings, FieldSettings } from "../../_components/admin";
import { MastersSettings } from "../../_components/masters";
import { loadSession } from "../../_components/page-data";
import { MasterNav, Notice, Shell } from "../../_components/shell";

export const dynamic = "force-dynamic";

// Settings: /budget/admin/access (right access.manage) and /budget/admin/fields (right fields.manage).
export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const t = section === "access" ? "Budget access and roles" : section === "fields" ? "Budget custom fields" : "Budget masters";
  return { title: `${t} · Chandak Workspace` };
}

export default async function Settings({ params, searchParams }: { params: Promise<{ section: string }>; searchParams?: Promise<Record<string, string | undefined>> }) {
  const { section } = await params;
  const sp = searchParams ? await searchParams : {};
  if (section !== "access" && section !== "fields" && section !== "masters") notFound();
  const { sb, me, block } = await loadSession();
  if (block || !me) return block;
  const projects = await D.getProjects(sb);
  const cookieStore = await cookies();
  const activeProjectId = cookieStore.get("active_budget_project")?.value;
  const currentProject = projects.find((p) => String(p.id) === activeProjectId) ?? projects[0] ?? null;

  let body: React.ReactNode;
  if (section === "access") {
    if (!D.can(me, "access.manage")) body = <Notice>You do not have the right to manage access.</Notice>;
    else {
      const [access, depts, names] = await Promise.all([D.getAccess(sb), D.getDepartments(sb), D.getMemberNames(sb)]);
      const memberIds = Array.from(new Set(access.members.map((m) => m.user_id).filter(Boolean)));
      const { data: assignedProfiles } = memberIds.length
        ? await supabaseAdmin.from("user_master").select("id, full_name, email").in("id", memberIds)
        : { data: [] as { id: string; full_name: string | null; email: string | null }[] };
      const profileById = new Map((assignedProfiles || []).map((u) => [u.id, u]));
      const members = access.members
        .map((m) => {
          const prof = profileById.get(m.user_id);
          return {
            ...m,
            name: names[m.user_id] ?? prof?.full_name ?? "Member",
            email: prof?.email ?? null,
          };
        })
        .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
      body = <AccessSettings permissions={access.permissions} roles={access.roles} members={members}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))} departments={depts.map((d) => ({ id: d.id, name: d.name }))} me={me.user_id} isSuperAdmin={Boolean(me.is_super_admin || me.role === 'Super Administrator' || me.role_id === 1)} />;
    }
  } else if (section === "masters") {
    if (!D.can(me, "project.view")) body = <Notice>You do not have access to the budget masters.</Notice>;
    else {
      const [projectsList, towersList, depts, summary, gst, headsList, vendorsList, buildingTypes] = await Promise.all([
        D.getProjects(sb),
        D.getAllTowers(sb),
        D.getDepartments(sb),
        sb.from("budget_summary_template").select("category, subcategory, category_sort, subcategory_sort").order("category_sort").order("subcategory_sort"),
        sb.from("budget_gst_rules").select("id, name, rate_pct, share_pct, sort, active").order("sort").order("name"),
        D.getAllHeads(sb),
        D.getVendors(sb),
        D.getBuildingTypes(sb),
      ]);
      const used = (id: number) => headsList.filter((h) => h.department_id === id).length;
      const cats = new Set(((summary.data ?? []) as { category: string }[]).map((r) => r.category)).size;
      const tabs = [
        { key: "projects", label: "Projects", href: "/budget/admin/masters?section=projects", count: projectsList.length, hint: "All development projects with codes, financial calendars, and locations." },
        { key: "towers", label: "Towers & buildings", href: "/budget/admin/masters?section=towers", count: towersList.length, hint: "Towers, wings, and subprojects across all projects with areas and building types." },
        { key: "building-types", label: "Building types", href: "/budget/admin/masters?section=building-types", count: buildingTypes.length, hint: "Corporate building types that determine construction summary grouping and allocation logic." },
        { key: "departments", label: "Departments", href: "/budget/admin/masters?section=departments", count: depts.length, hint: "Shared by every project. Each department rolls into one category of the Project Budget Summary." },
        { key: "cost-heads", label: "Cost heads", href: "/budget/admin/masters?section=cost-heads", count: headsList.length, hint: "Master line items (category & sub-category) mapped to departments and summary rows." },
        { key: "summary", label: "Summary categories", href: "/budget/admin/masters?section=summary", count: cats, hint: "Category and sub-category rows of the Project Budget Summary, in report order." },
        { key: "gst", label: "GST rules", href: "/budget/admin/masters?section=gst", count: (gst.data ?? []).length, hint: "GST rules = rate % × eligible share %. Picked when adding a GST cost head." },
        { key: "vendors", label: "Vendors", href: "/budget/admin/masters?section=vendors", count: vendorsList.length, hint: "Approved vendor directory used for recording and tracking contractor and supplier bills." },
      ];
      const validKeys = tabs.map((t) => t.key);
      const ms = (validKeys.includes(sp.section ?? "") ? sp.section : "projects") as any;
      body = (
        <>
          <MasterNav label="Budget masters" items={tabs} active={ms} />
          <MastersSettings
            section={ms}
            editable={D.can(me, "project.setup")}
            projects={projectsList}
            towers={towersList}
            departments={depts.map((d) => ({ ...d, heads: used(d.id) }))}
            heads={headsList}
            summary={(summary.data ?? []) as any}
            gst={(gst.data ?? []) as any}
            vendors={vendorsList}
            buildingTypes={buildingTypes}
          />
        </>
      );
    }
  } else if (!D.can(me, "fields.manage")) body = <Notice>You do not have the right to change custom fields.</Notice>;
  else {
    const [fields, access] = await Promise.all([D.getAllCustomFields(sb), D.getAccess(sb)]);
    body = <FieldSettings fields={fields} projects={projects.map((p) => ({ id: p.id, name: p.name }))} permissions={access.permissions} />;
  }
  return <Shell me={me} projects={projects} project={currentProject} versions={[]} version={null} tab={section}>{body}</Shell>;
}
