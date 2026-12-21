"use server";

import { revalidatePath } from "next/cache";
import { checkServerPermission } from "@/lib/permissions";
import { getCachedUser } from "@/lib/auth/cached-user";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { sealIdentitySecret, unsealIdentitySecret, readIdentityAzureConfig } from "@/lib/utils/meet-azure";
import {
  DEFAULT_SAML_CLAIMS,
  buildVendorHandoffCsv,
  buildVendorHandoffMarkdown,
  generateSpMetadataXml,
  inspectX509Certificate,
  isValidHttpsUrl,
  normalizePemCertificate,
  parseFederationMetadataXml,
  resolveSamlSpEndpoints,
  type ParsedX509Info,
  type SamlAuditLogEntry,
  type SamlClaimMapping,
  type SamlConfigPublicState,
  type SamlDefaultAuthMethod,
  type SamlSpEndpoints,
  type SamlValidationCheck,
  type SamlValidationReport,
} from "@/lib/auth/saml-config";

const MODULE_KEY = "identity";
const CONFIG_KEY = "saml_entra_config";
const LOGS_KEY = "saml_auth_logs";
const MAX_AUDIT_LOGS = 50;

interface StoredSamlRecord {
  samlEnabled?: boolean;
  preserveMicrosoft365Sso?: boolean;
  identityProvider?: "MICROSOFT_ENTRA_ID";
  defaultAuthMethod?: SamlDefaultAuthMethod;
  enterpriseAppName?: string;
  tenantIdEncrypted?: string;
  idpEntityId?: string;
  idpLoginUrl?: string;
  idpLogoutUrl?: string;
  federationMetadataUrl?: string;
  federationMetadataXmlEncrypted?: string;
  primaryCertificateEncrypted?: string;
  secondaryCertificateEncrypted?: string;
  assignedScopeNote?: string;
  conditionalAccessConfirmed?: boolean;
  testUserEmail?: string;
  claims?: Partial<SamlClaimMapping>;
  lastValidatedAt?: string | null;
  lastValidationOk?: boolean | null;
  lastValidationSummary?: string | null;
  lastSuccessfulSamlAuthAt?: string | null;
  lastFailedSamlAuthAt?: string | null;
  lastFailureReason?: string | null;
  updatedAt?: string | null;
  updatedById?: string | null;
  updatedByName?: string | null;
}

async function hasIdentityViewAccess(): Promise<boolean> {
  const [a, b, c] = await Promise.all([
    checkServerPermission("SETTINGS_IDENTITY_VIEW"),
    checkServerPermission("SYSTEM_SETTINGS_VIEW"),
    checkServerPermission("SUPER_ADMIN"),
  ]);
  return a || b || c;
}

async function hasIdentityManageAccess(): Promise<boolean> {
  const [a, b, c] = await Promise.all([
    checkServerPermission("SETTINGS_IDENTITY_MANAGE"),
    checkServerPermission("SYSTEM_SETTINGS_MANAGE"),
    checkServerPermission("SUPER_ADMIN"),
  ]);
  return a || b || c;
}

async function readStoredSamlRecord(): Promise<StoredSamlRecord> {
  const { data } = await supabaseAdmin
    .from("core_module_settings")
    .select("value_json")
    .eq("module_key", MODULE_KEY)
    .eq("key", CONFIG_KEY)
    .maybeSingle();

  const raw = data?.value_json;
  if (!raw || typeof raw !== "object") return {};
  return raw as StoredSamlRecord;
}

async function writeStoredSamlRecord(record: StoredSamlRecord): Promise<void> {
  const { error } = await supabaseAdmin
    .from("core_module_settings")
    .upsert(
      {
        module_key: MODULE_KEY,
        key: CONFIG_KEY,
        value_json: record,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "module_key,key" }
    );
  if (error) {
    throw new Error(error.message || "Failed to persist SAML configuration.");
  }
}

async function readSamlAuditLogs(): Promise<SamlAuditLogEntry[]> {
  const { data } = await supabaseAdmin
    .from("core_module_settings")
    .select("value_json")
    .eq("module_key", MODULE_KEY)
    .eq("key", LOGS_KEY)
    .maybeSingle();

  const arr = (data?.value_json as any)?.entries;
  return Array.isArray(arr) ? (arr as SamlAuditLogEntry[]) : [];
}

async function appendSamlAuditLog(entry: Omit<SamlAuditLogEntry, "id" | "timestamp">): Promise<void> {
  try {
    const existing = await readSamlAuditLogs();
    const next: SamlAuditLogEntry[] = [
      {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        ...entry,
      },
      ...existing,
    ].slice(0, MAX_AUDIT_LOGS);

    await supabaseAdmin.from("core_module_settings").upsert(
      {
        module_key: MODULE_KEY,
        key: LOGS_KEY,
        value_json: { entries: next },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "module_key,key" }
    );
  } catch {
    // Audit append must not fail configuration saves
  }
}

function toPublicState(raw: StoredSamlRecord): SamlConfigPublicState {
  const tenantPlain = unsealIdentitySecret(raw.tenantIdEncrypted);
  const primaryCertPlain = unsealIdentitySecret(raw.primaryCertificateEncrypted);
  const secondaryCertPlain = unsealIdentitySecret(raw.secondaryCertificateEncrypted);
  const metadataXmlPlain = unsealIdentitySecret(raw.federationMetadataXmlEncrypted);

  return {
    samlEnabled: Boolean(raw.samlEnabled),
    preserveMicrosoft365Sso: raw.preserveMicrosoft365Sso !== false,
    identityProvider: "MICROSOFT_ENTRA_ID",
    protocol: "SAML 2.0",
    defaultAuthMethod: raw.defaultAuthMethod || "OIDC_MICROSOFT_365",
    enterpriseAppName: raw.enterpriseAppName || "Chandak Workspace ERP",
    idpEntityId: raw.idpEntityId || "",
    idpLoginUrl: raw.idpLoginUrl || "",
    idpLogoutUrl: raw.idpLogoutUrl || "",
    federationMetadataUrl: raw.federationMetadataUrl || "",
    hasTenantId: Boolean(tenantPlain),
    hasFederationMetadataXml: Boolean(metadataXmlPlain),
    hasPrimaryCertificate: Boolean(primaryCertPlain),
    hasSecondaryCertificate: Boolean(secondaryCertPlain),
    primaryCertInfo: inspectX509Certificate(primaryCertPlain),
    secondaryCertInfo: inspectX509Certificate(secondaryCertPlain),
    assignedScopeNote: raw.assignedScopeNote || "",
    conditionalAccessConfirmed: Boolean(raw.conditionalAccessConfirmed),
    testUserEmail: raw.testUserEmail || "",
    claims: {
      objectIdentifier: raw.claims?.objectIdentifier || DEFAULT_SAML_CLAIMS.objectIdentifier,
      tenantId: raw.claims?.tenantId || DEFAULT_SAML_CLAIMS.tenantId,
      email: raw.claims?.email || DEFAULT_SAML_CLAIMS.email,
      upn: raw.claims?.upn || DEFAULT_SAML_CLAIMS.upn,
      displayName: raw.claims?.displayName || DEFAULT_SAML_CLAIMS.displayName,
      groups: raw.claims?.groups || DEFAULT_SAML_CLAIMS.groups,
    },
    lastValidatedAt: raw.lastValidatedAt || null,
    lastValidationOk: typeof raw.lastValidationOk === "boolean" ? raw.lastValidationOk : null,
    lastValidationSummary: raw.lastValidationSummary || null,
    lastSuccessfulSamlAuthAt: raw.lastSuccessfulSamlAuthAt || null,
    lastFailedSamlAuthAt: raw.lastFailedSamlAuthAt || null,
    lastFailureReason: raw.lastFailureReason || null,
    updatedAt: raw.updatedAt || null,
    updatedByName: raw.updatedByName || null,
  };
}

function buildValidationReport(raw: StoredSamlRecord, sp: SamlSpEndpoints): SamlValidationReport {
  const pub = toPublicState(raw);
  const checks: SamlValidationCheck[] = [];

  checks.push({
    key: "sp_https",
    label: "Service Provider URLs (HTTPS)",
    status: isValidHttpsUrl(sp.acsUrl) && isValidHttpsUrl(sp.entityId) ? "pass" : "warn",
    detail: isValidHttpsUrl(sp.acsUrl)
      ? `Canonical ACS endpoint ready (${sp.acsUrl}).`
      : "SP URL must use HTTPS in production.",
  });

  checks.push({
    key: "tenant_id",
    label: "Microsoft Entra Tenant ID",
    status: pub.hasTenantId ? "pass" : "warn",
    detail: pub.hasTenantId
      ? "Sealed on server (AES-256-GCM)."
      : "Waiting for vendor to provide Entra Tenant ID.",
  });

  const validEntity = Boolean(pub.idpEntityId.trim());
  checks.push({
    key: "idp_entity",
    label: "Identity Provider Entity ID",
    status: validEntity ? "pass" : "warn",
    detail: validEntity ? pub.idpEntityId : "Waiting for Entra Microsoft Entra Identifier URL.",
  });

  const validLogin = isValidHttpsUrl(pub.idpLoginUrl);
  checks.push({
    key: "idp_login",
    label: "Entra SAML Login URL",
    status: !pub.idpLoginUrl ? "warn" : validLogin ? "pass" : "fail",
    detail: !pub.idpLoginUrl
      ? "Waiting for Entra SAML Login URL."
      : validLogin
      ? pub.idpLoginUrl
      : "Login URL must be a valid HTTPS URL (e.g. https://login.microsoftonline.com/<tenant>/saml2).",
  });

  if (pub.idpLogoutUrl) {
    checks.push({
      key: "idp_logout",
      label: "Entra SAML Logout URL",
      status: isValidHttpsUrl(pub.idpLogoutUrl) ? "pass" : "fail",
      detail: isValidHttpsUrl(pub.idpLogoutUrl)
        ? pub.idpLogoutUrl
        : "Logout URL must be a valid HTTPS URL when specified.",
    });
  }

  if (!pub.hasPrimaryCertificate) {
    checks.push({
      key: "primary_cert",
      label: "SAML Signing Certificate (X.509)",
      status: "warn",
      detail: "Waiting for Base64 signing certificate (.cer) from vendor.",
    });
  } else if (!pub.primaryCertInfo?.valid) {
    checks.push({
      key: "primary_cert",
      label: "SAML Signing Certificate (X.509)",
      status: "fail",
      detail: pub.primaryCertInfo?.error || "Stored certificate could not be parsed.",
    });
  } else if (pub.primaryCertInfo.isExpired) {
    checks.push({
      key: "primary_cert",
      label: "SAML Signing Certificate (X.509)",
      status: "fail",
      detail: `Signing certificate expired on ${pub.primaryCertInfo.validTo}. Upload rotated certificate.`,
    });
  } else if (pub.primaryCertInfo.isExpiringSoon) {
    checks.push({
      key: "primary_cert",
      label: "SAML Signing Certificate (X.509)",
      status: "warn",
      detail: `Valid (${pub.primaryCertInfo.daysRemaining}d remaining). Plan certificate rotation.`,
    });
  } else {
    checks.push({
      key: "primary_cert",
      label: "SAML Signing Certificate (X.509)",
      status: "pass",
      detail: `SHA-256 valid (${pub.primaryCertInfo.daysRemaining ?? "?"}d remaining).`,
    });
  }

  checks.push({
    key: "oidc_preservation",
    label: "Existing Microsoft 365 SSO (OIDC)",
    status: pub.preserveMicrosoft365Sso ? "pass" : "warn",
    detail: pub.preserveMicrosoft365Sso
      ? "Microsoft 365 OIDC sign-in remains active with zero interruption."
      : "Microsoft 365 OIDC fallback toggled off in SAML preferences (OIDC code untouched until cutover).",
  });

  const hasFail = checks.some((c) => c.status === "fail");
  const configComplete =
    !hasFail &&
    pub.hasTenantId &&
    validEntity &&
    validLogin &&
    Boolean(pub.primaryCertInfo?.valid && !pub.primaryCertInfo.isExpired);

  return {
    readyForRuntimeActivation: configComplete,
    configComplete,
    checkedAt: new Date().toISOString(),
    summary: hasFail
      ? "Configuration contains invalid values. Fix highlighted fields before SAML activation."
      : configComplete
      ? "Vendor Entra details & X.509 certificate verified. Runtime SAML SP endpoints (/api/auth/saml/*) are ready."
      : "Configuration saved safely. Waiting for remaining vendor Entra ID values; Microsoft 365 OIDC continues uninterrupted.",
    checks,
  };
}

export async function getSamlConfigAction(): Promise<{
  success: boolean;
  spEndpoints?: SamlSpEndpoints;
  spMetadataXml?: string;
  config?: SamlConfigPublicState;
  oidcActive?: boolean;
  logs?: SamlAuditLogEntry[];
  error?: string;
}> {
  if (!(await hasIdentityViewAccess())) {
    return { success: false, error: "Permission denied." };
  }

  const [stored, azureCfg, logs] = await Promise.all([
    readStoredSamlRecord(),
    readIdentityAzureConfig().catch(() => null),
    readSamlAuditLogs(),
  ]);

  const spEndpoints = resolveSamlSpEndpoints();
  const oidcActive = Boolean(
    azureCfg?.is_active ||
      ((process.env.AZURE_TENANT_ID || process.env.MICROSOFT_TENANT_ID) &&
        (process.env.AZURE_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID))
  );

  return {
    success: true,
    spEndpoints,
    spMetadataXml: generateSpMetadataXml(spEndpoints),
    config: toPublicState(stored),
    oidcActive,
    logs,
  };
}

export async function parseSamlMetadataAction(xmlText: string): Promise<{
  success: boolean;
  idpEntityId?: string;
  idpLoginUrl?: string;
  idpLogoutUrl?: string;
  primaryCertificatePem?: string;
  secondaryCertificatePem?: string;
  primaryCertInfo?: ParsedX509Info | null;
  error?: string;
}> {
  if (!(await hasIdentityManageAccess())) {
    return { success: false, error: "Permission denied." };
  }

  const parsed = parseFederationMetadataXml(xmlText);
  if (!parsed.ok) {
    return { success: false, error: parsed.error || "Failed to parse Federation Metadata XML." };
  }

  return {
    success: true,
    idpEntityId: parsed.idpEntityId,
    idpLoginUrl: parsed.idpLoginUrl,
    idpLogoutUrl: parsed.idpLogoutUrl,
    primaryCertificatePem: parsed.certificates[0] || "",
    secondaryCertificatePem: parsed.certificates[1] || "",
    primaryCertInfo: parsed.primaryCertInfo || null,
  };
}

export async function saveSamlConfigAction(input: {
  samlEnabled: boolean;
  preserveMicrosoft365Sso: boolean;
  defaultAuthMethod: SamlDefaultAuthMethod;
  enterpriseAppName: string;
  tenantId?: string;
  idpEntityId: string;
  idpLoginUrl: string;
  idpLogoutUrl?: string;
  federationMetadataUrl?: string;
  federationMetadataXml?: string;
  primaryCertificatePem?: string;
  secondaryCertificatePem?: string;
  assignedScopeNote?: string;
  conditionalAccessConfirmed?: boolean;
  testUserEmail?: string;
  claims?: Partial<SamlClaimMapping>;
}): Promise<{
  success: boolean;
  config?: SamlConfigPublicState;
  validation?: SamlValidationReport;
  error?: string;
}> {
  try {
    if (!(await hasIdentityManageAccess())) {
      return {
        success: false,
        error: "Only authorized administrators with Identity Manage access can save SAML configuration.",
      };
    }

    const { user } = await getCachedUser();
    const existing = await readStoredSamlRecord();

    const cleanLoginUrl = String(input.idpLoginUrl || "").trim().slice(0, 500);
    const cleanLogoutUrl = String(input.idpLogoutUrl || "").trim().slice(0, 500);
    const cleanMetadataUrl = String(input.federationMetadataUrl || "").trim().slice(0, 500);
    const cleanEntityId = String(input.idpEntityId || "").trim().slice(0, 500);

    if (cleanLoginUrl && !isValidHttpsUrl(cleanLoginUrl)) {
      return { success: false, error: "Identity Provider Login URL must start with https://." };
    }
    if (cleanLogoutUrl && !isValidHttpsUrl(cleanLogoutUrl)) {
      return { success: false, error: "Identity Provider Logout URL must start with https://." };
    }
    if (cleanMetadataUrl && !isValidHttpsUrl(cleanMetadataUrl)) {
      return { success: false, error: "Federation Metadata URL must start with https://." };
    }

    // Validate X.509 certificates before sealing
    const rawPrimaryCert = String(input.primaryCertificatePem || "").trim();
    if (rawPrimaryCert) {
      const normalized = normalizePemCertificate(rawPrimaryCert);
      const info = inspectX509Certificate(normalized);
      if (!info?.valid) {
        return {
          success: false,
          error: info?.error || "Primary SAML signing certificate is not a valid X.509 certificate.",
        };
      }
    }

    const rawSecondaryCert = String(input.secondaryCertificatePem || "").trim();
    if (rawSecondaryCert) {
      const normalizedSec = normalizePemCertificate(rawSecondaryCert);
      const secInfo = inspectX509Certificate(normalizedSec);
      if (!secInfo?.valid) {
        return {
          success: false,
          error: secInfo?.error || "Secondary signing certificate is not a valid X.509 certificate.",
        };
      }
    }

    const tenantInput = String(input.tenantId || "").trim().slice(0, 120);
    const metadataXmlInput = String(input.federationMetadataXml || "").trim();

    let actorName = user?.email || "Administrator";
    if (user?.id) {
      const { data: uRow } = await supabaseAdmin
        .from("user_master")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (uRow?.full_name) actorName = uRow.full_name;
    }

    const nowIso = new Date().toISOString();
    const nextRecord: StoredSamlRecord = {
      ...existing,
      samlEnabled: Boolean(input.samlEnabled),
      preserveMicrosoft365Sso: input.preserveMicrosoft365Sso !== false,
      identityProvider: "MICROSOFT_ENTRA_ID",
      defaultAuthMethod: input.defaultAuthMethod || "OIDC_MICROSOFT_365",
      enterpriseAppName: String(input.enterpriseAppName || "Chandak Workspace ERP").trim().slice(0, 140),
      tenantIdEncrypted: tenantInput ? sealIdentitySecret(tenantInput) : existing.tenantIdEncrypted,
      idpEntityId: cleanEntityId,
      idpLoginUrl: cleanLoginUrl,
      idpLogoutUrl: cleanLogoutUrl,
      federationMetadataUrl: cleanMetadataUrl,
      federationMetadataXmlEncrypted: metadataXmlInput
        ? sealIdentitySecret(metadataXmlInput)
        : existing.federationMetadataXmlEncrypted,
      primaryCertificateEncrypted: rawPrimaryCert
        ? sealIdentitySecret(normalizePemCertificate(rawPrimaryCert))
        : existing.primaryCertificateEncrypted,
      secondaryCertificateEncrypted: rawSecondaryCert
        ? sealIdentitySecret(normalizePemCertificate(rawSecondaryCert))
        : existing.secondaryCertificateEncrypted,
      assignedScopeNote: String(input.assignedScopeNote || "").trim().slice(0, 300),
      conditionalAccessConfirmed: Boolean(input.conditionalAccessConfirmed),
      testUserEmail: String(input.testUserEmail || "").trim().toLowerCase().slice(0, 180),
      claims: {
        objectIdentifier:
          String(input.claims?.objectIdentifier || "").trim() || DEFAULT_SAML_CLAIMS.objectIdentifier,
        tenantId: String(input.claims?.tenantId || "").trim() || DEFAULT_SAML_CLAIMS.tenantId,
        email: String(input.claims?.email || "").trim() || DEFAULT_SAML_CLAIMS.email,
        upn: String(input.claims?.upn || "").trim() || DEFAULT_SAML_CLAIMS.upn,
        displayName: String(input.claims?.displayName || "").trim() || DEFAULT_SAML_CLAIMS.displayName,
        groups: String(input.claims?.groups || "").trim() || DEFAULT_SAML_CLAIMS.groups,
      },
      updatedAt: nowIso,
      updatedById: user?.id || null,
      updatedByName: actorName,
    };

    const sp = resolveSamlSpEndpoints();
    const validation = buildValidationReport(nextRecord, sp);
    nextRecord.lastValidatedAt = validation.checkedAt;
    nextRecord.lastValidationOk = validation.configComplete;
    nextRecord.lastValidationSummary = validation.summary;

    await writeStoredSamlRecord(nextRecord);
    await appendSamlAuditLog({
      actor: actorName,
      protocol: "SAML 2.0",
      event: "SAML configuration saved",
      outcome: validation.configComplete ? "Success" : "Info",
      detail: `${validation.summary} M365 OIDC preserved: ${nextRecord.preserveMicrosoft365Sso ? "Yes" : "No"}.`,
    });

    if (user?.id) {
      await supabaseAdmin.from("activity_events").insert({
        module_type: "IDENTITY",
        record_id: user.id,
        event_type: "SAML_CONFIG_SAVED",
        old_value: null,
        new_value: {
          samlEnabled: nextRecord.samlEnabled,
          enterpriseAppName: nextRecord.enterpriseAppName,
          configComplete: validation.configComplete,
        },
        performed_by: user.id,
      });
    }

    revalidatePath("/settings/identity");
    return { success: true, config: toPublicState(nextRecord), validation };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save SAML configuration." };
  }
}

export async function validateSamlConfigAction(): Promise<{
  success: boolean;
  validation?: SamlValidationReport;
  config?: SamlConfigPublicState;
  error?: string;
}> {
  if (!(await hasIdentityViewAccess())) {
    return { success: false, error: "Permission denied." };
  }

  const stored = await readStoredSamlRecord();
  const sp = resolveSamlSpEndpoints();
  const validation = buildValidationReport(stored, sp);

  const canManage = await hasIdentityManageAccess();
  if (canManage) {
    stored.lastValidatedAt = validation.checkedAt;
    stored.lastValidationOk = validation.configComplete;
    stored.lastValidationSummary = validation.summary;
    await writeStoredSamlRecord(stored);
  }

  const { user } = await getCachedUser();
  await appendSamlAuditLog({
    actor: user?.email || "Administrator",
    protocol: "SAML 2.0",
    event: "Configuration validated",
    outcome: validation.configComplete ? "Success" : validation.checks.some((c) => c.status === "fail") ? "Rejected" : "Warning",
    detail: validation.summary,
  });

  return { success: true, validation, config: toPublicState(stored) };
}

export async function disableSamlConfigAction(): Promise<{
  success: boolean;
  config?: SamlConfigPublicState;
  error?: string;
}> {
  if (!(await hasIdentityManageAccess())) {
    return { success: false, error: "Permission denied." };
  }

  const { user } = await getCachedUser();
  const existing = await readStoredSamlRecord();
  const nextRecord: StoredSamlRecord = {
    ...existing,
    samlEnabled: false,
    preserveMicrosoft365Sso: true,
    defaultAuthMethod: "OIDC_MICROSOFT_365",
    updatedAt: new Date().toISOString(),
    updatedById: user?.id || null,
    updatedByName: user?.email || "Administrator",
  };

  await writeStoredSamlRecord(nextRecord);
  await appendSamlAuditLog({
    actor: user?.email || "Administrator",
    protocol: "SAML 2.0",
    event: "SAML disabled safely",
    outcome: "Info",
    detail: "SAML toggled off; Microsoft 365 OIDC SSO remains active and untouched.",
  });

  revalidatePath("/settings/identity");
  return { success: true, config: toPublicState(nextRecord) };
}

export async function exportSamlSpMetadataAction(): Promise<{
  success: boolean;
  filename?: string;
  xml?: string;
  error?: string;
}> {
  if (!(await hasIdentityViewAccess())) {
    return { success: false, error: "Permission denied." };
  }

  const sp = resolveSamlSpEndpoints();
  const xml = generateSpMetadataXml(sp);
  const { user } = await getCachedUser();
  await appendSamlAuditLog({
    actor: user?.email || "Administrator",
    protocol: "SAML 2.0",
    event: "SP Metadata XML exported",
    outcome: "Info",
    detail: `Generated SP Metadata XML for ${sp.entityId}.`,
  });

  return {
    success: true,
    filename: "chandak-workspace-sp-metadata.xml",
    xml,
  };
}

export async function exportSamlVendorHandoffAction(format: "md" | "csv"): Promise<{
  success: boolean;
  filename?: string;
  content?: string;
  mimeType?: string;
  error?: string;
}> {
  if (!(await hasIdentityViewAccess())) {
    return { success: false, error: "Permission denied." };
  }

  const stored = await readStoredSamlRecord();
  const pub = toPublicState(stored);
  const sp = resolveSamlSpEndpoints();

  if (format === "csv") {
    return {
      success: true,
      filename: "Chandak_Workspace_SAML_Vendor_Handoff.csv",
      content: buildVendorHandoffCsv(sp, pub),
      mimeType: "text/csv;charset=utf-8",
    };
  }

  return {
    success: true,
    filename: "Chandak_Workspace_SAML_Vendor_Handoff.md",
    content: buildVendorHandoffMarkdown(sp, pub),
    mimeType: "text/markdown;charset=utf-8",
  };
}
