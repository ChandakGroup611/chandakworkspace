"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  CheckCircle2,
  AlertTriangle,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
  AppTableHead,
  AppTableHeader,
  AppTableRow,
} from "@/components/ui/AppTable";
import { useConfirmDialog } from "@/components/ui/useConfirmDialog";
import { usePermissions } from "@/hooks/usePermissions";
import ChandakLoader from "@/components/ui/ChandakLoader";
import IdentityProviderForm from "@/components/settings/IdentityProviderForm";
import { formatTenantDate } from "@/lib/utils/date-utils";
import {
  DEFAULT_SAML_CLAIMS,
  type SamlAuditLogEntry,
  type SamlClaimMapping,
  type SamlConfigPublicState,
  type SamlDefaultAuthMethod,
  type SamlSpEndpoints,
  type SamlValidationReport,
} from "@/lib/auth/saml-config";
import {
  disableSamlConfigAction,
  exportSamlSpMetadataAction,
  exportSamlVendorHandoffAction,
  getSamlConfigAction,
  parseSamlMetadataAction,
  saveSamlConfigAction,
  validateSamlConfigAction,
} from "@/lib/actions/saml-identity";

type WorkspaceTab =
  | "overview"
  | "oidc"
  | "sp"
  | "entra"
  | "requirements"
  | "logs";

const INITIAL_STATE: SamlConfigPublicState = {
  samlEnabled: false,
  preserveMicrosoft365Sso: true,
  identityProvider: "MICROSOFT_ENTRA_ID",
  protocol: "SAML 2.0",
  defaultAuthMethod: "OIDC_MICROSOFT_365",
  enterpriseAppName: "Chandak Workspace ERP",
  idpEntityId: "",
  idpLoginUrl: "",
  idpLogoutUrl: "",
  federationMetadataUrl: "",
  hasTenantId: false,
  hasFederationMetadataXml: false,
  hasPrimaryCertificate: false,
  hasSecondaryCertificate: false,
  primaryCertInfo: null,
  secondaryCertInfo: null,
  assignedScopeNote: "",
  conditionalAccessConfirmed: false,
  testUserEmail: "",
  claims: DEFAULT_SAML_CLAIMS,
  lastValidatedAt: null,
  lastValidationOk: null,
  lastValidationSummary: null,
  lastSuccessfulSamlAuthAt: null,
  lastFailedSamlAuthAt: null,
  lastFailureReason: null,
  updatedAt: null,
  updatedByName: null,
};

function SealedChip({ sealed }: { sealed: boolean }) {
  if (!sealed) {
    return <AppBadge variant="neutral" size="sm">Not set</AppBadge>;
  }
  return (
    <AppBadge variant="success" size="sm">
      <Lock className="h-3 w-3" />
      Sealed
    </AppBadge>
  );
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function SsoSamlWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [parsingXml, setParsingXml] = useState(false);

  const [spEndpoints, setSpEndpoints] = useState<SamlSpEndpoints | null>(null);
  const [spMetadataXml, setSpMetadataXml] = useState("");
  const [oidcActive, setOidcActive] = useState(true);
  const [logs, setLogs] = useState<SamlAuditLogEntry[]>([]);
  const [validation, setValidation] = useState<SamlValidationReport | null>(null);

  const [state, setState] = useState<SamlConfigPublicState>(INITIAL_STATE);
  const [tenantIdInput, setTenantIdInput] = useState("");
  const [primaryCertInput, setPrimaryCertInput] = useState("");
  const [secondaryCertInput, setSecondaryCertInput] = useState("");
  const [metadataXmlInput, setMetadataXmlInput] = useState("");

  const [askConfirm, confirmDialog] = useConfirmDialog();
  const { hasPermission, roleCode } = usePermissions();
  const isSuper = roleCode?.toUpperCase() === "SUPER_ADMIN";
  const canManage =
    isSuper ||
    hasPermission("SETTINGS_IDENTITY_MANAGE") ||
    hasPermission("SYSTEM_SETTINGS_MANAGE");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSamlConfigAction();
      if (res.success) {
        if (res.spEndpoints) setSpEndpoints(res.spEndpoints);
        if (res.spMetadataXml) setSpMetadataXml(res.spMetadataXml);
        if (res.config) setState(res.config);
        setOidcActive(Boolean(res.oidcActive));
        setLogs(res.logs || []);
      } else {
        toast.error(res.error || "Could not load SSO & SAML settings.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const copyValue = async (label: string, value?: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Copy failed — copy manually from the field.");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await saveSamlConfigAction({
        samlEnabled: state.samlEnabled,
        preserveMicrosoft365Sso: state.preserveMicrosoft365Sso,
        defaultAuthMethod: state.defaultAuthMethod,
        enterpriseAppName: state.enterpriseAppName,
        tenantId: tenantIdInput,
        idpEntityId: state.idpEntityId,
        idpLoginUrl: state.idpLoginUrl,
        idpLogoutUrl: state.idpLogoutUrl,
        federationMetadataUrl: state.federationMetadataUrl,
        federationMetadataXml: metadataXmlInput,
        primaryCertificatePem: primaryCertInput,
        secondaryCertificatePem: secondaryCertInput,
        assignedScopeNote: state.assignedScopeNote,
        conditionalAccessConfirmed: state.conditionalAccessConfirmed,
        testUserEmail: state.testUserEmail,
        claims: state.claims,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to save SAML configuration.");
        return;
      }

      toast.success("SAML configuration encrypted and saved cleanly.");
      setTenantIdInput("");
      setPrimaryCertInput("");
      setSecondaryCertInput("");
      setMetadataXmlInput("");
      if (res.config) setState(res.config);
      if (res.validation) setValidation(res.validation);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const handleValidate = async () => {
    setValidating(true);
    try {
      const res = await validateSamlConfigAction();
      if (!res.success || !res.validation) {
        toast.error(res.error || "Validation failed.");
        return;
      }
      setValidation(res.validation);
      if (res.config) setState(res.config);
      toast.info(res.validation.summary);
      await loadAll();
    } finally {
      setValidating(false);
    }
  };

  const handleParseMetadataXml = async (xmlText: string) => {
    if (!xmlText.trim()) {
      toast.error("Paste or upload Entra Federation Metadata XML first.");
      return;
    }
    setParsingXml(true);
    try {
      const res = await parseSamlMetadataAction(xmlText);
      if (!res.success) {
        toast.error(res.error || "Could not extract Entra values from XML.");
        return;
      }

      setState((prev) => ({
        ...prev,
        idpEntityId: res.idpEntityId || prev.idpEntityId,
        idpLoginUrl: res.idpLoginUrl || prev.idpLoginUrl,
        idpLogoutUrl: res.idpLogoutUrl || prev.idpLogoutUrl,
      }));
      if (res.primaryCertificatePem) setPrimaryCertInput(res.primaryCertificatePem);
      if (res.secondaryCertificatePem) setSecondaryCertInput(res.secondaryCertificatePem);
      toast.success("Parsed Entity ID, Login URL, and signing certificate from XML. Click Save SAML configuration to store.");
    } finally {
      setParsingXml(false);
    }
  };

  const handleDisableSaml = async () => {
    const confirmed = await askConfirm({
      title: "Disable SAML 2.0 authentication?",
      description:
        "This turns off SAML 2.0 and sets Microsoft 365 OIDC as the default sign-in method. Existing Microsoft 365 SSO, users, and permissions remain completely intact.",
      confirmLabel: "Disable SAML",
      tone: "danger",
    });
    if (!confirmed) return;

    const res = await disableSamlConfigAction();
    if (!res.success) {
      toast.error(res.error || "Failed to disable SAML.");
      return;
    }
    if (res.config) setState(res.config);
    toast.success("SAML disabled safely; Microsoft 365 OIDC remains active.");
    await loadAll();
  };

  const handleDownloadSpMetadata = async () => {
    const res = await exportSamlSpMetadataAction();
    if (!res.success || !res.xml) {
      toast.error(res.error || "Could not generate SP Metadata XML.");
      return;
    }
    triggerFileDownload(res.filename || "chandak-workspace-sp-metadata.xml", res.xml, "application/xml;charset=utf-8");
    toast.success("SP Metadata XML downloaded");
    await loadAll();
  };

  const handleDownloadVendorHandoff = async (format: "md" | "csv") => {
    const res = await exportSamlVendorHandoffAction(format);
    if (!res.success || !res.content) {
      toast.error(res.error || "Could not generate vendor handoff file.");
      return;
    }
    triggerFileDownload(
      res.filename || `Chandak_Workspace_SAML_Vendor_Handoff.${format}`,
      res.content,
      res.mimeType || "text/plain;charset=utf-8"
    );
    toast.success(`Vendor handoff (${format.toUpperCase()}) downloaded`);
  };

  const handleTestSamlReadiness = async () => {
    await handleValidate();
    setActiveTab("overview");
  };

  if (loading) {
    return (
      <div className="py-14 flex items-center justify-center">
        <ChandakLoader />
      </div>
    );
  }

  const busy = saving || validating || parsingXml;
  const certInfo = state.primaryCertInfo;
  const certBadge = !state.hasPrimaryCertificate
    ? { label: "Waiting for vendor", variant: "neutral" as const }
    : !certInfo?.valid || certInfo.isExpired
    ? { label: "Invalid / Expired", variant: "danger" as const }
    : certInfo.isExpiringSoon
    ? { label: `Expiring in ${certInfo.daysRemaining}d`, variant: "warning" as const }
    : { label: "SHA-256 valid", variant: "success" as const };

  const samlStatusBadge = state.samlEnabled
    ? { label: state.lastValidationOk ? "Enabled · Configured" : "Enabled · Incomplete", variant: state.lastValidationOk ? ("success" as const) : ("warning" as const) }
    : state.hasPrimaryCertificate || state.idpLoginUrl
    ? { label: "Standby · Ready to test", variant: "info" as const }
    : { label: "Standby · Awaiting vendor", variant: "neutral" as const };

  const tabItems: { id: WorkspaceTab; label: string }[] = [
    { id: "overview", label: "General & status" },
    { id: "oidc", label: "Microsoft 365 OIDC" },
    { id: "sp", label: "Service provider (SP)" },
    { id: "entra", label: "Microsoft Entra ID (SAML)" },
    { id: "requirements", label: "Entra admin requirements" },
    { id: "logs", label: `Auth logs (${logs.length})` },
  ];

  const updateClaim = (field: keyof SamlClaimMapping, value: string) => {
    setState((prev) => ({
      ...prev,
      claims: { ...prev.claims, [field]: value },
    }));
  };

  return (
    <div className="space-y-6">
      {confirmDialog}

      {/* Top quick actions bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AppBadge variant={samlStatusBadge.variant} size="md">
            {samlStatusBadge.label}
          </AppBadge>
          <AppBadge variant={oidcActive ? "success" : "warning"} size="md">
            Microsoft 365 OIDC: {oidcActive ? "Active & preserved" : "Inactive"}
          </AppBadge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppButton
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={handleValidate}
            leftIcon={<RefreshCw className={`h-4 w-4 ${validating ? "animate-spin" : ""}`} />}
          >
            {validating ? "Validating..." : "Validate configuration"}
          </AppButton>
          <AppButton
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={handleDownloadSpMetadata}
            leftIcon={<Download className="h-4 w-4" />}
          >
            Download SP metadata XML
          </AppButton>
          <AppButton
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={handleTestSamlReadiness}
            leftIcon={<Play className="h-4 w-4" />}
          >
            Test SAML readiness
          </AppButton>
          {canManage && (
            <AppButton
              type="button"
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={handleSave}
              leftIcon={<Save className="h-4 w-4" />}
            >
              {saving ? "Saving..." : "Save SAML configuration"}
            </AppButton>
          )}
        </div>
      </div>

      {/* Dashboard summary tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <AppCard>
          <AppCardContent className="pt-4">
            <div className="text-[12px] font-medium text-muted">SAML 2.0 status</div>
            <div className="mt-1.5 flex items-center gap-2">
              <AppBadge variant={samlStatusBadge.variant} size="sm">{samlStatusBadge.label}</AppBadge>
            </div>
            <div className="mt-1.5 text-[12px] text-subtle truncate">
              {state.enterpriseAppName || "Chandak Workspace ERP"}
            </div>
          </AppCardContent>
        </AppCard>

        <AppCard>
          <AppCardContent className="pt-4">
            <div className="text-[12px] font-medium text-muted">Existing M365 SSO (OIDC)</div>
            <div className="mt-1.5 flex items-center gap-2">
              <AppBadge variant={state.preserveMicrosoft365Sso ? "success" : "warning"} size="sm">
                {state.preserveMicrosoft365Sso ? "Protected & active" : "Marked optional"}
              </AppBadge>
            </div>
            <div className="mt-1.5 text-[12px] text-subtle">
              Continues unchanged until SAML cutover
            </div>
          </AppCardContent>
        </AppCard>

        <AppCard>
          <AppCardContent className="pt-4">
            <div className="text-[12px] font-medium text-muted">Signing certificate</div>
            <div className="mt-1.5 flex items-center gap-2">
              <AppBadge variant={certBadge.variant} size="sm">{certBadge.label}</AppBadge>
            </div>
            <div className="mt-1.5 text-[12px] text-subtle tabular-nums">
              Expiry: {certInfo?.validTo ? formatTenantDate(certInfo.validTo) : "Not uploaded"}
            </div>
          </AppCardContent>
        </AppCard>

        <AppCard>
          <AppCardContent className="pt-4">
            <div className="text-[12px] font-medium text-muted">Last validation / auth</div>
            <div className="mt-1 text-[14px] font-semibold text-foreground tabular-nums">
              {state.lastValidatedAt ? formatTenantDate(state.lastValidatedAt, { withTime: true }) : "Not run yet"}
            </div>
            <div className="mt-1 text-[12px] text-subtle truncate">
              {state.lastFailureReason
                ? `Last error: ${state.lastFailureReason}`
                : state.lastSuccessfulSamlAuthAt
                ? `Last SAML login: ${formatTenantDate(state.lastSuccessfulSamlAuthAt)}`
                : "No live SAML login attempts yet"}
            </div>
          </AppCardContent>
        </AppCard>
      </div>

      {/* Horizontal scrollable tab strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border pb-2" role="tablist" aria-label="SSO and SAML sections">
        {tabItems.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <AppButton
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              size="sm"
              variant={isActive ? "primary" : "ghost"}
              className="shrink-0"
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </AppButton>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & GENERAL SETTINGS */}
      {activeTab === "overview" && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-info-border bg-info-soft p-3.5 text-[13px] text-info-text">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>Microsoft 365 OIDC protection active:</strong> Save and validate SAML parameters here at any time. Your existing Microsoft Entra OIDC SSO and Email+Password login stay live alongside SAML until an approved cutover.
            </div>
          </div>

          {validation && (
            <AppCard>
              <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <AppCardTitle>Validation check results</AppCardTitle>
                <span className="text-[12px] text-muted tabular-nums">
                  Checked {formatTenantDate(validation.checkedAt, { withTime: true })}
                </span>
              </AppCardHeader>
              <AppCardContent className="space-y-2.5">
                <p className="text-[13px] font-medium text-foreground">{validation.summary}</p>
                <div className="divide-y divide-border rounded-lg border border-border">
                  {validation.checks.map((c) => (
                    <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
                      <div className="flex items-center gap-2 font-medium text-foreground">
                        {c.status === "pass" ? (
                          <CheckCircle2 className="h-4 w-4 text-success-text shrink-0" />
                        ) : c.status === "fail" ? (
                          <ShieldAlert className="h-4 w-4 text-danger-text shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-warning-text shrink-0" />
                        )}
                        <span>{c.label}</span>
                      </div>
                      <span className="text-[12.5px] text-subtle">{c.detail}</span>
                    </div>
                  ))}
                </div>
              </AppCardContent>
            </AppCard>
          )}

          <AppCard>
            <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <AppCardTitle>General SSO &amp; SAML settings</AppCardTitle>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  Protocol preference, fallback preservation, and identity linking policy.
                </p>
              </div>
              {canManage && state.samlEnabled && (
                <AppButton
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleDisableSaml}
                  leftIcon={<ShieldAlert className="h-4 w-4" />}
                >
                  Disable SAML
                </AppButton>
              )}
            </AppCardHeader>
            <AppCardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="saml-enable-select" className="block text-[13px] font-medium text-subtle">
                    Enable SAML 2.0 SSO
                  </label>
                  <select
                    id="saml-enable-select"
                    disabled={!canManage}
                    value={state.samlEnabled ? "enabled" : "standby"}
                    onChange={(e) => setState((p) => ({ ...p, samlEnabled: e.target.value === "enabled" }))}
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-base sm:text-sm text-foreground focus:outline-none focus:border-border-active"
                  >
                    <option value="standby">Standby (Store details safely; OIDC active)</option>
                    <option value="enabled">Enabled (Live on /login &amp; /api/auth/saml/login)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-preserve-oidc" className="block text-[13px] font-medium text-subtle">
                    Preserve existing Microsoft 365 SSO (OIDC)
                  </label>
                  <select
                    id="saml-preserve-oidc"
                    disabled={!canManage}
                    value={state.preserveMicrosoft365Sso ? "yes" : "no"}
                    onChange={(e) => setState((p) => ({ ...p, preserveMicrosoft365Sso: e.target.value === "yes" }))}
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-base sm:text-sm text-foreground focus:outline-none focus:border-border-active"
                  >
                    <option value="yes">Enabled (Keep Microsoft 365 OIDC active alongside SAML)</option>
                    <option value="no">Prefer SAML only after approved cutover</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-idp-provider" className="block text-[13px] font-medium text-subtle">
                    Identity provider
                  </label>
                  <input
                    id="saml-idp-provider"
                    readOnly
                    value="Microsoft Entra ID (Azure AD)"
                    className="h-10 w-full rounded-lg border border-input bg-sunken px-3 text-sm text-subtle"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-protocol" className="block text-[13px] font-medium text-subtle">
                    Authentication protocol
                  </label>
                  <input
                    id="saml-protocol"
                    readOnly
                    value="SAML 2.0 (HTTP-Redirect AuthnRequest / HTTP-POST ACS)"
                    className="h-10 w-full rounded-lg border border-input bg-sunken px-3 text-sm text-subtle"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-default-method" className="block text-[13px] font-medium text-subtle">
                    Default authentication method
                  </label>
                  <select
                    id="saml-default-method"
                    disabled={!canManage}
                    value={state.defaultAuthMethod}
                    onChange={(e) =>
                      setState((p) => ({ ...p, defaultAuthMethod: e.target.value as SamlDefaultAuthMethod }))
                    }
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-base sm:text-sm text-foreground focus:outline-none focus:border-border-active"
                  >
                    <option value="OIDC_MICROSOFT_365">Single Microsoft button uses OIDC (SAML ready on /api/auth/saml/login)</option>
                    <option value="SAML_ENTRA_ID">Single Microsoft button uses SAML 2.0 (Entra cutover)</option>
                    <option value="BOTH_VISIBLE">Show two buttons on /login (OIDC + SAML — pilot only)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-role-guard" className="block text-[13px] font-medium text-subtle">
                    User linking &amp; RBAC preservation
                  </label>
                  <input
                    id="saml-role-guard"
                    readOnly
                    value="Match Tenant ID + Entra OID -> Email fallback · Never grants auto-admin"
                    className="h-10 w-full rounded-lg border border-input bg-sunken px-3 text-sm text-subtle"
                  />
                </div>
              </div>

              {state.updatedAt && (
                <div className="border-t border-border pt-3 text-[12px] text-muted tabular-nums">
                  Last saved on {formatTenantDate(state.updatedAt, { withTime: true })}
                  {state.updatedByName ? ` by ${state.updatedByName}` : ""}.
                </div>
              )}
            </AppCardContent>
          </AppCard>
        </div>
      )}

      {/* TAB 2: EXISTING MICROSOFT 365 OIDC & GRAPH SYNC */}
      {activeTab === "oidc" && <IdentityProviderForm />}

      {/* TAB 3: SERVICE PROVIDER (SP) DETAILS & XML */}
      {activeTab === "sp" && spEndpoints && (
        <AppCard>
          <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <AppCardTitle>Service provider (SP) configuration</AppCardTitle>
              <p className="mt-0.5 text-[12.5px] text-muted">
                Share these Chandak Workspace endpoints with your Microsoft Entra ID administrator.
              </p>
            </div>
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadSpMetadata}
              leftIcon={<FileCode2 className="h-4 w-4" />}
            >
              Download SP metadata XML
            </AppButton>
          </AppCardHeader>
          <AppCardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { label: "SP Entity ID (Identifier)", val: spEndpoints.entityId },
                { label: "Assertion Consumer Service (ACS / Reply URL)", val: spEndpoints.acsUrl },
                { label: "Application Sign-on URL (SP-initiated)", val: spEndpoints.loginUrl },
                { label: "Application Logout URL (optional)", val: spEndpoints.logoutUrl },
              ].map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-subtle">{item.label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={item.val}
                      className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-sunken px-3 font-mono text-[12.5px] text-foreground"
                    />
                    <AppButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => copyValue(item.label, item.val)}
                      aria-label={`Copy ${item.label}`}
                      leftIcon={<Copy className="h-3.5 w-3.5" />}
                    >
                      Copy
                    </AppButton>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[13px] font-medium text-subtle">
                  SP metadata XML (public descriptor, zero private keys)
                </label>
                <AppButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => copyValue("SP Metadata XML", spMetadataXml)}
                  leftIcon={<Copy className="h-3.5 w-3.5" />}
                >
                  Copy XML
                </AppButton>
              </div>
              <textarea
                readOnly
                rows={10}
                value={spMetadataXml}
                className="w-full rounded-lg border border-input bg-sunken p-3 font-mono text-[12px] text-foreground focus:outline-none"
              />
            </div>
          </AppCardContent>
        </AppCard>
      )}

      {/* TAB 4: MICROSOFT ENTRA ID (SAML VENDOR FEED FORM) */}
      {activeTab === "entra" && (
        <div className="space-y-4">
          <AppCard>
            <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <AppCardTitle>Quick import from Entra Federation Metadata XML</AppCardTitle>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  When your vendor sends the App Federation Metadata XML file, upload or paste it here to auto-fill Entity ID, Login URL, Logout URL, and Signing Certificate.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-foreground hover:bg-surface-hover">
                <Upload className="h-4 w-4 text-muted" />
                <span>Upload .xml file</span>
                <input
                  type="file"
                  accept=".xml,text/xml,application/xml"
                  disabled={!canManage}
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    setMetadataXmlInput(text);
                    await handleParseMetadataXml(text);
                    e.target.value = "";
                  }}
                />
              </label>
            </AppCardHeader>
            <AppCardContent className="space-y-3">
              <textarea
                rows={4}
                disabled={!canManage}
                value={metadataXmlInput}
                onChange={(e) => setMetadataXmlInput(e.target.value)}
                placeholder={
                  state.hasFederationMetadataXml
                    ? "Federation Metadata XML is sealed on server — paste new XML only to replace or re-import."
                    : "Paste Microsoft Entra ID Federation Metadata XML here..."
                }
                className="w-full rounded-lg border border-input bg-surface p-3 font-mono text-[12px] text-foreground focus:outline-none focus:border-border-active"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12px] text-muted">
                  <SealedChip sealed={state.hasFederationMetadataXml} />
                  <span>Metadata XML is sealed with AES-256-GCM when saved.</span>
                </div>
                {canManage && (
                  <AppButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || !metadataXmlInput.trim()}
                    onClick={() => handleParseMetadataXml(metadataXmlInput)}
                    leftIcon={<FileCode2 className="h-4 w-4" />}
                  >
                    {parsingXml ? "Parsing..." : "Parse metadata XML"}
                  </AppButton>
                )}
              </div>
            </AppCardContent>
          </AppCard>

          <AppCard>
            <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <AppCardTitle>Microsoft Entra ID configuration fields</AppCardTitle>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  Feed the details returned by your Microsoft Entra ID vendor/administrator below and save.
                </p>
              </div>
              <AppBadge variant="success" size="sm">
                <Lock className="h-3 w-3" />
                Secrets encrypted at rest
              </AppBadge>
            </AppCardHeader>
            <AppCardContent className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="saml-tenant-id" className="text-[13px] font-medium text-subtle">
                      Microsoft Entra Tenant ID (GUID)
                    </label>
                    <SealedChip sealed={state.hasTenantId} />
                  </div>
                  <input
                    id="saml-tenant-id"
                    type="password"
                    autoComplete="new-password"
                    disabled={!canManage}
                    value={tenantIdInput}
                    onChange={(e) => setTenantIdInput(e.target.value)}
                    placeholder={
                      state.hasTenantId ? "Sealed on server — enter only to replace" : "Enter Microsoft Entra Tenant ID"
                    }
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-base sm:text-sm text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-app-name" className="block text-[13px] font-medium text-subtle">
                    Enterprise application name
                  </label>
                  <input
                    id="saml-app-name"
                    disabled={!canManage}
                    value={state.enterpriseAppName}
                    onChange={(e) => setState((p) => ({ ...p, enterpriseAppName: e.target.value }))}
                    placeholder="e.g. Chandak Workspace ERP"
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-base sm:text-sm text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-idp-entity" className="block text-[13px] font-medium text-subtle">
                    Identity Provider Entity ID (Microsoft Entra Identifier)
                  </label>
                  <input
                    id="saml-idp-entity"
                    disabled={!canManage}
                    value={state.idpEntityId}
                    onChange={(e) => setState((p) => ({ ...p, idpEntityId: e.target.value }))}
                    placeholder="https://sts.windows.net/<tenant-id>/"
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 font-mono text-[13px] text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-idp-login" className="block text-[13px] font-medium text-subtle">
                    Identity Provider SAML Login URL
                  </label>
                  <input
                    id="saml-idp-login"
                    disabled={!canManage}
                    value={state.idpLoginUrl}
                    onChange={(e) => setState((p) => ({ ...p, idpLoginUrl: e.target.value }))}
                    placeholder="https://login.microsoftonline.com/<tenant-id>/saml2"
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 font-mono text-[13px] text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-idp-logout" className="block text-[13px] font-medium text-subtle">
                    Identity Provider SAML Logout URL (optional)
                  </label>
                  <input
                    id="saml-idp-logout"
                    disabled={!canManage}
                    value={state.idpLogoutUrl}
                    onChange={(e) => setState((p) => ({ ...p, idpLogoutUrl: e.target.value }))}
                    placeholder="https://login.microsoftonline.com/<tenant-id>/saml2"
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 font-mono text-[13px] text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-meta-url" className="block text-[13px] font-medium text-subtle">
                    App Federation Metadata XML URL (optional)
                  </label>
                  <input
                    id="saml-meta-url"
                    disabled={!canManage}
                    value={state.federationMetadataUrl}
                    onChange={(e) => setState((p) => ({ ...p, federationMetadataUrl: e.target.value }))}
                    placeholder="https://login.microsoftonline.com/<tenant>/federationmetadata/..."
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 font-mono text-[13px] text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-scope-note" className="block text-[13px] font-medium text-subtle">
                    Assigned users / Entra groups note
                  </label>
                  <input
                    id="saml-scope-note"
                    disabled={!canManage}
                    value={state.assignedScopeNote}
                    onChange={(e) => setState((p) => ({ ...p, assignedScopeNote: e.target.value }))}
                    placeholder="e.g. Chandak All Staff SG"
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-base sm:text-sm text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="saml-test-user" className="block text-[13px] font-medium text-subtle">
                    SAML pilot test user email (non-admin)
                  </label>
                  <input
                    id="saml-test-user"
                    type="email"
                    disabled={!canManage}
                    value={state.testUserEmail}
                    onChange={(e) => setState((p) => ({ ...p, testUserEmail: e.target.value }))}
                    placeholder="pilot.user@chandakgroup.com"
                    className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-base sm:text-sm text-foreground focus:outline-none focus:border-border-active"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-[13px] text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={state.conditionalAccessConfirmed}
                  onChange={(e) => setState((p) => ({ ...p, conditionalAccessConfirmed: e.target.checked }))}
                  className="h-4 w-4 rounded border-border"
                />
                <span>MFA and Microsoft Conditional Access rules verified for SP ACS redirect callback</span>
              </label>

              {/* X.509 Signing Certificates (Primary + Rotation Secondary) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="saml-cert-primary" className="text-[13px] font-medium text-subtle">
                      Primary signing certificate (Base64 PEM)
                    </label>
                    <SealedChip sealed={state.hasPrimaryCertificate} />
                  </div>
                  <textarea
                    id="saml-cert-primary"
                    rows={4}
                    disabled={!canManage}
                    value={primaryCertInput}
                    onChange={(e) => setPrimaryCertInput(e.target.value)}
                    placeholder={
                      state.hasPrimaryCertificate
                        ? "Sealed on server — paste PEM/Base64 only to replace"
                        : "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
                    }
                    className="w-full rounded-lg border border-input bg-surface p-3 font-mono text-[12px] text-foreground focus:outline-none focus:border-border-active"
                  />
                  {certInfo?.valid && (
                    <div className="rounded-md bg-sunken px-3 py-2 text-[12px] text-subtle space-y-0.5 tabular-nums">
                      <div>Expires: <strong className="text-foreground">{certInfo.validTo ? formatTenantDate(certInfo.validTo) : "—"}</strong> ({certInfo.daysRemaining ?? "?"} days left)</div>
                      <div className="truncate" title={certInfo.fingerprint256}>SHA-256: {certInfo.fingerprint256}</div>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="saml-cert-secondary" className="text-[13px] font-medium text-subtle">
                      Secondary / rotation certificate (optional)
                    </label>
                    <SealedChip sealed={state.hasSecondaryCertificate} />
                  </div>
                  <textarea
                    id="saml-cert-secondary"
                    rows={4}
                    disabled={!canManage}
                    value={secondaryCertInput}
                    onChange={(e) => setSecondaryCertInput(e.target.value)}
                    placeholder={
                      state.hasSecondaryCertificate
                        ? "Sealed on server — paste new rollover cert only to update"
                        : "Upload incoming certificate during Entra cert rotation..."
                    }
                    className="w-full rounded-lg border border-input bg-surface p-3 font-mono text-[12px] text-foreground focus:outline-none focus:border-border-active"
                  />
                  {state.secondaryCertInfo?.valid && (
                    <div className="rounded-md bg-sunken px-3 py-2 text-[12px] text-subtle tabular-nums">
                      Rollover expires: <strong className="text-foreground">{state.secondaryCertInfo.validTo ? formatTenantDate(state.secondaryCertInfo.validTo) : "—"}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* User Attribute Mapping */}
              <div className="space-y-2 pt-2 border-t border-border">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-accent-soft-text" />
                  <h3 className="text-[14px] font-semibold text-heading">User attribute &amp; claims mapping</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[
                    { key: "objectIdentifier" as const, label: "Stable Entra Object ID (microsoft_id) — Primary key" },
                    { key: "tenantId" as const, label: "Entra Tenant ID (tenant scope verification)" },
                    { key: "email" as const, label: "Verified Email claim (secondary match)" },
                    { key: "upn" as const, label: "User Principal Name (UPN)" },
                    { key: "displayName" as const, label: "Display name" },
                    { key: "groups" as const, label: "Security groups claim (optional, never grants admin)" },
                  ].map((c) => (
                    <div key={c.key} className="space-y-1">
                      <label className="block text-[12px] font-medium text-subtle">{c.label}</label>
                      <input
                        disabled={!canManage}
                        value={state.claims[c.key]}
                        onChange={(e) => updateClaim(c.key, e.target.value)}
                        className="h-9 w-full rounded-lg border border-input bg-surface px-3 font-mono text-[12px] text-foreground focus:outline-none focus:border-border-active"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {canManage && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
                  <AppButton
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={handleValidate}
                    leftIcon={<RefreshCw className={`h-4 w-4 ${validating ? "animate-spin" : ""}`} />}
                  >
                    Validate configuration
                  </AppButton>
                  <AppButton
                    type="button"
                    variant="primary"
                    disabled={busy}
                    onClick={handleSave}
                    leftIcon={<Save className="h-4 w-4" />}
                  >
                    {saving ? "Saving..." : "Save SAML configuration"}
                  </AppButton>
                </div>
              )}
            </AppCardContent>
          </AppCard>
        </div>
      )}

      {/* TAB 5: MICROSOFT ENTRA ID CONFIGURATION REQUIREMENTS & HANDOFF FILE */}
      {activeTab === "requirements" && spEndpoints && (
        <div className="space-y-4">
          <AppCard>
            <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <AppCardTitle>Microsoft Entra ID configuration requirements</AppCardTitle>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  Share this package with your vendor / Entra ID administrator (Chandak SP fields are pre-filled; vendor fields stay blank for them to complete). Contains zero secrets or private keys.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <AppButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleDownloadVendorHandoff("csv")}
                  leftIcon={<FileSpreadsheet className="h-4 w-4" />}
                >
                  Download Excel handoff (.csv)
                </AppButton>
                <AppButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => handleDownloadVendorHandoff("md")}
                  leftIcon={<Download className="h-4 w-4" />}
                >
                  Download Entra ID configuration requirements
                </AppButton>
              </div>
            </AppCardHeader>
            <AppCardContent className="space-y-5">
              <div>
                <h3 className="mb-2 text-[14px] font-semibold text-heading">
                  Part A · Chandak Workspace details to share with Entra administrator
                </h3>
                <AppTableContainer className="rounded-lg border border-border">
                  <AppTable zebra cardsOnPhone>
                    <AppTableHeader>
                      <AppTableRow>
                        <AppTableHead>ERP SAML field</AppTableHead>
                        <AppTableHead>Value to provide to Entra admin</AppTableHead>
                        <AppTableHead>Binding / Notes</AppTableHead>
                      </AppTableRow>
                    </AppTableHeader>
                    <AppTableBody>
                      <AppTableRow>
                        <AppTableCell className="font-medium">ERP Entity ID</AppTableCell>
                        <AppTableCell className="font-mono text-[12px] break-all">{spEndpoints.entityId}</AppTableCell>
                        <AppTableCell className="text-subtle">Unique SP identifier</AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">ACS Reply URL</AppTableCell>
                        <AppTableCell className="font-mono text-[12px] break-all">{spEndpoints.acsUrl}</AppTableCell>
                        <AppTableCell className="text-subtle">HTTP-POST</AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">ERP Sign-on URL</AppTableCell>
                        <AppTableCell className="font-mono text-[12px] break-all">{spEndpoints.loginUrl}</AppTableCell>
                        <AppTableCell className="text-subtle">SP-initiated login</AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">SP Metadata XML</AppTableCell>
                        <AppTableCell className="font-mono text-[12px] break-all">{spEndpoints.metadataUrl}</AppTableCell>
                        <AppTableCell className="text-subtle">Or download XML above</AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">Logout URL (optional)</AppTableCell>
                        <AppTableCell className="font-mono text-[12px] break-all">{spEndpoints.logoutUrl}</AppTableCell>
                        <AppTableCell className="text-subtle">HTTP-Redirect</AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">Required user attributes</AppTableCell>
                        <AppTableCell className="font-mono text-[12px] break-all">NameID (user.mail), objectidentifier, tenantid, emailaddress, upn</AppTableCell>
                        <AppTableCell className="text-subtle">OID links existing ERP account safely</AppTableCell>
                      </AppTableRow>
                    </AppTableBody>
                  </AppTable>
                </AppTableContainer>
              </div>

              <div>
                <h3 className="mb-2 text-[14px] font-semibold text-heading">
                  Part B · Required from Microsoft Entra ID administrator (12 items)
                </h3>
                <AppTableContainer className="rounded-lg border border-border">
                  <AppTable zebra cardsOnPhone>
                    <AppTableHeader>
                      <AppTableRow>
                        <AppTableHead className="w-10">#</AppTableHead>
                        <AppTableHead>Requirement</AppTableHead>
                        <AppTableHead>Entra portal location</AppTableHead>
                        <AppTableHead>Current ERP status</AppTableHead>
                      </AppTableRow>
                    </AppTableHeader>
                    <AppTableBody>
                      {[
                        { n: 1, name: "Tenant ID (GUID)", loc: "Entra ID → Overview", ok: state.hasTenantId },
                        { n: 2, name: "Enterprise Application Name", loc: "Enterprise applications → Overview", ok: Boolean(state.enterpriseAppName) },
                        { n: 3, name: "Identity Provider Entity ID", loc: "SAML → Microsoft Entra Identifier", ok: Boolean(state.idpEntityId) },
                        { n: 4, name: "SAML Login URL", loc: "SAML → Login URL", ok: Boolean(state.idpLoginUrl) },
                        { n: 5, name: "SAML Logout URL (if applicable)", loc: "SAML → Logout URL", ok: Boolean(state.idpLogoutUrl) },
                        { n: 6, name: "Federation Metadata XML", loc: "SAML → App Federation Metadata XML", ok: state.hasFederationMetadataXml || Boolean(state.federationMetadataUrl) },
                        { n: 7, name: "SAML Signing Certificate (Base64)", loc: "SAML → Certificate (Base64)", ok: state.hasPrimaryCertificate },
                        { n: 8, name: "Certificate Expiration Date", loc: "Auto-read from uploaded certificate", ok: Boolean(certInfo?.validTo) },
                        { n: 9, name: "User Attributes & Claims", loc: "SAML → Attributes & Claims (OID + TID + Email)", ok: Boolean(state.claims.objectIdentifier && state.claims.email) },
                        { n: 10, name: "Assigned Users and Groups", loc: "Enterprise app → Users and groups", ok: Boolean(state.assignedScopeNote) },
                        { n: 11, name: "MFA & Conditional Access Verified", loc: "Security → Conditional Access", ok: state.conditionalAccessConfirmed },
                        { n: 12, name: "SAML Test User (@chandakgroup.com)", loc: "Assigned non-admin pilot user", ok: Boolean(state.testUserEmail) },
                      ].map((row) => (
                        <AppTableRow key={row.n}>
                          <AppTableCell className="text-muted tabular-nums">{row.n}</AppTableCell>
                          <AppTableCell className="font-medium">{row.name}</AppTableCell>
                          <AppTableCell className="text-subtle">{row.loc}</AppTableCell>
                          <AppTableCell>
                            <AppBadge variant={row.ok ? "success" : "warning"} size="sm">
                              {row.ok ? "Configured" : "Waiting for vendor"}
                            </AppBadge>
                          </AppTableCell>
                        </AppTableRow>
                      ))}
                    </AppTableBody>
                  </AppTable>
                </AppTableContainer>
              </div>

              <div>
                <h3 className="mb-2 text-[14px] font-semibold text-heading">
                  Part C · SAML functionality receipt (automatic update for existing users)
                </h3>
                <AppTableContainer className="rounded-lg border border-border">
                  <AppTable zebra cardsOnPhone>
                    <AppTableHeader>
                      <AppTableRow>
                        <AppTableHead>Capability</AppTableHead>
                        <AppTableHead>How Chandak Workspace handles existing users</AppTableHead>
                        <AppTableHead>Guardrail</AppTableHead>
                      </AppTableRow>
                    </AppTableHeader>
                    <AppTableBody>
                      <AppTableRow>
                        <AppTableCell className="font-medium">Existing user linking</AppTableCell>
                        <AppTableCell className="text-subtle">
                          Matches verified Tenant ID + SAML <span className="font-mono text-[12px]">objectidentifier</span> against <span className="font-mono text-[12px]">user_master.microsoft_id</span>; falls back once to <span className="font-mono text-[12px]">email</span> / <span className="font-mono text-[12px]">upn</span> and auto-backfills <span className="font-mono text-[12px]">microsoft_id</span>.
                        </AppTableCell>
                        <AppTableCell><AppBadge variant="success" size="sm">Zero duplicates</AppBadge></AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">Auto-updated fields on login</AppTableCell>
                        <AppTableCell className="text-subtle">
                          Automatically updates <span className="font-mono text-[12px]">microsoft_id</span>, <span className="font-mono text-[12px]">user_principal_name</span>, <span className="font-mono text-[12px]">full_name</span>, <span className="font-mono text-[12px]">first_name</span>, <span className="font-mono text-[12px]">last_name</span>, <span className="font-mono text-[12px]">last_login_at</span>, and <span className="font-mono text-[12px]">ms_profile_synced_at</span> (plus optional Graph org sync).
                        </AppTableCell>
                        <AppTableCell><AppBadge variant="info" size="sm">Auto-sync on SAML login</AppBadge></AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">Roles, scopes &amp; account status</AppTableCell>
                        <AppTableCell className="text-subtle">
                          Strictly preserves <span className="font-mono text-[12px]">role_id</span>, <span className="font-mono text-[12px]">user_roles</span>, <span className="font-mono text-[12px]">user_modules</span>, and <span className="font-mono text-[12px]">user_module_access</span>; blocks <span className="font-mono text-[12px]">is_active=false</span> / deleted / unregistered accounts.
                        </AppTableCell>
                        <AppTableCell><AppBadge variant="success" size="sm">No auto-admin</AppBadge></AppTableCell>
                      </AppTableRow>
                      <AppTableRow>
                        <AppTableCell className="font-medium">Microsoft 365 OIDC fallback</AppTableCell>
                        <AppTableCell className="text-subtle">
                          Keeps existing Microsoft 365 OIDC SSO working without disruption until SAML cutover is verified and approved.
                        </AppTableCell>
                        <AppTableCell><AppBadge variant="success" size="sm">OIDC preserved</AppBadge></AppTableCell>
                      </AppTableRow>
                    </AppTableBody>
                  </AppTable>
                </AppTableContainer>
              </div>
            </AppCardContent>
          </AppCard>
        </div>
      )}

      {/* TAB 6: AUTH AUDIT LOGS */}
      {activeTab === "logs" && (
        <AppCard>
          <AppCardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <AppCardTitle>SSO &amp; SAML configuration audit logs</AppCardTitle>
              <p className="mt-0.5 text-[12.5px] text-muted">
                Tracks configuration changes, metadata exports, validations, and authentication outcomes (zero raw tokens or assertions stored).
              </p>
            </div>
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              onClick={loadAll}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </AppButton>
          </AppCardHeader>
          <AppCardContent>
            {logs.length === 0 ? (
              <div className="rounded-lg border border-border bg-sunken/50 p-6 text-center text-[13px] text-muted">
                No SAML configuration or validation events recorded yet. Save configuration or run Validate configuration to verify logging.
              </div>
            ) : (
              <AppTableContainer className="rounded-lg border border-border">
                <AppTable zebra cardsOnPhone>
                  <AppTableHeader>
                    <AppTableRow>
                      <AppTableHead>Timestamp</AppTableHead>
                      <AppTableHead>Protocol</AppTableHead>
                      <AppTableHead>Actor</AppTableHead>
                      <AppTableHead>Event</AppTableHead>
                      <AppTableHead>Outcome</AppTableHead>
                      <AppTableHead>Detail</AppTableHead>
                    </AppTableRow>
                  </AppTableHeader>
                  <AppTableBody>
                    {logs.map((entry) => (
                      <AppTableRow key={entry.id}>
                        <AppTableCell className="whitespace-nowrap tabular-nums text-subtle">
                          {formatTenantDate(entry.timestamp, { withTime: true })}
                        </AppTableCell>
                        <AppTableCell className="whitespace-nowrap">{entry.protocol}</AppTableCell>
                        <AppTableCell className="whitespace-nowrap">{entry.actor}</AppTableCell>
                        <AppTableCell className="font-medium">{entry.event}</AppTableCell>
                        <AppTableCell>
                          <AppBadge
                            size="sm"
                            variant={
                              entry.outcome === "Success"
                                ? "success"
                                : entry.outcome === "Rejected"
                                ? "danger"
                                : entry.outcome === "Warning"
                                ? "warning"
                                : "info"
                            }
                          >
                            {entry.outcome}
                          </AppBadge>
                        </AppTableCell>
                        <AppTableCell className="text-subtle">{entry.detail}</AppTableCell>
                      </AppTableRow>
                    ))}
                  </AppTableBody>
                </AppTable>
              </AppTableContainer>
            )}
          </AppCardContent>
        </AppCard>
      )}
    </div>
  );
}
