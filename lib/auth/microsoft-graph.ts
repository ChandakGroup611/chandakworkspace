import { supabaseAdmin } from "@/lib/supabase/service_role";
import { resilientFetch } from "@/lib/supabase/resilient-fetch";
import { acquireMicrosoftGraphToken } from "@/lib/utils/meet-azure";
import { linkManagerFromMicrosoft, takeManager } from "@/lib/users/manager";

export interface MicrosoftGraphManager {
  microsoftId?: string;
  displayName?: string;
  email?: string;
}

export interface MicrosoftGraphProfile {
  microsoftId?: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  userPrincipalName?: string;
  mailNickname?: string;
  jobTitle?: string;
  department?: string;
  officeLocation?: string;
  mobilePhone?: string;
  businessPhone?: string;
  companyName?: string;
  employeeId?: string;
  employeeType?: string;
  streetAddress?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  preferredLanguage?: string;
  usageLocation?: string;
  accountEnabled?: boolean;
  manager?: MicrosoftGraphManager | null;
}

const GRAPH_USER_SELECT =
  "id,displayName,givenName,surname,mail,userPrincipalName,mailNickname,jobTitle,department,officeLocation,mobilePhone,businessPhones,companyName,employeeId,employeeType,streetAddress,city,state,postalCode,country,preferredLanguage,usageLocation,accountEnabled";

function mapGraphUserResponse(data: any): MicrosoftGraphProfile {
  return {
    microsoftId: data?.id || undefined,
    displayName: data?.displayName || undefined,
    firstName: data?.givenName || undefined,
    lastName: data?.surname || undefined,
    email: data?.mail || undefined,
    userPrincipalName: data?.userPrincipalName || undefined,
    mailNickname: data?.mailNickname || undefined,
    jobTitle: data?.jobTitle || undefined,
    department: data?.department || undefined,
    officeLocation: data?.officeLocation || undefined,
    mobilePhone: data?.mobilePhone || undefined,
    businessPhone: Array.isArray(data?.businessPhones) && data.businessPhones.length > 0 ? data.businessPhones[0] : undefined,
    companyName: data?.companyName || undefined,
    employeeId: data?.employeeId || undefined,
    employeeType: data?.employeeType || undefined,
    streetAddress: data?.streetAddress || undefined,
    city: data?.city || undefined,
    state: data?.state || undefined,
    postalCode: data?.postalCode || undefined,
    country: data?.country || undefined,
    preferredLanguage: data?.preferredLanguage || undefined,
    usageLocation: data?.usageLocation || undefined,
    accountEnabled: typeof data?.accountEnabled === "boolean" ? data.accountEnabled : undefined,
  };
}

function mapGraphManagerResponse(data: any): MicrosoftGraphManager | null {
  if (!data || typeof data !== "object") return null;
  const email = (data.mail || data.userPrincipalName || "").toLowerCase().trim() || undefined;
  const displayName = data.displayName || undefined;
  const microsoftId = data.id || undefined;
  if (!email && !displayName && !microsoftId) return null;
  return { microsoftId, displayName, email };
}

async function fetchGraphWithStatus(
  url: string,
  accessToken: string,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: any | null; errorCode?: string; errorMessage?: string }> {
  if (!accessToken) return { ok: false, status: 401, data: null, errorMessage: "Missing access token" };
  try {
    const res = await resilientFetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...extraHeaders,
      },
    });
    if (!res.ok) {
      let errorCode: string | undefined;
      let errorMessage: string | undefined;
      try {
        const errJson = await res.json();
        errorCode = errJson?.error?.code;
        errorMessage = errJson?.error?.message;
      } catch {
        // non-JSON response
      }
      console.warn(`[Microsoft Graph] ${url} returned status ${res.status}${errorCode ? ` (${errorCode})` : ""}`);
      return { ok: false, status: res.status, data: null, errorCode, errorMessage };
    }
    return { ok: true, status: res.status, data: await res.json() };
  } catch (err: any) {
    console.warn(`[Microsoft Graph] Failed to fetch ${url}:`, err);
    return { ok: false, status: 0, data: null, errorMessage: err?.message || "Network error" };
  }
}

async function fetchGraphJson(url: string, accessToken: string): Promise<any | null> {
  const res = await fetchGraphWithStatus(url, accessToken);
  return res.data;
}

async function fetchGraphPhotoFromUrl(url: string, accessToken: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (res.status === 404 || res.status === 403 || !res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    const arrayBuffer = await res.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), contentType };
  } catch (err) {
    console.warn("[Microsoft Graph] Failed to fetch profile photo:", err);
    return null;
  }
}

/**
 * Safely fetches the authenticated user's profile from Microsoft Graph (/me).
 */
export async function fetchMicrosoftProfile(accessToken: string): Promise<MicrosoftGraphProfile | null> {
  const [data, mgr] = await Promise.all([
    fetchGraphJson(`https://graph.microsoft.com/v1.0/me?$select=${GRAPH_USER_SELECT}`, accessToken),
    fetchGraphJson("https://graph.microsoft.com/v1.0/me/manager?$select=id,displayName,mail,userPrincipalName", accessToken),
  ]);
  if (!data) return null;
  const profile = mapGraphUserResponse(data);
  profile.manager = mapGraphManagerResponse(mgr);
  return profile;
}

/**
 * Safely fetches the authenticated user's profile photo from Microsoft Graph (/me/photo/$value).
 */
export async function fetchMicrosoftProfilePhoto(accessToken: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  return fetchGraphPhotoFromUrl("https://graph.microsoft.com/v1.0/me/photo/$value", accessToken);
}

export interface MicrosoftUserLookupResult {
  profile: MicrosoftGraphProfile | null;
  status: number;
  permissionDenied: boolean;
  error?: string;
}

/**
 * App-only Graph fetch for any user in Microsoft Entra ID by object ID, UPN, or email,
 * returning HTTP status so callers distinguish `401/403` permission errors from `404` not found.
 */
export async function fetchMicrosoftUserByIdentifierDetailed(
  appAccessToken: string,
  identifier: string,
  options?: { includeManager?: boolean }
): Promise<MicrosoftUserLookupResult> {
  const id = String(identifier || "").trim();
  if (!appAccessToken || !id) {
    return { profile: null, status: 400, permissionDenied: false, error: "Missing token or user identifier." };
  }

  const direct = await fetchGraphWithStatus(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(id)}?$select=${GRAPH_USER_SELECT}`,
    appAccessToken
  );

  if (direct.status === 401 || direct.status === 403) {
    return {
      profile: null,
      status: direct.status,
      permissionDenied: true,
      error: direct.errorMessage || `Microsoft Graph denied directory read (HTTP ${direct.status}).`,
    };
  }

  let data = direct.data;
  if (!data && id.includes("@")) {
    const safeEmail = id.replace(/'/g, "''");
    const filter = encodeURIComponent(`mail eq '${safeEmail}' or userPrincipalName eq '${safeEmail}'`);
    const listRes = await fetchGraphWithStatus(
      `https://graph.microsoft.com/v1.0/users?$filter=${filter}&$select=${GRAPH_USER_SELECT}&$top=1`,
      appAccessToken
    );
    if (listRes.status === 401 || listRes.status === 403) {
      return {
        profile: null,
        status: listRes.status,
        permissionDenied: true,
        error: listRes.errorMessage || `Microsoft Graph denied directory read (HTTP ${listRes.status}).`,
      };
    }
    if (Array.isArray(listRes.data?.value) && listRes.data.value.length > 0) {
      data = listRes.data.value[0];
    } else {
      // Fallback: check proxyAddresses (SMTP alias) & otherMails
      const aliasFilter = encodeURIComponent(
        `otherMails/any(x:x eq '${safeEmail}') or proxyAddresses/any(p:p eq 'smtp:${safeEmail}')`
      );
      const aliasRes = await fetchGraphWithStatus(
        `https://graph.microsoft.com/v1.0/users?$filter=${aliasFilter}&$count=true&$select=${GRAPH_USER_SELECT}&$top=1`,
        appAccessToken,
        { ConsistencyLevel: "eventual" }
      );
      if (Array.isArray(aliasRes.data?.value) && aliasRes.data.value.length > 0) {
        data = aliasRes.data.value[0];
      }
    }
  }

  if (!data) {
    return { profile: null, status: direct.status || 404, permissionDenied: false };
  }

  const profile = mapGraphUserResponse(data);

  if (options?.includeManager !== false) {
    const lookupKey = profile.microsoftId || id;
    const mgrData = await fetchGraphJson(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(lookupKey)}/manager?$select=id,displayName,mail,userPrincipalName`,
      appAccessToken
    );
    profile.manager = mapGraphManagerResponse(mgrData);
  }

  return { profile, status: 200, permissionDenied: false };
}

/**
 * App-only Graph fetch for any user in Microsoft Entra ID by object ID, UPN, or email.
 * Falls back to `$filter=mail eq ...` when direct `/users/{id}` misses email aliases.
 */
export async function fetchMicrosoftUserByIdentifier(
  appAccessToken: string,
  identifier: string,
  options?: { includeManager?: boolean }
): Promise<MicrosoftGraphProfile | null> {
  const res = await fetchMicrosoftUserByIdentifierDetailed(appAccessToken, identifier, options);
  return res.profile;
}

export async function fetchMicrosoftUserPhotoByIdentifier(
  appAccessToken: string,
  identifier: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const id = String(identifier || "").trim();
  if (!appAccessToken || !id) return null;
  return fetchGraphPhotoFromUrl(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(id)}/photo/$value`,
    appAccessToken
  );
}

/**
 * Uploads a profile photo buffer to the Supabase Storage 'profiles' bucket.
 * Returns public URL if successful, or base64 data URI fallback.
 */
export async function uploadProfilePhoto(userId: string, photo: { buffer: Buffer; contentType: string }): Promise<string | null> {
  try {
    const filePath = `avatars/${userId}.jpg`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from("profiles")
      .upload(filePath, photo.buffer, {
        contentType: photo.contentType,
        upsert: true,
      });

    if (!uploadError) {
      const { data: publicUrlData } = supabaseAdmin.storage
        .from("profiles")
        .getPublicUrl(filePath);

      if (publicUrlData?.publicUrl) {
        return `${publicUrlData.publicUrl}?t=${Date.now()}`;
      }
    } else {
      console.warn("[Microsoft Graph] Storage upload warning:", uploadError.message);
    }

    // Fallback: Use base64 Data URI
    const base64 = photo.buffer.toString("base64");
    return `data:${photo.contentType};base64,${base64}`;
  } catch (err) {
    console.warn("[Microsoft Graph] uploadProfilePhoto error:", err);
    return null;
  }
}

export interface SyncMicrosoftUserParams {
  authUserId: string;
  email?: string | null;
  userMetadata?: Record<string, any> | null;
  providerToken?: string | null;
}

/**
 * Synchronizes Microsoft identity and Graph profile to Chandak User Master.
 * 
 * Rules:
 * 1. Matches existing user by auth ID, Microsoft OID, or email/UPN.
 * 2. Does not duplicate users on repeated logins.
 * 3. Never overwrites role_id, user_roles, user_modules, permissions, is_active, or is_deleted.
 * 4. Resolves department_id and designation_id if currently unassigned and match exists.
 * 5. Handles missing Graph data or permission restrictions safely without breaking login.
 */
export async function resolveOrgAlignmentFromMicrosoft(params: {
  departmentName?: string | null;
  jobTitle?: string | null;
  managerEmail?: string | null;
  managerMicrosoftId?: string | null;
  managerName?: string | null;
  currentDeptId?: string | null;
  currentDesigId?: string | null;
  currentManagerId?: string | null;
  excludeUserId?: string | null;
  autoCreateMissing?: boolean;
}): Promise<{ departmentId: string | null; designationId: string | null; managerId: string | null }> {
  let departmentId = params.currentDeptId || null;
  let designationId = params.currentDesigId || null;
  let managerId = params.currentManagerId || null;
  const shouldAutoCreate = params.autoCreateMissing !== false;

  const toMasterCode = (raw: string, prefix: string) => {
    const cleaned = raw
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32);
    return cleaned || `${prefix}_${Date.now().toString(36).toUpperCase()}`;
  };

  if (!departmentId && params.departmentName?.trim()) {
    const cleanDeptName = params.departmentName.trim();
    const { data: matchedDept } = await supabaseAdmin
      .from("departments")
      .select("id")
      .ilike("name", cleanDeptName)
      .eq("is_deleted", false)
      .maybeSingle();
    if (matchedDept?.id) {
      departmentId = matchedDept.id;
    } else if (shouldAutoCreate) {
      const { data: createdDept, error: deptErr } = await supabaseAdmin
        .from("departments")
        .insert({
          code: toMasterCode(cleanDeptName, "DEPT"),
          name: cleanDeptName,
          is_active: true,
          is_deleted: false,
          description: "Auto-created from SAML / SCIM sync",
        })
        .select("id")
        .maybeSingle();
      if (!deptErr && createdDept?.id) {
        departmentId = createdDept.id;
      } else {
        // Handle race/duplicate code safely by re-querying case-insensitively
        const { data: retryDept } = await supabaseAdmin
          .from("departments")
          .select("id")
          .ilike("name", cleanDeptName)
          .eq("is_deleted", false)
          .maybeSingle();
        if (retryDept?.id) departmentId = retryDept.id;
      }
    }
  }

  if (!designationId && params.jobTitle?.trim()) {
    const cleanTitle = params.jobTitle.trim();
    const { data: matchedDesig } = await supabaseAdmin
      .from("designations")
      .select("id")
      .ilike("name", cleanTitle)
      .eq("is_deleted", false)
      .maybeSingle();
    if (matchedDesig?.id) {
      designationId = matchedDesig.id;
    } else if (shouldAutoCreate) {
      const { data: createdDesig, error: desigErr } = await supabaseAdmin
        .from("designations")
        .insert({
          code: toMasterCode(cleanTitle, "DESIG"),
          name: cleanTitle,
          department_id: departmentId || null,
          is_active: true,
          is_deleted: false,
          description: "Auto-created from SAML / SCIM sync",
        })
        .select("id")
        .maybeSingle();
      if (!desigErr && createdDesig?.id) {
        designationId = createdDesig.id;
      } else {
        const { data: retryDesig } = await supabaseAdmin
          .from("designations")
          .select("id")
          .ilike("name", cleanTitle)
          .eq("is_deleted", false)
          .maybeSingle();
        if (retryDesig?.id) designationId = retryDesig.id;
      }
    }
  }

  if (!managerId && (params.managerMicrosoftId || params.managerEmail || params.managerName)) {
    if (params.managerMicrosoftId) {
      const { data: mgrByMs } = await supabaseAdmin
        .from("user_master")
        .select("id")
        .eq("microsoft_id", params.managerMicrosoftId)
        .eq("is_deleted", false)
        .maybeSingle();
      if (mgrByMs?.id && mgrByMs.id !== params.excludeUserId) {
        managerId = mgrByMs.id;
      }
    }
    if (!managerId && params.managerEmail) {
      const cleanEmail = params.managerEmail.trim().toLowerCase();
      const { data: mgrByEmail } = await supabaseAdmin
        .from("user_master")
        .select("id")
        .or(`email.ilike.${cleanEmail},user_principal_name.ilike.${cleanEmail}`)
        .eq("is_deleted", false)
        .limit(1)
        .maybeSingle();
      if (mgrByEmail?.id && mgrByEmail.id !== params.excludeUserId) {
        managerId = mgrByEmail.id;
      }
    }
    if (!managerId && params.managerName?.trim()) {
      const cleanMgrName = params.managerName.trim();
      const { data: mgrMatches } = await supabaseAdmin
        .from("user_master")
        .select("id")
        .ilike("full_name", cleanMgrName)
        .eq("is_deleted", false)
        .limit(2);
      // Only link by display name when unambiguous (exactly 1 active user matches)
      if (mgrMatches && mgrMatches.length === 1 && mgrMatches[0].id !== params.excludeUserId) {
        managerId = mgrMatches[0].id;
      }
    }
  }

  return { departmentId, designationId, managerId };
}

export async function previewMicrosoftOrgAlignment(profile: MicrosoftGraphProfile) {
  return resolveOrgAlignmentFromMicrosoft({
    departmentName: profile.department,
    jobTitle: profile.jobTitle,
    managerEmail: profile.manager?.email,
    managerMicrosoftId: profile.manager?.microsoftId,
    autoCreateMissing: false,
  });
}

export function buildMicrosoftUpdatePayload(params: {
  nowIso: string;
  lastLogin?: boolean;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  msId?: string | null;
  upn?: string | null;
  mailNickname?: string | null;
  jobTitle?: string | null;
  departmentName?: string | null;
  officeLocation?: string | null;
  mobilePhone?: string | null;
  businessPhone?: string | null;
  companyName?: string | null;
  employeeId?: string | null;
  employeeType?: string | null;
  streetAddress?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  preferredLanguage?: string | null;
  usageLocation?: string | null;
  msManagerName?: string | null;
  msManagerEmail?: string | null;
  msAccountEnabled?: boolean;
  photoUrl?: string | null;
  resolvedDepartmentId?: string | null;
  existingDepartmentId?: string | null;
  resolvedDesignationId?: string | null;
  existingDesignationId?: string | null;
  resolvedManagerId?: string | null;
  existingManagerId?: string | null;
}): Record<string, any> {
  const payload: Record<string, any> = {
    updated_at: params.nowIso,
    ms_profile_synced_at: params.nowIso,
  };
  if (params.lastLogin) payload.last_login_at = params.nowIso;
  if (params.fullName) payload.full_name = params.fullName;
  if (params.firstName) payload.first_name = params.firstName;
  if (params.lastName) payload.last_name = params.lastName;
  if (params.msId) payload.microsoft_id = params.msId;
  if (params.upn) payload.user_principal_name = params.upn;
  if (params.mailNickname) payload.mail_nickname = params.mailNickname;
  if (params.jobTitle) payload.job_title = params.jobTitle;
  if (params.departmentName) payload.department_name = params.departmentName;
  if (params.officeLocation) payload.office_location = params.officeLocation;
  if (params.mobilePhone) payload.mobile_phone = params.mobilePhone;
  if (params.businessPhone) payload.business_phone = params.businessPhone;
  if (params.companyName) payload.company_name = params.companyName;
  if (params.employeeId) payload.employee_id = params.employeeId;
  if (params.employeeType) payload.employee_type = params.employeeType;
  if (params.streetAddress) payload.street_address = params.streetAddress;
  if (params.city) payload.city = params.city;
  if (params.state) payload.state = params.state;
  if (params.postalCode) payload.postal_code = params.postalCode;
  if (params.country) payload.country = params.country;
  if (params.preferredLanguage) payload.preferred_language = params.preferredLanguage;
  if (params.usageLocation) payload.usage_location = params.usageLocation;
  if (params.msManagerName) payload.ms_manager_name = params.msManagerName;
  if (params.msManagerEmail) payload.ms_manager_email = params.msManagerEmail;
  if (typeof params.msAccountEnabled === "boolean") payload.ms_account_enabled = params.msAccountEnabled;
  if (params.resolvedDepartmentId && !params.existingDepartmentId) payload.department_id = params.resolvedDepartmentId;
  if (params.resolvedDesignationId && !params.existingDesignationId) payload.designation_id = params.resolvedDesignationId;
  if (params.resolvedManagerId && !params.existingManagerId) payload.manager_id = params.resolvedManagerId;
  if (params.photoUrl) payload.profile_photo = params.photoUrl;
  return payload;
}

export async function syncMicrosoftUserToMaster({
  authUserId,
  email,
  userMetadata,
  providerToken,
}: SyncMicrosoftUserParams): Promise<{
  success: boolean;
  userRecord: any;
  isNewUser: boolean;
}> {
  try {
    // Step 1: Extract Graph Profile from providerToken (/me), or fall back to app-only Graph using configured Azure keys
    let graphProfile: MicrosoftGraphProfile | null = null;
    let photoUrl: string | null = null;

    if (providerToken) {
      const [profileResult, photoResult] = await Promise.all([
        fetchMicrosoftProfile(providerToken),
        fetchMicrosoftProfilePhoto(providerToken),
      ]);
      graphProfile = profileResult;

      if (photoResult) {
        photoUrl = await uploadProfilePhoto(authUserId, photoResult);
      }
    }

    if (!graphProfile) {
      const lookupId = userMetadata?.oid || userMetadata?.preferred_username || email || userMetadata?.email;
      if (lookupId) {
        const { token: appToken } = await acquireMicrosoftGraphToken();
        if (appToken) {
          const [profileResult, photoResult] = await Promise.all([
            fetchMicrosoftUserByIdentifier(appToken, String(lookupId)),
            photoUrl ? Promise.resolve(null) : fetchMicrosoftUserPhotoByIdentifier(appToken, String(lookupId)),
          ]);
          if (profileResult) graphProfile = profileResult;
          if (photoResult) photoUrl = await uploadProfilePhoto(authUserId, photoResult);
        }
      }
    }

    // Step 2: Combine Graph Profile with ID Token user_metadata fallbacks
    const msId = graphProfile?.microsoftId || userMetadata?.oid || userMetadata?.sub || undefined;
    const resolvedEmail = (graphProfile?.email || email || userMetadata?.email || userMetadata?.preferred_username || "").toLowerCase().trim();
    const upn = (graphProfile?.userPrincipalName || userMetadata?.preferred_username || userMetadata?.email || "").toLowerCase().trim();
    const fullName = graphProfile?.displayName || userMetadata?.full_name || userMetadata?.name || (resolvedEmail ? resolvedEmail.split("@")[0] : "Chandak Personnel");
    const firstName = graphProfile?.firstName || userMetadata?.given_name || undefined;
    const lastName = graphProfile?.lastName || userMetadata?.family_name || undefined;
    const jobTitle = graphProfile?.jobTitle || undefined;
    const departmentName = graphProfile?.department || undefined;
    const officeLocation = graphProfile?.officeLocation || undefined;
    const mobilePhone = graphProfile?.mobilePhone || undefined;
    const businessPhone = graphProfile?.businessPhone || undefined;
    const companyName = graphProfile?.companyName || undefined;

    // Step 3: Match existing user in user_master
    // 3a. Match by exact auth ID
    let existingUser: any = null;
    const { data: userById } = await supabaseAdmin
      .from("user_master")
      .select("*")
      .eq("id", authUserId)
      .maybeSingle();

    existingUser = userById;

    // 3b. Match by stable Microsoft ID
    if (!existingUser && msId) {
      const { data: userByMsId } = await supabaseAdmin
        .from("user_master")
        .select("*")
        .eq("microsoft_id", msId)
        .maybeSingle();

      existingUser = userByMsId;
    }

    // 3c. Match by email or UPN (case-insensitive)
    if (!existingUser && (resolvedEmail || upn)) {
      let query = supabaseAdmin.from("user_master").select("*");
      if (resolvedEmail && upn && resolvedEmail !== upn) {
        query = query.or(`email.ilike.${resolvedEmail},user_principal_name.ilike.${upn}`);
      } else if (resolvedEmail) {
        query = query.ilike("email", resolvedEmail);
      } else {
        query = query.ilike("user_principal_name", upn);
      }

      const { data: userByEmail } = await query.maybeSingle();
      existingUser = userByEmail;
    }

    // Step 4: Department, Designation & Manager matching (if currently unassigned)
    const { departmentId: resolvedDepartmentId, designationId: resolvedDesignationId, managerId: resolvedManagerId } =
      await resolveOrgAlignmentFromMicrosoft({
        departmentName,
        jobTitle,
        managerEmail: graphProfile?.manager?.email,
        managerMicrosoftId: graphProfile?.manager?.microsoftId,
        currentDeptId: existingUser?.department_id,
        currentDesigId: existingUser?.designation_id,
        currentManagerId: existingUser?.manager_id,
        excludeUserId: existingUser?.id || authUserId,
      });

    const nowIso = new Date().toISOString();

    // Step 5: Update Existing User or Provision New User
    if (existingUser) {
      const updatePayload = buildMicrosoftUpdatePayload({
        nowIso,
        lastLogin: true,
        fullName: graphProfile?.displayName || fullName,
        firstName,
        lastName,
        msId,
        upn,
        mailNickname: graphProfile?.mailNickname,
        jobTitle,
        departmentName,
        officeLocation,
        mobilePhone,
        businessPhone,
        companyName,
        employeeId: graphProfile?.employeeId,
        employeeType: graphProfile?.employeeType,
        streetAddress: graphProfile?.streetAddress,
        city: graphProfile?.city,
        state: graphProfile?.state,
        postalCode: graphProfile?.postalCode,
        country: graphProfile?.country,
        preferredLanguage: graphProfile?.preferredLanguage,
        usageLocation: graphProfile?.usageLocation,
        msManagerName: graphProfile?.manager?.displayName,
        msManagerEmail: graphProfile?.manager?.email,
        msAccountEnabled: graphProfile?.accountEnabled,
        photoUrl,
        resolvedDepartmentId,
        existingDepartmentId: existingUser.department_id,
        resolvedDesignationId,
        existingDesignationId: existingUser.designation_id,
        resolvedManagerId,
        existingManagerId: existingUser.manager_id,
      });

      const newManagerId = takeManager(updatePayload);
      const { data: updatedRecord, error: updateError } = await supabaseAdmin
        .from("user_master")
        .update(updatePayload)
        .eq("id", existingUser.id)
        .select()
        .single();

      if (updateError) {
        console.warn("[Microsoft Graph] Failed to update user_master profile:", updateError.message);
        return { success: true, userRecord: existingUser, isNewUser: false };
      }

      const linkedManagerId = await linkManagerFromMicrosoft(existingUser.id, newManagerId);
      if (linkedManagerId && updatedRecord) updatedRecord.manager_id = linkedManagerId;
      return { success: true, userRecord: updatedRecord || existingUser, isNewUser: false };
    }

    // Step 6: Do NOT auto-provision uninvited users or auto-grant operational modules.
    // Only users explicitly invited / granted access by an administrator in Chandak Workspace may sign in.
    console.info(`[Microsoft Graph] Blocked auto-provisioning for uninvited account: ${resolvedEmail || upn || authUserId}`);
    return { success: true, userRecord: null, isNewUser: false };
  } catch (err: any) {
    console.error("[Microsoft Graph] syncMicrosoftUserToMaster error:", err);
    return { success: false, userRecord: null, isNewUser: false };
  }
}

/**
 * Fetches a user's Microsoft Graph profile + photo using the centrally configured
 * Azure app token and syncs all Microsoft attributes as-is into `user_master`.
 */
export async function syncExistingUserFromMicrosoft(
  userRow: {
    id: string;
    email?: string | null;
    user_principal_name?: string | null;
    microsoft_id?: string | null;
    department_id?: string | null;
    designation_id?: string | null;
    manager_id?: string | null;
  },
  appToken: string,
  options?: {
    prefetchedProfile?: MicrosoftGraphProfile | null;
  }
): Promise<{ updated: boolean; profile?: MicrosoftGraphProfile | null; userRecord?: any; reason?: string }> {
  const candidates = Array.from(
    new Set(
      [userRow.microsoft_id, userRow.user_principal_name, userRow.email]
        .map((s) => String(s || "").trim())
        .filter(Boolean)
    )
  );
  if (candidates.length === 0 && !options?.prefetchedProfile) {
    return { updated: false, reason: "No Microsoft ID, UPN, or email on record" };
  }

  let graphProfile: MicrosoftGraphProfile | null = options?.prefetchedProfile || null;
  let matchedIdentifier: string | null = graphProfile?.microsoftId || graphProfile?.userPrincipalName || candidates[0] || null;
  if (!graphProfile) {
    for (const id of candidates) {
      graphProfile = await fetchMicrosoftUserByIdentifier(appToken, id);
      if (graphProfile) {
        matchedIdentifier = graphProfile.microsoftId || id;
        break;
      }
    }
  }
  if (!graphProfile || !matchedIdentifier) {
    return { updated: false, reason: "User not found in Microsoft Entra directory" };
  }

  const photoResult = await fetchMicrosoftUserPhotoByIdentifier(appToken, graphProfile.microsoftId || matchedIdentifier);
  const photoUrl = photoResult ? await uploadProfilePhoto(userRow.id, photoResult) : null;

  const { departmentId: resolvedDepartmentId, designationId: resolvedDesignationId, managerId: resolvedManagerId } =
    await resolveOrgAlignmentFromMicrosoft({
      departmentName: graphProfile.department,
      jobTitle: graphProfile.jobTitle,
      managerEmail: graphProfile.manager?.email,
      managerMicrosoftId: graphProfile.manager?.microsoftId,
      currentDeptId: userRow.department_id,
      currentDesigId: userRow.designation_id,
      currentManagerId: userRow.manager_id,
      excludeUserId: userRow.id,
    });

  const nowIso = new Date().toISOString();
  const updatePayload = buildMicrosoftUpdatePayload({
    nowIso,
    fullName: graphProfile.displayName,
    firstName: graphProfile.firstName,
    lastName: graphProfile.lastName,
    msId: graphProfile.microsoftId,
    upn: graphProfile.userPrincipalName ? graphProfile.userPrincipalName.toLowerCase() : null,
    mailNickname: graphProfile.mailNickname,
    jobTitle: graphProfile.jobTitle,
    departmentName: graphProfile.department,
    officeLocation: graphProfile.officeLocation,
    mobilePhone: graphProfile.mobilePhone,
    businessPhone: graphProfile.businessPhone,
    companyName: graphProfile.companyName,
    employeeId: graphProfile.employeeId,
    employeeType: graphProfile.employeeType,
    streetAddress: graphProfile.streetAddress,
    city: graphProfile.city,
    state: graphProfile.state,
    postalCode: graphProfile.postalCode,
    country: graphProfile.country,
    preferredLanguage: graphProfile.preferredLanguage,
    usageLocation: graphProfile.usageLocation,
    msManagerName: graphProfile.manager?.displayName,
    msManagerEmail: graphProfile.manager?.email,
    msAccountEnabled: graphProfile.accountEnabled,
    photoUrl,
    resolvedDepartmentId,
    existingDepartmentId: userRow.department_id,
    resolvedDesignationId,
    existingDesignationId: userRow.designation_id,
    resolvedManagerId,
    existingManagerId: userRow.manager_id,
  });

  const newManagerId = takeManager(updatePayload);
  const { data: updatedRecord, error } = await supabaseAdmin
    .from("user_master")
    .update(updatePayload)
    .eq("id", userRow.id)
    .select()
    .single();

  if (error) {
    return { updated: false, reason: error.message };
  }
  const linkedManagerId = await linkManagerFromMicrosoft(userRow.id, newManagerId);
  if (linkedManagerId && updatedRecord) updatedRecord.manager_id = linkedManagerId;
  return { updated: true, profile: graphProfile, userRecord: updatedRecord };
}

/**
 * Second-pass manager linker after bulk Microsoft directory sync, so users whose manager
 * was synced later in the same run get their `manager_id` resolved automatically.
 */
export async function resolveSyncedManagersPass2(): Promise<number> {
  const { data: rows } = await supabaseAdmin
    .from("user_master")
    .select("id, email, user_principal_name, microsoft_id, manager_id, ms_manager_email")
    .eq("is_deleted", false)
    .not("ms_manager_email", "is", null);

  if (!rows || rows.length === 0) return 0;

  const byKey = new Map<string, string>();
  for (const r of rows) {
    if (r.email) byKey.set(String(r.email).trim().toLowerCase(), r.id);
    if (r.user_principal_name) byKey.set(String(r.user_principal_name).trim().toLowerCase(), r.id);
  }

  // Also include users without ms_manager_email (e.g. top-level managers)
  const { data: allActive } = await supabaseAdmin
    .from("user_master")
    .select("id, email, user_principal_name")
    .eq("is_deleted", false);
  for (const r of allActive || []) {
    if (r.email) byKey.set(String(r.email).trim().toLowerCase(), r.id);
    if (r.user_principal_name) byKey.set(String(r.user_principal_name).trim().toLowerCase(), r.id);
  }

  let linked = 0;
  for (const r of rows) {
    if (r.manager_id || !r.ms_manager_email) continue;
    const mgrId = byKey.get(String(r.ms_manager_email).trim().toLowerCase());
    if (mgrId && mgrId !== r.id && (await linkManagerFromMicrosoft(r.id, mgrId))) linked++;
  }
  return linked;
}
