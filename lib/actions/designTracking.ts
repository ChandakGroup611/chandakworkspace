"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireDesign, getDesignProjectScope } from "@/lib/permissions/design-guard";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { can, invalidateModuleAccessCache } from "@/lib/permissions/module-access";
import { 
  ProjectMaster, 
  TowerMaster, 
  PackageMaster,
  SubPackageMaster,
  WorkPackageMaster, 
  StatutoryAuthorityMaster, 
  ConsultantMaster,
  PackageStatusEntry,
  LookAheadEntry,
  StatutoryClearanceEntry,
  MatrixAuditLog,
  DesignRbacPolicy,
  DesignRoleCode,
  DesignProjectAccessType,
  DesignUserAccessRecord,
  DesignWorkspaceUser
} from "@/Design_Tracking/src/types/masterTypes";
import { 
  DrawingItem, 
  DrawingRevision, 
  TransmittalItem, 
  RfiItem,
  ConsultantPartner
} from "@/Design_Tracking/src/types";

// ==============================================================================
// Design Tracking Server Actions (Supabase Postgres Database Sync)
// ==============================================================================


// Server-side access guard: see lib/permissions/design-guard.ts

// Every action here passes requireDesign first, and the design_* tables no longer accept writes from
// the browser key, so the actions use the service-role client.
async function getSupabase() {
  return supabaseAdmin;
}

/**
 * Fetch full Design Tracking State from Supabase Postgres
 */
export async function fetchFullDesignTrackingState() {
  try {
    const viewer = await requireDesign("any");
    const supabase = await getSupabase();

    // Only the person's own projects leave the server. Before, every project's data reached every
    // browser and was filtered there. "None" uses an id that can't match, so the lists come back empty.
    const scope = await getDesignProjectScope(viewer.id);
    const NO_MATCH = "00000000-0000-0000-0000-000000000000";
    const scopeIds = scope.all ? null : scope.projectIds.length ? scope.projectIds : [NO_MATCH];
    const byProject = <Q extends { in: (col: string, vals: string[]) => Q }>(q: Q, col = "project_id"): Q =>
      scopeIds ? q.in(col, scopeIds) : q;
    const isAccessAdmin = await requireDesign("admin").then(() => true, () => false);

    // Parallel fetch with error suppression if tables don't exist yet. Big tables are paged past
    // the 1,000-row API limit, which used to cut them off silently.
    const [
      projectsRes,
      towersRes,
      packagesRes,
      subPackagesRes,
      authoritiesRes,
      consultantsRes,
      matrixRes,
      lookAheadsRes,
      clearancesRes,
      drawingsRes,
      transmittalsRes,
      rfisRes,
      trackersMetaRes,
      dmacMetaRes,
      auditRes,
      rbacRes,
      userAccessRes,
      umaRes
    ] = await Promise.all([
      byProject(supabase.from("design_projects").select("*").order("name"), "id"),
      byProject(supabase.from("design_towers").select("*").order("tower_name")),
      supabase.from("design_packages").select("*").order("name"),
      supabase.from("design_sub_packages").select("*").order("package_name"),
      supabase.from("design_statutory_authorities").select("*").order("authority_name"),
      supabase.from("design_consultants").select("*").order("firm_name"),
      fetchAllRows(() => byProject(supabase.from("design_matrix_entries").select("*").order("id"))),
      fetchAllRows(() => byProject(supabase.from("design_look_aheads").select("*").order("planned_date").order("id"))),
      fetchAllRows(() => byProject(supabase.from("design_statutory_clearances").select("*").order("id"))),
      fetchAllRows(() => byProject(supabase.from("design_drawings").select("*").order("created_at", { ascending: false }).order("id"))),
      fetchAllRows(() => byProject(supabase.from("design_transmittals").select("*").eq("is_deleted", false).order("issue_date", { ascending: false }).order("id"))),
      fetchAllRows(() => byProject(supabase.from("design_rfis").select("*").eq("is_deleted", false).order("raised_date", { ascending: false }).order("id"))),
      supabase.from("drawing_coordination_tracker").select("drawing_id, drawing_number, task_code, coordination_status_code, is_closed").eq("is_deleted", false),
      supabase.from("dmac_drawings").select("id, legacy_drawing_id, drawing_number, planned_submission_date, planned_approval_date").is("deleted_at", null),
      byProject(supabase.from("design_matrix_audit_logs").select("*").order("timestamp", { ascending: false }).limit(150)),
      supabase.from("design_rbac_policies").select("*"),
      // Everyone's access list is for Design administrators only; others get their own entry
      isAccessAdmin
        ? supabase.from("design_user_access").select("*")
        : supabase.from("design_user_access").select("*").eq("user_id", viewer.id),
      isAccessAdmin
        ? supabase.from("user_module_access").select("user_id, role_code, scope").eq("module_code", "DESIGN_TRACKING")
        : supabase.from("user_module_access").select("user_id, role_code, scope").eq("module_code", "DESIGN_TRACKING").eq("user_id", viewer.id)
    ]);

    const activeUmaRows = (umaRes.data || []).filter(
      (r: any) => String(r.scope?.type || "all").toLowerCase() !== "none"
    );
    const activeUmaIds = new Set(activeUmaRows.map((r: any) => String(r.user_id || "")).filter(Boolean));
    const userAccessList = (userAccessRes.data || []).filter((r: any) =>
      activeUmaIds.has(String(r.user_id || ""))
    );
    const existingUserIds = new Set(userAccessList.map((r: any) => r.user_id));

    for (const uma of activeUmaRows) {
      if (!existingUserIds.has(uma.user_id)) {
        const isDesignAdmin = uma.role_code === "DESIGN_ADMIN";
        const isDesignLead = uma.role_code === "DESIGN_LEAD";
        const isContributor = uma.role_code === "CONTRIBUTOR" || uma.role_code === "STANDARD";
        const projScope = uma.scope?.type === "projects" ? (uma.scope.project_ids || []) : [];
        userAccessList.push({
          id: `uma-${uma.user_id}`,
          user_id: uma.user_id,
          design_role: isDesignAdmin ? "DESIGN_ADMIN" : isDesignLead ? "DESIGN_LEAD" : isContributor ? "DESIGN_COORDINATOR" : "VIEWER",
          project_access_type: projScope.length > 0 ? "SPECIFIC" : "ALL",
          assigned_project_ids: projScope,
          can_matrix_edit: isDesignAdmin || isDesignLead || isContributor,
          can_drawings_upload: isDesignAdmin || isDesignLead || isContributor,
          can_drawings_approve_gfc: isDesignAdmin || isDesignLead,
          can_transmittals_create: isDesignAdmin || isDesignLead || isContributor,
          can_rfis_manage: isDesignAdmin || isDesignLead || isContributor,
          can_masters_manage: isDesignAdmin,
          updated_at: new Date().toISOString(),
          updated_by: "Module RBAC"
        });
      }
    }

    const trackerByDrawingKey = new Map<string, any>();
    for (const tr of trackersMetaRes.data || []) {
      if (tr.drawing_id) trackerByDrawingKey.set(String(tr.drawing_id), tr);
      if (tr.drawing_number) trackerByDrawingKey.set(String(tr.drawing_number), tr);
    }
    const dmacByDrawingKey = new Map<string, any>();
    for (const dm of dmacMetaRes.data || []) {
      if (dm.id) dmacByDrawingKey.set(String(dm.id), dm);
      if (dm.legacy_drawing_id) dmacByDrawingKey.set(String(dm.legacy_drawing_id), dm);
      if (dm.drawing_number) dmacByDrawingKey.set(String(dm.drawing_number), dm);
    }
    const enrichedDrawings = drawingsRes.error
      ? null
      : (drawingsRes.data || []).map((dr: any) => {
          const dm = dmacByDrawingKey.get(String(dr.id)) || dmacByDrawingKey.get(String(dr.code));
          const tr =
            (dm?.id ? trackerByDrawingKey.get(String(dm.id)) : null) ||
            trackerByDrawingKey.get(String(dr.id)) ||
            trackerByDrawingKey.get(String(dr.code));
          return {
            ...dr,
            dmac_id: dm?.id || dr.id,
            planned_submission_date: dm?.planned_submission_date || null,
            planned_approval_date: dm?.planned_approval_date || null,
            coordination_status_code: tr?.coordination_status_code || null,
            task_code: tr?.task_code || null,
            is_task_closed: Boolean(tr?.is_closed),
          };
        });

    return {
      success: true,
      data: {
        projects: projectsRes.data || null,
        towers: towersRes.data || null,
        packages: packagesRes.data || null,
        subPackages: subPackagesRes.data || null,
        authorities: authoritiesRes.data || null,
        consultants: consultantsRes.data || null,
        packageStatuses: matrixRes.error ? null : matrixRes.data,
        lookAheads: lookAheadsRes.error ? null : lookAheadsRes.data,
        statutoryClearances: clearancesRes.error ? null : clearancesRes.data,
        drawings: enrichedDrawings,
        transmittals: transmittalsRes.error ? null : transmittalsRes.data,
        rfis: rfisRes.error ? null : rfisRes.data,
        auditLogs: auditRes.data || null,
        rbacPolicies: rbacRes.data || null,
        userAccessList
      }
    };
  } catch (error: any) {
    console.warn("Supabase fetchFullDesignTrackingState fallback to local store:", error?.message || error);
    return { success: false, error: error?.message || "Failed to fetch from Supabase" };
  }
}

// ==============================================================================
// 1. Projects Master CRUD Server Actions
// ==============================================================================

export async function saveProjectAction(project: ProjectMaster): Promise<{
  success: boolean;
  data?: ProjectMaster;
  error?: string;
}> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const row = {
      id: project.id,
      code: project.code,
      name: project.name,
      location: project.location || null,
      is_sub_project: !!project.isSubProject,
      parent_project_id: project.parentProjectId || null,
      parent_project_name: project.parentProjectName || null,
      sub_project_name: project.subProjectName || null,
      project_type: project.projectType || null,
      plot_area: project.plotArea || null,
      built_up_area: project.builtUpArea || null,
      estimated_budget: project.estimatedBudget || null,
      rera_number: project.reraNumber || null,
      project_status: project.projectStatus || null,
      target_completion_date: project.targetCompletionDate || null,
      lead_manager: project.leadManager || null,
      lead_manager_email: project.leadManagerEmail || null,
      tagged_consultants: project.taggedConsultants || [],
      tagged_categories: project.taggedCategories || [],
      tagged_packages: project.taggedPackages || [],
      sub_project_consultants: project.subProjectConsultants || {},
      sub_project_categories: project.subProjectCategories || {},
      sub_project_packages: project.subProjectPackages || {},
      description: project.description || null,
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from("design_projects")
      .upsert(row, { onConflict: "id" })
      .select()
      .single();

    if (error) {
      console.warn("saveProjectAction client error, falling back to admin:", error.message);
      const adminRes = await supabaseAdmin.from("design_projects").upsert(row, { onConflict: "id" }).select().single();
      if (adminRes.error) throw adminRes.error;
    }

    try {
      await supabaseAdmin.rpc("fn_dmac_sync_project", { p_legacy_id: project.id });
    } catch { /* non-blocking DMAC sync */ }

    return { success: true, data: project };
  } catch (err: any) {
    console.error("saveProjectAction error:", err);
    return { success: false, error: err?.message || "Failed to save project" };
  }
}

export async function deleteProjectAction(projectId: string, reason?: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const { error } = await supabase.from("design_projects").delete().eq("id", projectId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_projects").delete().eq("id", projectId);
      if (adminRes.error) throw adminRes.error;
    }
    try {
      await supabaseAdmin
        .from("dmac_projects")
        .update({ deleted_at: new Date().toISOString() })
        .eq("legacy_design_project_id", projectId)
        .is("deleted_at", null);
    } catch { /* non-blocking DMAC archive */ }
    return { success: true };
  } catch (err: any) {
    console.error("deleteProjectAction error:", err);
    return { success: false, error: err?.message || "Failed to delete project" };
  }
}

// ==============================================================================
// 2. Towers / Wings (Sub-Projects) Master CRUD Server Actions
// ==============================================================================

export async function saveTowerAction(tower: TowerMaster): Promise<{
  success: boolean;
  data?: TowerMaster;
  error?: string;
}> {
  try {
    await requireDesign("masters", tower.projectId);
    const supabase = await getSupabase();
    const row = {
      id: tower.id,
      project_id: tower.projectId,
      project_name: tower.projectName || null,
      tower_name: tower.towerName,
      sub_project_code: tower.subProjectCode || null,
      tower_type: tower.towerType || null,
      total_floors: tower.totalFloors || 0,
      height_meters: tower.heightMeters || 0,
      target_completion_date: tower.targetCompletionDate || null,
      tagged_consultants: tower.taggedConsultants || [],
      tagged_categories: tower.taggedCategories || [],
      tagged_packages: tower.taggedPackages || [],
      description: tower.description || null,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_towers").upsert(row, { onConflict: "id" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_towers").upsert(row, { onConflict: "id" });
      if (adminRes.error) throw adminRes.error;
    }

    try {
      const { data: syncedBuildingId } = await supabaseAdmin.rpc("fn_dmac_sync_tower", { p_tower_id: tower.id });
      const desiredCode = (tower.subProjectCode || tower.towerName.replace(/[^A-Za-z0-9]+/g, "") || tower.id)
        .toUpperCase()
        .slice(0, 40);
      if (syncedBuildingId && desiredCode) {
        const { data: conflict } = await supabaseAdmin
          .from("dmac_buildings")
          .select("id")
          .eq("code", desiredCode)
          .neq("id", syncedBuildingId)
          .eq("project_id", (await supabaseAdmin.from("dmac_projects").select("id").eq("legacy_design_project_id", tower.projectId).maybeSingle()).data?.id || "")
          .maybeSingle();
        if (!conflict) {
          await supabaseAdmin
            .from("dmac_buildings")
            .update({ code: desiredCode, name: tower.towerName, deleted_at: null })
            .eq("id", syncedBuildingId);
        }
      }
    } catch { /* non-blocking DMAC sync */ }

    return { success: true, data: tower };
  } catch (err: any) {
    console.error("saveTowerAction error:", err);
    return { success: false, error: err?.message || "Failed to save tower/wing" };
  }
}

export async function deleteTowerAction(towerId: string, reason?: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const { error } = await supabase.from("design_towers").delete().eq("id", towerId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_towers").delete().eq("id", towerId);
      if (adminRes.error) throw adminRes.error;
    }
    try {
      await supabaseAdmin
        .from("dmac_buildings")
        .update({ deleted_at: new Date().toISOString() })
        .eq("legacy_tower_id", towerId)
        .is("deleted_at", null);
    } catch { /* non-blocking DMAC building archive */ }
    return { success: true };
  } catch (err: any) {
    console.error("deleteTowerAction error:", err);
    return { success: false, error: err?.message || "Failed to delete tower/wing" };
  }
}

// ==============================================================================
// 3. Packages & Disciplines (Category Master) Server Actions
// ==============================================================================

export async function savePackageAction(pkg: PackageMaster): Promise<{
  success: boolean;
  data?: PackageMaster;
  error?: string;
}> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const row = {
      id: pkg.id,
      name: pkg.name,
      code: pkg.code,
      icon: pkg.icon || "📁",
      color: pkg.color || "blue",
      description: pkg.description || null,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_packages").upsert(row, { onConflict: "id" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_packages").upsert(row, { onConflict: "id" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: pkg };
  } catch (err: any) {
    console.error("savePackageAction error:", err);
    return { success: false, error: err?.message || "Failed to save package" };
  }
}

export async function deletePackageAction(pkgId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const { error } = await supabase.from("design_packages").delete().eq("id", pkgId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_packages").delete().eq("id", pkgId);
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("deletePackageAction error:", err);
    return { success: false, error: err?.message || "Failed to delete package" };
  }
}

// ==============================================================================
// 4. Sub-Packages (Work Packages) Server Actions
// ==============================================================================

export async function saveSubPackageAction(subPkg: SubPackageMaster): Promise<{
  success: boolean;
  data?: SubPackageMaster;
  error?: string;
}> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const row = {
      id: subPkg.id,
      discipline_id: subPkg.disciplineId,
      discipline_name: subPkg.disciplineName,
      package_name: subPkg.packageName,
      package_code: subPkg.packageCode,
      sub_package_name: subPkg.subPackageName || subPkg.packageName,
      sub_package_code: subPkg.subPackageCode || subPkg.packageCode,
      default_consultant: subPkg.defaultConsultant || null,
      default_duration_days: subPkg.defaultDurationDays || 14,
      description: subPkg.description || null,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_sub_packages").upsert(row, { onConflict: "id" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_sub_packages").upsert(row, { onConflict: "id" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: subPkg };
  } catch (err: any) {
    console.error("saveSubPackageAction error:", err);
    return { success: false, error: err?.message || "Failed to save sub-package" };
  }
}

export async function deleteSubPackageAction(subPkgId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const { error } = await supabase.from("design_sub_packages").delete().eq("id", subPkgId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_sub_packages").delete().eq("id", subPkgId);
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("deleteSubPackageAction error:", err);
    return { success: false, error: err?.message || "Failed to delete sub-package" };
  }
}

// ==============================================================================
// 5. Consultants Master Server Actions
// ==============================================================================

export async function saveConsultantAction(consultant: ConsultantMaster | ConsultantPartner): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const row = {
      id: consultant.id,
      firm_name: (consultant as ConsultantMaster).firmName || (consultant as ConsultantPartner).name,
      discipline: (consultant as ConsultantMaster).discipline || (consultant as ConsultantPartner).category || "Multi-Disciplinary",
      categories: (consultant as ConsultantMaster).categories || [],
      packages: (consultant as ConsultantMaster).packages || [],
      expertise: (consultant as ConsultantMaster).expertise || (consultant as ConsultantPartner).expertise || [],
      sub_packages: (consultant as ConsultantMaster).subPackages || [],
      contact_person: (consultant as ConsultantMaster).contactPerson || (consultant as any).contactPerson || (consultant as any).leadContact || null,
      email: consultant.email || null,
      phone: consultant.phone || null,
      active_projects: consultant.activeProjects || [],
      onboarding_status: (consultant as ConsultantMaster).onboardingStatus || "Onboard",
      rating: consultant.rating || 4.5,
      total_drawings_submitted: (consultant as ConsultantMaster).totalDrawingsSubmitted || 0,
      average_tat_days: (consultant as ConsultantMaster).averageTatDays || 5,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_consultants").upsert(row, { onConflict: "id" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_consultants").upsert(row, { onConflict: "id" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: consultant };
  } catch (err: any) {
    console.error("saveConsultantAction error:", err);
    return { success: false, error: err?.message || "Failed to save consultant" };
  }
}

export async function deleteConsultantAction(consultantId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const { error } = await supabase.from("design_consultants").delete().eq("id", consultantId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_consultants").delete().eq("id", consultantId);
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("deleteConsultantAction error:", err);
    return { success: false, error: err?.message || "Failed to delete consultant" };
  }
}

// ==============================================================================
// 6. Statutory Authorities & Clearances Server Actions
// ==============================================================================

export async function saveStatutoryAuthorityAction(authority: StatutoryAuthorityMaster): Promise<{
  success: boolean;
  data?: StatutoryAuthorityMaster;
  error?: string;
}> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const row = {
      id: authority.id,
      authority_name: authority.authorityName,
      scope: authority.scope || null,
      category: authority.category || "Municipal",
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_statutory_authorities").upsert(row, { onConflict: "id" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_statutory_authorities").upsert(row, { onConflict: "id" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: authority };
  } catch (err: any) {
    console.error("saveStatutoryAuthorityAction error:", err);
    return { success: false, error: err?.message || "Failed to save statutory authority" };
  }
}

export async function deleteStatutoryAuthorityAction(authorityId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();
    const { error } = await supabase.from("design_statutory_authorities").delete().eq("id", authorityId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_statutory_authorities").delete().eq("id", authorityId);
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("deleteStatutoryAuthorityAction error:", err);
    return { success: false, error: err?.message || "Failed to delete statutory authority" };
  }
}

export async function saveStatutoryClearanceAction(clearance: StatutoryClearanceEntry): Promise<{
  success: boolean;
  data?: StatutoryClearanceEntry;
  error?: string;
}> {
  try {
    await requireDesign("matrix", clearance.projectId);
    const supabase = await getSupabase();
    const entryKey = (clearance as any).entryKey || `${clearance.projectId}__${clearance.towerId || "all"}__${clearance.authorityId}`;
    const row = {
      id: clearance.id || `clr-${entryKey}`,
      entry_key: entryKey,
      project_id: clearance.projectId,
      tower_id: clearance.towerId || null,
      authority_id: clearance.authorityId,
      authority_name: clearance.authorityName || null,
      status: (clearance as any).status || clearance.onboardingStatus || "Not Applied",
      planned_date: (clearance as any).plannedDate || clearance.applicationDate || null,
      actual_date: (clearance as any).actualDate || clearance.nocApprovalDate || null,
      target_date: (clearance as any).targetDate || clearance.targetApprovalDate || null,
      document_ref: (clearance as any).documentRef || clearance.fileReferenceNumber || null,
      remarks: clearance.remarks || null,
      updated_by: (clearance as any).updatedBy || "Design Lead",
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_statutory_clearances").upsert(row, { onConflict: "entry_key" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_statutory_clearances").upsert(row, { onConflict: "entry_key" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: clearance };
  } catch (err: any) {
    console.error("saveStatutoryClearanceAction error:", err);
    return { success: false, error: err?.message || "Failed to save statutory clearance" };
  }
}

// ==============================================================================
// 7. Master Matrix Status & Look-Ahead Milestones Server Actions
// ==============================================================================

export async function saveMatrixEntryAction(
  entry: PackageStatusEntry,
  changedBy = "Design Lead",
  changedByEmail = "design.lead@chandakgroup.com"
): Promise<{ success: boolean; data?: PackageStatusEntry; error?: string }> {
  try {
    await requireDesign("matrix", entry.projectId);
    const supabase = await getSupabase();
    const entryKey = entry.entryKey || `${entry.projectId}__${entry.towerId}__${entry.packageId}`;
    const row = {
      id: entry.id || `mtx-${entryKey}`,
      entry_key: entryKey,
      project_id: entry.projectId,
      project_name: entry.projectName || null,
      tower_id: entry.towerId,
      tower_name: entry.towerName || null,
      package_id: entry.packageId,
      package_name: entry.packageName || null,
      discipline_name: entry.disciplineName || null,
      current_stage: entry.currentStage || null,
      status: entry.status || "Pending",
      planned_date: entry.plannedDate || null,
      actual_date: entry.actualDate || null,
      target_date: entry.targetDate || null,
      consultant_id: entry.consultantId || null,
      consultant_name: entry.consultantName || null,
      remarks: entry.remarks || null,
      updated_by: changedBy,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_matrix_entries").upsert(row, { onConflict: "entry_key" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_matrix_entries").upsert(row, { onConflict: "entry_key" });
      if (adminRes.error) throw adminRes.error;
    }

    return { success: true, data: entry };
  } catch (err: any) {
    console.error("saveMatrixEntryAction error:", err);
    return { success: false, error: err?.message || "Failed to save matrix status entry" };
  }
}

export async function saveBatchMatrixEntriesAction(
  entries: PackageStatusEntry[],
  changedBy = "Design Lead"
): Promise<{ success: boolean; count?: number; error?: string }> {
  try {
    await requireDesign("matrix", (entries || []).map((e) => e.projectId));
    if (!entries || entries.length === 0) return { success: true, count: 0 };
    const supabase = await getSupabase();

    const rows = entries.map(entry => {
      const entryKey = entry.entryKey || `${entry.projectId}__${entry.towerId}__${entry.packageId}`;
      return {
        id: entry.id || `mtx-${entryKey}`,
        entry_key: entryKey,
        project_id: entry.projectId,
        project_name: entry.projectName || null,
        tower_id: entry.towerId,
        tower_name: entry.towerName || null,
        package_id: entry.packageId,
        package_name: entry.packageName || null,
        discipline_name: entry.disciplineName || null,
        current_stage: entry.currentStage || null,
        status: entry.status || "Pending",
        planned_date: entry.plannedDate || null,
        actual_date: entry.actualDate || null,
        target_date: entry.targetDate || null,
        consultant_id: entry.consultantId || null,
        consultant_name: entry.consultantName || null,
        remarks: entry.remarks || null,
        updated_by: changedBy,
        updated_at: new Date().toISOString()
      };
    });

    const { error } = await supabase.from("design_matrix_entries").upsert(rows, { onConflict: "entry_key" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_matrix_entries").upsert(rows, { onConflict: "entry_key" });
      if (adminRes.error) throw adminRes.error;
    }

    return { success: true, count: rows.length };
  } catch (err: any) {
    console.error("saveBatchMatrixEntriesAction error:", err);
    return { success: false, error: err?.message || "Failed to batch save matrix entries" };
  }
}

export async function saveLookAheadAction(lookAhead: LookAheadEntry): Promise<{
  success: boolean;
  data?: LookAheadEntry;
  error?: string;
}> {
  try {
    await requireDesign("matrix", (lookAhead as any).projectId);
    const supabase = await getSupabase();
    const row = {
      id: lookAhead.id,
      project_id: lookAhead.projectId,
      tower_id: lookAhead.towerId || null,
      package_id: (lookAhead as any).packageId || null,
      deliverable_description: lookAhead.deliverableDescription,
      milestone_type: (lookAhead as any).milestoneType || lookAhead.timeframe || "30_DAYS",
      planned_date: (lookAhead as any).plannedDate || lookAhead.targetDate,
      forecast_date: (lookAhead as any).forecastDate || lookAhead.targetDate || null,
      actual_date: (lookAhead as any).actualDate || null,
      status: lookAhead.status || "PENDING",
      lead_discipline: (lookAhead as any).leadDiscipline || null,
      consultant_responsible: (lookAhead as any).consultantResponsible || lookAhead.contractorOrConsultant || null,
      is_critical_path: (lookAhead as any).isCriticalPath !== undefined ? !!(lookAhead as any).isCriticalPath : (lookAhead.priority === "CRITICAL"),
      remarks: (lookAhead as any).remarks || (lookAhead.isExpedited ? "[EXPEDITED]" : null),
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_look_aheads").upsert(row, { onConflict: "id" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_look_aheads").upsert(row, { onConflict: "id" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: lookAhead };
  } catch (err: any) {
    console.error("saveLookAheadAction error:", err);
    return { success: false, error: err?.message || "Failed to save look-ahead milestone" };
  }
}

export async function deleteLookAheadAction(lookAheadId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("matrix");
    const supabase = await getSupabase();
    const { error } = await supabase.from("design_look_aheads").delete().eq("id", lookAheadId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_look_aheads").delete().eq("id", lookAheadId);
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("deleteLookAheadAction error:", err);
    return { success: false, error: err?.message || "Failed to delete look-ahead milestone" };
  }
}

// ==============================================================================
// 8. Drawings, Revisions & GFC Approvals Server Actions
// ==============================================================================

// Drawings now live in the DMAC review loop (lib/actions/dmac-drawings.ts). design_drawings is a
// read projection kept in step by database triggers, so these legacy entry points only allow what
// is not part of the review record: detail edits and recording the site hand-over.
const DMAC_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findDmacDrawing(ref: string) {
  if (!ref) return null;
  let q = supabaseAdmin
    .from("dmac_drawings")
    .select("id, current_status, dmac_projects!inner(legacy_design_project_id)")
    .is("deleted_at", null);
  q = DMAC_UUID_RE.test(ref) ? q.or(`id.eq.${ref},legacy_drawing_id.eq.${ref}`) : q.eq("legacy_drawing_id", ref);
  const { data } = await q.maybeSingle();
  if (!data) return null;
  const p = (data as any).dmac_projects;
  return {
    id: data.id as string,
    status: data.current_status as string,
    scope: ((Array.isArray(p) ? p[0] : p)?.legacy_design_project_id as string | null) || null,
  };
}

/** Rows of the drawing register projection, for refreshing the browser cache after a loop step. */
export async function fetchDrawingRegisterRowsAction(): Promise<{ success: boolean; rows?: any[]; error?: string }> {
  try {
    const viewer = await requireDesign("any");
    const scope = await getDesignProjectScope(viewer.id);
    const NO_MATCH = "00000000-0000-0000-0000-000000000000";
    let q = supabaseAdmin.from("design_drawings").select("*").order("created_at", { ascending: false });
    if (!scope.all) {
      q = q.in("project_id", scope.projectIds.length ? scope.projectIds : [NO_MATCH]);
    }
    const { data, error } = await q;
    if (error) throw error;
    return { success: true, rows: data || [] };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load the drawing register" };
  }
}

export async function saveDrawingAction(drawing: DrawingItem): Promise<{
  success: boolean;
  data?: DrawingItem;
  error?: string;
}> {
  try {
    const found = await findDmacDrawing(drawing.id);
    if (!found) {
      return { success: false, error: "New drawings are registered through Upload drawing, so they enter review." };
    }
    const actor = await requireDesign("drawings", found.scope);

    const { data: beforeRow } = await supabaseAdmin
      .from("dmac_drawings")
      .select("drawing_number, title, consultant_name, sub_package, reference_number, drawing_date, drawing_type, current_status, latest_rev_no")
      .eq("id", found.id)
      .maybeSingle();

    const nextValues = {
      title: String(drawing.title || "").trim() || beforeRow?.title || undefined,
      consultant_name: (drawing as any).consultantName || drawing.consultant || null,
      sub_package: (drawing as any).subPackage || null,
      reference_number: (drawing as any).referenceNumber ? String((drawing as any).referenceNumber).trim() : null,
      drawing_date: (drawing as any).drawingDate || null,
      drawing_type: (drawing as any).drawingType || null,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabaseAdmin
      .from("dmac_drawings")
      .update(nextValues)
      .eq("id", found.id);
    if (error) throw error;

    if (beforeRow) {
      const { computeAndRecordFieldDiffs } = await import("@/lib/design/field-audit");
      await computeAndRecordFieldDiffs({
        drawingId: found.id,
        drawingNumber: beforeRow.drawing_number,
        revisionNo: Number(beforeRow.latest_rev_no || 0),
        entityType: "DRAWING",
        action: "DRAWING_METADATA_UPDATED",
        actorId: actor.id,
        actorEmail: actor.email || null,
        before: beforeRow,
        after: { ...beforeRow, ...nextValues },
        fields: [
          { key: "title", label: "Drawing Title" },
          { key: "consultant_name", label: "Consultant" },
          { key: "sub_package", label: "Sub-Package" },
          { key: "reference_number", label: "Reference Number" },
          { key: "drawing_date", label: "Drawing Date" },
          { key: "drawing_type", label: "Drawing Type" },
        ],
      });
    }

    // Site hand-over is the one status recorded outside the loop, and only on a GFC sheet
    if (drawing.status === "Site Handed Over" && found.status === "GFC") {
      await requireDesign("gfc", found.scope);
      const ref = drawing.id;
      const { error: hoErr } = await supabaseAdmin
        .from("design_drawings")
        .update({ status: "Site Handed Over", gfc_recipient: (drawing as any).gfcRecipient || null })
        .eq("id", ref);
      if (hoErr) throw hoErr;
      const { recordDesignFieldAudit } = await import("@/lib/design/field-audit");
      await recordDesignFieldAudit([
        {
          drawingId: found.id,
          drawingNumber: beforeRow?.drawing_number || drawing.code,
          revisionNo: Number(beforeRow?.latest_rev_no || 0),
          entityType: "DRAWING",
          action: "SITE_HANDED_OVER",
          fieldName: "status",
          fieldLabel: "Drawing Status",
          oldValue: found.status,
          newValue: "Site Handed Over",
          oldDisplay: "GFC",
          newDisplay: `Site Handed Over${(drawing as any).gfcRecipient ? ` (${(drawing as any).gfcRecipient})` : ""}`,
          actorId: actor.id,
          actorEmail: actor.email || null,
        },
      ]);
    }
    return { success: true, data: drawing };
  } catch (err: any) {
    console.error("saveDrawingAction error:", err);
    return { success: false, error: err?.message || "Failed to save drawing" };
  }
}

export async function deleteDrawingAction(
  drawingId: string,
  reason = "Removed from the drawing register"
): Promise<{
  success: boolean;
  error?: string;
  batchId?: string;
  counts?: {
    trackers: number;
    tasks: number;
    dmacTransmittals: number;
    designTransmittals: number;
    rfis: number;
    deliverables: number;
  };
}> {
  const { trashDesignDrawingAction } = await import("@/lib/actions/design-trash");
  return trashDesignDrawingAction(drawingId, reason);
}

export async function saveDrawingRevisionAction(revision: DrawingRevision): Promise<{
  success: boolean;
  data?: DrawingRevision;
  error?: string;
}> {
  await requireDesign("drawings", (revision as any).projectId);
  return { success: false, error: "Revisions are created by submitting a new revision for review." };
}

// ==============================================================================
// 9. Transmittals & RFIs Server Actions
// ==============================================================================

export async function saveTransmittalAction(transmittal: TransmittalItem): Promise<{
  success: boolean;
  data?: TransmittalItem;
  error?: string;
}> {
  try {
    await requireDesign("transmittals", (transmittal as any).projectId);
    const supabase = await getSupabase();
    const row = {
      id: transmittal.id,
      transmittal_number: transmittal.transmittalNumber,
      project_id: transmittal.projectId || null,
      project_name: transmittal.projectName,
      tower_name: transmittal.towerName || "",
      issue_date: transmittal.issueDate,
      purpose: transmittal.purpose,
      recipient_agency: transmittal.recipientAgency,
      recipient_contact: transmittal.recipientContact || "",
      issued_by: transmittal.issuedBy,
      drawing_ids: transmittal.drawingIds || [],
      drawings_data: transmittal.drawingDetails || [],
      remarks: transmittal.remarks || "",
      status: transmittal.status,
      acknowledged_at: transmittal.acknowledgedAt || null,
      acknowledged_by: transmittal.acknowledgedBy || null,
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_transmittals").upsert(row, { onConflict: "transmittal_number" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_transmittals").upsert(row, { onConflict: "transmittal_number" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: transmittal };
  } catch (err: any) {
    console.error("saveTransmittalAction error:", err);
    return { success: false, error: err?.message || "Failed to save transmittal" };
  }
}

export async function deleteTransmittalAction(transmittalId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("transmittals");
    const supabase = await getSupabase();
    const patch = { is_deleted: true, deleted_at: new Date().toISOString() };
    const { error } = await supabase.from("design_transmittals").update(patch).eq("id", transmittalId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_transmittals").update(patch).eq("id", transmittalId);
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("deleteTransmittalAction error:", err);
    return { success: false, error: err?.message || "Failed to delete transmittal" };
  }
}

export async function saveRfiAction(rfi: RfiItem): Promise<{
  success: boolean;
  data?: RfiItem;
  error?: string;
}> {
  try {
    await requireDesign("rfis", (rfi as any).projectId);
    const supabase = await getSupabase();
    const row = {
      id: rfi.id,
      rfi_number: rfi.rfiNumber,
      project_id: rfi.projectId || null,
      project_name: rfi.projectName,
      tower_name: rfi.towerName || "",
      discipline: rfi.discipline,
      drawing_code: rfi.drawingCode || "",
      drawing_title: rfi.drawingTitle || "",
      subject: rfi.subject,
      query_description: rfi.queryDescription,
      raised_by: rfi.raisedBy,
      raised_date: rfi.raisedDate,
      assigned_consultant: rfi.assignedConsultant,
      priority: rfi.priority,
      target_resolution_date: rfi.targetResolutionDate || null,
      status: rfi.status,
      consultant_response: rfi.consultantResponse || "",
      responded_by: rfi.respondedBy || "",
      responded_date: rfi.respondedDate || null,
      resolving_revision_number: rfi.resolvingRevisionNumber || "",
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase.from("design_rfis").upsert(row, { onConflict: "rfi_number" });
    if (error) {
      const adminRes = await supabaseAdmin.from("design_rfis").upsert(row, { onConflict: "rfi_number" });
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true, data: rfi };
  } catch (err: any) {
    console.error("saveRfiAction error:", err);
    return { success: false, error: err?.message || "Failed to save RFI" };
  }
}

export async function deleteRfiAction(rfiId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await getSupabase();
    const { data: rfiRow } = await supabase.from("design_rfis").select("project_id").eq("id", rfiId).maybeSingle();
    await requireDesign("rfis", rfiRow?.project_id || undefined);
    const patch = { is_deleted: true, deleted_at: new Date().toISOString() };
    const { error } = await supabase.from("design_rfis").update(patch).eq("id", rfiId);
    if (error) {
      const adminRes = await supabaseAdmin.from("design_rfis").update(patch).eq("id", rfiId);
      if (adminRes.error) throw adminRes.error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("deleteRfiAction error:", err);
    return { success: false, error: err?.message || "Failed to delete RFI" };
  }
}

// ==============================================================================
// 10. Audit Trail & Notifications Server Actions
// ==============================================================================

export async function recordMatrixAuditAction(auditLog: MatrixAuditLog): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("any");
    const supabase = await getSupabase();
    const row = {
      id: auditLog.id,
      entry_key: auditLog.entryKey || null,
      action: auditLog.action || "STATUS_CHANGE",
      entity_type: auditLog.entityType || null,
      entity_id: auditLog.entityId || null,
      entity_name: auditLog.entityName || null,
      project_id: auditLog.projectId || null,
      project_name: auditLog.projectName || null,
      tower_id: auditLog.towerId || null,
      tower_name: auditLog.towerName || null,
      package_id: auditLog.packageId || null,
      package_name: auditLog.packageName || null,
      discipline_name: auditLog.disciplineName || null,
      previous_status: auditLog.previousStatus || null,
      new_status: auditLog.newStatus || null,
      previous_planned_date: auditLog.previousPlannedDate || null,
      new_planned_date: auditLog.newPlannedDate || null,
      previous_actual_date: auditLog.previousActualDate || null,
      new_actual_date: auditLog.newActualDate || null,
      consultant_name: auditLog.consultantName || null,
      changed_by: auditLog.changedBy || "Design Administrator",
      changed_by_email: auditLog.changedByEmail || null,
      timestamp: auditLog.timestamp || new Date().toISOString(),
      remarks: auditLog.remarks || null,
      impact_summary: auditLog.impactSummary || null,
      mail_sent: true
    };

    const { error } = await supabase.from("design_matrix_audit_logs").insert([row]);
    if (error) {
      await supabaseAdmin.from("design_matrix_audit_logs").insert([row]);
    }

    return { success: true };
  } catch (err: any) {
    console.error("recordMatrixAuditAction error:", err);
    return { success: false, error: err?.message };
  }
}

function buildDefaultServerRbacPolicies(): DesignRbacPolicy[] {
  const modules: DesignRbacPolicy["module"][] = [
    "DESIGN_MATRIX",
    "DRAWINGS",
    "LOOK_AHEAD",
    "LIAISON",
    "TRANSMITTALS",
    "RFIS",
    "CONSULTANTS",
    "MASTERS"
  ];
  const policies: DesignRbacPolicy[] = [];
  const now = new Date().toISOString();

  // 1. Super Admin
  modules.forEach(m => {
    policies.push({
      id: `rbac-super-admin-${m.toLowerCase()}`,
      roleCode: "SUPER_ADMIN",
      roleName: "Super Administrator",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: true,
      canRead: true,
      canUpdate: true,
      canDelete: true,
      canApprove: true,
      canExport: true,
      ticketAccessScope: "ALL",
      updatedAt: now
    });
  });

  // 2. Design Administrator
  modules.forEach(m => {
    policies.push({
      id: `rbac-admin-${m.toLowerCase()}`,
      roleCode: "DESIGN_ADMIN",
      roleName: "Design Administrator",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: true,
      canRead: true,
      canUpdate: true,
      canDelete: true,
      canApprove: true,
      canExport: true,
      ticketAccessScope: "ALL",
      updatedAt: now
    });
  });

  // 3. Design Lead
  modules.forEach(m => {
    policies.push({
      id: `rbac-lead-${m.toLowerCase()}`,
      roleCode: "DESIGN_LEAD",
      roleName: "Design Lead / Principal",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: true,
      canRead: true,
      canUpdate: true,
      canDelete: m !== "CONSULTANTS" && m !== "MASTERS",
      canApprove: true,
      canExport: true,
      ticketAccessScope: "ALL",
      updatedAt: now
    });
  });

  // 4. Design Coordinator
  modules.forEach(m => {
    policies.push({
      id: `rbac-coordinator-${m.toLowerCase()}`,
      roleCode: "DESIGN_COORDINATOR",
      roleName: "Design Coordinator",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: m !== "MASTERS",
      canRead: true,
      canUpdate: m !== "MASTERS",
      canDelete: false,
      canApprove: false,
      canExport: true,
      ticketAccessScope: "ALL",
      updatedAt: now
    });
  });

  // 5. Site Engineer
  modules.forEach(m => {
    policies.push({
      id: `rbac-site-${m.toLowerCase()}`,
      roleCode: "SITE_ENGINEER",
      roleName: "Site Execution Engineer",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: m === "TRANSMITTALS" || m === "RFIS",
      canRead: true,
      canUpdate: m === "TRANSMITTALS" || m === "RFIS",
      canDelete: false,
      canApprove: false,
      canExport: true,
      ticketAccessScope: "PROJECT_ONLY",
      updatedAt: now
    });
  });

  // 6. Consultant External
  modules.forEach(m => {
    policies.push({
      id: `rbac-consultant-${m.toLowerCase()}`,
      roleCode: "CONSULTANT",
      roleName: "Empanelled Consultant Partner",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: m === "DRAWINGS" || m === "RFIS",
      canRead: true,
      canUpdate: m === "DRAWINGS" || m === "RFIS",
      canDelete: false,
      canApprove: false,
      canExport: false,
      ticketAccessScope: "ASSIGNED_ONLY",
      updatedAt: now
    });
  });

  // 7. TPQA Auditor
  modules.forEach(m => {
    policies.push({
      id: `rbac-tpqa-${m.toLowerCase()}`,
      roleCode: "TPQA_AUDITOR",
      roleName: "TPQA / Quality Auditor",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: false,
      canRead: true,
      canUpdate: false,
      canDelete: false,
      canApprove: false,
      canExport: true,
      ticketAccessScope: "ALL",
      updatedAt: now
    });
  });

  // 8. Viewer
  modules.forEach(m => {
    policies.push({
      id: `rbac-viewer-${m.toLowerCase()}`,
      roleCode: "VIEWER",
      roleName: "Executive Viewer",
      projectId: "ALL",
      projectName: "All Development Projects",
      module: m,
      canCreate: false,
      canRead: true,
      canUpdate: false,
      canDelete: false,
      canApprove: false,
      canExport: true,
      ticketAccessScope: "ALL",
      updatedAt: now
    });
  });

  return policies;
}

export async function fetchRbacPoliciesAction(): Promise<{
  success: boolean;
  policies?: DesignRbacPolicy[];
  error?: string;
}> {
  try {
    await requireDesign("any");
    const { data, error } = await supabaseAdmin
      .from("design_rbac_policies")
      .select("id, role_code, role_name, project_id, project_name, module, can_create, can_read, can_update, can_delete, can_approve, can_export, ticket_access_scope, updated_at")
      .order("module", { ascending: true });

    if (error) {
      console.error("fetchRbacPoliciesAction error:", error);
      return { success: false, error: error.message };
    }

    if (data && data.length > 0) {
      const mapped: DesignRbacPolicy[] = data.map((row: any) => ({
        id: row.id,
        roleCode: row.role_code,
        roleName: row.role_name || row.role_code,
        projectId: row.project_id || "ALL",
        projectName: row.project_name || "All Development Projects",
        module: row.module,
        canCreate: !!row.can_create,
        canRead: !!row.can_read,
        canUpdate: !!row.can_update,
        canDelete: !!row.can_delete,
        canApprove: !!row.can_approve,
        canExport: !!row.can_export,
        ticketAccessScope: row.ticket_access_scope || "ALL",
        updatedAt: row.updated_at
      }));
      return { success: true, policies: mapped };
    }

    const defaultPolicies = buildDefaultServerRbacPolicies();
    const defaultRows = defaultPolicies.map((p: DesignRbacPolicy) => ({
      id: p.id,
      role_code: p.roleCode,
      role_name: p.roleName,
      project_id: p.projectId || "ALL",
      project_name: p.projectName || "All Development Projects",
      module: p.module,
      can_create: !!p.canCreate,
      can_read: !!p.canRead,
      can_update: !!p.canUpdate,
      can_delete: !!p.canDelete,
      can_approve: !!p.canApprove,
      can_export: !!p.canExport,
      ticket_access_scope: p.ticketAccessScope || "ALL",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }));

    await supabaseAdmin
      .from("design_rbac_policies")
      .upsert(defaultRows, { onConflict: "role_code,project_id,module" });

    return { success: true, policies: defaultPolicies };
  } catch (err: any) {
    console.error("fetchRbacPoliciesAction error:", err);
    return { success: false, error: err?.message || "Failed to fetch design RBAC policies" };
  }
}

export async function saveSingleDesignRbacPolicyAction(policy: DesignRbacPolicy): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    await requireDesign("admin");
    const row = {
      id: policy.id || `rbac-${policy.roleCode.toLowerCase()}-${(policy.projectId || "all").toLowerCase()}-${policy.module.toLowerCase()}`,
      role_code: policy.roleCode,
      role_name: policy.roleName || policy.roleCode,
      project_id: policy.projectId || "ALL",
      project_name: policy.projectName || "All Development Projects",
      module: policy.module,
      can_create: !!policy.canCreate,
      can_read: !!policy.canRead,
      can_update: !!policy.canUpdate,
      can_delete: !!policy.canDelete,
      can_approve: !!policy.canApprove,
      can_export: !!policy.canExport,
      ticket_access_scope: policy.ticketAccessScope || "ALL",
      updated_at: new Date().toISOString()
    };

    const { error } = await supabaseAdmin
      .from("design_rbac_policies")
      .upsert(row, { onConflict: "role_code,project_id,module" });

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    console.error("saveSingleDesignRbacPolicyAction error:", err);
    return { success: false, error: err?.message || "Failed to save design RBAC policy" };
  }
}

export async function saveRbacPoliciesAction(policies: DesignRbacPolicy[]): Promise<{ success: boolean; error?: string }> {
  try {
    await requireDesign("admin");
    if (policies && policies.length > 0) {
      const rows = policies.map(p => ({
        id: p.id || `rbac-${p.roleCode.toLowerCase()}-${(p.projectId || "all").toLowerCase()}-${p.module.toLowerCase()}`,
        role_code: p.roleCode,
        role_name: p.roleName || p.roleCode,
        project_id: p.projectId || "ALL",
        project_name: p.projectName || "All Development Projects",
        module: p.module,
        can_create: !!p.canCreate,
        can_read: !!p.canRead,
        can_update: !!p.canUpdate,
        can_delete: !!p.canDelete,
        can_approve: !!p.canApprove,
        can_export: !!p.canExport,
        ticket_access_scope: p.ticketAccessScope || "ALL",
        updated_at: p.updatedAt || new Date().toISOString()
      }));

      const { error } = await supabaseAdmin
        .from("design_rbac_policies")
        .upsert(rows, { onConflict: "role_code,project_id,module" });

      if (error) throw error;
    }
    return { success: true };
  } catch (err: any) {
    console.error("saveRbacPoliciesAction error:", err);
    return { success: false, error: err?.message || "Failed to save design policies" };
  }
}

export async function fetchDesignWorkspaceUsersAction(): Promise<{
  success: boolean;
  users?: DesignWorkspaceUser[];
  error?: string;
}> {
  try {
    const viewer = await requireDesign("any");
    const isAccessAdmin = await requireDesign("admin").then(() => true, () => false);
    const supabase = await getSupabase();

    const { data: umaRaw, error: umaErr } = await supabase
      .from("user_module_access")
      .select("user_id, role_code, scope, granted_by, granted_at")
      .eq("module_code", "DESIGN_TRACKING");
    if (umaErr) throw umaErr;

    const activeUmaRows = (umaRaw || []).filter(
      (row: any) => String(row.scope?.type || "all").toLowerCase() !== "none"
    );
    const assignedUserIds = Array.from(
      new Set(activeUmaRows.map((row: any) => String(row.user_id || "")).filter(Boolean))
    );
    if (assignedUserIds.length === 0) {
      return { success: true, users: [] };
    }

    const grantedByIds = Array.from(
      new Set(activeUmaRows.map((row: any) => String(row.granted_by || "")).filter(Boolean))
    );

    const [
      usersRes,
      grantorsRes,
      deptRes,
      desigRes,
      rolesRes,
      designAccessRes,
      inviteLogsRes
    ] = await Promise.all([
      supabase
        .from("user_master")
        .select("id, full_name, email, user_code, profile_photo, is_active, last_login_at, role_id, department_id, designation_id")
        .in("id", assignedUserIds)
        .eq("is_active", true)
        .eq("is_deleted", false)
        .order("full_name", { ascending: true }),
      grantedByIds.length > 0
        ? supabase.from("user_master").select("id, full_name, email").in("id", grantedByIds)
        : Promise.resolve({ data: [] as any[] }),
      supabase.from("design_departments").select("id, code, name").eq("is_deleted", false).eq("is_active", true),
      supabase.from("designations").select("id, code, name").eq("is_deleted", false),
      supabase.from("roles").select("id, code, name").eq("is_deleted", false),
      supabase
        .from("design_user_access")
        .select("id, user_id, design_role, design_department_id, project_access_type, assigned_project_ids, assigned_sub_project_ids, project_role_overrides, can_matrix_edit, can_drawings_upload, can_drawings_approve_gfc, can_transmittals_create, can_rfis_manage, can_masters_manage, updated_at, updated_by")
        .in("user_id", assignedUserIds),
      supabaseAdmin
        .from("user_master_audit_logs")
        .select("user_id, operation, created_at")
        .in("user_id", assignedUserIds)
        .in("operation", ["INVITE", "DESIGN_ACCESS_REVOKED"])
        .order("created_at", { ascending: false })
    ]);

    const usersData = usersRes.data || [];
    const userNameById = new Map<string, string>();
    for (const u of usersData) {
      userNameById.set(u.id, u.full_name || u.email || u.id);
    }
    for (const g of grantorsRes.data || []) {
      if (!userNameById.has(g.id)) userNameById.set(g.id, g.full_name || g.email || g.id);
    }
    const deptMap = new Map((deptRes.data || []).map(d => [d.id, d.name]));
    const desigMap = new Map((desigRes.data || []).map(d => [d.id, d.name]));
    const roleMap = new Map((rolesRes.data || []).map(r => [r.id, { name: r.name, code: r.code }]));

    const invitedSet = new Set<string>();
    const revokedSet = new Set<string>();
    for (const log of inviteLogsRes.data || []) {
      if (log.operation === "INVITE") invitedSet.add(log.user_id);
      if (log.operation === "DESIGN_ACCESS_REVOKED") revokedSet.add(log.user_id);
    }

    const umaMap = new Map<string, any>(activeUmaRows.map((u: any) => [u.user_id, u]));
    const assignedIdSet = new Set(assignedUserIds);

    const accessMap = new Map<string, DesignUserAccessRecord>();
    if (designAccessRes.data) {
      for (const row of designAccessRes.data) {
        if (!assignedIdSet.has(row.user_id)) continue;
        accessMap.set(row.user_id, {
          id: row.id,
          userId: row.user_id,
          designRole: row.design_role as DesignRoleCode,
          projectAccessType: (row.project_access_type || "ALL") as DesignProjectAccessType,
          assignedProjectIds: row.assigned_project_ids || [],
          assignedSubProjectIds: row.assigned_sub_project_ids || [],
          projectRoleOverrides: row.project_role_overrides || [],
          canMatrixEdit: !!row.can_matrix_edit,
          canDrawingsUpload: !!row.can_drawings_upload,
          canDrawingsApproveGfc: !!row.can_drawings_approve_gfc,
          canTransmittalsCreate: !!row.can_transmittals_create,
          canRfisManage: !!row.can_rfis_manage,
          canMastersManage: !!row.can_masters_manage,
          updatedAt: row.updated_at,
          updatedBy: row.updated_by
        });
      }
    }

    for (const uma of activeUmaRows) {
      if (!accessMap.has(uma.user_id)) {
        const isDesignAdmin = uma.role_code === "DESIGN_ADMIN";
        const isDesignLead = uma.role_code === "DESIGN_LEAD";
        const isContributor = uma.role_code === "CONTRIBUTOR" || uma.role_code === "STANDARD";
        const projScope = uma.scope?.type === "projects" ? (uma.scope.project_ids || []) : [];
        const subProjScope = uma.scope?.type === "projects" ? (uma.scope.sub_project_ids || []) : [];
        accessMap.set(uma.user_id, {
          id: `uma-${uma.user_id}`,
          userId: uma.user_id,
          designRole: (isDesignAdmin ? "DESIGN_ADMIN" : isDesignLead ? "DESIGN_LEAD" : isContributor ? "DESIGN_COORDINATOR" : "VIEWER") as DesignRoleCode,
          projectAccessType: (projScope.length > 0 ? "SPECIFIC" : "ALL") as DesignProjectAccessType,
          assignedProjectIds: projScope,
          assignedSubProjectIds: subProjScope,
          canMatrixEdit: isDesignAdmin || isDesignLead || isContributor,
          canDrawingsUpload: isDesignAdmin || isDesignLead || isContributor,
          canDrawingsApproveGfc: isDesignAdmin || isDesignLead,
          canTransmittalsCreate: isDesignAdmin || isDesignLead || isContributor,
          canRfisManage: isDesignAdmin || isDesignLead || isContributor,
          canMastersManage: isDesignAdmin,
          updatedAt: uma.granted_at || new Date().toISOString(),
          updatedBy: uma.granted_by ? userNameById.get(uma.granted_by) || "Module RBAC" : "Module RBAC"
        });
      }
    }

    const designDeptByCoreId = new Map<string, string>();
    const designDeptByCodeOrName = new Map((deptRes.data || []).flatMap((d: any) => [
      [String(d.code || "").toUpperCase(), d],
      [String(d.name || "").toUpperCase(), d],
    ]));
    const { data: coreDepts } = await supabase.from("departments").select("id, code, name").eq("is_deleted", false);
    for (const cd of coreDepts || []) {
      const codeKey = String(cd.code || "").toUpperCase() === "INTERNAL AUDIT" ? "AUDIT" : String(cd.code || "").toUpperCase();
      const matched = designDeptByCodeOrName.get(codeKey) || designDeptByCodeOrName.get(String(cd.name || "").toUpperCase());
      if (matched) designDeptByCoreId.set(cd.id, matched.id);
    }

    const designDeptByUser = new Map<string, string>();
    if (designAccessRes.data) {
      for (const row of designAccessRes.data) {
        if (row.design_department_id) {
          designDeptByUser.set(row.user_id, row.design_department_id);
        }
      }
    }

    const mergedUsers: DesignWorkspaceUser[] = usersData
      .filter(u => assignedIdSet.has(u.id))
      .map(u => {
      const role = u.role_id ? roleMap.get(u.role_id) : undefined;
      const access = accessMap.get(u.id) || null;
      const uma = umaMap.get(u.id);
      const hasAccess = assignedIdSet.has(u.id);
      const resolvedDesignDeptId = designDeptByUser.get(u.id) || (u.department_id ? designDeptByCoreId.get(u.department_id) : undefined);

      let inviteStatus: "PENDING_INVITE" | "ACTIVE" | "DEACTIVATED" | "REVOKED" = "ACTIVE";
      if (u.is_active === false) {
        inviteStatus = "DEACTIVATED";
      } else if (!hasAccess && revokedSet.has(u.id)) {
        inviteStatus = "REVOKED";
      } else if (invitedSet.has(u.id) && !(u as any).last_login_at) {
        inviteStatus = "PENDING_INVITE";
      }

      return {
        id: u.id,
        fullName: u.full_name || "Unnamed User",
        email: u.email || "",
        userCode: u.user_code || "",
        profilePhoto: u.profile_photo || null,
        isActive: u.is_active !== false,
        roleId: u.role_id || undefined,
        roleName: role?.name,
        roleCode: role?.code,
        departmentId: resolvedDesignDeptId || undefined,
        departmentName: resolvedDesignDeptId ? deptMap.get(resolvedDesignDeptId) : undefined,
        designationId: u.designation_id || undefined,
        designationName: u.designation_id ? desigMap.get(u.designation_id) : undefined,
        hasModuleAccess: hasAccess,
        inviteStatus,
        assignedAt: uma?.granted_at || access?.updatedAt || null,
        assignedByName: uma?.granted_by ? userNameById.get(uma.granted_by) || access?.updatedBy || null : access?.updatedBy || null,
        // Other people's access settings are for Design administrators only
        designAccess: isAccessAdmin || u.id === viewer.id ? access : null
      };
    });

    return { success: true, users: mergedUsers };
  } catch (err: any) {
    console.error("fetchDesignWorkspaceUsersAction error:", err);
    return { success: false, error: err?.message || "Failed to fetch workspace users" };
  }
}

export async function saveDesignUserAccessAction(payload: {
  userId: string;
  designRole: DesignRoleCode;
  projectAccessType: DesignProjectAccessType;
  assignedProjectIds: string[];
  assignedSubProjectIds?: string[];
  projectRoleOverrides?: { projectId: string; subProjectIds?: string[]; roleCode: string }[];
  canMatrixEdit: boolean;
  canDrawingsUpload: boolean;
  canDrawingsApproveGfc: boolean;
  canTransmittalsCreate: boolean;
  canRfisManage: boolean;
  canMastersManage: boolean;
  ticketAccessScope?: string;
  updatedBy?: string;
}): Promise<{ success: boolean; data?: any; error?: string }> {
  try {
    const adminUser = await requireDesign("admin");
    const { assertUsersActive } = await import("@/lib/users/user-directory");
    const activeCheck = await assertUsersActive([payload.userId]);
    if (!activeCheck.ok) {
      throw new Error(activeCheck.error);
    }
    const { hasPermission } = await import("@/lib/permissions");
    const isSuper = await hasPermission(adminUser.id, "SUPER_ADMIN");
    if (payload.userId === adminUser.id && !isSuper) {
      throw new Error("You cannot modify your own Design & Tracking role or scope.");
    }
    const supabase = await getSupabase();

    // Validate sub-projects belong to assigned projects when SPECIFIC
    const assignedProjectIds = payload.assignedProjectIds || [];
    let assignedSubProjectIds = payload.assignedSubProjectIds || [];
    if (assignedSubProjectIds.length > 0 && payload.projectAccessType === "SPECIFIC") {
      if (assignedProjectIds.length === 0) {
        throw new Error("Select at least one parent project before assigning sub-projects.");
      }
      const { data: validTowers } = await supabaseAdmin
        .from("design_towers")
        .select("id")
        .in("id", assignedSubProjectIds)
        .in("project_id", assignedProjectIds);
      const validSet = new Set((validTowers || []).map((t: any) => t.id));
      assignedSubProjectIds = assignedSubProjectIds.filter((id) => validSet.has(id));
    }

    const { data: prevAccess } = await supabaseAdmin
      .from("design_user_access")
      .select("design_role, project_access_type, assigned_project_ids, assigned_sub_project_ids")
      .eq("user_id", payload.userId)
      .maybeSingle();

    const record = {
      user_id: payload.userId,
      design_role: payload.designRole,
      project_access_type: payload.projectAccessType,
      assigned_project_ids: assignedProjectIds,
      assigned_sub_project_ids: assignedSubProjectIds,
      project_role_overrides: payload.projectRoleOverrides || [],
      can_matrix_edit: payload.canMatrixEdit,
      can_drawings_upload: payload.canDrawingsUpload,
      can_drawings_approve_gfc: payload.canDrawingsApproveGfc,
      can_transmittals_create: payload.canTransmittalsCreate,
      can_rfis_manage: payload.canRfisManage,
      can_masters_manage: payload.canMastersManage,
      updated_at: new Date().toISOString(),
      updated_by: payload.updatedBy || adminUser.email || "Design Administrator"
    };

    let { data, error } = await supabase
      .from("design_user_access")
      .upsert(record, { onConflict: "user_id" })
      .select()
      .single();

    if (error) {
      const adminRes = await supabaseAdmin
        .from("design_user_access")
        .upsert(record, { onConflict: "user_id" })
        .select()
        .single();
      if (adminRes.error) throw adminRes.error;
      data = adminRes.data;
    }

    try {
      const { data: moduleData } = await supabaseAdmin
        .from("modules_master")
        .select("id")
        .eq("code", "DESIGN_TRACKING")
        .maybeSingle();

      if (moduleData?.id) {
        await supabaseAdmin
          .from("user_modules")
          .upsert(
            { user_id: payload.userId, module_id: moduleData.id, is_default: false },
            { onConflict: "user_id,module_id" }
          );
      }
    } catch (modErr) {
      console.warn("user_modules sync note:", modErr);
    }

    // Sync to user_module_access table
    let moduleRoleCode = "VIEWER";
    if (payload.designRole === "DESIGN_ADMIN" || payload.canMastersManage) {
      moduleRoleCode = "DESIGN_ADMIN";
    } else if (payload.designRole === "DESIGN_LEAD" || payload.canDrawingsApproveGfc) {
      moduleRoleCode = "DESIGN_LEAD";
    } else if (payload.canMatrixEdit || payload.canDrawingsUpload || payload.canTransmittalsCreate || payload.canRfisManage) {
      moduleRoleCode = "CONTRIBUTOR";
    }

    const scopeObj = (
      (payload.projectAccessType === "SPECIFIC" || (payload.projectAccessType as any) === "ASSIGNED_ONLY") &&
      assignedProjectIds.length > 0
    )
      ? { type: "projects", project_ids: assignedProjectIds, sub_project_ids: assignedSubProjectIds }
      : { type: "all" };

    await supabaseAdmin
      .from("user_module_access")
      .upsert({
        user_id: payload.userId,
        module_code: "DESIGN_TRACKING",
        role_code: moduleRoleCode,
        scope: scopeObj,
        is_default: false,
        granted_by: adminUser.id,
        granted_at: new Date().toISOString()
      }, { onConflict: "user_id,module_code,dashboard_key" });

    invalidateModuleAccessCache(payload.userId);

    await supabaseAdmin.from("user_master_audit_logs").insert({
      user_id: payload.userId,
      operation: prevAccess ? "DESIGN_ACCESS_UPDATED" : "DESIGN_ACCESS_GRANTED",
      performed_by: adminUser.id,
      payload: {
        previous: prevAccess || null,
        next: {
          design_role: payload.designRole,
          project_access_type: payload.projectAccessType,
          assigned_project_ids: assignedProjectIds,
          assigned_sub_project_ids: assignedSubProjectIds,
        },
      },
    });

    return { success: true, data: data || record };
  } catch (err: any) {
    console.error("saveDesignUserAccessAction error:", err);
    return { success: false, error: err?.message || "Failed to save design user access" };
  }
}

export async function deleteDesignUserAccessAction(userId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const adminUser = await requireDesign("admin");
    const { data: prevAccess } = await supabaseAdmin
      .from("design_user_access")
      .select("design_role, project_access_type, assigned_project_ids, assigned_sub_project_ids")
      .eq("user_id", userId)
      .maybeSingle();

    const supabase = await getSupabase();
    const { error } = await supabase.from("design_user_access").delete().eq("user_id", userId);
    if (error) {
      await supabaseAdmin.from("design_user_access").delete().eq("user_id", userId);
    }

    await supabaseAdmin
      .from("user_module_access")
      .delete()
      .eq("user_id", userId)
      .eq("module_code", "DESIGN_TRACKING");

    await supabaseAdmin.from("user_master_audit_logs").insert({
      user_id: userId,
      operation: "DESIGN_ACCESS_REVOKED",
      performed_by: adminUser.id,
      payload: { previous: prevAccess || null },
    });

    invalidateModuleAccessCache(userId);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to revoke design access" };
  }
}

export async function fetchDesignAccessAuditAction(targetUserId?: string): Promise<{
  success: boolean;
  logs?: { id: string; userId: string; userName: string; operation: string; performedByName: string; payload: any; createdAt: string }[];
  error?: string;
}> {
  try {
    await requireDesign("admin");
    let q = supabaseAdmin
      .from("user_master_audit_logs")
      .select("id, user_id, operation, performed_by, payload, created_at")
      .in("operation", ["INVITE", "DESIGN_ACCESS_GRANTED", "DESIGN_ACCESS_UPDATED", "DESIGN_ACCESS_REVOKED"])
      .order("created_at", { ascending: false })
      .limit(200);
    if (targetUserId) q = q.eq("user_id", targetUserId);
    const [{ data, error }, { data: users }] = await Promise.all([
      q,
      supabaseAdmin.from("user_master").select("id, full_name, email"),
    ]);
    if (error) throw error;
    const uMap = new Map((users || []).map((u: any) => [u.id, u.full_name || u.email || u.id]));
    return {
      success: true,
      logs: (data || []).map((l: any) => ({
        id: l.id,
        userId: l.user_id,
        userName: uMap.get(l.user_id) || l.user_id,
        operation: l.operation,
        performedByName: l.performed_by ? uMap.get(l.performed_by) || l.performed_by : "System",
        payload: l.payload || {},
        createdAt: l.created_at,
      })),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load access audit history" };
  }
}

export async function toggleUserDesignModuleAccessAction(userId: string, enable: boolean): Promise<{ success: boolean; error?: string }> {
  try {
    const adminUser = await requireDesign("admin");
    if (enable) {
      const { assertUsersActive } = await import("@/lib/users/user-directory");
      const activeCheck = await assertUsersActive([userId]);
      if (!activeCheck.ok) {
        throw new Error(activeCheck.error);
      }
    }
    const { data: moduleData } = await supabaseAdmin
      .from("modules_master")
      .select("id")
      .eq("code", "DESIGN_TRACKING")
      .maybeSingle();

    if (!moduleData?.id) {
      return { success: false, error: "Design Tracking module definition not found" };
    }

    if (enable) {
      await supabaseAdmin
        .from("user_modules")
        .upsert(
          { user_id: userId, module_id: moduleData.id, is_default: false },
          { onConflict: "user_id,module_id" }
        );

      const { data: existingAccess } = await supabaseAdmin
        .from("design_user_access")
        .select("id")
        .eq("user_id", userId)
        .maybeSingle();

      if (!existingAccess) {
        await supabaseAdmin
          .from("design_user_access")
          .insert({
            user_id: userId,
            design_role: "DESIGN_COORDINATOR",
            project_access_type: "ALL",
            assigned_project_ids: [],
            can_matrix_edit: true,
            can_drawings_upload: true,
            can_drawings_approve_gfc: false,
            can_transmittals_create: true,
            can_rfis_manage: true,
            can_masters_manage: false,
            updated_at: new Date().toISOString(),
            updated_by: "Admin Quick Toggle"
          });
      }

      await supabaseAdmin
        .from("user_module_access")
        .upsert({
          user_id: userId,
          module_code: "DESIGN_TRACKING",
          role_code: "CONTRIBUTOR",
          scope: { type: "all" },
          is_default: false,
          granted_by: adminUser.id,
          granted_at: new Date().toISOString()
        }, { onConflict: "user_id,module_code,dashboard_key" });
    } else {
      await supabaseAdmin
        .from("user_modules")
        .delete()
        .eq("user_id", userId)
        .eq("module_id", moduleData.id);

      await supabaseAdmin
        .from("design_user_access")
        .delete()
        .eq("user_id", userId);

      await supabaseAdmin
        .from("user_module_access")
        .delete()
        .eq("user_id", userId)
        .eq("module_code", "DESIGN_TRACKING");
    }

    invalidateModuleAccessCache(userId);

    return { success: true };
  } catch (err: any) {
    console.error("toggleUserDesignModuleAccessAction error:", err);
    return { success: false, error: err?.message || "Failed to toggle user design module access" };
  }
}

export async function syncDesignTrackingBundle(bundle: {
  projects?: ProjectMaster[];
  towers?: TowerMaster[];
  packages?: WorkPackageMaster[];
  consultants?: any[];
  matrixEntries?: PackageStatusEntry[];
  lookAheads?: LookAheadEntry[];
  clearances?: StatutoryClearanceEntry[];
  drawings?: DrawingItem[];
  transmittals?: TransmittalItem[];
  rfis?: RfiItem[];
}) {
  try {
    await requireDesign("masters");
    const supabase = await getSupabase();

    if (bundle.projects && bundle.projects.length > 0) {
      await supabase.from("design_projects").upsert(bundle.projects.map(p => ({
        id: p.id,
        code: p.code,
        name: p.name,
        location: p.location,
        is_sub_project: !!p.isSubProject,
        parent_project_id: p.parentProjectId || null,
        parent_project_name: p.parentProjectName || null,
        sub_project_name: p.subProjectName || null,
        project_type: p.projectType || "Residential High-Rise",
        plot_area: p.plotArea || null,
        built_up_area: p.builtUpArea || null,
        estimated_budget: p.estimatedBudget || null,
        rera_number: p.reraNumber || null,
        project_status: p.projectStatus || "Planning & Design",
        target_completion_date: p.targetCompletionDate || null,
        lead_manager: p.leadManager || null,
        lead_manager_email: p.leadManagerEmail || null,
        tagged_consultants: p.taggedConsultants || [],
        tagged_categories: p.taggedCategories || [],
        tagged_packages: p.taggedPackages || [],
        sub_project_consultants: p.subProjectConsultants || {},
        sub_project_categories: p.subProjectCategories || {},
        sub_project_packages: p.subProjectPackages || {},
        description: p.description || "",
        created_at: p.createdAt || new Date().toISOString()
      })));
    }

    if (bundle.towers && bundle.towers.length > 0) {
      await supabase.from("design_towers").upsert(bundle.towers.map(t => ({
        id: t.id,
        project_id: t.projectId,
        project_name: t.projectName || null,
        tower_name: t.towerName,
        sub_project_code: t.subProjectCode || null,
        tower_type: t.towerType || "Sale",
        total_floors: t.totalFloors || 0,
        height_meters: t.heightMeters || 0,
        target_completion_date: t.targetCompletionDate || null,
        tagged_consultants: t.taggedConsultants || [],
        tagged_categories: t.taggedCategories || [],
        tagged_packages: t.taggedPackages || [],
        description: t.description || "",
        created_at: t.createdAt || new Date().toISOString()
      })));
    }

    if (bundle.transmittals && bundle.transmittals.length > 0) {
      await supabase.from("design_transmittals").upsert(bundle.transmittals.map(t => ({
        id: t.id,
        transmittal_number: t.transmittalNumber,
        project_id: t.projectId || null,
        project_name: t.projectName,
        tower_name: t.towerName || "",
        issue_date: t.issueDate,
        purpose: t.purpose,
        recipient_agency: t.recipientAgency,
        recipient_contact: t.recipientContact || "",
        issued_by: t.issuedBy,
        drawing_ids: t.drawingIds || [],
        drawings_data: t.drawingDetails || [],
        remarks: t.remarks || "",
        status: t.status,
        acknowledged_at: t.acknowledgedAt || null,
        acknowledged_by: t.acknowledgedBy || null
      })));
    }

    if (bundle.rfis && bundle.rfis.length > 0) {
      await supabase.from("design_rfis").upsert(bundle.rfis.map(r => ({
        id: r.id,
        rfi_number: r.rfiNumber,
        project_id: r.projectId || null,
        project_name: r.projectName,
        tower_name: r.towerName || "",
        discipline: r.discipline,
        drawing_code: r.drawingCode || "",
        drawing_title: r.drawingTitle || "",
        subject: r.subject,
        query_description: r.queryDescription,
        raised_by: r.raisedBy,
        raised_date: r.raisedDate,
        assigned_consultant: r.assignedConsultant,
        priority: r.priority,
        target_resolution_date: r.targetResolutionDate || null,
        status: r.status,
        consultant_response: r.consultantResponse || "",
        responded_by: r.respondedBy || "",
        responded_date: r.respondedDate || null,
        resolving_revision_number: r.resolvingRevisionNumber || ""
      })));
    }

    return { success: true };
  } catch (err: any) {
    console.warn("syncDesignTrackingBundle database persistence note:", err?.message);
    return { success: false, error: err?.message };
  }
}
