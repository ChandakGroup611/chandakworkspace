import {
  buildMicrosoftUpdatePayload,
  resolveOrgAlignmentFromMicrosoft,
} from "@/lib/auth/microsoft-graph";

export const SCIM_USER_SELECT =
  "id, full_name, first_name, last_name, email, user_principal_name, user_code, microsoft_id, job_title, department_name, department_id, designation_id, office_location, mobile_phone, business_phone, company_name, employee_id, ms_account_enabled, ms_profile_synced_at, is_active, is_deleted, created_at, updated_at";

const ENTERPRISE_SCHEMA = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";
const CORE_USER_SCHEMA = "urn:ietf:names:tc:scim:schemas:core:2.0:User";

export function toScimUser(row: any) {
  const fullName = String(row.full_name || row.email || "");
  const parts = fullName.trim().split(/\s+/);
  const givenName = row.first_name || parts[0] || "";
  const familyName = row.last_name || (parts.length > 1 ? parts.slice(1).join(" ") : "");

  const phoneNumbers: Array<{ type: string; value: string; primary?: boolean }> = [];
  if (row.business_phone) {
    phoneNumbers.push({ type: "work", value: String(row.business_phone), primary: true });
  }
  if (row.mobile_phone) {
    phoneNumbers.push({ type: "mobile", value: String(row.mobile_phone) });
  }

  return {
    schemas: [CORE_USER_SCHEMA, ENTERPRISE_SCHEMA],
    id: row.id,
    externalId: row.microsoft_id || row.user_code || row.id,
    userName: row.email,
    displayName: fullName,
    title: row.job_title || undefined,
    name: {
      formatted: fullName,
      givenName,
      familyName,
    },
    emails: row.email ? [{ value: row.email, type: "work", primary: true }] : [],
    phoneNumbers: phoneNumbers.length > 0 ? phoneNumbers : undefined,
    addresses: row.office_location
      ? [{ type: "work", locality: String(row.office_location) }]
      : undefined,
    active: Boolean(row.is_active) && !row.is_deleted,
    [ENTERPRISE_SCHEMA]: {
      employeeNumber: row.employee_id || undefined,
      department: row.department_name || undefined,
      organization: row.company_name || undefined,
    },
    meta: {
      resourceType: "User",
      created: row.created_at || undefined,
      lastModified: row.updated_at || undefined,
    },
  };
}

export interface ExtractedScimAttributes {
  email?: string;
  upn?: string;
  externalId?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  active?: boolean;
  jobTitle?: string;
  departmentName?: string;
  employeeId?: string;
  companyName?: string;
  officeLocation?: string;
  mobilePhone?: string;
  businessPhone?: string;
  managerMicrosoftId?: string;
  managerName?: string;
  managerEmail?: string;
}

export function extractScimAttributesFromPayload(body: any): ExtractedScimAttributes {
  const ent = body?.[ENTERPRISE_SCHEMA] || body?.[ENTERPRISE_SCHEMA.toLowerCase()] || {};
  const emailFromList = Array.isArray(body?.emails)
    ? body.emails.find((e: any) => e?.primary)?.value || body.emails[0]?.value
    : "";
  const rawEmail = String(body?.userName || emailFromList || "")
    .trim()
    .toLowerCase();

  const phoneList = Array.isArray(body?.phoneNumbers) ? body.phoneNumbers : [];
  const mobileEntry = phoneList.find((p: any) => String(p?.type || "").toLowerCase() === "mobile");
  const workPhoneEntry = phoneList.find((p: any) => String(p?.type || "").toLowerCase() === "work");

  const addrList = Array.isArray(body?.addresses) ? body.addresses : [];
  const workAddr = addrList.find((a: any) => String(a?.type || "").toLowerCase() === "work") || addrList[0];

  const firstName = body?.name?.givenName ? String(body.name.givenName).trim().slice(0, 80) : undefined;
  const lastName = body?.name?.familyName ? String(body.name.familyName).trim().slice(0, 80) : undefined;
  const formattedName = String(
    body?.name?.formatted ||
      [firstName, lastName].filter(Boolean).join(" ") ||
      body?.displayName ||
      ""
  )
    .trim()
    .slice(0, 120);

  const mgrObj = ent?.manager && typeof ent.manager === "object" ? ent.manager : undefined;
  const managerMicrosoftId = mgrObj?.value ? String(mgrObj.value).trim().slice(0, 160) : undefined;
  const managerName = mgrObj?.displayName ? String(mgrObj.displayName).trim().slice(0, 120) : undefined;
  const managerEmail =
    typeof mgrObj?.email === "string" && mgrObj.email.includes("@")
      ? mgrObj.email.trim().toLowerCase()
      : undefined;

  return {
    email: rawEmail || undefined,
    upn: body?.userName ? String(body.userName).trim().toLowerCase() : rawEmail || undefined,
    externalId: body?.externalId ? String(body.externalId).trim().slice(0, 160) : undefined,
    fullName: formattedName || undefined,
    firstName,
    lastName,
    active: typeof body?.active === "boolean" ? body.active : undefined,
    jobTitle: body?.title ? String(body.title).trim().slice(0, 120) : undefined,
    departmentName: ent?.department ? String(ent.department).trim().slice(0, 120) : undefined,
    employeeId: ent?.employeeNumber ? String(ent.employeeNumber).trim().slice(0, 80) : undefined,
    companyName: ent?.organization ? String(ent.organization).trim().slice(0, 120) : undefined,
    officeLocation: workAddr?.locality ? String(workAddr.locality).trim().slice(0, 120) : undefined,
    mobilePhone: mobileEntry?.value ? String(mobileEntry.value).trim().slice(0, 40) : undefined,
    businessPhone: workPhoneEntry?.value ? String(workPhoneEntry.value).trim().slice(0, 40) : undefined,
    managerMicrosoftId,
    managerName,
    managerEmail,
  };
}

/** Applies SCIM PATCH `Operations[]` cleanly into structured attributes. */
export function applyScimPatchOperations(
  operations: Array<{ op?: string; path?: string; value?: any }>
): ExtractedScimAttributes {
  const acc: ExtractedScimAttributes = {};

  const assignByKey = (rawPath: string, value: any) => {
    const p = rawPath.trim().toLowerCase();
    if (!p) {
      if (value && typeof value === "object") {
        Object.assign(acc, stripUndefined(extractScimAttributesFromPayload(value)));
        // Handle enterprise URI keys flattened inside object value
        for (const [k, v] of Object.entries(value)) {
          assignByKey(k, v);
        }
      }
      return;
    }

    if (p === "active") {
      if (typeof value === "boolean") acc.active = value;
      else if (typeof value === "string") acc.active = value.toLowerCase() !== "false";
    } else if (p === "username") {
      if (typeof value === "string" && value.includes("@")) {
        acc.upn = value.trim().toLowerCase();
        acc.email = value.trim().toLowerCase();
      }
    } else if (p === "externalid") {
      if (typeof value === "string") acc.externalId = value.trim().slice(0, 160);
    } else if (p === "name.formatted" || p === "displayname") {
      if (typeof value === "string") acc.fullName = value.trim().slice(0, 120);
    } else if (p === "name.givenname") {
      if (typeof value === "string") acc.firstName = value.trim().slice(0, 80);
    } else if (p === "name.familyname") {
      if (typeof value === "string") acc.lastName = value.trim().slice(0, 80);
    } else if (p === "title") {
      if (typeof value === "string") acc.jobTitle = value.trim().slice(0, 120);
    } else if (p.startsWith("emails") && (typeof value === "string" || value?.[0]?.value)) {
      const mail = typeof value === "string" ? value : value?.[0]?.value;
      if (mail && String(mail).includes("@")) acc.email = String(mail).trim().toLowerCase();
    } else if (p.includes("phonenumbers") && p.includes("mobile")) {
      const v = typeof value === "string" ? value : value?.[0]?.value;
      if (v) acc.mobilePhone = String(v).trim().slice(0, 40);
    } else if (p.includes("phonenumbers") && p.includes("work")) {
      const v = typeof value === "string" ? value : value?.[0]?.value;
      if (v) acc.businessPhone = String(v).trim().slice(0, 40);
    } else if (p.includes("addresses") && p.includes("locality")) {
      const v = typeof value === "string" ? value : value?.[0]?.value;
      if (v) acc.officeLocation = String(v).trim().slice(0, 120);
    } else if (p.endsWith(":department") || p === "department") {
      if (typeof value === "string") acc.departmentName = value.trim().slice(0, 120);
    } else if (p.endsWith(":employeenumber") || p === "employeenumber") {
      if (typeof value === "string") acc.employeeId = value.trim().slice(0, 80);
    } else if (p.endsWith(":organization") || p === "organization") {
      if (typeof value === "string") acc.companyName = value.trim().slice(0, 120);
    } else if (p.endsWith(":manager.value") || p === "manager.value") {
      if (typeof value === "string") acc.managerMicrosoftId = value.trim().slice(0, 160);
    } else if (p.endsWith(":manager.displayname") || p === "manager.displayname") {
      if (typeof value === "string") acc.managerName = value.trim().slice(0, 120);
    } else if (p.endsWith(":manager") || p === "manager") {
      if (typeof value === "string") {
        if (value.includes("@")) acc.managerEmail = value.trim().toLowerCase();
        else acc.managerMicrosoftId = value.trim().slice(0, 160);
      } else if (value && typeof value === "object") {
        if (value.value) acc.managerMicrosoftId = String(value.value).trim().slice(0, 160);
        if (value.displayName) acc.managerName = String(value.displayName).trim().slice(0, 120);
        if (typeof value.email === "string" && value.email.includes("@")) {
          acc.managerEmail = value.email.trim().toLowerCase();
        }
      }
    }
  };

  for (const op of operations) {
    const opName = String(op?.op || "replace").toLowerCase();
    if (opName === "remove") {
      if (String(op?.path || "").toLowerCase() === "active") acc.active = false;
      continue;
    }
    assignByKey(String(op?.path || ""), op?.value);
  }

  if (!acc.fullName && (acc.firstName || acc.lastName)) {
    acc.fullName = [acc.firstName, acc.lastName].filter(Boolean).join(" ").trim();
  }
  return acc;
}

function stripUndefined<T extends Record<string, any>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) (out as any)[k] = v;
  }
  return out;
}

/** Builds a clean user_master update payload from SCIM attributes without mutating ERP RBAC roles/modules. */
export async function buildScimUserMasterUpdate(
  attrs: ExtractedScimAttributes,
  existingRow: {
    id: string;
    department_id?: string | null;
    designation_id?: string | null;
    manager_id?: string | null;
  }
): Promise<Record<string, any>> {
  const nowIso = new Date().toISOString();
  const { departmentId, designationId, managerId } = await resolveOrgAlignmentFromMicrosoft({
    departmentName: attrs.departmentName,
    jobTitle: attrs.jobTitle,
    managerEmail: attrs.managerEmail,
    managerMicrosoftId: attrs.managerMicrosoftId,
    managerName: attrs.managerName,
    currentDeptId: existingRow.department_id,
    currentDesigId: existingRow.designation_id,
    currentManagerId: existingRow.manager_id,
    excludeUserId: existingRow.id,
  });

  const payload = buildMicrosoftUpdatePayload({
    nowIso,
    lastLogin: false,
    fullName: attrs.fullName,
    firstName: attrs.firstName,
    lastName: attrs.lastName,
    msId: attrs.externalId,
    upn: attrs.upn,
    jobTitle: attrs.jobTitle,
    departmentName: attrs.departmentName,
    officeLocation: attrs.officeLocation,
    mobilePhone: attrs.mobilePhone,
    businessPhone: attrs.businessPhone,
    companyName: attrs.companyName,
    employeeId: attrs.employeeId,
    msManagerName: attrs.managerName,
    msManagerEmail: attrs.managerEmail,
    msAccountEnabled: attrs.active,
    resolvedDepartmentId: departmentId,
    existingDepartmentId: existingRow.department_id,
    resolvedDesignationId: designationId,
    existingDesignationId: existingRow.designation_id,
    resolvedManagerId: managerId,
    existingManagerId: existingRow.manager_id,
  });

  if (typeof attrs.active === "boolean") {
    payload.is_active = attrs.active;
    if (attrs.active) payload.is_deleted = false;
  }
  return payload;
}
