"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  Building2,
  Copy,
  FileCode2,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { confirmAction } from "@/components/ui/feedback/confirm";
import {
  createOutboundWebhookAction,
  createScimTokenAction,
  deleteOutboundWebhookAction,
  getTenantSettingsOverviewAction,
  revokeScimTokenAction,
  testOutboundWebhookAction,
  toggleOutboundWebhookAction,
  updateTenantSettingsAction,
  type ScimTokenSummary,
  type WebhookDeliverySummary,
  type WebhookSummary,
} from "@/lib/actions/tenant-governance";

const SUPPORTED_WEBHOOK_EVENTS = [
  "drawing.gfc_released",
  "budget.version_approved",
  "amc.expiring",
  "ticket.sla_breached",
  "task.completed",
  "system.ping",
];

const TIMEZONE_OPTIONS = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
];

export default function OrganizationSettingsClient() {
  const [loading, setLoading] = useState(true);
  const [savingOrg, setSavingOrg] = useState(false);

  const [name, setName] = useState("Chandak Group");
  const [brandName, setBrandName] = useState("Chandak Workspace");
  const [siteUrl, setSiteUrl] = useState("https://chandakgroup.tech");
  const [supportEmail, setSupportEmail] = useState("notifications@chandakgroup.tech");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [locale, setLocale] = useState("en-IN");
  const [currency, setCurrency] = useState("INR");
  const [domainsInput, setDomainsInput] = useState("chandakgroup.tech");

  const [webhooks, setWebhooks] = useState<WebhookSummary[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliverySummary[]>([]);
  const [scimTokens, setScimTokens] = useState<ScimTokenSummary[]>([]);

  const [hookName, setHookName] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    "drawing.gfc_released",
    "budget.version_approved",
  ]);
  const [newHookSecret, setNewHookSecret] = useState<string | null>(null);

  const [scimLabel, setScimLabel] = useState("");
  const [newScimToken, setNewScimToken] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    const res = await getTenantSettingsOverviewAction();
    if (!res.success || !res.tenant) {
      toast.error(res.error || "Failed to load organization settings");
      setLoading(false);
      return;
    }

    setName(res.tenant.name);
    setBrandName(res.tenant.brandName);
    setSiteUrl(res.tenant.siteUrl);
    setSupportEmail(res.tenant.supportEmail);
    setTimezone(res.tenant.timezone);
    setLocale(res.tenant.locale);
    setCurrency(res.tenant.currency);
    setDomainsInput((res.tenant.allowedDomains || []).join(", "));
    setWebhooks(res.webhooks || []);
    setDeliveries(res.deliveries || []);
    setScimTokens(res.scimTokens || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOrg(true);
    const allowedDomains = domainsInput
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const res = await updateTenantSettingsAction({
      name,
      brandName,
      siteUrl,
      supportEmail,
      timezone,
      locale,
      currency,
      allowedDomains,
    });
    setSavingOrg(false);

    if (!res.success) {
      toast.error(res.error || "Failed to update settings");
      return;
    }
    toast.success("Organization configuration saved");
    await loadOverview();
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createOutboundWebhookAction({
      name: hookName,
      targetUrl: hookUrl,
      eventTypes: selectedEvents,
    });
    if (!res.success) {
      toast.error(res.error || "Failed to add webhook");
      return;
    }
    setHookName("");
    setHookUrl("");
    setNewHookSecret(res.signingSecretOnce || null);
    toast.success("Webhook created");
    await loadOverview();
  };

  const handleToggleWebhook = async (id: string, currentActive: boolean) => {
    const res = await toggleOutboundWebhookAction(id, !currentActive);
    if (!res.success) {
      toast.error(res.error || "Failed to update webhook");
      return;
    }
    await loadOverview();
  };

  const handleDeleteWebhook = async (id: string, label: string) => {
    const ok = await confirmAction({
      title: "Delete webhook",
      description: `Remove outbound webhook "${label}"?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    const res = await deleteOutboundWebhookAction(id);
    if (!res.success) {
      toast.error(res.error || "Failed to delete webhook");
      return;
    }
    toast.success("Webhook removed");
    await loadOverview();
  };

  const handleTestWebhooks = async () => {
    const res = await testOutboundWebhookAction();
    if (!res.success) {
      toast.error(res.error || "Failed to dispatch test ping");
      return;
    }
    toast.success(`Dispatched: ${res.delivered || 0} delivered, ${res.failed || 0} failed`);
    await loadOverview();
  };

  const handleCreateScimToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createScimTokenAction(scimLabel);
    if (!res.success) {
      toast.error(res.error || "Failed to issue SCIM token");
      return;
    }
    setScimLabel("");
    setNewScimToken(res.tokenOnce || null);
    toast.success("SCIM bearer token issued");
    await loadOverview();
  };

  const handleRevokeScimToken = async (id: string, label: string) => {
    const ok = await confirmAction({
      title: "Revoke SCIM token",
      description: `Revoke token "${label}"? Directory sync integrations using it will stop working.`,
      confirmLabel: "Revoke",
      tone: "danger",
    });
    if (!ok) return;
    const res = await revokeScimTokenAction(id);
    if (!res.success) {
      toast.error(res.error || "Failed to revoke token");
      return;
    }
    toast.success("SCIM token revoked");
    await loadOverview();
  };

  const copyText = (val: string) => {
    navigator.clipboard.writeText(val).then(
      () => toast.success("Copied to clipboard"),
      () => toast.error("Unable to copy")
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-[260px] items-center justify-center">
        <ChandakLoader />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AppCard>
        <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <AppCardTitle className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-accent-soft-text" />
            <span>Tenant Profile & Locale</span>
          </AppCardTitle>
          <a
            href="/api/openapi.json"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-surface-hover"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            OpenAPI 3.1 Spec
          </a>
        </AppCardHeader>
        <AppCardContent>
          <form onSubmit={handleSaveOrg} className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Organization Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Workspace Brand Name</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                required
                className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Primary Site URL</label>
              <input
                type="url"
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
                required
                className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Support / System Email</label>
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Timezone (IANA)</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Locale</label>
                <input
                  type="text"
                  value={locale}
                  onChange={(e) => setLocale(e.target.value)}
                  placeholder="en-IN"
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Currency (ISO)</label>
                <input
                  type="text"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  maxLength={3}
                  placeholder="INR"
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-muted">
                Allowed Corporate Domains (comma-separated)
              </label>
              <input
                type="text"
                value={domainsInput}
                onChange={(e) => setDomainsInput(e.target.value)}
                className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2 md:col-span-2">
              <AppButton type="submit" isLoading={savingOrg} leftIcon={<Save className="h-4 w-4" />}>
                Save Organization Settings
              </AppButton>
            </div>
          </form>
        </AppCardContent>
      </AppCard>

      <AppCard>
        <AppCardHeader>
          <AppCardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-accent-soft-text" />
            <span>SCIM 2.0 Directory Provisioning</span>
          </AppCardTitle>
        </AppCardHeader>
        <AppCardContent className="space-y-4">
          <div className="space-y-1.5 rounded border border-border bg-sunken p-3 text-xs text-muted">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                Entra SCIM Tenant URL (Base URL):{" "}
                <code className="break-all font-semibold text-foreground">{siteUrl}/api/scim/v2</code>
              </div>
              <AppButton
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => copyText(`${siteUrl}/api/scim/v2`)}
                leftIcon={<Copy className="h-3.5 w-3.5" />}
              >
                Copy Tenant URL
              </AppButton>
            </div>
            <div className="min-w-0">
              Users Endpoint: <code className="break-all text-foreground">{siteUrl}/api/scim/v2/Users</code>
            </div>
            <div className="min-w-0">
              Groups Endpoint: <code className="break-all text-foreground">{siteUrl}/api/scim/v2/Groups</code>
            </div>
          </div>

          {newScimToken && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-success-border bg-success-soft p-3 text-xs text-success-text">
              <div className="min-w-0 break-all font-mono">{newScimToken}</div>
              <AppButton
                size="sm"
                variant="secondary"
                onClick={() => copyText(newScimToken)}
                leftIcon={<Copy className="h-3.5 w-3.5" />}
              >
                Copy Token (Shown Once)
              </AppButton>
            </div>
          )}

          <form onSubmit={handleCreateScimToken} className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <label className="mb-1 block text-xs font-medium text-muted">New Token Label</label>
              <input
                type="text"
                value={scimLabel}
                onChange={(e) => setScimLabel(e.target.value)}
                placeholder="Okta Production / Azure Entra SCIM"
                required
                className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
              />
            </div>
            <AppButton type="submit" leftIcon={<Plus className="h-4 w-4" />}>
              Issue SCIM Token
            </AppButton>
          </form>

          {scimTokens.length > 0 && (
            <div className="divide-y divide-border rounded border border-border">
              {scimTokens.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">{t.label}</div>
                    <div className="text-xs text-muted">
                      Prefix: <code>{t.token_prefix}...</code> · Last used:{" "}
                      {t.last_used_at ? new Date(t.last_used_at).toLocaleString() : "Never"}
                    </div>
                  </div>
                  <AppButton
                    size="sm"
                    variant="destructive"
                    onClick={() => handleRevokeScimToken(t.id, t.label)}
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  >
                    Revoke
                  </AppButton>
                </div>
              ))}
            </div>
          )}
        </AppCardContent>
      </AppCard>

      <AppCard>
        <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <AppCardTitle className="flex items-center gap-2">
            <Webhook className="h-4 w-4 text-accent-soft-text" />
            <span>Signed Outbound Webhooks</span>
          </AppCardTitle>
          <div className="flex flex-wrap gap-2">
            <AppButton
              size="sm"
              variant="secondary"
              onClick={handleTestWebhooks}
              leftIcon={<Send className="h-3.5 w-3.5" />}
            >
              Send Ping
            </AppButton>
            <AppButton
              size="sm"
              variant="ghost"
              onClick={loadOverview}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </AppButton>
          </div>
        </AppCardHeader>
        <AppCardContent className="space-y-4">
          {newHookSecret && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-success-border bg-success-soft p-3 text-xs text-success-text">
              <div className="min-w-0 break-all font-mono">
                Signing Secret (HMAC-SHA256): {newHookSecret}
              </div>
              <AppButton
                size="sm"
                variant="secondary"
                onClick={() => copyText(newHookSecret)}
                leftIcon={<Copy className="h-3.5 w-3.5" />}
              >
                Copy Secret
              </AppButton>
            </div>
          )}

          <form onSubmit={handleCreateWebhook} className="space-y-3 rounded border border-border p-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Subscription Name</label>
                <input
                  type="text"
                  value={hookName}
                  onChange={(e) => setHookName(e.target.value)}
                  placeholder="ERP Sync Endpoint"
                  required
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Target HTTPS URL</label>
                <input
                  type="url"
                  value={hookUrl}
                  onChange={(e) => setHookUrl(e.target.value)}
                  placeholder="https://erp.example.com/webhooks/chandak"
                  required
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              {SUPPORTED_WEBHOOK_EVENTS.map((ev) => {
                const checked = selectedEvents.includes(ev);
                return (
                  <label key={ev} className="inline-flex items-center gap-1.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedEvents((prev) =>
                          e.target.checked ? [...prev, ev] : prev.filter((item) => item !== ev)
                        )
                      }
                    />
                    <code>{ev}</code>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end">
              <AppButton type="submit" leftIcon={<Plus className="h-4 w-4" />}>
                Add Webhook
              </AppButton>
            </div>
          </form>

          {webhooks.length > 0 && (
            <div className="divide-y divide-border rounded border border-border">
              {webhooks.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                      <span>{h.name}</span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                          h.is_active
                            ? "border-success-border bg-success-soft text-success-text"
                            : "border-border bg-sunken text-muted"
                        }`}
                      >
                        {h.is_active ? "Active" : "Paused"}
                      </span>
                    </div>
                    <div className="truncate text-xs text-muted">{h.target_url}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {h.event_types.map((ev) => (
                        <code key={ev} className="rounded bg-sunken px-1.5 py-0.5 text-[11px] text-muted">
                          {ev}
                        </code>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <AppButton
                      size="sm"
                      variant="secondary"
                      onClick={() => handleToggleWebhook(h.id, h.is_active)}
                    >
                      {h.is_active ? "Pause" : "Enable"}
                    </AppButton>
                    <AppButton
                      size="sm"
                      variant="destructive"
                      onClick={() => handleDeleteWebhook(h.id, h.name)}
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      Delete
                    </AppButton>
                  </div>
                </div>
              ))}
            </div>
          )}

          {deliveries.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-muted">Recent Deliveries</div>
              <div className="divide-y divide-border rounded border border-border">
                {deliveries.slice(0, 8).map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-medium ${
                          d.status === "DELIVERED"
                            ? "bg-success-soft text-success-text"
                            : "bg-danger-soft text-danger-text"
                        }`}
                      >
                        {d.status} {d.response_status ? `(${d.response_status})` : ""}
                      </span>
                      <code>{d.event_type}</code>
                    </div>
                    <span className="text-muted">{new Date(d.created_at).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </AppCardContent>
      </AppCard>
    </div>
  );
}
