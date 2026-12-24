"use client";

/**
 * v1 always showed Task Workflow tabs (Tasks / Tickets / Reqs), even inside Vehicle Desk
 * and Design Tracking. Tabs now follow the active module. Also: solid surface instead of
 * a blurred translucent bar (blur was globally disabled), no glow/pulse on the active tab,
 * aria-current, and safe-area padding.
 * AMC (part of Task Workflow's admin area) gets its own tabs while inside /amc, with Home to go
 * back, instead of the Tasks / Tickets / Requirements set. Tap targets are at least 44px.
 */
import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, FolderKanban, Ticket, FileCheck2, Menu, Plus, FolderPlus, ChevronRight, PlusCircle, Car, Calendar, Wrench, Layers, FileText, CheckCircle2, LineChart, Video, Wallet, ShieldCheck, Database, GanttChart, ClipboardList } from "lucide-react";
import { cn } from "@/lib/utils";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { usePermissions } from "@/hooks/usePermissions";

type Tab = {
  label: string;
  href: string;
  icon: React.ElementType;
  match: (p: string) => boolean;
  permission?: string | string[];
};

const TABS: Record<string, Tab[]> = {
  task: [
    { label: "Home", href: "/", icon: LayoutDashboard, match: (p) => p === "/" || p.startsWith("/deliverables"), permission: ["WORKSPACES_VIEW", "TASKS_VIEW", "TICKETS_VIEW", "REQUIREMENTS_VIEW"] },
    { label: "Tasks", href: "/workspaces/tasks", icon: FolderKanban, match: (p) => p.startsWith("/workspaces") || p.startsWith("/tasks"), permission: ["TASKS_VIEW", "WORKSPACES_VIEW"] },
    { label: "Tickets", href: "/tickets", icon: Ticket, match: (p) => p.startsWith("/tickets") || p.startsWith("/support"), permission: "TICKETS_VIEW" },
    // Requirements moved to More (1 Dec 2026) to make room for + in the middle
  ],
  vehicle: [
    { label: "Fleet", href: "/vehicle", icon: LayoutDashboard, match: (p) => p === "/vehicle" || p === "/vehicle/dashboard", permission: ["VEHICLES_VIEW", "TRIPS_VIEW", "DRIVERS_VIEW", "FLEET_MAINTENANCE_VIEW"] },
    { label: "Vehicles", href: "/vehicle/inventory", icon: Car, match: (p) => p.startsWith("/vehicle/inventory"), permission: "VEHICLES_VIEW" },
    { label: "Trips", href: "/vehicle/trips", icon: Calendar, match: (p) => p.startsWith("/vehicle/trips"), permission: "TRIPS_VIEW" },
    { label: "Service", href: "/vehicle/maintenance", icon: Wrench, match: (p) => p.startsWith("/vehicle/maintenance"), permission: "FLEET_MAINTENANCE_VIEW" },
  ],
  design: [
    { label: "Cockpit", href: "/design/cockpit", icon: Layers, match: (p) => p === "/design" || p.startsWith("/design/cockpit") || p.startsWith("/design/matrix") || p.startsWith("/design/building-matrix") || p.startsWith("/design/expected"), permission: "DESIGN_PROJECTS_VIEW" },
    { label: "Drawings", href: "/design/drawings", icon: FileText, match: (p) => p.startsWith("/design/drawings"), permission: ["DRAWINGS_VIEW", "DRAWINGS_UPLOAD"] },
    { label: "Approvals", href: "/design/approvals", icon: CheckCircle2, match: (p) => p.startsWith("/design/approvals") || p.startsWith("/design/dms-approvals"), permission: ["DRAWINGS_APPROVE_GFC", "DRAWINGS_VIEW"] },
    { label: "Reports", href: "/design/reports", icon: LineChart, match: (p) => p.startsWith("/design/reports") || p.startsWith("/design/intelligence") || p.startsWith("/design/consultant-performance"), permission: "DESIGN_PROJECTS_VIEW" },
  ],
  dashboards: [
    { label: "All", href: "/dashboards", icon: LayoutDashboard, match: (p) => p === "/dashboards", permission: ["DASH_IT_VIEW", "DASH_MKT_VIEW", "DASH_ADM_VIEW", "DASH_ENGG_VIEW", "DASH_SFDC_VIEW", "DASH_CWS_VIEW"] },
    { label: "IT", href: "/dashboards/it", icon: LineChart, match: (p) => p.startsWith("/dashboards/it"), permission: "DASH_IT_VIEW" },
    { label: "Marketing", href: "/dashboards/mkt", icon: LineChart, match: (p) => p.startsWith("/dashboards/mkt"), permission: "DASH_MKT_VIEW" },
  ],
  amc: [
    // Each AMC section is its own route (components/amc/AMCShell.tsx); Menu reaches Transactions & Analytics.
    { label: "Dashboard", href: "/amc", icon: LayoutDashboard, match: (p) => p === "/amc", permission: "AMC_VIEW" },
    { label: "Contracts", href: "/amc/contracts", icon: ShieldCheck, match: (p) => p.startsWith("/amc/contracts"), permission: "AMC_VIEW" },
    { label: "Subscriptions", href: "/amc/subscriptions", icon: FileText, match: (p) => p.startsWith("/amc/subscriptions"), permission: "AMC_VIEW" },
    { label: "Reports", href: "/amc/reports", icon: LineChart, match: (p) => p.startsWith("/amc/reports") || p.startsWith("/amc/transactions") || p.startsWith("/amc/analytics"), permission: "AMC_VIEW" },
  ],
  hod: [
    { label: "Home", href: "/hod-meet", icon: LayoutDashboard, match: (p) => p === "/hod-meet", permission: "HOD_MEET_VIEW" },
    { label: "Tasks", href: "/hod-meet/tasks", icon: CheckCircle2, match: (p) => p.startsWith("/hod-meet/tasks"), permission: "HOD_MEET_VIEW" },
    { label: "Projects", href: "/hod-meet/projects", icon: FolderKanban, match: (p) => p.startsWith("/hod-meet/projects"), permission: "HOD_MEET_VIEW" },
    { label: "Settings", href: "/hod-meet/settings", icon: ClipboardList, match: (p) => p.startsWith("/hod-meet/settings"), permission: "HOD_MEET_MANAGE" },
  ],
  liaison: [
    { label: "Dashboard", href: "/liaison", icon: LayoutDashboard, match: (p) => p === "/liaison", permission: "LIAISON_VIEW" },
    { label: "Tasks", href: "/liaison/tasks", icon: CheckCircle2, match: (p) => p.startsWith("/liaison/tasks"), permission: "LIAISON_VIEW" },
    { label: "Milestones", href: "/liaison/milestones", icon: FolderKanban, match: (p) => p.startsWith("/liaison/milestones") || p.startsWith("/liaison/cases"), permission: "LIAISON_VIEW" },
    // Timeline replaced Masters here (14 Dec 2026, approved redesign); Masters and Settings stay in More.
    { label: "Timeline", href: "/liaison/timeline", icon: GanttChart, match: (p) => p.startsWith("/liaison/timeline"), permission: "LIAISON_VIEW" },
  ],
  meet: [
    { label: "Overview", href: "/meet", icon: LayoutDashboard, match: (p) => p === "/meet", permission: "MEETINGS_VIEW" },
    { label: "Meetings", href: "/meet/meetings", icon: Video, match: (p) => p.startsWith("/meet/meetings") || p.startsWith("/meet/sessions") || p.startsWith("/meet/live"), permission: "MEETINGS_VIEW" },
    { label: "Tasks", href: "/meet/tasks", icon: CheckCircle2, match: (p) => p.startsWith("/meet/tasks") || p.startsWith("/meet/points") || p.startsWith("/meet/tracker"), permission: ["MEETINGS_VIEW", "ACTION_ITEMS_UPDATE"] },
    { label: "Calendar", href: "/meet/calendar", icon: Calendar, match: (p) => p.startsWith("/meet/calendar"), permission: "MEETINGS_VIEW" },
  ],
  audit: [
    { label: "Cockpit", href: "/audit", icon: LayoutDashboard, match: (p) => p === "/audit" || p === "/audit/my-work", permission: "AUDIT_VIEW" },
    { label: "Audits", href: "/audit/engagements", icon: FolderKanban, match: (p) => p.startsWith("/audit/engagements") || p.startsWith("/audit/plan") || p.startsWith("/audit/universe") || p.startsWith("/audit/ai-planner") || p.startsWith("/audit/sops") || p.startsWith("/audit/controls"), permission: "AUDIT_VIEW" },
    { label: "Evidence", href: "/audit/evidence", icon: FileCheck2, match: (p) => p.startsWith("/audit/evidence") || p.startsWith("/audit/testing") || p.startsWith("/audit/sampling"), permission: ["AUDIT_EVIDENCE_UPLOAD", "AUDIT_VIEW"] },
    { label: "Findings", href: "/audit/findings", icon: ShieldCheck, match: (p) => p.startsWith("/audit/findings") || p.startsWith("/audit/capa") || p.startsWith("/audit/reports"), permission: ["AUDIT_FINDINGS_MANAGE", "AUDIT_VIEW"] },
  ],
};

function getBudgetTabs(projectId?: string | null): Tab[] {
  const p = projectId && /^\d+$/.test(projectId) ? `/budget/${projectId}` : "/budget";
  const to = (t: string) => (p === "/budget" ? `/budget/${t}` : `${p}/${t}`);
  const is = (path: string, tabs: string[]) => tabs.some((t) => path.endsWith(`/${t}`));
  return [
    { label: "Projects", href: "/budget", icon: FolderKanban, match: (path) => path === "/budget" },
    { label: "Registry", href: to("budgets"), icon: FileText, match: (path) => is(path, ["budgets"]) },
    { label: "Prepare", href: to("entry"), icon: Layers, match: (path) => is(path, ["entry", "workings", "schedules", "import", "line", "create"]) },
    { label: "Reports", href: to("summary"), icon: LineChart, match: (path) => is(path, ["summary", "detail", "compare", "periods"]) },
    { label: "Masters", href: "/budget/masters", icon: Database, match: (path) => path.startsWith("/budget/masters") || path.startsWith("/budget/admin/masters") },
  ];
}

// What + creates (1 Dec 2026): the same choices as "New item" on Home
const CREATE = [
  { label: "New task", href: "/workspaces/tasks?create=true", icon: FolderKanban, hue: "var(--primary)", permission: "TASKS_CREATE" },
  { label: "New ticket", href: "/tickets?create=true", icon: Ticket, hue: "var(--info)", permission: "TICKETS_CREATE" },
  { label: "New requirement", href: "/requirements?create=true", icon: FileCheck2, hue: "var(--success)", permission: "REQUIREMENTS_CREATE" },
  { label: "New workspace", href: "/workspaces?create=true", icon: FolderPlus, hue: "var(--warning)", permission: "WORKSPACES_CREATE" },
];

function moduleCodeForNavKey(key: string): string {
  if (key === "budget") return "ORG_BUDGET";
  if (key === "meet") return "CHANDAK_MEET";
  if (key === "audit") return "AUDIT_LENS";
  if (key === "vehicle") return "VEHICLE_DESK";
  if (key === "design") return "DESIGN_TRACKING";
  if (key === "dashboards") return "DASHBOARDS";
  if (key === "amc") return "AMC";
  if (key === "liaison") return "LIAISON";
  if (key === "hod") return "HOD_MEET";
  return "TASK_WORKFLOW";
}

export default function MobileBottomNav({ onOpenMobileMenu }: { onOpenMobileMenu: () => void }) {
  const [mounted, setMounted] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const pathname = usePathname() || "/";
  const { assignedModules = [], hasPermission, hasAnyPermission, loading: permsLoading, roleCode } = usePermissions();
  const isSuperAdmin =
    ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes((roleCode || "").toUpperCase()) ||
    hasPermission("SUPER_ADMIN") ||
    hasPermission("SUPER_ADMIN_ACCESS");

  const hasPerm = (perm?: string | string[]) => {
    if (!perm) return true;
    if (isSuperAdmin) return true;
    if (permsLoading) return false;
    return Array.isArray(perm) ? hasAnyPermission(perm) : hasPermission(perm);
  };

  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;
  if (/^\/users\/[^/]+$/.test(pathname)) return null;
  let key = pathname.startsWith("/budget") ? "budget" : pathname.startsWith("/meet") ? "meet" : pathname.startsWith("/audit") ? "audit" : pathname.startsWith("/vehicle") ? "vehicle" : pathname.startsWith("/design") ? "design" : pathname.startsWith("/dashboards") ? "dashboards" : pathname.startsWith("/amc") ? "amc" : pathname.startsWith("/liaison") ? "liaison" : pathname.startsWith("/hod-meet") ? "hod" : "task";
  if (pathname.startsWith("/settings") || pathname === "/profile") {
    if (typeof document !== "undefined") {
      const m = document.cookie.match(/(?:^|; )active_module=([^;]*)/);
      const mod = m ? decodeURIComponent(m[1]) : "";
      if (mod === "CHANDAK_MEET") key = "meet";
      else if (mod === "ORG_BUDGET") key = "budget";
      else if (mod === "AUDIT_LENS") key = "audit";
      else if (mod === "VEHICLE_DESK") key = "vehicle";
      else if (mod === "DESIGN_TRACKING") key = "design";
      else if (mod === "DASHBOARDS") key = "dashboards";
      else if (mod === "LIAISON") key = "liaison";
      else if (mod === "HOD_MEET") key = "hod";
      else key = "task";
    }
  }

  let budgetPid: string | null = null;
  if (key === "budget") {
    const bm = pathname.match(/^\/budget\/(\d+)/);
    if (bm) budgetPid = bm[1];
    else if (typeof document !== "undefined") {
      const cm = document.cookie.match(/(?:^|; )active_budget_project=([^;]*)/);
      if (cm) budgetPid = decodeURIComponent(cm[1]);
    }
  }

  const modCode = moduleCodeForNavKey(key);
  const hasModuleAccess =
    !permsLoading &&
    (isSuperAdmin
      ? assignedModules.length === 0 || assignedModules.includes(modCode)
      : assignedModules.includes(modCode));

  if (!hasModuleAccess) return null;

  const rawTabs = key === "budget" ? getBudgetTabs(budgetPid) : TABS[key];
  const tabs = rawTabs.filter((t) => hasPerm(t.permission));
  const createItems = CREATE.filter((c) => hasPerm(c.permission));
  const showMastersShortcut = hasPerm(["MASTERS_VIEW", "SYSTEM_MASTERS_VIEW"]);

  const item = "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] transition-colors";
  const showCreate = key === "task" && createItems.length > 0;
  // On a task or requirement page, phones show that record's own action bar at the bottom instead (1 Dec 2026)
  const segs = pathname.split("/");
  const onLiaisonRecordOrForm =
    segs[1] === "liaison" &&
    ((segs[2] === "tasks" && segs.length >= 4) ||
      (segs[2] === "daily-tracker" && segs.length >= 4) ||
      (segs[2] === "cases" && segs.length === 4) ||
      (segs[2] === "milestones" && segs.length >= 4) ||
      (segs[2] === "masters" && segs[3] === "templates" && segs.length === 5));
  const onRecord =
    onLiaisonRecordOrForm ||
    (segs.length === 3 && (segs[1] === "tasks" || (segs[1] === "tickets" && !["reports", "dashboard", "automations"].includes(segs[2])) || (segs[1] === "requirements" && !["reports", "approvals", "grooming"].includes(segs[2]))));
  const renderTab = (t: Tab) => {
    const on = t.match(pathname);
    const Icon = t.icon;
    return (
      <Link key={t.href} href={t.href} prefetch={false} aria-current={on ? "page" : undefined} className={cn(item, on ? "font-semibold text-accent-soft-text" : "text-muted hover:text-foreground")}>
        <span className={cn("inline-flex h-7 w-12 items-center justify-center rounded-full transition-colors", on && "bg-accent-soft")}>
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <span className="max-w-[72px] truncate">{t.label}</span>
      </Link>
    );
  };
  const half = Math.ceil(tabs.length / 2);
  const anyTabOn = tabs.some((t) => t.match(pathname));
  return (
    <>
    <nav
      aria-label="Quick navigation"
      className={cn("fixed inset-x-0 bottom-0 z-[var(--z-mobile-nav)] border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(16,24,40,0.06)] md:hidden", onRecord && "hidden")}
    >
      <div className="mx-auto flex h-16 max-w-lg items-stretch gap-1 px-2">
        {(showCreate ? tabs.slice(0, half) : tabs).map(renderTab)}
        {showCreate && (
          <div className="flex flex-1 items-start justify-center">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              aria-label="Create new"
              className="app-hero -mt-4 inline-flex h-14 w-14 items-center justify-center rounded-[18px] text-primary-foreground"
            >
              <Plus className="h-7 w-7" aria-hidden />
            </button>
          </div>
        )}
        {showCreate && tabs.slice(half).map(renderTab)}
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-current={!anyTabOn ? "page" : undefined}
          className={cn(item, !anyTabOn ? "font-semibold text-accent-soft-text" : "text-muted hover:text-foreground")}
        >
          <span className={cn("inline-flex h-7 w-12 items-center justify-center rounded-full transition-colors", !anyTabOn && "bg-accent-soft")}>
            <Menu className="h-5 w-5" aria-hidden />
          </span>
          <span>More</span>
        </button>
      </div>
    </nav>
    {showCreate && (
      <BottomSheet open={createOpen} onOpenChange={setCreateOpen} title="Create">
        <div className="grid grid-cols-2 gap-3">
          {createItems.map((c) => {
            const Icon = c.icon;
            return (
              <Link key={c.href} href={c.href} prefetch={false} onClick={() => setCreateOpen(false)}
                className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-surface p-4 shadow-[var(--elevation-sm)] active:scale-[0.98]">
                <span aria-hidden className="inline-flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: `color-mix(in srgb, ${c.hue} 14%, transparent)`, color: c.hue }}>
                  <Icon className="h-5 w-5" />
                </span>
                <span className="text-[14px] font-semibold text-foreground">{c.label}</span>
              </Link>
            );
          })}
        </div>
        {showMastersShortcut && (
          <Link href="/masters?create=true" prefetch={false} onClick={() => setCreateOpen(false)} className="mt-3 flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-surface px-4 text-[14px] text-foreground">
            <Database className="h-4 w-4 text-muted" aria-hidden /> <span className="flex-1">Master configuration</span> <ChevronRight className="h-4 w-4 text-muted" aria-hidden />
          </Link>
        )}
      </BottomSheet>
    )}
    </>
  );
}
