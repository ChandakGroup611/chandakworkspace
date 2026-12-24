import { supabaseAdmin } from "@/lib/supabase/service_role";

export interface DesignFieldAuditEntry {
  drawingId: string;
  drawingNumber?: string | null;
  trackerId?: string | null;
  taskId?: string | null;
  revisionNo?: number;
  entityType?: "DRAWING" | "REVISION" | "TASK" | "COORDINATION" | "APPROVAL" | "TEAM" | "DEPARTMENT" | "COMMENT";
  action: string;
  fieldName: string;
  fieldLabel: string;
  oldValue?: string | null;
  newValue?: string | null;
  oldDisplay?: string | null;
  newDisplay?: string | null;
  reason?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  actorDepartmentId?: string | null;
  actorDepartmentName?: string | null;
  details?: Record<string, any>;
}

export interface UnifiedDesignAuditItem {
  id: string;
  source: "FIELD_AUDIT" | "COORDINATION" | "DMAC_AUDIT";
  action: string;
  entityType: string;
  revisionNo: number;
  fieldName: string | null;
  fieldLabel: string | null;
  oldDisplay: string | null;
  newDisplay: string | null;
  reason: string | null;
  actorId?: string | null;
  actorName: string;
  actorDepartmentId?: string | null;
  actorDepartmentName: string | null;
  details: Record<string, any>;
  createdAt: string;
}

const normVal = (v: unknown): string | null => {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v)) {
    const clean = v.map(String).filter(Boolean).sort();
    return clean.length ? clean.join(",") : null;
  }
  if (typeof v === "object") return JSON.stringify(v);
  return String(v).trim() || null;
};

/** Appends immutable field-level audit entries to public.design_field_audit_logs. */
export async function recordDesignFieldAudit(entries: DesignFieldAuditEntry[]): Promise<void> {
  if (!entries.length) return;
  try {
    const actorIds = Array.from(new Set(entries.map((e) => e.actorId).filter((x): x is string => Boolean(x))));
    const actorMap = new Map<string, { fullName: string; email: string | null; designDeptId: string | null; coreDeptId: string | null }>();
    if (actorIds.length > 0) {
      const { data: users } = await supabaseAdmin
        .from("user_master")
        .select("id, full_name, email, design_department_id, department_id")
        .in("id", actorIds);
      for (const u of users || []) {
        actorMap.set(u.id, {
          fullName: u.full_name || u.email || "User",
          email: u.email || null,
          designDeptId: u.design_department_id || null,
          coreDeptId: u.department_id || null,
        });
      }
    }

    const deptIds = new Set<string>();
    for (const e of entries) {
      if (e.actorDepartmentId) deptIds.add(e.actorDepartmentId);
      const u = e.actorId ? actorMap.get(e.actorId) : undefined;
      if (u?.designDeptId) deptIds.add(u.designDeptId);
      if (u?.coreDeptId) deptIds.add(u.coreDeptId);
    }

    const deptNameMap = new Map<string, string>();
    if (deptIds.size > 0) {
      const idsArr = Array.from(deptIds);
      const [{ data: dDepts }, { data: cDepts }] = await Promise.all([
        supabaseAdmin.from("design_departments").select("id, name").in("id", idsArr),
        supabaseAdmin.from("departments").select("id, name").in("id", idsArr),
      ]);
      for (const d of cDepts || []) deptNameMap.set(d.id, d.name);
      for (const d of dDepts || []) deptNameMap.set(d.id, d.name);
    }

    const rows = entries.map((e) => {
      const resolved = e.actorId ? actorMap.get(e.actorId) : undefined;
      const resolvedDeptId = e.actorDepartmentId || resolved?.designDeptId || resolved?.coreDeptId || null;
      const resolvedDeptName = e.actorDepartmentName || (resolvedDeptId ? deptNameMap.get(resolvedDeptId) || null : null);
      return {
        drawing_id: e.drawingId,
        drawing_number: e.drawingNumber || "",
        tracker_id: e.trackerId || null,
        task_id: e.taskId || null,
        revision_no: Number(e.revisionNo || 0),
        entity_type: e.entityType || "DRAWING",
        action: e.action,
        field_name: e.fieldName,
        field_label: e.fieldLabel,
        old_value: e.oldValue ?? null,
        new_value: e.newValue ?? null,
        old_display: e.oldDisplay ?? e.oldValue ?? null,
        new_display: e.newDisplay ?? e.newValue ?? null,
        reason: e.reason || null,
        actor_id: e.actorId || null,
        actor_name: e.actorName || resolved?.fullName || e.actorEmail || "System",
        actor_email: e.actorEmail || resolved?.email || null,
        actor_department_id: resolvedDeptId,
        actor_department_name: resolvedDeptName,
        details: e.details || {},
      };
    });

    await supabaseAdmin.from("design_field_audit_logs").insert(rows);
  } catch (err) {
    console.error("recordDesignFieldAudit error:", err);
  }
}

export interface TrackedFieldSpec {
  key: string;
  label: string;
  format?: (val: unknown) => string | null;
}

/** Compares before vs after snapshots and records one field-to-field audit row per modified field. */
export async function computeAndRecordFieldDiffs(params: {
  drawingId: string;
  drawingNumber?: string | null;
  trackerId?: string | null;
  taskId?: string | null;
  revisionNo?: number;
  entityType?: DesignFieldAuditEntry["entityType"];
  action: string;
  reason?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  actorDepartmentId?: string | null;
  actorDepartmentName?: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  fields: TrackedFieldSpec[];
  details?: Record<string, any>;
}): Promise<number> {
  const entries: DesignFieldAuditEntry[] = [];
  for (const f of params.fields) {
    const oldRaw = normVal(params.before[f.key]);
    const newRaw = normVal(params.after[f.key]);
    if (oldRaw === newRaw) continue;
    const oldDisp = f.format ? f.format(params.before[f.key]) : oldRaw;
    const newDisp = f.format ? f.format(params.after[f.key]) : newRaw;
    if ((oldDisp ?? "—") === (newDisp ?? "—")) continue;
    entries.push({
      drawingId: params.drawingId,
      drawingNumber: params.drawingNumber,
      trackerId: params.trackerId,
      taskId: params.taskId,
      revisionNo: params.revisionNo,
      entityType: params.entityType || "DRAWING",
      action: params.action,
      fieldName: f.key,
      fieldLabel: f.label,
      oldValue: oldRaw,
      newValue: newRaw,
      oldDisplay: oldDisp ?? "—",
      newDisplay: newDisp ?? "—",
      reason: params.reason,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorDepartmentId: params.actorDepartmentId,
      actorDepartmentName: params.actorDepartmentName,
      details: params.details,
    });
  }
  await recordDesignFieldAudit(entries);
  return entries.length;
}

/**
 * Fetches unified chronological field-to-field, coordination, and DMAC/DMS drawing audit logs,
 * hydrating department and user display names for previously hidden transition columns.
 */
export async function fetchUnifiedDesignFieldAuditLogs(params: {
  drawingId?: string | null;
  trackerId?: string | null;
  taskId?: string | null;
  limit?: number;
}): Promise<UnifiedDesignAuditItem[]> {
  const limit = Math.min(200, Math.max(20, params.limit || 100));
  let drawingId = params.drawingId || null;

  if (!drawingId && params.trackerId) {
    const { data: tr } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("drawing_id")
      .eq("id", params.trackerId)
      .maybeSingle();
    drawingId = tr?.drawing_id || null;
  }
  if (!drawingId && params.taskId) {
    const { data: tr } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("drawing_id")
      .eq("active_task_id", params.taskId)
      .maybeSingle();
    drawingId = tr?.drawing_id || null;
  }

  if (!drawingId) return [];

  const [fieldRes, coordRes, revRes, deptsRes, coreDeptsRes] = await Promise.all([
    supabaseAdmin
      .from("design_field_audit_logs")
      .select("*")
      .eq("drawing_id", drawingId)
      .order("created_at", { ascending: false })
      .limit(limit),
    supabaseAdmin
      .from("drawing_coordination_audit_logs")
      .select("*")
      .eq("drawing_id", drawingId)
      .order("created_at", { ascending: false })
      .limit(limit),
    supabaseAdmin
      .from("dmac_drawing_revisions")
      .select("id, rev_no")
      .eq("drawing_id", drawingId),
    supabaseAdmin
      .from("design_departments")
      .select("id, name, code"),
    supabaseAdmin
      .from("departments")
      .select("id, name")
      .eq("is_deleted", false),
  ]);

  const revIds = (revRes.data || []).map((r: any) => r.id as string);
  const revNoById = new Map<string, number>((revRes.data || []).map((r: any) => [r.id, Number(r.rev_no || 0)]));
  const dmsEntityIds = [drawingId, ...revIds];

  const { data: dmacAuditRows } = await supabaseAdmin
    .from("dms_audit_logs")
    .select("id, action, entity_type, entity_id, actor_id, actor_email, details, created_at")
    .in("entity_id", dmsEntityIds)
    .in("entity_type", ["DRAWING", "REVISION"])
    .order("created_at", { ascending: false })
    .limit(limit);

  const deptNames = new Map<string, string>();
  for (const d of coreDeptsRes.data || []) deptNames.set(d.id, d.name);
  for (const d of deptsRes.data || []) deptNames.set(d.id, d.name);

  const userIdsToResolve = new Set<string>();
  for (const r of fieldRes.data || []) {
    if (r.actor_id) userIdsToResolve.add(r.actor_id);
  }
  for (const r of coordRes.data || []) {
    if (r.actor_id) userIdsToResolve.add(r.actor_id);
    if (r.previous_responsible_user_id) userIdsToResolve.add(r.previous_responsible_user_id);
    if (r.new_responsible_user_id) userIdsToResolve.add(r.new_responsible_user_id);
  }
  for (const r of dmacAuditRows || []) {
    if (r.actor_id) userIdsToResolve.add(r.actor_id);
  }

  const userNames = new Map<string, string>();
  const userDeptIdMap = new Map<string, string>();
  if (userIdsToResolve.size > 0) {
    const { data: users } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, email, design_department_id, department_id")
      .in("id", Array.from(userIdsToResolve));
    for (const u of users || []) {
      userNames.set(u.id, u.full_name || u.email || "User");
      const dId = u.design_department_id || u.department_id || null;
      if (dId) userDeptIdMap.set(u.id, dId);
    }
  }

  const resolveActorDept = (actorId?: string | null, explicitDeptId?: string | null, explicitDeptName?: string | null) => {
    const dId = explicitDeptId || (actorId ? userDeptIdMap.get(actorId) || null : null);
    const dName = explicitDeptName || (dId ? deptNames.get(dId) || null : null);
    return { deptId: dId, deptName: dName };
  };

  const eventFamily = (action: string): string => {
    const a = String(action || "").toUpperCase();
    if (a.startsWith("APPROVAL_CODE_") || a === "REVIEW" || a.startsWith("DRAWING_APPROVED")) return "APPROVAL";
    if (a === "AUTO_RECEIVED_ON_VIEW" || a.includes("RECEIVED_CONFIRMED")) return "RECEIPT";
    if (a === "DESIGN_ACCEPTED" || a === "REVIEW_OUTCOME_ACCEPT" || a === "COORDINATION_CLOSED") return "ACCEPT";
    if (a.includes("RETURNED") || a.includes("RETURN_FOR_REVISION") || a.includes("QUERY_RAISED")) return "RETURN_QUERY";
    if (a === "TRACKING_STATUS_UPDATED") return "STATUS";
    if (a === "TEAM_ASSIGNMENT_UPDATED") return "TEAM";
    if (a === "DEPARTMENT_TRANSFERRED") return "TRANSFER";
    if (a === "SCHEDULE_AND_HANDOVER_UPDATED") return "SCHEDULE";
    if (a === "UPLOAD" || a.includes("REVISION_UPLOADED") || a.includes("REVISION_RESUBMITTED") || a.includes("DRAWING_UPLOADED")) return "REVISION_UPLOAD";
    if (a === "DESIGN_TASK_CREATED" || a === "TASK_CREATED_AND_HANDED_OVER") return "TASK_CREATE";
    if (a === "CREATE" || a === "DESIGN_DRAWING_REGISTERED") return "DRAWING_CREATE";
    return a;
  };

  const fieldRows = fieldRes.data || [];
  const hasFieldEvent = (family: string, revNo: number, createdAtIso: string, windowMs = 15000): boolean => {
    const targetMs = new Date(createdAtIso).getTime();
    return fieldRows.some((f: any) => {
      const fFam = eventFamily(f.action);
      if (fFam !== family) return false;
      if (Number(f.revision_no || 0) !== Number(revNo || 0)) return false;
      const fMs = new Date(f.created_at).getTime();
      return Math.abs(fMs - targetMs) <= windowMs;
    });
  };

  const items: UnifiedDesignAuditItem[] = [];

  for (const f of fieldRows) {
    const actorDept = resolveActorDept(f.actor_id, f.actor_department_id, f.actor_department_name);
    items.push({
      id: `field:${f.id}`,
      source: "FIELD_AUDIT",
      action: f.action,
      entityType: f.entity_type,
      revisionNo: Number(f.revision_no || 0),
      fieldName: f.field_name,
      fieldLabel: f.field_label,
      oldDisplay: f.old_display ?? f.old_value ?? null,
      newDisplay: f.new_display ?? f.new_value ?? null,
      reason: f.reason || null,
      actorId: f.actor_id || null,
      actorName: f.actor_name || (f.actor_id && userNames.get(f.actor_id)) || f.actor_email || "System",
      actorDepartmentId: actorDept.deptId,
      actorDepartmentName: actorDept.deptName,
      details: (f.details && typeof f.details === "object" ? f.details : {}) as Record<string, any>,
      createdAt: f.created_at,
    });
  }

  for (const c of coordRes.data || []) {
    const revNo = Number(c.rev_no || 0);
    const fam = eventFamily(c.action);
    // Deduplicate against primary FIELD_AUDIT entries for the exact same action & revision
    if (hasFieldEvent(fam, revNo, c.created_at)) continue;

    const prevDept = c.previous_responsible_department_id ? deptNames.get(c.previous_responsible_department_id) || null : null;
    const nextDept = c.new_responsible_department_id ? deptNames.get(c.new_responsible_department_id) || null : null;
    const prevUser = c.previous_responsible_user_id ? userNames.get(c.previous_responsible_user_id) || null : null;
    const nextUser = c.new_responsible_user_id ? userNames.get(c.new_responsible_user_id) || null : null;
    const details = (c.details && typeof c.details === "object" ? c.details : {}) as Record<string, any>;

    let fieldName = "coordination_status_code";
    let fieldLabel: string | null = "Workflow Status";
    let oldDisplay: string | null = c.previous_status || null;
    let newDisplay: string | null = c.new_status || null;

    if (
      ["DEPARTMENT_TRANSFERRED", "TASK_CREATED_AND_HANDED_OVER"].includes(c.action) &&
      prevDept !== nextDept &&
      (prevDept || nextDept)
    ) {
      fieldName = "receiving_department_id";
      fieldLabel = "Department / Scope";
      oldDisplay = prevDept || "Unassigned";
      newDisplay = nextDept || "Unassigned";
    } else if (c.action === "TEAM_ASSIGNMENT_UPDATED") {
      if (prevUser === nextUser) continue;
      fieldName = "current_responsible_user_id";
      fieldLabel = "Responsible Owner";
      oldDisplay = prevUser || "Unassigned";
      newDisplay = nextUser || "Unassigned";
    } else if (c.action === "SCHEDULE_AND_HANDOVER_UPDATED") {
      fieldName = "schedule";
      fieldLabel = "Schedule";
      oldDisplay = prevDept && nextDept && prevDept !== nextDept ? prevDept : null;
      newDisplay =
        [
          nextDept && prevDept !== nextDept ? `Dept: ${nextDept}` : null,
          details.nextCheckCode ? `Check: ${details.nextCheckCode}` : null,
        ]
          .filter(Boolean)
          .join(" · ") || "Schedule updated";
    }

    if (oldDisplay === newDisplay && !details.remarks && !details.reason && !details.scopeNote) continue;

    const actorDept = resolveActorDept(c.actor_id, c.actor_department_id, null);
    items.push({
      id: `coord:${c.id}`,
      source: "COORDINATION",
      action: c.action,
      entityType: fam === "TRANSFER" ? "DEPARTMENT" : fam === "TEAM" ? "TEAM" : fam === "APPROVAL" ? "APPROVAL" : "COORDINATION",
      revisionNo: revNo,
      fieldName,
      fieldLabel,
      oldDisplay,
      newDisplay,
      reason: details.remarks || details.reason || details.scopeNote || null,
      actorId: c.actor_id || null,
      actorName: (c.actor_id && userNames.get(c.actor_id)) || c.actor_email || "System",
      actorDepartmentId: actorDept.deptId,
      actorDepartmentName: actorDept.deptName,
      details: {
        ...details,
        previousStatus: c.previous_status,
        newStatus: c.new_status,
        previousDepartmentName: prevDept,
        newDepartmentName: nextDept,
        previousUserName: prevUser,
        newUserName: nextUser,
      },
      createdAt: c.created_at,
    });
  }

  for (const d of dmacAuditRows || []) {
    const det = (d.details && typeof d.details === "object" ? d.details : {}) as Record<string, any>;
    const revStr = String(det.revision || "").replace(/^R/i, "");
    const revNo =
      d.entity_type === "REVISION"
        ? revNoById.get(d.entity_id) ?? Number(det.rev_no || revStr || 0)
        : Number(det.rev_no || revStr || 0);
    const fam = eventFamily(d.action);

    if (d.action === "REVIEW" && (hasFieldEvent("APPROVAL", revNo, d.created_at, 60000) || fieldRows.some((f: any) => String(f.action).startsWith("APPROVAL_CODE_") && Number(f.revision_no || 0) === revNo))) {
      continue;
    }
    if (d.action === "UPLOAD" && hasFieldEvent("REVISION_UPLOAD", revNo, d.created_at, 60000)) {
      continue;
    }
    if (d.action === "CREATE" && hasFieldEvent("DRAWING_CREATE", revNo, d.created_at, 60000)) {
      continue;
    }

    const codeVal = String(det.code || det.decision_code || "").trim();
    const revLabel = det.revision || (Number.isFinite(revNo) ? `R${revNo}` : "");
    const drwNo = det.drawingNumber || det.drawing_number || "";
    const actorDept = resolveActorDept(d.actor_id, null, null);

    let entityType = "DRAWING";
    let fieldName = "revision_lifecycle";
    let fieldLabel = "Drawing Event";
    let oldDisplay: string | null = null;
    let newDisplay: string | null = null;

    if (d.action === "CREATE") {
      entityType = "DRAWING";
      fieldName = "drawing_number";
      fieldLabel = "Drawing Registered";
      newDisplay = [drwNo, det.title].filter(Boolean).join(" — ") || "Drawing registered";
    } else if (d.action === "UPLOAD") {
      entityType = "REVISION";
      fieldName = "latest_rev_no";
      fieldLabel = "Sheet Uploaded";
      newDisplay = [revLabel, det.file_name, det.files ? `${det.files} file(s)` : null].filter(Boolean).join(" · ") || "Drawing sheet uploaded";
    } else if (d.action === "REVIEW") {
      entityType = "APPROVAL";
      fieldName = "approval_decision";
      fieldLabel = "Approval Review";
      oldDisplay = "Under review";
      newDisplay = codeVal
        ? ["A", "B"].includes(codeVal.toUpperCase())
          ? `Approved (Code ${codeVal.toUpperCase()})`
          : `Returned (Code ${codeVal.toUpperCase()})`
        : "Reviewed";
    } else if (d.action === "GFC_RELEASE") {
      entityType = "APPROVAL";
      fieldName = "current_status";
      fieldLabel = "GFC Stamp";
      oldDisplay = "Approved";
      newDisplay = revLabel ? `${revLabel} · Released for construction` : "Released for construction";
    }

    items.push({
      id: `dmac:${d.id}`,
      source: "DMAC_AUDIT",
      action: d.action,
      entityType,
      revisionNo: revNo,
      fieldName,
      fieldLabel,
      oldDisplay,
      newDisplay,
      reason: det.remarks || det.change_summary || null,
      actorId: d.actor_id || null,
      actorName: (d.actor_id && userNames.get(d.actor_id)) || d.actor_email || "System",
      actorDepartmentId: actorDept.deptId,
      actorDepartmentName: actorDept.deptName,
      details: det,
      createdAt: d.created_at,
    });
  }

  return items
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);
}
