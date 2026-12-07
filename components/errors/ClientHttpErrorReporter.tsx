"use client";

import { useEffect, useRef } from "react";

export function ClientHttpErrorReporter() {
  const isReloading = useRef(false);

  useEffect(() => {
    // 1. Restore form drafts if returning after a reload
    try {
      const raw = sessionStorage.getItem("chandak_form_draft_recovery");
      if (raw) {
        const { path, timestamp, drafts } = JSON.parse(raw);
        if (path === window.location.pathname && Date.now() - timestamp < 300000 && drafts) {
          setTimeout(() => {
            Object.entries(drafts).forEach(([name, val]) => {
              const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`);
              if (el && !el.value) {
                el.value = String(val);
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
              }
            });
            sessionStorage.removeItem("chandak_form_draft_recovery");
          }, 400);
        }
      }
    } catch {}

    // 2. Intercept window.fetch to report 4xx/5xx responses and connection drops
    const originalFetch = window.fetch;
    // 7 Dec 2026: while the server is restarting or the host firewall is answering, every report is
    // one more failing request from this browser, and a burst of failures is what makes the host
    // firewall block a visitor (403). So: no reports for "server unavailable" answers or dropped
    // connections, and at most 5 reports a minute for the rest.
    const SERVER_UNAVAILABLE = new Set([403, 429, 502, 503, 504, 508]);
    const reportTimes: number[] = [];
    const mayReport = () => {
      const now = Date.now();
      while (reportTimes.length && now - reportTimes[0] > 60_000) reportTimes.shift();
      if (reportTimes.length >= 5) return false;
      reportTimes.push(now);
      return true;
    };
    window.fetch = async (...args) => {
      try {
        const response = await originalFetch(...args);
        if (!response.ok && response.status >= 400) {
          const rawUrl = typeof args[0] === "string" ? args[0] : (args[0] instanceof Request ? args[0].url : String(args[0]));

          // E2 Auto-reload on Next.js 409 Conflict (stale action ID / deployment version skew)
          if (response.status === 409 && !isReloading.current) {
            isReloading.current = true;
            saveFormDrafts();
            showReloadNoticeAndReload();
          }

          // Prevent recursive loop on error logging and background version polling
          if (
            !rawUrl.includes("/api/log-http-error") &&
            !rawUrl.includes("/api/version") &&
            !SERVER_UNAVAILABLE.has(response.status) &&
            mayReport()
          ) {
            const method = (args[1]?.method || (args[0] instanceof Request ? args[0].method : "GET")).toUpperCase();
            originalFetch("/api/log-http-error", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                status: response.status,
                method,
                path: rawUrl,
                source: response.status === 403 ? "server-firewall" : "app",
                errorMessage: `HTTP ${response.status} from fetch`
              })
            }).catch(() => {});
          }
        }
        return response;
      } catch (err: any) {
        const rawUrl = typeof args[0] === "string" ? args[0] : (args[0] instanceof Request ? args[0].url : String(args[0]));
        // a dropped connection usually means the server is restarting: report it only when the
        // browser is online and within the per-minute limit
        const online = typeof navigator === "undefined" || navigator.onLine !== false;
        const aborted = err?.name === "AbortError";
        if (online && !aborted && !rawUrl.includes("/api/log-http-error") && !rawUrl.includes("/api/version") && mayReport()) {
          originalFetch("/api/log-http-error", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: 0,
              method: "GET",
              path: rawUrl,
              source: "app",
              errorMessage: err?.message || "Failed to fetch / network error"
            })
          }).catch(() => {});
        }
        throw err;
      }
    };

    // 3. Capture unhandled client errors (ChunkLoadError, Server Action not found)
    const handleError = (event: ErrorEvent) => {
      const msg = event?.message || "";
      const isChunkLoadError = msg.includes("ChunkLoadError") || msg.includes("Loading chunk");
      const isServerActionError = msg.includes("Failed to find Server Action") || msg.includes("Could not find the function");

      if (isChunkLoadError || isServerActionError) {
        if (!isReloading.current) {
          isReloading.current = true;
          originalFetch("/api/log-http-error", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: isChunkLoadError ? 404 : 405,
              method: "GET",
              path: window.location.pathname + window.location.search,
              source: "app",
              errorMessage: msg,
              metadata: { type: isChunkLoadError ? "ChunkLoadError" : "ServerActionNotFound" }
            })
          }).catch(() => {});

          saveFormDrafts();
          showReloadNoticeAndReload();
        }
        return;
      }

      // Log fatal script error
      originalFetch("/api/log-http-error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: 500,
          method: "GET",
          path: window.location.pathname + window.location.search,
          source: "app",
          errorMessage: msg,
          errorStack: event?.error?.stack,
          metadata: { filename: event?.filename, lineno: event?.lineno }
        })
      }).catch(() => {});
    };

    // 4. Intercept unhandled promise rejections
    const handleRejection = (event: PromiseRejectionEvent) => {
      const reason = event?.reason;
      const msg = typeof reason === "string" ? reason : reason?.message || "";
      const isChunkLoadError = msg.includes("ChunkLoadError") || msg.includes("Loading chunk");
      const isServerActionError = msg.includes("Failed to find Server Action") || msg.includes("Could not find the function");

      if (isChunkLoadError || isServerActionError) {
        if (!isReloading.current) {
          isReloading.current = true;
          saveFormDrafts();
          showReloadNoticeAndReload();
        }
      }
    };

    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleRejection);

    return () => {
      window.fetch = originalFetch;
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);

  return null;
}

function saveFormDrafts() {
  try {
    const inputs = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[name], textarea[name]");
    const drafts: Record<string, string> = {};
    inputs.forEach((input) => {
      if (input.name && input.value && !input.type.includes("password")) {
        drafts[input.name] = input.value;
      }
    });
    if (Object.keys(drafts).length > 0) {
      sessionStorage.setItem("chandak_form_draft_recovery", JSON.stringify({
        path: window.location.pathname,
        timestamp: Date.now(),
        drafts
      }));
    }
  } catch {}
}

function showReloadNoticeAndReload() {
  const notice = document.createElement("div");
  notice.style.position = "fixed";
  notice.style.top = "16px";
  notice.style.right = "16px";
  notice.style.zIndex = "999999";
  notice.style.backgroundColor = "var(--bg-elevated)";
  notice.style.color = "var(--text-primary)";
  notice.style.border = "1px solid var(--border-subtle)";
  notice.style.padding = "12px 20px";
  notice.style.borderRadius = "8px";
  notice.style.boxShadow = "0 4px 12px rgba(0,0,0,0.15)";
  notice.style.fontSize = "14px";
  notice.style.fontWeight = "500";
  // 7 Dec 2026: one quick reload a minute at most. If the page fails again straight after reloading
  // (the server is still restarting), wait ~30 s instead of reloading every second; a rapid reload
  // loop is the kind of burst the host firewall blocks with 403. A small random delay also stops every
  // open tab in the company from reloading in the same instant.
  const KEY = "cw_auto_reload_at";
  let last = 0;
  try { last = Number(sessionStorage.getItem(KEY) || 0); } catch {}
  const recent = Date.now() - last < 60_000;
  const delay = recent ? 30_000 + Math.random() * 15_000 : 1200 + Math.random() * 1500;
  notice.innerText = recent
    ? "Updating to the new version — retrying in a moment..."
    : "New version available — reloading to update...";
  document.body.appendChild(notice);

  setTimeout(() => {
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch {}
    window.location.reload();
  }, delay);
}
