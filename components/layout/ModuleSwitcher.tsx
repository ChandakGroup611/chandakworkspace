"use client";

/**
 * ModuleSwitcher v2
 * - Radix Popover: keyboard + touch accessible, and portalled, so the menu is no longer
 *   clipped by the sidebar (v1 used absolute positioning inside an overflow container).
 * - Module rows are real buttons (v1: clickable <div>s with a <button> nested inside).
 * - With only one module the control is a plain label; v1 rendered a *disabled* button
 *   at 50% opacity, so the current module always looked greyed out.
 * - Module list is fetched once per session, not on every route change.
 * - Active-module icon uses --btn-primary-text (v1 forced white, unreadable on the
 *   yellow / cyan / emerald primaries of the old themes).
 * - Mobile drawer (onCloseMobile given): the list expands inline inside the drawer instead of a
 *   portalled popover. A popover portalled outside a modal Radix Dialog sits behind the dialog's
 *   "pointer-events: none" body lock, so taps on a module fell through and nothing switched.
 *   Rows are 44px tall for touch.
 */
import React, { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import {
  CalendarClock, FolderKanban, Car, Compass, Layers, LineChart, Video, Wallet, ShieldCheck, MessageSquare, ChevronsUpDown, Check, Star, Loader2, ExternalLink, Landmark, ClipboardList } from "lucide-react";
import type { UserModulesResult } from "@/lib/actions/module-switcher";
import { cn } from "@/lib/utils";
import { moduleLook } from "@/lib/module-look";
import { isModuleDisabled } from "@/lib/module-gate";

const ICONS: Record<string, React.ElementType> = {
  TASK_WORKFLOW: FolderKanban,
  VEHICLE_DESK: Car,
  DESIGN_TRACKING: Compass,
  DASHBOARDS: LineChart,
  CHANDAK_MEET: Video,
  ORG_BUDGET: Wallet,
  AUDIT_LENS: ShieldCheck,
  AMC: CalendarClock,
  CHANDAK_MESSENGER: MessageSquare,
  LIAISON: Landmark,
  HOD_MEET: ClipboardList,
};
const FALLBACK_NAMES: Record<string, string> = {
  TASK_WORKFLOW: "Task & Workspace Management",
  VEHICLE_DESK: "Vehicle Management Desk",
  DESIGN_TRACKING: "Design & Drawing Tracking",
  DASHBOARDS: "Executive Dashboards",
  CHANDAK_MEET: "Chandak Meet",
  ORG_BUDGET: "Organization Budget",
  AUDIT_LENS: "Chandak Audit Lens",
  AMC: "AMC & Subscriptions",
  CHANDAK_MESSENGER: "Chandak Messenger",
  LIAISON: "Liaison Tracker",
  HOD_MEET: "Leadership Action Meeting",
};
const FALLBACK_ROUTES: Record<string, string> = {
  TASK_WORKFLOW: "/",
  VEHICLE_DESK: "/vehicle",
  DESIGN_TRACKING: "/design/cockpit",
  DASHBOARDS: "/dashboards",
  CHANDAK_MEET: "/meet",
  ORG_BUDGET: "/budget",
  AUDIT_LENS: "/audit",
  AMC: "/amc",
  CHANDAK_MESSENGER: "/messenger",
  LIAISON: "/liaison",
  HOD_MEET: "/leadership-action-meeting",
};
const CORE = new Set(Object.keys(ICONS));

let modulesCache: Promise<UserModulesResult | null> | null = null;
let resolvedModulesCache: UserModulesResult | null = null;
function invalidateModulesCache() {
  modulesCache = null;
  resolvedModulesCache = null;
}
function loadModules(force = false) {
  if (force || !modulesCache) {
    modulesCache = fetch("/api/modules", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res) {
          resolvedModulesCache = { ...res, modules: (res.modules || []).filter((m: any) => CORE.has(m.code) && !isModuleDisabled(m.code)) };
        }
        return resolvedModulesCache;
      })
      .catch(() => null);
  }
  return modulesCache;
}

function isSharedRoute(pathname: string) {
  return (
    pathname.startsWith("/settings") ||
    pathname === "/profile" ||
    pathname.startsWith("/notifications") ||
    pathname.startsWith("/change-password")
  );
}

function moduleFromPath(pathname: string, allowCookie = true) {
  if (pathname.startsWith("/vehicle")) return "VEHICLE_DESK";
  if (pathname.startsWith("/design")) return "DESIGN_TRACKING";
  if (pathname.startsWith("/dashboards")) return "DASHBOARDS";
  if (pathname.startsWith("/meet")) return "CHANDAK_MEET";
  if (pathname.startsWith("/budget")) return "ORG_BUDGET";
  if (pathname.startsWith("/audit")) return "AUDIT_LENS";
  if (pathname.startsWith("/amc")) return "AMC";
  if (pathname.startsWith("/liaison")) return "LIAISON";
  if (pathname.startsWith("/leadership-action-meeting")) return "HOD_MEET";
  if (pathname.startsWith("/messenger")) return "CHANDAK_MESSENGER";
  if (isSharedRoute(pathname)) {
    if (allowCookie && typeof document !== "undefined") {
      const m = document.cookie.match(/(?:^|; )active_module=([^;]*)/);
      if (m && m[1]) return decodeURIComponent(m[1]);
    }
  }
  return "TASK_WORKFLOW";
}

const SHORT_NAMES: Record<string, string> = {
  TASK_WORKFLOW: "Workspace",
  VEHICLE_DESK: "Fleet",
  DESIGN_TRACKING: "Design",
  DASHBOARDS: "Dashboards",
  CHANDAK_MEET: "Meet",
  ORG_BUDGET: "Budget",
  AUDIT_LENS: "Audit",
  AMC: "AMC",
  CHANDAK_MESSENGER: "Messenger",
  LIAISON: "Liaison",
  HOD_MEET: "Action Meeting",
};

export default function ModuleSwitcher({ isCompact = false, onCloseMobile, className = "", variant = "menu" }: { isCompact?: boolean; onCloseMobile?: () => void; className?: string; /** "tiles": app-style grid on the phone More page (1 Dec 2026) */ variant?: "menu" | "tiles" }) {
  const pathname = usePathname() || "/";
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const activeCode = moduleFromPath(pathname, mounted);
  const [data, setData] = useState<UserModulesResult | null>(() => (mounted ? resolvedModulesCache : null));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = (force = false) => {
      if (force) invalidateModulesCache();
      loadModules(force).then((res) => {
        if (alive && res) setData(res);
      });
    };
    refresh(false);

    const onModulesSync = () => refresh(true);
    window.addEventListener("chandak:modules-sync", onModulesSync);
    window.addEventListener("chandak:rbac-updated", onModulesSync);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel("chandak_rbac_sync");
        bc.onmessage = () => refresh(true);
      }
    } catch { /* ignore */ }

    return () => {
      alive = false;
      window.removeEventListener("chandak:modules-sync", onModulesSync);
      window.removeEventListener("chandak:rbac-updated", onModulesSync);
      if (bc) bc.close();
    };
  }, []);

  // keep the cookie in sync when the user crosses module boundaries (do not overwrite on shared preference routes)
  useEffect(() => {
    if (isSharedRoute(pathname)) {
      return;
    }
    const m = document.cookie.match(/(?:^|; )active_module=([^;]*)/);
    if ((m ? decodeURIComponent(m[1]) : null) !== activeCode) {
      document.cookie = `active_module=${activeCode}; path=/; max-age=2592000; SameSite=Lax`;
    }
  }, [activeCode, pathname]);

  const modules = data?.modules ?? [];
  const active = useMemo(
    () => modules.find((m) => m.code === activeCode) ?? { code: activeCode, name: FALLBACK_NAMES[activeCode] ?? "Workspace" },
    [modules, activeCode]
  );
  const ActiveIcon = ICONS[active.code] ?? Layers;
  const canSwitch = modules.length > 1;

  const selectModule = async (code: string) => {
    if (code === activeCode) return setOpen(false);
    setBusy(code);
    try {
      const res = await fetch("/api/modules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ moduleCode: code, setAsDefault: false }) });
      const json = await res.json();
      if (json.success) {
        onCloseMobile?.();
        const dest = (json.redirectUrl && (code === "TASK_WORKFLOW" || json.redirectUrl !== "/"))
          ? json.redirectUrl
          : (FALLBACK_ROUTES[code] || "/");
        window.location.href = dest;
        return;
      }
    } catch (e) {
      console.error("[ModuleSwitcher] switch failed", e);
    }
    setBusy(null);
  };

  const setDefault = async (code: string) => {
    setBusy(`default:${code}`);
    try {
      const res = await fetch("/api/modules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ moduleCode: code, setAsDefault: true }) });
      const json = await res.json();
      if (json.success && data) {
        const nextData = { ...data, modules: data.modules.map((m) => ({ ...m, is_default: m.code === code })), defaultModule: data.modules.find((m) => m.code === code) || null, hasExplicitDefault: true };
        setData(nextData);
        resolvedModulesCache = nextData;
        modulesCache = null;
      }
    } catch (e) {
      console.error("[ModuleSwitcher] set default failed", e);
    } finally {
      setBusy(null);
    }
  };

  const iconTile = (Icon: React.ElementType, on: boolean) => (
    <span className={cn("inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md", on ? "bg-primary text-primary-foreground" : "bg-sidebar-hover text-sidebar-muted")}>
      <Icon className="h-4 w-4" aria-hidden />
    </span>
  );

  const trigger: React.ReactElement<React.ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>> = isCompact ? (
    <button
      type="button"
      disabled={!canSwitch}
      aria-label={`Current module: ${active.name}${canSwitch ? ". Switch module" : ""}`}
      title={active.name}
      className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-sidebar-active text-sidebar-active-foreground enabled:hover:brightness-95 disabled:cursor-default"
    >
      <ActiveIcon className="h-4 w-4" aria-hidden />
    </button>
  ) : (
    <button
      type="button"
      disabled={!canSwitch}
      aria-label={canSwitch ? `Current module: ${active.name}. Switch module` : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg border border-sidebar-border px-2 py-1.5 text-left transition-colors disabled:cursor-default",
        canSwitch && "hover:bg-sidebar-hover"
      )}
    >
      {iconTile(ActiveIcon, true)}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[11px] leading-4 text-sidebar-muted">Module</span>
        <span className="truncate text-[13px] font-semibold leading-5 text-sidebar-foreground">{active.name}</span>
      </span>
      {canSwitch && <ChevronsUpDown className="h-4 w-4 shrink-0 text-sidebar-muted" aria-hidden />}
    </button>
  );

  if (variant === "tiles") {
    const shown = modules.length ? modules : [active];
    return (
      <div className={className}>
        <ul className="grid grid-cols-4 gap-2.5">
          {shown.map((m) => {
            const Icon = ICONS[m.code] ?? Layers;
            const current = m.code === activeCode;
            return (
              <li key={m.code}>
                <button
                  type="button"
                  onClick={() => selectModule(m.code)}
                  aria-current={current ? "true" : undefined}
                  aria-label={current ? `${m.name} (current module)` : `Switch to ${m.name}`}
                  className="flex w-full flex-col items-center gap-1.5 rounded-2xl text-center"
                >
                  <span className={cn(
                    "flex h-[58px] w-full items-center justify-center rounded-2xl",
                    current ? "app-hero text-white" : "border border-border bg-surface text-[var(--mc)] dark:text-[var(--mc-glow)] shadow-[var(--elevation-sm)]"
                  )} style={current ? undefined : ({ "--mc": moduleLook(m.code).ink, "--mc-glow": moduleLook(m.code).glow } as React.CSSProperties)}>
                    {busy === m.code ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Icon className="h-[22px] w-[22px]" aria-hidden />}
                  </span>
                  <span className={cn("w-full truncate text-[11.5px]", current ? "font-bold text-foreground" : "font-medium text-subtle")}>{SHORT_NAMES[m.code] ?? m.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <a href="/select-module?choose=1" onClick={() => onCloseMobile?.()} className="mt-2 inline-flex min-h-10 items-center gap-1.5 px-1 text-[12.5px] font-medium text-accent-soft-text hover:underline">
          Manage modules and the one that opens after login <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      </div>
    );
  }

  const inline = !!onCloseMobile && !isCompact;
  const list = (
      <ul className="space-y-0.5">
        {modules.map((m) => {
          const Icon = ICONS[m.code] ?? Layers;
          const current = m.code === activeCode;
          return (
            <li key={m.code} className={cn("flex items-center gap-1 rounded-md pr-1", current ? "bg-accent-soft" : "hover:bg-surface-hover")}>
              <button
                type="button"
                onClick={() => selectModule(m.code)}
                aria-current={current ? "true" : undefined}
                className={cn("flex min-w-0 flex-1 items-center gap-2.5 px-2 text-left", inline ? "min-h-11 py-2" : "py-2")}
              >
                <span
                  className={cn("inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md", current ? "bg-primary text-primary-foreground" : "text-[var(--mc)] dark:text-[var(--mc-glow)]")}
                  style={current ? undefined : ({ "--mc": moduleLook(m.code).ink, "--mc-glow": moduleLook(m.code).glow, background: `color-mix(in srgb, ${moduleLook(m.code).glow} 16%, transparent)` } as React.CSSProperties)}
                >
                  {busy === m.code ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[13px]", current ? "font-semibold text-accent-soft-text" : "font-medium")}>{m.name}</span>
                  {m.is_default && <span className="block text-[11px] text-muted">Opens after login</span>}
                </span>
                {current && <Check className="h-4 w-4 shrink-0 text-accent-soft-text" aria-hidden />}
              </button>
              <button
                type="button"
                onClick={() => setDefault(m.code)}
                disabled={!!m.is_default || busy === `default:${m.code}`}
                aria-label={m.is_default ? `${m.name} is your default module` : `Make ${m.name} my default module`}
                title={m.is_default ? "Default after login" : "Set as default after login"}
                className={cn("inline-flex shrink-0 items-center justify-center rounded text-muted hover:bg-sunken hover:text-foreground disabled:cursor-default", inline ? "h-10 w-10" : "h-7 w-7")}
              >
                <Star className={cn("h-3.5 w-3.5", m.is_default && "fill-warning text-warning")} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
  );
  const manage = (
    <div className="mt-1 border-t border-border pt-1">
      <a href="/select-module?choose=1" onClick={() => onCloseMobile?.()} className={cn("flex items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium text-accent-soft-text hover:bg-surface-hover", inline ? "min-h-11" : "py-1.5")}>
        Manage modules <ExternalLink className="h-3 w-3" aria-hidden />
      </a>
    </div>
  );

  if (inline) {
    return (
      <div>
        {React.cloneElement(trigger, {
          onClick: () => canSwitch && setOpen((o) => !o),
          "aria-expanded": canSwitch ? open : undefined,
          "aria-controls": "mobile-module-list",
        })}
        {open && canSwitch && (
          <div id="mobile-module-list" className="mt-2 rounded-[10px] border border-border bg-elevated p-1.5 text-foreground animate-in fade-in-0">
            <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
              <span className="theme-label">Switch module</span>
              <span className="text-[11px] text-muted tabular">{modules.length} available</span>
            </div>
            {list}
            {manage}
          </div>
        )}
      </div>
    );
  }

  return (
    <Popover.Root open={open && canSwitch} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={isCompact ? "right" : "bottom"}
          align="start"
          sideOffset={8}
          className={cn("z-[var(--z-popover)] w-72 rounded-[10px] border border-border bg-elevated p-1.5 text-foreground shadow-lg outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0", className)}
        >
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
            <span className="theme-label">Switch module</span>
            <span className="text-[11px] text-muted tabular">{modules.length} available</span>
          </div>
          {list}
          {manage}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
