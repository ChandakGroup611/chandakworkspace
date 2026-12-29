"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { RefreshCw } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";

const VERSION_EVENT = "cw:new-version-available";
const SNOOZE_MS = 15 * 60 * 1000; // 15 minutes
const POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const FOCUS_THROTTLE_MS = 30 * 1000; // 30 seconds
const HIDDEN_IDLE_RELOAD_MS = 15 * 60 * 1000; // 15 minutes hidden

function isUserActivelyWorking(): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return true;
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.tagName === "SELECT" ||
      (active as HTMLElement).isContentEditable)
  ) {
    return true;
  }
  return false;
}

export function DeploymentVersionBanner() {
  const currentCommitRef = useRef<string | null>(null);
  const lastCheckedAtRef = useRef<number>(Date.now());
  const hiddenAtRef = useRef<number | null>(null);
  const snoozeTimerRef = useRef<number | null>(null);

  const [newVersionAvailable, setNewVersionAvailable] = useState(false);
  const [snoozed, setSnoozed] = useState(false);

  const markUpdateAvailable = useCallback(() => {
    setNewVersionAvailable(true);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const clearSnoozeTimer = () => {
      if (snoozeTimerRef.current !== null) {
        window.clearTimeout(snoozeTimerRef.current);
        snoozeTimerRef.current = null;
      }
    };

    const checkVersion = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      lastCheckedAtRef.current = Date.now();
      fetch("/api/version", { cache: "no-store" })
        .then((res) => res.json())
        .then((data) => {
          if (!isMounted) return;
          if (!currentCommitRef.current && data?.commit) {
            currentCommitRef.current = data.commit;
            return;
          }
          if (currentCommitRef.current && data?.commit && data.commit !== currentCommitRef.current) {
            markUpdateAvailable();
          }
        })
        .catch(() => {});
    };

    // Initial check on mount
    checkVersion();

    // Periodic poll every 10 minutes (paused while tab is hidden)
    const interval = window.setInterval(checkVersion, POLL_INTERVAL_MS);

    // Check on window focus if at least 30s elapsed
    const handleFocus = () => {
      if (Date.now() - lastCheckedAtRef.current >= FOCUS_THROTTLE_MS) {
        checkVersion();
      }
    };

    // Track hidden time so we only auto-refresh if user was idle in background >= 15 min
    // with NO open dialog and NO focused form control
    const handleVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
        return;
      }
      const hiddenFor = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
      hiddenAtRef.current = null;
      if (hiddenFor >= HIDDEN_IDLE_RELOAD_MS && newVersionAvailable && !isUserActivelyWorking()) {
        window.location.reload();
        return;
      }
      if (Date.now() - lastCheckedAtRef.current >= FOCUS_THROTTLE_MS) {
        checkVersion();
      }
    };

    const handleExternalUpdate = () => {
      if (!isMounted) return;
      markUpdateAvailable();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener(VERSION_EVENT, handleExternalUpdate);

    return () => {
      isMounted = false;
      clearSnoozeTimer();
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener(VERSION_EVENT, handleExternalUpdate);
    };
  }, [markUpdateAvailable, newVersionAvailable]);

  const handleLater = () => {
    setSnoozed(true);
    if (snoozeTimerRef.current !== null) {
      window.clearTimeout(snoozeTimerRef.current);
    }
    snoozeTimerRef.current = window.setTimeout(() => {
      setSnoozed(false);
      snoozeTimerRef.current = null;
    }, SNOOZE_MS);
  };

  const handleRefresh = () => {
    window.location.reload();
  };

  if (!newVersionAvailable) return null;

  if (snoozed) {
    return (
      <button
        type="button"
        onClick={() => setSnoozed(false)}
        aria-label="New version available — click to review"
        data-corner-notice
        className="fixed bottom-20 right-4 z-50 inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-md transition-colors hover:border-primary hover:text-primary md:bottom-4"
      >
        <span className="h-2 w-2 rounded-full bg-success" aria-hidden />
        <span>Update ready</span>
      </button>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 z-50 flex w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-lg border border-border border-l-[3px] border-l-primary bg-surface px-4 py-3 text-[13px] text-foreground shadow-lg md:bottom-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden />
        <span className="leading-snug">
          <strong className="font-semibold text-heading">New version available.</strong>{" "}
          <span className="text-muted">Save your work, then refresh when ready.</span>
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <AppButton type="button" variant="outline" size="sm" onClick={handleLater}>
          Later
        </AppButton>
        <AppButton
          type="button"
          variant="primary"
          size="sm"
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={handleRefresh}
        >
          Refresh now
        </AppButton>
      </div>
    </div>
  );
}
