"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getSessionUser } from "@/lib/permissions/authorize";
import { getModuleRole, isSuperAdmin } from "@/lib/permissions/module-access";
import { canLiaison } from "@/lib/permissions/modules/liaison";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";
import { readExtendedSettingsRaw } from "@/lib/actions/liaison-daily";
import { coversLiaisonProject, liaisonProjectIds } from "@/lib/liaison/project-scope";
import { getApprovalLevels, milestoneApprovers } from "@/lib/liaison/approval-chain";
import { isLiaisonAdminOrManagement } from "@/lib/liaison/milestone-versions";
import { isClosedCaseStatus } from "@/lib/liaison/constants";
import { timelineProjects } from "@/lib/liaison/timeline-view";
import { weeklyDrift, type VersionEnd } from "@/lib/liaison/drift-trend";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

export interface CommandCenterFilters {
  project?: string;
  owner?: string;
  authority?: string;
  days?: number;
}

export interface CommandCenterData {
  today: string;
  user: {
    id: string;
    name: string;
    firstName: string;
    roleCode: string;
    roleName: string;
    isFullEdit: boolean;
    canCreateMilestone: boolean;
    canExport: boolean;
    canViewReports: boolean;
  };
  scope: {
    activeProjectCount: number;
    selfMaxDays: number;
    managerMaxDays: number;
    l1Name: string | null;
    l2Name: string | null;
    pendingOnMeCount: number;
  };
  kpis: {
    activeMilestones: number;
    parentMilestones: number;
    subMilestones: number;
    totalStages: number;
    behindPlan: number;
    behindCritical: number;
    behindMinor: number;
    pendingApprovals: number;
    pendingBatchCount: number;
    pendingMilestoneCount: number;
    pendingWorkflowCount: number;
    escalationsCount: number;
    avgTurnaroundDays: number | null;
    maxDriftDays: number;
    withAuthorityCount: number;
    dailyCompliancePct: number;
    activeUsersLoggedToday: number;
    activeUsersTotal: number;
  };
  statusBreakdown: { label: string; count: number; pct: number; tone: "info" | "warning" | "primary" | "danger" | "success" }[];
  authorityAging: { id: string; name: string; openCount: number; overdueCount: number; avgWaitDays: number }[];
  driftTrend: { label: string; days: number; isCurrent?: boolean }[];
  complianceTrend: { date: string; label: string; count: number; isToday: boolean }[];
  approvalQueue: {
    id: string;
    ref: string;
    title: string;
    subtitle: string;
    routing: string;
    impactLabel: string;
    href: string;
    tone: "danger" | "warning" | "info" | "primary";
    typeLabel: string;
    requesterName: string;
    approverName: string;
    ageDays: number;
  }[];
  upcomingDeadlines: {
    id: string;
    date: string;
    label: string;
    sublabel: string;
    riskLabel: string;
    tone: "success" | "warning" | "danger";
    href?: string;
  }[];
  projectHealth: {
    id: string;
    name: string;
    openMilestones: number;
    subMilestones: number;
    stagesTotal: number;
    stagesDone: number;
    progressPct: number;
    pendingApprovals: number;
    maxDriftDays: number;
    currentVersionNo: number;
  }[];
  teamWorkload: {
    id: string;
    name: string;
    roleName: string;
    l1ManagerName: string;
    milestonesOwned: number;
    pendingOnApprover: number;
    logsLast7d: number;
    lastLogDate: string | null;
    compliantToday: boolean;
  }[];
  versionDriftRows: {
    id: string;
    caseNo: string;
    title: string;
    projectName: string;
    baseStart: string | null;
    baseEnd: string | null;
    currentEnd: string | null;
    driftDays: number;
    versionNo: number;
    approvalStatus: string;
  }[];
  holidayRisks: {
    id: string;
    date: string;
    name: string;
    caseNo: string;
    title: string;
    reason: string;
  }[];
  filterOptions: {
    projects: { id: string; name: string }[];
    owners: { id: string; name: string }[];
    authorities: { id: string; name: string }[];
  };
  appliedFilters: {
    project: string;
    owner: string;
    authority: string;
    days: number;
  };
}

function diffDaysIso(a: string, b: string): number {
  return Math.round(
    (new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime()) / 86400000
  );
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function shortDayLabel(iso: string): string {
  const m = Number(iso.slice(5, 7)) - 1;
  return `${iso.slice(8, 10)} ${SHORT_MONTHS[m] || ""}`;
}

export async function getLiaisonCommandCenterData(
  filters: CommandCenterFilters = {}
): Promise<Result<CommandCenterData>> {
  const user = await getSessionUser();
  if (!user) return fail("Please sign in to view Liaison Tracker.");

  const [role, superAdmin, profile, canView, canCreateMs, canManage, canExport, canViewReports, extSettings, myLevels] = await Promise.all([
    getModuleRole(user.id, "LIAISON"),
    isSuperAdmin(user.id),
    supabaseAdmin.from("user_master").select("full_name, email").eq("id", user.id).maybeSingle(),
    Promise.all([canLiaison(user.id, "LIAISON_DASHBOARD_VIEW"), canLiaison(user.id, "LIAISON_REPORT_VIEW")]).then((r) => r.some(Boolean)),
    canLiaison(user.id, "LIAISON_CASE_CREATE"),
    canLiaison(user.id, "LIAISON_MANAGE"),
    canLiaison(user.id, "LIAISON_EXPORT"),
    canLiaison(user.id, "LIAISON_REPORT_VIEW"),
    readExtendedSettingsRaw(),
    getApprovalLevels(user.id, null, "MILESTONE"),
  ]);

  if ((!role && !superAdmin) || role?.scope?.type === "none" || !canView) {
    return fail("You do not have access to Liaison Tracker.");
  }

  const roleCode = String(role?.role_code || (superAdmin ? "SUPER_ADMIN" : "STANDARD")).toUpperCase();
  const roleName = superAdmin
    ? "Super Admin"
    : role?.role_name || (canManage ? "Liaison Admin" : "Liaison User");
  const isFullEdit =
    superAdmin ||
    isLiaisonAdminOrManagement({
      roleCode,
      permissions: canManage ? ["LIAISON_MANAGE"] : [],
    });

  const scopeProjectIds = superAdmin ? null : liaisonProjectIds(role?.scope);

  const today = todayIST();
  const dayWindow = Math.max(7, Math.min(365, Number(filters.days || 30)));
  const sevenDaysAgo = addDaysYYYYMMDD(today, -6) || today;
  const fourteenDaysAhead = addDaysYYYYMMDD(today, 14) || today;

  // Strictly active projects only (zero soft-deleted ghosts like Greenairy!)
  const { data: activeProjectsRaw } = await supabaseAdmin
    .from("liaison_projects")
    .select("id, name")
    .eq("is_deleted", false)
    .order("name", { ascending: true });

  const scopedProjects = (activeProjectsRaw || []).filter(
    (p) => scopeProjectIds === null || scopeProjectIds.includes(String(p.id))
  );
  const projectMap = new Map(scopedProjects.map((p) => [String(p.id), String(p.name)]));
  const activeProjIds = scopedProjects.map((p) => String(p.id));
  const selectedProjId = filters.project && projectMap.has(filters.project) ? filters.project : "";
  const queryProjIds = selectedProjId ? [selectedProjId] : activeProjIds;
  const none = ["00000000-0000-0000-0000-000000000000"];
  const inProj = queryProjIds.length ? queryProjIds : none;

  const [
    openRes,
    casesRes,
    approvalsRes,
    authoritiesRes,
    logsRes,
    settingsRes,
    accessRowsRes,
  ] = await Promise.all([
    supabaseAdmin
      .from("liaison_cases")
      .select("project_id, status")
      .eq("is_deleted", false)
      .in("project_id", activeProjIds.length ? activeProjIds : none)
      .limit(10000),
    supabaseAdmin
      .from("liaison_cases")
      .select(
        "id, case_no, title, project_id, owner_id, parent_case_id, status, approval_status, approval_level, approval_requested_by, created_by, current_version_no, start_date, end_date, target_date, original_start_date, original_end_date, extended_days, created_at"
      )
      .eq("is_deleted", false)
      .in("project_id", inProj)
      .order("case_no", { ascending: true }),
    supabaseAdmin
      .from("liaison_approval_requests")
      .select(
        "id, request_no, request_type, project_id, case_id, requester_id, current_approver_id, current_step_seq, total_steps, status, title, reason, payload_json, created_at, decided_at"
      )
      .in("project_id", inProj)
      .order("created_at", { ascending: false })
      .limit(200),
    supabaseAdmin
      .from("liaison_authorities")
      .select("id, name")
      .eq("is_deleted", false)
      .order("name", { ascending: true }),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id, log_date, user_id, created_by, project_id, case_id")
      .eq("is_deleted", false)
      .in("project_id", inProj)
      .gte("log_date", addDaysYYYYMMDD(today, -Math.min(Math.max(dayWindow, 30), 90)) || sevenDaysAgo)
      .order("log_date", { ascending: false })
      .limit(5000),
    supabaseAdmin
      .from("liaison_settings")
      .select("weekly_off, holidays")
      .eq("id", 1)
      .maybeSingle(),
    supabaseAdmin
      .from("user_module_access")
      .select("user_id, role_code, scope")
      .eq("module_code", "LIAISON"),
  ]);

  // Only open projects are listed: one whose milestones are all closed is closed, the same rule as the Timeline.
  // A closed project that is already picked (an old link) stays, so its filter still shows.
  const closedIds = new Set(
    timelineProjects(
      scopedProjects.map((p) => ({ id: String(p.id), name: String(p.name) })),
      (openRes.data || []).map((c) => ({ project_id: String(c.project_id), closed: isClosedCaseStatus(c.status) }))
    ).filter((p) => p.closed).map((p) => p.id)
  );
  const openProjects = scopedProjects.filter((p) => !closedIds.has(String(p.id)) || String(p.id) === selectedProjId);

  const rawCases = casesRes.data || [];
  const selectedOwnerId = filters.owner || "";
  const cases = selectedOwnerId ? rawCases.filter((c) => String(c.owner_id || "") === selectedOwnerId) : rawCases;
  const caseIds = cases.map((c) => String(c.id));
  const inCases = caseIds.length ? caseIds : none;

  const [stagesRes, lettersRes] = await Promise.all([
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, case_id, seq, name, status, authority_id, planned_start, planned_end, actual_end, updated_at")
      .in("case_id", inCases)
      .order("seq", { ascending: true }),
    supabaseAdmin
      .from("liaison_letters")
      .select("id, case_id, direction, ref_no, reply_due, status")
      .eq("is_deleted", false)
      .in("case_id", inCases)
      .limit(500),
  ]);

  const allStages = stagesRes.data || [];
  const selectedAuthId = filters.authority || "";
  const stages = selectedAuthId
    ? allStages.filter((s) => String(s.authority_id || "") === selectedAuthId)
    : allStages;

  // Build scoped active Liaison users map (strict Universal User Scope)
  const eligibleUserIds = new Set<string>();
  const milestoneApprover = await milestoneApprovers(
    cases.filter((m) => !isClosedCaseStatus(m.status) && String(m.approval_status || "").toUpperCase() === "PENDING")
  );
  for (const id of [myLevels.l1.id, myLevels.l2.id, ...milestoneApprover.values()]) if (id) eligibleUserIds.add(id);
  for (const ar of accessRowsRes.data || []) {
    if (coversLiaisonProject(ar.scope, queryProjIds)) eligibleUserIds.add(String(ar.user_id));
  }
  for (const c of rawCases) {
    if (c.owner_id) eligibleUserIds.add(String(c.owner_id));
  }
  for (const r of approvalsRes.data || []) {
    if (r.requester_id) eligibleUserIds.add(String(r.requester_id));
    if (r.current_approver_id) eligibleUserIds.add(String(r.current_approver_id));
  }

  const { data: userRows } = eligibleUserIds.size
    ? await supabaseAdmin
        .from("user_master")
        .select("id, full_name, manager_id, is_active, is_deleted")
        .in("id", Array.from(eligibleUserIds))
        .eq("is_deleted", false)
    : { data: [] };

  const userNameMap = new Map<string, string>();
  const userMgrMap = new Map<string, string | null>();
  const activeScopedUsers: { id: string; name: string }[] = [];
  for (const u of userRows || []) {
    const id = String(u.id);
    const nm = String(u.full_name || "Unknown");
    userNameMap.set(id, nm);
    userMgrMap.set(id, u.manager_id ? String(u.manager_id) : null);
    if (u.is_active) activeScopedUsers.push({ id, name: nm });
  }
  activeScopedUsers.sort((a, b) => a.name.localeCompare(b.name));

  // Parse holidays & weekly off
  const weeklyOff = new Set<number>(Array.isArray(settingsRes.data?.weekly_off) ? settingsRes.data!.weekly_off.map(Number) : [0]);
  const holidayNames = new Map<string, string>();
  for (const h of Array.isArray(settingsRes.data?.holidays) ? settingsRes.data!.holidays : []) {
    if (typeof h === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h)) {
      holidayNames.set(h, "Holiday");
    } else if (h && typeof h === "object" && typeof (h as { date?: string }).date === "string") {
      const d = String((h as { date: string }).date).slice(0, 10);
      holidayNames.set(d, String((h as { name?: string }).name || "Holiday"));
    }
  }

  // Case KPIs
  const isClosed = isClosedCaseStatus;
  const openCases = cases.filter((c) => !isClosed(c.status));
  const subMilestones = openCases.filter((c) => Boolean(c.parent_case_id)).length;
  const pendingNewMilestones = openCases.filter((c) => String(c.approval_status || "").toUpperCase() === "PENDING");
  const behindCases = openCases.filter((c) => {
    const end = (c.end_date || c.target_date) as string | null;
    return Boolean(end && end < today);
  });
  const behindCritical = behindCases.filter((c) => diffDaysIso(String(c.end_date || c.target_date), today) > 7).length;
  const behindMinor = behindCases.length - behindCritical;

  // Approvals & Escalations
  const allReqs = approvalsRes.data || [];
  const pendingReqs = allReqs.filter((r) => r.status === "Pending");
  const pendingBatchReqs = pendingReqs.filter(
    (r) => (r.payload_json as Record<string, unknown> | undefined)?.kind === "SCHEDULE_BATCH_REVISION"
  );
  const pendingWorkflowReqs = pendingReqs.filter(
    (r) => (r.payload_json as Record<string, unknown> | undefined)?.kind !== "SCHEDULE_BATCH_REVISION"
  );
  const escalationsCount =
    pendingReqs.filter((r) => Number(r.current_step_seq || 1) > 1).length +
    pendingNewMilestones.filter((m) => Number(m.approval_level || 1) === 2).length;

  const decidedReqs = allReqs.filter((r) => r.status !== "Pending" && r.decided_at && r.created_at);
  const avgTurnaroundDays = decidedReqs.length
    ? Number(
        (
          decidedReqs.reduce((sum, r) => {
            const ms = new Date(String(r.decided_at)).getTime() - new Date(String(r.created_at)).getTime();
            return sum + Math.max(0, ms / 86400000);
          }, 0) / decidedReqs.length
        ).toFixed(1)
      )
    : null;

  // Max version drift (including proposed batch shift!)
  let maxDriftDays = 0;
  for (const c of openCases) {
    const d = Number(c.extended_days || 0);
    if (d > maxDriftDays) maxDriftDays = d;
  }
  for (const b of pendingBatchReqs) {
    const shift = Number((b.payload_json as Record<string, unknown> | undefined)?.max_shift_days || 0);
    if (shift > maxDriftDays) maxDriftDays = shift;
  }

  // With authority
  const openAuthStages = stages.filter(
    (s) => s.status !== "Done" && s.status !== "Skipped" && Boolean(s.authority_id)
  );
  const openLetters = (lettersRes.data || []).filter((l) => l.status !== "Replied" && l.status !== "Closed");
  const withAuthorityCount = openAuthStages.length + openLetters.length;

  // Daily logs & 7d compliance trend
  const rawLogs = logsRes.data || [];
  const logsTodayByUser = new Set(
    rawLogs.filter((l) => String(l.log_date) === today).map((l) => String(l.user_id || l.created_by))
  );
  const activeUsersTotal = Math.max(1, activeScopedUsers.length);
  const activeUsersLoggedToday = activeScopedUsers.filter((u) => logsTodayByUser.has(u.id)).length;
  const dailyCompliancePct = Math.round((activeUsersLoggedToday / activeUsersTotal) * 100);

  const complianceTrend: CommandCenterData["complianceTrend"] = [];
  for (let i = -6; i <= 0; i++) {
    const d = addDaysYYYYMMDD(today, i) || today;
    const cnt = rawLogs.filter((l) => String(l.log_date) === d).length;
    complianceTrend.push({
      date: d,
      label: i === 0 ? "Today" : shortDayLabel(d),
      count: cnt,
      isToday: i === 0,
    });
  }

  // 6-week drift trend
  const versionRows: VersionEnd[] = [];
  const openIds = openCases.map((c) => String(c.id));
  for (let i = 0; i < openIds.length; i += 150) {
    const { data } = await supabaseAdmin
      .from("liaison_milestone_versions")
      .select("case_id, version_no, end_date, target_date, approved_at, created_at")
      .in("case_id", openIds.slice(i, i + 150));
    versionRows.push(...((data || []) as VersionEnd[]));
  }
  const driftTrend = weeklyDrift(versionRows, today, maxDriftDays);

  // Status breakdown
  const statusTotal = Math.max(1, cases.length);
  const statusBuckets = [
    {
      label: "Open / Planned",
      count: openCases.filter((c) => String(c.approval_status || "").toUpperCase() !== "PENDING" && c.status !== "Waiting on authority" && !behindCases.some((b) => b.id === c.id)).length,
      tone: "info" as const,
    },
    { label: "Pending Approval", count: pendingNewMilestones.length, tone: "warning" as const },
    { label: "Waiting on Authority", count: openCases.filter((c) => c.status === "Waiting on authority").length, tone: "primary" as const },
    { label: "Behind Plan", count: behindCases.length, tone: "danger" as const },
    { label: "Closed / Completed", count: cases.filter((c) => isClosed(c.status)).length, tone: "success" as const },
  ];
  const statusBreakdown = statusBuckets.map((b) => ({
    ...b,
    pct: cases.length ? Math.round((b.count / statusTotal) * 100) : 0,
  }));

  // Authority aging
  const authorities = authoritiesRes.data || [];
  const authorityAging = authorities.slice(0, 8).map((a) => {
    const rows = openAuthStages.filter((s) => String(s.authority_id) === String(a.id));
    const overdue = rows.filter((s) => s.planned_end && String(s.planned_end) < today).length;
    const avgWait = rows.length
      ? Math.round(
          rows.reduce((sum, s) => sum + Math.max(0, diffDaysIso(String(s.planned_start || s.updated_at || today), today)), 0) /
            rows.length
        )
      : 0;
    return { id: String(a.id), name: String(a.name), openCount: rows.length, overdueCount: overdue, avgWaitDays: avgWait };
  });

  // Unified Approval Queue
  const approvalQueue: CommandCenterData["approvalQueue"] = [
    ...pendingReqs.map((r) => {
      const p = (r.payload_json || {}) as Record<string, unknown>;
      const isBatch = p.kind === "SCHEDULE_BATCH_REVISION";
      const totalSteps = Number(r.total_steps || 1);
      const shift = Number(p.max_shift_days ?? p.extended_days ?? p.delta_days ?? 0);
      return {
        id: String(r.id),
        ref: String(r.request_no),
        title: String(r.title),
        subtitle: `${projectMap.get(String(r.project_id)) || "Project"} · ${r.reason || "Approval requested"}`,
        routing: totalSteps > 1 ? `L${r.current_step_seq} → L${totalSteps}` : `L${r.current_step_seq}`,
        impactLabel: shift > 0 ? `+${shift}d` : "Review",
        href: "/liaison/approvals",
        tone: (totalSteps > 1 ? "danger" : "warning") as "danger" | "warning",
        typeLabel: isBatch ? "Schedule Batch" : "Extension / Workflow",
        requesterName: userNameMap.get(String(r.requester_id)) || "User",
        approverName: r.current_approver_id ? userNameMap.get(String(r.current_approver_id)) || "Approver" : "Management",
        ageDays: Math.max(0, diffDaysIso(String(r.created_at), today)),
      };
    }),
    ...pendingNewMilestones.map((m) => ({
      id: String(m.id),
      ref: String(m.case_no),
      title: String(m.title),
      subtitle: `${projectMap.get(String(m.project_id)) || "Project"}${m.parent_case_id ? " · Sub-milestone" : ""}`,
      routing: Number(m.approval_level || 1) === 2 ? "L2" : "L1",
      impactLabel: "Lock v1",
      href: "/liaison/approvals",
      tone: "info" as const,
      typeLabel: "New Milestone",
      requesterName: m.owner_id ? userNameMap.get(String(m.owner_id)) || "User" : "User",
      approverName: userNameMap.get(milestoneApprover.get(String(m.id)) || "") || "Management",
      ageDays: Math.max(0, diffDaysIso(String(m.created_at), today)),
    })),
  ];

  // Upcoming 14-day deadlines + holiday collisions
  const upcomingDeadlines: CommandCenterData["upcomingDeadlines"] = [];
  const holidayRisks: CommandCenterData["holidayRisks"] = [];
  for (const c of openCases) {
    const end = (c.end_date || c.target_date) as string | null;
    if (!end) continue;
    const dow = new Date(`${end}T00:00:00Z`).getUTCDay();
    const hName = holidayNames.get(end);
    if (hName || weeklyOff.has(dow)) {
      holidayRisks.push({
        id: String(c.id),
        date: end,
        name: hName || "Weekly Off (Sunday)",
        caseNo: String(c.case_no),
        title: String(c.title),
        reason: "Planned end falls on non-working day",
      });
    }
    if (end >= today && end <= fourteenDaysAhead) {
      upcomingDeadlines.push({
        id: String(c.id),
        date: end,
        label: `${c.case_no} · ${c.title}`,
        sublabel: projectMap.get(String(c.project_id)) || "Project",
        riskLabel: hName ? `Holiday (${hName})` : weeklyOff.has(dow) ? "Weekly off" : "Working day",
        tone: hName || weeklyOff.has(dow) ? "warning" : "success",
        href: `/liaison/cases/${c.id}`,
      });
    }
  }
  for (const [d, name] of Array.from(holidayNames.entries()).sort()) {
    if (d >= today && d <= addDaysYYYYMMDD(today, 35)!) {
      upcomingDeadlines.push({
        id: `hol-${d}`,
        date: d,
        label: name,
        sublabel: "Settings holiday",
        riskLabel: "Holiday",
        tone: "warning",
      });
    }
  }
  upcomingDeadlines.sort((a, b) => a.date.localeCompare(b.date));

  // Project Health & Version Drift Matrix (open projects only)
  const projectHealth = openProjects
    .filter((p) => !selectedProjId || String(p.id) === selectedProjId)
    .map((p) => {
      const pid = String(p.id);
      const pCases = rawCases.filter((c) => String(c.project_id) === pid && !isClosed(c.status));
      const pIds = new Set(pCases.map((c) => String(c.id)));
      const pStages = allStages.filter((s) => pIds.has(String(s.case_id)));
      const pDone = pStages.filter((s) => s.status === "Done" || s.status === "Skipped").length;
      const pPending =
        pendingReqs.filter((r) => String(r.project_id) === pid).length +
        pCases.filter((c) => String(c.approval_status || "").toUpperCase() === "PENDING").length;
      const pDrift = Math.max(
        0,
        ...pCases.map((c) => Number(c.extended_days || 0)),
        ...pendingBatchReqs
          .filter((b) => String(b.project_id) === pid)
          .map((b) => Number((b.payload_json as Record<string, unknown> | undefined)?.max_shift_days || 0))
      );
      const maxVer = Math.max(1, ...pCases.map((c) => Number(c.current_version_no || 1)));
      return {
        id: pid,
        name: String(p.name),
        openMilestones: pCases.length,
        subMilestones: pCases.filter((c) => Boolean(c.parent_case_id)).length,
        stagesTotal: pStages.length,
        stagesDone: pDone,
        progressPct: pStages.length ? Math.round((pDone / pStages.length) * 100) : 0,
        pendingApprovals: pPending,
        maxDriftDays: pDrift,
        currentVersionNo: maxVer,
      };
    });

  // Team Workload & Compliance Leaderboard
  const teamWorkload = activeScopedUsers.map((u) => {
    const uLogs7 = rawLogs.filter(
      (l) => String(l.user_id || l.created_by) === u.id && String(l.log_date) >= sevenDaysAgo
    );
    const lastLog = rawLogs
      .filter((l) => String(l.user_id || l.created_by) === u.id)
      .map((l) => String(l.log_date))
      .sort()
      .slice(-1)[0] || null;
    const mgrId = userMgrMap.get(u.id);
    return {
      id: u.id,
      name: u.name,
      roleName: u.id === user.id ? roleName : "Liaison Member",
      l1ManagerName: mgrId ? userNameMap.get(mgrId) || "—" : "—",
      milestonesOwned: rawCases.filter((c) => String(c.owner_id) === u.id && !isClosed(c.status)).length,
      pendingOnApprover: pendingReqs.filter((r) => String(r.current_approver_id) === u.id).length,
      logsLast7d: uLogs7.length,
      lastLogDate: lastLog,
      compliantToday: logsTodayByUser.has(u.id),
    };
  });

  // Version drift report rows
  const versionDriftRows = openCases.map((c) => ({
    id: String(c.id),
    caseNo: String(c.case_no),
    title: String(c.title),
    projectName: projectMap.get(String(c.project_id)) || "—",
    baseStart: (c.original_start_date || c.start_date) as string | null,
    baseEnd: ((String(c.approval_status || "APPROVED") === "APPROVED" && c.original_end_date) || c.end_date || c.target_date) as string | null,
    currentEnd: (c.end_date || c.target_date) as string | null,
    driftDays: Number(c.extended_days || 0),
    versionNo: Number(c.current_version_no || 1),
    approvalStatus: String(c.approval_status || "APPROVED"),
  }));

  const pendingOnMeCount =
    pendingReqs.filter((r) => String(r.current_approver_id) === user.id || isFullEdit).length +
    pendingNewMilestones.filter((m) => isFullEdit || milestoneApprover.get(String(m.id)) === user.id).length;

  return ok({
    today,
    user: {
      id: user.id,
      name: profile.data?.full_name || user.email,
      firstName: String(profile.data?.full_name || user.email).split(" ")[0],
      roleCode,
      roleName,
      isFullEdit,
      canCreateMilestone: Boolean(superAdmin || canManage || canCreateMs),
      canExport: Boolean(superAdmin || canManage || canExport),
      canViewReports: Boolean(superAdmin || canManage || canViewReports),
    },
    scope: {
      activeProjectCount: openProjects.length,
      selfMaxDays: extSettings.self_extend_max_days,
      managerMaxDays: extSettings.manager_extend_max_days,
      l1Name: myLevels.l1.id ? userNameMap.get(myLevels.l1.id) || null : null,
      l2Name: myLevels.l2.id ? userNameMap.get(myLevels.l2.id) || null : null,
      pendingOnMeCount,
    },
    kpis: {
      activeMilestones: openCases.length,
      parentMilestones: openCases.length - subMilestones,
      subMilestones,
      totalStages: stages.length,
      behindPlan: behindCases.length,
      behindCritical,
      behindMinor,
      pendingApprovals: pendingReqs.length + pendingNewMilestones.length,
      pendingBatchCount: pendingBatchReqs.length,
      pendingMilestoneCount: pendingNewMilestones.length,
      pendingWorkflowCount: pendingWorkflowReqs.length,
      escalationsCount,
      avgTurnaroundDays,
      maxDriftDays,
      withAuthorityCount,
      dailyCompliancePct,
      activeUsersLoggedToday,
      activeUsersTotal,
    },
    statusBreakdown,
    authorityAging,
    driftTrend,
    complianceTrend,
    approvalQueue,
    upcomingDeadlines,
    projectHealth,
    teamWorkload,
    versionDriftRows,
    holidayRisks,
    filterOptions: {
      projects: openProjects.map((p) => ({ id: String(p.id), name: String(p.name) })),
      owners: activeScopedUsers,
      authorities: authorities.map((a) => ({ id: String(a.id), name: String(a.name) })),
    },
    appliedFilters: {
      project: selectedProjId,
      owner: selectedOwnerId,
      authority: selectedAuthId,
      days: dayWindow,
    },
  });
}
