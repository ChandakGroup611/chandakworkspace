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
  Wallet, Landmark } from "lucide-react";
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

  const tower = (code: string, idx: number, on: boolean, w: number, scale: number, grow: number) => {
    const look = moduleLook(code);
    const Icon = getModuleMeta(code).icon;
    const h = Math.round(look.height * scale) + (on ? grow : 0);
    return (
      <div
        className={`m3d-tw${on ? " is-on" : ""}`}
        style={{ "--c": look.glow, "--w": `${w}px`, "--h": `${h}px`, "--d": `${idx * 90}ms` } as React.CSSProperties}
      >
        <div className="m3d-pad" />
        <div className="m3d-fs" />
        <div className="m3d-fe" />
        <div className="m3d-top">
          <span className="m3d-roof">
            <Icon style={{ width: Math.round(w * 0.42), height: Math.round(w * 0.42) }} strokeWidth={2.2} aria-hidden />
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="m3d flex w-full flex-col">
      <div className="m3d-stars" aria-hidden />
      <header className="relative flex w-full items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-8 sm:py-4">
        <div className="flex items-center gap-3">
          <Image
            src="/Chandak_Group_Official_Logo.png"
            alt="Chandak Group"
            width={160}
            height={36}
            className="h-7 w-auto object-contain brightness-0 invert sm:h-8"
            priority
          />
          <span className="hidden h-5 w-px bg-white/20 sm:block" aria-hidden />
          <span className="m3d-muted hidden text-[13.5px] sm:inline">Chandak Workspace</span>
        </div>
        {data?.userFullName && (
          <div className="flex items-center gap-2.5 text-[13.5px]">
            <span className="m3d-soft hidden sm:inline">
              {data.userFullName}
              {data.isAdmin ? " · Admin" : ""}
            </span>
            <span
              className="inline-flex h-8 w-8 items-center justify-center rounded-full m3d-avatar text-[12.5px] font-bold sm:h-9 sm:w-9"
              title={data.userFullName}
              aria-hidden
            >
              {initials || "?"}
            </span>
          </div>
        )}
      </header>

      <main className="relative mx-auto flex w-full max-w-[1320px] flex-1 flex-col px-4 pb-32 pt-4 sm:px-8 lg:pb-6 lg:pt-5">
        <div className="lg:px-4">
          <div className="m3d-muted text-[12.5px] sm:text-[13px]">
            {greeting}
            <span className="hidden sm:inline"> · {todayLine}</span>
          </div>
          <h1 className="m3d-h1 mt-1 text-[24px] font-extrabold tracking-[-0.02em] text-white sm:text-[34px]">
            <span className="sm:hidden">Where to today?</span>
            <span className="hidden sm:inline">Where do you want to work today?</span>
          </h1>
          {!loading && sortedModules.length > 0 && (
            <p className="m3d-sub m3d-muted mt-1 hidden text-[14.5px] sm:block">
              {sortedModules.length} {sortedModules.length === 1 ? "module" : "modules"} on your access · switch any time from the sidebar
            </p>
          )}
        </div>

        {loading ? (
          <div className="flex h-[300px] items-end justify-center gap-6 pb-16" aria-busy="true" aria-label="Loading modules">
            {[110, 150, 90, 170, 120, 140, 100].map((h, i) => (
              <div key={i} className="m3d-ghost" style={{ height: h, animationDelay: `${i * 120}ms` }} />
            ))}
          </div>
        ) : sortedModules.length === 0 ? (
          <div className="m3d-panel mx-auto mt-16 max-w-md p-8 text-center" style={{ "--c": "var(--m3d-accent)" } as React.CSSProperties}>
            <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-full m3d-lock">
              <Lock className="h-5 w-5" aria-hidden />
            </div>
            <h2 className="text-[16px] font-semibold text-white">No modules loaded</h2>
            <p className="m3d-soft mt-1 text-[13.5px]">Try again, or see which modules you have access to.</p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button type="button" onClick={() => loadModules()} className="m3d-chip min-h-10 px-4 text-[13.5px] font-medium">
                Try again
              </button>
              <button
                type="button"
                onClick={() => router.replace("/no-access")}
                className="m3d-cta min-h-10 rounded-xl px-4 text-[13.5px] font-semibold"
                style={{ "--c": "var(--m3d-accent)" } as React.CSSProperties}
              >
                View access status
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Laptop: the skyline */}
            <div
              role="radiogroup"
              aria-label="Modules"
              onKeyDown={onGroupKey}
              className="mt-2 hidden flex-wrap justify-center gap-1.5 lg:flex"
            >
              {sortedModules.map((module, idx) => {
                const look = moduleLook(module.code, module.name);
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
                    className={`m3d-cell${on ? " is-on" : ""}`}
                    style={{ "--c": look.glow } as React.CSSProperties}
                  >
                    <span className="m3d-scene" aria-hidden>
                      <span className="m3d-iso">{tower(module.code, idx, on, 74, 1, 34)}</span>
                    </span>
                    {module.is_default && (
                      <span className="m3d-default absolute left-1/2 top-2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full px-2 text-[12px] font-semibold leading-5">
                        <Star className="h-3 w-3 fill-current" aria-hidden /> Default
                      </span>
                    )}
                    <span className="m3d-name -mt-1.5 text-center text-[14.5px] font-bold leading-snug text-white">{look.name}</span>
                    <span className="m3d-muted mt-0.5 w-full truncate text-center text-[12.5px]">{look.tagline}</span>
                  </button>
                );
              })}
            </div>

            {/* Phone and tablet: mini skyline + one row per module */}
            <div className="lg:hidden">
              <div className="-mt-2 flex justify-center gap-1 overflow-hidden" aria-hidden>
                {sortedModules.map((module, idx) => (
                  <div key={module.id} className="m3d-mini">
                    <div className="m3d-iso">{tower(module.code, idx, selectedModuleCode === module.code, 34, 0.55, 18)}</div>
                  </div>
                ))}
              </div>
              <div role="radiogroup" aria-label="Modules" onKeyDown={onGroupKey} className="mx-auto flex max-w-xl flex-col gap-2">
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
                      onClick={() => setSelectedModuleCode(module.code)}
                      onDoubleClick={() => handleEnterWorkspace(module.code)}
                      className={`m3d-row${on ? " is-on" : ""}`}
                      style={{ "--c": look.glow } as React.CSSProperties}
                    >
                      <span className="m3d-cube">
                        <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[14.5px] font-bold text-white">
                          <span className="truncate">{look.name}</span>
                          {module.is_default && (
                            <span className="inline-flex shrink-0 items-center gap-1 m3d-default rounded-full px-1.5 text-[12px] font-semibold leading-5">
                              <Star className="h-3 w-3 fill-current" aria-hidden /> Default
                            </span>
                          )}
                        </span>
                        <span className="m3d-muted block truncate text-[12.5px]">{look.tagline}</span>
                      </span>
                      <span className="m3d-radio" aria-hidden>
                        {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Details of the chosen module + open */}
            {selectedModuleObj && selectedLook && (
              <div
                className="m3d-panel mx-auto mt-3 w-full max-w-xl p-4 sm:p-5 lg:mx-4 lg:mt-2 lg:w-auto lg:max-w-none lg:px-6 lg:py-4"
                style={{ "--c": selectedLook.glow } as React.CSSProperties}
              >
                <div className="flex items-center gap-4">
                  <span
                    className="hidden h-[52px] w-[52px] shrink-0 items-center justify-center m3d-ink rounded-[14px] sm:inline-flex"
                    style={{ background: selectedLook.glow, boxShadow: `0 8px 24px color-mix(in srgb, ${selectedLook.glow} 60%, transparent)` }}
                  >
                    <SelectedIcon className="h-[26px] w-[26px]" strokeWidth={2.2} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="m3d-muted text-[12.5px]">
                      {selectedLook.tagline}
                      {selectedModuleObj.is_default ? " · your default" : ""}
                    </div>
                    <div className="text-[20px] font-extrabold leading-tight tracking-[-0.02em] text-white sm:text-[22px]">{selectedLook.name}</div>
                    {selectedModuleObj.description && (
                      <p className="m3d-soft mt-0.5 line-clamp-2 text-[13.5px] leading-snug">{selectedModuleObj.description}</p>
                    )}
                  </div>
                  <div className="hidden shrink-0 flex-col items-end gap-1.5 lg:flex">
                    <button
                      type="button"
                      onClick={() => handleEnterWorkspace()}
                      disabled={submitting || !selectedModuleCode}
                      className="m3d-cta inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-bold"
                    >
                      {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                      {submitting ? "Opening…" : launchLabel}
                      {!submitting && <ArrowRight className="h-4 w-4" aria-hidden />}
                    </button>
                    <label className="m3d-soft flex cursor-pointer items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={rememberDefault}
                        onChange={(e) => setRememberDefault(e.target.checked)}
                        className="h-4 w-4 cursor-pointer"
                        style={{ accentColor: selectedLook.glow }}
                      />
                      Open automatically next time
                    </label>
                  </div>
                </div>
                {errorMsg && (
                  <div role="alert" className="mt-3 rounded-lg m3d-error px-3 py-2 text-[13px]">
                    {errorMsg}
                  </div>
                )}
                <div className="m3d-row2 mt-3 flex flex-wrap items-center gap-2.5">
                  {getModuleMeta(selectedModuleObj.code).features.map((f) => (
                    <span key={f} className="m3d-chip m3d-feat hidden sm:inline-block">
                      <Check className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />
                      {f}
                    </span>
                  ))}
                  <label className="m3d-soft flex min-h-10 cursor-pointer items-center gap-2.5 text-[13.5px] lg:hidden">
                    <input
                      type="checkbox"
                      checked={rememberDefault}
                      onChange={(e) => setRememberDefault(e.target.checked)}
                      className="h-[18px] w-[18px] cursor-pointer"
                      style={{ accentColor: selectedLook.glow }}
                    />
                    Open this module automatically next time
                  </label>
                </div>
              </div>
            )}

            {/* Jump straight in: shortcuts into the chosen module (uses the space under the panel) */}
            {selectedModuleObj && selectedLook && (SHORTCUTS[selectedModuleObj.code] || []).length > 0 && (
              <div
                className="m3d-jump m3d-panel mx-auto mt-3 w-full max-w-xl p-4 lg:mx-4 lg:w-auto lg:max-w-none lg:px-6"
                style={{ "--c": selectedLook.glow } as React.CSSProperties}
              >
                <div className="mb-2.5 flex items-baseline justify-between gap-3">
                  <span className="text-[14px] font-bold text-white">Jump straight in</span>
                  <span className="m3d-muted hidden text-[12.5px] sm:inline">Opens {selectedLook.name} at that page</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {SHORTCUTS[selectedModuleObj.code].map((sc) => {
                    const Ico = sc.icon;
                    return (
                      <button
                        key={sc.href}
                        type="button"
                        disabled={submitting}
                        onClick={() => handleEnterWorkspace(selectedModuleObj.code, false, sc.href)}
                        className="m3d-jump-item group"
                      >
                        <span className="m3d-jump-ico">
                          <Ico className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-left text-[13.5px] font-semibold text-white">{sc.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" aria-hidden />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Phone: the open button stays under the thumb */}
            {selectedLook && (
              <div className="m3d-dock lg:hidden">
                <button
                  type="button"
                  onClick={() => handleEnterWorkspace()}
                  disabled={submitting || !selectedModuleCode}
                  className="m3d-cta mx-auto flex h-[50px] w-full max-w-xl items-center justify-center gap-2 rounded-[14px] text-[15px] font-bold"
                  style={{ "--c": selectedLook.glow } as React.CSSProperties}
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {submitting ? "Opening…" : launchLabel}
                  {!submitting && <ArrowRight className="h-4 w-4" aria-hidden />}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="m3d-foot m3d-muted relative hidden w-full py-2.5 text-center text-[12px] lg:block">© {new Date().getFullYear()} Chandak Group</footer>
    </div>
  );
}
