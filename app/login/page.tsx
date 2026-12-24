"use client";
import { MODULE_HOME, moduleOfPath, isDeepLink, markModuleChosen, clearModuleChosen } from "@/lib/module-gate";
import { toast } from 'react-toastify';

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { AppInput } from "@/components/ui/AppInput";
import { AppButton } from "@/components/ui/AppButton";
import { 
  ShieldCheck, 
  Lock, 
  Mail, 
  ArrowRight, 
  AlertCircle, 
  User,
  Zap,
  Bell
} from "lucide-react";
import { LoginScene3D, sceneInk } from "@/components/auth/LoginScene3D";
import { LoginScreensaver } from "@/components/auth/LoginScreensaver";
import { LoginFormBackdrop, formMotion, loginBlend } from "@/components/auth/LoginFormBackdrop";

export default function LoginPage() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const ssoTimerRef = useRef<number | null>(null);
  
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  
  const [loading, setLoading] = useState(false);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [samlLoading, setSamlLoading] = useState(false);
  const [samlConfig, setSamlConfig] = useState<{
    samlEnabled: boolean;
    preserveMicrosoft365Sso: boolean;
    defaultAuthMethod: "OIDC_MICROSOFT_365" | "SAML_ENTRA_ID" | "BOTH_VISIBLE";
  }>({
    samlEnabled: false,
    preserveMicrosoft365Sso: true,
    defaultAuthMethod: "OIDC_MICROSOFT_365",
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<{ type: 'warning' | 'info' | 'error'; title: string; description: string } | null>(null);
  const [isOAuthCallback, setIsOAuthCallback] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>("granted");
  // Hand-off (owner, 8 Dec 2026): once sign-in succeeds the form is replaced by one calm dark screen,
  // which the gold opening on the next page continues, instead of the form flickering while we move on.
  const [handoff, setHandoff] = useState(false);
  const beginHandoff = () => {
    try { sessionStorage.setItem("cw_boot_next", "1"); } catch {}
    setHandoff(true);
  };
  // Safety: if the hand-off hasn't moved on within 12 s, bring the form back with a clear message.
  useEffect(() => {
    if (!handoff) return;
    const t = window.setTimeout(() => {
      if (window.location.pathname.startsWith("/login")) {
        setHandoff(false);
        setIsOAuthCallback(false);
        setLoading(false);
        setErrorMsg("Sign-in didn't finish. Try again.");
      }
    }, 12000);
    return () => window.clearTimeout(t);
  }, [handoff]);
  // A "next" page never carries a sign-in code or another sign-in page along with it.
  const cleanNext = (raw: string | null): string | null => {
    if (!raw) return null;
    if (/[?&](code|error|error_description)=/.test(raw) || /^\/(login|auth\/)/.test(raw)) return null;
    return raw;
  };

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPerm(Notification.permission);
    }
    fetch("/api/auth/saml/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.samlEnabled === "boolean") {
          setSamlConfig({
            samlEnabled: data.samlEnabled,
            preserveMicrosoft365Sso: data.preserveMicrosoft365Sso !== false,
            defaultAuthMethod: data.defaultAuthMethod || "OIDC_MICROSOFT_365",
          });
        }
      })
      .catch(() => {});
  }, []);

  // Where to go after sign-in. Rules (lib/module-gate.ts): one module → open it; a saved default →
  // open it; otherwise the "Choose a module" screen. A deep link (?next=) is honoured only when a
  // module is opened automatically and the link belongs to a module the person can use; with no
  // default it is passed to the selection screen, which opens it if they pick its module.
  const resolvePostLoginDestination = async (rawNext?: string | null, userId?: string): Promise<string> => {
    clearModuleChosen();
    const nextQs = isDeepLink(rawNext) ? `?next=${encodeURIComponent(rawNext)}` : "";
    const setActive = (code: string) => {
      if (typeof document !== "undefined") {
        document.cookie = `active_module=${code}; path=/; max-age=2592000; SameSite=Lax`;
      }
    };

    try {
      const url = userId ? `/api/modules?userId=${encodeURIComponent(userId)}` : "/api/modules";
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        
        // Zero authorized modules -> sign out and deny entry (matches app/auth/callback/route.ts)
        if (!data.modules || data.modules.length === 0) {
          await supabase.auth.signOut().catch(() => {});
          return "/login?error=no-module-access";
        }

        const allowed = (code: string) => data.modules.some((m: any) => m.code === code);
        const targetMod = rawNext ? moduleOfPath(rawNext) : null;
        const nextModule = targetMod && allowed(targetMod) ? targetMod : null;

        // Exactly one module authorized -> land directly on that module
        if (data.modules.length === 1) {
          const mod = data.modules[0];
          setActive(mod.code);
          markModuleChosen();
          return nextModule === mod.code && rawNext ? rawNext : (MODULE_HOME[mod.code] || mod.route_path || "/");
        }

        // Multiple modules authorized and explicit default configured -> land on default (or the deep link)
        if (data.hasExplicitDefault && data.defaultModule?.code) {
          const code = nextModule || data.defaultModule.code;
          setActive(code);
          markModuleChosen();
          return nextModule && rawNext ? rawNext : (MODULE_HOME[code] || data.defaultModule.route_path || "/");
        }

        // Multiple modules authorized but no default configured -> open Module Selection screen
        return `/select-module${nextQs}`;
      }
    } catch (e) {}

    return `/select-module${nextQs}`;
  };

  useEffect(() => {
    const checkSession = async () => {
      if (typeof window === "undefined") return;
      
      const searchParams = new URLSearchParams(window.location.search);
      const isLogout = searchParams.get("action") === "logout" || searchParams.get("reason") === "logout";
      const isTimeout = searchParams.get("reason") === "timeout";
      const isTerminated = searchParams.get("reason") === "terminated";
      const isConcurrent = searchParams.get("reason") === "concurrent_login";
      const isOAuthConflict = searchParams.get("oauth_conflict") === "1";
      const urlError = searchParams.get("error");
      const urlErrorDesc = searchParams.get("error_description");

      const hashParams = new URLSearchParams(window.location.hash.substring(1));
      const hashError = hashParams.get("error");
      const hashErrorDesc = hashParams.get("error_description");
      const accessToken = hashParams.get("access_token");

      if (accessToken) {
        setIsOAuthCallback(true);
        beginHandoff();
      }

      const finalError = urlErrorDesc || urlError || hashErrorDesc || hashError;
      if (!finalError && searchParams.get("code")) beginHandoff();
      
      if (accessToken && !finalError) {
        setIsOAuthCallback(true);
        
        // Listen for the auth state change which sets the cookies in @supabase/ssr
        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
          if (event === "SIGNED_IN" && session) {
            const rawNext = cleanNext(searchParams.get("next"));
            const destination = await resolvePostLoginDestination(rawNext, session.user.id);
            await completeLogin(session.user, destination);
          }
        });
        
        return;
      }

      const clearUrlKeepNext = () => {
        const keptNext = cleanNext(searchParams.get("next"));
        const cleanUrl = keptNext
          ? `${window.location.pathname}?next=${encodeURIComponent(keptNext)}`
          : window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      };

      if (finalError) {
        if (finalError === "not-registered") {
          setErrorMsg("Your account is not registered in our system. Please contact your administrator.");
        } else if (finalError === "account-disabled") {
          setErrorMsg("Your account has been disabled. Please contact your administrator.");
        } else if (finalError === "account-deleted") {
          setErrorMsg("Your account has been deleted. Please contact your administrator.");
        } else if (finalError === "no-module-access") {
          setErrorMsg("Your account has not been invited or granted workspace module access yet. Ask your administrator to send an invite.");
        } else if (finalError === "invalid-domain") {
          setErrorMsg("Only @chandakgroup.com corporate email addresses are allowed to sign in.");
        } else if (finalError === "auth-network-error") {
          setErrorMsg("Connection to the authentication server was interrupted. Click Continue with Microsoft to retry, or sign in with email & password.");
        } else if (finalError === "auth-callback-failed") {
          setErrorMsg("Microsoft sign-in could not be completed. Please click Continue with Microsoft to try again.");
        } else if (finalError.includes("otp_expired") || finalError.includes("expired") || finalError === "invitation-expired" || finalError === "invitation-error") {
          setErrorMsg("This invitation link is invalid, expired, or has already been used. Please contact your administrator to request a new invitation link.");
        } else if (finalError === "saml-disabled") {
          setErrorMsg("SAML 2.0 sign-in is currently on standby. Sign in with Microsoft 365 SSO or email & password.");
        } else if (finalError === "saml-not-configured") {
          setErrorMsg("SAML 2.0 configuration is incomplete or certificate expired. Please contact your administrator.");
        } else if (finalError === "saml-invalid-signature" || finalError === "saml-tenant-mismatch" || finalError === "saml-issuer-mismatch" || finalError === "saml-audience-mismatch" || finalError === "saml-destination-mismatch") {
          setErrorMsg("SAML identity verification failed security checks. Please try again or contact your IT administrator.");
        } else if (finalError === "saml-expired") {
          setErrorMsg("The SAML authentication response expired before completion. Please try signing in again.");
        } else if (finalError === "saml-replay") {
          setErrorMsg("This SAML response was already used. Please initiate a fresh sign-in.");
        } else if (finalError.startsWith("saml-")) {
          setErrorMsg("Microsoft Entra SAML sign-in could not be completed. Please try again or use Microsoft 365 SSO.");
        } else {
          setErrorMsg(`Authentication failed: ${finalError.replace(/\+/g, ' ')}`);
        }
        clearUrlKeepNext();
      } else if (isLogout) {
        try { sessionStorage.removeItem("app_session_registered_token"); } catch {}
        document.cookie = "active_module=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          await Promise.race([supabase.auth.signOut({ scope: "local" }), new Promise(resolve => setTimeout(resolve, 800))]);
        }
        setSuccessMsg("You've signed out.");
        clearUrlKeepNext();
      } else if (isTerminated) {
        document.cookie = "active_module=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          await Promise.race([supabase.auth.signOut({ scope: "local" }), new Promise(resolve => setTimeout(resolve, 800))]);
        }
        setNoticeMsg({
          type: "warning",
          title: "Session terminated",
          description: "Your session was terminated by an administrator or remotely."
        });
        clearUrlKeepNext();
      } else if (isConcurrent) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          await Promise.race([supabase.auth.signOut({ scope: "local" }), new Promise(resolve => setTimeout(resolve, 800))]);
        }
        setNoticeMsg({
          type: "warning",
          title: "Session limit reached (2 max)",
          description: "This session was signed out because your account reached the 2 concurrent sessions limit on another device/browser, or was ended remotely. Sign in to continue here."
        });
        clearUrlKeepNext();
      } else if (isTimeout) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          await Promise.race([supabase.auth.signOut({ scope: "local" }), new Promise(resolve => setTimeout(resolve, 800))]);
        }
        setNoticeMsg({
          type: "info",
          title: "Session expired",
          description: "Your session expired due to inactivity. Please sign in again."
        });
        clearUrlKeepNext();
      } else {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          beginHandoff();
          if (typeof window !== "undefined") {
            if (session.user?.id) localStorage.setItem("chandak_messenger_user_id", session.user.id);
            if (session.user?.email) localStorage.setItem("chandak_messenger_user_email", session.user.email);
          }
          const rawNext = cleanNext(searchParams.get("next"));
          const destination = await resolvePostLoginDestination(rawNext, session.user.id);
          window.location.href = destination;
        }
      }
    };

    checkSession();
  }, [router, supabase.auth]);

  const completeLogin = async (user: any, destination: string) => {
    try {
      setLoading(true);
      if (destination.startsWith("/login")) {
        window.location.href = destination;
        return;
      }
      const newToken = crypto.randomUUID();
      if (typeof window !== "undefined") {
        // play the gold Chandak opening once on the first page after signing in (owner, 7 Dec 2026)
        try {
          sessionStorage.setItem("cw_boot_next", "1");
          sessionStorage.removeItem("app_session_registered_token");
        } catch {}
        localStorage.setItem("app_session_token", newToken);
        if (user?.id) localStorage.setItem("chandak_messenger_user_id", user.id);
        if (user?.email) localStorage.setItem("chandak_messenger_user_email", user.email);
        if (user?.user_metadata?.full_name) localStorage.setItem("chandak_messenger_user_name", user.user_metadata.full_name);
        if (!destination.startsWith("/select-module")) {
          const destMod = moduleOfPath(destination);
          if (destMod) {
            document.cookie = `active_module=${destMod}; path=/; max-age=2592000; SameSite=Lax`;
          }
        }
      }

      // Session registration runs once per browser session in ClientSessionManager after landing
      window.location.href = destination;
    } catch (e: any) {
      window.location.href = destination;
    }
  };

  const handleStandardAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setNoticeMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg("Enter your email address and password.");
      return;
    }

    setLoading(true);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password,
      });

      if (error) throw error;

      if (data.user) {
        beginHandoff();
        const searchParams = new URLSearchParams(window.location.search);
        const rawNext = cleanNext(searchParams.get("next"));
        const destination = await resolvePostLoginDestination(rawNext, data.user.id);
        await completeLogin(data.user, destination);
      }
    } catch (err: any) {
      setHandoff(false);
      setErrorMsg(err.message === "Invalid login credentials" ? "That email and password don't match. Check them and try again." : (err.message || "Sign-in didn't complete. Try again."));
      setLoading(false);
    }
  };

  useEffect(() => {
    const clearSsoTimer = () => {
      if (ssoTimerRef.current) {
        window.clearTimeout(ssoTimerRef.current);
        ssoTimerRef.current = null;
      }
    };
    window.addEventListener("pagehide", clearSsoTimer);
    window.addEventListener("beforeunload", clearSsoTimer);
    return () => {
      window.removeEventListener("pagehide", clearSsoTimer);
      window.removeEventListener("beforeunload", clearSsoTimer);
      clearSsoTimer();
    };
  }, []);

  const handleMicrosoftLogin = async () => {
    try {
      setErrorMsg(null);
      setNoticeMsg(null);
      setSsoLoading(true);

      const searchParams = new URLSearchParams(window.location.search);
      const rawNext = cleanNext(searchParams.get("next"));
      const next = rawNext && rawNext !== "/" && !rawNext.includes("/select-module") ? rawNext : "/";

      // Check if user is already authenticated without letting a stalled token lock block SSO
      const sessionRes = await Promise.race([
        supabase.auth.getSession(),
        new Promise<{ data: { session: null } }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null } }), 1500)
        ),
      ]).catch(() => ({ data: { session: null } }));

      if (sessionRes?.data?.session) {
        const destination = await resolvePostLoginDestination(rawNext, sessionRes.data.session.user.id);
        window.location.href = destination;
        return;
      }

      const callbackUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
      // play the gold Chandak opening on the first page after Microsoft sign-in (owner, 7 Dec 2026)
      try { sessionStorage.setItem("cw_boot_next", "1"); } catch {}

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "azure",
        options: {
          scopes: "email profile User.Read",
          redirectTo: callbackUrl,
          skipBrowserRedirect: true,
        },
      });
      if (error) throw error;
      if (!data?.url) {
        throw new Error("Could not generate Microsoft sign-in redirect URL.");
      }

      if (ssoTimerRef.current) window.clearTimeout(ssoTimerRef.current);
      ssoTimerRef.current = window.setTimeout(() => {
        if (window.location.pathname.startsWith("/login")) {
          setSsoLoading(false);
          setErrorMsg("Microsoft sign-in did not finish redirecting in time. Click Continue with Microsoft to try again, or sign in with your email & password.");
        }
      }, 25_000);

      window.location.assign(data.url);
    } catch (err: any) {
      if (ssoTimerRef.current) window.clearTimeout(ssoTimerRef.current);
      setErrorMsg(err?.message || "Couldn't start Microsoft sign-in. Try again.");
      setSsoLoading(false);
    }
  };

  const handleSamlLogin = () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setSamlLoading(true);
    const searchParams = new URLSearchParams(window.location.search);
    const rawNext = cleanNext(searchParams.get("next"));
    const next = rawNext && rawNext !== "/" && !rawNext.includes("/select-module") ? rawNext : "/";
    try { sessionStorage.setItem("cw_boot_next", "1"); } catch {}
    window.location.assign(`/api/auth/saml/login?next=${encodeURIComponent(next)}`);
  };

  if (handoff || isOAuthCallback) {
    return (
      <div className="cw-handoff" role="status" aria-live="polite">
        <span className="cw-handoff-line">Signing you in…</span>
      </div>
    );
  }

  return (
    <div className="relative flex h-dvh w-full bg-background text-foreground font-sans overflow-hidden">
      {/* idle "live screen" after 5 minutes without input */}
      <LoginScreensaver disabled={loading || ssoLoading} />
      <div className={loginBlend.seam} aria-hidden />

      {/* LEFT PANEL - 3D brand scene (large screens). The scene runs on under the form side and
          fades out there, so the two halves blend into one page instead of meeting at a hard edge. */}
      <div className="relative hidden h-full w-1/2 flex-col lg:flex">
        <div className={loginBlend.sceneBleed}>
          <LoginScene3D />
        </div>
        <div className="pointer-events-none relative z-10 flex h-full flex-col items-center justify-end p-10 text-center xl:p-14">
          <div className="max-w-xl animate-in fade-in-0 slide-in-from-bottom-3 duration-700">
            <h1 className={`mb-3 text-[32px] font-semibold leading-tight tracking-[-0.01em] ${sceneInk.title}`}>
              Chandak Workspace
            </h1>
            <p className={`mx-auto max-w-md text-[15px] leading-relaxed ${sceneInk.subtitle}`}>
              Tasks, tickets, requirements, AMC, fleet and design approvals for every Chandak Group team, in one place.
            </p>
            <p className={`mt-5 text-[11.5px] font-semibold ${sceneInk.motto}`}>
              Promises made · Promises kept
            </p>
          </div>
        </div>
      </div>

      {/* RIGHT PANEL - Authentication Form */}
      <div className="w-full lg:w-1/2 h-full relative overflow-hidden bg-background lg:bg-transparent text-foreground">
        <LoginFormBackdrop />
        <div className="relative z-10 h-full w-full overflow-y-auto flex flex-col">
          <div className="w-full my-auto flex justify-center px-4 pt-14 pb-6 sm:px-6 sm:pt-16 sm:pb-6 lg:px-10 lg:pt-14 lg:pb-6">
            <div className={`w-full max-w-[440px] relative ${formMotion.card}`}>
            
            {/* Crest logo badge straddling the top border */}
            <div className={formMotion.logoBadgeContainer}>
              <div className={formMotion.logoBadge}>
                <div className={formMotion.logoBadgeInner}>
                  <img
                    src="/Chandak_Group_Official_Logo.png"
                    alt="Chandak Group official logo"
                    className="h-12 sm:h-13 lg:h-14 w-auto object-contain dark:brightness-0 dark:invert transition-transform duration-300"
                    style={{ imageRendering: "-webkit-optimize-contrast" }}
                  />
                </div>
              </div>
            </div>

            {/* phones and tablets: compact animated header */}
            <div className="login-compact-scene relative mb-3 mt-4 overflow-hidden rounded-xl lg:hidden">
              <LoginScene3D variant="compact" />
            </div>

            <div className={`mb-3 pt-4 lg:mb-5 lg:pt-5 ${formMotion.item}`} style={{ "--d": 0 } as React.CSSProperties}>
              <h2 className={`mb-2 lg:mb-2.5 text-[22px] font-semibold text-heading ${formMotion.underline}`}>
                Sign in
              </h2>
              <p className="text-[13.5px] text-subtle">
                Use your Chandak Microsoft account, or your email and password.
              </p>
            </div>

            {/* Desktop Notification Alert Enable */}
            {notifPerm === "default" && (
              <div className="mb-3 hidden items-center justify-between gap-3 rounded-lg border border-info-border bg-info-soft p-2.5 text-xs lg:flex text-foreground animate-in fade-in duration-200">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-info-text shrink-0" />
                  <span className="font-medium">Get desktop message alerts even when logged out</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== "undefined" && "Notification" in window) {
                      Notification.requestPermission().then((p) => setNotifPerm(p));
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-info hover:bg-info text-white font-semibold text-[11px] shrink-0 cursor-pointer"
                >
                  Enable
                </button>
              </div>
            )}

            {/* Realtime Alert Displays */}
            {noticeMsg && (
              <div role="status" className={`mb-3 flex items-start gap-3 rounded-md border p-2.5 text-[13px] ${noticeMsg.type === "info" ? "border-info-border bg-info-soft text-info-text" : "border-warning-border bg-warning-soft text-warning-text"}`}>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div className="space-y-0.5">
                  <strong className="font-semibold block">{noticeMsg.title}</strong>
                  <span className="opacity-95">{noticeMsg.description}</span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div role="alert" className="mb-3 flex items-start gap-3 rounded-md border border-danger-border bg-danger-soft p-2.5 text-[13px] text-danger-text">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div className="space-y-0.5">
                  <strong className="block font-semibold">Couldn't sign you in</strong>
                  <span className="opacity-95">{errorMsg}</span>
                </div>
              </div>
            )}

            {successMsg && (
              <div role="status" className="mb-3 flex items-center gap-3 rounded-md border border-success-border bg-success-soft p-2.5 text-[13px] text-success-text">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
                <span className="font-medium">{successMsg}</span>
              </div>
            )}

            {/* Phones: "Continue with Microsoft" first (most people sign in with it), then "or", then email. Laptops: unchanged. */}
            <div className="flex flex-col">
            {/* Form */}
            <form onSubmit={handleStandardAuthSubmit} className="order-3 space-y-3 lg:order-none">
              <div className={formMotion.item} style={{ "--d": 1 } as React.CSSProperties}>
              <AppInput 
                label="Email address"
                name="email"
                type="email"
                placeholder="name@chandakgroup.com"
                autoComplete="username"
                value={email}
                onChange={(e) => { setEmail(e.target.value); if (successMsg) setSuccessMsg(null); }}
                leftIcon={<Mail className="h-4 w-4 text-muted" />}
                required
              />
              </div>

              <div className={`space-y-1 ${formMotion.item}`} style={{ "--d": 2 } as React.CSSProperties}>
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="text-[13px] font-medium text-subtle">Password</label>
                  <button
                    type="button"
                    onClick={() => { toast.info("To reset your password, contact IT support (Noreply@chandakgroup.com)."); }}
                    className="text-[12.5px] font-medium text-accent-soft-text hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <AppInput 
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); if (successMsg) setSuccessMsg(null); }}
                  leftIcon={<Lock className="h-4 w-4 text-muted" />}
                  required
                />
              </div>

              <div className={formMotion.item} style={{ "--d": 3 } as React.CSSProperties}>
              <AppButton 
                type="submit" 
                variant="primary"
                disabled={loading}
                isLoading={loading}
                size="lg"
                className={`mt-1 w-full ${formMotion.sheen}`}
                rightIcon={loading ? undefined : <ArrowRight className="h-4 w-4" />}
              >
                {loading ? "Signing in…" : "Sign in"}
              </AppButton>
              </div>
            </form>

            {/* lines on either side of "or" (no background patch, so the animated backdrop shows through) */}
            <div className={`order-2 flex items-center gap-3 py-3 lg:order-none lg:py-4 ${formMotion.item}`} style={{ "--d": 4 } as React.CSSProperties}>
              <span className="flex-1 border-t border-border"></span>
              <span className="text-[12.5px] text-muted">or</span>
              <span className="flex-1 border-t border-border"></span>
            </div>

            <div className={`order-1 lg:order-none space-y-2.5 ${formMotion.item}`} style={{ "--d": 5 } as React.CSSProperties}>
            {(() => {
              const useSamlPrimary = samlConfig.samlEnabled && samlConfig.defaultAuthMethod === "SAML_ENTRA_ID";
              const showPrimaryMsButton =
                useSamlPrimary ||
                samlConfig.preserveMicrosoft365Sso ||
                !samlConfig.samlEnabled ||
                samlConfig.defaultAuthMethod === "OIDC_MICROSOFT_365";
              const primaryBusy = useSamlPrimary ? samlLoading : ssoLoading;

              return (
                <>
                  {showPrimaryMsButton && (
                    <AppButton
                      type="button"
                      variant="secondary"
                      onClick={useSamlPrimary ? handleSamlLogin : handleMicrosoftLogin}
                      disabled={ssoLoading || samlLoading}
                      isLoading={primaryBusy}
                      size="lg"
                      className="w-full"
                    >
                      {primaryBusy ? (
                        "Connecting to Microsoft…"
                      ) : (
                        <div className="flex items-center gap-2">
                          {/* ui-audit-ignore-next-line Microsoft brand mark must keep its own colours */}
                          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 21 21" aria-hidden>
                            {/* ui-audit-ignore-next-line Microsoft brand colours */}
                            <path fill="#f25022" d="M1 1h9v9H1z"/>
                            {/* ui-audit-ignore-next-line Microsoft brand colours */}
                            <path fill="#00a4ef" d="M1 11h9v9H1z"/>
                            {/* ui-audit-ignore-next-line Microsoft brand colours */}
                            <path fill="#7fba00" d="M11 1h9v9h-9z"/>
                            {/* ui-audit-ignore-next-line Microsoft brand colours */}
                            <path fill="#ffb900" d="M11 11h9v9h-9z"/>
                          </svg>
                          <span>Continue with Microsoft</span>
                        </div>
                      )}
                    </AppButton>
                  )}
                  {samlConfig.samlEnabled && samlConfig.defaultAuthMethod === "BOTH_VISIBLE" && (
                    <AppButton
                      type="button"
                      variant="outline"
                      onClick={handleSamlLogin}
                      disabled={samlLoading || ssoLoading}
                      isLoading={samlLoading}
                      size="lg"
                      className="w-full"
                      leftIcon={samlLoading ? undefined : <ShieldCheck className="h-4 w-4 text-accent" />}
                    >
                      {samlLoading ? "Redirecting to Entra SAML…" : "Sign in with Microsoft Entra (SAML)"}
                    </AppButton>
                  )}
                </>
              );
            })()}
            </div>
            </div>

          </div>
          </div>
        </div>
      </div>
    </div>
  );
}

