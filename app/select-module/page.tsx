"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { 
  FolderKanban, 
  Car, 
  Compass, 
  Layers, 
  LineChart, 
  ArrowRight, 
  Check,
  Star,
  Loader2,
  ShieldCheck,
  Video,
  Wallet, Landmark, CheckCircle2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import type { UserModulesResult } from "@/lib/actions/module-switcher";
import { getUserAllowedModules } from "@/lib/actions/module-switcher";
import {
  Lock,
  CalendarClock,
  ListChecks,
  Ticket,
  LayoutGrid,
  Briefcase,
  Gauge,
  Route,
  CarFront,
  IdCard,
  Wrench,
  Grid3x3,
  FileStack,
  BadgeCheck,
  FolderOpen,
  BarChart3,
  Table2,
  Monitor,
  Megaphone,
  CalendarDays,
  CheckSquare,
  Gavel,
  ScrollText,
  List,
  PlusCircle,
  Upload,
  ClipboardList,
  SearchCheck,
  Archive,
  Sparkles,
  FileText,
  Repeat,
  BookOpen,
} from "lucide-react";

/* "Jump straight in" (owner, 8 Dec 2026): real pages of each module, one click opens the module there. */
const SHORTCUTS: Record<string, { label: string; href: string; icon: React.ElementType }[]> = {
  TASK_WORKFLOW: [
    { label: "My work", href: "/my-work", icon: Briefcase },
    { label: "Tasks", href: "/tasks", icon: ListChecks },
    { label: "Tickets", href: "/tickets", icon: Ticket },
    { label: "Workspaces", href: "/workspaces", icon: LayoutGrid },
  ],
  VEHICLE_DESK: [
    { label: "Dashboard", href: "/vehicle/dashboard", icon: Gauge },
    { label: "Trips", href: "/vehicle/trips", icon: Route },
    { label: "Vehicles", href: "/vehicle/inventory", icon: CarFront },
    { label: "Drivers", href: "/vehicle/drivers", icon: IdCard },
    { label: "Maintenance", href: "/vehicle/maintenance", icon: Wrench },
  ],
  DESIGN_TRACKING: [
    { label: "Management cockpit", href: "/design/cockpit", icon: Grid3x3 },
    { label: "Drawings", href: "/design/drawings", icon: FileStack },
    { label: "Approvals", href: "/design/approvals", icon: BadgeCheck },
    { label: "Documents", href: "/design/dms", icon: FolderOpen },
    { label: "Reports", href: "/design/reports", icon: BarChart3 },
  ],
  DASHBOARDS: [
    { label: "All dashboards", href: "/dashboards", icon: LayoutGrid },
    { label: "All deliverables", href: "/dashboards/details", icon: Table2 },
    { label: "IT", href: "/dashboards/it", icon: Monitor },
    { label: "Marketing", href: "/dashboards/mkt", icon: Megaphone },
  ],
  CHANDAK_MEET: [
    { label: "Meetings", href: "/meet/meetings", icon: Video },
    { label: "Calendar", href: "/meet/calendar", icon: CalendarDays },
    { label: "Action items", href: "/meet/tasks", icon: CheckSquare },
    { label: "Decisions", href: "/meet/decisions", icon: Gavel },
    { label: "Minutes", href: "/meet/minutes", icon: ScrollText },
  ],
  ORG_BUDGET: [
    { label: "Budgets", href: "/budget/list", icon: List },
    { label: "Create budget", href: "/budget/create", icon: PlusCircle },
    { label: "Approvals", href: "/budget/approvals", icon: BadgeCheck },
    { label: "Import", href: "/budget/import", icon: Upload },
  ],
  AUDIT_LENS: [
    { label: "Engagements", href: "/audit/engagements", icon: ClipboardList },
    { label: "Findings", href: "/audit/findings", icon: SearchCheck },
    { label: "Evidence", href: "/audit/evidence", icon: Archive },
    { label: "AI planner", href: "/audit/ai-planner", icon: Sparkles },
  ],
  AMC: [
    { label: "Contracts", href: "/amc/contracts", icon: FileText },
    { label: "Subscriptions", href: "/amc/subscriptions", icon: Repeat },
    { label: "Register", href: "/amc/register", icon: BookOpen },
    { label: "Reports", href: "/amc/reports", icon: BarChart3 },
  ],
  LIAISON: [
    { label: "Tasks", href: "/liaison/tasks", icon: FileText },
    { label: "Cases", href: "/liaison/cases", icon: BookOpen },
    { label: "Masters", href: "/liaison/masters", icon: Repeat },
    { label: "Home", href: "/liaison", icon: BarChart3 },
  ],
};
import { moduleLook } from "@/lib/module-look";
import { MODULE_CHOSEN_COOKIE, MODULE_HOME, moduleOfPath, isDeepLink, markModuleChosen } from "@/lib/module-gate";

const INITIAL_MODULES_DATA: UserModulesResult = {
  modules: [],
  defaultModule: null,
  hasExplicitDefault: false,
  activeModuleCode: "",
  isAdmin: false,
};

export default function SelectModulePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  // ?choose=1 = opened on purpose from "Manage modules": always show the choices
  const forceChoose = searchParams.get("choose") === "1";

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState<UserModulesResult>(INITIAL_MODULES_DATA);
  const [selectedModuleCode, setSelectedModuleCode] = useState<string>("");
  const [rememberDefault, setRememberDefault] = useState<boolean>(false);
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const autoOpening = useRef(false);

  const loadModules = async () => {
    try {
      setErrorMsg(null);
      setLoading(true);
      let modulesData: UserModulesResult | null = null;

      // 1. Try fetching from /api/modules with up to 3 attempts
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch("/api/modules", { cache: "no-store" });
          if (res.ok) {
            const json = await res.json();
            if (json && Array.isArray(json.modules) && json.modules.length > 0) {
              modulesData = json;
              break;
            }
          }
        } catch (fetchErr) {
          console.warn(`[select-module] Attempt ${attempt + 1} fetch error:`, fetchErr);
        }
        if (attempt < 2) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }

      // 2. If API route failed, fallback to Server Action getUserAllowedModules directly
      if (!modulesData || !modulesData.modules || modulesData.modules.length === 0) {
        try {
          const saData = await getUserAllowedModules();
          if (saData && Array.isArray(saData.modules) && saData.modules.length > 0) {
            modulesData = saData;
          }
        } catch (saErr) {
          console.warn("[select-module] Server action fallback error:", saErr);
        }
      }

      // 3. No assigned modules: enforce zero-access boundary cleanly
      if (!modulesData || !modulesData.modules || modulesData.modules.length === 0) {
        router.replace("/no-access");
        return;
      }

      const mods = modulesData.modules || [];
      const targetMod = nextParam ? moduleOfPath(nextParam) : null;
      const nextModule = targetMod && mods.some((m) => m.code === targetMod) ? targetMod : null;
      const alreadyChosen = typeof document !== "undefined" && new RegExp(`(?:^|; )${MODULE_CHOSEN_COOKIE}=1`).test(document.cookie);

      // Auto-open if single module or explicit default
      if (!forceChoose && !alreadyChosen && (mods.length === 1 || (modulesData.hasExplicitDefault && modulesData.defaultModule))) {
        const code = mods.length === 1 ? mods[0].code : (nextModule || modulesData.defaultModule!.code);
        autoOpening.current = true;
        handleEnterWorkspace(code, true);
        return;
      }

      setData(modulesData);
      if (modulesData.modules && modulesData.modules.length > 0) {
        const initialChoice = nextModule || modulesData.defaultModule?.code || modulesData.modules[0]?.code;
        setSelectedModuleCode(initialChoice);
        if (modulesData.hasExplicitDefault && modulesData.defaultModule) {
          setRememberDefault(true);
        }
      }
    } catch (err: any) {
      console.warn("Module load error:", err);
    } finally {
      if (!autoOpening.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadModules();
  }, []);

  // Close custom dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dropdownOpen]);

  const handleEnterWorkspace = async (overrideModuleCode?: string, auto = false, goTo?: string) => {
    const targetCode = overrideModuleCode || selectedModuleCode;
    if (!targetCode) return;

    try {
      setSubmitting(true);
      setErrorMsg(null);

      const res = await fetch("/api/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moduleCode: targetCode, setAsDefault: auto ? false : rememberDefault })
      });

      const result = await res.json().catch(() => ({}));

      let destination = result?.redirectUrl;
      if (!destination || (targetCode !== "TASK_WORKFLOW" && destination === "/")) {
        const fallbackRoutes: Record<string, string> = {
          TASK_WORKFLOW: "/",
          VEHICLE_DESK: "/vehicle",
          DESIGN_TRACKING: "/design/cockpit",
          DASHBOARDS: "/dashboards",
          CHANDAK_MEET: "/meet",
          ORG_BUDGET: "/budget",
          AUDIT_LENS: "/audit",
          AMC: "/amc",
          LIAISON: "/liaison",
        };
        destination = fallbackRoutes[targetCode] || "/";
      }

      if (nextParam && nextParam !== "/" && !nextParam.includes("/login")) {
        if (targetCode === "TASK_WORKFLOW" && !nextParam.startsWith("/vehicle") && !nextParam.startsWith("/design") && !nextParam.startsWith("/dashboards") && !nextParam.startsWith("/meet") && !nextParam.startsWith("/budget") && !nextParam.startsWith("/audit") && !nextParam.startsWith("/liaison")) {
          destination = nextParam;
        } else if (targetCode === "VEHICLE_DESK" && nextParam.startsWith("/vehicle")) {
          destination = nextParam;
        } else if (targetCode === "DESIGN_TRACKING" && nextParam.startsWith("/design")) {
          destination = nextParam;
        } else if (targetCode === "DASHBOARDS" && nextParam.startsWith("/dashboards")) {
          destination = nextParam;
        } else if (targetCode === "CHANDAK_MEET" && nextParam.startsWith("/meet")) {
          destination = nextParam;
        } else if (targetCode === "ORG_BUDGET" && nextParam.startsWith("/budget")) {
          destination = nextParam;
        } else if (targetCode === "AUDIT_LENS" && nextParam.startsWith("/audit")) {
          destination = nextParam;
        } else if (targetCode === "LIAISON" && nextParam.startsWith("/liaison")) {
          destination = nextParam;
        }
      }

      if (goTo) destination = goTo;
      document.cookie = `active_module=${targetCode}; path=/; max-age=2592000; SameSite=Lax`;
      markModuleChosen();
      window.location.href = destination;
    } catch (err: any) {
      console.error("Error activating module:", err);
      const fallbackRoutes: Record<string, string> = {
        TASK_WORKFLOW: "/",
        VEHICLE_DESK: "/vehicle",
        DESIGN_TRACKING: "/design/cockpit",
        DASHBOARDS: "/dashboards",
        CHANDAK_MEET: "/meet",
        ORG_BUDGET: "/budget",
        AUDIT_LENS: "/audit",
        AMC: "/amc",
        LIAISON: "/liaison",
      };
      document.cookie = `active_module=${targetCode}; path=/; max-age=2592000; SameSite=Lax`;
      window.location.href = goTo || fallbackRoutes[targetCode] || "/";
    }
  };

  const getModuleMeta = (code: string) => {
    switch (code) {
      case "AUDIT_LENS":
        return { icon: ShieldCheck, features: ["Audit universe, annual plan and fieldwork testing", "Evidence vault, CAPA tracking and report studio", "RBI and RERA compliance, SOP repository"] };
      case "ORG_BUDGET":
        return { icon: Wallet, features: ["Project, tower and department budgets with versions", "Excel import or typed entry, cost incurred", "Summary and detail reports, custom fields"] };
      case "CHANDAK_MEET":
        return { icon: Video, features: ["Meeting series, agendas and live mode", "Points carried forward with TAT", "Action items, decision register and MoM PDFs"] };
      case "VEHICLE_DESK":
        return { icon: Car, features: ["Vehicle inventory and documents", "Drivers, travellers and trip sheets", "Service bills, job cards and parts"] };
      case "TASK_WORKFLOW":
        return { icon: FolderKanban, features: ["Workspaces, tasks and sprints", "Tickets and requirement approvals", "AMC, SLA and software governance"] };
      case "DASHBOARDS":
        return { icon: LineChart, features: ["IT and marketing budgets on live IN4 data", "KPI drill-downs and Excel exports", "Scheduled report emails"] };
      case "AMC":
        return { icon: CalendarClock, features: ["Maintenance contracts and warranties", "Renewal reminders", "Vendor service levels"] };
      case "LIAISON":
        return { icon: Landmark, features: ["Approvals with MTNL, MHADA, MCGM and others", "Cases, stages, tasks and follow-ups", "Per-task audit log and role dashboards"] };
      case "DESIGN_TRACKING":
        return { icon: Compass, features: ["Drawing registers and revisions", "Consultant reviews and approvals", "GFC handover to site"] };
      default:
        return { icon: Layers, features: [] as string[] };
    }
  };

  const sortedModules = (data?.modules || []).slice().sort((a, b) => {
    const order: Record<string, number> = { TASK_WORKFLOW: 1, VEHICLE_DESK: 2, DESIGN_TRACKING: 3, DASHBOARDS: 4, CHANDAK_MEET: 5, ORG_BUDGET: 6, AUDIT_LENS: 7, AMC: 8, LIAISON: 9 };
    return (order[a.code] || 99) - (order[b.code] || 99);
  });

  const selectedModuleObj = sortedModules.find((m) => m.code === selectedModuleCode) || sortedModules[0];
  const selectedLook = selectedModuleObj ? moduleLook(selectedModuleObj.code, selectedModuleObj.name) : null;
  const SelectedIcon = selectedModuleObj ? getModuleMeta(selectedModuleObj.code).icon : Layers;
  const launchLabel = selectedLook ? `Open ${selectedLook.name}` : "Open module";

  // Greeting in India time
  const now = new Date();
  const istHour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
  const greeting = istHour < 12 ? "Good morning" : istHour < 17 ? "Good afternoon" : "Good evening";
  const todayLine = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(now).replace(",", ",");
  const initials = (data?.userFullName || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  // Arrow keys move between modules (radio group)
  const onGroupKey = (e: React.KeyboardEvent) => {
    if (!sortedModules.length) return;
    const i = Math.max(0, sortedModules.findIndex((m) => m.code === selectedModuleCode));
    let n = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % sortedModules.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i - 1 + sortedModules.length) % sortedModules.length;
    else if (e.key === "Enter") {
      e.preventDefault();
      handleEnterWorkspace();
      return;
    }
    if (n < 0) return;
    e.preventDefault();
    const code = sortedModules[n].code;
    setSelectedModuleCode(code);
    const el = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-code="${code}"]`);
    el?.focus();
  };

  // Gentle 3D tilt toward the pointer (no re-render: CSS variables on the card itself)
  const tilt = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--ry", `${((x - 0.5) * 10).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${((0.5 - y) * 8).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
  };
  const untilt = (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };
  const lookVars = (code: string) => {
    const l = moduleLook(code);
    return { "--mc-ink": l.ink, "--mc-glow": l.glow } as React.CSSProperties;
  };

  return (
    <div className="flex min-h-dvh w-full flex-col bg-background text-foreground">
      <header className="flex w-full items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Image
            src="/Chandak_Group_Official_Logo.png"
            alt="Chandak Group"
            width={160}
            height={36}
            className="h-8 w-auto object-contain dark:brightness-0 dark:invert"
            priority
          />
          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
          <span className="hidden text-[13px] font-medium text-subtle sm:inline">Chandak Workspace</span>
        </div>
        {data?.userFullName && (
          <div className="flex items-center gap-2.5 text-[13px]">
            <span className="hidden font-medium text-foreground sm:inline">{data.userFullName}</span>
            {data.isAdmin && <span className="hidden rounded bg-sunken px-1.5 text-[12px] leading-5 text-subtle sm:inline">Admin</span>}
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary text-[12.5px] font-bold text-primary-foreground" title={data.userFullName} aria-hidden>
              {initials || "?"}
            </span>
          </div>
        )}
      </header>

      <main className="mc-main mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-32 pt-8 sm:px-6 lg:pb-6">
        <div className="mc-head mb-5 text-center">
          <div className="text-[12.5px] text-muted">
            {greeting}
            <span className="hidden sm:inline"> · {todayLine}</span>
          </div>
          <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.01em] text-heading sm:text-[24px]">Choose a module</h1>
          <p className="mc-sub mt-1 text-[14px] text-subtle">You can switch modules any time from the sidebar.</p>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5" aria-busy="true" aria-label="Loading modules">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="theme-card-structural h-[150px] animate-pulse p-5">
                <div className="mb-4 h-10 w-10 rounded-md bg-sunken" />
                <div className="mb-2 h-4 w-2/3 rounded bg-sunken" />
                <div className="h-3 w-full rounded bg-sunken" />
              </div>
            ))}
          </div>
        ) : sortedModules.length === 0 ? (
          <div className="theme-card-structural mx-auto max-w-md p-8 text-center">
            <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-full bg-warning-soft text-warning-text">
              <Lock className="h-5 w-5" aria-hidden />
            </div>
            <h2 className="text-[15px] font-semibold text-heading">No modules loaded</h2>
            <p className="mt-1 text-[13.5px] text-muted">Try again, or see which modules you have access to.</p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <AppButton variant="outline" size="sm" onClick={() => loadModules()}>
                Try again
              </AppButton>
              <AppButton variant="primary" size="sm" onClick={() => router.replace("/no-access")}>
                View access status
              </AppButton>
            </div>
          </div>
        ) : (
          <>
            <div
              role="radiogroup"
              aria-label="Modules"
              onKeyDown={onGroupKey}
              className="mc-grid grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5"
            >
              {sortedModules.map((module) => {
                const look = moduleLook(module.code, module.name);
                const Icon = getModuleMeta(module.code).icon;
                const on = selectedModuleCode === module.code;
                return (
                  <button
                    key={module.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    data-code={module.code}
                    title={`${module.name} · double-click to open`}
                    onClick={() => setSelectedModuleCode(module.code)}
                    onDoubleClick={() => handleEnterWorkspace(module.code)}
                    onPointerMove={tilt}
                    onPointerLeave={untilt}
                    style={lookVars(module.code)}
                    className={`mc-card flex flex-col rounded-[12px] border bg-surface p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-5 ${
                      on ? "is-on border-primary ring-1 ring-primary" : "border-border shadow-sm hover:border-border-active"
                    }`}
                  >
                    <span className="mc-top mb-3 flex items-start justify-between gap-2">
                      <span className="mc-icon inline-flex h-10 w-10 items-center justify-center rounded-[10px]">
                        <Icon className="h-5 w-5" strokeWidth={2.2} aria-hidden />
                      </span>
                      <span className={`mc-lift inline-flex h-5 w-5 items-center justify-center rounded-full border ${on ? "border-primary bg-primary text-primary-foreground" : "border-border-active"}`} aria-hidden>
                        {on && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </span>
                    <span className="mc-lift mb-0.5 truncate text-[12.5px] text-subtle">{look.tagline}</span>
                    <span className="mc-lift flex flex-wrap items-center gap-1.5 text-[15px] font-semibold leading-snug text-heading">
                      {look.name}
                      {module.is_default && (
                        <span className="inline-flex items-center gap-1 rounded bg-sunken px-1.5 text-[12px] font-medium leading-5 text-subtle">
                          <Star className="h-3 w-3 fill-warning text-warning" aria-hidden /> Default
                        </span>
                      )}
                    </span>
                    {module.description && <span className="mc-desc mc-lift mt-1 line-clamp-2 text-[13px] text-muted">{module.description}</span>}
                  </button>
                );
              })}
            </div>

            {/* The chosen module: open it, or jump straight to one of its pages */}
            {selectedModuleObj && selectedLook && (
              <div className="theme-card-structural mt-4 p-4 sm:p-5" style={lookVars(selectedModuleObj.code)}>
                <div className="flex items-center gap-4">
                  <span className="mc-icon hidden h-11 w-11 shrink-0 items-center justify-center rounded-[10px] sm:inline-flex" style={{ transform: "none" }}>
                    <SelectedIcon className="h-5 w-5" strokeWidth={2.2} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] text-muted">
                      {selectedLook.tagline}
                      {selectedModuleObj.is_default ? " · your default" : ""}
                    </div>
                    <div className="text-[17px] font-semibold leading-tight text-heading">{selectedLook.name}</div>
                    {getModuleMeta(selectedModuleObj.code).features.length > 0 && (
                      <div className="mc-feat mt-1.5 hidden flex-wrap gap-x-4 gap-y-1 sm:flex">
                        {getModuleMeta(selectedModuleObj.code).features.map((f) => (
                          <span key={f} className="inline-flex items-center gap-1.5 text-[12.5px] text-subtle">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="hidden shrink-0 flex-col items-end gap-1.5 lg:flex">
                    <AppButton
                      type="button"
                      variant="primary"
                      size="lg"
                      onClick={() => handleEnterWorkspace()}
                      disabled={submitting || !selectedModuleCode}
                      isLoading={submitting}
                      rightIcon={submitting ? undefined : <ArrowRight className="h-4 w-4" />}
                    >
                      {submitting ? "Opening…" : launchLabel}
                    </AppButton>
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] text-foreground">
                      <input type="checkbox" checked={rememberDefault} onChange={(e) => setRememberDefault(e.target.checked)} className="h-4 w-4 cursor-pointer" />
                      Open automatically next time
                    </label>
                  </div>
                </div>
                <label className="mt-3 flex min-h-10 cursor-pointer items-center gap-2.5 text-[13.5px] text-foreground lg:hidden">
                  <input type="checkbox" checked={rememberDefault} onChange={(e) => setRememberDefault(e.target.checked)} className="h-[18px] w-[18px] cursor-pointer" />
                  Open this module automatically next time
                </label>
                {errorMsg && (
                  <div role="alert" className="mt-3 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-[13px] text-danger-text">
                    {errorMsg}
                  </div>
                )}
                {(SHORTCUTS[selectedModuleObj.code] || []).length > 0 && (
                  <div className="mc-jump mt-3 border-t border-border pt-3">
                    <div className="mb-2 text-[12.5px] font-medium text-subtle">Jump straight in</div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                      {SHORTCUTS[selectedModuleObj.code].map((sc) => {
                        const Ico = sc.icon;
                        return (
                          <button
                            key={sc.href}
                            type="button"
                            disabled={submitting}
                            onClick={() => handleEnterWorkspace(selectedModuleObj.code, false, sc.href)}
                            className="group flex min-h-10 items-center gap-2.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-left transition-colors hover:border-border-active hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            <span className="mc-jump-ico inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md">
                              <Ico className="h-4 w-4" aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-foreground">{sc.label}</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted opacity-60 transition-opacity group-hover:opacity-100" aria-hidden />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Phone: the open button stays under the thumb */}
            {selectedLook && (
              <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden">
                <AppButton
                  type="button"
                  variant="primary"
                  size="lg"
                  onClick={() => handleEnterWorkspace()}
                  disabled={submitting || !selectedModuleCode}
                  isLoading={submitting}
                  rightIcon={submitting ? undefined : <ArrowRight className="h-4 w-4" />}
                  className="w-full"
                >
                  {submitting ? "Opening…" : launchLabel}
                </AppButton>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="mc-foot hidden w-full border-t border-border py-3 text-center text-[12px] text-muted lg:block">© {new Date().getFullYear()} Chandak Group</footer>
    </div>
  );
}
