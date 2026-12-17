# Chandak Workspace — SAML 2.0 & Microsoft Entra ID Vendor Handoff Form

**Application:** Chandak Workspace ERP (`https://chandakgroup.tech`)  
**Role:** SAML 2.0 Service Provider (SP)  
**Identity Provider:** Microsoft Entra ID (Azure AD)  
**Existing Authentication:** Microsoft 365 OIDC SSO stays active without disruption alongside SAML setup.

---

## Part 1: Chandak Workspace SP Details (Pre-filled — Share with Vendor / Entra ID Admin)

Please configure these exact values in your **Microsoft Entra ID → Enterprise Applications → Single sign-on (SAML 2.0)** setup:

| Field | Value to Configure in Entra ID | Notes |
| :--- | :--- | :--- |
| **Identifier (SP Entity ID)** | `https://chandakgroup.tech/api/auth/saml/metadata` | Primary unique SAML Service Provider Entity ID |
| **Reply URL (Assertion Consumer Service / ACS URL)** | `https://chandakgroup.tech/api/auth/saml/acs` | Binding: **HTTP-POST** (`index="1"`, `isDefault="true"`) |
| **Sign-on URL (SP-Initiated Login)** | `https://chandakgroup.tech/api/auth/saml/login` | Initiates SP SAML `AuthnRequest` redirect to Entra ID |
| **Logout URL (Single Logout, optional)** | `https://chandakgroup.tech/api/auth/saml/logout` | Optional SAML Single Logout endpoint |
| **RelayState** | *(Leave blank / dynamic)* | Preserves deep link destination cleanly |
| **SP Metadata XML** | Available via Chandak Workspace (`Settings → Microsoft & identity → Service provider (SP) → Download SP metadata XML`) | Public SP descriptor only; contains no private keys or secrets |
| **Unique User Identifier (Name ID)** | `user.mail` (Email format) | Fallback to `user.userprincipalname` only if `user.mail` empty |
| **NameID Format** | `urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress` | Required for account verification |

### Required SAML User Attributes & Claims (Configure in Entra ID → Attributes & Claims)

| Claim Name / Short Name | Exact Entra ID Namespace / URI | Entra Source Attribute | Purpose in Chandak Workspace |
| :--- | :--- | :--- | :--- |
| `objectidentifier` (OID) | `http://schemas.microsoft.com/identity/claims/objectidentifier` | `user.objectid` | **Primary stable link key** (`user_master.microsoft_id`) |
| `tenantid` (TID) | `http://schemas.microsoft.com/identity/claims/tenantid` | `user.tenantid` | Tenant isolation verification |
| `emailaddress` | `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress` | `user.mail` | Verified `@chandakgroup.com` match |
| `upn` | `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn` | `user.userprincipalname` | Secondary UPN sync |
| `givenname` & `surname` | `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname` / `surname` | `user.givenname` / `user.surname` | Display name verification |
| `groups` *(Optional)* | `http://schemas.microsoft.com/ws/2008/06/identity/claims/groups` | Security groups (if group mapping enabled) | Optional non-admin group sync |

---

## Part 2: Vendor / Microsoft Entra ID Details Required Back (KEPT BLANK — Feed Details Here & Return This Same File)

Once you create/configure the Enterprise Application in Microsoft Entra ID, please **fill in the blanks below** and send this file (plus your **App Federation Metadata XML** file and **Certificate Base64 `.cer`**) back to the Chandak IT / Engineering team:

| # | Parameter Needed from Vendor / Entra Admin | Vendor Input (Fill Here) | Where to Find in Microsoft Entra Portal |
| :--- | :--- | :--- | :--- |
| 1 | **Microsoft Entra Tenant ID** (GUID) | | Entra ID → Overview → Tenant ID |
| 2 | **Enterprise Application Name** | | Entra ID → Enterprise applications → App Name |
| 3 | **Identity Provider Entity ID** (`Microsoft Entra Identifier`) | | Single sign-on (SAML) → Section 4 → Microsoft Entra Identifier (e.g. `https://sts.windows.net/<tenant-id>/`) |
| 4 | **SAML Login URL** | | Single sign-on (SAML) → Section 4 → Login URL (e.g. `https://login.microsoftonline.com/<tenant-id>/saml2`) |
| 5 | **SAML Logout URL** *(if enabled)* | | Single sign-on (SAML) → Section 4 → Logout URL |
| 6 | **App Federation Metadata XML URL** *(or attach `.xml` file)* | | Single sign-on (SAML) → Section 3 → App Federation Metadata URL |
| 7 | **SAML Signing Certificate (Base64 PEM)** *(paste below or attach `.cer`)* | | Single sign-on (SAML) → Section 3 → Certificate (Base64) |
| 8 | **Certificate Expiration Date** | | Single sign-on (SAML) → Section 3 → Expiration (`DD MMM YYYY`) |
| 9 | **Attributes & Claims Confirmed?** (`Yes / List custom names`) | | Single sign-on (SAML) → Section 2 → Attributes & Claims |
| 10 | **Assigned Users and Groups** (`All users` / `Group names`) | | Enterprise application → Users and groups |
| 11 | **MFA & Conditional Access Policies Verified?** (`Yes / Details`) | | Security → Conditional Access (allow redirect to `chandakgroup.tech/api/auth/saml/acs`) |
| 12 | **SAML Pilot Test User Email** (`@chandakgroup.com`, non-admin) | | Assign 1 pilot non-admin user for staging verification |

### Paste Signing Certificate (Base64) or Attach `.cer` / Metadata `.xml` Here
```pem
-----BEGIN CERTIFICATE-----

-----END CERTIFICATE-----
```

---

## Part 3: SAML Functionality Receipt — Automatic Existing User Linking & Profile Updates

When SAML 2.0 runtime authentication is activated with the returned Entra ID configuration, Chandak Workspace will execute the following automated existing-user pipeline on every SAML login (**without creating duplicate accounts or altering existing permissions**):

### 1. Existing User Lookup Order (No Duplicate Accounts)
1. **Primary match (Tenant-scoped stable ID):** Matches `user_master.microsoft_id` against the verified Entra SAML `objectidentifier` claim (after validating the SAML `tenantid` claim against the configured Entra Tenant ID).
2. **First-time SAML link (Existing Email / UPN users):** If an existing ERP user has no `microsoft_id` stored yet, matches case-insensitively on `user_master.email` (SAML `emailaddress` / `NameID`) or `user_master.user_principal_name` (SAML `upn`) and **automatically saves `microsoft_id`** so future logins use the immutable Entra Object ID even if the user's email changes later.
3. **Account eligibility gates:** Rejects unregistered users (unless controlled JIT provisioning is explicitly enabled by an administrator) and blocks disabled (`is_active = false`) or deleted (`is_deleted = true`) accounts before creating any session.

### 2. Automatic Updates Applied to Existing `user_master` Rows on Login
| Target Column in `user_master` | Source During SAML Sign-In | Behaviour |
| :--- | :--- | :--- |
| `microsoft_id` | SAML `objectidentifier` claim | Auto-linked & saved if blank on existing account |
| `user_principal_name` | SAML `upn` claim | Synced to latest Microsoft Entra UPN |
| `full_name`, `first_name`, `last_name` | SAML `displayname`, `givenname`, `surname` claims | Updated cleanly when non-empty |
| `last_login_at`, `ms_profile_synced_at` | Current timestamp (IST / UTC) | Updated on every successful SAML authentication |
| Department, Designation, Manager, Photo *(Optional)* | Server app-only Microsoft Graph lookup via `microsoft_id` | Fills missing org links / updates profile fields if central Entra Graph credentials are active |

### 3. Strictly Preserved (Never Overwritten by SAML)
- **`user_master.role_id`, `user_roles`, `user_modules`, `user_module_access`** — Existing ERP RBAC roles, workspace/project scopes, and module entitlements remain untouched.
- **No automatic administrator escalation** — SAML claims or groups never grant `SUPER_ADMIN` or module admin roles.
- **Existing Microsoft 365 OIDC SSO & Email/Password fallback** — Preserved until cutover is tested and approved.

---

## Part 4: How Chandak Admin Will Import Your Returned Details

1. Open **Chandak Workspace → Settings → Microsoft & identity → Microsoft Entra ID (SAML)** (`/settings/identity`).
2. Either paste/upload the returned **Federation Metadata XML** (auto-fills IdP Entity ID, Login URL, Logout URL, Signing Certificate, and Expiry Date) **or** paste the filled values from Part 2 above.
3. Click **Save SAML configuration** (all sensitive certificates and Tenant IDs are encrypted with AES-256-GCM at rest) and **Validate configuration**.
4. **Zero interruption:** Existing Microsoft 365 OIDC SSO and Email/Password sign-in remain active until live SAML cutover is approved and verified on staging.
