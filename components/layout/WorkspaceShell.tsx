"use client";

/**
 * WorkspaceShell v2
 * - No inline `color: var(--text-primary, #FFFFFF)` (white fallback flashed white text on
 *   light pages before tokens loaded).
 * - Scroll reset runs once per navigation (v1 ran it 3× per route plus 3× per event).
 * - Bottom padding on mobile matches the bottom bar + iOS safe area, so the last table row
 *   is no longer hidden behind it.
 * - Removed unused theme lookups and the unused compact-state listener.
 */
import React, { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  consumeScrollRestoreTarget,
  markReturningBack,
  saveScrollPosition,
} from "@/lib/navigation/list-state";
import Sidebar from "./Sidebar";
import Navbar from "./Navbar";
import GlobalShortcuts from "./GlobalShortcuts";
import MobileBottomNav from "./MobileBottomNav";
import DeploymentVersionBanner from "./DeploymentVersionBanner";
import { ConfirmHost } from "@/components/ui/feedback/confirm";
import { TableCardLabels } from "@/components/ui/TableCardLabels";
import { ScreenFit } from "@/components/ui/ScreenFit";
import { PullToRefresh } from "./PullToRefresh";
import { SystemMessengerNotifier } from "@/components/messenger/SystemMessengerNotifier";
import { cn } from "@/lib/utils";

const AUTH_ROUTES = new Set(["/login", "/register", "/select-module"]);

export default function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const fullUrl = `${pathname}${searchParams?.toString() ? `?${searchParams.toString()}` : ""}`;
  const fullUrlRef = useRef(fullUrl);
  fullUrlRef.current = fullUrl;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  const isAuthRoute = AUTH_ROUTES.has(pathname);
  const segs = pathname.split("/");
  const isRequirementDetails = pathname.startsWith("/requirements/") && segs.length === 3 && !["reports", "approvals", "grooming"].includes(segs[2]);
  const isZeroPadding = isAuthRoute || isRequirementDetails || pathname === "/" || pathname.startsWith("/budget");
  const isDesign = pathname.startsWith("/design");

  useEffect(() => {
    const onPopState = () => markReturningBack("*");
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    const restoreTop = consumeScrollRestoreTarget(fullUrl, pathname);
    if (restoreTop !== null) {
      requestAnimationFrame(() => mainRef.current?.scrollTo({ top: restoreTop, left: 0, behavior: "instant" as ScrollBehavior }));
      const t = window.setTimeout(() => {
        if (mainRef.current && restoreTop > 0 && Math.abs(mainRef.current.scrollTop - restoreTop) > 20) {
          mainRef.current.scrollTo({ top: restoreTop, left: 0, behavior: "instant" as ScrollBehavior });
        }
      }, 180);
      return () => window.clearTimeout(t);
    }
    requestAnimationFrame(() => mainRef.current?.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior }));
  }, [fullUrl, pathname]);

  // App feel (1 Dec 2026): the top bar lifts once the page is scrolled, and the bottom bar steps
  // aside while the on-screen keyboard is open. Both only set an attribute on <html>.
  useEffect(() => {
    const main = mainRef.current;
    const root = document.documentElement;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const top = main?.scrollTop || 0;
        const on = top > 4;
        if (on !== root.hasAttribute("data-scrolled")) root.toggleAttribute("data-scrolled", on);
        saveScrollPosition(fullUrlRef.current, top);
      });
    };
    main?.addEventListener("scroll", onScroll, { passive: true });
    const vv = window.visualViewport;
    const onViewport = () => {
      if (!vv) return;
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      const open = typing && window.innerHeight - vv.height > 150;
      if (open !== root.hasAttribute("data-keyboard")) root.toggleAttribute("data-keyboard", open);
    };
    vv?.addEventListener("resize", onViewport);
    document.addEventListener("focusout", onViewport);
    return () => {
      main?.removeEventListener("scroll", onScroll);
      vv?.removeEventListener("resize", onViewport);
      document.removeEventListener("focusout", onViewport);
      cancelAnimationFrame(frame);
    };
  }, [isAuthRoute]);

  useEffect(() => {
    const toTop = () => mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    window.addEventListener("app:scroll-top", toTop);
    return () => window.removeEventListener("app:scroll-top", toTop);
  }, []);

  // Links shared outside the company: the visitor has no account, so no app chrome at all
  if (pathname.startsWith("/share/")) {
    return <div className="min-h-dvh bg-background text-foreground">{children}</div>;
  }

  if (isAuthRoute) {
    return (
      <div className="min-h-dvh bg-background text-foreground">
        <DeploymentVersionBanner />
        <SystemMessengerNotifier />
        {children}
        <ConfirmHost />
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <Suspense fallback={<div className="hidden w-[248px] shrink-0 border-r border-sidebar-border bg-sidebar md:block" />}>
        <Sidebar isOpenMobile={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />
      </Suspense>

      <div className="relative flex min-w-0 flex-1 flex-col">
        <DeploymentVersionBanner />
        <SystemMessengerNotifier />
        <Navbar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
        <main
          ref={mainRef}
          id="main-content"
          tabIndex={-1}
          className={cn(
            "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto outline-none",
            "pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0",
            !isZeroPadding && (isDesign ? "px-3 pt-3 md:px-4 md:pt-4 md:pb-6 lg:px-5" : "px-3 pt-4 sm:px-4 md:px-6 md:pt-6 md:pb-8 lg:px-8")
          )}
        >
          {children}
        </main>
      </div>

      <MobileBottomNav onOpenMobileMenu={() => setMobileMenuOpen(true)} />
      <GlobalShortcuts />
      <ConfirmHost />
      <TableCardLabels />
      <ScreenFit />
      <PullToRefresh scrollRef={mainRef} />
    </div>
  );
}
