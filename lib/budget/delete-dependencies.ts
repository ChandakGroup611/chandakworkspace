"use server";

import { revalidatePath } from "next/cache";
import { versionShort } from "./format";
import { getEffectiveClient } from "./supabase";

export type BudgetEntityType =
  | "project"
  | "tower"
  | "department"
  | "cost_head"
  | "vendor"
  | "summary_row"
  | "gst_rule"
  | "version"
  | "schedule"
  | "custom_field"
  | "role";

export interface BudgetDependencyStep {
  stepKey: string;
  label: string;
  count: number;
  samples: string[];
  order: number;
}

export type DependencyPlanResult =
  | {
      ok: true;
      entityType: BudgetEntityType;
      entityId: string;
      entityName: string;
      steps: BudgetDependencyStep[];
      canDeleteEntityNow: boolean;
    }
  | { ok: false; error: string };

export type StepDeleteResult =
  | { ok: true; deletedCount: number }
  | { ok: false; error: string };

const refresh = () => revalidatePath("/budget", "layout");
const fail = (e: { message: string } | string): { ok: false; error: string } => ({
  ok: false,
  error: typeof e === "string" ? e : e.message,
});

function parseSummaryKey(entityId: string): { category: string; subcategory: string } {
  const idx = entityId.indexOf("::");
  if (idx === -1) return { category: entityId, subcategory: "" };
  return { category: entityId.slice(0, idx), subcategory: entityId.slice(idx + 2) };
}

function makeStep(
  order: number,
  stepKey: string,
  label: string,
  rows: Array<{ label?: string | null }> | null | undefined
): BudgetDependencyStep | null {
  const list = rows || [];
  if (list.length === 0) return null;
  const samples = list
    .map((r) => (r.label || "").trim())
    .filter(Boolean)
    .slice(0, 3);
  return { order, stepKey, label, count: list.length, samples };
}

async function getProjectContextIds(sb: any, projectId: number) {
  const [verRes, headRes, fieldRes] = await Promise.all([
    sb.from("budget_versions").select("id, number").eq("project_id", projectId),
    sb.from("budget_cost_heads").select("id, category").eq("project_id", projectId),
    sb.from("budget_custom_fields").select("id, label").eq("project_id", projectId),
  ]);
  const versions = (verRes.data || []) as Array<{ id: number; number: number }>;
  const versionIds = versions.map((v) => v.id);
  const heads = (headRes.data || []) as Array<{ id: number; category: string }>;
  const fields = (fieldRes.data || []) as Array<{ id: number; label: string }>;
  const fieldIds = fields.map((f) => f.id);

  const linesRes = versionIds.length
    ? await sb.from("budget_lines").select("id, cost_head_id").in("version_id", versionIds)
    : { data: [] as Array<{ id: number; cost_head_id: number }> };
  const lines = (linesRes.data || []) as Array<{ id: number; cost_head_id: number }>;
  const lineIds = lines.map((l) => l.id);

  const schedRes = lineIds.length
    ? await sb.from("budget_schedules").select("id, title").in("line_id", lineIds)
    : { data: [] as Array<{ id: number; title: string }> };
  const schedules = (schedRes.data || []) as Array<{ id: number; title: string }>;
  const scheduleIds = schedules.map((s) => s.id);

  return { versions, versionIds, heads, fields, fieldIds, lines, lineIds, schedules, scheduleIds };
}

/**
 * Inspects all live child/dependent references for any Organization Budget entity
 * and returns them in strict leaf-to-parent deletion sequence.
 */
export async function inspectBudgetDependencies(
  entityType: BudgetEntityType,
  entityId: string
): Promise<DependencyPlanResult> {
  try {
    const { sb, user } = await getEffectiveClient();
    if (!user) return fail("Please sign in to continue");

    const steps: BudgetDependencyStep[] = [];
    const push = (s: BudgetDependencyStep | null) => {
      if (s) steps.push(s);
    };
    let entityName = entityId;

    if (entityType === "project") {
      const projectId = Number(entityId);
      const { data: proj } = await sb
        .from("budget_projects")
        .select("id, name, code")
        .eq("id", projectId)
        .maybeSingle();
      if (!proj) return fail("Project not found");
      entityName = `${proj.name} (${proj.code})`;

      const ctx = await getProjectContextIds(sb, projectId);
      const [
        schedRowsRes,
        commentsRes,
        aiNotesRes,
        incurredRes,
        billsRes,
        signoffsRes,
        signoffLevelsRes,
        customValsRes,
        importsRes,
        towersRes,
      ] = await Promise.all([
        ctx.scheduleIds.length
          ? sb.from("budget_schedule_rows").select("id, label").in("schedule_id", ctx.scheduleIds)
          : Promise.resolve({ data: [] }),
        ctx.versionIds.length
          ? sb.from("budget_comments").select("id, body").in("version_id", ctx.versionIds)
          : Promise.resolve({ data: [] }),
        ctx.versionIds.length
          ? sb.from("budget_ai_notes").select("id").in("version_id", ctx.versionIds)
          : Promise.resolve({ data: [] }),
        sb.from("budget_incurred_entries").select("id, reference").eq("project_id", projectId),
        sb.from("budget_bills").select("id, bill_no, vendor").eq("project_id", projectId),
        ctx.versionIds.length
          ? sb.from("budget_signoffs").select("id, level_title").in("version_id", ctx.versionIds)
          : Promise.resolve({ data: [] }),
        sb.from("budget_signoff_levels").select("id, title").eq("project_id", projectId),
        ctx.fieldIds.length
          ? sb.from("budget_custom_values").select("field_id").in("field_id", ctx.fieldIds)
          : Promise.resolve({ data: [] }),
        sb.from("budget_imports").select("id, file_name").eq("project_id", projectId),
        sb.from("budget_subprojects").select("id, name").eq("project_id", projectId),
      ]);

      push(makeStep(1, "schedule_rows", "Payment schedule rows", (schedRowsRes.data || []).map((r: any) => ({ label: r.label }))));
      push(makeStep(2, "schedules", "Payment schedules", ctx.schedules.map((s) => ({ label: s.title }))));
      push(makeStep(3, "comments", "Budget comments", (commentsRes.data || []).map((c: any) => ({ label: c.body?.slice(0, 40) }))));
      push(makeStep(4, "ai_notes", "AI notes", (aiNotesRes.data || []).map(() => ({ label: "AI note" }))));
      push(makeStep(5, "incurred_entries", "Cost incurred entries", (incurredRes.data || []).map((e: any) => ({ label: e.reference }))));
      push(makeStep(6, "bills", "Recorded bills", (billsRes.data || []).map((b: any) => ({ label: b.bill_no || b.vendor }))));
      push(makeStep(7, "budget_lines", "Budget lines", ctx.lines.map((l) => ({ label: `Line #${l.id}` }))));
      push(makeStep(8, "signoffs", "Version sign-offs", (signoffsRes.data || []).map((s: any) => ({ label: s.level_title }))));
      push(makeStep(9, "signoff_levels", "Sign-off levels", (signoffLevelsRes.data || []).map((l: any) => ({ label: l.title }))));
      push(makeStep(10, "custom_values", "Custom field values", (customValsRes.data || []).map(() => ({ label: "Value" }))));
      push(makeStep(11, "custom_fields", "Custom fields", ctx.fields.map((f) => ({ label: f.label }))));
      push(makeStep(12, "imports", "Excel import records", (importsRes.data || []).map((i: any) => ({ label: i.file_name }))));
      push(makeStep(13, "versions", "Budget versions", ctx.versions.map((v) => ({ label: versionShort(v.number) }))));
      push(makeStep(14, "cost_heads", "Cost heads", ctx.heads.map((h) => ({ label: h.category }))));
      push(makeStep(15, "towers", "Towers & buildings", (towersRes.data || []).map((t: any) => ({ label: t.name }))));
    } else if (entityType === "tower") {
      const towerId = Number(entityId);
      const { data: tw } = await sb.from("budget_subprojects").select("id, name").eq("id", towerId).maybeSingle();
      if (!tw) return fail("Tower not found");
      entityName = tw.name;

      const [incurredRes, linesRes] = await Promise.all([
        sb.from("budget_incurred_entries").select("id, reference").eq("subproject_id", towerId),
        sb.from("budget_lines").select("id").eq("subproject_id", towerId),
      ]);
      const lineIds = (linesRes.data || []).map((l: any) => l.id);
      const schedRes = lineIds.length
        ? await sb.from("budget_schedules").select("id, title").in("line_id", lineIds)
        : { data: [] };
      const scheduleIds = (schedRes.data || []).map((s: any) => s.id);
      const schedRowsRes = scheduleIds.length
        ? await sb.from("budget_schedule_rows").select("id, label").in("schedule_id", scheduleIds)
        : { data: [] };

      push(makeStep(1, "schedule_rows", "Payment schedule rows", (schedRowsRes.data || []).map((r: any) => ({ label: r.label }))));
      push(makeStep(2, "schedules", "Payment schedules", (schedRes.data || []).map((s: any) => ({ label: s.title }))));
      push(makeStep(3, "incurred_entries", "Cost incurred entries", (incurredRes.data || []).map((e: any) => ({ label: e.reference }))));
      push(makeStep(4, "budget_lines", "Budget lines", (linesRes.data || []).map((l: any) => ({ label: `Line #${l.id}` }))));
    } else if (entityType === "cost_head") {
      const headId = Number(entityId);
      const { data: hd } = await sb.from("budget_cost_heads").select("id, category, sub_category").eq("id", headId).maybeSingle();
      if (!hd) return fail("Cost head not found");
      entityName = hd.sub_category ? `${hd.category} — ${hd.sub_category}` : hd.category;

      const [incurredRes, linesRes] = await Promise.all([
        sb.from("budget_incurred_entries").select("id, reference").eq("cost_head_id", headId),
        sb.from("budget_lines").select("id").eq("cost_head_id", headId),
      ]);
      const lineIds = (linesRes.data || []).map((l: any) => l.id);
      const schedRes = lineIds.length
        ? await sb.from("budget_schedules").select("id, title").in("line_id", lineIds)
        : { data: [] };
      const scheduleIds = (schedRes.data || []).map((s: any) => s.id);
      const schedRowsRes = scheduleIds.length
        ? await sb.from("budget_schedule_rows").select("id, label").in("schedule_id", scheduleIds)
        : { data: [] };

      push(makeStep(1, "schedule_rows", "Payment schedule rows", (schedRowsRes.data || []).map((r: any) => ({ label: r.label }))));
      push(makeStep(2, "schedules", "Payment schedules", (schedRes.data || []).map((s: any) => ({ label: s.title }))));
      push(makeStep(3, "incurred_entries", "Cost incurred entries", (incurredRes.data || []).map((e: any) => ({ label: e.reference }))));
      push(makeStep(4, "budget_lines", "Budget lines", (linesRes.data || []).map((l: any) => ({ label: `Line #${l.id}` }))));
    } else if (entityType === "department") {
      const deptId = Number(entityId);
      const { data: dep } = await sb.from("budget_departments").select("id, name").eq("id", deptId).maybeSingle();
      if (!dep) return fail("Department not found");
      entityName = dep.name;

      const { data: heads } = await sb.from("budget_cost_heads").select("id, category").eq("department_id", deptId);
      const headIds = (heads || []).map((h: any) => h.id);
      const [incurredRes, linesRes] = headIds.length
        ? await Promise.all([
            sb.from("budget_incurred_entries").select("id, reference").in("cost_head_id", headIds),
            sb.from("budget_lines").select("id").in("cost_head_id", headIds),
          ])
        : [{ data: [] }, { data: [] }];
      const lineIds = (linesRes.data || []).map((l: any) => l.id);
      const schedRes = lineIds.length
        ? await sb.from("budget_schedules").select("id, title").in("line_id", lineIds)
        : { data: [] };
      const scheduleIds = (schedRes.data || []).map((s: any) => s.id);
      const schedRowsRes = scheduleIds.length
        ? await sb.from("budget_schedule_rows").select("id, label").in("schedule_id", scheduleIds)
        : { data: [] };

      push(makeStep(1, "schedule_rows", "Payment schedule rows", (schedRowsRes.data || []).map((r: any) => ({ label: r.label }))));
      push(makeStep(2, "schedules", "Payment schedules", (schedRes.data || []).map((s: any) => ({ label: s.title }))));
      push(makeStep(3, "incurred_entries", "Cost incurred entries", (incurredRes.data || []).map((e: any) => ({ label: e.reference }))));
      push(makeStep(4, "budget_lines", "Budget lines", (linesRes.data || []).map((l: any) => ({ label: `Line #${l.id}` }))));
      push(makeStep(5, "cost_heads", "Cost heads", (heads || []).map((h: any) => ({ label: h.category }))));
    } else if (entityType === "vendor") {
      const { data: v } = await sb.from("vendor_master").select("id, name").eq("id", entityId).maybeSingle();
      if (!v) return fail("Vendor not found");
      entityName = v.name;

      const { data: bills } = await sb.from("budget_bills").select("id, bill_no").eq("vendor", v.name);
      const billIds = (bills || []).map((b: any) => b.id);
      const incurredRes = billIds.length
        ? await sb.from("budget_incurred_entries").select("id, reference").in("bill_id", billIds)
        : { data: [] };

      push(makeStep(1, "incurred_entries", "Cost entries linked to vendor bills", (incurredRes.data || []).map((e: any) => ({ label: e.reference }))));
      push(makeStep(2, "bills", "Recorded budget bills", (bills || []).map((b: any) => ({ label: b.bill_no || `Bill #${b.id}` }))));
    } else if (entityType === "summary_row") {
      const { category, subcategory } = parseSummaryKey(entityId);
      entityName = `${category} / ${subcategory}`;

      const [headsRes, siblingsRes, deptsRes] = await Promise.all([
        sb.from("budget_cost_heads").select("id, category").eq("summary_subcategory", subcategory),
        sb.from("budget_summary_template").select("subcategory").eq("category", category),
        sb.from("budget_departments").select("id, name").eq("summary_category", category),
      ]);
      push(makeStep(1, "unlink_cost_heads", "Cost heads mapped to this sub-category", (headsRes.data || []).map((h: any) => ({ label: h.category }))));
      if ((siblingsRes.data || []).length <= 1 && (deptsRes.data || []).length > 0) {
        push(makeStep(2, "departments", "Departments using this summary category", (deptsRes.data || []).map((d: any) => ({ label: d.name }))));
      }
    } else if (entityType === "gst_rule") {
      const { data: g } = await sb.from("budget_gst_rules").select("id, name").eq("id", Number(entityId)).maybeSingle();
      if (!g) return fail("GST rule not found");
      entityName = g.name;
    } else if (entityType === "version") {
      const versionId = Number(entityId);
      const { data: v } = await sb.from("budget_versions").select("id, number").eq("id", versionId).maybeSingle();
      if (!v) return fail("Budget version not found");
      entityName = versionShort(v.number);

      const [linesRes, commentsRes, aiNotesRes, signoffsRes, importsRes, childVersRes] = await Promise.all([
        sb.from("budget_lines").select("id").eq("version_id", versionId),
        sb.from("budget_comments").select("id, body").eq("version_id", versionId),
        sb.from("budget_ai_notes").select("id").eq("version_id", versionId),
        sb.from("budget_signoffs").select("id, level_title").eq("version_id", versionId),
        sb.from("budget_imports").select("id, file_name").eq("version_id", versionId),
        sb.from("budget_versions").select("id, number").eq("parent_id", versionId),
      ]);
      const lineIds = (linesRes.data || []).map((l: any) => l.id);
      const schedRes = lineIds.length
        ? await sb.from("budget_schedules").select("id, title").in("line_id", lineIds)
        : { data: [] };
      const scheduleIds = (schedRes.data || []).map((s: any) => s.id);
      const schedRowsRes = scheduleIds.length
        ? await sb.from("budget_schedule_rows").select("id, label").in("schedule_id", scheduleIds)
        : { data: [] };

      push(makeStep(1, "schedule_rows", "Payment schedule rows", (schedRowsRes.data || []).map((r: any) => ({ label: r.label }))));
      push(makeStep(2, "schedules", "Payment schedules", (schedRes.data || []).map((s: any) => ({ label: s.title }))));
      push(makeStep(3, "comments", "Budget comments", (commentsRes.data || []).map((c: any) => ({ label: c.body?.slice(0, 40) }))));
      push(makeStep(4, "ai_notes", "AI notes", (aiNotesRes.data || []).map(() => ({ label: "AI note" }))));
      push(makeStep(5, "signoffs", "Version sign-offs", (signoffsRes.data || []).map((s: any) => ({ label: s.level_title }))));
      push(makeStep(6, "imports", "Excel import records", (importsRes.data || []).map((i: any) => ({ label: i.file_name }))));
      push(makeStep(7, "unlink_child_versions", "Derived child versions (unlink parent)", (childVersRes.data || []).map((cv: any) => ({ label: versionShort(cv.number) }))));
      push(makeStep(8, "budget_lines", "Budget lines", (linesRes.data || []).map((l: any) => ({ label: `Line #${l.id}` }))));
    } else if (entityType === "schedule") {
      const schedId = Number(entityId);
      const { data: s } = await sb.from("budget_schedules").select("id, title").eq("id", schedId).maybeSingle();
      if (!s) return fail("Schedule not found");
      entityName = s.title || `Schedule #${schedId}`;
      const { data: rows } = await sb.from("budget_schedule_rows").select("id, label").eq("schedule_id", schedId);
      push(makeStep(1, "schedule_rows", "Payment schedule rows", (rows || []).map((r: any) => ({ label: r.label }))));
    } else if (entityType === "custom_field") {
      const fieldId = Number(entityId);
      const { data: f } = await sb.from("budget_custom_fields").select("id, label").eq("id", fieldId).maybeSingle();
      if (!f) return fail("Custom field not found");
      entityName = f.label;
      const { data: vals } = await sb.from("budget_custom_values").select("field_id").eq("field_id", fieldId);
      push(makeStep(1, "custom_values", "Recorded custom field values", (vals || []).map(() => ({ label: "Value" }))));
    } else if (entityType === "role") {
      const roleId = Number(entityId);
      const { data: r } = await sb.from("budget_roles").select("id, name").eq("id", roleId).maybeSingle();
      if (!r) return fail("Role not found");
      entityName = r.name;
      const { data: members } = await sb.from("budget_members").select("user_id").eq("role_id", roleId);
      push(makeStep(1, "role_members", "Assigned budget members", (members || []).map((m: any) => ({ label: m.user_id }))));
    }

    steps.sort((a, b) => a.order - b.order);
    return {
      ok: true,
      entityType,
      entityId,
      entityName,
      steps,
      canDeleteEntityNow: steps.length === 0,
    };
  } catch (err: any) {
    return fail(err?.message || "Could not check linked references");
  }
}

/**
 * Deletes a single dependency step in sequence for an Organization Budget entity.
 */
export async function deleteBudgetDependencyStep(
  entityType: BudgetEntityType,
  entityId: string,
  stepKey: string
): Promise<StepDeleteResult> {
  try {
    const { sb, user } = await getEffectiveClient();
    if (!user) return fail("Please sign in to continue");

    let deletedCount = 0;

    if (entityType === "project") {
      const projectId = Number(entityId);
      const ctx = await getProjectContextIds(sb, projectId);

      if (stepKey === "schedule_rows" && ctx.scheduleIds.length) {
        const { data, error } = await sb.from("budget_schedule_rows").delete().in("schedule_id", ctx.scheduleIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "schedules" && ctx.lineIds.length) {
        const { data, error } = await sb.from("budget_schedules").delete().in("line_id", ctx.lineIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "comments" && ctx.versionIds.length) {
        const { data, error } = await sb.from("budget_comments").delete().in("version_id", ctx.versionIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "ai_notes" && ctx.versionIds.length) {
        const { data, error } = await sb.from("budget_ai_notes").delete().in("version_id", ctx.versionIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "incurred_entries") {
        const { data, error } = await sb.from("budget_incurred_entries").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "bills") {
        const { data, error } = await sb.from("budget_bills").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "budget_lines" && ctx.versionIds.length) {
        const { data, error } = await sb.from("budget_lines").delete().in("version_id", ctx.versionIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "signoffs" && ctx.versionIds.length) {
        const { data, error } = await sb.from("budget_signoffs").delete().in("version_id", ctx.versionIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "signoff_levels") {
        const { data, error } = await sb.from("budget_signoff_levels").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "custom_values" && ctx.fieldIds.length) {
        const { data, error } = await sb.from("budget_custom_values").delete().in("field_id", ctx.fieldIds).select("field_id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "custom_fields") {
        const { data, error } = await sb.from("budget_custom_fields").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "imports") {
        const { data, error } = await sb.from("budget_imports").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "versions") {
        await sb.from("budget_versions").update({ parent_id: null }).eq("project_id", projectId);
        const { data, error } = await sb.from("budget_versions").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "cost_heads") {
        const { data, error } = await sb.from("budget_cost_heads").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "towers") {
        const { data, error } = await sb.from("budget_subprojects").delete().eq("project_id", projectId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "tower") {
      const towerId = Number(entityId);
      const { data: lines } = await sb.from("budget_lines").select("id").eq("subproject_id", towerId);
      const lineIds = (lines || []).map((l: any) => l.id);
      if (stepKey === "schedule_rows" && lineIds.length) {
        const { data: scheds } = await sb.from("budget_schedules").select("id").in("line_id", lineIds);
        const sIds = (scheds || []).map((s: any) => s.id);
        if (sIds.length) {
          const { data, error } = await sb.from("budget_schedule_rows").delete().in("schedule_id", sIds).select("id");
          if (error) return fail(error);
          deletedCount = data?.length || 0;
        }
      } else if (stepKey === "schedules" && lineIds.length) {
        const { data, error } = await sb.from("budget_schedules").delete().in("line_id", lineIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "incurred_entries") {
        const { data, error } = await sb.from("budget_incurred_entries").delete().eq("subproject_id", towerId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "budget_lines") {
        const { data, error } = await sb.from("budget_lines").delete().eq("subproject_id", towerId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "cost_head") {
      const headId = Number(entityId);
      const { data: lines } = await sb.from("budget_lines").select("id").eq("cost_head_id", headId);
      const lineIds = (lines || []).map((l: any) => l.id);
      if (stepKey === "schedule_rows" && lineIds.length) {
        const { data: scheds } = await sb.from("budget_schedules").select("id").in("line_id", lineIds);
        const sIds = (scheds || []).map((s: any) => s.id);
        if (sIds.length) {
          const { data, error } = await sb.from("budget_schedule_rows").delete().in("schedule_id", sIds).select("id");
          if (error) return fail(error);
          deletedCount = data?.length || 0;
        }
      } else if (stepKey === "schedules" && lineIds.length) {
        const { data, error } = await sb.from("budget_schedules").delete().in("line_id", lineIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "incurred_entries") {
        const { data, error } = await sb.from("budget_incurred_entries").delete().eq("cost_head_id", headId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "budget_lines") {
        const { data, error } = await sb.from("budget_lines").delete().eq("cost_head_id", headId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "department") {
      const deptId = Number(entityId);
      const { data: heads } = await sb.from("budget_cost_heads").select("id").eq("department_id", deptId);
      const headIds = (heads || []).map((h: any) => h.id);
      const { data: lines } = headIds.length
        ? await sb.from("budget_lines").select("id").in("cost_head_id", headIds)
        : { data: [] };
      const lineIds = (lines || []).map((l: any) => l.id);

      if (stepKey === "schedule_rows" && lineIds.length) {
        const { data: scheds } = await sb.from("budget_schedules").select("id").in("line_id", lineIds);
        const sIds = (scheds || []).map((s: any) => s.id);
        if (sIds.length) {
          const { data, error } = await sb.from("budget_schedule_rows").delete().in("schedule_id", sIds).select("id");
          if (error) return fail(error);
          deletedCount = data?.length || 0;
        }
      } else if (stepKey === "schedules" && lineIds.length) {
        const { data, error } = await sb.from("budget_schedules").delete().in("line_id", lineIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "incurred_entries" && headIds.length) {
        const { data, error } = await sb.from("budget_incurred_entries").delete().in("cost_head_id", headIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "budget_lines" && headIds.length) {
        const { data, error } = await sb.from("budget_lines").delete().in("cost_head_id", headIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "cost_heads") {
        const { data, error } = await sb.from("budget_cost_heads").delete().eq("department_id", deptId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "vendor") {
      const { data: v } = await sb.from("vendor_master").select("name").eq("id", entityId).maybeSingle();
      if (!v) return fail("Vendor not found");
      const { data: bills } = await sb.from("budget_bills").select("id").eq("vendor", v.name);
      const billIds = (bills || []).map((b: any) => b.id);
      if (stepKey === "incurred_entries" && billIds.length) {
        const { data, error } = await sb.from("budget_incurred_entries").delete().in("bill_id", billIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "bills") {
        const { data, error } = await sb.from("budget_bills").delete().eq("vendor", v.name).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "summary_row") {
      const { category, subcategory } = parseSummaryKey(entityId);
      if (stepKey === "unlink_cost_heads") {
        const { data, error } = await sb
          .from("budget_cost_heads")
          .update({ summary_subcategory: null })
          .eq("summary_subcategory", subcategory)
          .select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "departments") {
        const { data, error } = await sb.from("budget_departments").delete().eq("summary_category", category).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "version") {
      const versionId = Number(entityId);
      const { data: lines } = await sb.from("budget_lines").select("id").eq("version_id", versionId);
      const lineIds = (lines || []).map((l: any) => l.id);
      if (stepKey === "schedule_rows" && lineIds.length) {
        const { data: scheds } = await sb.from("budget_schedules").select("id").in("line_id", lineIds);
        const sIds = (scheds || []).map((s: any) => s.id);
        if (sIds.length) {
          const { data, error } = await sb.from("budget_schedule_rows").delete().in("schedule_id", sIds).select("id");
          if (error) return fail(error);
          deletedCount = data?.length || 0;
        }
      } else if (stepKey === "schedules" && lineIds.length) {
        const { data, error } = await sb.from("budget_schedules").delete().in("line_id", lineIds).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "comments") {
        const { data, error } = await sb.from("budget_comments").delete().eq("version_id", versionId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "ai_notes") {
        const { data, error } = await sb.from("budget_ai_notes").delete().eq("version_id", versionId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "signoffs") {
        const { data, error } = await sb.from("budget_signoffs").delete().eq("version_id", versionId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "imports") {
        const { data, error } = await sb.from("budget_imports").delete().eq("version_id", versionId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "unlink_child_versions") {
        const { data, error } = await sb.from("budget_versions").update({ parent_id: null }).eq("parent_id", versionId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      } else if (stepKey === "budget_lines") {
        const { data, error } = await sb.from("budget_lines").delete().eq("version_id", versionId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "schedule") {
      const schedId = Number(entityId);
      if (stepKey === "schedule_rows") {
        const { data, error } = await sb.from("budget_schedule_rows").delete().eq("schedule_id", schedId).select("id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "custom_field") {
      const fieldId = Number(entityId);
      if (stepKey === "custom_values") {
        const { data, error } = await sb.from("budget_custom_values").delete().eq("field_id", fieldId).select("field_id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    } else if (entityType === "role") {
      const roleId = Number(entityId);
      if (stepKey === "role_members") {
        const { data, error } = await sb.from("budget_members").delete().eq("role_id", roleId).select("user_id");
        if (error) return fail(error);
        deletedCount = data?.length || 0;
      }
    }

    refresh();
    return { ok: true, deletedCount };
  } catch (err: any) {
    return fail(err?.message || "Failed to delete linked references");
  }
}

/**
 * Final deletion of the target entity once all dependent references are cleared.
 * For verified Super Admins, falls back to direct table delete if an RPC permission
 * check rejects due to empty auth.uid() context.
 */
export async function deleteBudgetEntityFinal(
  entityType: BudgetEntityType,
  entityId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { sb, user, isSuper } = await getEffectiveClient();
    if (!user) return fail("Please sign in to continue");

    if (entityType === "project") {
      const id = Number(entityId);
      const { error } = await sb.rpc("budget_delete_project", { p_project: id });
      if (error) {
        if (isSuper) {
          const { error: delErr } = await sb.from("budget_projects").delete().eq("id", id);
          if (delErr) return fail(delErr);
        } else {
          return fail(error);
        }
      }
    } else if (entityType === "tower") {
      const id = Number(entityId);
      const { error } = await sb.rpc("budget_delete_tower", { p_tower: id });
      if (error) {
        if (isSuper) {
          const { error: delErr } = await sb.from("budget_subprojects").delete().eq("id", id);
          if (delErr) return fail(delErr);
        } else {
          return fail(error);
        }
      }
    } else if (entityType === "cost_head") {
      const id = Number(entityId);
      const { error } = await sb.rpc("budget_delete_head", { p_head: id });
      if (error) {
        if (isSuper) {
          const { error: delErr } = await sb.from("budget_cost_heads").delete().eq("id", id);
          if (delErr) return fail(delErr);
        } else {
          return fail(error);
        }
      }
    } else if (entityType === "department") {
      const { data, error } = await sb.from("budget_departments").delete().eq("id", Number(entityId)).select("id");
      if (error) return fail(error);
      if (!data?.length) return fail("You do not have permission to delete this department");
    } else if (entityType === "vendor") {
      const { data, error } = await sb.from("vendor_master").delete().eq("id", entityId).select("id");
      if (error) return fail(error);
      if (!data?.length) return fail("You do not have permission to delete this vendor");
    } else if (entityType === "summary_row") {
      const { category, subcategory } = parseSummaryKey(entityId);
      const { data, error } = await sb
        .from("budget_summary_template")
        .delete()
        .eq("category", category)
        .eq("subcategory", subcategory)
        .select("category");
      if (error) return fail(error);
      if (!data?.length) return fail("You do not have permission to delete this summary row");
    } else if (entityType === "gst_rule") {
      const { data, error } = await sb.from("budget_gst_rules").delete().eq("id", Number(entityId)).select("id");
      if (error) return fail(error);
      if (!data?.length) return fail("You do not have permission to delete this GST rule");
    } else if (entityType === "version") {
      const id = Number(entityId);
      const { error } = await sb.rpc("budget_delete_draft", { p_version: id });
      if (error) {
        if (isSuper) {
          const { error: delErr } = await sb.from("budget_versions").delete().eq("id", id);
          if (delErr) return fail(delErr);
        } else {
          return fail(error);
        }
      }
    } else if (entityType === "schedule") {
      const { error } = await sb.from("budget_schedules").delete().eq("id", Number(entityId));
      if (error) return fail(error);
    } else if (entityType === "custom_field") {
      const { error } = await sb.from("budget_custom_fields").delete().eq("id", Number(entityId));
      if (error) return fail(error);
    } else if (entityType === "role") {
      const { error } = await sb.from("budget_roles").delete().eq("id", Number(entityId));
      if (error) return fail(error);
    }

    refresh();
    return { ok: true };
  } catch (err: any) {
    return fail(err?.message || "Delete failed");
  }
}
