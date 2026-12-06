"use client";

import React, { useState, useEffect } from "react";
import { toast } from "react-toastify";
import { AppButton } from "@/components/ui/AppButton";
import { Shield, Key, Link2, Users, Save, Plug, RefreshCw, AlertCircle, CheckCircle2, Lock } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { AccessRestricted } from "@/components/errors/AccessRestricted";
import {
  getMicrosoftConfigAction,
  saveMicrosoftConfigAction,
  testMicrosoftConfigAction,
  syncAllUsersFromMicrosoftAction,
  type MicrosoftIdentityFormState,
} from "@/lib/actions/microsoft-identity";

const EMPTY_FORM: MicrosoftIdentityFormState = {
  is_active: false,
  hasTenantId: false,
  hasClientId: false,
  hasClientSecret: false,
  hasAuthorityUrl: false,
  force_sso: false,
  auto_provision_users: false,
  hasEnvFallback: false,
  migratedFromMeet: false,
};

function SealedBadge({ configured }: { configured: boolean }) {
  if (!configured) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-border bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-muted">
        Not set
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-success-border bg-success-soft px-1.5 py-0.5 text-[11px] font-medium text-success-text">
      <Lock className="h-3 w-3" />
      Sealed
    </span>
  );
}

export default function IdentityProviderForm() {
  const [fetching, setFetching] = useState(true);
  const [form, setForm] = useState<MicrosoftIdentityFormState>(EMPTY_FORM);
  const [tenantIdInput, setTenantIdInput] = useState("");
  const [clientIdInput, setClientIdInput] = useState("");
  const [clientSecretInput, setClientSecretInput] = useState("");
  const [authorityUrlInput, setAuthorityUrlInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingUsers, setSyncingUsers] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    roles?: string[];
  } | null>(null);

  const { hasPermission, roleCode, loading: permsLoading } = usePermissions();
  const isSuper = roleCode?.toUpperCase() === "SUPER_ADMIN";
  const canView =
    isSuper ||
    hasPermission("SETTINGS_IDENTITY_VIEW") ||
    hasPermission("SYSTEM_SETTINGS_VIEW");
  const canManage =
    isSuper ||
    hasPermission("SETTINGS_IDENTITY_MANAGE") ||
    hasPermission("SYSTEM_SETTINGS_MANAGE");
  const busy = saving || testing || syncingUsers;

  useEffect(() => {
    let active = true;
    async function load() {
      const res = await getMicrosoftConfigAction();
      if (!active) return;
      if (res.success && res.config) {
        setForm(res.config);
      }
      setFetching(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await saveMicrosoftConfigAction({
        is_active: form.is_active,
        tenant_id: tenantIdInput,
        client_id: clientIdInput,
        client_secret: clientSecretInput,
        authority_url: authorityUrlInput,
        force_sso: form.force_sso,
        auto_provision_users: form.auto_provision_users,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to save Microsoft configuration.");
        return;
      }

      toast.success("Microsoft & Entra ID configuration encrypted and sealed centrally.");
      setTenantIdInput("");
      setClientIdInput("");
      setClientSecretInput("");
      setAuthorityUrlInput("");
      const refreshed = await getMicrosoftConfigAction();
      if (refreshed.success && refreshed.config) {
        setForm(refreshed.config);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTestResult(null);
    setTesting(true);
    try {
      const res = await testMicrosoftConfigAction({
        tenant_id: tenantIdInput,
        client_id: clientIdInput,
        client_secret: clientSecretInput,
      });

      if (!res.success) {
        setTestResult({ ok: false, message: res.error || "Connection test failed." });
        toast.error(res.error || "Microsoft connection test failed.");
        return;
      }

      if (!res.directoryReadOk) {
        const granted = res.roles && res.roles.length > 0 ? res.roles.join(", ") : "none";
        const msg =
          `Token acquired, but Microsoft Graph rejected directory read (${res.directoryReadStatus ? `HTTP ${res.directoryReadStatus}` : "denied"}; token roles: ${granted}). In Azure Portal -> App registrations -> API permissions -> Add Microsoft Graph -> Application permissions (not Delegated) -> User.Read.All, then click "Grant admin consent".`;
        setTestResult({
          ok: false,
          message: msg,
          roles: res.roles || [],
        });
        toast.warning("Microsoft token acquired, but User.Read.All Admin Consent is missing.");
        return;
      }

      setTestResult({
        ok: true,
        message: `Connected cleanly. User directory read verified${res.sampleUser ? ` (sample: ${res.sampleUser})` : ""}.`,
        roles: res.roles || [],
      });
      toast.success("Microsoft Entra connection and directory read verified.");
    } finally {
      setTesting(false);
    }
  };

  const handleSyncAllUsers = async () => {
    setSyncingUsers(true);
    try {
      const res = await syncAllUsersFromMicrosoftAction();
      if (!res.success) {
        toast.error(res.error || "Failed to sync user profiles from Microsoft.");
        return;
      }
      toast.success(`Synced ${res.synced ?? 0} of ${res.total ?? 0} user profile(s) from Microsoft 365.`);
    } finally {
      setSyncingUsers(false);
    }
  };

  if (fetching || permsLoading) {
    return (
      <div className="flex justify-center py-12">
        <ChandakLoader size="md" title="Loading Microsoft configuration…" />
      </div>
    );
  }

  if (!canView) {
    return (
      <AccessRestricted
        requiredRole="Super Admin"
        requiredPermission="SETTINGS_IDENTITY_VIEW"
        moduleName="Microsoft & Identity"
      />
    );
  }

  const hasReadyTenant = Boolean(tenantIdInput.trim()) || form.hasTenantId || form.hasEnvFallback;
  const hasReadyClient = Boolean(clientIdInput.trim()) || form.hasClientId || form.hasEnvFallback;
  const hasReadySecret = Boolean(clientSecretInput.trim()) || form.hasClientSecret || form.hasEnvFallback;
  const canTestConnection = hasReadyTenant && hasReadyClient && hasReadySecret;
  const canSyncProfiles = (form.hasTenantId && form.hasClientId && form.hasClientSecret) || form.hasEnvFallback;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canManage && !busy) void handleSave();
      }}
      className="space-y-6 animate-in fade-in duration-150"
    >
      {form.migratedFromMeet && (
        <div className="flex items-start gap-3 rounded-lg border border-info-border bg-info-soft p-4 text-sm text-info-text">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Legacy Chandak Meet Azure keys detected and pre-filled</p>
            <p className="text-xs mt-0.5 opacity-90">
              Azure keys were shifted here so SSO, User Profile sync, Teams links, Outlook Calendar, Tickets, and Messenger all use one central configuration. Click <strong>Save Configuration</strong> to finalize central storage.
            </p>
          </div>
        </div>
      )}

      {/* Microsoft Entra ID (Azure AD) App Keys */}
      <div className="bg-surface border border-border rounded-lg p-6 shadow-sm space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-accent-soft text-accent-soft-text rounded-lg">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-heading">Microsoft Entra ID (Azure AD) &amp; 365</h2>
              <p className="text-xs text-muted mt-0.5">
                Central Azure credentials powering Microsoft SSO, Graph user profile sync, Teams meetings, and Outlook calendar sync.
              </p>
            </div>
          </div>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <span className="text-sm font-medium text-muted">Status</span>
            <button
              type="button"
              role="switch"
              aria-checked={form.is_active}
              aria-label="Toggle Microsoft integration status"
              disabled={!canManage}
              onClick={() => setForm((prev) => ({ ...prev, is_active: !prev.is_active }))}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                form.is_active ? "bg-primary" : "bg-sunken border border-border"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-surface transition-transform ${
                  form.is_active ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
            <span className="text-xs font-semibold text-foreground">{form.is_active ? "On" : "Off"}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ms-tenant-id" className="text-sm font-medium text-subtle">
                Azure Tenant ID
              </label>
              <SealedBadge configured={form.hasTenantId} />
            </div>
            <div className="relative">
              <input
                id="ms-tenant-id"
                name="ms_tenant_id_writeonly"
                type="password"
                value={tenantIdInput}
                onChange={(e) => setTenantIdInput(e.target.value)}
                disabled={!canManage}
                className="w-full h-10 bg-surface border border-input rounded-lg pl-9 pr-3.5 text-sm text-foreground focus:outline-none focus:border-border-active"
                placeholder={
                  form.hasTenantId
                    ? "Sealed on server — enter only to replace"
                    : "Enter Azure Tenant ID"
                }
                autoComplete="new-password"
              />
              <Lock className="w-4 h-4 text-muted absolute left-3 top-3" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ms-client-id" className="text-sm font-medium text-subtle">
                Azure Client ID (Application ID)
              </label>
              <SealedBadge configured={form.hasClientId} />
            </div>
            <div className="relative">
              <input
                id="ms-client-id"
                name="ms_client_id_writeonly"
                type="password"
                value={clientIdInput}
                onChange={(e) => setClientIdInput(e.target.value)}
                disabled={!canManage}
                className="w-full h-10 bg-surface border border-input rounded-lg pl-9 pr-3.5 text-sm text-foreground focus:outline-none focus:border-border-active"
                placeholder={
                  form.hasClientId
                    ? "Sealed on server — enter only to replace"
                    : "Enter Azure Client ID"
                }
                autoComplete="new-password"
              />
              <Lock className="w-4 h-4 text-muted absolute left-3 top-3" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ms-client-secret" className="text-sm font-medium text-subtle">
                Azure Client Secret
              </label>
              <SealedBadge configured={form.hasClientSecret} />
            </div>
            <div className="relative">
              <input
                id="ms-client-secret"
                name="ms_client_secret_writeonly"
                type="password"
                value={clientSecretInput}
                onChange={(e) => setClientSecretInput(e.target.value)}
                disabled={!canManage}
                className="w-full h-10 bg-surface border border-input rounded-lg pl-9 pr-3.5 text-sm text-foreground focus:outline-none focus:border-border-active"
                placeholder={
                  form.hasClientSecret
                    ? "Sealed on server — enter only to replace"
                    : "Enter Azure Client Secret"
                }
                autoComplete="new-password"
              />
              <Key className="w-4 h-4 text-muted absolute left-3 top-3" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ms-authority-url" className="text-sm font-medium text-subtle">
                Authority URL
              </label>
              <SealedBadge configured={form.hasAuthorityUrl} />
            </div>
            <div className="relative">
              <input
                id="ms-authority-url"
                name="ms_authority_url_writeonly"
                type="password"
                value={authorityUrlInput}
                onChange={(e) => setAuthorityUrlInput(e.target.value)}
                disabled={!canManage}
                className="w-full h-10 bg-surface border border-input rounded-lg pl-9 pr-3.5 text-sm text-foreground focus:outline-none focus:border-border-active"
                placeholder={
                  form.hasAuthorityUrl
                    ? "Sealed on server — leave blank to keep"
                    : "Auto-built from Tenant ID if left blank"
                }
                autoComplete="new-password"
              />
              <Link2 className="w-4 h-4 text-muted absolute left-3 top-3" />
            </div>
          </div>
        </div>

        <div className="rounded-md bg-sunken border border-border px-3.5 py-2.5 text-xs text-subtle flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 shrink-0 text-success-text" />
            Write-only vault: keys are encrypted with AES-256-GCM at rest and never returned to the browser or DevTools Inspect.
            {form.hasEnvFallback && " (Environment fallback detected)"}
          </span>
          <span className="font-mono text-[11px] text-muted">
            Graph roles: User.Read.All, OnlineMeetings.ReadWrite.All, Calendars.ReadWrite
          </span>
        </div>

        {testResult && (
          <div
            className={`rounded-md border p-3 text-xs space-y-1.5 ${
              testResult.ok
                ? "border-success-border bg-success-soft text-success-text"
                : "border-danger-border bg-danger-soft text-danger-text"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {testResult.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
              <span>{testResult.message}</span>
            </div>
            {testResult.roles && testResult.roles.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {testResult.roles.map((r) => (
                  <span key={r} className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-foreground">
                    {r}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {canManage && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
            <AppButton
              type="button"
              variant="outline"
              onClick={() => void handleTest()}
              disabled={busy || !canTestConnection}
              className="min-h-11 sm:min-h-9"
              leftIcon={<Plug className={`w-4 h-4 ${testing ? "animate-pulse" : ""}`} />}
            >
              {testing ? "Testing..." : "Test Connection"}
            </AppButton>
            <AppButton
              type="submit"
              variant="primary"
              disabled={busy}
              className="min-h-11 sm:min-h-9"
              leftIcon={<Save className="w-4 h-4" />}
            >
              {saving ? "Saving..." : "Save Configuration"}
            </AppButton>
          </div>
        )}
      </div>

      {/* Auto Provisioning & Profile Sync */}
      <div className="bg-surface border border-border rounded-lg p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-accent-soft text-accent-soft-text rounded-lg">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-heading">User Provisioning &amp; Microsoft Profile Sync</h2>
              <p className="text-xs text-muted mt-0.5">
                Sync Chandak Workspace profiles (full name, job title, department, office, phones &amp; photo) as-is from Microsoft Entra ID.
              </p>
            </div>
          </div>

          {canManage && (
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || !canSyncProfiles}
              onClick={handleSyncAllUsers}
              className="min-h-11 sm:min-h-9"
              leftIcon={<RefreshCw className={`h-4 w-4 ${syncingUsers ? "animate-spin" : ""}`} />}
            >
              {syncingUsers ? "Syncing all users..." : "Sync User Profiles Now"}
            </AppButton>
          )}
        </div>

        <div className="space-y-4">
          <label className="flex items-center space-x-3 cursor-pointer group">
            <button
              type="button"
              role="switch"
              aria-checked={form.auto_provision_users}
              aria-label="Enable JIT provisioning"
              disabled={!canManage}
              onClick={() => setForm((prev) => ({ ...prev, auto_provision_users: !prev.auto_provision_users }))}
              className={`relative inline-flex shrink-0 h-5 w-9 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                form.auto_provision_users ? "bg-primary" : "bg-sunken border border-border"
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-surface transition-transform ${
                  form.auto_provision_users ? "translate-x-5" : "translate-x-1"
                }`}
              />
            </button>
            <div className="flex flex-col">
              <span className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">
                Enable JIT (just-in-time) provisioning
              </span>
              <span className="text-xs text-muted">
                Automatically create and sync user accounts from Microsoft Graph on first SSO sign-in.
              </span>
            </div>
          </label>

          <label className="flex items-center space-x-3 cursor-pointer group">
            <button
              type="button"
              role="switch"
              aria-checked={form.force_sso}
              aria-label="Force SSO"
              disabled={!canManage}
              onClick={() => setForm((prev) => ({ ...prev, force_sso: !prev.force_sso }))}
              className={`relative inline-flex shrink-0 h-5 w-9 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                form.force_sso ? "bg-danger-solid" : "bg-sunken border border-border"
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-surface transition-transform ${
                  form.force_sso ? "translate-x-5" : "translate-x-1"
                }`}
              />
            </button>
            <div className="flex flex-col">
              <span className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">
                Force SSO (disable password login)
              </span>
              <span className="text-xs text-muted">
                Require Microsoft Entra SSO for all sign-ins across the organization.
              </span>
            </div>
          </label>
        </div>

        {form.auto_provision_users && (
          <div className="p-3.5 rounded-lg bg-info-soft border border-info-border text-info-text flex items-start space-x-3">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed">
              On every Microsoft login (and via &ldquo;Sync User Profiles Now&rdquo; / user edit &ldquo;Fetch from Microsoft&rdquo;), Microsoft Graph directory fields and profile photos are synced as-is into User Master without altering assigned RBAC roles or module access.
            </p>
          </div>
        )}

        {canManage && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
            <AppButton
              type="submit"
              variant="primary"
              disabled={busy}
              className="min-h-11 sm:min-h-9"
              leftIcon={<Save className="w-4 h-4" />}
            >
              {saving ? "Saving..." : "Save Configuration"}
            </AppButton>
          </div>
        )}
      </div>
    </form>
  );
}
