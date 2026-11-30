"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import { AppButton } from "@/components/ui/AppButton";
import { clearDesignBrowserCache } from "@/lib/design-cache";

// Two-step sign-in for accounts that need it (external consultants). First visit: scan a QR code
// with an authenticator app (Microsoft Authenticator, Google Authenticator, Authy…) and enter the
// six-digit code. Later sign-ins: enter the current code.

type Stage = "loading" | "enroll" | "verify" | "error";

function safeNext(raw: string | null) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/auth/two-factor")) return "/";
  return raw;
}

function TwoFactorInner() {
  const supabase = createClient();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [stage, setStage] = useState<Stage>("loading");
  const [factorId, setFactorId] = useState("");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async () => {
    setError(null);
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      window.location.href = `/login?next=${encodeURIComponent(next)}`;
      return;
    }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") {
      window.location.href = next;
      return;
    }
    const { data, error: listErr } = await supabase.auth.mfa.listFactors();
    if (listErr) {
      setError(listErr.message);
      setStage("error");
      return;
    }
    const verified = data.totp.find((f) => f.status === "verified");
    if (verified) {
      setFactorId(verified.id);
      setStage("verify");
      return;
    }
    // Clear a set-up that was started but never finished, then start a fresh one
    for (const f of data.all.filter((x) => x.factor_type === "totp" && x.status !== "verified")) {
      await supabase.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
    }
    const { data: enrolled, error: enrollErr } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`,
      issuer: "Chandak Group",
    });
    if (enrollErr || !enrolled) {
      setError(enrollErr?.message || "Two-step sign-in could not be set up.");
      setStage("error");
      return;
    }
    const svg = enrolled.totp.qr_code;
    setQr(svg.startsWith("data:") ? svg : `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
    setSecret(enrolled.totp.secret);
    setFactorId(enrolled.id);
    setStage("enroll");
  }, [next, supabase]);

  useEffect(() => {
    start();
  }, [start]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(clean)) {
      setError("Enter the six-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean });
    if (verifyErr) {
      setBusy(false);
      setCode("");
      setError(/invalid|expired/i.test(verifyErr.message) ? "That code didn't work. Wait for a new code and try again." : verifyErr.message);
      return;
    }
    window.location.href = next;
  };

  const signOut = async () => {
    clearDesignBrowserCache();
    await supabase.auth.signOut().catch(() => {});
    window.location.href = "/login";
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-6 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-accent-soft text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-foreground">Two-step sign-in</h1>
            <p className="text-xs text-muted-foreground">Your account needs a code from your phone as well as your password.</p>
          </div>
        </div>

        {stage === "loading" && <p className="text-sm text-muted-foreground">Checking your account…</p>}

        {stage === "enroll" && (
          <div className="space-y-3 text-sm">
            <ol className="list-decimal pl-5 space-y-1 text-foreground">
              <li>Open an authenticator app on your phone, such as Microsoft Authenticator or Google Authenticator.</li>
              <li>Scan this code. If you can&apos;t scan it, type the key below into the app.</li>
              <li>Enter the six-digit code the app shows.</li>
            </ol>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR code for your authenticator app" className="mx-auto h-44 w-44 rounded-lg bg-white p-2" />
            <p className="text-xs text-muted-foreground break-all text-center">
              Key: <span className="font-mono text-foreground select-all">{secret}</span>
            </p>
          </div>
        )}

        {stage === "verify" && <p className="text-sm text-foreground">Enter the six-digit code from your authenticator app.</p>}

        {(stage === "enroll" || stage === "verify") && (
          <form onSubmit={submit} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Six-digit code</span>
              <input
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full h-12 rounded-lg bg-background border border-border px-3 text-center text-xl font-mono tracking-[0.4em] text-foreground"
                aria-describedby={error ? "two-factor-error" : undefined}
              />
            </label>
            <AppButton type="submit" isLoading={busy} className="w-full">
              {stage === "enroll" ? "Turn on and continue" : "Continue"}
            </AppButton>
          </form>
        )}

        {error && <p id="two-factor-error" role="alert" className="text-sm text-danger">{error}</p>}
        {stage === "error" && <AppButton variant="outline" className="w-full" onClick={() => { setStage("loading"); start(); }}>Try again</AppButton>}

        <div className="pt-2 border-t border-border text-xs text-muted-foreground space-y-1">
          <p>Lost your phone? Ask your Design administrator to reset two-step sign-in for your account.</p>
          <AppButton variant="link" size="sm" className="px-0" onClick={signOut}>Sign out</AppButton>
        </div>
      </div>
    </main>
  );
}

export default function TwoFactorPage() {
  return (
    <Suspense fallback={null}>
      <TwoFactorInner />
    </Suspense>
  );
}
