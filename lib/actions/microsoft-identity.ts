"use server";

import { revalidatePath } from "next/cache";
import { checkServerPermission } from "@/lib/permissions";
import { getCachedUser } from "@/lib/auth/cached-user";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import {
  acquireMicrosoftGraphToken,
  readIdentityAzureConfig,
  readMeetAzure,
  sealIdentitySecret,
} from "@/lib/utils/meet-azure";
import {
  fetchMicrosoftUserByIdentifierDetailed,
  fetchMicrosoftUserPhotoByIdentifier,
  previewMicrosoftOrgAlignment,
  resolveSyncedManagersPass2,
  syncExistingUserFromMicrosoft,
  syncMicrosoftUserToMaster,
  type MicrosoftGraphProfile,
} from "@/lib/auth/microsoft-graph";

export interface MicrosoftIdentityFormState {
  is_active: boolean;
  hasTenantId: boolean;
  hasClientId: boolean;
  hasClientSecret: boolean;
  hasAuthorityUrl: boolean;
  force_sso: boolean;
  auto_provision_users: boolean;
  hasEnvFallback: boolean;
  migratedFromMeet: boolean;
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

function envFallbackPresent(): boolean {
  return !!(
    (process.env.AZURE_TENANT_ID || process.env.MICROSOFT_TENANT_ID) &&
    (process.env.AZURE_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID) &&
    (process.env.AZURE_CLIENT_SECRET || process.env.MICROSOFT_CLIENT_SECRET)
  );
}

/** Loads central Microsoft Entra / 365 settings, pre-seeding legacy Meet Azure keys if central is empty. */
export async function getMicrosoftConfigAction(): Promise<{
  success: boolean;
  config?: MicrosoftIdentityFormState;
  error?: string;
}> {
  if (!(await hasIdentityViewAccess())) {
    return { success: false, error: "Permission denied." };
  }

  const [central, legacyMeet] = await Promise.all([readIdentityAzureConfig(), readMeetAzure()]);
  const hasCentralCreds = !!(central?.tenant_id || central?.client_id || central?.client_secret_encrypted);
  const usingLegacySeed = !hasCentralCreds && !!(legacyMeet?.tenant_id || legacyMeet?.client_id);

  const resolvedTenant = central?.tenant_id || (!central ? legacyMeet?.tenant_id : "") || "";
  const resolvedClient = central?.client_id || (!central ? legacyMeet?.client_id : "") || "";
  const resolvedSecret = central?.client_secret_encrypted || (!central ? legacyMeet?.client_secret : "") || "";
  const resolvedAuthority = central?.authority_url || "";

  // Zero keys or key fragments are ever returned to the client bundle or browser DOM.
  return {
    success: true,
    config: {
      is_active: central ? central.is_active : !!legacyMeet?.active,
      hasTenantId: !!resolvedTenant,
      hasClientId: !!resolvedClient,
      hasClientSecret: !!resolvedSecret,
      hasAuthorityUrl: !!resolvedAuthority,
      force_sso: central?.force_sso ?? false,
      auto_provision_users: central?.auto_provision_users ?? false,
      hasEnvFallback: envFallbackPresent(),
      migratedFromMeet: usingLegacySeed,
    },
  };
}

/** Saves centralized Microsoft Entra / Azure keys (AES-256-GCM sealed at rest) without ever echoing them to the UI. */
export async function saveMicrosoftConfigAction(input: {
  is_active: boolean;
  tenant_id?: string;
  client_id?: string;
  client_secret?: string;
  authority_url?: string;
  force_sso?: boolean;
  auto_provision_users?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!(await hasIdentityManageAccess())) {
      return { success: false, error: "Only administrators with Identity Manage access can save Microsoft configuration." };
    }

    const [central, legacyMeet] = await Promise.all([readIdentityAzureConfig(), readMeetAzure()]);
    const tenantId = (
      String(input.tenant_id || "").trim() ||
      central?.tenant_id ||
      legacyMeet?.tenant_id ||
      ""
    ).slice(0, 120);
    const clientId = (
      String(input.client_id || "").trim() ||
      central?.client_id ||
      legacyMeet?.client_id ||
      ""
    ).slice(0, 120);
    const keptSecret =
      String(input.client_secret || "").trim() ||
      central?.client_secret_encrypted ||
      legacyMeet?.client_secret ||
      "";
    const authorityUrl = (
      String(input.authority_url || "").trim() ||
      central?.authority_url ||
      (tenantId ? `https://login.microsoftonline.com/${tenantId}` : "https://login.microsoftonline.com/common")
    ).slice(0, 140);

    if (input.is_active && (!tenantId || !clientId || !keptSecret)) {
      return {
        success: false,
        error: "Enter Azure Tenant ID, Client ID, and Client Secret before enabling Microsoft integration.",
      };
    }

    const payload = {
      provider_type: "AZURE_AD",
      tenant_id: sealIdentitySecret(tenantId),
      client_id: sealIdentitySecret(clientId),
      client_secret_encrypted: sealIdentitySecret(keptSecret),
      authority_url: sealIdentitySecret(authorityUrl),
      is_active: !!input.is_active,
      force_sso: !!input.force_sso,
      auto_provision_users: !!input.auto_provision_users,
      updated_at: new Date().toISOString(),
    };

    if (central?.id) {
      const { error } = await supabaseAdmin
        .from("identity_provider_config")
        .update(payload)
        .eq("id", central.id);
      if (error) return { success: false, error: error.message };
    } else {
      const { error } = await supabaseAdmin
        .from("identity_provider_config")
        .upsert(payload, { onConflict: "provider_type" });
      if (error) return { success: false, error: error.message };
    }

    // Redact legacy unencrypted Meet keys once safely migrated into sealed central storage
    if (legacyMeet && (legacyMeet.tenant_id || legacyMeet.client_id || legacyMeet.client_secret)) {
      await supabaseAdmin
        .from("core_module_settings")
        .update({
          value_json: { migrated_to_identity: true, active: false },
          updated_at: new Date().toISOString(),
        })
        .eq("module_key", "meet")
        .eq("key", "meet_azure");
    }

    revalidatePath("/settings/identity");
    revalidatePath("/meet/admin");
    revalidatePath("/meet/automations");
    revalidatePath("/users");
    revalidatePath("/profile");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save Microsoft configuration." };
  }
}

/** Tests token exchange + directory user-read capability using entered overrides or sealed server credentials. */
export async function testMicrosoftConfigAction(input: {
  tenant_id?: string;
  client_id?: string;
  client_secret?: string;
}): Promise<{
  success: boolean;
  roles?: string[];
  directoryReadOk?: boolean;
  directoryReadStatus?: number;
  directoryReadError?: string | null;
  sampleUser?: string | null;
  error?: string;
}> {
  try {
    if (!(await hasIdentityViewAccess()) && !(await hasIdentityManageAccess())) {
      return { success: false, error: "Permission denied." };
    }

    const [central, legacyMeet] = await Promise.all([readIdentityAzureConfig(), readMeetAzure()]);
    const tenantId =
      String(input.tenant_id || "").trim() ||
      central?.tenant_id ||
      (!central ? legacyMeet?.tenant_id : "") ||
      (process.env.AZURE_TENANT_ID || process.env.MICROSOFT_TENANT_ID || "").trim();
    const clientId =
      String(input.client_id || "").trim() ||
      central?.client_id ||
      (!central ? legacyMeet?.client_id : "") ||
      (process.env.AZURE_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID || "").trim();
    const secret =
      String(input.client_secret || "").trim() ||
      central?.client_secret_encrypted ||
      (!central ? legacyMeet?.client_secret : "") ||
      (process.env.AZURE_CLIENT_SECRET || process.env.MICROSOFT_CLIENT_SECRET || "").trim();

    if (!tenantId || !clientId || !secret) {
      return { success: false, error: "Tenant ID, Client ID, and Client Secret are required to test." };
    }

    const { token, roles, error } = await acquireMicrosoftGraphToken({ tenantId, clientId, clientSecret: secret });
    if (!token) {
      return { success: false, error: error || "Could not acquire Microsoft Graph token." };
    }

    // Verify whether Graph directory user profile read works (Application permission: User.Read.All)
    let directoryReadOk = false;
    let directoryReadStatus = 0;
    let directoryReadError: string | null = null;
    let sampleUser: string | null = null;
    try {
      const probe = await fetch(
        "https://graph.microsoft.com/v1.0/users?$top=1&$select=id,displayName,userPrincipalName",
        {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          cache: "no-store",
        }
      );
      directoryReadStatus = probe.status;
      if (probe.ok) {
        directoryReadOk = true;
        const json = await probe.json();
        const first = Array.isArray(json?.value) ? json.value[0] : null;
        if (first) sampleUser = first.displayName || first.userPrincipalName || null;
      } else {
        try {
          const errJson = await probe.json();
          directoryReadError = errJson?.error?.message || `HTTP ${probe.status}`;
        } catch {
          directoryReadError = `HTTP ${probe.status}`;
        }
      }
    } catch (probeErr: any) {
      directoryReadError = probeErr?.message || "Directory read probe failed.";
    }

    return { success: true, roles, directoryReadOk, directoryReadStatus, directoryReadError, sampleUser };
  } catch (err: any) {
    return { success: false, error: err?.message || "Microsoft connection test failed." };
  }
}

/** Reads whether the workspace runs purely on SAML 2.0 vs Microsoft Graph User.Read.All directory sync. */
async function readSamlEnabledFlag(): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from("core_module_settings")
    .select("value_json")
    .eq("module_key", "identity")
    .eq("key", "saml_entra_config")
    .maybeSingle();
  return Boolean((data?.value_json as any)?.samlEnabled);
}

export async function getMicrosoftSyncModeAction(): Promise<{
  samlOnly: boolean;
  samlEnabled: boolean;
  graphDirectoryRead: boolean;
}> {
  try {
    const { user } = await getCachedUser();
    if (!user) return { samlOnly: false, samlEnabled: false, graphDirectoryRead: false };
    const [samlEnabled, tok] = await Promise.all([
      readSamlEnabledFlag().catch(() => false),
      acquireMicrosoftGraphToken().catch(() => ({ token: null, roles: [] as string[] })),
    ]);
    const graphDirectoryRead = Boolean(
      tok?.token && Array.isArray(tok.roles) && tok.roles.some((r) => /user\.read|directory\.read/i.test(r))
    );
    return {
      samlOnly: samlEnabled && !graphDirectoryRead,
      samlEnabled,
      graphDirectoryRead,
    };
  } catch {
    return { samlOnly: false, samlEnabled: false, graphDirectoryRead: false };
  }
}

/** Fetches a single user's profile & photo as-is from Microsoft Graph and updates user_master. */
export async function syncSingleUserFromMicrosoftAction(targetUserId?: string): Promise<{
  success: boolean;
  userRecord?: any;
  samlOnlyMode?: boolean;
  error?: string;
}> {
  try {
    const { user } = await getCachedUser();
    if (!user) return { success: false, error: "Not authenticated." };

    const effectiveUserId = targetUserId || user.id;
    const isSelf = effectiveUserId === user.id;
    if (!isSelf) {
      const [canUsers, canIdentity, isAdmin] = await Promise.all([
        checkServerPermission("USERS_MANAGE"),
        checkServerPermission("SETTINGS_IDENTITY_MANAGE"),
        checkServerPermission("SUPER_ADMIN"),
      ]);
      if (!(canUsers || canIdentity || isAdmin)) {
        return { success: false, error: "Permission denied to sync another user's Microsoft profile." };
      }
    }

    const { token, roles, error: tokErr } = await acquireMicrosoftGraphToken();
    if (!token) {
      return {
        success: false,
        error: tokErr || "Microsoft configuration is not active. Ask your admin to configure Microsoft in System Base -> Microsoft & Identity.",
      };
    }

    const { data: userRow, error: userErr } = await supabaseAdmin
      .from("user_master")
      .select("id, email, user_principal_name, microsoft_id, department_id, designation_id, manager_id")
      .eq("id", effectiveUserId)
      .maybeSingle();

    if (userErr || !userRow) {
      return { success: false, error: "User record not found." };
    }

    const result = await syncExistingUserFromMicrosoft(userRow, token);
    if (!result.updated) {
      const hasDirRole = roles.some((r) => /user\.read|directory\.read/i.test(r));
      if (!hasDirRole) {
        const samlOn = await readSamlEnabledFlag().catch(() => false);
        if (samlOn) {
          return {
            success: false,
            samlOnlyMode: true,
            error: "SAML-only sync active: user details update automatically from Entra SAML claims on sign-in.",
          };
        }
        return {
          success: false,
          error: "Microsoft Entra token has no User.Read.All permission. Grant Admin Consent for Microsoft Graph -> Application permissions -> User.Read.All in Azure.",
        };
      }
      return {
        success: false,
        error: result.reason || "Could not fetch Microsoft profile for this user.",
      };
    }

    revalidatePath("/profile");
    revalidatePath("/users");
    revalidatePath(`/users/${effectiveUserId}`);
    return { success: true, userRecord: result.userRecord };
  } catch (err: any) {
    return { success: false, error: err?.message || "Microsoft profile sync failed." };
  }
}

/** Syncs all active Chandak Workspace users against Microsoft Graph user profiles as-is. */
export async function syncAllUsersFromMicrosoftAction(): Promise<{
  success: boolean;
  total?: number;
  synced?: number;
  skipped?: number;
  samlOnlyMode?: boolean;
  error?: string;
}> {
  try {
    const [canIdentity, canUsers, isAdmin] = await Promise.all([
      checkServerPermission("SETTINGS_IDENTITY_MANAGE"),
      checkServerPermission("USERS_MANAGE"),
      checkServerPermission("SUPER_ADMIN"),
    ]);
    if (!(canIdentity || canUsers || isAdmin)) {
      return { success: false, error: "Permission denied." };
    }

    const { token, roles, error: tokErr } = await acquireMicrosoftGraphToken();
    if (!token) {
      return {
        success: false,
        error: tokErr || "Microsoft credentials must be active before syncing user profiles.",
      };
    }

    // Pre-check Graph Application permission User.Read.All before looping through all active users
    const probe = await fetch("https://graph.microsoft.com/v1.0/users?$top=1&$select=id", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!probe.ok && (probe.status === 401 || probe.status === 403)) {
      const samlOn = await readSamlEnabledFlag().catch(() => false);
      if (samlOn) {
        return {
          success: false,
          samlOnlyMode: true,
          error: "SAML-only sync active: user details update automatically from Entra SAML claims on each user's sign-in.",
        };
      }
      const grantedList = roles.length > 0 ? roles.join(", ") : "none";
      return {
        success: false,
        error: `Microsoft Entra denied directory read (HTTP ${probe.status}, token roles: ${grantedList}). In Azure Portal -> App registrations -> API permissions -> Add a permission -> Microsoft Graph -> Application permissions (not Delegated) -> User.Read.All, then click "Grant admin consent".`,
      };
    }

    const { data: users, error: listErr } = await supabaseAdmin
      .from("user_master")
      .select("id, email, user_principal_name, microsoft_id, department_id, designation_id, manager_id")
      .eq("is_deleted", false)
      .eq("is_active", true);

    if (listErr) return { success: false, error: listErr.message };
    const rows = users || [];

    let synced = 0;
    let skipped = 0;
    const chunkSize = 5;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const batch = rows.slice(i, i + chunkSize);
      const settled = await Promise.all(batch.map((r) => syncExistingUserFromMicrosoft(r, token)));
      for (const r of settled) {
        if (r.updated) synced++;
        else skipped++;
      }
    }

    // Pass 2: link reporting managers for users whose manager was synced later in the batch
    await resolveSyncedManagersPass2();

    revalidatePath("/users");
    revalidatePath("/profile");
    revalidatePath("/settings/identity");
    return { success: true, total: rows.length, synced, skipped };
  } catch (err: any) {
    return { success: false, error: err?.message || "Directory sync failed." };
  }
}

/** Syncs the currently signed-in user's Microsoft /me profile + photo using an OAuth provider token. */
export async function syncCurrentSessionMicrosoftProfileAction(providerToken?: string | null): Promise<{
  success: boolean;
}> {
  try {
    const { user } = await getCachedUser();
    if (!user) return { success: false };
    const res = await syncMicrosoftUserToMaster({
      authUserId: user.id,
      email: user.email,
      userMetadata: user.user_metadata,
      providerToken: providerToken || null,
    });
    return { success: !!res.success };
  } catch {
    return { success: false };
  }
}

/** Looks up a user by email/UPN — checks local SAML/SCIM-synced user_master FIRST, then falls back to Microsoft Graph. */
export async function lookupMicrosoftUserPreviewAction(email: string): Promise<{
  success: boolean;
  found?: boolean;
  source?: "saml_scim" | "microsoft_graph";
  permissionDenied?: boolean;
  profile?: MicrosoftGraphProfile | null;
  matchedDepartmentId?: string | null;
  matchedDesignationId?: string | null;
  matchedManagerId?: string | null;
  photoDataUrl?: string | null;
  error?: string;
}> {
  try {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { success: false, error: "Enter a valid corporate email address first." };
    }

    const [canCreate, canUsers, canIdentity, isAdmin] = await Promise.all([
      checkServerPermission("USERS_CREATE"),
      checkServerPermission("USERS_MANAGE"),
      checkServerPermission("SETTINGS_IDENTITY_MANAGE"),
      checkServerPermission("SUPER_ADMIN"),
    ]);
    if (!(canCreate || canUsers || canIdentity || isAdmin)) {
      return { success: false, error: "Permission denied." };
    }

    // 1. SAML / SCIM-first lookup in local user_master (works without Azure User.Read.All)
    const { supabaseAdmin } = await import("@/lib/supabase/service_role");
    const safeEmail = cleanEmail.replace(/[,()]/g, "");
    const { data: localUser, error: localErr } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, first_name, last_name, email, user_principal_name, microsoft_id, department_id, department_name, designation_id, manager_id, ms_manager_name, ms_manager_email, mobile_phone, business_phone, job_title, office_location, company_name, employee_id, profile_photo, is_workspace_user, departments(name), designations!fk_user_master_designation(name)")
      .or(`email.ilike.${safeEmail},user_principal_name.ilike.${safeEmail}`)
      .eq("is_deleted", false)
      .limit(1)
      .maybeSingle();

    if (localErr) {
      console.error("[lookupMicrosoftUserPreviewAction] local lookup error:", localErr.message);
    }

    if (localUser) {
      const deptObj: any = Array.isArray(localUser.departments) ? localUser.departments[0] : localUser.departments;
      const desigObj: any = Array.isArray((localUser as any).designations) ? (localUser as any).designations[0] : (localUser as any).designations;
      const localProfile: MicrosoftGraphProfile = {
        microsoftId: localUser.microsoft_id || localUser.id,
        displayName: localUser.full_name || cleanEmail.split("@")[0],
        firstName: localUser.first_name || null,
        lastName: localUser.last_name || null,
        mail: localUser.email || cleanEmail,
        userPrincipalName: localUser.user_principal_name || localUser.email || cleanEmail,
        jobTitle: localUser.job_title || desigObj?.name || null,
        department: localUser.department_name || deptObj?.name || null,
        mobilePhone: localUser.mobile_phone || null,
        businessPhone: localUser.business_phone || null,
        officeLocation: localUser.office_location || null,
        companyName: localUser.company_name || null,
        employeeId: localUser.employee_id || null,
        manager: localUser.ms_manager_name || localUser.ms_manager_email
          ? { displayName: localUser.ms_manager_name || null, mail: localUser.ms_manager_email || null }
          : null,
      } as MicrosoftGraphProfile;

      // Auto-resolve department / designation / manager IDs if not yet linked on user_master
      let matchedDepartmentId = localUser.department_id || null;
      let matchedDesignationId = localUser.designation_id || null;
      let matchedManagerId = localUser.manager_id || null;
      if (!matchedDepartmentId || !matchedDesignationId || !matchedManagerId) {
        const alignment = await previewMicrosoftOrgAlignment(localProfile).catch(() => ({
          departmentId: null,
          designationId: null,
          managerId: null,
        }));
        if (!matchedDepartmentId) matchedDepartmentId = alignment.departmentId;
        if (!matchedDesignationId) matchedDesignationId = alignment.designationId;
        if (!matchedManagerId) matchedManagerId = alignment.managerId;
      }

      return {
        success: true,
        found: true,
        source: "saml_scim",
        profile: localProfile,
        matchedDepartmentId,
        matchedDesignationId,
        matchedManagerId,
        photoDataUrl: localUser.profile_photo || null,
      };
    }

    // 2. Fallback to Microsoft Graph only if not yet present in SAML/SCIM directory
    const { token, error: tokErr } = await acquireMicrosoftGraphToken();
    if (!token) {
      return {
        success: true,
        found: false,
        profile: null,
        error: tokErr || "Not yet synced via SAML/SCIM. Enter details manually — SAML will auto-sync on first login.",
      };
    }

    const lookup = await fetchMicrosoftUserByIdentifierDetailed(token, cleanEmail, { includeManager: true });
    if (lookup.permissionDenied) {
      return {
        success: true,
        found: false,
        permissionDenied: true,
        profile: null,
        error: "Not yet in SAML/SCIM directory. Enter name & department manually — SAML SSO login will auto-sync remaining details on first sign-in.",
      };
    }

    const profile = lookup.profile;
    if (!profile) {
      return { success: true, found: false, profile: null };
    }

    const [alignment, photo] = await Promise.all([
      previewMicrosoftOrgAlignment(profile),
      fetchMicrosoftUserPhotoByIdentifier(token, profile.microsoftId || cleanEmail),
    ]);

    const photoDataUrl = photo ? `data:${photo.contentType};base64,${photo.buffer.toString("base64")}` : null;

    return {
      success: true,
      found: true,
      source: "microsoft_graph",
      profile,
      matchedDepartmentId: alignment.departmentId,
      matchedDesignationId: alignment.designationId,
      matchedManagerId: alignment.managerId,
      photoDataUrl,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not look up user in directory." };
  }
}
