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
  actorName: string;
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
    const actorMap = new Map<string, { fullName: string; email: string | null }>();
    if (actorIds.length > 0) {
      const { data: users } = await supabaseAdmin
        .from("user_master")
        .select("id, full_name, email")
        .in("id", actorIds);
      for (const u of users || []) {
        actorMap.set(u.id, { fullName: u.full_name || u.email || "User", email: u.email || null });
      }
    }

    const rows = entries.map((e) => {
      const resolved = e.actorId ? actorMap.get(e.actorId) : undefined;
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
        actor_department_id: e.actorDepartmentId || null,
        actor_department_name: e.actorDepartmentName || null,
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

  const [fieldRes, coordRes, revRes, deptsRes] = await Promise.all([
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

  const deptNames = new Map<string, string>((deptsRes.data || []).map((d: any) => [d.id, d.name]));
  const userIdsToResolve = new Set<string>();
  for (const r of coordRes.data || []) {
    if (r.actor_id) userIdsToResolve.add(r.actor_id);
    if (r.previous_responsible_user_id) userIdsToResolve.add(r.previous_responsible_user_id);
    if (r.new_responsible_user_id) userIdsToResolve.add(r.new_responsible_user_id);
  }
  for (const r of dmacAuditRows || []) {
    if (r.actor_id) userIdsToResolve.add(r.actor_id);
  }

  const userNames = new Map<string, string>();
  if (userIdsToResolve.size > 0) {
    const { data: users } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, email")
      .in("id", Array.from(userIdsToResolve));
    for (const u of users || []) {
      userNames.set(u.id, u.full_name || u.email || "User");
    }
  }

  const items: UnifiedDesignAuditItem[] = [];

  for (const f of fieldRes.data || []) {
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
      actorName: f.actor_name || f.actor_email || "System",
      actorDepartmentName: f.actor_department_name || (f.actor_department_id ? deptNames.get(f.actor_department_id) || null : null),
      details: (f.details && typeof f.details === "object" ? f.details : {}) as Record<string, any>,
      createdAt: f.created_at,
    });
  }

  for (const c of coordRes.data || []) {
    const prevDept = c.previous_responsible_department_id ? deptNames.get(c.previous_responsible_department_id) || null : null;
    const nextDept = c.new_responsible_department_id ? deptNames.get(c.new_responsible_department_id) || null : null;
    const prevUser = c.previous_responsible_user_id ? userNames.get(c.previous_responsible_user_id) || null : null;
    const nextUser = c.new_responsible_user_id ? userNames.get(c.new_responsible_user_id) || null : null;
    const details = (c.details && typeof c.details === "object" ? c.details : {}) as Record<string, any>;

    let fieldLabel: string | null = "Workflow Status";
    let oldDisplay: string | null = c.previous_status || null;
    let newDisplay: string | null = c.new_status || null;

    if (prevDept !== nextDept && (prevDept || nextDept)) {
      fieldLabel = "Department / Scope";
      oldDisplay = prevDept || "Unassigned";
      newDisplay = nextDept || "Unassigned";
    } else if (prevUser !== nextUser && (prevUser || nextUser)) {
      fieldLabel = "Responsible Owner";
      oldDisplay = prevUser || "Unassigned";
      newDisplay = nextUser || "Unassigned";
    }

    items.push({
      id: `coord:${c.id}`,
      source: "COORDINATION",
      action: c.action,
      entityType: "COORDINATION",
      revisionNo: Number(c.rev_no || 0),
      fieldName: fieldLabel === "Department / Scope" ? "receiving_department_id" : fieldLabel === "Responsible Owner" ? "current_responsible_user_id" : "coordination_status_code",
      fieldLabel,
      oldDisplay,
      newDisplay,
      reason: details.remarks || details.reason || details.scopeNote || null,
      actorName: (c.actor_id && userNames.get(c.actor_id)) || c.actor_email || "System",
      actorDepartmentName: c.actor_department_id ? deptNames.get(c.actor_department_id) || null : nextDept,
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
    const revNo = d.entity_type === "REVISION" ? (revNoById.get(d.entity_id) ?? Number(det.rev_no || 0)) : Number(det.rev_no || 0);
    items.push({
      id: `dmac:${d.id}`,
      source: "DMAC_AUDIT",
      action: d.action,
      entityType: d.entity_type,
      revisionNo: revNo,
      fieldName: d.action === "REVIEW" ? "approval_decision" : "revision_lifecycle",
      fieldLabel: d.action === "REVIEW" ? "Approval Review" : d.action === "GFC_RELEASE" ? "GFC Stamp" : d.action === "UPLOAD" ? "Revision Uploaded" : "Drawing Registered",
      oldDisplay: null,
      newDisplay: det.decision_code ? `Code ${det.decision_code}` : det.file_name || det.drawing_number || d.action,
      reason: det.remarks || det.change_summary || null,
      actorName: (d.actor_id && userNames.get(d.actor_id)) || d.actor_email || "System",
      actorDepartmentName: null,
      details: det,
      createdAt: d.created_at,
    });
  }

  return items
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);
}
