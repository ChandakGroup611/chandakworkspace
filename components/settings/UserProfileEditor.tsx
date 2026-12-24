"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { AppCard, AppCardHeader, AppCardTitle, AppCardContent } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import {
  Camera,
  Check,
  Briefcase,
  Mail,
  User,
  Loader2,
  AlertCircle,
  Users,
  ChevronDown,
  BadgeCheck,
  Building2,
  RefreshCw,
  ShieldCheck,
  Image as ImageIcon,
} from "lucide-react";
import { updateMyProfile } from "@/lib/actions/settings";
import { getMicrosoftSyncModeAction, syncSingleUserFromMicrosoftAction } from "@/lib/actions/microsoft-identity";
import { REPORTING_LEVEL_OPTIONS, type ReportingLevel } from "@/lib/tasks/reporting-level-meta";
import { PRESET_AVATARS, getInitialsAvatarUrl } from "@/lib/utils/preset-avatars";
import ChandakLoader from "@/components/ui/ChandakLoader";

interface ManagerSummary {
  full_name: string;
  profile_photo?: string | null;
}

interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  profile_photo: string;
  user_code: string;
  designation_id: string;
  department_id: string;
  manager_id: string;
  level2_manager_id?: string | null;
  level3_manager_id?: string | null;
  reporting_level?: ReportingLevel | null;
  is_active: boolean;
  department?: { name: string } | null;
  designation?: { name: string } | null;
  role?: { name: string } | null;
  manager?: ManagerSummary | null;
  level2_manager?: ManagerSummary | null;
  level3_manager?: ManagerSummary | null;
  // Synced as-is from SAML 2.0 / SCIM / Microsoft Graph
  microsoft_id?: string | null;
  user_principal_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  job_title?: string | null;
  department_name?: string | null;
  office_location?: string | null;
  mobile_phone?: string | null;
  business_phone?: string | null;
  company_name?: string | null;
  employee_id?: string | null;
  employee_type?: string | null;
  street_address?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
  preferred_language?: string | null;
  usage_location?: string | null;
  ms_manager_name?: string | null;
  ms_manager_email?: string | null;
  ms_account_enabled?: boolean | null;
}

type ProfileTab = "overview" | "saml" | "photo";

const getAvatarUrl = (name: string, photo?: string | null) => {
  if (photo && photo.trim() !== "") return photo;
  return getInitialsAvatarUrl(name);
};

export default function UserProfileEditor() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isSetupMode = searchParams.get("setup") === "true";
  const supabase = createClient();
  const { roleCode } = usePermissions();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<ProfileTab>("overview");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  // Setup options (if in setup mode)
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [managers, setManagers] = useState<any[]>([]);

  // Setup selections
  const [selectedDept, setSelectedDept] = useState("");
  const [selectedDesig, setSelectedDesig] = useState("");
  const [selectedManager, setSelectedManager] = useState("");
  const [isSavingOrg, setIsSavingOrg] = useState(false);
  const [managerDropdownOpen, setManagerDropdownOpen] = useState(false);
  const managerDropdownRef = useRef<HTMLDivElement>(null);

  // Form state
  const [formPhoto, setFormPhoto] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);

  // Notifications
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncingMicrosoft, setSyncingMicrosoft] = useState(false);
  const [samlOnlySync, setSamlOnlySync] = useState(false);

  const handleSyncFromMicrosoft = async () => {
    setSyncingMicrosoft(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      const res = await syncSingleUserFromMicrosoftAction();
      if (!res.success || !res.userRecord) {
        setErrorMsg(res.error || "Could not sync profile from Microsoft 365");
      } else {
        await loadUserProfile();
        setSuccessMsg("Profile synced from Microsoft 365");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Microsoft sync failed");
    } finally {
      setSyncingMicrosoft(false);
    }
  };

  useEffect(() => {
    loadUserProfile();
    getMicrosoftSyncModeAction().then((m) => setSamlOnlySync(Boolean(m?.samlOnly))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadUserProfile = async () => {
    try {
      const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
      if (authError) throw new Error("Auth Error: " + authError.message);
      if (!authUser) throw new Error("No authenticated user");

      const { data, error } = await supabase
        .from("user_master")
        .select(`
          id, full_name, email, profile_photo, user_code, designation_id, department_id,
          manager_id, level2_manager_id, level3_manager_id, reporting_level, is_active,
          microsoft_id, user_principal_name, first_name, last_name, job_title, department_name,
          office_location, mobile_phone, business_phone, company_name, employee_id, employee_type,
          street_address, city, state, postal_code, country, preferred_language, usage_location,
          ms_manager_name, ms_manager_email, ms_account_enabled,
          department:departments!fk_user_master_department(name),
          designation:designations!fk_user_master_designation(name),
          role:roles!fk_user_master_role(name),
          manager:manager_id(full_name, profile_photo)
        `)
        .eq("id", authUser.id)
        .single();

      if (error) throw new Error(`Database Error: ${error.message}`);

      // Resolve L2 / L3 reporting managers cleanly (keeps approval flow hierarchy visible)
      let level2Manager: ManagerSummary | null = null;
      let level3Manager: ManagerSummary | null = null;
      const extraMgrIds = [data.level2_manager_id, data.level3_manager_id].filter(Boolean) as string[];
      if (extraMgrIds.length > 0) {
        const { data: extraMgrs } = await supabase
          .from("user_master")
          .select("id, full_name, profile_photo")
          .in("id", extraMgrIds);
        const map = new Map((extraMgrs || []).map((m: any) => [m.id, m]));
        if (data.level2_manager_id) level2Manager = map.get(data.level2_manager_id) || null;
        if (data.level3_manager_id) level3Manager = map.get(data.level3_manager_id) || null;
      }

      setProfile({
        ...(data as any),
        level2_manager: level2Manager,
        level3_manager: level3Manager,
      });
      setFormPhoto(data.profile_photo || "");

      const missingDetails = !data.department_id || !data.designation_id || !data.manager_id;
      if (missingDetails) {
        const { fetchOnboardingMasters } = await import("@/lib/actions/auth-permissions");
        const [masters, usersRes] = await Promise.all([
          fetchOnboardingMasters(),
          supabase
            .from("user_master")
            .select("id, full_name, profile_photo, role_id")
            .eq("is_active", true)
            .eq("is_deleted", false)
            .eq("is_workspace_user", true)
            .neq("id", authUser.id),
        ]);

        if (masters.departments) setDepartments(masters.departments);
        if (masters.designations) setDesignations(masters.designations);
        if (usersRes.data) {
          const viewerRoleId = masters.roles?.find((r) => r.code === "VIEWER")?.id;
          setManagers(usersRes.data.filter((u) => u.role_id !== viewerRoleId));
        }
      }

      setLoading(false);
    } catch (err: any) {
      console.error("Error loading profile:", err?.message || JSON.stringify(err));
      setErrorMsg(err?.message || "Failed to load profile details");
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (managerDropdownRef.current && !managerDropdownRef.current.contains(event.target as Node)) {
        setManagerDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const triggerToast = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setTimeout(() => setErrorMsg(null), 3000);
    } else {
      setSuccessMsg(msg);
      setTimeout(() => setSuccessMsg(null), 3000);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      triggerToast("Only image file formats are allowed.", true);
      return;
    }

    setPhotoUploading(true);
    try {
      const { data: { user: authUser }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!authUser) throw new Error("Unauthenticated");

      const fileExt = file.name.split(".").pop();
      const fileName = `${authUser.id}/${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("profiles")
        .upload(fileName, file, { cacheControl: "3600", upsert: true });
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage.from("profiles").getPublicUrl(fileName);

      const res = await updateMyProfile({ profile_photo: publicUrl });
      if (!res.success) throw new Error(res.error);

      setFormPhoto(publicUrl);
      setProfile((prev) => (prev ? { ...prev, profile_photo: publicUrl } : null));
      triggerToast("Profile picture updated successfully!");
    } catch (err: any) {
      console.error("Upload error:", err);
      triggerToast(`Upload failed: ${err.message || err}`, true);
    } finally {
      setPhotoUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePresetAvatarSelect = async (avatarUrl: string) => {
    if (!profile) return;
    setPhotoUploading(true);
    try {
      const res = await updateMyProfile({ profile_photo: avatarUrl });
      if (!res.success) throw new Error(res.error);

      setFormPhoto(avatarUrl);
      setProfile((prev) => (prev ? { ...prev, profile_photo: avatarUrl } : null));
      triggerToast("Profile picture updated to preset!");
    } catch (err: any) {
      console.error("Update error:", err);
      triggerToast(`Update failed: ${err.message || err}`, true);
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleCompleteSetup = async () => {
    if (!profile) return;
    if (!selectedDept || !selectedDesig || !selectedManager) {
      triggerToast("Please complete all organizational details.", true);
      return;
    }

    setIsSavingOrg(true);
    try {
      const res = await updateMyProfile({
        department_id: selectedDept,
        designation_id: selectedDesig,
        manager_id: selectedManager,
      });
      if (!res.success) throw new Error(res.error);

      triggerToast("Profile setup completed successfully!");
      setTimeout(() => router.push("/"), 1000);
    } catch (err: any) {
      console.error("Save error:", err);
      triggerToast(err.message || "Failed to save details", true);
      setIsSavingOrg(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <ChandakLoader size="md" title="Loading profile data…" subtitle="Fetching user identity and credentials" />
      </div>
    );
  }

  const isMissingDetails = !profile?.department_id || !profile?.designation_id || !profile?.manager_id;
  const selectedManagerObj = managers.find((m) => m.id === selectedManager);
  const reportingLevelMeta = REPORTING_LEVEL_OPTIONS.find((o) => o.value === (profile?.reporting_level || "L1"));

  const samlGroups: Array<{ title: string; fields: Array<[string, any]> }> = [
    {
      title: "Personal & contact",
      fields: [
        ["First name", profile?.first_name],
        ["Last name", profile?.last_name],
        ["Mobile phone", profile?.mobile_phone],
        ["Work phone", profile?.business_phone],
        ["Preferred language", profile?.preferred_language],
      ],
    },
    {
      title: "Work & organisation",
      fields: [
        ["Job title (IdP)", profile?.job_title],
        ["Department (IdP)", profile?.department_name],
        ["Company", profile?.company_name],
        ["Office location", profile?.office_location],
        ["Employee ID", profile?.employee_id],
        ["Employee type", profile?.employee_type],
        ["Reporting manager (IdP)", profile?.ms_manager_name],
        ["Manager email (IdP)", profile?.ms_manager_email],
      ],
    },
    {
      title: "SAML / SCIM identity & status",
      fields: [
        ["Microsoft UPN", profile?.user_principal_name],
        ["Object / External ID", profile?.microsoft_id],
        ["Usage location", profile?.usage_location],
        [
          "IdP account status",
          typeof profile?.ms_account_enabled === "boolean"
            ? profile.ms_account_enabled
              ? "Active (Enabled)"
              : "Inactive (Disabled)"
            : null,
        ],
      ],
    },
    {
      title: "Address",
      fields: [
        ["Street address", profile?.street_address],
        ["City", profile?.city],
        ["State", profile?.state],
        ["Postal code", profile?.postal_code],
        ["Country", profile?.country],
      ],
    },
  ];

  const nonEmptySamlGroups = samlGroups
    .map((g) => ({
      ...g,
      fields: g.fields.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== ""),
    }))
    .filter((g) => g.fields.length > 0);

  const renderManagerRow = (label: string, badge: string, mgr?: ManagerSummary | null, fallback = "Not assigned") => (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-sunken/40 px-3 py-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        {mgr?.full_name ? (
          <img
            src={getAvatarUrl(mgr.full_name, mgr.profile_photo)}
            alt={mgr.full_name}
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = getInitialsAvatarUrl(mgr.full_name); }}
            className="h-8 w-8 rounded-full object-cover border border-border shrink-0"
          />
        ) : (
          <div className="h-8 w-8 rounded-full border border-border bg-surface flex items-center justify-center text-muted shrink-0">
            <Users className="h-4 w-4" />
          </div>
        )}
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-muted leading-tight">{label}</p>
          <p className="text-[13px] font-semibold text-foreground truncate">{mgr?.full_name || fallback}</p>
        </div>
      </div>
      <span className="inline-flex items-center rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] font-semibold text-subtle shrink-0">
        {badge}
      </span>
    </div>
  );

  return (
    <div className="w-full space-y-5 pb-16">
      {/* Hidden photo upload input shared by hero and Photo tab */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoUpload}
        disabled={photoUploading}
        className="hidden"
      />

      {/* Toast notifications */}
      {successMsg && (
        <div className="fixed bottom-6 right-6 z-[var(--z-toast)] flex items-center gap-2 rounded-lg border border-success-border bg-success-soft text-success-text shadow-lg px-5 py-3.5 animate-in slide-in-from-bottom-5 duration-300">
          <Check className="h-4 w-4" />
          <span className="text-sm font-semibold">{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="fixed bottom-6 right-6 z-[var(--z-toast)] flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft text-danger-text shadow-lg px-5 py-3.5 animate-in slide-in-from-bottom-5 duration-300">
          <AlertCircle className="h-4 w-4" />
          <span className="text-sm font-semibold">{errorMsg}</span>
        </div>
      )}

      {(isMissingDetails || isSetupMode) && isMissingDetails && (
        <div className="rounded-xl border border-warning-border bg-warning-soft px-4 py-3 text-xs text-warning-text">
          <p className="font-semibold">Action required: complete your profile</p>
          <p className="mt-0.5 opacity-90">Select your department, designation, and L1 reporting manager below to continue.</p>
        </div>
      )}

      {/* 1. CLEAN PROFILE HERO STRIP */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={() => !photoUploading && fileInputRef.current?.click()}
            className="relative h-[72px] w-[72px] shrink-0 rounded-full group cursor-pointer"
            title="Click to upload profile photo"
          >
            <img
              src={getAvatarUrl(profile?.full_name || "User", formPhoto)}
              alt={profile?.full_name || "Profile"}
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = getInitialsAvatarUrl(profile?.full_name || "User"); }}
              className="h-full w-full rounded-full object-cover border-2 border-border"
            />
            <span className="absolute inset-0 rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
              {photoUploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
            </span>
            <span
              className={`absolute bottom-0 right-0 h-4 w-4 rounded-full border-2 border-surface ${profile?.is_active ? "bg-success" : "bg-danger"}`}
              title={profile?.is_active ? "Active" : "Inactive"}
            />
          </button>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground truncate">
                {profile?.full_name}
              </h2>
              {roleCode === "SUPER_ADMIN" && <BadgeCheck className="h-5 w-5 text-accent-soft-text shrink-0" />}
              <span className="inline-flex items-center rounded-full border border-border-active bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-soft-text">
                {profile?.role?.name || "Member"}
              </span>
            </div>
            <p className="text-xs sm:text-[13px] text-subtle flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{profile?.designation?.name || "Setup required"}</span>
              <span className="text-muted">·</span>
              <span className="inline-flex items-center gap-1 truncate">
                <Mail className="h-3.5 w-3.5 text-muted shrink-0" />
                {profile?.email}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${profile?.is_active ? "border-success-border bg-success-soft text-success-text" : "border-danger-border bg-danger-soft text-danger-text"}`}>
                {profile?.is_active ? "Active" : "Inactive"}
              </span>
              {profile?.user_code && (
                <span className="inline-flex items-center rounded-full border border-border bg-sunken px-2 py-0.5 text-[11px] font-mono font-medium text-subtle">
                  {profile.user_code}
                </span>
              )}
              <span className="inline-flex items-center rounded-full border border-border bg-sunken px-2 py-0.5 text-[11px] font-medium text-subtle">
                {reportingLevelMeta?.value || "L1"} reporting
              </span>
              {samlOnlySync && (
                <span className="inline-flex items-center gap-1 rounded-full border border-success-border bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success-text">
                  <ShieldCheck className="h-3 w-3" />
                  SAML 2.0 auto-sync
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!samlOnlySync && (
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSyncFromMicrosoft}
              disabled={syncingMicrosoft}
              leftIcon={syncingMicrosoft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            >
              {syncingMicrosoft ? "Syncing…" : "Sync"}
            </AppButton>
          )}
          <AppButton
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveTab("photo")}
            leftIcon={<ImageIcon className="h-3.5 w-3.5" />}
          >
            Presets
          </AppButton>
          <AppButton
            type="button"
            variant="primary"
            size="sm"
            onClick={() => !photoUploading && fileInputRef.current?.click()}
            disabled={photoUploading}
            leftIcon={photoUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
          >
            Upload photo
          </AppButton>
        </div>
      </section>

      {/* 2. FOCUSED NAVIGATION TABS */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1">
        {([
          ["overview", "Overview & reporting"],
          ["saml", "SAML / SCIM directory"],
          ["photo", "Photo & presets"],
        ] as const).map(([key, label]) => (
          <AppButton
            key={key}
            type="button"
            size="sm"
            variant={activeTab === key ? "primary" : "ghost"}
            onClick={() => setActiveTab(key)}
            className="h-8 px-3 rounded-lg text-xs"
          >
            {label}
          </AppButton>
        ))}
      </div>

      {/* TAB 1: WORKSPACE IDENTITY + ORGANISATION & L1/L2/L3 REPORTING HIERARCHY */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Workspace Identity */}
          <AppCard className="lg:col-span-6 h-full flex flex-col border border-border overflow-hidden">
            <AppCardHeader className="border-b border-border bg-sunken/30 py-3.5 px-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-accent-soft-text" />
                  <AppCardTitle className="text-[14.5px]">Workspace identity</AppCardTitle>
                </div>
                <span className="text-[11px] text-muted">Managed via SSO</span>
              </div>
            </AppCardHeader>
            <AppCardContent className="p-5 flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3.5 content-start">
              <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                <p className="text-[11px] font-medium text-muted">Full name</p>
                <p className="text-[13.5px] font-semibold text-foreground mt-0.5 truncate">{profile?.full_name || "—"}</p>
              </div>
              <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                <p className="text-[11px] font-medium text-muted">Corporate email</p>
                <p className="text-[13px] font-medium text-foreground mt-0.5 break-all">{profile?.email || "—"}</p>
              </div>
              <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                <p className="text-[11px] font-medium text-muted">User code (UIN)</p>
                <p className="text-[13.5px] font-mono font-semibold text-foreground mt-0.5">{profile?.user_code || "—"}</p>
              </div>
              <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                <p className="text-[11px] font-medium text-muted">Platform role</p>
                <p className="text-[13.5px] font-semibold text-foreground mt-0.5">{profile?.role?.name || "Not assigned"}</p>
              </div>
              <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                <p className="text-[11px] font-medium text-muted">Account status</p>
                <p className={`text-[13.5px] font-semibold mt-0.5 ${profile?.is_active ? "text-success-text" : "text-danger-text"}`}>
                  {profile?.is_active ? "Active" : "Inactive"}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                <p className="text-[11px] font-medium text-muted">Employee ID</p>
                <p className="text-[13.5px] font-semibold text-foreground mt-0.5 tabular-nums">{profile?.employee_id || "—"}</p>
              </div>
            </AppCardContent>
          </AppCard>

          {/* Organisation & L1 / L2 / L3 Reporting Hierarchy */}
          <AppCard className="lg:col-span-6 h-full flex flex-col border border-border overflow-hidden">
            <AppCardHeader className="border-b border-border bg-sunken/30 py-3.5 px-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-warning-text" />
                  <AppCardTitle className="text-[14.5px]">Organisation &amp; reporting hierarchy</AppCardTitle>
                </div>
                <span className="text-[11px] text-muted">Drives approval flow</span>
              </div>
            </AppCardHeader>
            <AppCardContent className="p-5 space-y-4">
              {isMissingDetails ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-warning-text flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5" /> Department *
                      </label>
                      <div className="relative">
                        <select
                          value={selectedDept}
                          onChange={(e) => {
                            setSelectedDept(e.target.value);
                            setSelectedDesig("");
                          }}
                          className="h-10 w-full appearance-none rounded-lg border border-warning-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        >
                          <option value="" disabled>Select Department…</option>
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>{d.name}</option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-muted" />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-warning-text flex items-center gap-1.5">
                        <Briefcase className="h-3.5 w-3.5" /> Designation *
                      </label>
                      <div className="relative">
                        <select
                          value={selectedDesig}
                          onChange={(e) => setSelectedDesig(e.target.value)}
                          className="h-10 w-full appearance-none rounded-lg border border-warning-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        >
                          <option value="" disabled>Select Designation…</option>
                          {designations
                            .filter((d) => !selectedDept || d.department_id === selectedDept || !d.department_id)
                            .map((d) => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-muted" />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 relative" ref={managerDropdownRef}>
                    <label className="text-[11px] font-semibold text-warning-text flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" /> Level 1 reporting manager (TL) *
                    </label>
                    <button
                      type="button"
                      className="h-10 w-full flex items-center justify-between rounded-lg border border-warning-border bg-background px-3 text-sm text-foreground cursor-pointer"
                      onClick={() => setManagerDropdownOpen(!managerDropdownOpen)}
                    >
                      {selectedManagerObj ? (
                        <span className="flex items-center gap-2.5 truncate">
                          <img
                            src={getAvatarUrl(selectedManagerObj.full_name, selectedManagerObj.profile_photo)}
                            onError={(e) => { (e.currentTarget as HTMLImageElement).src = getInitialsAvatarUrl(selectedManagerObj.full_name); }}
                            className="h-6 w-6 rounded-full object-cover"
                            alt=""
                          />
                          <span className="font-medium truncate">{selectedManagerObj.full_name}</span>
                        </span>
                      ) : (
                        <span className="text-muted">Select reporting manager…</span>
                      )}
                      <ChevronDown className={`h-4 w-4 text-muted transition-transform ${managerDropdownOpen ? "rotate-180" : ""}`} />
                    </button>

                    {managerDropdownOpen && (
                      <div className="absolute z-50 w-full mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-surface shadow-lg p-1 space-y-0.5">
                        {managers.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-left text-sm cursor-pointer ${selectedManager === m.id ? "bg-accent-soft text-accent-soft-text font-medium" : "hover:bg-sunken text-foreground"}`}
                            onClick={() => {
                              setSelectedManager(m.id);
                              setManagerDropdownOpen(false);
                            }}
                          >
                            <img
                              src={getAvatarUrl(m.full_name, m.profile_photo)}
                              onError={(e) => { (e.currentTarget as HTMLImageElement).src = getInitialsAvatarUrl(m.full_name); }}
                              className="h-6 w-6 rounded-full object-cover shrink-0"
                              alt=""
                            />
                            <span className="truncate">{m.full_name}</span>
                            {selectedManager === m.id && <Check className="h-4 w-4 ml-auto shrink-0" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <AppButton
                      onClick={handleCompleteSetup}
                      disabled={isSavingOrg || !selectedDept || !selectedDesig || !selectedManager}
                      variant="primary"
                      leftIcon={isSavingOrg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    >
                      {isSavingOrg ? "Saving…" : "Complete setup & continue"}
                    </AppButton>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                      <p className="text-[11px] font-medium text-muted">Department</p>
                      <p className="text-[13.5px] font-semibold text-foreground mt-0.5 truncate">{profile?.department?.name || "Not assigned"}</p>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                      <p className="text-[11px] font-medium text-muted">Designation</p>
                      <p className="text-[13.5px] font-semibold text-foreground mt-0.5 truncate">{profile?.designation?.name || "Not assigned"}</p>
                    </div>
                    <div className="sm:col-span-2 rounded-lg border border-border/70 bg-sunken/30 px-3 py-2.5 min-h-[58px] flex flex-col justify-center">
                      <p className="text-[11px] font-medium text-muted">Reporting level</p>
                      <p className="text-[13.5px] font-semibold text-foreground mt-0.5">{reportingLevelMeta?.label || "L1 — Employee"}</p>
                      {reportingLevelMeta?.hint && (
                        <p className="text-[11px] text-muted mt-0.5">{reportingLevelMeta.hint}</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-border">
                    {renderManagerRow("Reporting manager (TL / Direct)", "L1", profile?.manager, "No L1 manager assigned")}
                    {renderManagerRow("Manager / HOD approval", "L2", profile?.level2_manager, "Same as L1 / Dept Head")}
                    {renderManagerRow("Management escalation", "L3", profile?.level3_manager, "Optional executive approver")}
                  </div>
                </>
              )}
            </AppCardContent>
          </AppCard>
        </div>
      )}

      {/* TAB 2: GROUPED SAML / SCIM DIRECTORY PROFILE (READ-ONLY) */}
      {activeTab === "saml" && (
        <AppCard className="border border-border overflow-hidden">
          <AppCardHeader className="border-b border-border bg-sunken/30 py-3.5 px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-success-text" />
                <AppCardTitle className="text-[14.5px]">SAML / SCIM directory profile (read-only)</AppCardTitle>
              </div>
              <span className="text-[11px] text-muted">
                {samlOnlySync ? "Synced automatically on SAML 2.0 sign-in" : "Synced from Microsoft Entra ID"}
              </span>
            </div>
          </AppCardHeader>
          <AppCardContent className="p-5 space-y-5">
            {nonEmptySamlGroups.length === 0 ? (
              <p className="text-xs text-muted py-6 text-center">
                No SAML / SCIM attributes have been synced yet.
              </p>
            ) : (
              nonEmptySamlGroups.map((group) => (
                <div key={group.title} className="space-y-2.5">
                  <h4 className="text-[11.5px] font-semibold text-subtle border-b border-border pb-1">
                    {group.title}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {group.fields.map(([label, val]) => (
                      <div key={label} className="rounded-lg border border-border/70 bg-sunken/30 px-3 py-2">
                        <p className="text-[11px] font-medium text-muted">{label}</p>
                        <p className="text-[13px] font-medium text-foreground mt-0.5 break-words">{String(val)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </AppCardContent>
        </AppCard>
      )}

      {/* TAB 3: PHOTO & PRESETS */}
      {activeTab === "photo" && (
        <AppCard className="border border-border overflow-hidden">
          <AppCardHeader className="border-b border-border bg-sunken/30 py-3.5 px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-accent-soft-text" />
                <AppCardTitle className="text-[14.5px]">Profile photo &amp; presets</AppCardTitle>
              </div>
              <span className="text-[11px] text-muted">Changes save immediately</span>
            </div>
          </AppCardHeader>
          <AppCardContent className="p-5 space-y-5">
            <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-border">
              <img
                src={getAvatarUrl(profile?.full_name || "User", formPhoto)}
                alt={profile?.full_name || "Profile"}
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = getInitialsAvatarUrl(profile?.full_name || "User"); }}
                className="h-20 w-20 rounded-full object-cover border-2 border-border"
              />
              <div className="space-y-2">
                <p className="text-xs text-muted">Upload a JPG or PNG headshot (recommended 400×400 px).</p>
                <AppButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => !photoUploading && fileInputRef.current?.click()}
                  disabled={photoUploading}
                  leftIcon={photoUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                >
                  {photoUploading ? "Uploading…" : "Browse image"}
                </AppButton>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-subtle">Or choose a preset avatar</p>
              <div className="flex flex-wrap gap-2.5">
                {PRESET_AVATARS.map((avatar, idx) => (
                  <button
                    key={avatar}
                    type="button"
                    disabled={photoUploading}
                    onClick={() => handlePresetAvatarSelect(avatar)}
                    className={`rounded-full p-0.5 border-2 transition-all cursor-pointer ${formPhoto === avatar ? "border-primary" : "border-transparent hover:border-border-active"}`}
                    title={`Use preset avatar ${idx + 1}`}
                  >
                    <img
                      src={avatar}
                      alt={`Preset ${idx + 1}`}
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = getInitialsAvatarUrl(`P${idx + 1}`); }}
                      className="h-11 w-11 rounded-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          </AppCardContent>
        </AppCard>
      )}
    </div>
  );
}
