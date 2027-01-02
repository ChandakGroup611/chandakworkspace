import { getVisibleTickets } from "./tickets";
import { getVisibleTasks } from "./tasks";
import { getVisibleRequirements } from "./requirements";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getModuleRole, getUserModuleAccess, hasModuleAccess, isSuperAdmin, type ModuleCode } from "@/lib/permissions/module-access";
import { hasAnyPermission, hasPermission } from "@/lib/permissions";
import { canLiaison, type LiaisonPermission } from "@/lib/permissions/modules/liaison";
import { resolveDesignProjectScopeFromModuleScope } from "@/lib/permissions/design-project-scope";
import { DASHBOARDS } from "@/lib/dashboards/registry";
import { liaisonProjectIds } from "@/lib/liaison/project-scope";

export type SearchResultType =
  | "TICKET"
  | "TASK"
  | "REQUIREMENT"
  | "WORKSPACE"
  | "VEHICLE"
  | "DRIVER"
  | "TRIP"
  | "AMC"
  | "LIAISON_PROJECT"
  | "LIAISON_CASE"
  | "LIAISON_TASK"
  | "LIAISON_DAILY"
  | "DESIGN_PROJECT"
  | "DESIGN_DRAWING"
  | "DESIGN_TRACKER"
  | "DESIGN_RFI"
  | "DESIGN_TRANSMITTAL"
  | "MEETING"
  | "MEET_POINT"
  | "MEET_TASK"
  | "MEET_DECISION"
  | "MEET_TRACKER"
  | "BUDGET"
  | "BUDGET_BILL"
  | "AUDIT_PLAN"
  | "AUDIT_FINDING"
  | "AUDIT_CAPA"
  | "AUDIT_CONTROL"
  | "AUDIT_PROJECT"
  | "DASHBOARD"
  | "HOD_TASK"
  | "HOD_PROJECT"
  | "PAGE";

export interface SearchResult {
  id: string;
  type: SearchResultType;
  module: string;
  title: string;
  code?: string;
  status?: string;
  url: string;
  metadata?: Record<string, any>;
}

const VALID_MODULES: ReadonlySet<ModuleCode> = new Set<ModuleCode>([
  "TASK_WORKFLOW",
  "AMC",
  "LIAISON",
  "VEHICLE_DESK",
  "DESIGN_TRACKING",
  "CHANDAK_MEET",
  "ORG_BUDGET",
  "AUDIT_LENS",
  "DASHBOARDS",
  "HOD_MEET",
]);

function normalizeActiveModule(raw?: string | null): ModuleCode {
  const upper = String(raw || "").trim().toUpperCase() as ModuleCode;
  if (VALID_MODULES.has(upper)) return upper;
  return "TASK_WORKFLOW";
}

function escapeIlike(query: string): string {
  return `%${query.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
}

function matchText(searchTerm: string, ...parts: Array<string | null | undefined>): boolean {
  return parts.some((p) => Boolean(p && String(p).toLowerCase().includes(searchTerm)));
}

interface ModulePageDef {
  id: string;
  title: string;
  code: string;
  url: string;
  keywords: string;
  /** Hidden from people who do not hold this permission */
  permission?: LiaisonPermission;
}

const MODULE_PAGES: Record<string, ModulePageDef[]> = {
  TASK_WORKFLOW: [
    { id: "pg-ws", title: "Workspaces hierarchy", code: "PAGE", url: "/workspaces", keywords: "workspaces hierarchy folders sub-workspace" },
    { id: "pg-tasks", title: "Workspace tasks", code: "PAGE", url: "/workspaces/tasks", keywords: "tasks backlog kanban sub-tasks" },
    { id: "pg-tck", title: "Tickets helpdesk", code: "PAGE", url: "/tickets", keywords: "tickets support helpdesk issues" },
    { id: "pg-req", title: "Requirements", code: "PAGE", url: "/requirements", keywords: "requirements intake grooming" },
    { id: "pg-app", title: "Approvals inbox", code: "PAGE", url: "/approvals", keywords: "approvals extensions due date" },
    { id: "pg-sla", title: "SLA rules & escalation", code: "PAGE", url: "/sla", keywords: "sla policies holidays escalations" },
  ],
  AMC: [
    { id: "pg-amc-home", title: "AMC & Subscriptions overview", code: "PAGE", url: "/amc", keywords: "amc dashboard overview contracts subscriptions" },
    { id: "pg-amc-reg", title: "AMC register", code: "PAGE", url: "/amc/register", keywords: "register all contracts renewals" },
    { id: "pg-amc-con", title: "AMC contracts", code: "PAGE", url: "/amc/contracts", keywords: "contracts maintenance vendors" },
    { id: "pg-amc-sub", title: "Software subscriptions", code: "PAGE", url: "/amc/subscriptions", keywords: "subscriptions licenses saas software" },
    { id: "pg-amc-tx", title: "AMC transactions", code: "PAGE", url: "/amc/transactions", keywords: "transactions payments po renewals" },
    { id: "pg-amc-rep", title: "AMC reports & analytics", code: "PAGE", url: "/amc/reports", keywords: "reports monthly amortization spend" },
  ],
  LIAISON: [
    { id: "pg-lia-home", title: "Liaison tracker home", code: "PAGE", url: "/liaison", keywords: "liaison dashboard tracker overview", permission: "LIAISON_DASHBOARD_VIEW" },
    { id: "pg-lia-mil", title: "Liaison milestones & cases", code: "PAGE", url: "/liaison/milestones", keywords: "milestones cases stages routes", permission: "LIAISON_MILESTONE_VIEW" },
    { id: "pg-lia-dt", title: "Daily tracker", code: "PAGE", url: "/liaison/daily-tracker", keywords: "daily tracker half day work logs", permission: "LIAISON_DAILY_TRACKER_VIEW" },
    { id: "pg-lia-org", title: "Org structure", code: "PAGE", url: "/liaison/org-structure", keywords: "org structure chart reporting manager team who reports to", permission: "LIAISON_ORG_VIEW" },
    { id: "pg-lia-app", title: "Liaison approvals", code: "PAGE", url: "/liaison/approvals", keywords: "approvals extensions", permission: "LIAISON_APPROVALS_VIEW" },
    { id: "pg-lia-rep", title: "Liaison reports", code: "PAGE", url: "/liaison/reports", keywords: "reports summary export", permission: "LIAISON_REPORT_VIEW" },
  ],
  VEHICLE_DESK: [
    { id: "pg-veh-dash", title: "Fleet & Logistics dashboard", code: "PAGE", url: "/vehicle", keywords: "vehicle fleet dashboard overview" },
    { id: "pg-veh-reg", title: "Vehicle register", code: "PAGE", url: "/vehicle/register", keywords: "vehicles fleet insurance puc fitness" },
    { id: "pg-veh-trip", title: "Trip logs & bookings", code: "PAGE", url: "/vehicle/trips", keywords: "trips travel bookings odometer fuel" },
    { id: "pg-veh-drv", title: "Drivers directory", code: "PAGE", url: "/vehicle/drivers", keywords: "drivers license phone" },
    { id: "pg-veh-mnt", title: "Maintenance & parts", code: "PAGE", url: "/vehicle/maintenance", keywords: "maintenance servicing parts repair" },
    { id: "pg-veh-rep", title: "Fleet reports", code: "PAGE", url: "/vehicle/reports", keywords: "reports fleet expense compliance" },
  ],
  DESIGN_TRACKING: [
    { id: "pg-des-cockpit", title: "Design cockpit", code: "PAGE", url: "/design/cockpit", keywords: "design cockpit overview" },
    { id: "pg-des-mat", title: "Design matrix", code: "PAGE", url: "/design/matrix", keywords: "matrix milestones packages disciplines" },
    { id: "pg-des-drw", title: "Design drawings & DMS", code: "PAGE", url: "/design/drawings", keywords: "drawings revisions gfc dms files" },
    { id: "pg-des-trk", title: "Drawing coordination tracker", code: "PAGE", url: "/design/tracker", keywords: "coordination tracker dmac sla" },
    { id: "pg-des-rfi", title: "Design RFIs", code: "PAGE", url: "/design/rfis", keywords: "rfi queries consultant" },
    { id: "pg-des-trn", title: "Transmittals", code: "PAGE", url: "/design/transmittals", keywords: "transmittals issue agency" },
  ],
  CHANDAK_MEET: [
    { id: "pg-meet-home", title: "Chandak Meet home", code: "PAGE", url: "/meet", keywords: "meet dashboard home" },
    { id: "pg-meet-all", title: "Meetings", code: "PAGE", url: "/meet/meetings", keywords: "meetings calendar sessions mom" },
    { id: "pg-meet-pts", title: "Agenda & discussion points", code: "PAGE", url: "/meet/points", keywords: "points agenda carry forward" },
    { id: "pg-meet-tsk", title: "Meeting action tasks", code: "PAGE", url: "/meet/tasks", keywords: "tasks action items" },
    { id: "pg-meet-trk", title: "Action tracker", code: "PAGE", url: "/meet/tracker", keywords: "tracker items site wing remarks" },
    { id: "pg-meet-dec", title: "Decisions log", code: "PAGE", url: "/meet/decisions", keywords: "decisions register" },
  ],
  ORG_BUDGET: [
    { id: "pg-bdg-home", title: "Organization Budget home", code: "PAGE", url: "/budget", keywords: "budget projects overview ctc incurred" },
    { id: "pg-bdg-list", title: "Budget projects list", code: "PAGE", url: "/budget/list", keywords: "projects list budgets" },
    { id: "pg-bdg-app", title: "Budget approvals", code: "PAGE", url: "/budget/approvals", keywords: "approvals signoff versions" },
    { id: "pg-bdg-mst", title: "Budget masters", code: "PAGE", url: "/budget/masters", keywords: "cost heads departments gst rules" },
  ],
  AUDIT_LENS: [
    { id: "pg-aud-home", title: "Audit Lens command center", code: "PAGE", url: "/audit", keywords: "audit overview dashboard" },
    { id: "pg-aud-my", title: "My audit work", code: "PAGE", url: "/audit/my-work", keywords: "my work tasks pending evidence" },
    { id: "pg-aud-eng", title: "Audit engagements", code: "PAGE", url: "/audit/engagements", keywords: "engagements audit plans fieldwork" },
    { id: "pg-aud-fnd", title: "Audit findings", code: "PAGE", url: "/audit/findings", keywords: "findings observations risk" },
    { id: "pg-aud-cap", title: "CAPA corrective actions", code: "PAGE", url: "/audit/capa", keywords: "capa corrective action remediation" },
    { id: "pg-aud-ctr", title: "Controls & SOPs", code: "PAGE", url: "/audit/controls", keywords: "controls sop library" },
    { id: "pg-aud-rer", title: "RERA compliance", code: "PAGE", url: "/audit/rera", keywords: "rera form3 escrow compliance" },
  ],
  DASHBOARDS: [
    { id: "pg-dsh-home", title: "Executive dashboards", code: "PAGE", url: "/dashboards", keywords: "dashboards bi analytics reports" },
  ],
};

async function searchModulePages(userId: string, superUser: boolean, moduleCode: string, searchTerm: string): Promise<SearchResult[]> {
  const all = MODULE_PAGES[moduleCode] || [];
  const allowed = await Promise.all(all.map((p) => superUser || !p.permission || canLiaison(userId, p.permission)));
  const defs = all.filter((_, i) => allowed[i]);
  return defs
    .filter((p) => matchText(searchTerm, p.title, p.keywords, p.url))
    .slice(0, 4)
    .map((p) => ({
      id: p.id,
      type: "PAGE" as const,
      module: moduleCode,
      code: p.code,
      title: p.title,
      url: p.url,
    }));
}

async function searchTaskWorkflow(userId: string, superUser: boolean, searchTerm: string, ilikeTerm: string): Promise<SearchResult[]> {
  const [canTasks, canTickets, canReqs, canWsManage, canTasksManage] = await Promise.all([
    superUser || hasAnyPermission(userId, ["TASKS_VIEW", "WORKSPACES_VIEW"]),
    superUser || hasPermission(userId, "TICKETS_VIEW"),
    superUser || hasPermission(userId, "REQUIREMENTS_VIEW"),
    superUser || hasPermission(userId, "WORKSPACES_MANAGE"),
    superUser || hasPermission(userId, "TASKS_MANAGE"),
  ]);

  let memberWsIds: string[] | null = null;
  if (canTasks && !superUser && !canWsManage && !canTasksManage) {
    const { data: memberships } = await supabaseAdmin
      .from("workspace_members")
      .select("workspace_id")
      .eq("user_id", userId)
      .eq("is_deleted", false);
    memberWsIds = (memberships || []).map((m: any) => m.workspace_id).filter(Boolean);
  }

  const [tickets, tasks, reqs, workspacesRes] = await Promise.all([
    canTickets
      ? getVisibleTickets(userId, "id, title, code, description, status:status_master(status_name), priority:priority_master(priority_name), department:departments(name)")
      : Promise.resolve([]),
    canTasks
      ? getVisibleTasks(userId, "id, subject, code, task_code, description, status:status_master(status_name), priority:priority_master(priority_name), workspace:workspaces(workspace_name)")
      : Promise.resolve([]),
    canReqs
      ? getVisibleRequirements(userId, "id, title, code, objective, requirement_details, status:status_master(status_name), priority:priority_master!requirements_priority_id_fkey(priority_name)")
      : Promise.resolve([]),
    canTasks
      ? (() => {
          let wq = supabaseAdmin
            .from("workspaces")
            .select("id, workspace_name, workspace_code, description, workspace_owner_id, status:status_master(status_name)")
            .eq("is_deleted", false)
            .eq("is_active", true)
            .or(`workspace_name.ilike.${ilikeTerm},workspace_code.ilike.${ilikeTerm},description.ilike.${ilikeTerm}`)
            .limit(8);
          if (memberWsIds !== null) {
            if (memberWsIds.length > 0) {
              wq = wq.or(`workspace_owner_id.eq.${userId},id.in.(${memberWsIds.join(",")})`);
            } else {
              wq = wq.eq("workspace_owner_id", userId);
            }
          }
          return wq;
        })()
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const results: SearchResult[] = [];

  for (const w of workspacesRes.data || []) {
    results.push({
      id: w.id,
      type: "WORKSPACE",
      module: "TASK_WORKFLOW",
      code: w.workspace_code || "WS",
      title: w.workspace_name || "Workspace",
      status: (Array.isArray(w.status) ? w.status[0]?.status_name : w.status?.status_name) || "Active",
      url: `/workspaces/tasks?workspace=${encodeURIComponent(w.id)}`,
      metadata: { scope: "Workspace" },
    });
  }

  for (const t of tasks as any[]) {
    const code = t.code || t.task_code || "";
    const wsName = t.workspace?.workspace_name || "";
    if (matchText(searchTerm, code, t.task_code, t.subject, t.description, wsName)) {
      results.push({
        id: t.id,
        type: "TASK",
        module: "TASK_WORKFLOW",
        code: code || undefined,
        title: t.subject || "Untitled Task",
        status: t.status?.status_name || "OPEN",
        url: `/tasks/${t.id}`,
        metadata: { workspace: wsName || undefined, priority: t.priority?.priority_name },
      });
    }
    if (results.length >= 16) break;
  }

  for (const t of tickets as any[]) {
    const code = t.code || "";
    if (matchText(searchTerm, code, t.title, t.description, t.department?.name)) {
      results.push({
        id: t.id,
        type: "TICKET",
        module: "TASK_WORKFLOW",
        code: code || undefined,
        title: t.title || "Untitled Ticket",
        status: t.status?.status_name || "OPEN",
        url: `/tickets/${t.id}`,
        metadata: { department: t.department?.name, priority: t.priority?.priority_name },
      });
    }
    if (results.length >= 24) break;
  }

  for (const r of reqs as any[]) {
    const code = r.code || "";
    if (matchText(searchTerm, code, r.title, r.objective, r.requirement_details)) {
      results.push({
        id: r.id,
        type: "REQUIREMENT",
        module: "TASK_WORKFLOW",
        code: code || undefined,
        title: r.title || "Untitled Requirement",
        status: r.status?.status_name || "OPEN",
        url: `/requirements/${r.id}`,
        metadata: { priority: r.priority?.priority_name },
      });
    }
    if (results.length >= 30) break;
  }

  return results;
}

async function searchAmc(userId: string, superUser: boolean, searchTerm: string, ilikeTerm: string): Promise<SearchResult[]> {
  const canView = superUser || (await hasAnyPermission(userId, ["AMC_VIEW", "AMC_MANAGE"]));
  if (!canView) return [];

  const { data: rows } = await supabaseAdmin
    .from("software_amc")
    .select("id, software_name, solution_name, contract_type, po_number, status, license_key, notes, vendor:vendor_master(name)")
    .eq("is_deleted", false)
    .limit(200);

  const results: SearchResult[] = [];
  for (const r of rows || []) {
    const vendorName = (Array.isArray(r.vendor) ? r.vendor[0]?.name : (r.vendor as any)?.name) || "";
    if (matchText(searchTerm, r.software_name, r.solution_name, r.po_number, r.license_key, r.contract_type, vendorName, r.notes)) {
      const isSub = String(r.contract_type || "").toUpperCase() === "SUBSCRIPTION";
      results.push({
        id: r.id,
        type: "AMC",
        module: "AMC",
        code: r.po_number || (isSub ? "SUB" : "AMC"),
        title: r.solution_name || r.software_name || "AMC Contract",
        status: r.status || "Active",
        url: isSub ? `/amc/subscriptions/${r.id}` : `/amc/contracts/${r.id}`,
        metadata: { vendor: vendorName || undefined, type: r.contract_type },
      });
    }
    if (results.length >= 20) break;
  }

  void ilikeTerm;
  return results;
}

async function searchLiaison(userId: string, superUser: boolean, ilikeTerm: string): Promise<SearchResult[]> {
  const [role, canView, canMilestones, canDailyView, canDailyTeam] = await Promise.all([
    getModuleRole(userId, "LIAISON"),
    superUser || canLiaison(userId, "LIAISON_VIEW"),
    superUser || canLiaison(userId, "LIAISON_MILESTONE_VIEW"),
    superUser || canLiaison(userId, "LIAISON_DAILY_TRACKER_VIEW"),
    superUser ||
      canLiaison(userId, "LIAISON_DAILY_TRACKER_APPROVE") ||
      canLiaison(userId, "LIAISON_MANAGE"),
  ]);
  if (!canView) return [];

  const scopedProjectIds = superUser ? null : liaisonProjectIds(role?.scope);

  if (scopedProjectIds && scopedProjectIds.length === 0) return [];

  const applyProjectScope = (q: any, col = "id") =>
    scopedProjectIds ? q.in(col, scopedProjectIds) : q;

  let dailyQ = canDailyView
    ? applyProjectScope(
        supabaseAdmin
          .from("liaison_daily_work_logs")
          .select("id, log_no, activity_title, log_date, status, first_half_log, second_half_log")
          .eq("is_deleted", false)
          .or(`activity_title.ilike.${ilikeTerm},log_no.ilike.${ilikeTerm},first_half_log.ilike.${ilikeTerm},second_half_log.ilike.${ilikeTerm}`)
          .limit(6),
        "project_id"
      )
    : null;
  if (dailyQ && !canDailyTeam) {
    dailyQ = dailyQ.eq("user_id", userId);
  }

  const [projectsRes, casesRes, tasksRes, dailyRes] = await Promise.all([
    applyProjectScope(
      supabaseAdmin
        .from("liaison_projects")
        .select("id, code, name, location, company_name, status")
        .eq("is_deleted", false)
        .or(`name.ilike.${ilikeTerm},code.ilike.${ilikeTerm},location.ilike.${ilikeTerm},company_name.ilike.${ilikeTerm}`)
        .limit(6)
    ),
    applyProjectScope(
      supabaseAdmin
        .from("liaison_cases")
        .select("id, case_no, title, company_name, status, description")
        .eq("is_deleted", false)
        .or(`title.ilike.${ilikeTerm},case_no.ilike.${ilikeTerm},company_name.ilike.${ilikeTerm},description.ilike.${ilikeTerm}`)
        .limit(8),
      "project_id"
    ),
    applyProjectScope(
      supabaseAdmin
        .from("liaison_tasks")
        .select("id, task_no, title, status, priority, description")
        .eq("is_deleted", false)
        .or(`title.ilike.${ilikeTerm},task_no.ilike.${ilikeTerm},description.ilike.${ilikeTerm}`)
        .limit(10),
      "project_id"
    ),
    dailyQ || Promise.resolve({ data: [] as any[] }),
  ]);

  const results: SearchResult[] = [];
  // Projects, milestones and their tasks open on the milestone pages
  for (const p of canMilestones ? projectsRes.data || [] : []) {
    results.push({
      id: p.id,
      type: "LIAISON_PROJECT",
      module: "LIAISON",
      code: p.code || "PROJ",
      title: p.name,
      status: p.status || "Active",
      url: `/liaison/projects/${p.id}`,
      metadata: { location: p.location || undefined },
    });
  }
  for (const c of canMilestones ? casesRes.data || [] : []) {
    results.push({
      id: c.id,
      type: "LIAISON_CASE",
      module: "LIAISON",
      code: c.case_no || "CASE",
      title: c.title,
      status: c.status || "Active",
      url: `/liaison/cases/${c.id}`,
      metadata: { company: c.company_name || undefined },
    });
  }
  for (const t of canMilestones ? tasksRes.data || [] : []) {
    results.push({
      id: t.id,
      type: "LIAISON_TASK",
      module: "LIAISON",
      code: t.task_no || "TSK",
      title: t.title,
      status: t.status || "Open",
      url: `/liaison/tasks/${t.id}`,
      metadata: { priority: t.priority || undefined },
    });
  }
  for (const d of dailyRes.data || []) {
    results.push({
      id: d.id,
      type: "LIAISON_DAILY",
      module: "LIAISON",
      code: d.log_no || "LOG",
      title: d.activity_title || d.first_half_log || d.second_half_log || "Daily entry",
      status: d.status || undefined,
      url: `/liaison/daily-tracker`,
      metadata: { date: d.log_date },
    });
  }
  return results;
}

async function searchVehicleDesk(userId: string, superUser: boolean, ilikeTerm: string): Promise<SearchResult[]> {
  const [canView, vehicleAccess] = await Promise.all([
    superUser || hasAnyPermission(userId, ["VEHICLES_VIEW", "TRIPS_VIEW", "DRIVERS_VIEW"]),
    getUserModuleAccess(userId, "VEHICLE_DESK"),
  ]);
  if (!canView) return [];

  const vehicleIdsScope = Array.isArray(vehicleAccess?.scope?.vehicle_ids)
    ? vehicleAccess!.scope!.vehicle_ids.map(String).filter(Boolean)
    : null;

  let vq = supabaseAdmin
    .from("vehicles")
    .select("id, registration_number, make, model, variant, status, vin_chassis_number, registered_owner")
    .or(`registration_number.ilike.${ilikeTerm},make.ilike.${ilikeTerm},model.ilike.${ilikeTerm},variant.ilike.${ilikeTerm},vin_chassis_number.ilike.${ilikeTerm},registered_owner.ilike.${ilikeTerm}`)
    .limit(10);
  if (!superUser && vehicleIdsScope && vehicleIdsScope.length > 0) {
    vq = vq.in("id", vehicleIdsScope);
  }

  let tq = supabaseAdmin
    .from("trip_logs")
    .select("id, route_origin, route_destination, traveler_name, purpose, date")
    .or(`route_origin.ilike.${ilikeTerm},route_destination.ilike.${ilikeTerm},traveler_name.ilike.${ilikeTerm},purpose.ilike.${ilikeTerm}`)
    .limit(6);
  if (!superUser && vehicleIdsScope && vehicleIdsScope.length > 0) {
    tq = tq.in("vehicle_id", vehicleIdsScope);
  }

  const [vehiclesRes, driversRes, tripsRes] = await Promise.all([
    vq,
    supabaseAdmin
      .from("drivers")
      .select("id, full_name, license_number, phone, is_active")
      .or(`full_name.ilike.${ilikeTerm},license_number.ilike.${ilikeTerm},phone.ilike.${ilikeTerm}`)
      .limit(6),
    tq,
  ]);

  const results: SearchResult[] = [];
  for (const v of vehiclesRes.data || []) {
    results.push({
      id: v.id,
      type: "VEHICLE",
      module: "VEHICLE_DESK",
      code: v.registration_number,
      title: `${v.make || ""} ${v.model || ""} ${v.variant ? `(${v.variant})` : ""}`.trim() || v.registration_number,
      status: v.status || "Active",
      url: "/vehicle/register",
      metadata: { owner: v.registered_owner || undefined },
    });
  }
  for (const d of driversRes.data || []) {
    results.push({
      id: d.id,
      type: "DRIVER",
      module: "VEHICLE_DESK",
      code: d.license_number || "DRV",
      title: d.full_name,
      status: d.is_active === false ? "Inactive" : "Active",
      url: "/vehicle/drivers",
      metadata: { phone: d.phone || undefined },
    });
  }
  for (const tr of tripsRes.data || []) {
    results.push({
      id: tr.id,
      type: "TRIP",
      module: "VEHICLE_DESK",
      code: tr.date || "TRIP",
      title: `${tr.route_origin || "Origin"} → ${tr.route_destination || "Destination"}`,
      status: "Logged",
      url: "/vehicle/trips",
      metadata: { traveler: tr.traveler_name || undefined, purpose: tr.purpose || undefined },
    });
  }
  return results;
}

async function searchDesignTracking(userId: string, superUser: boolean, ilikeTerm: string): Promise<SearchResult[]> {
  const modAccess = await getUserModuleAccess(userId, "DESIGN_TRACKING");
  const scope = superUser ? { all: true as const, projectIds: null } : resolveDesignProjectScopeFromModuleScope(modAccess?.scope);
  if (!superUser && !scope.all && scope.projectIds.length === 0) return [];

  const scopeProjects = (q: any, col = "project_id") =>
    !scope.all ? q.in(col, scope.projectIds) : q;

  const [projectsRes, drawingsRes, trackerRes, rfisRes, transmittalsRes] = await Promise.all([
    scopeProjects(
      supabaseAdmin
        .from("design_projects")
        .select("id, code, name, location, project_status")
        .or(`name.ilike.${ilikeTerm},code.ilike.${ilikeTerm},location.ilike.${ilikeTerm}`)
        .limit(6),
      "id"
    ),
    scopeProjects(
      supabaseAdmin
        .from("design_drawings")
        .select("id, code, title, project, discipline, status, current_revision")
        .or(`code.ilike.${ilikeTerm},title.ilike.${ilikeTerm},discipline.ilike.${ilikeTerm},consultant_name.ilike.${ilikeTerm},reference_number.ilike.${ilikeTerm}`)
        .limit(8)
    ),
    scopeProjects(
      supabaseAdmin
        .from("drawing_coordination_tracker")
        .select("id, drawing_number, drawing_title, coordination_status_code, task_code, sub_package")
        .eq("is_deleted", false)
        .or(`drawing_number.ilike.${ilikeTerm},drawing_title.ilike.${ilikeTerm},task_code.ilike.${ilikeTerm},sub_package.ilike.${ilikeTerm}`)
        .limit(8)
    ),
    scopeProjects(
      supabaseAdmin
        .from("design_rfis")
        .select("id, rfi_number, subject, drawing_code, status")
        .eq("is_deleted", false)
        .or(`rfi_number.ilike.${ilikeTerm},subject.ilike.${ilikeTerm},drawing_code.ilike.${ilikeTerm}`)
        .limit(6)
    ),
    scopeProjects(
      supabaseAdmin
        .from("design_transmittals")
        .select("id, transmittal_number, project_name, recipient_agency, status")
        .eq("is_deleted", false)
        .or(`transmittal_number.ilike.${ilikeTerm},project_name.ilike.${ilikeTerm},recipient_agency.ilike.${ilikeTerm}`)
        .limit(6)
    ),
  ]);

  const results: SearchResult[] = [];
  for (const p of projectsRes.data || []) {
    results.push({
      id: p.id,
      type: "DESIGN_PROJECT",
      module: "DESIGN_TRACKING",
      code: p.code || "PROJ",
      title: p.name,
      status: p.project_status || "Active",
      url: "/design/cockpit",
      metadata: { location: p.location || undefined },
    });
  }
  for (const d of drawingsRes.data || []) {
    results.push({
      id: d.id,
      type: "DESIGN_DRAWING",
      module: "DESIGN_TRACKING",
      code: d.code || "DRW",
      title: d.title,
      status: d.status || undefined,
      url: "/design/drawings",
      metadata: { project: d.project || undefined, rev: d.current_revision || undefined },
    });
  }
  for (const tr of trackerRes.data || []) {
    results.push({
      id: tr.id,
      type: "DESIGN_TRACKER",
      module: "DESIGN_TRACKING",
      code: tr.task_code || tr.drawing_number || "TRK",
      title: tr.drawing_title || tr.drawing_number,
      status: tr.coordination_status_code || undefined,
      url: "/design/tracker",
      metadata: { package: tr.sub_package || undefined },
    });
  }
  for (const r of rfisRes.data || []) {
    results.push({
      id: r.id,
      type: "DESIGN_RFI",
      module: "DESIGN_TRACKING",
      code: r.rfi_number || "RFI",
      title: r.subject,
      status: r.status || undefined,
      url: "/design/rfis",
      metadata: { drawing: r.drawing_code || undefined },
    });
  }
  for (const tm of transmittalsRes.data || []) {
    results.push({
      id: tm.id,
      type: "DESIGN_TRANSMITTAL",
      module: "DESIGN_TRACKING",
      code: tm.transmittal_number || "TRN",
      title: tm.recipient_agency || tm.project_name || "Transmittal",
      status: tm.status || undefined,
      url: "/design/transmittals",
      metadata: { project: tm.project_name || undefined },
    });
  }
  return results;
}

async function searchMeet(userId: string, superUser: boolean, ilikeTerm: string): Promise<SearchResult[]> {
  const canAll = superUser || (await hasAnyPermission(userId, ["MEET_ADMIN", "MEETINGS_VIEW_ALL"]));
  const canView = canAll || (await hasPermission(userId, "MEETINGS_VIEW"));
  if (!canView) return [];

  let memberMeetingIds: string[] | null = null;
  if (!canAll) {
    const { data: mm } = await supabaseAdmin
      .from("meet_meeting_members")
      .select("meeting_id")
      .eq("user_id", userId);
    memberMeetingIds = (mm || []).map((x: any) => x.meeting_id).filter(Boolean);
  }

  let mq = supabaseAdmin
    .from("meet_meetings")
    .select("id, code, title, status")
    .eq("is_deleted", false)
    .or(`title.ilike.${ilikeTerm},code.ilike.${ilikeTerm},description.ilike.${ilikeTerm}`)
    .limit(8);
  if (memberMeetingIds !== null) {
    if (memberMeetingIds.length > 0) {
      mq = mq.or(`organizer_id.eq.${userId},chair_id.eq.${userId},id.in.(${memberMeetingIds.join(",")})`);
    } else {
      mq = mq.or(`organizer_id.eq.${userId},chair_id.eq.${userId}`);
    }
  }

  let pq = supabaseAdmin
    .from("meet_points")
    .select("id, code, title, status")
    .eq("is_deleted", false)
    .or(`title.ilike.${ilikeTerm},code.ilike.${ilikeTerm},description.ilike.${ilikeTerm}`)
    .limit(8);
  if (!canAll) pq = pq.or(`owner_id.eq.${userId},raised_by_id.eq.${userId}`);

  let tq = supabaseAdmin
    .from("meet_tasks")
    .select("id, code, title, status")
    .eq("is_deleted", false)
    .or(`title.ilike.${ilikeTerm},code.ilike.${ilikeTerm},description.ilike.${ilikeTerm}`)
    .limit(8);
  if (!canAll) tq = tq.eq("owner_id", userId);

  let trq = supabaseAdmin
    .from("meet_tracker_items")
    .select("id, code, title, status_code, wing_label")
    .eq("is_deleted", false)
    .or(`title.ilike.${ilikeTerm},code.ilike.${ilikeTerm},wing_label.ilike.${ilikeTerm},latest_remarks.ilike.${ilikeTerm}`)
    .limit(6);
  if (!canAll) trq = trq.or(`owner_id.eq.${userId},secondary_owner_id.eq.${userId},raised_by_id.eq.${userId}`);

  const [meetingsRes, pointsRes, tasksRes, trackerRes] = await Promise.all([mq, pq, tq, trq]);

  const results: SearchResult[] = [];
  for (const m of meetingsRes.data || []) {
    results.push({ id: m.id, type: "MEETING", module: "CHANDAK_MEET", code: m.code || "MEET", title: m.title, status: m.status, url: `/meet/meetings/${m.id}` });
  }
  for (const p of pointsRes.data || []) {
    results.push({ id: p.id, type: "MEET_POINT", module: "CHANDAK_MEET", code: p.code || "PT", title: p.title, status: p.status, url: `/meet/points/${p.id}` });
  }
  for (const t of tasksRes.data || []) {
    results.push({ id: t.id, type: "MEET_TASK", module: "CHANDAK_MEET", code: t.code || "TSK", title: t.title, status: t.status, url: `/meet/tasks/${t.id}` });
  }
  for (const it of trackerRes.data || []) {
    results.push({ id: it.id, type: "MEET_TRACKER", module: "CHANDAK_MEET", code: it.code || "TRK", title: it.title, status: it.status_code, url: `/meet/tracker/${it.id}`, metadata: { wing: it.wing_label || undefined } });
  }
  return results;
}

async function searchBudget(userId: string, superUser: boolean, ilikeTerm: string): Promise<SearchResult[]> {
  const canView = superUser || (await hasPermission(userId, "BUDGET_VIEW"));
  if (!canView) return [];

  let scopedProjectIds: string[] | null = null;
  if (!superUser) {
    const { data: mem } = await supabaseAdmin
      .from("budget_members")
      .select("project_ids")
      .eq("user_id", userId)
      .eq("active", true)
      .maybeSingle();
    if (Array.isArray(mem?.project_ids) && mem.project_ids.length > 0) {
      scopedProjectIds = mem.project_ids.map(String);
    }
  }

  let pq = supabaseAdmin
    .from("budget_projects")
    .select("id, code, name, location")
    .or(`name.ilike.${ilikeTerm},code.ilike.${ilikeTerm},location.ilike.${ilikeTerm}`)
    .limit(10);
  if (scopedProjectIds) pq = pq.in("id", scopedProjectIds);

  let bq = supabaseAdmin
    .from("budget_bills")
    .select("id, project_id, vendor, bill_no, work_order")
    .or(`vendor.ilike.${ilikeTerm},bill_no.ilike.${ilikeTerm},work_order.ilike.${ilikeTerm}`)
    .limit(8);
  if (scopedProjectIds) bq = bq.in("project_id", scopedProjectIds);

  const [projRes, billsRes] = await Promise.all([pq, bq]);

  const results: SearchResult[] = [];
  for (const p of projRes.data || []) {
    results.push({ id: p.id, type: "BUDGET", module: "ORG_BUDGET", code: p.code || "BDG", title: p.name, status: "Active", url: `/budget/${p.id}/overview`, metadata: { location: p.location || undefined } });
  }
  for (const b of billsRes.data || []) {
    results.push({ id: b.id, type: "BUDGET_BILL", module: "ORG_BUDGET", code: b.bill_no || "BILL", title: `${b.vendor || "Vendor"} — ${b.work_order || b.bill_no || "Bill"}`, status: "Recorded", url: `/budget/${b.project_id}/bills` });
  }
  return results;
}

async function searchAuditLens(userId: string, superUser: boolean, ilikeTerm: string): Promise<SearchResult[]> {
  const [canView, auditAccess] = await Promise.all([
    superUser || hasAnyPermission(userId, ["AUDIT_VIEW", "AUDIT_ADMIN", "AUDIT_LEAD"]),
    getUserModuleAccess(userId, "AUDIT_LENS"),
  ]);
  if (!canView) return [];

  const deptScope =
    !superUser && Array.isArray(auditAccess?.scope?.department_ids) && auditAccess!.scope!.department_ids.length > 0
      ? auditAccess!.scope!.department_ids.map(String)
      : null;

  const applyDept = (q: any) => (deptScope ? q.in("department_id", deptScope) : q);

  const [plansRes, findingsRes, capaRes, controlsRes] = await Promise.all([
    applyDept(
      supabaseAdmin
        .from("audit_plans")
        .select("id, engagement_code, title, status, department_name, project_name")
        .or(`engagement_code.ilike.${ilikeTerm},title.ilike.${ilikeTerm},department_name.ilike.${ilikeTerm},project_name.ilike.${ilikeTerm}`)
        .limit(8)
    ),
    applyDept(
      supabaseAdmin
        .from("audit_findings")
        .select("id, finding_code, title, finding_status, risk_rating, department_name")
        .or(`finding_code.ilike.${ilikeTerm},title.ilike.${ilikeTerm},department_name.ilike.${ilikeTerm}`)
        .limit(8)
    ),
    applyDept(
      supabaseAdmin
        .from("audit_corrective_actions")
        .select("id, action_code, finding_title, status, assigned_owner")
        .or(`action_code.ilike.${ilikeTerm},finding_title.ilike.${ilikeTerm},assigned_owner.ilike.${ilikeTerm}`)
        .limit(6)
    ),
    applyDept(
      supabaseAdmin
        .from("audit_controls")
        .select("id, code, title, control_type")
        .or(`code.ilike.${ilikeTerm},title.ilike.${ilikeTerm},sub_process_name.ilike.${ilikeTerm}`)
        .limit(6)
    ),
  ]);

  const results: SearchResult[] = [];
  for (const p of plansRes.data || []) {
    results.push({ id: p.id, type: "AUDIT_PLAN", module: "AUDIT_LENS", code: p.engagement_code || "AUD", title: p.title, status: p.status, url: "/audit/engagements", metadata: { department: p.department_name || undefined } });
  }
  for (const f of findingsRes.data || []) {
    results.push({ id: f.id, type: "AUDIT_FINDING", module: "AUDIT_LENS", code: f.finding_code || "FND", title: f.title, status: f.finding_status || f.risk_rating, url: "/audit/findings", metadata: { department: f.department_name || undefined } });
  }
  for (const c of capaRes.data || []) {
    results.push({ id: c.id, type: "AUDIT_CAPA", module: "AUDIT_LENS", code: c.action_code || "CAPA", title: c.finding_title || "Corrective action", status: c.status, url: "/audit/capa", metadata: { owner: c.assigned_owner || undefined } });
  }
  for (const ct of controlsRes.data || []) {
    results.push({ id: ct.id, type: "AUDIT_CONTROL", module: "AUDIT_LENS", code: ct.code || "CTL", title: ct.title, status: ct.control_type || undefined, url: "/audit/controls" });
  }
  return results;
}

async function searchDashboards(userId: string, superUser: boolean, searchTerm: string): Promise<SearchResult[]> {
  let allowedKeys: Set<string> | null = null;
  if (!superUser) {
    // Same grants the dashboard pages check (lib/dashboards/access.ts); there is no user_dashboards table (28 Dec 2026).
    const [legacy, uma] = await Promise.all([
      supabaseAdmin.from("dashboard_user_access").select("dashboard_key").eq("user_id", userId),
      supabaseAdmin.from("user_module_access").select("dashboard_key").eq("user_id", userId).eq("module_code", "DASHBOARDS"),
    ]);
    allowedKeys = new Set([...(legacy.data || []), ...(uma.data || [])].map((r: any) => String(r.dashboard_key || "")).filter(Boolean));
  }

  return DASHBOARDS.filter((d) => {
    if (allowedKeys && !allowedKeys.has(d.key)) return false;
    return matchText(searchTerm, d.key, d.name, d.description);
  }).map((d) => ({
    id: `dash-${d.key}`,
    type: "DASHBOARD" as const,
    module: "DASHBOARDS",
    code: d.key.toUpperCase(),
    title: d.name,
    status: "Live",
    url: `/dashboards/${d.key}`,
    metadata: { category: d.description },
  }));
}

async function searchHodMeet(ilikeTerm: string): Promise<SearchResult[]> {
  const [tasksRes, projectsRes] = await Promise.all([
    supabaseAdmin
      .from("hod_tasks")
      .select("id, code, title, status")
      .eq("is_deleted", false)
      .or(`title.ilike.${ilikeTerm},code.ilike.${ilikeTerm}`)
      .order("updated_at", { ascending: false })
      .limit(15),
    supabaseAdmin
      .from("hod_projects")
      .select("id, code, name, status")
      .eq("is_deleted", false)
      .or(`name.ilike.${ilikeTerm},code.ilike.${ilikeTerm}`)
      .order("name", { ascending: true })
      .limit(10),
  ]);

  const out: SearchResult[] = [];
  for (const t of tasksRes.data || []) {
    out.push({
      id: `hod-task-${t.id}`,
      type: "HOD_TASK",
      module: "HOD_MEET",
      code: String(t.code || ""),
      title: String(t.title || "Task"),
      status: String(t.status || ""),
      url: `/leadership-action-meeting/tasks/${t.id}`,
    });
  }
  for (const p of projectsRes.data || []) {
    out.push({
      id: `hod-proj-${p.id}`,
      type: "HOD_PROJECT",
      module: "HOD_MEET",
      code: String(p.code || ""),
      title: String(p.name || "Project"),
      status: String(p.status || ""),
      url: `/leadership-action-meeting/projects/${p.id}`,
    });
  }
  return out;
}

/**
 * Enterprise Module-Aware Global Search.
 * Strictly scopes search queries and quick pages to the caller's currently active/logged-in
 * module and verifies module entitlement + record-level ownership/scope before returning results.
 */
export async function executeGlobalSearch(
  userId: string,
  query: string,
  activeModuleInput?: string | null
): Promise<SearchResult[]> {
  const searchTerm = query.toLowerCase().trim();
  if (!searchTerm || searchTerm.length < 2) return [];

  const activeModule = normalizeActiveModule(activeModuleInput);
  const ilikeTerm = escapeIlike(query.trim());

  const superUser = await isSuperAdmin(userId);
  const entitled = superUser || (await hasModuleAccess(userId, activeModule));
  if (!entitled) return [];

  const handlers: Record<string, () => Promise<SearchResult[]>> = {
    TASK_WORKFLOW: () => searchTaskWorkflow(userId, superUser, searchTerm, ilikeTerm),
    AMC: () => searchAmc(userId, superUser, searchTerm, ilikeTerm),
    LIAISON: () => searchLiaison(userId, superUser, ilikeTerm),
    VEHICLE_DESK: () => searchVehicleDesk(userId, superUser, ilikeTerm),
    DESIGN_TRACKING: () => searchDesignTracking(userId, superUser, ilikeTerm),
    CHANDAK_MEET: () => searchMeet(userId, superUser, ilikeTerm),
    ORG_BUDGET: () => searchBudget(userId, superUser, ilikeTerm),
    AUDIT_LENS: () => searchAuditLens(userId, superUser, ilikeTerm),
    DASHBOARDS: () => searchDashboards(userId, superUser, searchTerm),
    HOD_MEET: () => searchHodMeet(ilikeTerm),
  };

  const runSearch = handlers[activeModule] || handlers.TASK_WORKFLOW;
  const [records, pages] = await Promise.all([
    runSearch().catch((err) => {
      console.error(`[GlobalSearch:${activeModule}] error:`, err);
      return [] as SearchResult[];
    }),
    searchModulePages(userId, superUser, activeModule, searchTerm),
  ]);

  return [...records, ...pages].slice(0, 30);
}
