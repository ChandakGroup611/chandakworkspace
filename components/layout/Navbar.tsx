"use client";

/**
 * Navbar v2 — fixes
 * - Quick actions come from one array, so arrow keys reach all of them (v1 counted 2 of 3,
 *   so "Fleet & Logistics Desk" was unreachable by keyboard). The W/T/V key hints were
 *   removed because no shortcut was wired to them.
 * - "Create New Workspace" and "Create New Task" went to the same page.
 * - Sun/moon toggles between the user's last light and last dark theme instead of always
 *   jumping to light-neumorphic / dark-neumorphic and losing their chosen theme.
 * - Solid header surface (v1: 80% transparent background with blur disabled, so content
 *   scrolled visibly underneath).
 * - Profile menu is a real button + popover (keyboard, Esc, aria-expanded); icon buttons
 *   have labels; role shown as a readable chip ("Super Admin", not "(SUPER_ADMIN)").
 * - Menu icon for the mobile hamburger (was the Layers icon).
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { hasInAppHistory } from "@/components/navigation/InAppHistory";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { Search, Moon, Sun, LogOut, User, Settings, Terminal, FileText, CheckSquare, Car, Menu, FolderPlus, Loader2, Sparkles, Video, ChevronLeft, ShieldCheck, Compass, Landmark, ClipboardList, BarChart3 } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import { globalSearch } from "@/lib/actions/search";
import type { SearchResult } from "@/lib/repositories/search";
import { moduleOfPath } from "@/lib/module-gate";
import { useTheme } from "@/components/theme/ThemeProvider";
import { ThemeMenu } from "@/components/theme/ThemeMenu";
import { useProfile, usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/utils";
import RealtimeNotificationsDrawer from "./RealtimeNotificationsDrawer";
import { ChandakMessengerTrigger } from "@/components/messenger/ChandakMessengerTrigger";
import { CopilotDrawer } from "@/components/copilot/CopilotDrawer";
import { ChandakMitraIcon } from "@/components/copilot/ChandakMitraIcon";
import { GlobalVoiceAssistant } from "@/components/voice/GlobalVoiceAssistant";
import { clearDesignBrowserCache } from "@/lib/design-cache";

type QuickAction = { id: string; label: string; href: string; icon: React.ElementType };

const MODULE_SEARCH_META: Record<string, { label: string; placeholder: string; quickActions: QuickAction[] }> = {
  TASK_WORKFLOW: {
    label: "Workspace Tasks",
    placeholder: "Search workspaces, tasks, tickets, requirements…",
    quickActions: [
      { id: "ws", label: "Workspaces hierarchy", href: "/workspaces", icon: FolderPlus },
      { id: "task", label: "Workspace tasks", href: "/workspaces/tasks", icon: CheckSquare },
      { id: "tickets", label: "Tickets helpdesk", href: "/tickets", icon: FileText },
      { id: "reqs", label: "Requirements", href: "/requirements", icon: ClipboardList },
    ],
  },
  AMC: {
    label: "AMC & Subscriptions",
    placeholder: "Search AMC contracts, subscriptions, PO numbers, vendors…",
    quickActions: [
      { id: "amc-home", label: "AMC overview", href: "/amc", icon: ShieldCheck },
      { id: "amc-reg", label: "AMC register", href: "/amc/register", icon: FileText },
      { id: "amc-con", label: "AMC contracts", href: "/amc/contracts", icon: ClipboardList },
      { id: "amc-sub", label: "Software subscriptions", href: "/amc/subscriptions", icon: CheckSquare },
    ],
  },
  LIAISON: {
    label: "Liaison Tracker",
    placeholder: "Search Liaison projects, milestones, daily logs…",
    quickActions: [
      { id: "lia-home", label: "Liaison overview", href: "/liaison", icon: Compass },
      { id: "lia-mil", label: "Milestones & cases", href: "/liaison/milestones", icon: FolderPlus },
      { id: "lia-dt", label: "Daily tracker", href: "/liaison/daily-tracker", icon: ClipboardList },
    ],
  },
  HOD_MEET: {
    label: "Leadership Action Meeting",
    placeholder: "Search LAM projects, tasks…",
    quickActions: [
      { id: "lam-home", label: "LAM overview", href: "/leadership-action-meeting", icon: Compass },
      { id: "lam-tasks", label: "Tasks", href: "/leadership-action-meeting/tasks", icon: CheckSquare },
      { id: "lam-proj", label: "Projects", href: "/leadership-action-meeting/projects", icon: FolderPlus },
      { id: "lam-ms", label: "Milestones", href: "/leadership-action-meeting/milestones", icon: ClipboardList },
    ],
  },
  VEHICLE_DESK: {
    label: "Vehicle Desk",
    placeholder: "Search vehicles, registration numbers, drivers, trips…",
    quickActions: [
      { id: "veh-home", label: "Fleet & logistics desk", href: "/vehicle", icon: Car },
      { id: "veh-reg", label: "Vehicle register", href: "/vehicle/register", icon: FileText },
      { id: "veh-trp", label: "Trips & bookings", href: "/vehicle/trips", icon: CheckSquare },
      { id: "veh-drv", label: "Drivers directory", href: "/vehicle/drivers", icon: User },
    ],
  },
  DESIGN_TRACKING: {
    label: "Design Tracking",
    placeholder: "Search projects, drawings, tracker, RFIs, transmittals…",
    quickActions: [
      { id: "des-home", label: "Design cockpit", href: "/design/cockpit", icon: Compass },
      { id: "des-mat", label: "Design matrix", href: "/design/matrix", icon: ClipboardList },
      { id: "des-drw", label: "Drawings & DMS", href: "/design/drawings", icon: FileText },
      { id: "des-trk", label: "Coordination tracker", href: "/design/tracker", icon: CheckSquare },
    ],
  },
  CHANDAK_MEET: {
    label: "Chandak Meet",
    placeholder: "Search meetings, agenda points, action tasks, tracker…",
    quickActions: [
      { id: "meet-home", label: "Chandak Meet home", href: "/meet", icon: Video },
      { id: "meet-all", label: "Meetings", href: "/meet/meetings", icon: FolderPlus },
      { id: "meet-pts", label: "Discussion points", href: "/meet/points", icon: FileText },
      { id: "meet-trk", label: "Action tracker", href: "/meet/tracker", icon: CheckSquare },
    ],
  },
  ORG_BUDGET: {
    label: "Organization Budget",
    placeholder: "Search budget projects, bills, cost heads…",
    quickActions: [
      { id: "bdg-home", label: "Budget overview", href: "/budget", icon: Landmark },
      { id: "bdg-list", label: "Budget projects", href: "/budget/list", icon: FolderPlus },
      { id: "bdg-app", label: "Budget approvals", href: "/budget/approvals", icon: CheckSquare },
      { id: "bdg-mst", label: "Budget masters", href: "/budget/masters", icon: Settings },
    ],
  },
  AUDIT_LENS: {
    label: "Audit Lens",
    placeholder: "Search engagements, audit findings, CAPA, controls…",
    quickActions: [
      { id: "aud-home", label: "Audit command center", href: "/audit", icon: ShieldCheck },
      { id: "aud-eng", label: "Engagements", href: "/audit/engagements", icon: FolderPlus },
      { id: "aud-fnd", label: "Findings", href: "/audit/findings", icon: FileText },
      { id: "aud-cap", label: "CAPA actions", href: "/audit/capa", icon: CheckSquare },
    ],
  },
  DASHBOARDS: {
    label: "Dashboards",
    placeholder: "Search analytics & BI dashboards…",
    quickActions: [
      { id: "dsh-home", label: "All dashboards", href: "/dashboards", icon: BarChart3 },
    ],
  },
};

const RESULT_ICON: Record<string, React.ElementType> = {
  TASK: CheckSquare,
  TICKET: FileText,
  REQUIREMENT: ClipboardList,
  WORKSPACE: FolderPlus,
  VEHICLE: Car,
  DRIVER: User,
  TRIP: Car,
  AMC: ShieldCheck,
  LIAISON_PROJECT: FolderPlus,
  LIAISON_CASE: Compass,
  LIAISON_TASK: CheckSquare,
  LIAISON_DAILY: ClipboardList,
  DESIGN_PROJECT: FolderPlus,
  DESIGN_DRAWING: FileText,
  DESIGN_TRACKER: CheckSquare,
  DESIGN_RFI: FileText,
  DESIGN_TRANSMITTAL: FileText,
  MEETING: Video,
  MEET_POINT: FileText,
  MEET_TASK: CheckSquare,
  MEET_DECISION: ShieldCheck,
  MEET_TRACKER: ClipboardList,
  BUDGET: Landmark,
  BUDGET_BILL: FileText,
  AUDIT_PLAN: ShieldCheck,
  AUDIT_FINDING: FileText,
  AUDIT_CAPA: CheckSquare,
  AUDIT_CONTROL: ShieldCheck,
  AUDIT_PROJECT: FolderPlus,
  DASHBOARD: BarChart3,
  PAGE: Terminal,
};

const humanRole = (code?: string | null) =>
  (code || "User").replace(/^ROLE_/, "").toLowerCase().split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

const initials = (name?: string | null) =>
  (name || "User").trim().split(/\s+/).slice(0, 2).map((n) => n[0]?.toUpperCase() ?? "").join("");

export default function Navbar({ onOpenMobileMenu }: { onOpenMobileMenu?: () => void }) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const segs = pathname.split("/");
  // a task, ticket or requirement page: phones show a back arrow beside the logo (1 Dec 2026)
  const onRecord = segs.length === 3 && ((segs[1] === "tasks") || (segs[1] === "tickets" && !["reports", "dashboard", "automations"].includes(segs[2])) || (segs[1] === "requirements" && !["reports", "approvals", "grooming"].includes(segs[2])));
  const supabase = useMemo(() => createClient(), []);
  const { isLight, toggleMode } = useTheme();
  const { data: profile } = useProfile();
  const { roleCode } = usePermissions();

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loggingOut, setLoggingOut] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [avatarRetry, setAvatarRetry] = useState(0);
  const [cookieModule, setCookieModule] = useState<string>("TASK_WORKFLOW");

  useEffect(() => {
    if (typeof document === "undefined") return;
    const m = document.cookie.match(/(?:^|;\s*)active_module=([^;]+)/);
    if (m?.[1]) setCookieModule(decodeURIComponent(m[1]).toUpperCase());
  }, [pathname]);

  const activeModule = useMemo(() => {
    const pathMod = moduleOfPath(pathname);
    if (pathMod && MODULE_SEARCH_META[pathMod]) return pathMod;
    if (cookieModule && MODULE_SEARCH_META[cookieModule]) return cookieModule;
    return "TASK_WORKFLOW";
  }, [pathname, cookieModule]);

  const searchMeta = MODULE_SEARCH_META[activeModule] || MODULE_SEARCH_META.TASK_WORKFLOW;
  useEffect(() => {
    setAvatarError(false);
    setAvatarRetry(0);
  }, [profile?.profile_photo]);
  useEffect(() => {
    if (!avatarError || !profile?.profile_photo || avatarRetry >= 1) return;
    const t = window.setTimeout(() => {
      setAvatarError(false);
      setAvatarRetry((c) => c + 1);
    }, 2500);
    return () => window.clearTimeout(t);
  }, [avatarError, profile?.profile_photo, avatarRetry]);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // ⌘K / Ctrl+K focuses search, Ctrl+/ toggles Copilot
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        inputRef.current?.focus();
      } else if ((e.metaKey || e.ctrlKey) && e.key === "/") {
        e.preventDefault();
        setCopilotOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // close on outside click
  useEffect(() => {
    if (!searchOpen) return;
    const onDown = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setSearchOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [searchOpen]);

  // debounced search (module-aware)
  useEffect(() => {
    setActiveIndex(-1);
    const trimmed = query.trim();
    if (trimmed.length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const id = setTimeout(async () => {
      try { setResults(await globalSearch(trimmed, activeModule)); }
      catch (err) { console.error("Search failed:", err); setResults([]); }
      finally { setSearching(false); }
    }, 250);
    return () => clearTimeout(id);
  }, [query, activeModule]);

  const trimmedQuery = query.trim();
  const items: { key: string; href: string; label: string; icon: React.ElementType; hint?: string }[] = trimmedQuery.length >= 2
    ? results.map((r) => ({
        key: `${r.type}-${r.id}`,
        href: r.url,
        label: `${r.code ? r.code + " · " : ""}${r.title}`,
        icon: RESULT_ICON[r.type] ?? Terminal,
        hint: r.status || (r.type === "PAGE" ? "Page" : undefined),
      }))
    : trimmedQuery.length === 0
    ? searchMeta.quickActions.map((a) => ({ key: a.id, href: a.href, label: a.label, icon: a.icon }))
    : [];

  const go = (href: string) => { setSearchOpen(false); setQuery(""); inputRef.current?.blur(); router.push(href); };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { setSearchOpen(false); inputRef.current?.blur(); return; }
    if (!items.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex((i) => (i + 1) % items.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1)); }
    else if (e.key === "Enter" && activeIndex >= 0) { e.preventDefault(); go(items[activeIndex].href); }
  };

  const signOut = async () => {
    setLoggingOut(true);
    document.cookie = "active_module=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    try { clearDesignBrowserCache(); await supabase.auth.signOut(); } catch (e) { console.error(e); }
    window.location.href = "/login";
  };

  const iconBtn = "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground";

  return (
    <header className="app-topbar sticky top-0 z-[var(--z-header)] flex h-14 w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-3 sm:px-4 md:px-6 transition-all duration-200">
      <div ref={boxRef} className="relative flex w-full max-w-md sm:max-w-lg md:max-w-xl lg:max-w-2xl flex-1 items-center gap-2 transition-[max-width,width] duration-200">
        {/* Phones (1 Dec 2026): the menu is "More" in the bottom bar; the bar shows the logo and a
            search button that opens search across the full width, so nothing is squeezed. */}
        <button type="button" onClick={() => onOpenMobileMenu?.()} aria-label="Open menu" className={cn(iconBtn, "hidden sm:inline-flex md:hidden")}>
          <Menu className="h-5 w-5" aria-hidden />
        </button>
        {onRecord && (
          <button
            type="button"
            onClick={() => (hasInAppHistory() ? router.back() : router.push(segs[1] === "tasks" ? "/workspaces/tasks" : `/${segs[1]}`))}
            aria-label="Back"
            className="-ml-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-accent-soft-text hover:bg-surface-hover sm:hidden"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </button>
        )}
        <Link href="/" prefetch={false} aria-label="Chandak Workspace home" className="flex h-9 items-center sm:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/Chandak_Group_Official_Logo.png" alt="Chandak Group" className={cn("h-7 w-auto max-w-[118px] object-contain", !isLight && "brightness-0 invert")} />
        </Link>
        <button
          type="button"
          onClick={() => { setSearchOpen(true); setTimeout(() => inputRef.current?.focus(), 0); }}
          aria-label="Search"
          className={cn(iconBtn, "ml-auto sm:hidden", searchOpen && "invisible")}
        >
          <Search className="h-5 w-5" aria-hidden />
        </button>

        <div className={cn(
          "relative w-full",
          searchOpen
            ? "max-sm:fixed max-sm:inset-x-0 max-sm:top-0 max-sm:z-[var(--z-popover)] max-sm:flex max-sm:h-14 max-sm:items-center max-sm:gap-2 max-sm:bg-surface max-sm:px-3 max-sm:pt-[env(safe-area-inset-top)] max-sm:shadow-md"
            : "max-sm:hidden"
        )}>
          <div className="relative w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={searchOpen}
            aria-controls="global-search-list"
            aria-activedescendant={activeIndex >= 0 ? `gs-${items[activeIndex]?.key}` : undefined}
            aria-label="Search or jump to"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={onSearchKey}
            placeholder={searchMeta.placeholder}
            enterKeyHint="search"
            className="h-9 w-full rounded-md border border-border bg-sunken pl-9 pr-14 text-[13.5px] transition-all duration-200 focus:bg-surface focus:border-theme-btn-primary focus:ring-1 focus:ring-theme-btn-primary/20 focus:outline-none"
          />
          <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-surface px-1.5 font-sans text-[11px] text-muted sm:block">Ctrl K</kbd>
          </div>
          <button type="button" onClick={() => { setSearchOpen(false); setQuery(""); inputRef.current?.blur(); }} className="shrink-0 px-1 text-[14px] font-medium text-accent-soft-text sm:hidden">
            Cancel
          </button>
        </div>

        {searchOpen && (
          <div className="fixed inset-x-3 top-[60px] z-[var(--z-popover)] overflow-hidden rounded-[10px] border border-border bg-elevated shadow-lg sm:absolute sm:inset-x-auto sm:left-0 sm:top-[calc(100%+6px)] sm:w-full sm:max-w-md md:sm:max-w-xl lg:sm:max-w-2xl">
            <div className="flex items-center justify-between px-3 pb-1 pt-2.5">
              <span className="theme-label">
                {trimmedQuery.length >= 2
                  ? `${searchMeta.label} results`
                  : trimmedQuery.length === 1
                  ? `Search ${searchMeta.label}`
                  : `${searchMeta.label} quick actions`}
              </span>
              {searching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted" aria-label="Searching" />}
            </div>
            <ul id="global-search-list" role="listbox" className="max-h-[60vh] overflow-y-auto p-1.5">
              {items.map((it, i) => {
                const Icon = it.icon;
                return (
                  <li key={it.key} id={`gs-${it.key}`} role="option" aria-selected={i === activeIndex}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => go(it.href)}
                      className={cn("flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-[13.5px]", i === activeIndex ? "bg-surface-hover" : "hover:bg-surface-hover")}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-accent-soft-text" aria-hidden />
                      <span className="flex-1 truncate text-foreground">{it.label}</span>
                      {it.hint && <kbd className="rounded border border-border px-1.5 text-[11px] text-muted">{it.hint}</kbd>}
                    </button>
                  </li>
                );
              })}
              {trimmedQuery.length === 1 && (
                <li className="px-3 py-5 text-center text-[13px] text-muted">Type at least 2 characters to search {searchMeta.label}.</li>
              )}
              {trimmedQuery.length >= 2 && !searching && items.length === 0 && (
                <li className="px-3 py-6 text-center text-[13px] text-muted">No {searchMeta.label} matches for “{trimmedQuery}”.</li>
              )}
            </ul>
          </div>
        )}
      </div>

      {/* phones: theme toggle, palette and design gallery move into the account menu so the bar fits */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        <button type="button" onClick={toggleMode} aria-label={isLight ? "Switch to dark theme" : "Switch to light theme"} className={cn(iconBtn, "hidden sm:inline-flex")}>
          {isLight ? <Moon className="h-4 w-4" aria-hidden /> : <Sun className="h-4 w-4" aria-hidden />}
        </button>
        <div className="hidden sm:contents"><ThemeMenu /></div>
        <Link href="/settings" prefetch={false} aria-label="Design gallery" title="Design gallery" className={cn(iconBtn, "hidden sm:inline-flex")}>
          <Settings className="h-4 w-4" aria-hidden />
        </Link>
        <RealtimeNotificationsDrawer />
        <ChandakMessengerTrigger />
        <GlobalVoiceAssistant />
        <button
          type="button"
          onClick={() => setCopilotOpen(true)}
          aria-label="Open Chandak Mitra"
          title="Chandak Mitra (Ctrl+/)"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-surface-hover group transition-colors"
        >
          <ChandakMitraIcon className="h-6 w-6 transition-transform shrink-0" animated />
        </button>

        <div className="mx-2 hidden h-6 w-px bg-border lg:block" aria-hidden />

        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" aria-label="Account menu" className="flex shrink-0 items-center gap-2.5 rounded-md py-1 pl-1 pr-1 hover:bg-surface-hover lg:pr-2">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-soft text-[12px] font-semibold text-accent-soft-text">
                {profile?.profile_photo && !avatarError ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={avatarRetry > 0 && profile.profile_photo ? `${profile.profile_photo}${profile.profile_photo.includes("?") ? "&" : "?"}r=${avatarRetry}` : profile.profile_photo}
                    alt=""
                    onError={() => setAvatarError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : initials(profile?.full_name)}
              </span>
              <span className="hidden min-w-0 flex-col text-left leading-tight lg:flex">
                <span className="max-w-[160px] truncate text-[13px] font-medium text-foreground">{profile?.full_name || "User"}</span>
                <span className="text-[11.5px] text-muted">{humanRole(roleCode)}</span>
              </span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="end" sideOffset={6} className="z-[var(--z-popover)] w-60 rounded-[10px] border border-border bg-elevated p-1.5 text-foreground shadow-lg outline-none">
              <div className="border-b border-border px-2.5 pb-2 pt-1.5">
                <div className="truncate text-[13px] font-semibold">{profile?.full_name || "User"}</div>
                <div className="truncate text-[12px] text-muted">{profile?.email}</div>
              </div>
              <Link href="/profile" prefetch={false} className="mt-1 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] hover:bg-surface-hover">
                <User className="h-4 w-4 text-muted" aria-hidden /> Profile & preferences
              </Link>
              <button type="button" onClick={toggleMode} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-surface-hover sm:hidden">
                {isLight ? <Moon className="h-4 w-4 text-muted" aria-hidden /> : <Sun className="h-4 w-4 text-muted" aria-hidden />} {isLight ? "Dark mode" : "Light mode"}
              </button>
              <Link href="/settings" prefetch={false} className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] hover:bg-surface-hover sm:hidden">
                <Settings className="h-4 w-4 text-muted" aria-hidden /> Themes & design gallery
              </Link>
              <button
                type="button"
                onClick={signOut}
                disabled={loggingOut}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] text-danger-text hover:bg-danger-soft disabled:opacity-60"
              >
                {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4" aria-hidden />}
                {loggingOut ? "Signing out…" : "Sign out"}
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      <CopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
    </header>
  );
}
