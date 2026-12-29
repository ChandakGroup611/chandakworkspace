"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { createClient } from "@/utils/supabase/client";
import { saveUserAction, changeUserRoleAction, fetchUsersDashboardData, fetchUserModulesAction, fetchUserDashboardsAction } from "@/lib/actions/users";
import { getMicrosoftSyncModeAction, syncSingleUserFromMicrosoftAction } from "@/lib/actions/microsoft-identity";
import { canChangeRoleOf } from "@/lib/users/role-rules";
import { DASHBOARDS } from "@/lib/dashboards/registry";
import { UserModuleAccessModal } from "@/components/users/UserModuleAccessModal";
import { CORPORATE_DOMAIN_ERROR, isAllowedCorporateEmail } from "@/lib/auth/domain-validation";
import { formatTenantDate } from "@/lib/utils/date-utils";
import ChandakLoader from "@/components/ui/ChandakLoader";
import {
  ArrowLeft,
  Camera,
  RefreshCw,
  Save,
  User,
  Briefcase,
  Shield,
  X,
  ChevronDown,
  Eye,
  EyeOff,
  Image as ImageIcon,
  FolderKanban,
  Car,
  Compass,
  Layers,
  LineChart,
  Star,
  CheckCircle2,
  Video,
  Landmark,
  ShieldCheck,
  Users,
  Lock,
} from "lucide-react";

import { PRESET_AVATARS, getInitialsAvatarUrl } from "@/lib/utils/preset-avatars";
import { REPORTING_LEVEL_OPTIONS, type ReportingLevel } from "@/lib/tasks/reporting-level-meta";

type UserDetailTab = "overview" | "saml" | "access";

const getModuleMeta = (code: string) => {
  switch (code) {
    case "VEHICLE_DESK":
      return {
        icon: Car,
        badgeBg: "bg-warning-soft text-warning-text border-warning-border",
        description: "Fleet master, vehicle inventory, daily trip sheets, driver roster, maintenance & parts."
      };
    case "TASK_WORKFLOW":
      return {
        icon: FolderKanban,
        badgeBg: "bg-info-soft text-info-text border-info-border",
        description: "Executive task tracker, sprints, ticketing/helpdesk, requirements lifecycle & AMC."
      };
    case "DASHBOARDS":
      return {
        icon: LineChart,
        badgeBg: "bg-accent-soft text-accent-soft-text border-border",
        description: "IT & Marketing budget dashboards on live IN4 data. Actions are set by DASH_* role permissions."
      };
    case "DESIGN_TRACKING":
      return {
        icon: Compass,
        badgeBg: "bg-success-soft text-success-text border-success-border",
        description: "Architectural & structural drawing registers, consultant reviews, revisions & site GFC."
      };
    case "CHANDAK_MEET":
      return {
        icon: Video,
        badgeBg: "bg-accent-soft text-accent-soft-text border-border-active",
        description: "Meetings, agendas, points with automated carry-forward, decisions & action items."
      };
    case "ORG_BUDGET":
      return {
        icon: Landmark,
        badgeBg: "bg-success-soft text-success-text border-success-border",
        description: "Project budgets, towers, cost heads, workings, approvals, actuals and financial reports."
      };
    case "AUDIT_LENS":
      return {
        icon: ShieldCheck,
        badgeBg: "bg-accent-soft text-accent-soft-text border-border-active",
        description: "Enterprise internal audit, RBI/RERA compliance, fieldwork testing, CAPA governance & AI assurance."
      };
    default:
      return {
        icon: Layers,
        badgeBg: "bg-surface text-accent-soft-text border-border",
        description: "Operations and workflows."
      };
  }
};

export default function UserFormPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const isEditingMode = id !== "new";

  const supabase = createClient();

  const [activeTab, setActiveTab] = useState<UserDetailTab>("overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingMicrosoft, setSyncingMicrosoft] = useState(false);
  const [samlOnlySync, setSamlOnlySync] = useState(false);
  const [msDirectoryProfile, setMsDirectoryProfile] = useState<Record<string, any> | null>(null);
  const [errorAlert, setErrorAlert] = useState<string | null>(null);
  const [successAlert, setSuccessAlert] = useState<string | null>(null);

  // Lookups
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [availableManagers, setAvailableManagers] = useState<any[]>([]);
  const [moduleRoles, setModuleRoles] = useState<any[]>([]);
  const [designProjects, setDesignProjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [designTowers, setDesignTowers] = useState<Array<{ id: string; project_id: string; tower_name: string }>>([]);
  const [auditProjects, setAuditProjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isRealSuperAdmin, setIsRealSuperAdmin] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  // Role: the Super Admin, or this person's L1 or L2 (lib/users/role-rules.ts)
  const [canChangeRole, setCanChangeRole] = useState(false);
  const [givableRoleIds, setGivableRoleIds] = useState<string[] | null>([]);

  // Module Entitlements (single source of truth in edit mode is UserModuleAccessModal)
  const [availableModules, setAvailableModules] = useState<any[]>([]);
  const [selectedModuleCodes, setSelectedModuleCodes] = useState<string[]>([]);
  const [selectedDashboards, setSelectedDashboards] = useState<string[]>([]);
  const [defaultModuleCode, setDefaultModuleCode] = useState<string>("");
  const [assignModalOpen, setAssignModalOpen] = useState(false);

  // Form states
  const [formFullName, setFormFullName] = useState("");
  const [formUserCode, setFormUserCode] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formDeptId, setFormDeptId] = useState("");
  const [formDesigId, setFormDesigId] = useState("");
  const [formRoleId, setFormRoleId] = useState("");
  const [formReportingLevel, setFormReportingLevel] = useState<ReportingLevel>("L1");
  const [formManagerId, setFormManagerId] = useState("");
  const [formLevel2ManagerId, setFormLevel2ManagerId] = useState("");
  const [formLevel3ManagerId, setFormLevel3ManagerId] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formConfirmPassword, setFormConfirmPassword] = useState("");
  const [formPhoto, setFormPhoto] = useState(PRESET_AVATARS[0]);
  // Preserved silently in save payload so existing DB IT hardware links are never wiped
  const [preservedAssignedAssets, setPreservedAssignedAssets] = useState<string[]>([]);
  const [formIsActive, setFormIsActive] = useState(true);

  const [photoUploading, setPhotoUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchInitialData();
    getMicrosoftSyncModeAction().then((m) => setSamlOnlySync(Boolean(m?.samlOnly))).catch(() => {});
  }, [id]);

  const handleSyncFromMicrosoft = async () => {
    if (!isEditingMode) return;
    setSyncingMicrosoft(true);
    setErrorAlert(null);
    setSuccessAlert(null);
    try {
      const res = await syncSingleUserFromMicrosoftAction(id);
      if (!res.success || !res.userRecord) {
        setErrorAlert(res.error || "Could not fetch user profile from Microsoft 365.");
        return;
      }
      const rec = res.userRecord;
      if (rec.full_name) setFormFullName(rec.full_name);
      if (rec.department_id) setFormDeptId(rec.department_id);
      if (rec.designation_id) setFormDesigId(rec.designation_id);
      if (rec.manager_id) setFormManagerId(rec.manager_id);
      if (rec.profile_photo) setFormPhoto(rec.profile_photo);
      setMsDirectoryProfile(rec);

      const refreshed = await fetchUsersDashboardData();
      if (refreshed?.departments) setDepartments(refreshed.departments);
      if (refreshed?.designations) setDesignations(refreshed.designations);

      setSuccessAlert("User profile synced as-is from Microsoft 365.");
    } catch (err: any) {
      setErrorAlert(err?.message || "Microsoft profile sync failed.");
    } finally {
      setSyncingMicrosoft(false);
    }
  };

  const fetchInitialData = async () => {
    setLoading(true);
    try {
      const data = await fetchUsersDashboardData();
      const authUser = data.authUser;
      if (!authUser) {
        router.push("/login");
        return;
      }
      setCurrentUserId(authUser.id);

      setDepartments(data.departments || []);
      setDesignations(data.designations || []);
      setRoles(data.roles || []);
      setModuleRoles((data as any).moduleRoles || []);
      setDesignProjects((data as any).designProjects || []);
      setDesignTowers((data as any).designTowers || []);
      setAuditProjects((data as any).auditProjects || (data as any).designProjects || []);

      const systemModules = (data as any).modules || [];
      setAvailableModules(systemModules);

      const rawUsers = data.users || [];
      const currentEditUser = isEditingMode ? rawUsers.find((u: any) => u.id === id) : null;
      const keptManagerIds = new Set(
        [currentEditUser?.manager_id, currentEditUser?.level2_manager_id, currentEditUser?.level3_manager_id].filter(Boolean)
      );
      // Show all active users (sorted by name) so L1/L2/L3 reporting managers can pick any employee
      const managers = rawUsers
        .filter((u: any) => {
          if (keptManagerIds.has(u.id)) return true;
          return Boolean(u.is_active) && !u.is_deleted;
        })
        .sort((a: any, b: any) =>
          String(a.full_name || a.email || "").localeCompare(String(b.full_name || b.email || ""))
        );
      setAvailableManagers(managers);

      // Permission check
      const me = rawUsers.find((u: any) => u.id === authUser.id || (authUser.email && u.email?.toLowerCase() === authUser.email.toLowerCase()));
      const myRole = data.roles?.find((r: any) => r.id === me?.role_id);
      const rights = (data as any).userRights || {};
      const isRealSuper = !!(data.isSuperAdmin || myRole?.code?.toUpperCase() === "SUPER_ADMIN");
      const canManageUsers = isRealSuper || !!rights.canManage || !!rights.canUpdate;
      setIsRealSuperAdmin(isRealSuper);
      setIsSuperAdmin(canManageUsers);
      const mayChangeRole = isEditingMode
        ? Boolean(currentEditUser) && canChangeRoleOf({ id: authUser.id, isSuperAdmin: isRealSuper }, currentEditUser as any)
        : canManageUsers;
      setCanChangeRole(mayChangeRole);
      setGivableRoleIds(isRealSuper ? null : (data as any).givableRoleIds || []);

      if (!canManageUsers && !isEditingMode) {
        router.push("/users");
        return;
      }
      if (!canManageUsers && !mayChangeRole && isEditingMode && id !== authUser.id && id !== me?.id) {
        router.push("/users");
        return;
      }

      if (isEditingMode) {
        const userToEdit = rawUsers.find((u: any) => u.id === id);
        if (userToEdit) {
          document.title = `${userToEdit.full_name || "Person details"} · People · Chandak Workspace`;
          setFormFullName(userToEdit.full_name || "");
          setFormUserCode(userToEdit.user_code || "");
          setFormEmail(userToEdit.email || "");
          setFormDeptId(userToEdit.department_id || "");
          setFormDesigId(userToEdit.designation_id || "");
          setFormRoleId(userToEdit.role_id || "");
          setFormReportingLevel(((userToEdit as any).reporting_level as ReportingLevel) || "L1");
          setFormManagerId(userToEdit.manager_id || "");
          setFormLevel2ManagerId((userToEdit as any).level2_manager_id || "");
          setFormLevel3ManagerId((userToEdit as any).level3_manager_id || "");
          setFormPhoto(userToEdit.profile_photo || PRESET_AVATARS[0]);
          setFormIsActive(userToEdit.is_active ?? true);
          setMsDirectoryProfile(userToEdit);

          const repoModuleCodes: string[] = Array.isArray((userToEdit as any).assigned_module_codes)
            ? (userToEdit as any).assigned_module_codes
            : [];
          setSelectedModuleCodes(repoModuleCodes);

          const userAssets: string[] = data.assets
            ? data.assets
                .filter((a: any) => a.assigned_user_id === userToEdit.id)
                .map((a: any) => a.asset_tag || a.code)
                .filter(Boolean)
            : ((userToEdit as any).assigned_assets || []);
          setPreservedAssignedAssets(userAssets);
        } else {
          document.title = "Person details · People · Chandak Workspace";
        }

        try {
          const [userModules, userDashboards]: [any[], any[]] = await Promise.all([
            fetchUserModulesAction(id) as any,
            fetchUserDashboardsAction(id) as any
          ]);
          setSelectedDashboards(userDashboards && userDashboards.length > 0 ? userDashboards : []);
          const repoCodes: string[] = Array.isArray((userToEdit as any)?.assigned_module_codes)
            ? (userToEdit as any).assigned_module_codes
            : [];
          if (userModules && userModules.length > 0) {
            const assignedCodes: string[] = userModules
              .map((m: any) => {
                const mod = Array.isArray(m.module) ? m.module[0] : m.module;
                return mod?.code;
              })
              .filter(Boolean);

            const mergedCodes = Array.from(new Set([...repoCodes, ...assignedCodes]));
            setSelectedModuleCodes(mergedCodes);
            const defaultEntry = userModules.find((m: any) => m.is_default);
            const defaultModObj = defaultEntry ? (Array.isArray(defaultEntry.module) ? defaultEntry.module[0] : defaultEntry.module) : null;
            const defaultMod = defaultModObj?.code;
            if (defaultMod && mergedCodes.includes(defaultMod)) {
              setDefaultModuleCode(defaultMod);
            } else if (mergedCodes.length > 0) {
              setDefaultModuleCode(mergedCodes[0]);
            }
          } else {
            setSelectedModuleCodes(repoCodes);
            if (repoCodes.length > 0) setDefaultModuleCode(repoCodes[0]);
          }
        } catch (mErr) {
          console.error("Failed to load user module entitlements:", mErr);
        }
      } else {
        document.title = "Register account · People · Chandak Workspace";
        setSelectedModuleCodes([]);
        setDefaultModuleCode("");
      }
    } catch {
      setErrorAlert("Failed to load user details.");
    } finally {
      setLoading(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setErrorAlert("Invalid file format. Please upload an image (PNG, JPG, WebP).");
      return;
    }

    setPhotoUploading(true);
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) throw new Error("Unauthenticated request.");

      const fileExt = file.name.split(".").pop();
      const fileName = `${authUser.id}/${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("profiles")
        .upload(fileName, file, { cacheControl: "3600", upsert: true });

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from("profiles")
        .getPublicUrl(fileName);

      setFormPhoto(publicUrl);
    } catch (err: any) {
      setErrorAlert(`Upload failed: ${err.message || err}`);
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorAlert(null);

    if (!isEditingMode) {
      if (!isAllowedCorporateEmail(formEmail)) {
        setErrorAlert(CORPORATE_DOMAIN_ERROR);
        return;
      }
      if (!formPassword) {
        setErrorAlert("Password is required for newly provisioned user accounts.");
        return;
      }
      if (formPassword !== formConfirmPassword) {
        setErrorAlert("Password and confirm password do not match.");
        return;
      }
      if (formPassword.length < 6) {
        setErrorAlert("Password must be at least 6 characters.");
        return;
      }
      if (selectedModuleCodes.length === 0) {
        setErrorAlert("At least one workspace module must be enabled for this user.");
        return;
      }
    }

    const payload: any = {
      full_name: formFullName,
      email: formEmail,
      user_code: formUserCode,
      profile_photo: formPhoto,
      is_active: formIsActive,
      role_id: formRoleId || null,
      department_id: formDeptId || null,
      designation_id: formDesigId || null,
      reporting_level: formReportingLevel,
      manager_id: formManagerId || null,
      level2_manager_id: formLevel2ManagerId || null,
      level3_manager_id: formLevel3ManagerId || null,
      assigned_assets: preservedAssignedAssets,
    };

    // Only pass module_codes when creating a new account.
    // In edit mode, UserModuleAccessModal is the single source of truth so Save changes never overwrites scoped RBAC.
    if (!isEditingMode) {
      payload.module_codes = selectedModuleCodes;
      payload.default_module_code = defaultModuleCode || selectedModuleCodes[0] || "TASK_WORKFLOW";
      payload.dashboard_keys = selectedDashboards;
    }

    setSaving(true);
    try {
      // An L1 or L2 without the right to edit people saves only the role
      const roleOnly = isEditingMode && !isSuperAdmin && canChangeRole;
      const result = roleOnly
        ? await changeUserRoleAction(id, formRoleId || null)
        : await saveUserAction(isEditingMode ? id : null, payload, formPassword || undefined);
      if (result && !result.success) {
        throw new Error(result.error || "An unknown error occurred during save.");
      }
      router.push("/users?refresh=true");
    } catch (err: any) {
      setErrorAlert(err.message || "Failed to save user record.");
      setSaving(false);
    }
  };

  const inputStyle =
    "w-full h-11 px-3.5 rounded-lg border border-border bg-surface text-foreground text-sm transition-all focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary disabled:bg-sunken disabled:text-muted";
  const labelStyle = "text-xs font-medium text-muted block mb-1.5";
  const fieldBoxStyle = "rounded-lg border border-border/70 bg-sunken/30 px-3.5 py-2.5 min-h-[58px] flex flex-col justify-center";

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[50vh]">
        <ChandakLoader
          size="md"
          title="Loading user details…"
          subtitle="Fetching profile & access permissions"
        />
      </div>
    );
  }

  const lastSyncedFormatted = msDirectoryProfile?.ms_profile_synced_at
    ? formatTenantDate(msDirectoryProfile.ms_profile_synced_at, { withTime: true })
    : null;
  const isSamlManagedUser = Boolean(
    isEditingMode &&
      (msDirectoryProfile?.microsoft_id ||
        msDirectoryProfile?.ms_profile_synced_at ||
        msDirectoryProfile?.user_principal_name ||
        samlOnlySync)
  );
  const currentRoleName = roles.find((r) => r.id === formRoleId)?.name || "Not assigned";
  const moduleCatalog =
    availableModules.length > 0
      ? availableModules
      : [
          { id: "mod-1", code: "VEHICLE_DESK", name: "Vehicle Module", description: "Fleet master, vehicle inventory, trip sheets & maintenance." },
          { id: "mod-2", code: "TASK_WORKFLOW", name: "Workspace Module", description: "Tasks, tickets, requirements & AMC." },
          { id: "mod-3", code: "DESIGN_TRACKING", name: "Design Tracking", description: "Drawings, consultant reviews, revisions & GFC." },
          { id: "mod-4", code: "DASHBOARDS", name: "Dashboards", description: "Department budget & expense dashboards." },
          { id: "mod-5", code: "CHANDAK_MEET", name: "Chandak Meet", description: "Meetings, agendas, decisions & action items." },
          { id: "mod-6", code: "ORG_BUDGET", name: "Organization Budget", description: "Project budgets, towers, cost heads & reports." },
          { id: "mod-7", code: "AUDIT_LENS", name: "Chandak Audit Lens", description: "Internal audit, compliance & CAPA governance." },
        ];

  const tabs: Array<{ key: UserDetailTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: "overview", label: "Overview & reporting", icon: Users },
    { key: "saml", label: "SAML / SCIM directory", icon: ShieldCheck },
    { key: "access", label: "Access & security", icon: Lock },
  ];

  return (
    <div className="w-full space-y-5 pb-24 sm:pb-10 animate-in fade-in duration-150">
      {/* Top Hero Card */}
      <div className="rounded-xl border border-border bg-surface shadow-sm overflow-hidden">
        <div className="h-1 w-full bg-gradient-to-r from-primary via-primary/80 to-primary/50" />
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <button
              type="button"
              onClick={() => router.push("/users")}
              className="inline-flex items-center gap-1.5 font-semibold text-accent-soft-text hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to People</span>
            </button>
            {isEditingMode && formUserCode && (
              <>
                <span>·</span>
                <span className="font-mono">{formUserCode}</span>
              </>
            )}
            {isEditingMode && lastSyncedFormatted && (
              <>
                <span>·</span>
                <span>Synced {lastSyncedFormatted}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full overflow-hidden ring-2 ring-border bg-sunken shrink-0 flex items-center justify-center">
                {formPhoto ? (
                  <img
                    src={formPhoto}
                    alt={formFullName || "User avatar"}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = "1";
                        img.src = getInitialsAvatarUrl(formFullName);
                      }
                    }}
                  />
                ) : (
                  <ImageIcon className="w-7 h-7 text-muted" />
                )}
              </div>

              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-heading break-words">
                  {isEditingMode ? (formFullName || "Person details") : "Register new account"}
                </h1>
                {isEditingMode && (
                  <p className="text-xs sm:text-sm text-muted break-all">{formEmail}</p>
                )}
                {isEditingMode && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                        formIsActive
                          ? "bg-success-soft text-success-text border-success-border"
                          : "bg-danger-soft text-danger-text border-danger-border"
                      }`}
                    >
                      {formIsActive ? "Active" : "Suspended"}
                    </span>
                    <span className="inline-flex items-center rounded-full bg-sunken text-foreground border border-border px-2.5 py-0.5 text-[11px] font-semibold">
                      {currentRoleName}
                    </span>
                    {selectedModuleCodes.length === 0 && !msDirectoryProfile?.is_workspace_user ? (
                      <span className="inline-flex items-center rounded-full bg-warning-soft text-warning-text border border-warning-border px-2.5 py-0.5 text-[11px] font-semibold">
                        Directory only · Not invited
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-accent-soft text-accent-soft-text border border-border px-2.5 py-0.5 text-[11px] font-semibold">
                        Workspace user ({selectedModuleCodes.length})
                      </span>
                    )}
                    {isSamlManagedUser && (
                      <span className="inline-flex items-center rounded-full bg-info-soft text-info-text border border-info-border px-2.5 py-0.5 text-[11px] font-semibold">
                        SAML synced
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="hidden sm:flex flex-wrap items-center gap-2 shrink-0">
              {isEditingMode && isSuperAdmin && (
                <AppButton
                  type="button"
                  variant="outline"
                  onClick={() => setAssignModalOpen(true)}
                  className="px-4 h-10 font-semibold flex items-center gap-2"
                >
                  <Layers className="h-4 w-4 text-accent-soft-text" />
                  <span>Manage modules ({selectedModuleCodes.length})</span>
                </AppButton>
              )}
              <AppButton
                type="button"
                variant="outline"
                onClick={() => router.push("/users")}
                className="px-4 h-10 font-semibold"
              >
                Cancel
              </AppButton>
              <AppButton
                type="button"
                onClick={handleSubmit}
                disabled={saving || (!isSuperAdmin && !isEditingMode)}
                className="bg-primary hover:bg-theme-btn-primary-secondary text-white px-5 h-10 gap-2 shadow-sm font-semibold"
              >
                {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                <span>{saving ? "Saving..." : "Save changes"}</span>
              </AppButton>
            </div>
          </div>

          {/* 3-Tab Switcher (matches /profile) */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/70">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold transition-all min-h-10 ${
                    isActive
                      ? "bg-primary text-white shadow-xs"
                      : "text-muted hover:text-foreground hover:bg-sunken/70"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Action-required banner for newly provisioned SCIM users without module access */}
      {isEditingMode && isSuperAdmin && selectedModuleCodes.length === 0 && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-warning-text">
          <div>
            <strong className="font-semibold block text-sm">Action required for this directory account</strong>
            <span>Assign at least one workspace module and map Department / Manager so this user can sign in and appear in module pickers.</span>
          </div>
          <AppButton
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAssignModalOpen(true)}
            className="border-warning-border bg-surface text-foreground font-semibold shrink-0"
          >
            Assign modules now
          </AppButton>
        </div>
      )}

      {successAlert && (
        <div className="p-3.5 rounded-lg bg-success-soft border border-success-border text-success-text text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-medium">{successAlert}</span>
          </div>
          <AppButton aria-label="Close" variant="ghost" size="icon-sm" onClick={() => setSuccessAlert(null)}>
            <X className="h-4 w-4" />
          </AppButton>
        </div>
      )}

      {errorAlert && (
        <div className="p-3.5 rounded-lg bg-danger-soft border border-danger-border text-danger-text text-sm flex items-start gap-2.5">
          <X className="h-4 w-4 shrink-0 mt-0.5" />
          <p className="font-medium">{errorAlert}</p>
        </div>
      )}

      {/* Single-source-of-truth Module Assignment Modal (edit mode) */}
      {isEditingMode && (
        <UserModuleAccessModal
          isOpen={assignModalOpen}
          onClose={() => setAssignModalOpen(false)}
          onSuccess={() => {
            setSuccessAlert("Workspace module access updated.");
            fetchInitialData();
          }}
          user={{
            id,
            full_name: formFullName || formEmail || "User",
            email: formEmail,
          }}
          moduleRoles={moduleRoles}
          departments={departments}
          designProjects={designProjects}
          designTowers={designTowers}
          auditProjects={auditProjects}
          isCallerSuperAdmin={Boolean(isRealSuperAdmin || isSuperAdmin)}
        />
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* TAB 1: Overview & reporting */}
        {activeTab === "overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Personal identity & status */}
            <AppCard className="border-border flex flex-col">
              <AppCardHeader className="bg-surface/50 pb-3.5 border-b border-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-accent-soft-text" />
                    <AppCardTitle className="text-base">Personal identity & status</AppCardTitle>
                  </div>
                  {isEditingMode && isSamlManagedUser && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success-border bg-success-soft px-2.5 py-0.5 text-[11px] font-medium text-success-text">
                      <ShieldCheck className="h-3 w-3" />
                      SAML auto-sync
                    </span>
                  )}
                </div>
              </AppCardHeader>
              <AppCardContent className="p-5 space-y-4 flex-1">
                {/* Account Status Toggle */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelStyle}>Account status</label>
                    <div
                      className={`h-11 px-3.5 rounded-lg border flex items-center justify-between ${
                        formIsActive
                          ? "bg-success-soft border-success-border"
                          : "bg-danger-soft border-danger-border"
                      }`}
                    >
                      <span className={`text-sm font-semibold ${formIsActive ? "text-success-text" : "text-danger-text"}`}>
                        {formIsActive ? "Active" : "Suspended"}
                      </span>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formIsActive}
                          onChange={(e) => setFormIsActive(e.target.checked)}
                          className="sr-only peer"
                          disabled={!isSuperAdmin || (!isRealSuperAdmin && isEditingMode && id === currentUserId)}
                        />
                        <div className="w-10 h-5 bg-elevated peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-surface after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-success" />
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className={labelStyle}>Unique code (UIN)</label>
                    {isEditingMode ? (
                      <div className={`${fieldBoxStyle} h-11 min-h-11 py-0`}>
                        <span className="font-mono text-sm font-semibold text-foreground uppercase tracking-wide">
                          {formUserCode || "—"}
                        </span>
                      </div>
                    ) : (
                      <input
                        placeholder="e.g. USR-1001"
                        value={formUserCode}
                        onChange={(e) => setFormUserCode(e.target.value)}
                        required
                        disabled={!isSuperAdmin}
                        className={`${inputStyle} font-mono uppercase`}
                      />
                    )}
                  </div>
                </div>

                {/* Name & Email */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelStyle}>Full name *</label>
                    <input
                      placeholder="e.g. Anand Mehta"
                      value={formFullName}
                      onChange={(e) => setFormFullName(e.target.value)}
                      required
                      disabled={!isSuperAdmin}
                      className={inputStyle}
                    />
                  </div>
                  <div>
                    <label className={labelStyle}>Corporate email *</label>
                    <input
                      type="email"
                      placeholder="name@chandakgroup.com"
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      required
                      disabled={!isSuperAdmin}
                      className={inputStyle}
                    />
                  </div>
                </div>

                {/* Profile Photo */}
                <div className="pt-3 border-t border-border/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted">Profile photo</span>
                    <div>
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handlePhotoUpload}
                        accept="image/*"
                        className="hidden"
                      />
                      <AppButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={photoUploading}
                        className="min-h-9"
                      >
                        {photoUploading ? <RefreshCw className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Camera className="h-3.5 w-3.5 mr-1.5" />}
                        <span>{photoUploading ? "Uploading..." : "Upload photo"}</span>
                      </AppButton>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                    {PRESET_AVATARS.map((avatar, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setFormPhoto(avatar)}
                        className={`w-10 h-10 rounded-full overflow-hidden shrink-0 ring-2 transition-all ${
                          formPhoto === avatar ? "ring-primary" : "ring-transparent hover:ring-ring opacity-80 hover:opacity-100"
                        }`}
                      >
                        <img src={avatar} alt={`Preset avatar ${idx + 1}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              </AppCardContent>
            </AppCard>

            {/* Organisation alignment & L1/L2/L3 reporting hierarchy */}
            <AppCard className="border-border flex flex-col">
              <AppCardHeader className="bg-surface/50 pb-3.5 border-b border-border">
                <div className="flex items-center gap-2">
                  <Briefcase className="h-4 w-4 text-warning-text" />
                  <AppCardTitle className="text-base">Organisation alignment & reporting</AppCardTitle>
                </div>
              </AppCardHeader>
              <AppCardContent className="p-5 space-y-4 flex-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelStyle}>Department</label>
                    <div className="relative">
                      <select
                        value={formDeptId}
                        onChange={(e) => {
                          setFormDeptId(e.target.value);
                          setFormDesigId("");
                        }}
                        disabled={!isSuperAdmin}
                        className={`${inputStyle} appearance-none pr-9`}
                      >
                        <option value="">Select department…</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-3.5 h-4 w-4 pointer-events-none text-muted" />
                    </div>
                  </div>

                  <div>
                    <label className={labelStyle}>Designation</label>
                    <div className="relative">
                      <select
                        value={formDesigId}
                        onChange={(e) => setFormDesigId(e.target.value)}
                        disabled={!isSuperAdmin || !formDeptId}
                        className={`${inputStyle} appearance-none pr-9`}
                      >
                        <option value="">{formDeptId ? "Select designation…" : "Select department first"}</option>
                        {designations
                          .filter((d) => !formDeptId || d.department_id === formDeptId)
                          .map((d) => (
                            <option key={d.id} value={d.id}>{d.name}</option>
                          ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-3.5 h-4 w-4 pointer-events-none text-muted" />
                    </div>
                  </div>
                </div>

                <div>
                  <label className={labelStyle}>Reporting level</label>
                  <div className="relative">
                    <select
                      value={formReportingLevel}
                      onChange={(e) => setFormReportingLevel(e.target.value as ReportingLevel)}
                      disabled={!isSuperAdmin}
                      className={`${inputStyle} appearance-none pr-9`}
                    >
                      {REPORTING_LEVEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-3.5 h-4 w-4 pointer-events-none text-muted" />
                  </div>
                  <p className="text-[11px] text-muted mt-1">
                    {REPORTING_LEVEL_OPTIONS.find((o) => o.value === formReportingLevel)?.hint}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3.5 pt-2 border-t border-border/70">
                  <div>
                    <label className={labelStyle}>Level 1 reporting manager (TL)</label>
                    <div className="relative">
                      <select
                        value={formManagerId}
                        onChange={(e) => setFormManagerId(e.target.value)}
                        disabled={!isRealSuperAdmin}
                        className={`${inputStyle} appearance-none pr-9`}
                      >
                        <option value="">Select Level 1 manager…</option>
                        {availableManagers.map((mgr) => (
                          <option key={mgr.id} value={mgr.id}>{mgr.full_name} ({mgr.user_code})</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-3.5 h-4 w-4 pointer-events-none text-muted" />
                    </div>
                    {!isRealSuperAdmin && <p className="text-[11px] text-muted mt-1">Only the Super Admin can change managers.</p>}
                    {(msDirectoryProfile?.ms_manager_name || msDirectoryProfile?.ms_manager_email) && (
                      <p className="text-[11px] text-muted mt-1">
                        Synced from SAML:{" "}
                        <span className="font-medium text-foreground">
                          {[msDirectoryProfile?.ms_manager_name, msDirectoryProfile?.ms_manager_email].filter(Boolean).join(" · ")}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className={labelStyle}>Level 2 manager (Manager / HOD)</label>
                      <div className="relative">
                        <select
                          value={formLevel2ManagerId}
                          onChange={(e) => setFormLevel2ManagerId(e.target.value)}
                          disabled={!isSuperAdmin}
                          className={`${inputStyle} appearance-none pr-9`}
                        >
                          <option value="">Same as L1 / Dept Head…</option>
                          {availableManagers.map((mgr) => (
                            <option key={mgr.id} value={mgr.id}>{mgr.full_name} ({mgr.user_code})</option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-3.5 h-4 w-4 pointer-events-none text-muted" />
                      </div>
                    </div>

                    <div>
                      <label className={labelStyle}>Level 3 manager (Management)</label>
                      <div className="relative">
                        <select
                          value={formLevel3ManagerId}
                          onChange={(e) => setFormLevel3ManagerId(e.target.value)}
                          disabled={!isSuperAdmin}
                          className={`${inputStyle} appearance-none pr-9`}
                        >
                          <option value="">Optional executive approver…</option>
                          {availableManagers.map((mgr) => (
                            <option key={mgr.id} value={mgr.id}>{mgr.full_name} ({mgr.user_code})</option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-3.5 h-4 w-4 pointer-events-none text-muted" />
                      </div>
                    </div>
                  </div>
                </div>
              </AppCardContent>
            </AppCard>
          </div>
        )}

        {/* TAB 2: SAML / SCIM directory (read-only) */}
        {activeTab === "saml" && (() => {
          const groups: Array<{ title: string; fields: Array<[string, any]> }> = [
            {
              title: "Personal & contact",
              fields: [
                ["First name", msDirectoryProfile?.first_name],
                ["Last name", msDirectoryProfile?.last_name],
                ["Mobile phone", msDirectoryProfile?.mobile_phone],
                ["Work phone", msDirectoryProfile?.business_phone],
                ["Preferred language", msDirectoryProfile?.preferred_language],
              ],
            },
            {
              title: "Work & organisation",
              fields: [
                ["Employee ID", msDirectoryProfile?.employee_id],
                ["Employee type", msDirectoryProfile?.employee_type],
                ["Job title (IdP)", msDirectoryProfile?.job_title],
                ["Department (IdP)", msDirectoryProfile?.department_name],
                ["Office location", msDirectoryProfile?.office_location],
                ["Company", msDirectoryProfile?.company_name],
                ["Reporting manager (IdP)", msDirectoryProfile?.ms_manager_name],
                ["Manager email (IdP)", msDirectoryProfile?.ms_manager_email],
              ],
            },
            {
              title: "SAML / SCIM identity & status",
              fields: [
                ["Microsoft UPN", msDirectoryProfile?.user_principal_name],
                ["Object / External ID", msDirectoryProfile?.microsoft_id],
                ["Mail nickname", msDirectoryProfile?.mail_nickname],
                ["Usage location", msDirectoryProfile?.usage_location],
                [
                  "IdP account status",
                  typeof msDirectoryProfile?.ms_account_enabled === "boolean"
                    ? msDirectoryProfile.ms_account_enabled
                      ? "Active (Enabled)"
                      : "Inactive (Disabled)"
                    : null,
                ],
                ["Last synced", lastSyncedFormatted],
              ],
            },
            {
              title: "Address",
              fields: [
                ["Street address", msDirectoryProfile?.street_address],
                ["City", msDirectoryProfile?.city],
                ["State", msDirectoryProfile?.state],
                ["Postal code", msDirectoryProfile?.postal_code],
                ["Country", msDirectoryProfile?.country],
              ],
            },
          ];

          const nonEmptyGroups = groups
            .map((g) => ({
              ...g,
              fields: g.fields.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== ""),
            }))
            .filter((g) => g.fields.length > 0);

          return (
            <AppCard className="border-border">
              <AppCardHeader className="bg-surface/50 pb-3.5 border-b border-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-success-text" />
                    <AppCardTitle className="text-base">SAML / SCIM directory profile (read-only)</AppCardTitle>
                  </div>
                  {isEditingMode && (isSuperAdmin || id === currentUserId) && (
                    samlOnlySync ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-success-border bg-success-soft px-3 py-1 text-xs font-medium text-success-text">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        SAML 2.0 auto-sync active
                      </span>
                    ) : (
                      <AppButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleSyncFromMicrosoft}
                        disabled={syncingMicrosoft || saving}
                        className="min-h-9"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${syncingMicrosoft ? "animate-spin" : ""}`} />
                        {syncingMicrosoft ? "Fetching..." : "Fetch from Microsoft"}
                      </AppButton>
                    )
                  )}
                </div>
              </AppCardHeader>
              <AppCardContent className="p-5 space-y-5">
                {nonEmptyGroups.length > 0 ? (
                  nonEmptyGroups.map((group) => (
                    <div key={group.title} className="space-y-2.5">
                      <h4 className="text-xs font-semibold text-subtle border-b border-border/70 pb-1">
                        {group.title}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {group.fields.map(([label, val]) => (
                          <div key={label} className={fieldBoxStyle}>
                            <span className="text-[11px] font-medium text-muted block">{label}</span>
                            <span className="text-sm font-medium text-foreground break-words mt-0.5">
                              {String(val)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted">
                    {samlOnlySync
                      ? "No Entra attributes synced yet. Details populate automatically via Entra SCIM provisioning or SAML sign-in."
                      : "No Microsoft Entra attributes synced yet for this user."}
                  </p>
                )}
              </AppCardContent>
            </AppCard>
          );
        })()}

        {/* TAB 3: Access & security */}
        {activeTab === "access" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* System role & local credentials (hidden for SAML/Entra users) */}
            <AppCard className="border-border flex flex-col">
              <AppCardHeader className="bg-surface/50 pb-3.5 border-b border-border">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-danger-text" />
                  <AppCardTitle className="text-base">Role & authentication</AppCardTitle>
                </div>
              </AppCardHeader>
              <AppCardContent className="p-5 space-y-5 flex-1">
                <div>
                  <label className={labelStyle}>System role</label>
                  <div className="relative">
                    <select
                      value={formRoleId}
                      onChange={(e) => setFormRoleId(e.target.value)}
                      disabled={!canChangeRole}
                      aria-describedby={canChangeRole ? undefined : "role-rule"}
                      className={`${inputStyle} appearance-none pr-9 font-semibold`}
                    >
                      <option value="">Select role…</option>
                      {roles
                        .filter((r) => givableRoleIds === null || givableRoleIds.includes(r.id) || r.id === formRoleId)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-3.5 h-4 w-4 pointer-events-none text-muted" />
                  </div>
                  {!canChangeRole && (
                    <p id="role-rule" className="text-[11px] text-muted mt-1">
                      Only the Super Admin, or this person&apos;s L1 or L2 manager, can change the role.
                    </p>
                  )}
                </div>

                {/* Local password fields: shown ONLY for new local accounts or non-SAML accounts */}
                {isSamlManagedUser ? (
                  <div className="rounded-lg border border-info-border bg-info-soft p-3.5 text-xs text-info-text flex items-start gap-2.5">
                    <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-semibold block">Single Sign-On (Microsoft Entra SAML 2.0)</strong>
                      <span>Password management is handled by Microsoft Entra. Local password credentials are not used for this account.</span>
                    </div>
                  </div>
                ) : (
                  <div className="pt-4 border-t border-border/70 space-y-4">
                    <h4 className="text-xs font-semibold text-foreground">
                      Local password {isEditingMode ? "(leave empty to keep current)" : "*"}
                    </h4>
                    <div>
                      <label className={labelStyle}>New password</label>
                      <div className="relative">
                        <input
                          type={showPassword ? "text" : "password"}
                          value={formPassword}
                          onChange={(e) => setFormPassword(e.target.value)}
                          disabled={!isSuperAdmin}
                          className={`${inputStyle} pr-11`}
                          placeholder="••••••••"
                        />
                        <AppButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-1.5 top-1.5 text-muted hover:text-foreground"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </AppButton>
                      </div>
                    </div>
                    <div>
                      <label className={labelStyle}>Confirm password</label>
                      <input
                        type={showPassword ? "text" : "password"}
                        value={formConfirmPassword}
                        onChange={(e) => setFormConfirmPassword(e.target.value)}
                        disabled={!isSuperAdmin}
                        className={inputStyle}
                        placeholder="••••••••"
                      />
                    </div>
                  </div>
                )}
              </AppCardContent>
            </AppCard>

            {/* Module Access (single source of truth in edit mode via UserModuleAccessModal) */}
            <AppCard className="border-border flex flex-col">
              <AppCardHeader className="bg-surface/50 pb-3.5 border-b border-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-accent-soft-text" />
                    <AppCardTitle className="text-base">Workspace module access</AppCardTitle>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-sunken text-foreground border border-border">
                    {selectedModuleCodes.length} / {moduleCatalog.length} enabled
                  </span>
                </div>
              </AppCardHeader>
              <AppCardContent className="p-5 space-y-4 flex-1">
                {isEditingMode ? (
                  <>
                    <p className="text-xs text-muted">
                      Module roles, department/project/tower scopes, and default landing are managed in one place to keep RBAC consistent.
                    </p>
                    {selectedModuleCodes.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {selectedModuleCodes.map((code) => {
                          const mod = moduleCatalog.find((m) => m.code === code);
                          const meta = getModuleMeta(code);
                          const Icon = meta.icon;
                          const isDefault = defaultModuleCode === code;
                          return (
                            <span
                              key={code}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${meta.badgeBg}`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                              <span>{mod?.name || code}</span>
                              {isDefault && <Star className="h-3 w-3 fill-current" />}
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-warning-border bg-warning-soft p-3 text-xs text-warning-text">
                        No modules enabled yet. Click below to grant access.
                      </div>
                    )}
                    {isSuperAdmin && (
                      <div className="pt-2">
                        <AppButton
                          type="button"
                          variant="outline"
                          onClick={() => setAssignModalOpen(true)}
                          className="font-semibold gap-2"
                        >
                          <Layers className="h-4 w-4 text-accent-soft-text" />
                          <span>Manage modules & scopes</span>
                        </AppButton>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-muted">Select at least one module for this new account.</p>
                    <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                      {moduleCatalog.map((mod) => {
                        const isChecked = selectedModuleCodes.includes(mod.code);
                        const isDefault = defaultModuleCode === mod.code;
                        const meta = getModuleMeta(mod.code);
                        const Icon = meta.icon;
                        return (
                          <div
                            key={mod.id || mod.code}
                            className={`p-3 rounded-lg border transition-all space-y-2 ${
                              isChecked ? "bg-surface border-border" : "bg-sunken/30 border-border/50 opacity-75"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border ${meta.badgeBg}`}>
                                  <Icon className="h-4 w-4" />
                                </div>
                                <span className="text-sm font-semibold text-foreground truncate">{mod.name}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {isChecked && (
                                  <button
                                    type="button"
                                    onClick={() => setDefaultModuleCode(mod.code)}
                                    className={`text-[11px] px-2 py-0.5 rounded border font-medium ${
                                      isDefault
                                        ? "bg-warning-soft text-warning-text border-warning-border"
                                        : "border-border text-muted hover:text-foreground"
                                    }`}
                                  >
                                    {isDefault ? "Default" : "Set default"}
                                  </button>
                                )}
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      const updated = [...selectedModuleCodes, mod.code];
                                      setSelectedModuleCodes(updated);
                                      if (!defaultModuleCode) setDefaultModuleCode(mod.code);
                                    } else {
                                      const updated = selectedModuleCodes.filter((c) => c !== mod.code);
                                      setSelectedModuleCodes(updated);
                                      if (defaultModuleCode === mod.code && updated.length > 0) {
                                        setDefaultModuleCode(updated[0]);
                                      }
                                    }
                                  }}
                                  className="h-4 w-4 rounded accent-primary cursor-pointer"
                                />
                              </div>
                            </div>
                            {mod.code === "DASHBOARDS" && isChecked && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-border/70">
                                {DASHBOARDS.map((d) => {
                                  const isDashActive = selectedDashboards.includes(d.key);
                                  return (
                                    <label key={d.key} className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={isDashActive}
                                        onChange={(e) => {
                                          setSelectedDashboards((prev) =>
                                            e.target.checked ? [...prev, d.key] : prev.filter((k) => k !== d.key)
                                          );
                                        }}
                                        className="h-3.5 w-3.5 rounded accent-primary"
                                      />
                                      <span className="truncate">{d.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </AppCardContent>
            </AppCard>
          </div>
        )}
      </form>

      {/* Sticky Phone Action Bar */}
      <div className="sm:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] flex items-center gap-2">
        {isEditingMode && isSuperAdmin && (
          <AppButton
            type="button"
            variant="outline"
            onClick={() => setAssignModalOpen(true)}
            className="flex-1 min-h-11 font-semibold"
          >
            Modules ({selectedModuleCodes.length})
          </AppButton>
        )}
        <AppButton
          type="button"
          onClick={handleSubmit}
          disabled={saving || (!isSuperAdmin && !isEditingMode)}
          className="flex-1 min-h-11 bg-primary hover:bg-theme-btn-primary-secondary text-white font-semibold"
        >
          {saving ? "Saving..." : "Save changes"}
        </AppButton>
      </div>
    </div>
  );
}
