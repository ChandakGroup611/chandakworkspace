"use client";

import React, { useState, useMemo, useEffect } from "react";
import { LiaisonProjectScope } from "@/components/users/LiaisonProjectScope";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppBadge } from "@/components/ui/AppBadge";
import { inviteUserAction, InviteUserPayload } from "@/lib/actions/users";
import { CORPORATE_DOMAIN_ERROR, isAllowedCorporateEmail } from "@/lib/auth/domain-validation";
import { fetchDesignDepartmentsAction, type DesignDepartmentMasterRow } from "@/lib/actions/design-masters";
import { lookupMicrosoftUserPreviewAction } from "@/lib/actions/microsoft-identity";
import type { MicrosoftGraphProfile } from "@/lib/auth/microsoft-graph";
import { DASHBOARDS } from "@/lib/dashboards/registry";
import { 
  X, 
  ChevronRight, 
  ChevronLeft, 
  Check, 
  Shield, 
  User, 
  FolderKanban, 
  Car, 
  Compass, 
  LineChart, 
  Video, 
  Landmark, 
  MessageSquare,
  AlertCircle,
  Sparkles,
  Lock,
  ShieldCheck,
  RefreshCw,
  CheckCircle2
} from "lucide-react";

export interface UserInviteWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (result?: { message?: string; syncedFromMicrosoft?: boolean; msSyncWarning?: string | null }) => void;
  departments: Array<{ id: string; name: string }>;
  designations: Array<{ id: string; name: string; department_id: string }>;
  managers: Array<{ id: string; full_name: string; email: string }>;
  roles: Array<{ id: string; code: string; name: string }>;
  moduleRoles: Array<{ module_code: string; role_code: string; name: string; description?: string; permissions: string[] }>;
  designProjects?: Array<{ id: string; code: string; name: string }>;
  designTowers?: Array<{ id: string; project_id: string; tower_name: string }>;
  auditProjects?: Array<{ id: string; code: string; name: string }>;
  isCallerSuperAdmin: boolean;
  initialUser?: {
    fullName?: string;
    email?: string;
    departmentId?: string;
    designationId?: string;
    managerId?: string;
  } | null;
}

const MODULE_DEFINITIONS = [
  { 
    code: "TASK_WORKFLOW", 
    name: "Workspace & Tasks", 
    desc: "Workspaces, tasks, sprints, tickets, requirements & SLA", 
    icon: FolderKanban, 
    defaultRole: "STANDARD" 
  },
  { 
    code: "AMC", 
    name: "AMC & Subscriptions", 
    desc: "Annual maintenance contracts, software subscriptions & renewals", 
    icon: Lock, 
    defaultRole: "STANDARD" 
  },
  { 
    code: "VEHICLE_DESK", 
    name: "Vehicle Management Desk", 
    desc: "Fleet roster, vehicle requisition, maintenance, drivers & trips", 
    icon: Car, 
    defaultRole: "STANDARD" 
  },
  { 
    code: "DESIGN_TRACKING", 
    name: "Design & Drawing Tracking", 
    desc: "Drawing register, revisions, GFC authorization, RFIs & Enterprise DMS", 
    icon: Compass, 
    defaultRole: "VIEWER" 
  },
  { 
    code: "CHANDAK_MEET", 
    name: "Chandak Meet", 
    desc: "Meeting cadences, live session running, published MOM & action items", 
    icon: Video, 
    defaultRole: "STANDARD" 
  },
  { 
    code: "ORG_BUDGET", 
    name: "Organization Budget", 
    desc: "Project budgets, towers, cost heads, workings, approvals & actuals", 
    icon: Landmark, 
    defaultRole: "VIEWER" 
  },
  {
    code: "AUDIT_LENS",
    name: "Chandak Audit Lens",
    desc: "Internal audit plans, fieldwork testing, evidence vault, CAPA & compliance",
    icon: ShieldCheck,
    defaultRole: "STANDARD"
  },
  {
    code: "LIAISON",
    name: "Liaison Tracker",
    desc: "Approvals with authorities: cases, stages, tasks, follow-ups and audit log",
    icon: Landmark,
    defaultRole: "STANDARD"
  }
];

const WIZARD_STEPS = [
  { id: 1, title: "Identity", desc: "Basic details" },
  { id: 2, title: "Platform Role", desc: "Governance level" },
  { id: 3, title: "Modules & Scope", desc: "Module roles" },
  { id: 4, title: "Dashboards", desc: "Executive reports" },
  { id: 5, title: "Default Landing", desc: "Primary view" },
  { id: 6, title: "Review & Send", desc: "Confirmation" }
];

export function UserInviteWizardModal({
  isOpen,
  onClose,
  onSuccess,
  departments,
  designations,
  managers,
  roles,
  moduleRoles,
  designProjects = [],
  designTowers = [],
  auditProjects = [],
  isCallerSuperAdmin,
  initialUser = null,
}: UserInviteWizardModalProps) {
  const [designProjectIds, setDesignProjectIds] = useState<string[]>([]);
  const [designSubProjectIds, setDesignSubProjectIds] = useState<string[]>([]);
  const [designDepartmentId, setDesignDepartmentId] = useState<string>("");
  const [designDepartments, setDesignDepartments] = useState<DesignDepartmentMasterRow[]>([]);
  const [auditDepartmentIds, setAuditDepartmentIds] = useState<string[]>([]);
  const [auditProjectIds, setAuditProjectIds] = useState<string[]>([]);
  const [liaisonProjectIds, setLiaisonProjectIds] = useState<string[]>([]);
  // Wizard State
  const [step, setStep] = useState<number>(1);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 1: Identity
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [designationId, setDesignationId] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    if (initialUser) {
      setFullName(initialUser.fullName || "");
      setEmail(initialUser.email || "");
      setDepartmentId(initialUser.departmentId || "");
      setDesignationId(initialUser.designationId || "");
      setManagerId(initialUser.managerId || "");
      setStep(1);
      setErrorMsg(null);
      setMsLookupDoneFor(initialUser.email ? initialUser.email.trim().toLowerCase() : "");
    }
    fetchDesignDepartmentsAction().then((res) => {
      if (res.success && res.departments) {
        setDesignDepartments(res.departments);
      }
    });
  }, [isOpen, initialUser]);

  useEffect(() => {
    if (!departmentId || designDepartments.length === 0 || designDepartmentId) return;
    const core = departments.find((d) => d.id === departmentId);
    if (!core) return;
    const targetName = core.name.trim().toUpperCase();
    const matched = designDepartments.find(
      (dd) => dd.name.trim().toUpperCase() === targetName || dd.code.trim().toUpperCase() === targetName
    );
    if (matched) setDesignDepartmentId(matched.id);
  }, [departmentId, departments, designDepartments, designDepartmentId]);
  const [managerId, setManagerId] = useState("");
  const [msLookupLoading, setMsLookupLoading] = useState(false);
  const [msLookupDoneFor, setMsLookupDoneFor] = useState("");
  const [msPreview, setMsPreview] = useState<MicrosoftGraphProfile | null>(null);
  const [msPhotoPreview, setMsPhotoPreview] = useState<string | null>(null);
  const [msLookupNote, setMsLookupNote] = useState<string | null>(null);

  const handleLookupMicrosoft = async (force = false) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
      if (force) setErrorMsg("Enter a valid corporate email address first.");
      return;
    }
    if (!force && msLookupDoneFor === cleanEmail) return;

    setMsLookupLoading(true);
    setMsLookupNote(null);
    if (force) setErrorMsg(null);
    try {
      const res = await lookupMicrosoftUserPreviewAction(cleanEmail);
      setMsLookupDoneFor(cleanEmail);
      if (!res.success) {
        setMsPreview(null);
        setMsPhotoPreview(null);
        if (force || !res.permissionDenied) {
          setMsLookupNote(res.error || "Could not query Microsoft Entra ID.");
        }
        return;
      }
      if (!res.found || !res.profile) {
        setMsPreview(null);
        setMsPhotoPreview(null);
        setMsLookupNote(
          res.error || "Not yet in SAML/SCIM directory — enter details manually. SAML SSO will auto-sync on first login."
        );
        return;
      }
      setMsPreview(res.profile);
      setMsPhotoPreview(res.photoDataUrl || null);
      if (res.profile.displayName && !fullName.trim()) setFullName(res.profile.displayName);
      if (res.matchedDepartmentId && !departmentId) setDepartmentId(res.matchedDepartmentId);
      if (res.matchedDesignationId && !designationId) setDesignationId(res.matchedDesignationId);
      if (res.matchedManagerId && !managerId) setManagerId(res.matchedManagerId);
    } catch {
      if (force) setMsLookupNote("Microsoft directory lookup failed.");
    } finally {
      setMsLookupLoading(false);
    }
  };

  // Step 2: Platform Role
  const [platformRole, setPlatformRole] = useState<"STANDARD" | "USER_ADMIN" | "SUPER_ADMIN">("STANDARD");

  // Step 3: Modules & Scope
  // Map of module_code -> { enabled: boolean, role_code: string, scopeType: 'all' }
  const [moduleConfigs, setModuleConfigs] = useState<Record<string, { enabled: boolean; role_code: string; scopeType: string }>>({
    TASK_WORKFLOW: { enabled: false, role_code: "STANDARD", scopeType: "all" },
    AMC: { enabled: false, role_code: "STANDARD", scopeType: "all" },
    VEHICLE_DESK: { enabled: false, role_code: "STANDARD", scopeType: "all" },
    DESIGN_TRACKING: { enabled: false, role_code: "VIEWER", scopeType: "all" },
    CHANDAK_MEET: { enabled: false, role_code: "STANDARD", scopeType: "all" },
    ORG_BUDGET: { enabled: false, role_code: "VIEWER", scopeType: "all" },
    AUDIT_LENS: { enabled: false, role_code: "STANDARD", scopeType: "all" },
    LIAISON: { enabled: false, role_code: "STANDARD", scopeType: "all" }
  });

  // Step 4: Dashboards
  // Map of dashboard_key -> { enabled: boolean, role_code: 'VIEWER' | 'EDITOR' }
  const [dashboardConfigs, setDashboardConfigs] = useState<Record<string, { enabled: boolean; role_code: "VIEWER" | "EDITOR" }>>({
    it: { enabled: false, role_code: "VIEWER" },
    mkt: { enabled: false, role_code: "VIEWER" },
    adm: { enabled: false, role_code: "VIEWER" },
    engg: { enabled: false, role_code: "VIEWER" },
    sfdc: { enabled: false, role_code: "VIEWER" },
    cws: { enabled: false, role_code: "VIEWER" }
  });

  // Step 5: Default Landing
  const [defaultModule, setDefaultModule] = useState<string>("TASK_WORKFLOW");

  // Filter designations by selected department
  const filteredDesignations = useMemo(() => {
    if (!departmentId) return designations;
    return designations.filter(d => d.department_id === departmentId);
  }, [designations, departmentId]);

  // Available module roles per module code
  const getRolesForModule = (modCode: string) => {
    const list = moduleRoles.filter(r => r.module_code === modCode);
    return [...list].sort((a, b) => {
      if (a.role_code === "STANDARD") return -1;
      if (b.role_code === "STANDARD") return 1;
      return a.name.localeCompare(b.name);
    });
  };

  // Enabled modules list for Step 5 & 6
  const enabledModules = useMemo(() => {
    return MODULE_DEFINITIONS.filter(m => moduleConfigs[m.code]?.enabled);
  }, [moduleConfigs]);

  const enabledDashboards = useMemo(() => {
    return DASHBOARDS.filter(d => dashboardConfigs[d.key]?.enabled);
  }, [dashboardConfigs]);

  // Validation before advancing
  const canAdvance = (): boolean => {
    setErrorMsg(null);
    if (step === 1) {
      if (!email.trim() || !email.includes("@")) {
        setErrorMsg("Please provide a valid corporate email address.");
        return false;
      }
      if (!isAllowedCorporateEmail(email)) {
        setErrorMsg(CORPORATE_DOMAIN_ERROR);
        return false;
      }
      if (!departmentId) {
        setErrorMsg("Please select a department when creating the user.");
        return false;
      }
      return true;
    }
    if (step === 3) {
      if (enabledModules.length === 0 && enabledDashboards.length === 0 && platformRole !== "SUPER_ADMIN") {
        setErrorMsg("Please select at least one module for the user.");
        return false;
      }
      if (moduleConfigs["DESIGN_TRACKING"]?.enabled && designDepartments.length > 0 && !designDepartmentId) {
        setErrorMsg("Select a Design & Tracking department for this user.");
        return false;
      }
      const liaisonCfg = moduleConfigs["LIAISON"];
      if (liaisonCfg?.enabled && liaisonCfg.scopeType === "projects" && liaisonProjectIds.length === 0) {
        setErrorMsg("Select at least one project for Liaison Tracker scope.");
        return false;
      }
      const auditCfg = moduleConfigs["AUDIT_LENS"];
      if (auditCfg?.enabled && auditCfg.scopeType !== "all") {
        if ((auditCfg.scopeType === "departments" || auditCfg.scopeType === "departments_projects") && auditDepartmentIds.length === 0) {
          setErrorMsg("Select at least one department for Chandak Audit Lens scope.");
          return false;
        }
        if ((auditCfg.scopeType === "projects" || auditCfg.scopeType === "departments_projects") && auditProjectIds.length === 0) {
          setErrorMsg("Select at least one project for Chandak Audit Lens scope.");
          return false;
        }
      }
      return true;
    }
    return true;
  };

  const handleNext = async () => {
    if (step === 1) {
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail && cleanEmail.includes("@") && cleanEmail.includes(".") && msLookupDoneFor !== cleanEmail) {
        await handleLookupMicrosoft(false);
      }
    }
    if (canAdvance()) {
      setStep(prev => Math.min(prev + 1, 6));
    }
  };

  const handlePrev = () => {
    setErrorMsg(null);
    setStep(prev => Math.max(prev - 1, 1));
  };

  // Submit Handler
  const handleSubmit = async () => {
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      // Find roleId for platformRole
      let resolvedRoleId: string | null = null;
      if (platformRole === "SUPER_ADMIN") {
        const sa = roles.find(r => ["SUPER_ADMIN", "ROLE_ADMIN", "ADMIN"].includes(r.code?.toUpperCase()));
        resolvedRoleId = sa?.id || null;
      } else if (platformRole === "USER_ADMIN") {
        const ua = roles.find(r => ["USER_ADMIN", "ADMIN"].includes(r.code?.toUpperCase()));
        resolvedRoleId = ua?.id || null;
      } else {
        const std = roles.find(r => ["STANDARD", "ROLE_AGENT", "MEMBER"].includes(r.code?.toUpperCase()));
        resolvedRoleId = std?.id || null;
      }

      // Format moduleAccess
      const moduleAccessToSave = Object.entries(moduleConfigs)
        .filter(([_, cfg]) => cfg.enabled)
        .map(([modCode, cfg]) => ({
          module_code: modCode,
          role_code: cfg.role_code,
          scope:
            modCode === "DESIGN_TRACKING"
              ? cfg.scopeType === "projects"
                ? {
                    type: "projects",
                    project_ids: designProjectIds,
                    sub_project_ids: designSubProjectIds,
                    ...(designDepartmentId ? { design_department_id: designDepartmentId } : {}),
                  }
                : {
                    type: cfg.scopeType || "all",
                    ...(designDepartmentId ? { design_department_id: designDepartmentId } : {}),
                  }
              : modCode === "LIAISON" && cfg.scopeType === "projects"
              ? { type: "projects", project_ids: liaisonProjectIds }
              : modCode === "AUDIT_LENS" && cfg.scopeType !== "all"
              ? {
                  type: cfg.scopeType,
                  ...(cfg.scopeType === "departments" || cfg.scopeType === "departments_projects"
                    ? { department_ids: auditDepartmentIds }
                    : {}),
                  ...(cfg.scopeType === "projects" || cfg.scopeType === "departments_projects"
                    ? { project_ids: auditProjectIds }
                    : {})
                }
              : { type: cfg.scopeType || "all" }
        }));

      // Format dashboardAccess
      const dashboardAccessToSave = Object.entries(dashboardConfigs)
        .filter(([_, cfg]) => cfg.enabled)
        .map(([dKey, cfg]) => ({
          dashboard_key: dKey,
          role_code: cfg.role_code,
          company_ids: []
        }));

      const activeModuleCodes = moduleAccessToSave.map(m => m.module_code);
      if (dashboardAccessToSave.length > 0) {
        activeModuleCodes.push("DASHBOARDS");
      }

      const payload: InviteUserPayload = {
        email: email.trim().toLowerCase(),
        fullName: fullName.trim(),
        roleId: resolvedRoleId,
        departmentId: departmentId || null,
        designationId: designationId || null,
        managerId: managerId || null,
        moduleCodes: activeModuleCodes,
        defaultModuleCode: defaultModule,
        dashboardKeys: dashboardAccessToSave.map(d => d.dashboard_key),
        moduleAccess: moduleAccessToSave,
        dashboardAccess: dashboardAccessToSave
      };

      const result = await inviteUserAction(payload);
      if (result.success) {
        onSuccess({
          message: result.message,
          syncedFromMicrosoft: result.syncedFromMicrosoft,
          msSyncWarning: result.msSyncWarning,
        });
        onClose();
      } else {
        setErrorMsg(result.error || "Failed to dispatch user invitation.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "An unexpected error occurred during invite.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-background/80 animate-in fade-in duration-150">
      <div className="relative w-full max-w-2xl bg-surface border border-border rounded-xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-surface-raised">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary font-bold text-xs">
                {step}
              </span>
              <h2 className="text-base font-semibold text-foreground">
                Onboard Personnel &rarr; Step {step} of 6: {WIZARD_STEPS[step - 1].title}
              </h2>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {WIZARD_STEPS[step - 1].desc} &bull; Enterprise Module-Wise RBAC
            </p>
          </div>
          <AppButton
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close invite wizard"
            onClick={onClose}
            className="p-1.5 min-h-9 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </AppButton>
        </div>

        {/* Step Indicator Progress Bar */}
        <div className="grid grid-cols-6 border-b border-border bg-surface text-[11px] font-medium">
          {WIZARD_STEPS.map((s) => {
            const isDone = s.id < step;
            const isCurrent = s.id === step;
            return (
              <div 
                key={s.id}
                className={`py-2 text-center border-r last:border-r-0 border-border transition-colors ${
                  isCurrent 
                    ? "bg-primary/10 text-primary font-semibold" 
                    : isDone 
                      ? "text-foreground" 
                      : "text-muted-foreground/60"
                }`}
              >
                <span className="hidden sm:inline">{s.id}. </span>{s.title}
              </div>
            );
          })}
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Body Container */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          
          {/* STEP 1: IDENTITY */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold mb-1 block text-foreground">
                    Corporate Email Address *
                  </label>
                  <div className="flex items-center gap-2">
                    <AppInput
                      type="email"
                      placeholder="user@chandakgroup.com"
                      value={email}
                      onChange={e => {
                        setEmail(e.target.value);
                        if (msPreview && e.target.value.trim().toLowerCase() !== msLookupDoneFor) {
                          setMsPreview(null);
                          setMsPhotoPreview(null);
                        }
                      }}
                      onBlur={() => void handleLookupMicrosoft(false)}
                      required
                    />
                    <AppButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleLookupMicrosoft(true)}
                      disabled={msLookupLoading || !email.includes("@")}
                      className="shrink-0 min-h-10"
                      title="Fetch Microsoft 365 profile"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 sm:mr-1.5 ${msLookupLoading ? "animate-spin" : ""}`} />
                      <span className="hidden sm:inline">{msLookupLoading ? "Fetching..." : "Fetch"}</span>
                    </AppButton>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold mb-1 block text-foreground">
                    Full Name <span className="font-normal text-muted-foreground">(auto-fetched from SAML / Microsoft)</span>
                  </label>
                  <AppInput
                    type="text"
                    placeholder="Optional — auto-fetched on invite"
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                  />
                </div>
              </div>

              {msLookupNote && (
                <div className="p-2.5 rounded-lg bg-sunken border border-border text-xs text-muted-foreground">
                  {msLookupNote}
                </div>
              )}

              {msPreview && (
                <div className="p-3 rounded-lg border border-success-border bg-success-soft/60 space-y-2 text-xs">
                  <div className="flex items-center gap-2.5">
                    {msPhotoPreview ? (
                      <img src={msPhotoPreview} alt={msPreview.displayName || "Microsoft"} className="h-9 w-9 rounded-full object-cover border border-border shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-success-text shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">
                        Directory Profile Matched (SAML / Microsoft 365)
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {[msPreview.displayName, msPreview.jobTitle, msPreview.department].filter(Boolean).join(" • ")}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-foreground pt-1 border-t border-success-border/40">
                    {msPreview.firstName && <div><span className="text-muted-foreground">First Name:</span> {msPreview.firstName}</div>}
                    {msPreview.lastName && <div><span className="text-muted-foreground">Last Name:</span> {msPreview.lastName}</div>}
                    {msPreview.companyName && <div><span className="text-muted-foreground">Company:</span> {msPreview.companyName}</div>}
                    {msPreview.officeLocation && <div><span className="text-muted-foreground">Office:</span> {msPreview.officeLocation}</div>}
                    {msPreview.employeeId && <div><span className="text-muted-foreground">Employee ID:</span> {msPreview.employeeId}</div>}
                    {msPreview.businessPhone && <div><span className="text-muted-foreground">Work Phone:</span> {msPreview.businessPhone}</div>}
                    {msPreview.mobilePhone && <div><span className="text-muted-foreground">Mobile:</span> {msPreview.mobilePhone}</div>}
                    {msPreview.manager?.displayName && (
                      <div><span className="text-muted-foreground">MS Manager:</span> {msPreview.manager.displayName}</div>
                    )}
                    {(msPreview.city || msPreview.state || msPreview.country) && (
                      <div className="sm:col-span-2">
                        <span className="text-muted-foreground">Location:</span>{" "}
                        {[msPreview.streetAddress, msPreview.city, msPreview.state, msPreview.postalCode, msPreview.country].filter(Boolean).join(", ")}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="text-xs font-semibold mb-1 block text-foreground">
                    Department <span className="text-danger-text">*</span>
                  </label>
                  <select
                    className="w-full text-xs bg-surface border border-border rounded-lg px-3 py-2 outline-none focus:border-primary"
                    value={departmentId}
                    onChange={e => {
                      setDepartmentId(e.target.value);
                      setDesignationId("");
                    }}
                  >
                    <option value="">Select Department</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold mb-1 block text-foreground">
                    Designation
                  </label>
                  <select
                    className="w-full text-xs bg-surface border border-border rounded-lg px-3 py-2 outline-none focus:border-primary"
                    value={designationId}
                    onChange={e => setDesignationId(e.target.value)}
                  >
                    <option value="">Select Designation</option>
                    {filteredDesignations.map(ds => (
                      <option key={ds.id} value={ds.id}>{ds.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold mb-1 block text-foreground">
                  Reporting Manager
                </label>
                <select
                  className="w-full text-xs bg-surface border border-border rounded-lg px-3 py-2 outline-none focus:border-primary"
                  value={managerId}
                  onChange={e => setManagerId(e.target.value)}
                  disabled={!isCallerSuperAdmin}
                >
                  <option value="">Select Reporting Manager (Optional)</option>
                  {managers.map(m => (
                    <option key={m.id} value={m.id}>{m.full_name} ({m.email})</option>
                  ))}
                </select>
                {!isCallerSuperAdmin && <p className="mt-1 text-[11px] text-muted">Only the Super Admin can set a manager.</p>}
              </div>
            </div>
          )}

          {/* STEP 2: PLATFORM ROLE */}
          {step === 2 && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                The platform role defines governance authority in <code className="text-xs">user_master</code>. Operational capabilities are configured separately in Step 3.
              </p>

              <div className="space-y-2.5">
                {/* STANDARD */}
                <label 
                  className={`p-3.5 rounded-lg border flex items-start gap-3 cursor-pointer transition-all ${
                    platformRole === "STANDARD"
                      ? "bg-primary/5 border-primary shadow-xs"
                      : "bg-surface border-border hover:border-border-active"
                  }`}
                >
                  <input
                    type="radio"
                    name="platformRole"
                    value="STANDARD"
                    checked={platformRole === "STANDARD"}
                    onChange={() => setPlatformRole("STANDARD")}
                    className="mt-1"
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">STANDARD — Standard Collaborator</span>
                      <AppBadge variant="info">Recommended</AppBadge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Standard enterprise member. Capabilities are strictly bounded by module roles assigned in Step 3.
                    </p>
                  </div>
                </label>

                {/* USER_ADMIN */}
                <label 
                  className={`p-3.5 rounded-lg border flex items-start gap-3 cursor-pointer transition-all ${
                    platformRole === "USER_ADMIN"
                      ? "bg-primary/5 border-primary shadow-xs"
                      : "bg-surface border-border hover:border-border-active"
                  }`}
                >
                  <input
                    type="radio"
                    name="platformRole"
                    value="USER_ADMIN"
                    checked={platformRole === "USER_ADMIN"}
                    onChange={() => setPlatformRole("USER_ADMIN")}
                    className="mt-1"
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">USER_ADMIN — User Administrator</span>
                      <AppBadge variant="warning">Administrative</AppBadge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Authorized to invite personnel, update directory profiles, and configure module entitlements.
                    </p>
                  </div>
                </label>

                {/* SUPER_ADMIN */}
                {isCallerSuperAdmin && (
                  <label 
                    className={`p-3.5 rounded-lg border flex items-start gap-3 cursor-pointer transition-all ${
                      platformRole === "SUPER_ADMIN"
                        ? "bg-primary/5 border-primary shadow-xs"
                        : "bg-surface border-border hover:border-border-active"
                    }`}
                  >
                    <input
                      type="radio"
                      name="platformRole"
                      value="SUPER_ADMIN"
                      checked={platformRole === "SUPER_ADMIN"}
                      onChange={() => setPlatformRole("SUPER_ADMIN")}
                      className="mt-1"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">SUPER_ADMIN — Platform Root Administrator</span>
                        <AppBadge variant="danger">Root Control</AppBadge>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Root platform owner with absolute, non-bypassable global override across all modules and dashboards.
                      </p>
                    </div>
                  </label>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: MODULES & SCOPE */}
          {step === 3 && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Assign module-wise roles and data boundaries. Unchecked modules will be completely hidden from the user.
              </p>

              <div className="space-y-2.5">
                {MODULE_DEFINITIONS.map(mod => {
                  const cfg = moduleConfigs[mod.code] || { enabled: false, role_code: mod.defaultRole, scopeType: "all" };
                  const Icon = mod.icon;
                  const rolesForMod = getRolesForModule(mod.code);

                  return (
                    <div 
                      key={mod.code}
                      className={`p-3 rounded-lg border transition-all ${
                        cfg.enabled ? "bg-surface border-border-active shadow-xs" : "bg-surface/40 border-border opacity-70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={cfg.enabled}
                            onChange={e => {
                              const checked = e.target.checked;
                              setModuleConfigs(prev => ({
                                ...prev,
                                [mod.code]: { ...cfg, enabled: checked }
                              }));
                            }}
                            className="rounded"
                          />
                          <div className="flex items-center gap-2">
                            <Icon className="h-4 w-4 text-primary shrink-0" />
                            <span className="text-xs font-semibold text-foreground">{mod.name}</span>
                          </div>
                        </label>

                        {cfg.enabled && (
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5">
                              <label className="text-[11px] text-muted-foreground font-medium">Role:</label>
                              <select
                                className="text-xs bg-surface border border-border rounded-md px-2 py-1 outline-none focus:border-primary font-medium"
                                value={cfg.role_code}
                                onChange={e => {
                                  const newRole = e.target.value;
                                  setModuleConfigs(prev => ({
                                    ...prev,
                                    [mod.code]: { ...cfg, role_code: newRole }
                                  }));
                                }}
                              >
                                {rolesForMod.map(r => (
                                  <option key={r.role_code} value={r.role_code}>
                                    {r.role_code === "STANDARD" ? `${r.name} (STANDARD)` : r.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <label className="text-[11px] text-muted-foreground font-medium">Scope:</label>
                              <select
                                className="text-xs bg-surface border border-border rounded-md px-2 py-1 outline-none focus:border-primary font-medium"
                                value={cfg.scopeType || "all"}
                                onChange={e => {
                                  const newScope = e.target.value;
                                  setModuleConfigs(prev => ({
                                    ...prev,
                                    [mod.code]: { ...cfg, scopeType: newScope }
                                  }));
                                }}
                              >
                                <option value="all">ALL (Unrestricted)</option>
                                {mod.code === "DESIGN_TRACKING" ? (
                                  <option value="projects">SPECIFIC (Projects &amp; Sub-projects)</option>
                                ) : mod.code === "LIAISON" ? (
                                  <option value="projects">SPECIFIC (Liaison projects)</option>
                                ) : mod.code === "AUDIT_LENS" ? (
                                  <>
                                    <option value="departments">SPECIFIC (Departments)</option>
                                    <option value="projects">SPECIFIC (Projects)</option>
                                    <option value="departments_projects">SPECIFIC (Departments &amp; Projects)</option>
                                  </>
                                ) : (
                                  <option value="departments">SPECIFIC (Department / Scoped)</option>
                                )}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      <p className="text-[11px] text-muted-foreground ml-6 mt-1">
                        {mod.desc}
                      </p>

                      {cfg.enabled && mod.code === "LIAISON" && cfg.scopeType === "projects" && (
                        <LiaisonProjectScope value={liaisonProjectIds} onChange={setLiaisonProjectIds} />
                      )}

                      {cfg.enabled && mod.code === "AUDIT_LENS" && cfg.scopeType !== "all" && (
                        <div className="ml-6 mt-2.5 p-2.5 rounded-lg border border-border bg-surface space-y-2 text-[11px]">
                          {(cfg.scopeType === "departments" || cfg.scopeType === "departments_projects") && (
                            <div className="space-y-1.5">
                              <div className="font-semibold text-foreground">Assign Departments</div>
                              <div className="flex flex-wrap gap-1.5">
                                {departments.map((d) => {
                                  const checked = auditDepartmentIds.includes(d.id);
                                  return (
                                    <label key={d.id} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border cursor-pointer ${checked ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border"}`}>
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          setAuditDepartmentIds((prev) =>
                                            checked ? prev.filter((x) => x !== d.id) : [...prev, d.id]
                                          );
                                        }}
                                      />
                                      <span>{d.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                          {(cfg.scopeType === "projects" || cfg.scopeType === "departments_projects") && (
                            <div className="space-y-1.5">
                              <div className="font-semibold text-foreground">Assign Projects</div>
                              <div className="flex flex-wrap gap-1.5">
                                {(auditProjects.length > 0 ? auditProjects : designProjects).map((p) => {
                                  const checked = auditProjectIds.includes(p.id);
                                  return (
                                    <label key={p.id} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border cursor-pointer ${checked ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border"}`}>
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          setAuditProjectIds((prev) =>
                                            checked ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                                          );
                                        }}
                                      />
                                      <span>{p.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {cfg.enabled && mod.code === "DESIGN_TRACKING" && (
                        <div className="ml-6 mt-2.5 p-2.5 rounded-lg border border-border bg-surface space-y-2 text-[11px]">
                          <div className="space-y-1">
                            <label className="font-semibold text-foreground block">
                              Design &amp; Tracking Department <span className="text-danger-text">*</span>
                            </label>
                            <select
                              aria-label="Design and Tracking department"
                              value={designDepartmentId}
                              onChange={(e) => setDesignDepartmentId(e.target.value)}
                              className="w-full text-xs bg-surface-elevated border border-border rounded-md px-2.5 py-1.5"
                            >
                              <option value="">Select Design department…</option>
                              {designDepartments.map((dd) => (
                                <option key={dd.id} value={dd.id}>
                                  {dd.name} ({dd.code})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      {cfg.enabled && mod.code === "DESIGN_TRACKING" && cfg.scopeType === "projects" && (
                        <div className="ml-6 mt-2.5 p-2.5 rounded-lg border border-border bg-surface space-y-2 text-[11px]">
                          <div className="font-semibold text-foreground">Assign Projects</div>
                          <div className="flex flex-wrap gap-1.5">
                            {designProjects.map((p) => {
                              const checked = designProjectIds.includes(p.id);
                              return (
                                <label key={p.id} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border cursor-pointer ${checked ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border"}`}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setDesignProjectIds((prev) =>
                                        checked ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                                      );
                                    }}
                                  />
                                  <span>{p.name}</span>
                                </label>
                              );
                            })}
                          </div>
                          {designProjectIds.length > 0 && (
                            <>
                              <div className="font-semibold text-foreground pt-1">Assign Sub-projects (leave empty for all in selected projects)</div>
                              <div className="flex flex-wrap gap-1.5">
                                {designTowers
                                  .filter((t) => designProjectIds.includes(t.project_id))
                                  .map((t) => {
                                    const checked = designSubProjectIds.includes(t.id);
                                    return (
                                      <label key={t.id} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border cursor-pointer ${checked ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border"}`}>
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => {
                                            setDesignSubProjectIds((prev) =>
                                              checked ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                                            );
                                          }}
                                        />
                                        <span>{t.tower_name}</span>
                                      </label>
                                    );
                                  })}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 4: DASHBOARDS */}
          {step === 4 && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Grant granular access to Executive IN4 Financial & Operational Dashboards.
              </p>

              <div className="space-y-2.5">
                {DASHBOARDS.map(d => {
                  const cfg = dashboardConfigs[d.key] || { enabled: false, role_code: "VIEWER" };
                  return (
                    <div 
                      key={d.key}
                      className={`p-3 rounded-lg border transition-all ${
                        cfg.enabled ? "bg-surface border-border-active shadow-xs" : "bg-surface/40 border-border opacity-70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={cfg.enabled}
                            onChange={e => {
                              const checked = e.target.checked;
                              setDashboardConfigs(prev => ({
                                ...prev,
                                [d.key]: { ...cfg, enabled: checked }
                              }));
                            }}
                            className="rounded"
                          />
                          <div>
                            <span className="text-xs font-semibold text-foreground">{d.name}</span>
                            <span className="text-[11px] text-muted-foreground ml-1.5 font-mono">({d.key})</span>
                          </div>
                        </label>

                        {cfg.enabled && (
                          <div className="flex items-center gap-2">
                            <label className="text-[11px] text-muted-foreground">Level:</label>
                            <select
                              className="text-xs bg-surface border border-border rounded-md px-2 py-1 outline-none focus:border-primary font-medium"
                              value={cfg.role_code}
                              onChange={e => {
                                const newRole = e.target.value as "VIEWER" | "EDITOR";
                                setDashboardConfigs(prev => ({
                                  ...prev,
                                  [d.key]: { ...cfg, role_code: newRole }
                                }));
                              }}
                            >
                              <option value="VIEWER">VIEWER (Read-only KPI + drilldown)</option>
                              <option value="EDITOR">EDITOR (Export, AI Chat, Config)</option>
                            </select>
                          </div>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground ml-6 mt-0.5">
                        {d.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 5: DEFAULT LANDING */}
          {step === 5 && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Select which operational module opens automatically when this user logs into Chandak Workspace.
              </p>

              <div className="space-y-2">
                {enabledModules.map(mod => {
                  const Icon = mod.icon;
                  const isSelected = defaultModule === mod.code;
                  return (
                    <label 
                      key={mod.code}
                      className={`p-3 rounded-lg border flex items-center justify-between cursor-pointer transition-all ${
                        isSelected 
                          ? "bg-primary/5 border-primary shadow-xs" 
                          : "bg-surface border-border hover:border-border-active"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="defaultModule"
                          value={mod.code}
                          checked={isSelected}
                          onChange={() => setDefaultModule(mod.code)}
                        />
                        <Icon className="h-4 w-4 text-primary" />
                        <span className="text-xs font-semibold text-foreground">{mod.name}</span>
                      </div>
                      {isSelected && <AppBadge variant="info">Default Landing</AppBadge>}
                    </label>
                  );
                })}

                {enabledDashboards.length > 0 && (
                  <label 
                    className={`p-3 rounded-lg border flex items-center justify-between cursor-pointer transition-all ${
                      defaultModule === "DASHBOARDS" 
                        ? "bg-primary/5 border-primary shadow-xs" 
                        : "bg-surface border-border hover:border-border-active"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="defaultModule"
                        value="DASHBOARDS"
                        checked={defaultModule === "DASHBOARDS"}
                        onChange={() => setDefaultModule("DASHBOARDS")}
                      />
                      <LineChart className="h-4 w-4 text-primary" />
                      <span className="text-xs font-semibold text-foreground">Executive Dashboards</span>
                    </div>
                    {defaultModule === "DASHBOARDS" && <AppBadge variant="info">Default Landing</AppBadge>}
                  </label>
                )}
              </div>
            </div>
          )}

          {/* STEP 6: REVIEW & SEND */}
          {step === 6 && (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-lg border border-border bg-surface-raised space-y-2">
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <div>
                    <h4 className="font-semibold text-sm text-foreground">{fullName || msPreview?.displayName || email}</h4>
                    <p className="text-xs text-muted-foreground">{email}</p>
                  </div>
                  <AppBadge variant={platformRole === "SUPER_ADMIN" ? "danger" : platformRole === "USER_ADMIN" ? "warning" : "info"}>
                    {platformRole}
                  </AppBadge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
                  <div>
                    <span className="font-medium text-foreground">Department: </span>
                    {departments.find(d => d.id === departmentId)?.name || "Not Assigned"}
                  </div>
                  <div>
                    <span className="font-medium text-foreground">Designation: </span>
                    {designations.find(d => d.id === designationId)?.name || "Not Assigned"}
                  </div>
                  <div>
                    <span className="font-medium text-foreground">Manager: </span>
                    {managers.find(m => m.id === managerId)?.full_name || "None"}
                  </div>
                  <div>
                    <span className="font-medium text-foreground">Default Landing: </span>
                    {MODULE_DEFINITIONS.find(m => m.code === defaultModule)?.name || defaultModule}
                  </div>
                </div>
              </div>

              <div>
                <h5 className="font-semibold text-xs text-foreground mb-1.5">Provisioned Operational Modules:</h5>
                <div className="space-y-1.5">
                  {enabledModules.map(mod => {
                    const cfg = moduleConfigs[mod.code];
                    const roleName = getRolesForModule(mod.code).find(r => r.role_code === cfg.role_code)?.name || cfg.role_code;
                    return (
                      <div key={mod.code} className="p-2.5 rounded-md border border-border bg-surface flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">{mod.name}</span>
                          <span className="text-[11px] text-muted-foreground uppercase font-mono">[{cfg.scopeType || "all"}]</span>
                        </div>
                        <AppBadge variant={cfg.role_code === "STANDARD" ? "success" : "neutral"}>
                          {cfg.role_code === "STANDARD" ? `${roleName} (STANDARD)` : roleName}
                        </AppBadge>
                      </div>
                    );
                  })}
                  {enabledModules.length === 0 && (
                    <p className="text-muted-foreground text-xs italic">No operational modules enabled.</p>
                  )}
                </div>
              </div>

              {enabledDashboards.length > 0 && (
                <div>
                  <h5 className="font-semibold text-xs text-foreground mb-1.5">Granted Executive Dashboards:</h5>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {enabledDashboards.map(d => {
                      const cfg = dashboardConfigs[d.key];
                      return (
                        <div key={d.key} className="p-2 rounded-md border border-border bg-surface flex items-center justify-between text-xs">
                          <span className="font-medium text-foreground">{d.name}</span>
                          <span className="text-[11px] text-muted-foreground font-mono">{cfg.role_code}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer Navigation */}
        <div className="px-5 py-3 border-t border-border bg-surface-raised flex items-center justify-between">
          <AppButton
            variant="outline"
            size="sm"
            onClick={step === 1 ? onClose : handlePrev}
            disabled={isSubmitting}
          >
            {step === 1 ? "Cancel" : <><ChevronLeft className="h-4 w-4 mr-1" /> Back</>}
          </AppButton>

          {step < 6 ? (
            <AppButton
              variant="primary"
              size="sm"
              disabled={msLookupLoading}
              onClick={() => { void handleNext(); }}
            >
              {msLookupLoading && step === 1 ? "Fetching M365..." : <>Continue <ChevronRight className="h-4 w-4 ml-1" /></>}
            </AppButton>
          ) : (
            <AppButton
              variant="primary"
              size="sm"
              onClick={handleSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Dispatching Invitation..." : "Confirm & Send Invitation"}
            </AppButton>
          )}
        </div>

      </div>
    </div>
  );
}
