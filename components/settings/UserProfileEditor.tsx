"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { AppCard, AppCardHeader, AppCardTitle, AppCardContent } from "@/components/ui/AppCard";
import { AppInput } from "@/components/ui/AppInput";
import { AppButton } from "@/components/ui/AppButton";
import { Camera, Check, Briefcase, Mail, User, Shield, Key, ChevronRight, Lock, Loader2, AlertCircle, Building, Users, ChevronDown, BadgeCheck, Building2, RefreshCw } from "lucide-react";
import { updateMyProfile } from "@/lib/actions/settings";
import { getMicrosoftSyncModeAction, syncSingleUserFromMicrosoftAction } from "@/lib/actions/microsoft-identity";
import ChandakLoader from "@/components/ui/ChandakLoader";

interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  profile_photo: string;
  user_code: string;
  designation_id: string;
  department_id: string;
  manager_id: string;
  is_active: boolean;
  department?: { name: string } | null;
  designation?: { name: string } | null;
  role?: { name: string } | null;
  manager?: { full_name: string, profile_photo: string } | null;
  // Filled as-is from Microsoft 365 (Graph) on sign-in, invite, and sync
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
}

const MICROSOFT_FIELDS: { key: keyof UserProfile; label: string }[] = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "job_title", label: "Job title" },
  { key: "department_name", label: "Department (Microsoft)" },
  { key: "company_name", label: "Company" },
  { key: "office_location", label: "Office" },
  { key: "employee_id", label: "Employee ID" },
  { key: "employee_type", label: "Employee type" },
  { key: "business_phone", label: "Work phone" },
  { key: "mobile_phone", label: "Mobile" },
  { key: "ms_manager_name", label: "Reporting manager (Microsoft)" },
  { key: "user_principal_name", label: "Microsoft UPN" },
  { key: "street_address", label: "Street address" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "postal_code", label: "Postal code" },
  { key: "country", label: "Country" },
  { key: "preferred_language", label: "Preferred language" },
];

import { PRESET_AVATARS, getInitialsAvatarUrl } from "@/lib/utils/preset-avatars";

const getAvatarUrl = (name: string, photo?: string | null) => {
  if (photo && photo.trim() !== '') return photo;
  return getInitialsAvatarUrl(name);
};

export default function UserProfileEditor() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isSetupMode = searchParams.get('setup') === 'true';
  const supabase = createClient();
  const { roleCode } = usePermissions();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Profile data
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
  }, []);

  const loadUserProfile = async () => {
    try {
      const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
      if (authError) throw new Error("Auth Error: " + authError.message);
      if (!authUser) throw new Error("No authenticated user");

      const { data, error } = await supabase
        .from("user_master")
        .select(`
          *,
          department:departments!fk_user_master_department(name),
          designation:designations!fk_user_master_designation(name),
          role:roles!fk_user_master_role(name),
          manager:manager_id(full_name, profile_photo)
        `)
        .eq("id", authUser.id)
        .single();

      if (error) {
          throw new Error(`Database Error: ${error.message}`);
      }

      setProfile(data as any);
      setFormPhoto(data.profile_photo || "");
      
      const missingDetails = !data.department_id || !data.designation_id || !data.manager_id;
      
      if (missingDetails) {
        // Fetch masters for onboarding setup
        const { fetchOnboardingMasters } = await import("@/lib/actions/auth-permissions");
        const [masters, usersRes] = await Promise.all([
          fetchOnboardingMasters(),
          supabase.from("user_master").select("id, full_name, profile_photo, role_id").eq("is_active", true).eq("is_deleted", false).eq("is_workspace_user", true).neq("id", authUser.id)
        ]);
        
        if (masters.departments) setDepartments(masters.departments);
        if (masters.designations) setDesignations(masters.designations);
        if (usersRes.data) {
           const viewerRoleId = masters.roles?.find(r => r.code === "VIEWER")?.id;
           setManagers(usersRes.data.filter(u => u.role_id !== viewerRoleId));
        }
      }

      setLoading(false);
    } catch (err: any) {
      console.error("Error loading profile:", err?.message || JSON.stringify(err));
      setErrorMsg(err?.message || "Failed to load profile details");
      setLoading(false);
    }
  };
  
  // Close manager dropdown on click outside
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

      const { data: { publicUrl } } = supabase.storage
        .from("profiles")
        .getPublicUrl(fileName);

      const res = await updateMyProfile({ profile_photo: publicUrl });
      if (!res.success) throw new Error(res.error);

      setFormPhoto(publicUrl);
      setProfile(prev => prev ? { ...prev, profile_photo: publicUrl } : null);
      triggerToast("Profile picture updated successfully!");
    } catch (err: any) {
      console.error("Upload error:", err);
      triggerToast(`Upload failed: ${err.message || err}`, true);
    } finally {
      setPhotoUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePresetAvatarSelect = async (avatarUrl: string) => {
    if (!profile) return;
    setPhotoUploading(true);
    try {
      const res = await updateMyProfile({ profile_photo: avatarUrl });
      if (!res.success) throw new Error(res.error);

      setFormPhoto(avatarUrl);
      setProfile(prev => prev ? { ...prev, profile_photo: avatarUrl } : null);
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
        manager_id: selectedManager
      });
      if (!res.success) throw new Error(res.error);
      
      triggerToast("Profile setup completed successfully!");
      setTimeout(() => {
        router.push("/");
      }, 1000);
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
  const selectedManagerObj = managers.find(m => m.id === selectedManager);

  return (
    <div className="w-full relative">
      {/* Toast notifications */}
      {successMsg && (
        <div className="fixed bottom-6 right-6 z-[var(--z-toast)] flex items-center gap-2 rounded-lg border border-success-border bg-success-soft text-success-text shadow-lg px-5 py-3.5  animate-in slide-in-from-bottom-5 duration-300">
          <Check className="h-4 w-4" />
          <span className="text-sm font-semibold">{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="fixed bottom-6 right-6 z-[var(--z-toast)] flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft text-danger-text shadow-lg px-5 py-3.5  animate-in slide-in-from-bottom-5 duration-300">
          <AlertCircle className="h-4 w-4" />
          <span className="text-sm font-semibold">{errorMsg}</span>
        </div>
      )}
      
      {isMissingDetails && (
        <div className="mb-6 p-4 rounded-lg bg-warning-soft border border-warning-border flex flex-col md:flex-row gap-4 items-start md:items-center justify-between animate-in slide-in-from-top-4">
           <div>
              <h3 className="text-warning-text font-semibold text-sm">Action required: complete your profile</h3>
              <p className="text-warning/80 text-xs mt-1">Please fill out your organizational details below to proceed to your dashboard.</p>
           </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Avatar & Summary */}
        <div className="lg:col-span-4 space-y-6">
          <AppCard className="overflow-hidden border-0 shadow-lg bg-surface">
            {/* Abstract Background Banner */}
            <div className="h-32 w-full theme-card-structural text-foreground from-accent/20 via-accent/10 to-transparent relative overflow-hidden">
              <div className="absolute inset-0 bg-grid-white/[0.02]" />
            </div>
            
            <div className="px-6 pb-6 relative">
              {/* Avatar Upload Container */}
              <div className="flex justify-center -mt-16 mb-4 relative z-10">
                <div 
                  className="relative group cursor-pointer"
                  onClick={() => !photoUploading && fileInputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                >
                  <div className={`h-32 w-32 rounded-full p-1 bg-card  transition-transform duration-300 ${!photoUploading ? '' : ''}`}>
                    <div className="h-full w-full rounded-full overflow-hidden relative bg-elevated">
                      <img 
                        src={getAvatarUrl(profile?.full_name || "User", formPhoto)}
                        alt="Profile"
                        className="h-full w-full object-cover transition-opacity duration-300 group-hover:opacity-60"
                        onError={(e) => { (e.target as any).src = getAvatarUrl(profile?.full_name || "User"); }}
                      />
                      {/* Hover Overlay */}
                      {!photoUploading && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                          <Camera className="h-8 w-8 text-white drop-shadow-md mb-1" />
                          <span className="text-xs font-medium text-white drop-shadow-md">Upload</span>
                        </div>
                      )}
                      {/* Loading Overlay */}
                      {photoUploading && (
                        <div className="absolute inset-0 flex items-center justify-center bg-surface/40">
                          <Loader2 className="h-8 w-8 text-white animate-spin" />
                        </div>
                      )}
                    </div>
                  </div>
                  <input 
                    ref={fileInputRef}
                    type="file" 
                    accept="image/*" 
                    onChange={handlePhotoUpload}
                    disabled={photoUploading}
                    className="hidden" 
                  />
                  {/* Status Badge */}
                  <div className="absolute bottom-1 right-2 h-5 w-5 rounded-full bg-success border-2 border-card flex items-center justify-center shadow-sm" title={profile?.is_active ? "Active" : "Inactive"}>
                     <div className="h-2 w-2 bg-surface rounded-full" />
                  </div>
                </div>
              </div>

              {/* User Summary Info */}
              <div className="text-center space-y-1.5">
                <h2 className="text-xl font-semibold tracking-tight text-foreground flex items-center justify-center gap-1.5">
                  {profile?.full_name}
                  {roleCode === 'SUPER_ADMIN' && <BadgeCheck className="h-5 w-5 text-accent-soft-text" />}
                </h2>
                <p className="text-sm font-medium text-accent-soft-text">
                  {!isMissingDetails ? (profile?.designation?.name || "No Designation") : "Setup Required"}
                </p>
                <div className="flex items-center justify-center gap-1.5 text-xs text-muted mt-2">
                  <Mail className="h-3.5 w-3.5" />
                  <span className="truncate">{profile?.email}</span>
                </div>

                {/* Role & User Code Badges */}
                <div className="flex items-center justify-center gap-2 mt-3">
                   <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-accent-soft text-accent-soft-text border border-border-active">
                     {profile?.role?.name || "No Role Assigned"}
                   </span>
                   <span className="text-[11px] font-mono font-semibold tracking-wider px-2 py-0.5 rounded-full bg-elevated border border-border text-muted-foreground">
                     {profile?.user_code}
                   </span>
                </div>

                {/* Preset Avatars */}
                <div className="pt-6 mt-6 border-t border-border">
                  <p className="text-[11px] font-semibold text-muted mb-3">Or choose a preset</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {PRESET_AVATARS.map((avatar, idx) => (
                      <img 
                        key={idx} 
                        src={`${avatar}?v=2`} 
                        alt="Preset" 
                        onError={(e) => { (e.target as HTMLImageElement).src = getInitialsAvatarUrl(`P${idx + 1}`); }}
                        onClick={() => !photoUploading && handlePresetAvatarSelect(avatar)}
                        className={`w-9 h-9 rounded-full object-cover cursor-pointer hover:ring-2 hover:ring-ring transition-all ${photoUploading ? 'opacity-50 cursor-not-allowed' : 'opacity-80 hover:opacity-100'}`} 
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </AppCard>
        </div>

        {/* Right Column: Detailed Info Form */}
        <div className="lg:col-span-8 space-y-6 pb-20">
          <AppCard className="border-0 shadow-lg bg-card/60">
            <AppCardHeader className="pb-4 border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-accent-soft text-accent-soft-text">
                    <User className="h-5 w-5" />
                  </div>
                  <div>
                    <AppCardTitle className="text-lg">Personal information</AppCardTitle>
                    <p className="text-xs text-muted mt-0.5">
                      {samlOnlySync
                        ? "Profile details and attributes sync automatically from Entra SAML 2.0 on sign-in."
                        : "Profile details and attributes synced from Microsoft 365."}
                    </p>
                  </div>
                </div>
                {samlOnlySync ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-success-border bg-success-soft px-3 py-1 text-xs font-medium text-success-text shrink-0">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    SAML 2.0 auto-sync active
                  </span>
                ) : (
                  <AppButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSyncFromMicrosoft}
                    disabled={syncingMicrosoft}
                    className="min-h-11 sm:min-h-9 shrink-0"
                  >
                    {syncingMicrosoft ? (
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4 mr-1.5" />
                    )}
                    {syncingMicrosoft ? "Syncing..." : "Sync from Microsoft"}
                  </AppButton>
                )}
              </div>
            </AppCardHeader>
            <AppCardContent className="pt-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Full Name */}
                <div className="space-y-2 relative group">
                  <label className="text-[11px] font-semibold text-muted flex items-center justify-between">
                    Full name *
                    <Lock className="h-3 w-3 opacity-50" />
                  </label>
                  <AppInput
                    type="text"
                    value={profile?.full_name || ""}
                    readOnly
                    className="cursor-default opacity-80"
                  />
                </div>

                {/* Email */}
                <div className="space-y-2 relative">
                  <label className="text-[11px] font-semibold text-muted flex items-center justify-between">
                    Email address *
                    <Lock className="h-3 w-3 opacity-50" />
                  </label>
                  <AppInput
                    type="email"
                    value={profile?.email || ""}
                    readOnly
                    className="cursor-default opacity-80"
                  />
                </div>
              </div>

              {MICROSOFT_FIELDS.some(({ key }) => profile?.[key]) && (
                <div className="space-y-3 pt-2 border-t border-border">
                  <p className="text-[11px] font-semibold text-muted">From Microsoft 365 (synced as-is from Microsoft Entra)</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {MICROSOFT_FIELDS.filter(({ key }) => profile?.[key]).map(({ key, label }) => (
                      <div key={key} className="space-y-2">
                        <label className="text-[11px] font-semibold text-muted flex items-center justify-between">
                          {label}
                          <Lock className="h-3 w-3 opacity-50" />
                        </label>
                        <AppInput type="text" value={String(profile?.[key] || "")} readOnly className="cursor-default opacity-80" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </AppCardContent>
          </AppCard>

          <AppCard className="border-0 shadow-lg bg-card/60">
            <AppCardHeader className="pb-4 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-success-soft text-success-text">
                  <Building className="h-5 w-5" />
                </div>
                <div>
                  <AppCardTitle className="text-lg">Organizational details</AppCardTitle>
                  <p className="text-xs text-muted mt-0.5">
                    {isMissingDetails 
                      ? "Please select your organizational details to proceed."
                      : "Your department, designation, and reporting structure."
                    }
                  </p>
                </div>
              </div>
            </AppCardHeader>
            <AppCardContent className="pt-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                {isMissingDetails ? (
                   <>
                      {/* Department Dropdown */}
                      <div className="space-y-2">
                        <label className="text-[11px] font-semibold text-warning-text flex items-center justify-between">
                          <span className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" /> Department *</span>
                        </label>
                        <div className="relative">
                          <select
                            value={selectedDept}
                            onChange={(e) => {
                              setSelectedDept(e.target.value);
                              setSelectedDesig(""); // Clear designation
                            }}
                            className="h-10 w-full appearance-none rounded-[var(--radius-input,4px)] border-warning-border theme-card-structural px-3 text-[14px] text-foreground shadow-sm transition-colors focus:outline-none focus:ring-1 focus:ring-warning-border"
                          >
                            <option value="" disabled>Select Department…</option>
                            {departments.map((d) => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-muted">
                            <ChevronDown className="h-4 w-4" />
                          </div>
                        </div>
                      </div>

                      {/* Designation Dropdown */}
                      <div className="space-y-2">
                        <label className="text-[11px] font-semibold text-warning-text flex items-center justify-between">
                          <span className="flex items-center gap-1.5"><Briefcase className="h-3.5 w-3.5" /> Designation *</span>
                        </label>
                        <div className="relative">
                          <select
                            value={selectedDesig}
                            onChange={(e) => setSelectedDesig(e.target.value)}
                            className="h-10 w-full appearance-none rounded-[var(--radius-input,4px)] border-warning-border theme-card-structural px-3 text-[14px] text-foreground shadow-sm transition-colors focus:outline-none focus:ring-1 focus:ring-warning-border"
                          >
                            <option value="" disabled>Select Designation…</option>
                            {designations
                              .filter((d) => !selectedDept || d.department_id === selectedDept || !d.department_id)
                              .map((d) => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-muted">
                            <ChevronDown className="h-4 w-4" />
                          </div>
                        </div>
                      </div>

                      {/* Custom Manager Dropdown */}
                      <div className="space-y-2 md:col-span-2 relative" ref={managerDropdownRef}>
                        <label className="text-[11px] font-semibold text-warning-text flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5" /> Reporting manager *
                        </label>
                        
                        <div 
                          className="h-10 w-full flex items-center justify-between rounded-[var(--radius-input,4px)] border-warning-border theme-card-structural px-3 text-[14px] text-foreground shadow-sm cursor-pointer hover:border-warning-border transition-colors"
                          onClick={() => setManagerDropdownOpen(!managerDropdownOpen)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                        >
                          {selectedManagerObj ? (
                            <div className="flex items-center gap-3">
                              <img 
                                src={getAvatarUrl(selectedManagerObj.full_name, selectedManagerObj.profile_photo)} 
                                className="h-6 w-6 rounded-full object-cover bg-elevated"
                                onError={(e) => { (e.target as any).src = getAvatarUrl(selectedManagerObj.full_name); }}
                                alt=""
                              />
                              <span className="font-medium">{selectedManagerObj.full_name}</span>
                            </div>
                          ) : (
                            <span className="text-muted">Select reporting manager…</span>
                          )}
                          <ChevronDown className={`h-4 w-4 text-muted transition-transform duration-200 ${managerDropdownOpen ? 'rotate-180' : ''}`} />
                        </div>

                        {managerDropdownOpen && (
                          <div className="absolute z-50 w-full mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-card animate-in fade-in zoom-in-95 duration-200">
                            <div className="p-1 space-y-0.5">
                              {managers.map((m) => (
                                <div 
                                  key={m.id}
                                  className={`flex items-center gap-3 px-3 py-2 rounded-md cursor-pointer transition-colors ${selectedManager === m.id ? 'bg-accent-soft text-accent-soft-text font-medium' : 'hover:bg-elevated text-foreground'}`}
                                  onClick={() => { setSelectedManager(m.id); setManagerDropdownOpen(false); }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                                >
                                  <img 
                                    src={getAvatarUrl(m.full_name, m.profile_photo)} 
                                    className="h-6 w-6 rounded-full object-cover bg-elevated"
                                    onError={(e) => { (e.target as any).src = getAvatarUrl(m.full_name); }}
                                    alt=""
                                  />
                                  <span>{m.full_name}</span>
                                  {selectedManager === m.id && <Check className="h-4 w-4 ml-auto" />}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                   </>
                ) : (
                   <>
                      {/* Department ReadOnly */}
                      <div className="space-y-2">
                        <label className="text-[11px] font-semibold text-muted flex items-center justify-between">
                          <span className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" /> Department *</span>
                          <Lock className="h-3 w-3 opacity-50" />
                        </label>
                        <div className="h-10 px-3 rounded-[var(--radius-input,4px)] bg-sunken border border-border flex items-center opacity-80 cursor-default">
                          <span className="text-[14px] font-medium text-foreground">
                            {profile?.department?.name || "Not Assigned"}
                          </span>
                        </div>
                      </div>

                      {/* Designation ReadOnly */}
                      <div className="space-y-2">
                        <label className="text-[11px] font-semibold text-muted flex items-center justify-between">
                          <span className="flex items-center gap-1.5"><Briefcase className="h-3.5 w-3.5" /> Designation *</span>
                          <Lock className="h-3 w-3 opacity-50" />
                        </label>
                        <div className="h-10 px-3 rounded-[var(--radius-input,4px)] bg-sunken border border-border flex items-center opacity-80 cursor-default">
                          <span className="text-[14px] font-medium text-foreground">
                            {profile?.designation?.name || "Not Assigned"}
                          </span>
                        </div>
                      </div>

                      {/* Manager ReadOnly */}
                      <div className="space-y-2 md:col-span-2">
                        <label className="text-[11px] font-semibold text-muted flex items-center justify-between">
                          <span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /> Reporting manager *</span>
                          <Lock className="h-3 w-3 opacity-50" />
                        </label>
                        <div className="h-10 px-3 rounded-[var(--radius-input,4px)] bg-sunken border border-border flex items-center gap-2 opacity-80 cursor-default">
                          <img 
                            src={getAvatarUrl(profile?.manager?.full_name || "Manager", profile?.manager?.profile_photo)} 
                            className="h-5 w-5 rounded-full object-cover bg-accent-soft"
                            onError={(e) => { (e.target as any).src = getAvatarUrl(profile?.manager?.full_name || "Manager"); }}
                            alt=""
                          />
                          <span className="text-[14px] font-semibold text-foreground">
                            {profile?.manager?.full_name || "No Manager Assigned"}
                          </span>
                        </div>
                      </div>
                   </>
                )}
              </div>
              
              {isMissingDetails && (
                <div className="pt-6 border-t border-border flex justify-end">
                  <AppButton 
                    onClick={handleCompleteSetup}
                    disabled={isSavingOrg || !selectedDept || !selectedDesig || !selectedManager}
                    className="gap-2 bg-warning hover:bg-warning text-white"
                  >
                    {isSavingOrg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {isSavingOrg ? "Saving..." : "Complete Setup & Continue"}
                  </AppButton>
                </div>
              )}
            </AppCardContent>
          </AppCard>
        </div>
      </div>
    </div>
  );
}
