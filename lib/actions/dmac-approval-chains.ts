"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import {
  requireDesign,
  designScopeIdForDmacProject,
  getAllowedDmacProjectIds,
} from "@/lib/permissions/design-guard";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getDesignModuleUsers } from "@/lib/dmac/design-users-internal";

// Approval chains (multi-stage, parallel reviewers) and review delegations.
// Chains are set per project, optionally per discipline. Design administrators manage them.
// Anyone may delegate their own reviews while away; administrators may set any delegation.

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (err: unknown, fallback: string): { success: false; error: string } => ({
  success: false,
  error: String((err as any)?.message || fallback).replace(/^DMAC:\s*/, ""),
});

export interface ApprovalChainRow {
  id: string;
  projectId: string;
  projectName: string;
  departmentId: string | null;
  departmentName: string | null;
  name: string;
  isActive: boolean;
  steps: { id: string; stage: number; roleType: string; reviewerId: string; reviewerName: string }[];
}

export interface DelegationRow {
  id: string;
  projectId: string;
  projectName: string;
  delegatorId: string;
  delegatorName: string;
  delegateId: string;
  delegateName: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  isActive: boolean;
}

export interface ChainSetupData {
  chains: ApprovalChainRow[];
  delegations: DelegationRow[];
  projects: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  adminProjectIds: string[];
  currentUserId: string;
}

async function isDesignAdmin(projectScopeId?: string | null) {
  return requireDesign("admin", projectScopeId).then(() => true, () => false);
}

export async function fetchApprovalChainSetupAction(): Promise<Result<ChainSetupData>> {
  try {
    const user = await requireDesign("any");
    const admin = await isDesignAdmin();
    const allowedProjectIds = await getAllowedDmacProjectIds(user.id);
    const [chains, steps, delegs, projects, depts] = await Promise.all([
      supabaseAdmin.from("dmac_approval_chains").select("*").order("created_at"),
      supabaseAdmin.from("dmac_approval_chain_steps").select("*").order("step_order"),
      admin
        ? supabaseAdmin.from("dmac_approval_delegations").select("*").order("start_date", { ascending: false })
        : supabaseAdmin
            .from("dmac_approval_delegations")
            .select("*")
            .or(`delegator_id.eq.${user.id},delegate_id.eq.${user.id}`)
            .order("start_date", { ascending: false }),
      supabaseAdmin.from("dmac_projects").select("id, name").is("deleted_at", null).order("name"),
      supabaseAdmin.from("dmac_departments").select("id, name").order("name"),
    ]);
    if (chains.error) throw chains.error;
    if (steps.error) throw steps.error;
    if (delegs.error) throw delegs.error;
    if (projects.error) throw projects.error;
    if (depts.error) throw depts.error;
    const visibleProjects = (projects.data || []).filter(
      (project: any) => allowedProjectIds === null || allowedProjectIds.has(project.id)
    );
    const adminProjectIds = (
      await Promise.all(
        visibleProjects.map(async (project: any) => {
          const projectScopeId = await designScopeIdForDmacProject(project.id);
          return (await isDesignAdmin(projectScopeId)) ? project.id : null;
        })
      )
    ).filter((projectId): projectId is string => Boolean(projectId));
    const visibleProjectIds = new Set(visibleProjects.map((project: any) => project.id));
    const visibleChains = (chains.data || []).filter((chain: any) => visibleProjectIds.has(chain.project_id));
    const visibleChainIds = new Set(visibleChains.map((chain: any) => chain.id));
    const visibleDelegations = (delegs.data || []).filter(
      (delegation: any) =>
        delegation.project_id &&
        visibleProjectIds.has(delegation.project_id) &&
        (adminProjectIds.includes(delegation.project_id) ||
          delegation.delegator_id === user.id ||
          delegation.delegate_id === user.id)
    );
    const relatedUserIds = Array.from(new Set([
      ...(steps.data || [])
        .filter((step: any) => visibleChainIds.has(step.chain_id))
        .map((step: any) => step.reviewer_user_id),
      ...visibleDelegations.flatMap((delegation: any) => [delegation.delegator_id, delegation.delegate_id]),
    ].filter(Boolean)));
    const { data: relatedUsers, error: relatedUsersError } =
      relatedUserIds.length > 0
        ? await supabaseAdmin.from("user_master").select("id, full_name, email").in("id", relatedUserIds)
        : { data: [], error: null };
    if (relatedUsersError) throw relatedUsersError;
    const uName = new Map((relatedUsers || []).map((u: any) => [u.id, u.full_name || u.email || "—"]));
    const pName = new Map(visibleProjects.map((p: any) => [p.id, p.name]));
    const dName = new Map((depts.data || []).map((d: any) => [d.id, d.name]));
    return {
      success: true,
      data: {
        adminProjectIds,
        currentUserId: user.id,
        projects: visibleProjects.map((p: any) => ({ id: p.id, name: p.name })),
        departments: (depts.data || []).map((d: any) => ({ id: d.id, name: d.name })),
        chains: visibleChains.map((c: any) => ({
          id: c.id,
          projectId: c.project_id,
          projectName: pName.get(c.project_id) || "—",
          departmentId: c.department_id || null,
          departmentName: c.department_id ? dName.get(c.department_id) || null : null,
          name: c.name,
          isActive: c.is_active !== false,
          steps: (steps.data || [])
            .filter((s: any) => visibleChainIds.has(s.chain_id) && s.chain_id === c.id)
            .map((s: any) => ({
              id: s.id,
              stage: s.step_order,
              roleType: s.role_type,
              reviewerId: s.reviewer_user_id,
              reviewerName: uName.get(s.reviewer_user_id) || "—",
            })),
        })),
        delegations: visibleDelegations.map((d: any) => ({
          id: d.id,
          projectId: d.project_id,
          projectName: pName.get(d.project_id) || "—",
          delegatorId: d.delegator_id,
          delegatorName: uName.get(d.delegator_id) || "—",
          delegateId: d.delegate_id,
          delegateName: uName.get(d.delegate_id) || "—",
          startDate: d.start_date,
          endDate: d.end_date,
          reason: d.reason || null,
          isActive: d.is_active !== false,
        })),
      },
    };
  } catch (err) {
    return fail(err, "Could not load approval chains.");
  }
}

export async function fetchApprovalChainReviewersAction(input: {
  projectId: string;
}): Promise<Result<{ reviewers: { id: string; name: string }[] }>> {
  try {
    if (!UUID_RE.test(input.projectId)) throw new Error("Choose a project.");
    const projectScopeId = await designScopeIdForDmacProject(input.projectId);
    await requireDesign("any", projectScopeId);
    const users = await getDesignModuleUsers({ projectId: projectScopeId });
    const reviewers = users
      .filter((user) => user.isActive)
      .map((user) => ({ id: user.id, name: user.fullName || user.email }));
    return { success: true, data: { reviewers } };
  } catch (err) {
    return fail(err, "Could not load reviewers for this project.");
  }
}

/** Create or replace a chain. Steps: stage number, a short role label and the reviewer. */
export async function saveApprovalChainAction(input: {
  id?: string | null;
  projectId: string;
  departmentId?: string | null;
  name: string;
  steps: { stage: number; roleType: string; reviewerId: string }[];
}): Promise<Result<{ id: string }>> {
  try {
    if (!UUID_RE.test(input.projectId)) throw new Error("Choose a project.");
    if (input.id && !UUID_RE.test(input.id)) throw new Error("Invalid approval chain.");
    const projectScopeId = await designScopeIdForDmacProject(input.projectId);
    await requireDesign("admin", projectScopeId);
    const name = String(input.name || "").trim();
    if (!name) throw new Error("Give the chain a name.");
    const steps = (input.steps || [])
      .map((s) => ({
        stage: Math.floor(Number(s.stage)),
        roleType: String(s.roleType || "").trim().toUpperCase().slice(0, 50),
        reviewerId: String(s.reviewerId || ""),
      }));
    if (!steps.length) throw new Error("Add at least one reviewer.");
    if (steps.some((s) => !UUID_RE.test(s.reviewerId))) throw new Error("Choose a valid reviewer for every stage.");
    if (steps.some((s) => !(s.stage >= 1 && s.stage <= 10))) throw new Error("Stages are numbered 1 to 10.");
    const keys = new Set(steps.map((s) => `${s.stage}:${s.reviewerId}`));
    if (keys.size !== steps.length) throw new Error("The same reviewer is listed twice in one stage.");
    if (input.departmentId && !UUID_RE.test(input.departmentId)) throw new Error("Choose a valid discipline.");
    const deptId = input.departmentId || null;

    // Steps of revisions already in review keep their own copy, so editing a chain only affects new submissions
    let chainId = input.id && UUID_RE.test(input.id) ? input.id : null;
    let existingProjectId: string | null = null;
    let existingSteps: { step_order: number; role_type: string; reviewer_user_id: string }[] = [];
    if (chainId) {
      const { data: existingChain, error: existingChainError } = await supabaseAdmin
        .from("dmac_approval_chains")
        .select("project_id")
        .eq("id", chainId)
        .maybeSingle();
      if (existingChainError) throw existingChainError;
      if (!existingChain) throw new Error("Approval chain not found.");
      existingProjectId = existingChain.project_id;
      await requireDesign("admin", await designScopeIdForDmacProject(existingProjectId));
      const { data: existingStepRows, error: existingStepsError } = await supabaseAdmin
        .from("dmac_approval_chain_steps")
        .select("step_order, role_type, reviewer_user_id")
        .eq("chain_id", chainId);
      if (existingStepsError) throw existingStepsError;
      existingSteps = existingStepRows || [];
    }

    const existingAllowedIds =
      chainId && existingProjectId === input.projectId
        ? steps
            .filter((step) =>
              existingSteps.some(
                (existing) =>
                  existing.step_order === step.stage &&
                  String(existing.role_type || "").toUpperCase() === step.roleType &&
                  existing.reviewer_user_id === step.reviewerId
              )
            )
            .map((step) => step.reviewerId)
        : [];
    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    const reviewerCheck = await assertUsersHaveModuleAccess("DESIGN_TRACKING", steps.map((step) => step.reviewerId), {
      entityScope: { projectId: projectScopeId },
      existingAllowedIds,
      label: "Reviewer",
    });
    if (!reviewerCheck.ok) throw new Error(reviewerCheck.error);

    if (chainId) {
      const { error } = await supabaseAdmin
        .from("dmac_approval_chains")
        .update({ name, project_id: input.projectId, department_id: deptId, updated_at: new Date().toISOString() })
        .eq("id", chainId);
      if (error) throw error;
      const { data: used } = await supabaseAdmin
        .from("dmac_review_steps")
        .select("id, dmac_approval_chain_steps!inner(chain_id)")
        .eq("dmac_approval_chain_steps.chain_id", chainId)
        .limit(1);
      if (used && used.length) {
        // Keep history intact: retire this chain and create a new one with the new steps
        await supabaseAdmin.from("dmac_approval_chains").update({ is_active: false }).eq("id", chainId);
        chainId = null;
      } else {
        await supabaseAdmin.from("dmac_approval_chain_steps").delete().eq("chain_id", chainId);
      }
    }
    if (!chainId) {
      const { data: existing } = await supabaseAdmin
        .from("dmac_approval_chains")
        .select("id")
        .eq("project_id", input.projectId)
        .eq("is_active", true)
        .filter("department_id", deptId ? "eq" : "is", deptId ?? null);
      if (existing && existing.length) {
        await supabaseAdmin.from("dmac_approval_chains").update({ is_active: false }).in("id", existing.map((e: any) => e.id));
      }
      const { user } = await getCachedUser();
      const { data: created, error } = await supabaseAdmin
        .from("dmac_approval_chains")
        .insert({ name, project_id: input.projectId, department_id: deptId, is_active: true, created_by: user?.id || null })
        .select("id")
        .single();
      if (error || !created) throw error || new Error("Chain not created.");
      chainId = created.id;
    }
    const { error: stepErr } = await supabaseAdmin.from("dmac_approval_chain_steps").insert(
      steps.map((s) => ({ chain_id: chainId, step_order: s.stage, role_type: s.roleType || "REVIEWER", reviewer_user_id: s.reviewerId }))
    );
    if (stepErr) throw stepErr;
    return { success: true, data: { id: chainId! } };
  } catch (err) {
    return fail(err, "Could not save the approval chain.");
  }
}

export async function setApprovalChainActiveAction(chainId: string, active: boolean): Promise<Result> {
  try {
    if (!UUID_RE.test(chainId)) throw new Error("Invalid chain.");
    const { data: c } = await supabaseAdmin.from("dmac_approval_chains").select("project_id, department_id").eq("id", chainId).single();
    if (!c) throw new Error("Chain not found.");
    await requireDesign("admin", await designScopeIdForDmacProject(c.project_id));
    if (active) {
      // Only one active chain per project and discipline
      await supabaseAdmin
        .from("dmac_approval_chains")
        .update({ is_active: false })
        .eq("project_id", c.project_id)
        .filter("department_id", c.department_id ? "eq" : "is", c.department_id ?? null)
        .neq("id", chainId);
    }
    const { error } = await supabaseAdmin.from("dmac_approval_chains").update({ is_active: active, updated_at: new Date().toISOString() }).eq("id", chainId);
    if (error) throw error;
    return { success: true, data: undefined };
  } catch (err) {
    return fail(err, "Could not change the chain.");
  }
}

export async function saveDelegationAction(input: {
  projectId: string;
  delegatorId?: string | null;
  delegateId: string;
  startDate: string;
  endDate: string;
  reason?: string;
}): Promise<Result> {
  try {
    if (!UUID_RE.test(input.projectId)) throw new Error("Choose a project.");
    const { data: project, error: projectError } = await supabaseAdmin
      .from("dmac_projects")
      .select("id, deleted_at")
      .eq("id", input.projectId)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project || project.deleted_at) throw new Error("Choose an active project.");
    const projectScopeId = await designScopeIdForDmacProject(input.projectId);
    const user = await requireDesign("any", projectScopeId);
    if (input.delegatorId && !UUID_RE.test(input.delegatorId)) throw new Error("Choose a valid reviewer.");
    const delegator = input.delegatorId || user.id;
    if (delegator !== user.id) {
      await requireDesign("admin", projectScopeId);
    }
    if (!UUID_RE.test(input.delegateId)) throw new Error("Choose who reviews in your place.");
    if (input.delegateId === delegator) throw new Error("Choose someone else.");
    const re = /^\d{4}-\d{2}-\d{2}$/;
    if (!re.test(input.startDate) || !re.test(input.endDate)) throw new Error("Enter both dates.");
    if (input.endDate < input.startDate) throw new Error("The end date is before the start date.");

    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    const [delegateAccessCheck, delegatorAccessCheck, overlapResult] = await Promise.all([
      assertUsersHaveModuleAccess("DESIGN_TRACKING", [input.delegateId], {
        entityScope: { projectId: projectScopeId },
        label: "Delegate user",
      }),
      assertUsersHaveModuleAccess("DESIGN_TRACKING", [delegator], {
        entityScope: { projectId: projectScopeId },
        label: "Reviewer who is away",
      }),
      supabaseAdmin
        .from("dmac_approval_delegations")
        .select("id, start_date, end_date")
        .eq("delegator_id", delegator)
        .eq("project_id", input.projectId)
        .eq("is_active", true)
        .lte("start_date", input.endDate)
        .gte("end_date", input.startDate)
        .limit(1),
    ]);
    if (!delegateAccessCheck.ok) {
      throw new Error("Choose an active Design user assigned to the selected project.");
    }
    if (!delegatorAccessCheck.ok) throw new Error("Choose an active reviewer assigned to the selected project.");
    if (overlapResult.error) throw overlapResult.error;
    if (overlapResult.data && overlapResult.data.length > 0) {
      throw new Error("An active delegation already overlaps this date range.");
    }

    const { error } = await supabaseAdmin.from("dmac_approval_delegations").insert({
      project_id: input.projectId,
      delegator_id: delegator,
      delegate_id: input.delegateId,
      start_date: input.startDate,
      end_date: input.endDate,
      reason: String(input.reason || "").trim() || null,
      is_active: true,
    });
    if (error) throw error;
    return { success: true, data: undefined };
  } catch (err) {
    return fail(err, "Could not save the delegation.");
  }
}

export async function endDelegationAction(id: string): Promise<Result> {
  try {
    if (!UUID_RE.test(id)) throw new Error("Invalid delegation.");
    const { data: d, error: delegationError } = await supabaseAdmin
      .from("dmac_approval_delegations")
      .select("delegator_id, project_id")
      .eq("id", id)
      .single();
    if (delegationError) throw delegationError;
    if (!d) throw new Error("Delegation not found.");
    if (!d.project_id) throw new Error("This legacy delegation is inactive. Create a new delegation for a project.");
    const projectScopeId = await designScopeIdForDmacProject(d.project_id);
    const user = await requireDesign("any", projectScopeId);
    if (d.delegator_id !== user.id) await requireDesign("admin", projectScopeId);
    const { error } = await supabaseAdmin
      .from("dmac_approval_delegations")
      .update({ is_active: false })
      .eq("id", id)
      .eq("project_id", d.project_id);
    if (error) throw error;
    return { success: true, data: undefined };
  } catch (err) {
    return fail(err, "Could not end the delegation.");
  }
}
