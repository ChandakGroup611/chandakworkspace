import crypto from "crypto";

export type SamlIdentityProviderType = "MICROSOFT_ENTRA_ID";
export type SamlDefaultAuthMethod = "OIDC_MICROSOFT_365" | "SAML_ENTRA_ID" | "BOTH_VISIBLE";

export interface SamlClaimMapping {
  objectIdentifier: string;
  tenantId: string;
  email: string;
  upn: string;
  displayName: string;
  groups: string;
}

export const DEFAULT_SAML_CLAIMS: SamlClaimMapping = {
  objectIdentifier: "http://schemas.microsoft.com/identity/claims/objectidentifier",
  tenantId: "http://schemas.microsoft.com/identity/claims/tenantid",
  email: "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
  upn: "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn",
  displayName: "http://schemas.microsoft.com/identity/claims/displayname",
  groups: "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups",
};

export interface SamlSpEndpoints {
  siteUrl: string;
  entityId: string;
  acsUrl: string;
  loginUrl: string;
  logoutUrl: string;
  metadataUrl: string;
  nameIdFormat: string;
}

export interface ParsedX509Info {
  valid: boolean;
  subject?: string;
  issuer?: string;
  validFrom?: string;
  validTo?: string;
  daysRemaining?: number;
  isExpired?: boolean;
  isExpiringSoon?: boolean;
  fingerprint256?: string;
  error?: string;
}

export interface SamlConfigPublicState {
  samlEnabled: boolean;
  preserveMicrosoft365Sso: boolean;
  identityProvider: SamlIdentityProviderType;
  protocol: "SAML 2.0";
  defaultAuthMethod: SamlDefaultAuthMethod;
  enterpriseAppName: string;
  idpEntityId: string;
  idpLoginUrl: string;
  idpLogoutUrl: string;
  federationMetadataUrl: string;
  hasTenantId: boolean;
  hasFederationMetadataXml: boolean;
  hasPrimaryCertificate: boolean;
  hasSecondaryCertificate: boolean;
  primaryCertInfo: ParsedX509Info | null;
  secondaryCertInfo: ParsedX509Info | null;
  assignedScopeNote: string;
  conditionalAccessConfirmed: boolean;
  testUserEmail: string;
  claims: SamlClaimMapping;
  lastValidatedAt: string | null;
  lastValidationOk: boolean | null;
  lastValidationSummary: string | null;
  lastSuccessfulSamlAuthAt: string | null;
  lastFailedSamlAuthAt: string | null;
  lastFailureReason: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
}

export interface SamlValidationCheck {
  key: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface SamlValidationReport {
  readyForRuntimeActivation: boolean;
  configComplete: boolean;
  checkedAt: string;
  summary: string;
  checks: SamlValidationCheck[];
}

export interface SamlAuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  protocol: "SAML 2.0" | "OIDC (Microsoft 365)";
  event: string;
  outcome: "Success" | "Warning" | "Rejected" | "Info";
  detail: string;
}

export function resolveSamlSpEndpoints(siteUrlInput?: string | null): SamlSpEndpoints {
  const raw = String(siteUrlInput || process.env.NEXT_PUBLIC_SITE_URL || "https://chandakgroup.tech").trim();
  const base = (raw || "https://chandakgroup.tech").replace(/\/+$/, "");
  return {
    siteUrl: base,
    entityId: `${base}/api/auth/saml/metadata`,
    acsUrl: `${base}/api/auth/saml/acs`,
    loginUrl: `${base}/api/auth/saml/login`,
    logoutUrl: `${base}/api/auth/saml/logout`,
    metadataUrl: `${base}/api/auth/saml/metadata`,
    nameIdFormat: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Generates standards-compliant SAML 2.0 SP Metadata XML (contains zero private keys). */
export function generateSpMetadataXml(sp: SamlSpEndpoints): string {
  const entityId = escapeXml(sp.entityId);
  const acsUrl = escapeXml(sp.acsUrl);
  const logoutUrl = escapeXml(sp.logoutUrl);
  const nameIdFormat = escapeXml(sp.nameIdFormat);

  return `<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${entityId}">
  <md:SPSSODescriptor
    AuthnRequestsSigned="false"
    WantAssertionsSigned="true"
    protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:SingleLogoutService
      Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
      Location="${logoutUrl}" />
    <md:NameIDFormat>${nameIdFormat}</md:NameIDFormat>
    <md:AssertionConsumerService
      Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"
      Location="${acsUrl}"
      index="1"
      isDefault="true" />
  </md:SPSSODescriptor>
  <md:Organization>
    <md:OrganizationName xml:lang="en">Chandak Group</md:OrganizationName>
    <md:OrganizationDisplayName xml:lang="en">Chandak Workspace ERP</md:OrganizationDisplayName>
    <md:OrganizationURL xml:lang="en">${escapeXml(sp.siteUrl)}</md:OrganizationURL>
  </md:Organization>
</md:EntityDescriptor>
`;
}

/** Normalizes raw Base64 certificate body or PEM block into canonical PEM format. */
export function normalizePemCertificate(rawInput?: string | null): string {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) return "";

  const stripped = trimmed
    .replace(/-----BEGIN CERTIFICATE-----/g, "")
    .replace(/-----END CERTIFICATE-----/g, "")
    .replace(/\s+/g, "");

  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return trimmed;
  }

  const lines = stripped.match(/.{1,64}/g) || [stripped];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----`;
}

/** Validates an X.509 certificate using Node crypto.X509Certificate without custom crypto code. */
export function inspectX509Certificate(rawInput?: string | null): ParsedX509Info | null {
  const cleaned = normalizePemCertificate(rawInput);
  if (!cleaned) return null;

  try {
    const cert = new crypto.X509Certificate(cleaned);
    const validToDate = new Date(cert.validTo);
    const validFromDate = new Date(cert.validFrom);
    const nowMs = Date.now();
    const daysRemaining = Number.isNaN(validToDate.getTime())
      ? undefined
      : Math.floor((validToDate.getTime() - nowMs) / 86_400_000);

    return {
      valid: true,
      subject: cert.subject,
      issuer: cert.issuer,
      validFrom: Number.isNaN(validFromDate.getTime()) ? cert.validFrom : validFromDate.toISOString(),
      validTo: Number.isNaN(validToDate.getTime()) ? cert.validTo : validToDate.toISOString(),
      daysRemaining,
      isExpired: typeof daysRemaining === "number" ? daysRemaining < 0 : false,
      isExpiringSoon: typeof daysRemaining === "number" ? daysRemaining >= 0 && daysRemaining <= 30 : false,
      fingerprint256: cert.fingerprint256,
    };
  } catch (err: any) {
    return {
      valid: false,
      error: err?.message || "Invalid X.509 certificate (expected Base64 PEM or .cer text).",
    };
  }
}

/** Extracts Entra ID SAML endpoints and signing certificates from App Federation Metadata XML. */
export function parseFederationMetadataXml(xmlInput: string): {
  ok: boolean;
  idpEntityId?: string;
  idpLoginUrl?: string;
  idpLogoutUrl?: string;
  certificates: string[];
  primaryCertInfo?: ParsedX509Info | null;
  error?: string;
} {
  const xml = String(xmlInput || "").trim();
  if (!xml || !xml.includes("EntityDescriptor")) {
    return { ok: false, certificates: [], error: "Provided text does not look like SAML EntityDescriptor metadata XML." };
  }

  const entityMatch = xml.match(/entityID\s*=\s*["']([^"']+)["']/i);
  const idpEntityId = entityMatch?.[1]?.trim();

  // Prefer HTTP-Redirect SSO binding, fallback to HTTP-POST
  const ssoTags = Array.from(xml.matchAll(/<(?:\w+:)?SingleSignOnService\b([^>]+)>/gi)).map((m) => m[1]);
  let idpLoginUrl: string | undefined;
  for (const attrs of ssoTags) {
    const loc = attrs.match(/Location\s*=\s*["']([^"']+)["']/i)?.[1];
    if (loc && /HTTP-Redirect/i.test(attrs)) {
      idpLoginUrl = loc.trim();
      break;
    }
    if (loc && !idpLoginUrl) idpLoginUrl = loc.trim();
  }

  const sloTags = Array.from(xml.matchAll(/<(?:\w+:)?SingleLogoutService\b([^>]+)>/gi)).map((m) => m[1]);
  let idpLogoutUrl: string | undefined;
  for (const attrs of sloTags) {
    const loc = attrs.match(/Location\s*=\s*["']([^"']+)["']/i)?.[1];
    if (loc) {
      idpLogoutUrl = loc.trim();
      break;
    }
  }

  const certMatches = Array.from(
    xml.matchAll(/<(?:\w+:)?X509Certificate[^>]*>([\s\S]*?)<\/(?:\w+:)?X509Certificate>/gi)
  );
  const certs = Array.from(
    new Set(
      certMatches
        .map((m) => normalizePemCertificate(m[1]))
        .filter(Boolean)
    )
  );

  if (!idpEntityId && !idpLoginUrl && certs.length === 0) {
    return { ok: false, certificates: [], error: "Could not find IdP Entity ID, Login URL, or X509Certificate in XML." };
  }

  return {
    ok: true,
    idpEntityId,
    idpLoginUrl,
    idpLogoutUrl,
    certificates: certs,
    primaryCertInfo: certs[0] ? inspectX509Certificate(certs[0]) : null,
  };
}

export function isValidHttpsUrl(url?: string | null): boolean {
  const clean = String(url || "").trim();
  if (!clean) return false;
  try {
    const u = new URL(clean);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export function buildVendorHandoffMarkdown(sp: SamlSpEndpoints, state?: Partial<SamlConfigPublicState>): string {
  const certExp = state?.primaryCertInfo?.validTo
    ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(
        new Date(state.primaryCertInfo.validTo)
      )
    : "";

  return `# Chandak Workspace — SAML 2.0 & Microsoft Entra ID Vendor Handoff Form

**Application:** Chandak Workspace ERP (${sp.siteUrl})
**Role:** SAML 2.0 Service Provider (SP)
**Identity Provider:** Microsoft Entra ID

---

## Part 1: Chandak Workspace SP Details (Share with Entra ID / Vendor Admin)

| Field | Chandak Workspace Value | Binding / Notes |
| :--- | :--- | :--- |
| Identifier (SP Entity ID) | ${sp.entityId} | Primary SP identifier |
| Reply URL (ACS URL) | ${sp.acsUrl} | HTTP-POST binding |
| Sign-on URL | ${sp.loginUrl} | SP-initiated AuthnRequest |
| Logout URL (Optional) | ${sp.logoutUrl} | Single Logout (HTTP-Redirect) |
| SP Metadata XML | Download from Settings → Microsoft & identity → Service provider (SP) | Public SP metadata only |
| Unique User Identifier (Name ID) | user.mail (${sp.nameIdFormat}) | Primary email identifier |
| SCIM 2.0 Tenant URL (Directory Sync) | ${sp.siteUrl}/api/scim/v2 | Issue Secret Token in Settings → Organization |

### Required Attributes & Claims (Entra ID → Attributes & Claims)
- \`${state?.claims?.objectIdentifier || DEFAULT_SAML_CLAIMS.objectIdentifier}\` → \`user.objectid\` (Required stable link key)
- \`${state?.claims?.tenantId || DEFAULT_SAML_CLAIMS.tenantId}\` → \`user.tenantid\` (Required tenant scope)
- \`${state?.claims?.email || DEFAULT_SAML_CLAIMS.email}\` → \`user.mail\` (Required email claim)
- \`${state?.claims?.upn || DEFAULT_SAML_CLAIMS.upn}\` → \`user.userprincipalname\` (UPN sync)
- \`${state?.claims?.groups || DEFAULT_SAML_CLAIMS.groups}\` → Security groups (Optional; never grants admin)

---

## Part 2: Vendor / Microsoft Entra ID Details Required Back (Feed Details Here)

| # | Parameter Needed | Vendor Input (Fill Here) |
| :--- | :--- | :--- |
| 1 | Microsoft Entra Tenant ID (GUID) | ${state?.hasTenantId ? "[Already sealed in Chandak Workspace — supply only to replace]" : ""} |
| 2 | Enterprise Application Name | ${state?.enterpriseAppName || ""} |
| 3 | Identity Provider Entity ID | ${state?.idpEntityId || ""} |
| 4 | SAML Login URL | ${state?.idpLoginUrl || ""} |
| 5 | SAML Logout URL | ${state?.idpLogoutUrl || ""} |
| 6 | App Federation Metadata XML URL (or attach .xml) | ${state?.federationMetadataUrl || ""} |
| 7 | SAML Signing Certificate (Base64 PEM / attach .cer) | ${state?.hasPrimaryCertificate ? "[Already sealed in Chandak Workspace — supply only to rotate]" : ""} |
| 8 | Certificate Expiration Date | ${certExp} |
| 9 | Attributes & Claims Confirmed (Yes / Details) | |
| 10 | Assigned Users and Groups | ${state?.assignedScopeNote || ""} |
| 11 | MFA & Conditional Access Verified (Yes / Notes) | ${state?.conditionalAccessConfirmed ? "Confirmed" : ""} |
| 12 | SAML Pilot Test User (@chandakgroup.com) | ${state?.testUserEmail || ""} |

\`\`\`pem
-----BEGIN CERTIFICATE-----

-----END CERTIFICATE-----
\`\`\`

---

## Part 3: SAML Functionality Receipt (Automatic Existing User Linking & Updates)

1. Matches existing \`user_master\` accounts by verified Tenant ID + SAML \`objectidentifier\` -> \`microsoft_id\` (falling back once to verified \`emailaddress\` / \`upn\` for pre-existing users and auto-saving \`microsoft_id\`).
2. Automatically updates existing users on login: \`microsoft_id\` backfill, \`user_principal_name\`, \`full_name\`, \`first_name\`, \`last_name\`, \`last_login_at\`, \`ms_profile_synced_at\` (plus optional app-only Microsoft Graph org/photo enrichment when configured).
3. Rejects disabled (\`is_active = false\`), deleted (\`is_deleted = true\`), and unauthorized accounts; never creates duplicates.
4. Strictly preserves existing ERP \`role_id\`, \`user_roles\`, \`user_modules\`, \`user_module_access\`, and never auto-grants admin roles.
5. Preserves existing Microsoft 365 OIDC SSO alongside SAML until cutover.
`;
}

function csvCell(value: string): string {
  const safe = String(value || "").replace(/"/g, '""');
  return `"${safe}"`;
}

export function buildVendorHandoffCsv(sp: SamlSpEndpoints, state?: Partial<SamlConfigPublicState>): string {
  const rows: string[][] = [
    ["Part", "Item", "Direction", "Chandak ERP Value (Pre-filled)", "Vendor Input (Fill Here)", "Notes"],
    ["SP Details", "Identifier (SP Entity ID)", "Share to Vendor", sp.entityId, "N/A", "Paste into Entra Basic SAML Configuration"],
    ["SP Details", "Reply URL (ACS URL)", "Share to Vendor", sp.acsUrl, "N/A", "Binding: HTTP-POST"],
    ["SP Details", "Sign-on URL", "Share to Vendor", sp.loginUrl, "N/A", "SP-initiated SAML login"],
    ["SP Details", "Logout URL (optional)", "Share to Vendor", sp.logoutUrl, "N/A", "Optional SLO endpoint"],
    ["SP Details", "NameID Format", "Share to Vendor", sp.nameIdFormat, "N/A", "Set Unique User Identifier to user.mail"],
    ["SCIM Provisioning", "Tenant URL (SCIM 2.0 Endpoint)", "Share to Vendor", `${sp.siteUrl}/api/scim/v2`, "N/A", "Pair with Secret Token from Settings -> Organization -> SCIM 2.0"],
    ["SCIM Provisioning", "Secret Token (Bearer)", "Share to Vendor", "Issue once in Settings -> Organization", "N/A", "Never store raw token in git; rotate in ERP anytime"],
    ["SP Claims", "Object Identifier (OID)", "Share to Vendor", state?.claims?.objectIdentifier || DEFAULT_SAML_CLAIMS.objectIdentifier, "N/A", "Source: user.objectid"],
    ["SP Claims", "Tenant ID (TID)", "Share to Vendor", state?.claims?.tenantId || DEFAULT_SAML_CLAIMS.tenantId, "N/A", "Source: user.tenantid"],
    ["SP Claims", "Email Address", "Share to Vendor", state?.claims?.email || DEFAULT_SAML_CLAIMS.email, "N/A", "Source: user.mail"],
    ["SP Claims", "UPN", "Share to Vendor", state?.claims?.upn || DEFAULT_SAML_CLAIMS.upn, "N/A", "Source: user.userprincipalname"],
    ["Vendor Feed", "1. Microsoft Entra Tenant ID", "Required from Vendor", "", state?.hasTenantId ? "[Sealed on server]" : "", "Entra ID -> Overview -> Tenant ID"],
    ["Vendor Feed", "2. Enterprise Application Name", "Required from Vendor", "", state?.enterpriseAppName || "", "Name in Enterprise applications"],
    ["Vendor Feed", "3. Identity Provider Entity ID", "Required from Vendor", "", state?.idpEntityId || "", "Microsoft Entra Identifier URL"],
    ["Vendor Feed", "4. SAML Login URL", "Required from Vendor", "", state?.idpLoginUrl || "", "SAML Section 4 Login URL"],
    ["Vendor Feed", "5. SAML Logout URL", "Required from Vendor", "", state?.idpLogoutUrl || "", "SAML Section 4 Logout URL (optional)"],
    ["Vendor Feed", "6. App Federation Metadata URL or .xml file", "Required from Vendor", "", state?.federationMetadataUrl || "", "Attach Federation Metadata XML if possible"],
    ["Vendor Feed", "7. SAML Signing Certificate (Base64)", "Required from Vendor", "", state?.hasPrimaryCertificate ? "[Sealed on server]" : "", "Attach .cer or paste Base64 PEM"],
    ["Vendor Feed", "8. Certificate Expiration Date", "Required from Vendor", "", state?.primaryCertInfo?.validTo || "", "DD MMM YYYY"],
    ["Vendor Feed", "9. Attributes & Claims Confirmed", "Required from Vendor", "", "", "Confirm OID, TID, Email, UPN configured"],
    ["Vendor Feed", "10. Assigned Users and Groups", "Required from Vendor", "", state?.assignedScopeNote || "", "List assigned AD groups or All Users"],
    ["Vendor Feed", "11. MFA & Conditional Access Confirmed", "Required from Vendor", "", state?.conditionalAccessConfirmed ? "Yes" : "", "Confirm redirect to chandakgroup.tech/api/auth/saml/acs allowed"],
    ["Vendor Feed", "12. SAML Pilot Test User", "Required from Vendor", "", state?.testUserEmail || "", "Non-admin @chandakgroup.com test user"],
    ["Receipt", "Existing User Match Key", "ERP Runtime Spec", "Tenant ID + SAML objectidentifier -> microsoft_id (email/UPN link backfill)", "Auto-links existing account", "Prevents duplicates across email renames"],
    ["Receipt", "Auto-Updated User Fields", "ERP Runtime Spec", "microsoft_id, user_principal_name, full_name, first_name, last_name, last_login_at, ms_profile_synced_at", "Updated on SAML login", "Optional Graph sync if app creds active"],
    ["Receipt", "Role & Access Preservation", "ERP Runtime Spec", "Never overwrites role_id, user_roles, user_modules, user_module_access; rejects inactive/deleted users", "Strictly enforced", "Never auto-grants Super Admin"],
  ];

  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
