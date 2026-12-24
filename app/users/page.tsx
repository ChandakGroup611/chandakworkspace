"use client";

// Live Production deployment check
import React, { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { AppCard, AppCardHeader, AppCardTitle, AppCardContent } from "@/components/ui/AppCard";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import {
  AppTableContainer,
  AppTable,
  AppTableHeader,
  AppTableBody,
  AppTableRow,
  AppTableHead,
  AppTableCell
} from "@/components/ui/AppTable";
import { useTheme } from "@/components/theme/ThemeProvider";
import { createClient } from "@/utils/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { usePresence } from "@/hooks/use-presence";
import {
  saveUserAction,
  fetchUsersDashboardData,
  deleteUserAction,
  bulkDeleteUsersAction,
  bulkDeactivateUsersAction,
  inviteUserAction,
  fetchUserModulesAction,
  fetchUserDashboardsAction,
} from "@/lib/actions/users";
import { getMicrosoftSyncModeAction, syncAllUsersFromMicrosoftAction } from "@/lib/actions/microsoft-identity";
import { isAllowedCorporateEmail } from "@/lib/auth/domain-validation";
import { DASHBOARDS } from "@/lib/dashboards/registry";
import { assignUserModules } from "@/lib/actions/module-switcher";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { UserInviteWizardModal } from "@/components/users/UserInviteWizardModal";
import { UserModuleAccessModal } from "@/components/users/UserModuleAccessModal";
import { formatTenantDate } from "@/lib/utils/date-utils";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { useConfirmDialog } from "@/components/ui/useConfirmDialog";
import {
  Users,
  UserPlus,
  Search,
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  X,
  Lock,
  Mail,
  UserCheck,
  Trash2,
  Edit3,
  Clock,
  Camera,
  Check,
  Layers,
  Star,
  Car,
  FolderKanban,
  Save,
  Briefcase,
  Shield,
  History,
  Eye,
  Image,
  MonitorSmartphone,
  ChevronDown,
  Key,
  AlertCircle,
  EyeOff,
  Compass,
  LineChart,
  Video,
  Landmark,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal
} from "lucide-react";

// Initial premium fallback/mock user datasets to guarantee absolute rich presentation
const OPERATIONAL_MODULES = [
  {
    code: "TASK_WORKFLOW",
    name: "Workspace & Tasks",
    desc: "Task tracker, sprints, ticketing/helpdesk, requirements & AMC lifecycle.",
    icon: FolderKanban,
    color: "text-info-text bg-info-soft border-info-border"
  },
  {
    code: "VEHICLE_DESK",
    name: "Vehicle Management Desk",
    desc: "Fleet master, vehicle allocation, trip sheets, driver roster, maintenance & spare parts.",
    icon: Car,
    color: "text-success-text bg-success-soft border-success-border"
  },
  {
    code: "DESIGN_TRACKING",
    name: "Design & Drawing Tracking",
    desc: "Architectural & structural drawing registers, consultant reviews, revisions & site GFC.",
    icon: Compass,
    color: "text-accent-soft-text bg-accent-soft border-border"
  },
  {
    code: "DASHBOARDS",
    name: "Executive Dashboards",
    desc: "Department budget & expense dashboards on live IN4 data (IT, Marketing, etc.).",
    icon: LineChart,
    color: "text-warning-text bg-warning-soft border-warning-border"
  },
  {
    code: "CHANDAK_MEET",
    name: "Chandak Meet",
    desc: "Meetings, agendas, points with automated carry-forward, decisions & action items.",
    icon: Video,
    color: "text-accent-soft-text bg-accent-soft border-border-active"
  },
  {
    code: "ORG_BUDGET",
    name: "Organization Budget",
    desc: "Project budgets, towers, cost heads, workings, approvals, actuals and financial reports.",
    icon: Landmark,
    color: "text-success-text bg-success-soft border-success-border"
  },
  {
    code: "AUDIT_LENS",
    name: "Chandak Audit Lens",
    desc: "Enterprise internal audit, RBI/RERA compliance, fieldwork testing, CAPA governance & AI assurance.",
    icon: ShieldCheck,
    color: "text-accent-soft-text bg-accent-soft border-border-active"
  }
];

interface AppUserItem {
  id: string;
  full_name: string;
  user_code: string;
  email: string;
  department_id?: string;
  designation_id?: string;
  role_id?: string;
  reporting_level?: string;
  manager_id?: string;
  level2_manager_id?: string;
  level3_manager_id?: string;
  profile_photo?: string;
  first_name?: string | null;
  last_name?: string | null;
  job_title?: string | null;
  department_name?: string | null;
  company_name?: string | null;
  office_location?: string | null;
  mobile_phone?: string | null;
  business_phone?: string | null;
  employee_id?: string | null;
  user_principal_name?: string | null;
  microsoft_id?: string | null;
  ms_account_enabled?: boolean | null;
  ms_profile_synced_at?: string | null;
  assigned_module_codes?: string[];
  assigned_module_count?: number;
  created_at?: string | null;
  updated_at?: string | null;
  last_login_at?: string | null;
  last_logout_at?: string | null;
  is_active: boolean;
  is_workspace_user?: boolean;
  invited_at?: string | null;
  invited_by?: string | null;
  departmentObj?: { id: string; code: string; name: string };
  designationObj?: { id: string; code: string; name: string };
  roleObj?: { id: string; code: string; name: string };
  managerObj?: { id: string; full_name: string; user_code: string };
  assigned_assets?: string[];
}

interface AuditLogItem {
  id: string;
  operation: string;
  performed_by: string;
  payload?: any;
  created_at: string;
}

import { PRESET_AVATARS, getInitialsAvatarUrl } from "@/lib/utils/preset-avatars";

export default function UserMasterPage() {
  const router = useRouter();
  const supabase = createClient();
  const { isLight: isLightMode } = useTheme();
  const { hasPermission, loading: permsLoading } = usePermissions();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    document.title = "People · Chandak Workspace";
    getMicrosoftSyncModeAction().then((m) => setSamlOnlySync(Boolean(m?.samlOnly))).catch(() => {});
  }, []);

  // Data mapping lists
  const [users, setUsers] = useState<AppUserItem[]>([]);
  const [selectedUser, setSelectedUser] = useState<AppUserItem | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<AppUserItem | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [askConfirm, confirmDialog] = useConfirmDialog();

  // Helper to determine if current logged in user has administrative privileges
  const [serverIsSuperAdmin, setServerIsSuperAdmin] = useState<boolean | null>(null);
  const [serverUserRights, setServerUserRights] = useState<{ canCreate?: boolean; canUpdate?: boolean; canDelete?: boolean; canView?: boolean } | null>(null);
  const isSuperAdmin = serverIsSuperAdmin ?? hasPermission("SUPER_ADMIN");
  // Buttons follow the User master permissions set in IAM (server checks the same rules)
  const canCreateUsers = isSuperAdmin || (serverUserRights?.canCreate ?? (hasPermission("USERS_CREATE") || hasPermission("USERS_MANAGE")));
  const canUpdateUsers = isSuperAdmin || (serverUserRights?.canUpdate ?? (hasPermission("USERS_UPDATE") || hasPermission("USERS_MANAGE")));
  const canDeleteUsers = isSuperAdmin || (serverUserRights?.canDelete ?? (hasPermission("USERS_DELETE") || hasPermission("USERS_MANAGE")));

  // Lookup selections
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [availableAssets, setAvailableAssets] = useState<any[]>([]);

  // Filtering & sorting strings
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [userTypeFilter, setUserTypeFilter] = useState<"WORKSPACE" | "DIRECTORY" | "ALL">("WORKSPACE");
  const [departmentFilter, setDepartmentFilter] = useState<string>("ALL");
  const [domainFilter, setDomainFilter] = useState<"ALL" | "CHANDAK" | "NON_CHANDAK">("ALL");
  const [syncFilter, setSyncFilter] = useState<"ALL" | "SYNCED" | "NEEDS_MODULES" | "PENDING_SYNC">("ALL");
  const [sortBy, setSortBy] = useState<"SYNCED_DESC" | "CREATED_DESC" | "NAME_ASC">("SYNCED_DESC");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [bulkWorking, setBulkWorking] = useState(false);

  // Smart delete/deactivate states
  const [deleteInspectUser, setDeleteInspectUser] = useState<AppUserItem | null>(null);
  const [deleteWarningData, setDeleteWarningData] = useState<{
    loading: boolean;
    tickets: number;
    tasks: number;
    requirements: number;
    hasReferences: boolean;
  } | null>(null);

  // Notifications
  const [successAlert, setSuccessAlert] = useState<string | null>(null);
  const [errorAlert, setErrorAlert] = useState<string | null>(null);

  // Module Roles from DB
  const [moduleRoles, setModuleRoles] = useState<any[]>([]);
  const [designProjects, setDesignProjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [designTowers, setDesignTowers] = useState<Array<{ id: string; project_id: string; tower_name: string }>>([]);
  const [auditProjects, setAuditProjects] = useState<Array<{ id: string; code: string; name: string }>>([]);

  // Invite Modal States
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteInitialUser, setInviteInitialUser] = useState<{
    fullName?: string;
    email?: string;
    departmentId?: string;
    designationId?: string;
    managerId?: string;
  } | null>(null);
  const [inviteFullName, setInviteFullName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<string>("");
  const [inviteDepartment, setInviteDepartment] = useState<string>("");
  const [inviteDesignation, setInviteDesignation] = useState<string>("");
  const [inviteSelectedModules, setInviteSelectedModules] = useState<string[]>([]);
  const [inviteDefaultModule, setInviteDefaultModule] = useState<string>("");
  const [inviteSelectedDashboards, setInviteSelectedDashboards] = useState<string[]>([]);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [syncingMicrosoftUsers, setSyncingMicrosoftUsers] = useState(false);
  const [samlOnlySync, setSamlOnlySync] = useState(false);

  const handleBulkSyncFromMicrosoft = async () => {
    setSyncingMicrosoftUsers(true);
    try {
      const res = await syncAllUsersFromMicrosoftAction();
      if (!res.success) {
        triggerToast(res.error || "Could not sync users from Microsoft 365.", true);
        return;
      }
      triggerToast(`Synced ${res.synced ?? 0} of ${res.total ?? 0} active user profile(s) from Microsoft 365.`);
      await fetchUsersDirectory();
    } catch (err: any) {
      triggerToast(err?.message || "Microsoft bulk sync failed.", true);
    } finally {
      setSyncingMicrosoftUsers(false);
    }
  };

  const handleSendInvite = async () => {
    if (!inviteEmail || !inviteEmail.includes("@")) {
      triggerToast("A valid email address is required.", true);
      return;
    }
    if (inviteSelectedModules.length === 0) {
      triggerToast("At least one operational module must be selected.", true);
      return;
    }
    setInviteLoading(true);
    const res = await inviteUserAction({
      email: inviteEmail,
      fullName: inviteFullName,
      roleId: inviteRole || null,
      departmentId: inviteDepartment || null,
      designationId: inviteDesignation || null,
      moduleCodes: inviteSelectedModules,
      defaultModuleCode: inviteDefaultModule,
      dashboardKeys: inviteSelectedDashboards
    });
    if (res.success) {
      triggerToast(res.message || "Invitation sent successfully.");
      setInviteModalOpen(false);
      setInviteFullName("");
      setInviteEmail("");
      setInviteRole("");
      setInviteDepartment("");
      setInviteDesignation("");
      setInviteSelectedModules([]);
      setInviteDefaultModule("");
      fetchUsersDirectory();
    } else {
      triggerToast(res.error || "Failed to send invitation.", true);
    }
    setInviteLoading(false);
  };

  // Module Assign Modal States
  const [moduleModalOpen, setModuleModalOpen] = useState(false);
  const [moduleModalUser, setModuleModalUser] = useState<AppUserItem | null>(null);
  const [modalSelectedCodes, setModalSelectedCodes] = useState<string[]>([]);
  const [modalDefaultCode, setModalDefaultCode] = useState<string>("");
  const [modalSelectedDashboards, setModalSelectedDashboards] = useState<string[]>([]);
  const [moduleModalLoading, setModuleModalLoading] = useState(false);
  const [moduleModalSaving, setModuleModalSaving] = useState(false);

  const handleOpenModuleModal = async (user: AppUserItem) => {
    setModuleModalUser(user);
    setModuleModalOpen(true);
    setModuleModalLoading(true);
    try {
      const [userMods, userDashboards]: [any[], any[]] = await Promise.all([
        fetchUserModulesAction(user.id) as any,
        fetchUserDashboardsAction(user.id) as any
      ]);
      setModalSelectedDashboards(userDashboards && userDashboards.length > 0 ? userDashboards : []);
      if (userMods && userMods.length > 0) {
        const codes = userMods.map((m: any) => {
          const mod = Array.isArray(m.module) ? m.module[0] : m.module;
          return mod?.code;
        }).filter(Boolean);
        setModalSelectedCodes(codes);
        const def = userMods.find((m: any) => m.is_default);
        const defObj = def ? (Array.isArray(def.module) ? def.module[0] : def.module) : null;
        setModalDefaultCode(defObj?.code || codes[0] || "");
      } else {
        setModalSelectedCodes([]);
        setModalDefaultCode("");
      }
    } catch (e) {
      console.error("[handleOpenModuleModal] Error:", e);
      setModalSelectedCodes([]);
      setModalDefaultCode("");
    } finally {
      setModuleModalLoading(false);
    }
  };

  const handleSaveModules = async () => {
    if (!moduleModalUser) return;
    setModuleModalSaving(true);
    try {
      const res = await assignUserModules(moduleModalUser.id, modalSelectedCodes, modalDefaultCode, modalSelectedDashboards);
      if (res.success) {
        triggerToast(`Operational modules updated for ${moduleModalUser.full_name}`);
        setModuleModalOpen(false);
      } else {
        triggerToast(res.error || "Failed to assign modules", true);
      }
    } catch (err: any) {
      triggerToast(err.message || "Failed to assign modules", true);
    } finally {
      setModuleModalSaving(false);
    }
  };


  // Automatic triggers to display temporary dismissable toast banners
  const triggerToast = (msg: string, isErr = false) => {
    if (isErr) {
      setErrorAlert(msg);
      setSuccessAlert(null);
    } else {
      setSuccessAlert(msg);
      setErrorAlert(null);
    }
    setTimeout(() => {
      setSuccessAlert(null);
      setErrorAlert(null);
    }, 6000);
  };

  const enrichUserItems = (
    rawUsers: AppUserItem[],
    depts: any[],
    desigs: any[],
    rls: any[],
    assetsList?: any[]
  ): AppUserItem[] => {
    const safeDepts = Array.isArray(depts) ? depts : [];
    const safeDesigs = Array.isArray(desigs) ? desigs : [];
    const safeRoles = Array.isArray(rls) ? rls : [];
    const safeAssets = Array.isArray(assetsList) ? assetsList : [];
    const safeUsers = Array.isArray(rawUsers) ? rawUsers : [];

    return safeUsers.map(usr => {
      const userAssets = safeAssets.filter(a => a && a.assigned_user_id === usr.id).map(a => a.asset_tag || a.code);
      return {
        ...usr,
        departmentObj: safeDepts.find(d => d && d.id === usr.department_id) || usr.departmentObj,
        designationObj: safeDesigs.find(d => d && d.id === usr.designation_id) || usr.designationObj,
        roleObj: safeRoles.find(r => r && r.id === usr.role_id) || usr.roleObj,
        managerObj: safeUsers.find(u => u && u.id === usr.manager_id) || usr.managerObj,
        assigned_assets: userAssets.length > 0 ? userAssets : (usr.assigned_assets || [])
      };
    });
  };

  const fetchUsersDirectory = async () => {
    setLoading(true);
    try {
      console.log("[User Master] Initiating Global Governance Sync...");

      // Purge any stale client-side caches or legacy overrides
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem("local_deleted_users");
          localStorage.removeItem("local_created_users");
          localStorage.removeItem("local_users_updates");
          localStorage.removeItem("demo_users_cache");
          localStorage.removeItem("mock_users");
          if ("caches" in window) {
            caches.keys().then((names) => names.forEach((name) => caches.delete(name))).catch(() => {});
          }
        } catch (e) { }
      }

      let data: any = null;
      try {
        let token = "";
        try {
          const { data: sessionData } = await supabase.auth.getSession();
          token = sessionData?.session?.access_token || "";
        } catch (e) {}

        const headers: Record<string, string> = {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Pragma": "no-cache"
        };
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }

        const apiRes = await fetch(`/api/users?_t=${Date.now()}`, {
          cache: "no-store",
          headers
        });
        if (apiRes.ok) {
          data = await apiRes.json();
        }
      } catch (apiErr) {
        console.warn("[User Master] /api/users fetch failed, trying Server Action:", apiErr);
      }

      if (!data || !data.users || data.users.length === 0) {
        try {
          data = await fetchUsersDashboardData();
        } catch (actionErr: any) {
          console.warn("[User Master] Server action fetch error, trying browser client fallback:", actionErr);
        }
      }

      // If both API route and server action were unreachable, query via browser client
      if (!data || !data.users || data.users.length === 0) {
        const { data: { user: clientAuth } } = await supabase.auth.getUser();
        if (clientAuth) {
          const [dbUsersRes, deptsRes, desigsRes, rolesRes, moduleAccessRes] = await Promise.all([
            supabase.from("user_master").select("id, user_code, full_name, first_name, last_name, email, profile_photo, is_active, reporting_level, manager_id, level2_manager_id, level3_manager_id, department_id, designation_id, role_id, job_title, department_name, employee_id, mobile_phone, business_phone, company_name, office_location, user_principal_name, microsoft_id, ms_profile_synced_at, created_at, updated_at, is_deleted").eq("is_deleted", false),
            supabase.from("departments").select("id, code, name").eq("is_deleted", false),
            supabase.from("designations").select("id, code, name, department_id").eq("is_deleted", false),
            supabase.from("roles").select("id, code, name").eq("is_deleted", false),
            supabase.from("user_module_access").select("user_id, module_code, scope")
          ]);

          const modMap = new Map<string, Set<string>>();
          for (const m of (moduleAccessRes.data || []) as any[]) {
            if (!m?.user_id || !m?.module_code || String(m?.scope?.type || "all").toLowerCase() === "none") continue;
            if (!modMap.has(m.user_id)) modMap.set(m.user_id, new Set());
            modMap.get(m.user_id)!.add(m.module_code);
          }
          const enrichedFallbackUsers = (dbUsersRes.data || []).map((u: any) => {
            const codes = Array.from(modMap.get(u.id) || []);
            return { ...u, assigned_module_codes: codes, assigned_module_count: codes.length };
          });

          const myDbUser = enrichedFallbackUsers.find((u: any) => u.id === clientAuth.id || (clientAuth.email && u.email?.toLowerCase() === clientAuth.email.toLowerCase()));
          const myRole = (rolesRes.data || []).find((r: any) => r.id === myDbUser?.role_id);
          const isSuperRole = myRole?.code === 'SUPER_ADMIN' || myRole?.code === 'ROLE_ADMIN' || myDbUser?.role_id === 'cd5be727-8785-482e-855e-b8494b51d93b' || myDbUser?.role_id === 'admin-role-id';
          const resolvedIsSuper = isSuperAdmin || isSuperRole || hasPermission('SUPER_ADMIN');

          data = {
            users: enrichedFallbackUsers,
            authUser: clientAuth,
            isSuperAdmin: resolvedIsSuper,
            userRights: {
              canView: resolvedIsSuper,
              canCreate: resolvedIsSuper,
              canUpdate: resolvedIsSuper,
              canDelete: resolvedIsSuper
            },
            departments: deptsRes.data || [],
            designations: desigsRes.data || [],
            roles: rolesRes.data || [],
            assets: [],
            modules: [],
            moduleRoles: []
          };
        }
      }

      if (!data) {
        throw new Error("Unable to retrieve user registry data.");
      }

      const authUser = data.authUser;
      const loadedDepts = data.departments || [];
      const loadedDesigs = data.designations || [];
      const loadedRoles = data.roles || [];

      setDepartments(loadedDepts);
      setDesignations(loadedDesigs);
      setRoles(loadedRoles);
      setModuleRoles(data.moduleRoles || []);
      setDesignProjects(data.designProjects || []);
      setDesignTowers(data.designTowers || []);
      setAuditProjects(data.auditProjects || data.designProjects || []);

      let assetsData = data.assets || [];
      setAvailableAssets(assetsData);

      const serverAdmin = typeof data.isSuperAdmin === "boolean" ? data.isSuperAdmin : isSuperAdmin;
      setServerIsSuperAdmin(serverAdmin);
      if (data.userRights) setServerUserRights(data.userRights);

      const rawUsers = data.users || [];
      const cleanUsers = rawUsers.filter((usr: any) => usr.is_deleted !== true);

      // Self-healing: If user is authenticated and not in directory, register profile
      if (authUser && authUser.email) {
        const me = cleanUsers.find((u: any) => u.id === authUser.id || (authUser.email && u.email?.toLowerCase() === authUser.email.toLowerCase()));
        if (!me) {
          console.log("Self-healing: Creating missing profile for", authUser.email);
          const newProfile = {
            id: authUser.id,
            full_name: authUser.user_metadata?.full_name || authUser.email.split("@")[0],
            email: authUser.email,
            user_code: `USR-${authUser.id.substring(0, 8).toUpperCase()}`,
            is_active: true
          };
          saveUserAction(null, newProfile).catch((err) => console.warn("Self-healing background sync:", err));
          cleanUsers.push({ ...newProfile });
        }
      }

      // IAM Policy: Super Admin, or anyone with user-management permission (USERS_VIEW / USERS_CREATE / USERS_UPDATE / USERS_DELETE / USERS_MANAGE), sees the whole user list; others see only their own profile
      const rights = (data as any).userRights || {};
      const canViewAllUsers = serverAdmin ||
        isSuperAdmin ||
        cleanUsers.length > 1 ||
        !!rights.canView || !!rights.canCreate || !!rights.canUpdate || !!rights.canDelete ||
        hasPermission("USERS_VIEW") || hasPermission("USERS_CREATE") || hasPermission("USERS_UPDATE") || hasPermission("USERS_DELETE") || hasPermission("USERS_MANAGE");

      const visibleUsers = canViewAllUsers
        ? cleanUsers
        : (authUser ? cleanUsers.filter((u: any) => u.id === authUser.id || (authUser.email && u.email?.toLowerCase() === authUser.email.toLowerCase())) : cleanUsers);

      const enriched = enrichUserItems(visibleUsers, loadedDepts, loadedDesigs, loadedRoles, assetsData);
      setUsers(enriched);

      const activeMe = authUser ? enriched.find((u: any) => u.id === authUser.id || (authUser.email && u.email?.toLowerCase() === authUser.email.toLowerCase())) : null;
      if (activeMe) {
        setCurrentUserProfile(activeMe);
        setSelectedUser(prev => prev && enriched.some(u => u.id === prev.id) ? prev : activeMe);
      } else if (enriched.length > 0) {
        setSelectedUser(prev => prev && enriched.some(u => u.id === prev.id) ? prev : enriched[0]);
      }

    } catch (err: any) {
      console.error("[User Master] Error syncing user directory:", err?.message || err);
      triggerToast(err?.message || "Failed to load personnel directory. Please click Refresh Directory.", true);
    } finally {
      setLoading(false);
    }
  };

  const fetchUserAudits = async (userId: string) => {
    try {
      const { data } = await supabase
        .from("user_master_audit_logs")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (data) setAuditLogs(data);
    } catch (err) {
      // Retain fallback logs populated during bootstrap
    }
  };

  useEffect(() => {
    fetchUsersDirectory();
  }, []);

  // Update selected entity tracking on index changes
  const handleInspectUser = (usr: AppUserItem) => {
    router.push("/users/" + usr.id);
  };

  // Append robust local log helper
  const appendLocalAudit = (usrId: string, op: string, pl: any) => {
    const usr = users.find(u => u.id === usrId) || selectedUser;
    const newLog: AuditLogItem = {
      id: `audit-${Date.now()}`,
      operation: op,
      performed_by: "System Operations Admin",
      payload: pl,
      created_at: new Date().toISOString()
    };
    if (selectedUser?.id === usrId) {
      setAuditLogs(prev => [newLog, ...prev]);
    }
    supabase.from("user_master_audit_logs").insert([
      { user_id: usrId, operation: op, payload: pl }
    ]).then(() => { }, () => { });

    const priorityMap: Record<string, string> = {
      CREATE: "HIGH",
      UPDATE: "MEDIUM",
      DELETE: "CRITICAL",
      PASSWORD_RESET: "HIGH",
      SESSION_STATE: "LOW"
    };

    supabase.from("notification_queue").insert([{
      entity_type: "user_master",
      entity_id: usr ? (usr.user_code || usr.full_name || usr.id) : usrId,
      module: "users",
      action_type: op.toLowerCase(),
      actor: "System Administrator",
      target_user_id: "GLOBAL_OPS",
      payload: {
        message: `Personnel record operation [${op}] committed to User Master.`,
        scope: pl
      },
      redirect_url: `/users?focus=${usrId}`,
      priority_level: priorityMap[op] || "MEDIUM",
      is_read: false
    }]).then(() => { }, () => { });
  };

  const initiateDeleteCheck = async (usr: AppUserItem) => {
    setDeleteInspectUser(usr);
    setDeleteWarningData({
      loading: true,
      tickets: 0,
      tasks: 0,
      requirements: 0,
      hasReferences: false
    });

    let ticketsCount = 0;
    let tasksCount = 0;
    let requirementsCount = 0;

    try {
      const [ticketsRes, tasksRes, reqsRes] = await Promise.all([
        supabase.from("tickets").select("id", { count: "exact", head: true }).or(`creator_id.eq.${usr.id},assignee_id.eq.${usr.id}`).eq("is_deleted", false),
        supabase.from("tasks").select("id", { count: "exact", head: true }).eq("created_by", usr.id).eq("is_deleted", false),
        supabase.from("requirements").select("id", { count: "exact", head: true }).eq("creator_id", usr.id).eq("is_deleted", false),
      ]);

      if (!ticketsRes.error && ticketsRes.count !== null) ticketsCount = ticketsRes.count;
      if (!tasksRes.error && tasksRes.count !== null) tasksCount = tasksRes.count;
      if (!reqsRes.error && reqsRes.count !== null) requirementsCount = reqsRes.count;
    } catch (e) {
      console.warn("Reference check query failed, defaulting counts to 0:", e);
    }

    const hasRefs = ticketsCount > 0 || tasksCount > 0 || requirementsCount > 0;
    setDeleteWarningData({
      loading: false,
      tickets: ticketsCount,
      tasks: tasksCount,
      requirements: requirementsCount,
      hasReferences: hasRefs
    });
  };

  const handleDeactivateUser = async (usr: AppUserItem) => {
    try {
      const res = await saveUserAction(usr.id, { is_active: false });
      if (!res.success) throw new Error(res.error);

      setUsers(prev => prev.map(u => u.id === usr.id ? { ...u, is_active: false } : u));
      if (selectedUser?.id === usr.id) {
        setSelectedUser(prev => prev ? { ...prev, is_active: false } : null);
      }
      appendLocalAudit(usr.id, "UPDATE", { is_active: false, status: "Account deactivated manually due to active references constraint" });
      triggerToast(`Account '${usr.full_name}' successfully deactivated.`);
    } catch (err) {
      let localUpdates: Record<string, any> = {};
      try {
        const stored = localStorage.getItem("local_users_updates");
        if (stored) localUpdates = JSON.parse(stored);
      } catch (e) { }
      localUpdates[usr.id] = { ...localUpdates[usr.id], is_active: false };
      localStorage.setItem("local_users_updates", JSON.stringify(localUpdates));

      setUsers(prev => prev.map(u => u.id === usr.id ? { ...u, is_active: false } : u));
      if (selectedUser?.id === usr.id) {
        setSelectedUser(prev => prev ? { ...prev, is_active: false } : null);
      }
      appendLocalAudit(usr.id, "UPDATE", { is_active: false, notes: "Deactivated locally via self-healing storage override" });
      triggerToast(`Account '${usr.full_name}' deactivated locally.`);
    } finally {
      setDeleteInspectUser(null);
      setDeleteWarningData(null);
    }
  };

  const handleConfirmSoftDelete = async (usr: AppUserItem) => {
    try {
      const result = await deleteUserAction(usr.id);
      if (result && !result.success) throw new Error(result.error);

      setUsers(prev => prev.filter(u => u.id !== usr.id));
      if (selectedUser?.id === usr.id) {
        setSelectedUser(null);
      }
      appendLocalAudit(usr.id, "DELETE", { status: "Soft archived from active views" });
      triggerToast(`Account '${usr.full_name}' successfully removed.`);
    } catch (err: any) {
      console.error("Backend deletion failed:", err);
      triggerToast(err.message || "Deletion failed. Please check server logs.", true);
    } finally {
      setDeleteInspectUser(null);
      setDeleteWarningData(null);
    }
  };

  // Session state updates: Last login time simulator
  const handleSimulateLoginTime = async (usr: AppUserItem) => {
    const timeStr = new Date().toISOString();
    const payload = { last_login_at: timeStr, is_active: true };
    try {
      const res = await saveUserAction(usr.id, payload);
      if (!res.success) throw new Error(res.error);
      updateLocalUserTimestamp(usr.id, payload);
      appendLocalAudit(usr.id, "SESSION_STATE", { event: "Staff account successfully authenticated online", timestamp: timeStr });
      triggerToast(`Last Log-In state recorded for ${usr.full_name}.`);
    } catch (err) {
      try {
        localStorage.setItem(`session_login_${usr.id}`, timeStr);
      } catch (e) { }
      updateLocalUserTimestamp(usr.id, payload);
      appendLocalAudit(usr.id, "SESSION_STATE", { event: "Simulated token sign-in execution (Persistent local storage)", timestamp: timeStr });
      triggerToast(`Logged in session updated persistently in local storage.`);
    }
  };

  // Session state updates: Last logout time simulator
  const handleSimulateLogoutTime = async (usr: AppUserItem) => {
    const timeStr = new Date().toISOString();
    const payload = { last_logout_at: timeStr };
    try {
      const res = await saveUserAction(usr.id, payload);
      if (!res.success) throw new Error(res.error);
      updateLocalUserTimestamp(usr.id, payload);
      appendLocalAudit(usr.id, "SESSION_STATE", { event: "Staff account active connection revoked securely", timestamp: timeStr });
      triggerToast(`Last Log-Out state recorded for ${usr.full_name}.`);
    } catch (err) {
      try {
        localStorage.setItem(`session_logout_${usr.id}`, timeStr);
      } catch (e) { }
      updateLocalUserTimestamp(usr.id, payload);
      appendLocalAudit(usr.id, "SESSION_STATE", { event: "Simulated token clearance execution (Persistent local storage)", timestamp: timeStr });
      triggerToast(`Logged out state stamped persistently in local storage.`);
    }
  };

  const updateLocalUserTimestamp = (id: string, updates: any) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, ...updates } : u));
    if (selectedUser?.id === id) {
      setSelectedUser(prev => prev ? { ...prev, ...updates } : null);
    }
  };

  const isWorkspaceMember = (u: AppUserItem) =>
    Boolean(u.is_workspace_user) ||
    (u.assigned_module_count ?? u.assigned_module_codes?.length ?? 0) > 0;

  const workspaceManagers = useMemo(
    () => users.filter((u) => u.is_active && isWorkspaceMember(u)),
    [users]
  );

  const summaryStats = useMemo(() => {
    const workspaceCount = users.filter((u) => isWorkspaceMember(u)).length;
    const directoryOnlyCount = users.length - workspaceCount;
    const activeCount = users.filter((u) => u.is_active).length;
    const disabledCount = users.length - activeCount;
    const syncedUsers = users.filter((u) => Boolean(u.ms_profile_synced_at));
    const needsModulesCount = users.filter(
      (u) => u.is_active && (u.assigned_module_count ?? u.assigned_module_codes?.length ?? 0) === 0
    ).length;
    const pendingSyncCount = users.filter((u) => u.is_active && !u.ms_profile_synced_at).length;
    const nonChandakCount = users.filter((u) => !isAllowedCorporateEmail(u.email)).length;

    let latestSyncIso: string | null = null;
    for (const u of syncedUsers) {
      if (!u.ms_profile_synced_at) continue;
      if (!latestSyncIso || new Date(u.ms_profile_synced_at).getTime() > new Date(latestSyncIso).getTime()) {
        latestSyncIso = u.ms_profile_synced_at;
      }
    }

    return {
      total: users.length,
      workspaceCount,
      directoryOnlyCount,
      activeCount,
      disabledCount,
      syncedCount: syncedUsers.length,
      latestSyncText: latestSyncIso ? formatTenantDate(latestSyncIso, { withTime: true }) : "—",
      needsModulesCount,
      pendingSyncCount,
      nonChandakCount,
    };
  }, [users]);

  // Custom multi-parameter view list filter + deterministic sorting
  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = users.filter((usr) => {
      const wsUser = isWorkspaceMember(usr);
      if (userTypeFilter === "WORKSPACE" && !wsUser) return false;
      if (userTypeFilter === "DIRECTORY" && wsUser) return false;

      const modCount = usr.assigned_module_count ?? usr.assigned_module_codes?.length ?? 0;
      const matchQuery =
        !q ||
        (usr.full_name || "").toLowerCase().includes(q) ||
        (usr.first_name || "").toLowerCase().includes(q) ||
        (usr.last_name || "").toLowerCase().includes(q) ||
        (usr.user_code || "").toLowerCase().includes(q) ||
        (usr.email || "").toLowerCase().includes(q) ||
        (usr.user_principal_name || "").toLowerCase().includes(q) ||
        (usr.employee_id || "").toLowerCase().includes(q) ||
        (usr.mobile_phone || "").toLowerCase().includes(q) ||
        (usr.business_phone || "").toLowerCase().includes(q) ||
        (usr.job_title || "").toLowerCase().includes(q) ||
        (usr.department_name || "").toLowerCase().includes(q) ||
        (usr.office_location || "").toLowerCase().includes(q) ||
        (usr.company_name || "").toLowerCase().includes(q) ||
        (usr.departmentObj?.name || "").toLowerCase().includes(q) ||
        (usr.designationObj?.name || "").toLowerCase().includes(q) ||
        (usr.roleObj?.name || "").toLowerCase().includes(q) ||
        (usr.managerObj?.full_name || "").toLowerCase().includes(q);

      if (!matchQuery) return false;
      if (departmentFilter !== "ALL" && usr.department_id !== departmentFilter) return false;

      if (domainFilter === "CHANDAK" && !isAllowedCorporateEmail(usr.email)) return false;
      if (domainFilter === "NON_CHANDAK" && isAllowedCorporateEmail(usr.email)) return false;

      if (syncFilter === "SYNCED" && !usr.ms_profile_synced_at) return false;
      if (syncFilter === "PENDING_SYNC" && usr.ms_profile_synced_at) return false;
      if (syncFilter === "NEEDS_MODULES" && (!usr.is_active || modCount > 0)) return false;

      if (statusFilter === "ACTIVE" && !usr.is_active) return false;
      if (statusFilter === "DISABLED" && usr.is_active) return false;

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "NAME_ASC") {
        return String(a.full_name || "").localeCompare(String(b.full_name || ""));
      }
      if (sortBy === "CREATED_DESC") {
        const tA = new Date(a.created_at || 0).getTime();
        const tB = new Date(b.created_at || 0).getTime();
        if (tB !== tA) return tB - tA;
        return String(a.full_name || "").localeCompare(String(b.full_name || ""));
      }
      // Default: SYNCED_DESC (recently Entra-synced / created first)
      const tA = new Date(a.ms_profile_synced_at || a.created_at || 0).getTime();
      const tB = new Date(b.ms_profile_synced_at || b.created_at || 0).getTime();
      if (tB !== tA) return tB - tA;
      return String(a.full_name || "").localeCompare(String(b.full_name || ""));
    });
  }, [users, searchQuery, userTypeFilter, departmentFilter, domainFilter, syncFilter, statusFilter, sortBy]);

  const PAGE_SIZE = 50;
  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredUsers.slice(start, start + PAGE_SIZE);
  }, [filteredUsers, safePage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, userTypeFilter, departmentFilter, domainFilter, syncFilter, statusFilter, sortBy]);

  // Track presence only for currently visible rows (<= 50)
  const visibleUserIds = useMemo(() => paginatedUsers.map((u) => u.id), [paginatedUsers]);
  const presenceMap = usePresence(visibleUserIds);

  const selectablePageUsers = useMemo(
    () => paginatedUsers.filter((u) => u.id !== currentUserProfile?.id),
    [paginatedUsers, currentUserProfile?.id]
  );
  const allPageSelected =
    selectablePageUsers.length > 0 && selectablePageUsers.every((u) => selectedUserIds.has(u.id));

  const toggleUserSelection = (userId: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const toggleSelectCurrentPage = () => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const u of selectablePageUsers) next.delete(u.id);
      } else {
        for (const u of selectablePageUsers) next.add(u.id);
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedUserIds(
      new Set(filteredUsers.filter((u) => u.id !== currentUserProfile?.id).map((u) => u.id))
    );
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedUserIds);
    if (ids.length === 0) return;
    const ok = await askConfirm({
      title: `Bulk delete ${ids.length} ${ids.length === 1 ? "person" : "people"}?`,
      description:
        "Selected accounts with no historical tasks, tickets, or messages will be archived and removed from People. Accounts with existing records are skipped safely.",
      confirmLabel: "Bulk delete",
      tone: "danger",
    });
    if (!ok) return;

    setBulkWorking(true);
    try {
      const res = await bulkDeleteUsersAction(ids);
      if (!res.success) {
        triggerToast(res.error || "Bulk delete failed.", true);
        return;
      }
      const deleted = res.deletedCount ?? 0;
      const skipped = res.skippedCount ?? 0;
      triggerToast(
        skipped > 0
          ? `Deleted ${deleted} account(s). Skipped ${skipped} account(s) that have historical activity (deactivate them instead).`
          : `Deleted ${deleted} account(s) from User Master.`,
        deleted === 0 && skipped > 0
      );
      setSelectedUserIds(new Set());
      await fetchUsersDirectory();
    } catch (err: any) {
      triggerToast(err?.message || "Bulk delete failed.", true);
    } finally {
      setBulkWorking(false);
    }
  };

  const handleBulkDeactivate = async () => {
    const ids = Array.from(selectedUserIds);
    if (ids.length === 0) return;
    const ok = await askConfirm({
      title: `Deactivate ${ids.length} ${ids.length === 1 ? "account" : "accounts"}?`,
      description:
        "Selected users will be marked disabled and signed out immediately while preserving their history.",
      confirmLabel: "Deactivate",
      tone: "danger",
    });
    if (!ok) return;

    setBulkWorking(true);
    try {
      const res = await bulkDeactivateUsersAction(ids);
      if (!res.success) {
        triggerToast(res.error || "Bulk deactivate failed.", true);
        return;
      }
      triggerToast(`Deactivated ${res.deactivatedCount ?? 0} account(s).`);
      setSelectedUserIds(new Set());
      await fetchUsersDirectory();
    } catch (err: any) {
      triggerToast(err?.message || "Bulk deactivate failed.", true);
    } finally {
      setBulkWorking(false);
    }
  };

  const activeFilterCount =
    (departmentFilter !== "ALL" ? 1 : 0) +
    (domainFilter !== "ALL" ? 1 : 0) +
    (syncFilter !== "ALL" ? 1 : 0) +
    (statusFilter !== "ALL" ? 1 : 0);


  if (!mounted || permsLoading || loading) {
    return (
      <div className={`h-screen flex flex-col items-center justify-center transition-colors duration-300 ${"bg-surface text-foreground"
        }`}>
        <ChandakLoader
          size="lg"
          title="Verifying Credentials…"
          subtitle="Loading enterprise user directory"
        />
      </div>
    );
  }


  return (
    <div className="space-y-6 animate-in fade-in-50 duration-150 w-full font-sans">
      {/* Platform Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-border">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.01em] text-heading">People</h1>
            {samlOnlySync ? (
              <AppBadge variant="success">SAML 2.0 &amp; SCIM auto-sync active</AppBadge>
            ) : (
              <AppBadge variant="info">Identity directory</AppBadge>
            )}
          </div>
          <p className="text-xs text-muted">
            Everyone with a Chandak Workspace account: Entra profile details, department, reporting manager, modules, and status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <AppButton
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-accent-soft-text" : ""}`} />}
            onClick={fetchUsersDirectory}
          >
            Refresh
          </AppButton>
          {(canUpdateUsers || isSuperAdmin) && !samlOnlySync && (
            <AppButton
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${syncingMicrosoftUsers ? "animate-spin" : ""}`} />}
              onClick={handleBulkSyncFromMicrosoft}
              disabled={syncingMicrosoftUsers || loading}
            >
              {syncingMicrosoftUsers ? "Syncing Microsoft..." : "Sync Microsoft"}
            </AppButton>
          )}
          {canCreateUsers && (
            <>
              <AppButton
                variant="outline"
                size="sm"
                leftIcon={<Mail className="h-3.5 w-3.5" />}
                onClick={() => { setInviteInitialUser(null); setInviteModalOpen(true); }}
              >
                Invite user
              </AppButton>
              <AppButton
                variant="primary"
                size="sm"
                leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                onClick={() => router.push("/users/new")}
              >
                Register user account
              </AppButton>
            </>
          )}
        </div>
      </div>

      {/* ── Unified 6-Step Module-Wise RBAC Invite Wizard ── */}
      <UserInviteWizardModal
        isOpen={inviteModalOpen}
        onClose={() => { setInviteModalOpen(false); setInviteInitialUser(null); }}
        onSuccess={(res) => {
          triggerToast(
            res?.message || "Invitation dispatched successfully with module roles and scopes.",
            Boolean(res?.msSyncWarning)
          );
          setInviteInitialUser(null);
          fetchUsersDirectory();
        }}
        departments={departments}
        designations={designations}
        managers={workspaceManagers}
        roles={roles}
        moduleRoles={moduleRoles}
        designProjects={designProjects}
        designTowers={designTowers}
        auditProjects={auditProjects}
        isCallerSuperAdmin={Boolean(isSuperAdmin || serverIsSuperAdmin)}
        initialUser={inviteInitialUser}
      />

      {/* Dismissable Informational Alerts */}
      {successAlert && (
        <div className={`p-4 rounded-lg border flex items-center justify-between text-xs animate-in fade-in-20 ${"bg-success-soft border-success-border text-success-text"
          }`}>
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-success-text shrink-0" />
            <span className="font-medium">{successAlert}</span>
          </div>
          <AppButton aria-label="Close" variant="secondary" onClick={() => setSuccessAlert(null)} className="text-muted hover:text-subtle">
            <X className="h-3.5 w-3.5" />
          </AppButton>
        </div>
      )}

      {errorAlert && (
        <div className={`p-4 rounded-lg border flex items-start gap-2.5 text-xs animate-in fade-in-20 ${"bg-danger-soft border-danger-border text-danger-text"
          }`}>
          <ShieldAlert className="h-4 w-4 text-danger-text shrink-0 mt-0.5" />
          <div className="flex-1">
            <strong className="font-semibold block mb-0.5">Validation constraint notice:</strong>
            {errorAlert}
          </div>
          <AppButton aria-label="Close" variant="secondary" onClick={() => setErrorAlert(null)} className="text-muted hover:text-subtle">
            <X className="h-3.5 w-3.5" />
          </AppButton>
        </div>
      )}

      {/* Summary Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => { setUserTypeFilter("WORKSPACE"); setSyncFilter("ALL"); setDomainFilter("ALL"); setStatusFilter("ALL"); }}
          className={`text-left rounded-xl border p-3.5 transition-colors bg-surface ${userTypeFilter === "WORKSPACE" && syncFilter === "ALL" && domainFilter === "ALL" && statusFilter === "ALL" ? "border-primary/40 ring-1 ring-primary/20" : "border-border hover:bg-sunken/50"}`}
        >
          <span className="text-xs text-muted block">Workspace users</span>
          <span className="text-xl font-bold text-foreground tabular-nums block mt-0.5">{summaryStats.workspaceCount}</span>
          <span className="text-[11.5px] text-muted">Invited with module access</span>
        </button>

        <button
          type="button"
          onClick={() => { setUserTypeFilter("DIRECTORY"); setSyncFilter("ALL"); setDomainFilter("ALL"); setStatusFilter("ALL"); }}
          className={`text-left rounded-xl border p-3.5 transition-colors ${userTypeFilter === "DIRECTORY" ? "border-warning-border bg-warning-soft/60 ring-1 ring-warning-border" : summaryStats.directoryOnlyCount > 0 ? "border-warning-border bg-warning-soft/30 hover:bg-warning-soft/50" : "border-border bg-surface hover:bg-sunken/50"}`}
        >
          <span className="text-xs text-muted block">Directory only (Not invited)</span>
          <span className={`text-xl font-bold tabular-nums block mt-0.5 ${summaryStats.directoryOnlyCount > 0 ? "text-warning-text" : "text-foreground"}`}>
            {summaryStats.directoryOnlyCount}
          </span>
          <span className="text-[11.5px] text-muted">Entra SCIM · Sign-in blocked</span>
        </button>

        <button
          type="button"
          onClick={() => { setUserTypeFilter("ALL"); setSyncFilter((prev) => (prev === "SYNCED" ? "ALL" : "SYNCED")); }}
          className={`text-left rounded-xl border p-3.5 transition-colors bg-surface ${syncFilter === "SYNCED" ? "border-info-border bg-info-soft/40 ring-1 ring-info-border" : "border-border hover:bg-sunken/50"}`}
        >
          <span className="text-xs text-muted block">Entra synced</span>
          <span className="text-xl font-bold text-foreground tabular-nums block mt-0.5">{summaryStats.syncedCount}</span>
          <span className="text-[11.5px] text-muted truncate block">Latest: {summaryStats.latestSyncText}</span>
        </button>

        <button
          type="button"
          onClick={() => { setUserTypeFilter("ALL"); setDomainFilter((prev) => (prev === "NON_CHANDAK" ? "ALL" : "NON_CHANDAK")); }}
          className={`text-left rounded-xl border p-3.5 transition-colors ${domainFilter === "NON_CHANDAK" ? "border-danger-border bg-danger-soft/60 ring-1 ring-danger-border" : summaryStats.nonChandakCount > 0 ? "border-danger-border bg-danger-soft/20 hover:bg-danger-soft/40" : "border-border bg-surface hover:bg-sunken/50"}`}
        >
          <span className="text-xs text-muted block">Non-@chandakgroup.com</span>
          <span className={`text-xl font-bold tabular-nums block mt-0.5 ${summaryStats.nonChandakCount > 0 ? "text-danger-text" : "text-foreground"}`}>
            {summaryStats.nonChandakCount}
          </span>
          <span className="text-[11.5px] text-muted">Click to review &amp; bulk delete</span>
        </button>
      </div>

      {/* Workspace User vs Directory Only Segment Bar */}
      <div role="tablist" aria-label="Account scope" className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 rounded-xl bg-sunken border border-border">
        <button
          type="button"
          role="tab"
          aria-selected={userTypeFilter === "WORKSPACE"}
          onClick={() => setUserTypeFilter("WORKSPACE")}
          className={`text-left rounded-lg px-3.5 py-2.5 transition-colors border ${userTypeFilter === "WORKSPACE" ? "bg-surface border-border shadow-xs" : "border-transparent hover:bg-surface/60"}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-foreground">Workspace users</span>
            <span className="rounded-full bg-accent-soft text-accent-soft-text px-2 py-0.5 text-[11px] font-semibold tabular-nums">{summaryStats.workspaceCount}</span>
          </div>
          <span className="text-[11.5px] text-muted block mt-0.5">Invited users with module access</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={userTypeFilter === "DIRECTORY"}
          onClick={() => setUserTypeFilter("DIRECTORY")}
          className={`text-left rounded-lg px-3.5 py-2.5 transition-colors border ${userTypeFilter === "DIRECTORY" ? "bg-surface border-border shadow-xs" : "border-transparent hover:bg-surface/60"}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-foreground">Directory only (Not invited)</span>
            <span className="rounded-full bg-warning-soft text-warning-text px-2 py-0.5 text-[11px] font-semibold tabular-nums">{summaryStats.directoryOnlyCount}</span>
          </div>
          <span className="text-[11.5px] text-muted block mt-0.5">Entra SCIM sync · Cannot log in</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={userTypeFilter === "ALL"}
          onClick={() => setUserTypeFilter("ALL")}
          className={`text-left rounded-lg px-3.5 py-2.5 transition-colors border ${userTypeFilter === "ALL" ? "bg-surface border-border shadow-xs" : "border-transparent hover:bg-surface/60"}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-foreground">All directory accounts</span>
            <span className="rounded-full bg-sunken text-muted border border-border px-2 py-0.5 text-[11px] font-semibold tabular-nums">{summaryStats.total}</span>
          </div>
          <span className="text-[11.5px] text-muted block mt-0.5">Combined directory &amp; cleanup</span>
        </button>
      </div>

      {/* Full Width List Display Shell */}
      <div className="w-full flex flex-col gap-6">
        {/* Main Spanning List View */}
        <div className="w-full flex flex-col space-y-4">
          <AppCard className="flex-1 flex flex-col justify-start lg:overflow-hidden border-border">
            {/* Unified Filter Box Header */}
            <div className="bg-surface/5 p-3 rounded-t-xl border-b border-border flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3 md:gap-4">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-sm font-semibold text-foreground">Directory</h2>
                  <span className="text-xs text-muted tabular-nums">
                    {filteredUsers.length} {filteredUsers.length === 1 ? "person" : "people"}
                  </span>
                </div>

                {/* Status Switcher Tabs (desktop) */}
                <div role="group" aria-label="Account status" className="hidden sm:flex items-center gap-1 p-1 rounded-lg bg-sunken">
                  {(["ALL", "ACTIVE", "DISABLED"] as const).map(flt => (
                    <AppButton variant="ghost"
                      key={flt}
                      type="button"
                      aria-pressed={statusFilter === flt}
                      onClick={() => setStatusFilter(flt)}
                      className={`text-[12.5px] px-3 h-8 rounded-md transition-colors ${statusFilter === flt
                          ? "bg-surface text-foreground font-semibold shadow-xs ring-1 ring-border hover:bg-surface"
                          : "text-subtle font-medium hover:text-foreground"
                        }`}
                    >
                      {flt === "ALL" ? `All (${summaryStats.total})` : flt === "ACTIVE" ? `Active (${summaryStats.activeCount})` : `Disabled (${summaryStats.disabledCount})`}
                    </AppButton>
                  ))}
                </div>
              </div>

              {/* Search + Filters */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                <div className="flex-1 min-w-[200px]">
                  <AppInput
                    placeholder="Search name, email, phone, employee ID, job title, UIN, department…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    leftIcon={<Search className="h-3.5 w-3.5" />}
                    className="w-full h-10 sm:h-9 text-xs bg-surface"
                  />
                </div>

                {/* Phone & tablet bottom-sheet trigger */}
                <AppButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMobileFiltersOpen(true)}
                  leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                  className="lg:hidden min-h-10 sm:min-h-9 shrink-0"
                >
                  Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ""}
                </AppButton>

                {/* Desktop dropdowns */}
                <div className="hidden lg:flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <select
                      aria-label="Filter by domain"
                      value={domainFilter}
                      onChange={(e) => setDomainFilter(e.target.value as any)}
                      className="h-9 text-xs pl-3 pr-8 rounded-lg border bg-surface border-border appearance-none focus:outline-none focus:ring-2 focus:ring-ring text-foreground"
                    >
                      <option value="ALL">All domains</option>
                      <option value="CHANDAK">@chandakgroup.com</option>
                      <option value="NON_CHANDAK">Non-@chandakgroup.com ({summaryStats.nonChandakCount})</option>
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted pointer-events-none" />
                  </div>

                  <div className="relative">
                    <select
                      aria-label="Filter by sync state"
                      value={syncFilter}
                      onChange={(e) => setSyncFilter(e.target.value as any)}
                      className="h-9 text-xs pl-3 pr-8 rounded-lg border bg-surface border-border appearance-none focus:outline-none focus:ring-2 focus:ring-ring text-foreground"
                    >
                      <option value="ALL">All sync states</option>
                      <option value="SYNCED">Entra synced</option>
                      <option value="NEEDS_MODULES">Needs modules</option>
                      <option value="PENDING_SYNC">Pending sync</option>
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted pointer-events-none" />
                  </div>

                  <div className="relative">
                    <select
                      aria-label="Filter by department"
                      value={departmentFilter}
                      onChange={(e) => setDepartmentFilter(e.target.value)}
                      className="h-9 text-xs pl-3 pr-8 rounded-lg border bg-surface border-border appearance-none focus:outline-none focus:ring-2 focus:ring-ring text-foreground max-w-[160px]"
                    >
                      <option value="ALL">All departments</option>
                      {departments.map(d => (
                        <option key={d.id} value={d.id}>{d.name || d.code}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted pointer-events-none" />
                  </div>

                  <div className="relative">
                    <select
                      aria-label="Sort directory"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as any)}
                      className="h-9 text-xs pl-3 pr-8 rounded-lg border bg-surface border-border appearance-none focus:outline-none focus:ring-2 focus:ring-ring text-foreground"
                    >
                      <option value="SYNCED_DESC">Sort: Recently synced</option>
                      <option value="CREATED_DESC">Sort: Newest added</option>
                      <option value="NAME_ASC">Sort: Name A–Z</option>
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted pointer-events-none" />
                  </div>
                </div>
              </div>

              {/* Active Filter Chips */}
              {(activeFilterCount > 0 || searchQuery.trim()) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {domainFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setDomainFilter("ALL")}
                      className="inline-flex items-center gap-1 rounded-full bg-sunken border border-border px-2.5 py-1 text-xs text-foreground hover:bg-surface"
                    >
                      <span>{domainFilter === "CHANDAK" ? "@chandakgroup.com" : "Non-@chandakgroup.com"}</span>
                      <X className="h-3 w-3 text-muted" />
                    </button>
                  )}
                  {syncFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setSyncFilter("ALL")}
                      className="inline-flex items-center gap-1 rounded-full bg-sunken border border-border px-2.5 py-1 text-xs text-foreground hover:bg-surface"
                    >
                      <span>{syncFilter === "SYNCED" ? "Entra synced" : syncFilter === "NEEDS_MODULES" ? "Needs modules" : "Pending sync"}</span>
                      <X className="h-3 w-3 text-muted" />
                    </button>
                  )}
                  {departmentFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setDepartmentFilter("ALL")}
                      className="inline-flex items-center gap-1 rounded-full bg-sunken border border-border px-2.5 py-1 text-xs text-foreground hover:bg-surface"
                    >
                      <span>{departments.find(d => d.id === departmentFilter)?.name || "Department"}</span>
                      <X className="h-3 w-3 text-muted" />
                    </button>
                  )}
                  {statusFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter("ALL")}
                      className="inline-flex items-center gap-1 rounded-full bg-sunken border border-border px-2.5 py-1 text-xs text-foreground hover:bg-surface"
                    >
                      <span>{statusFilter === "ACTIVE" ? "Active" : "Disabled"}</span>
                      <X className="h-3 w-3 text-muted" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setSearchQuery(""); setDomainFilter("ALL"); setSyncFilter("ALL"); setDepartmentFilter("ALL"); setStatusFilter("ALL"); }}
                    className="text-xs font-medium text-accent-soft-text hover:underline px-1.5"
                  >
                    Reset
                  </button>
                </div>
              )}

              {/* Bulk Selection Bar */}
              {(canDeleteUsers || canUpdateUsers) && selectedUserIds.size > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-accent-soft/50 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground tabular-nums">
                      {selectedUserIds.size} selected
                    </span>
                    {allPageSelected && filteredUsers.length > paginatedUsers.length && selectedUserIds.size < filteredUsers.filter((u) => u.id !== currentUserProfile?.id).length && (
                      <AppButton
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={selectAllFiltered}
                        className="h-auto p-0 text-xs font-semibold text-accent-soft-text"
                      >
                        Select all {filteredUsers.filter((u) => u.id !== currentUserProfile?.id).length} matching people
                      </AppButton>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canUpdateUsers && (
                      <AppButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={bulkWorking}
                        onClick={handleBulkDeactivate}
                      >
                        Deactivate selected
                      </AppButton>
                    )}
                    {canDeleteUsers && (
                      <AppButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={bulkWorking}
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={handleBulkDelete}
                        className="text-danger-text border-danger-border hover:bg-danger-soft"
                      >
                        {bulkWorking ? "Deleting..." : "Bulk delete"}
                      </AppButton>
                    )}
                    <AppButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={bulkWorking}
                      onClick={() => setSelectedUserIds(new Set())}
                    >
                      Clear
                    </AppButton>
                  </div>
                </div>
              )}
            </div>

            {/* Mobile Filter Bottom Sheet */}
            <BottomSheet
              open={mobileFiltersOpen}
              onOpenChange={setMobileFiltersOpen}
              title="Filter people"
              action={
                <AppButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => { setDomainFilter("ALL"); setSyncFilter("ALL"); setDepartmentFilter("ALL"); setStatusFilter("ALL"); setSortBy("SYNCED_DESC"); }}
                >
                  Reset
                </AppButton>
              }
              footer={
                <AppButton type="button" variant="primary" className="w-full min-h-11" onClick={() => setMobileFiltersOpen(false)}>
                  Show {filteredUsers.length} {filteredUsers.length === 1 ? "person" : "people"}
                </AppButton>
              }
            >
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-muted block mb-1.5">Email domain</label>
                  <select value={domainFilter} onChange={(e) => setDomainFilter(e.target.value as any)} className="w-full h-11 rounded-lg border border-border bg-surface px-3 text-base">
                    <option value="ALL">All domains</option>
                    <option value="CHANDAK">@chandakgroup.com only</option>
                    <option value="NON_CHANDAK">Non-@chandakgroup.com ({summaryStats.nonChandakCount})</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted block mb-1.5">Account status</label>
                  <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full h-11 rounded-lg border border-border bg-surface px-3 text-base">
                    <option value="ALL">All ({summaryStats.total})</option>
                    <option value="ACTIVE">Active ({summaryStats.activeCount})</option>
                    <option value="DISABLED">Disabled ({summaryStats.disabledCount})</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted block mb-1.5">Entra &amp; setup state</label>
                  <select value={syncFilter} onChange={(e) => setSyncFilter(e.target.value as any)} className="w-full h-11 rounded-lg border border-border bg-surface px-3 text-base">
                    <option value="ALL">All sync states</option>
                    <option value="SYNCED">Entra synced ({summaryStats.syncedCount})</option>
                    <option value="NEEDS_MODULES">Needs modules ({summaryStats.needsModulesCount})</option>
                    <option value="PENDING_SYNC">Pending sync ({summaryStats.pendingSyncCount})</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted block mb-1.5">Department</label>
                  <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="w-full h-11 rounded-lg border border-border bg-surface px-3 text-base">
                    <option value="ALL">All departments</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name || d.code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted block mb-1.5">Sort by</label>
                  <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="w-full h-11 rounded-lg border border-border bg-surface px-3 text-base">
                    <option value="SYNCED_DESC">Recently synced</option>
                    <option value="CREATED_DESC">Newest added</option>
                    <option value="NAME_ASC">Name A–Z</option>
                  </select>
                </div>
              </div>
            </BottomSheet>

            {/* Main Output List Table */}
            <div className="p-0 flex-1 flex flex-col">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-16">
                  <ChandakLoader
                    size="md"
                    title="Syncing enterprise directory…"
                    subtitle="Loading people, Entra details & module access"
                  />
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="text-center py-16 px-4 space-y-2">
                  <Users className="h-8 w-8 text-muted mx-auto stroke-1" />
                  <p className="text-xs font-medium text-muted">
                    No people match the current search or filters.
                  </p>
                  <AppButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => { setSearchQuery(""); setDomainFilter("ALL"); setSyncFilter("ALL"); setDepartmentFilter("ALL"); setStatusFilter("ALL"); }}
                  >
                    Reset filters
                  </AppButton>
                </div>
              ) : (
                <>
                  <AppTableContainer className="rounded-none border-none">
                    <AppTable cardsOnPhone>
                      <AppTableHeader>
                        <tr>
                          {(canDeleteUsers || canUpdateUsers) && (
                            <AppTableHead className="w-10 px-3">
                              <input
                                type="checkbox"
                                aria-label="Select all people on this page"
                                checked={allPageSelected}
                                onChange={toggleSelectCurrentPage}
                                className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                              />
                            </AppTableHead>
                          )}
                          <AppTableHead>Person</AppTableHead>
                          <AppTableHead>Contact &amp; ID</AppTableHead>
                          <AppTableHead>Department &amp; title</AppTableHead>
                          <AppTableHead>Entra sync &amp; modules</AppTableHead>
                          <AppTableHead>Manager &amp; role</AppTableHead>
                          <AppTableHead className="text-right w-24 shrink-0 pr-3">Actions</AppTableHead>
                        </tr>
                      </AppTableHeader>
                      <AppTableBody>
                        {paginatedUsers.map((usr) => {
                          const isSelected = selectedUser?.id === usr.id;
                          const isChecked = selectedUserIds.has(usr.id);
                          const modCount = usr.assigned_module_count ?? usr.assigned_module_codes?.length ?? 0;
                          const displayPhone = usr.mobile_phone || usr.business_phone;
                          const displayDept = usr.departmentObj?.name || usr.department_name;
                          const syncedDateText = usr.ms_profile_synced_at
                            ? formatTenantDate(usr.ms_profile_synced_at, { withTime: true })
                            : null;
                          const domainValid = isAllowedCorporateEmail(usr.email);

                          return (
                            <AppTableRow
                              key={usr.id}
                              onClick={() => handleInspectUser(usr)}
                              className={`cursor-pointer group transition-colors ${isChecked ? "bg-accent-soft/60" : isSelected ? "bg-accent-soft" : "hover:bg-sunken"}`}
                            >
                              {(canDeleteUsers || canUpdateUsers) && (
                                <AppTableCell className="w-10 px-3" onClick={(e) => e.stopPropagation()}>
                                  {usr.id !== currentUserProfile?.id ? (
                                    <input
                                      type="checkbox"
                                      aria-label={`Select ${usr.full_name || usr.email}`}
                                      checked={isChecked}
                                      onChange={() => toggleUserSelection(usr.id)}
                                      className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                                    />
                                  ) : null}
                                </AppTableCell>
                              )}

                              <AppTableCell>
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <div className="relative w-8 h-8 shrink-0 mt-0.5">
                                    <div className="absolute inset-0 flex items-center justify-center rounded-full text-[11px] font-medium bg-sunken text-foreground">
                                      {usr.full_name?.substring(0, 2) || "NA"}
                                    </div>
                                    <img
                                      src={usr.profile_photo || getInitialsAvatarUrl(usr.full_name)}
                                      alt={usr.full_name}
                                      className="absolute inset-0 w-8 h-8 rounded-full object-cover shadow-none ring-1 ring-transparent group-hover:ring-border transition-all z-10"
                                      onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0'; }}
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <span className="text-sm font-semibold text-foreground block truncate max-w-[160px]">
                                      {usr.full_name}
                                    </span>
                                    <span className="truncate max-w-[175px] text-muted text-[12px] block">
                                      {usr.email}
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                      {isWorkspaceMember(usr) ? (
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-accent-soft text-accent-soft-text">
                                          Workspace user
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-warning-soft text-warning-text border border-warning-border">
                                          Directory only
                                        </span>
                                      )}
                                      <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${usr.is_active ? "bg-success-soft text-success-text" : "bg-sunken text-muted"}`}>
                                        {usr.is_active ? "Active" : "Disabled"}
                                      </span>
                                      {usr.user_code && (
                                        <span className="text-[10.5px] font-mono text-muted-foreground">
                                          {usr.user_code}
                                        </span>
                                      )}
                                      {!domainValid && (
                                        <span className="rounded bg-danger-soft text-danger-text px-1.5 py-0.5 text-[10px] font-semibold">
                                          External
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </AppTableCell>

                              <AppTableCell>
                                <span className="text-[12.5px] text-foreground tabular-nums block">
                                  {displayPhone || "—"}
                                </span>
                                <span className="text-[11.5px] text-muted block tabular-nums">
                                  {usr.employee_id ? `Emp ID: ${usr.employee_id}` : usr.office_location || "—"}
                                </span>
                              </AppTableCell>

                              <AppTableCell>
                                {displayDept ? (
                                  <span className="block truncate max-w-[130px] text-foreground font-medium text-[12.5px]">
                                    {displayDept}
                                  </span>
                                ) : (
                                  <span className="inline-block rounded-full bg-sunken border border-border px-2 py-0.5 text-[11px] font-medium text-muted">
                                    Unassigned
                                  </span>
                                )}
                                <span className="block truncate max-w-[140px] text-[11.5px] text-muted mt-0.5">
                                  {usr.designationObj?.name || (usr.job_title ? `${usr.job_title} (Entra)` : "—")}
                                </span>
                              </AppTableCell>

                              <AppTableCell>
                                <div className="flex flex-col items-start gap-1">
                                  <div className="flex flex-wrap items-center gap-1">
                                    {syncedDateText ? (
                                      <span className="inline-block rounded-full bg-info-soft text-info-text border border-info-border px-2 py-0.5 text-[11px] font-semibold">
                                        Synced
                                      </span>
                                    ) : (
                                      <span className="inline-block rounded-full bg-sunken text-muted px-2 py-0.5 text-[11px] font-medium">
                                        Pending
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        if (canUpdateUsers) {
                                          e.stopPropagation();
                                          handleOpenModuleModal(usr);
                                        }
                                      }}
                                      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold border ${modCount > 0 ? "bg-sunken border-border text-foreground" : "bg-warning-soft text-warning-text border-warning-border"}`}
                                    >
                                      {modCount > 0 ? `${modCount} mod` : "Needs modules"}
                                    </button>
                                  </div>
                                  {syncedDateText && (
                                    <span className="text-[11px] text-muted whitespace-nowrap">
                                      {syncedDateText}
                                    </span>
                                  )}
                                </div>
                              </AppTableCell>

                              <AppTableCell>
                                <span className="text-[12.5px] text-foreground truncate max-w-[120px] block">
                                  {usr.managerObj?.full_name || "—"}
                                </span>
                                <span className="text-[11px] text-muted block truncate max-w-[125px]">
                                  {usr.roleObj?.name || "Standard User"} · {usr.reporting_level || "L1"}
                                </span>
                              </AppTableCell>

                              <AppTableCell className="text-right w-24 shrink-0 pr-3" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-end gap-1">
                                  {canCreateUsers && !isWorkspaceMember(usr) && domainValid && (
                                    <AppButton
                                      aria-label="Invite as Workspace user"
                                      variant="secondary"
                                      type="button"
                                      onClick={() => {
                                        setInviteInitialUser({
                                          fullName: usr.full_name,
                                          email: usr.email,
                                          departmentId: usr.department_id || "",
                                          designationId: usr.designation_id || "",
                                          managerId: usr.manager_id || "",
                                        });
                                        setInviteModalOpen(true);
                                      }}
                                      className="p-1.5 rounded-lg transition-all text-primary bg-accent-soft hover:bg-primary hover:text-white border border-border min-h-10 min-w-10 sm:min-h-8 sm:min-w-8"
                                      title="Invite as Workspace user"
                                    >
                                      <Mail className="h-3.5 w-3.5" />
                                    </AppButton>
                                  )}
                                  {canUpdateUsers && (
                                    <AppButton aria-label="Assign workspace modules" variant="secondary"
                                      type="button"
                                      onClick={() => handleOpenModuleModal(usr)}
                                      className="p-1.5 rounded-lg transition-all text-accent-soft-text dark:text-muted-foreground bg-surface/80 dark:bg-surface hover:bg-accent-soft border border-border shadow-2xs min-h-10 min-w-10 sm:min-h-8 sm:min-w-8"
                                      title="Assign workspace modules"
                                    >
                                      <Layers className="h-3.5 w-3.5" />
                                    </AppButton>
                                  )}
                                  {(canUpdateUsers || usr.id === currentUserProfile?.id) && (
                                    <AppButton aria-label="Edit user profile" variant="secondary"
                                      type="button"
                                      onClick={() => router.push("/users/" + usr.id)}
                                      className="p-1.5 rounded-lg transition-all text-muted hover:text-accent-soft-text hover:bg-accent-soft border border-transparent hover:border-border min-h-10 min-w-10 sm:min-h-8 sm:min-w-8"
                                      title="Edit user profile"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </AppButton>
                                  )}
                                  {canDeleteUsers && usr.id !== currentUserProfile?.id && (
                                    <AppButton aria-label="Remove user" variant="secondary"
                                      type="button"
                                      onClick={() => initiateDeleteCheck(usr)}
                                      className="p-1.5 rounded-lg transition-all text-muted hover:text-danger-text hover:bg-danger-soft border border-transparent hover:border-danger-border min-h-10 min-w-10 sm:min-h-8 sm:min-w-8"
                                      title="Remove user"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </AppButton>
                                  )}
                                </div>
                              </AppTableCell>
                            </AppTableRow>
                          );
                        })}
                      </AppTableBody>
                    </AppTable>
                  </AppTableContainer>

                  {/* Pagination Footer */}
                  {filteredUsers.length > PAGE_SIZE && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted">
                      <span className="tabular-nums">
                        Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredUsers.length)} of {filteredUsers.length} people
                      </span>
                      <div className="flex items-center gap-2">
                        <AppButton
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={safePage <= 1}
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </AppButton>
                        <span className="tabular-nums px-2 text-foreground font-medium">
                          Page {safePage} of {totalPages}
                        </span>
                        <AppButton
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={safePage >= totalPages}
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        >
                          Next
                        </AppButton>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </AppCard>
        </div>

        {confirmDialog}



        {/* â”€â”€ Dynamic Premium Smart Delete & Deactivate User Warning Modal â”€â”€ */}
        {deleteInspectUser && deleteWarningData && (
          <div
            className="fixed inset-0 z-50 flex items-start pt-24 pb-24 overflow-y-auto justify-center px-4 p-4 animate-in fade-in-0 duration-150"
            style={{ backgroundColor: "var(--overlay)" }}
            role="presentation" onClick={() => { if (!deleteWarningData.loading) { setDeleteInspectUser(null); setDeleteWarningData(null); } }}
          >
            <div className={`relative w-full max-w-md rounded-lg border shadow-lg overflow-hidden flex flex-col p-6 space-y-6 ${"bg-surface border-border text-foreground"
              }`} onClick={(e) => e.stopPropagation()}>

              {deleteWarningData.loading ? (
                <div className="flex flex-col items-center justify-center py-10">
                  <ChandakLoader
                    size="md"
                    title="Performing security integrity checks…"
                    subtitle="Scanning tickets, tasks, and requirements references"
                  />
                </div>
              ) : deleteWarningData.hasReferences ? (
                <>
                  {/* Deletion Warning Alert Style */}
                  <div className="flex items-start gap-4">
                    <div className="p-3 rounded-full bg-warning-soft border border-warning-border text-warning-text shrink-0">
                      <ShieldAlert className="h-6 w-6 animate-pulse" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold tracking-tight text-warning-text">
                        Delete warning: active assignments
                      </h3>
                      <p className={`text-xs ${"text-muted"}`}>
                        Personnel <strong className={"text-foreground"}>{deleteInspectUser.full_name}</strong> is associated with active assignments.
                      </p>
                    </div>
                  </div>

                  <div className={`p-4 rounded-lg border space-y-2.5 text-xs ${"bg-sunken border-border"
                    }`}>
                    <span className="text-xs font-semibold text-muted block">
                      Active reference summary
                    </span>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-muted flex items-center gap-1.5">
                          ðŸŽ« active tickets:
                        </span>
                        <span className={`font-mono font-semibold px-2 py-0.5 rounded ${deleteWarningData.tickets > 0
                            ? "bg-danger-soft text-danger-text border border-danger-border"
                            : "bg-sunken text-muted"
                          }`}>
                          {deleteWarningData.tickets}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-muted flex items-center gap-1.5">
                          ðŸ“‹ workspace tasks:
                        </span>
                        <span className={`font-mono font-semibold px-2 py-0.5 rounded ${deleteWarningData.tasks > 0
                            ? "bg-danger-soft text-danger-text border border-danger-border"
                            : "bg-sunken text-muted"
                          }`}>
                          {deleteWarningData.tasks}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-muted flex items-center gap-1.5">
                          ðŸ› ï¸ Requirements:
                        </span>
                        <span className={`font-mono font-semibold px-2 py-0.5 rounded ${deleteWarningData.requirements > 0
                            ? "bg-danger-soft text-danger-text border border-danger-border"
                            : "bg-sunken text-muted"
                          }`}>
                          {deleteWarningData.requirements}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className={`p-3 rounded-lg border text-[0.8rem] leading-relaxed ${"bg-danger-soft border-danger-border text-danger-text"
                    }`}>
                    <strong>Warning:</strong> Deleting this user will archive their account and remove them from active views. Relational historic logs will be preserved as soft-deleted. Are you sure you want to proceed?
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-end gap-2.5 pt-2 w-full">
                    <AppButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => { setDeleteInspectUser(null); setDeleteWarningData(null); }}
                      className="w-full sm:w-auto"
                    >
                      Cancel
                    </AppButton>
                    <AppButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleDeactivateUser(deleteInspectUser)}
                      className="w-full sm:w-auto text-warning-text border-warning-border hover:bg-warning-soft"
                    >
                      Deactivate only
                    </AppButton>
                    <AppButton
                      type="button"
                      variant="primary"
                      size="sm"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => handleConfirmSoftDelete(deleteInspectUser)}
                      className="w-full sm:w-auto bg-danger hover:bg-danger text-white border-none"
                    >
                      Force delete &amp; archive
                    </AppButton>
                  </div>
                </>
              ) : (
                <>
                  {/* Safe for Soft Delete Alert Style */}
                  <div className="flex items-start gap-4">
                    <div className="p-3 rounded-full bg-success-soft border border-success-border text-success-text shrink-0">
                      <CheckCircle2 className="h-6 w-6 animate-pulse" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold tracking-tight text-success-text">
                        Delete account confirmation
                      </h3>
                      <p className={`text-xs ${"text-muted"}`}>
                        Personnel <strong className={"text-foreground"}>{deleteInspectUser.full_name}</strong> has no active references in Tickets, Tasks, or Requirements.
                      </p>
                    </div>
                  </div>

                  <p className={`text-xs leading-relaxed ${"text-muted"}`}>
                    Are you sure you want to permanently archive and delete this user?
                  </p>

                  <div className="flex flex-col sm:flex-row items-center justify-end gap-2.5 pt-4 border-t border-border w-full">
                    <AppButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => { setDeleteInspectUser(null); setDeleteWarningData(null); }}
                      className="w-full sm:w-auto"
                    >
                      Cancel
                    </AppButton>
                    <AppButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleDeactivateUser(deleteInspectUser)}
                      className="w-full sm:w-auto text-warning-text border-warning-border hover:bg-warning-soft"
                    >
                      Deactivate only
                    </AppButton>
                    <AppButton
                      type="button"
                      variant="primary"
                      size="sm"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => handleConfirmSoftDelete(deleteInspectUser)}
                      className="w-full sm:w-auto bg-danger hover:bg-danger text-white border-none"
                    >
                      Confirm delete
                    </AppButton>
                  </div>
                </>
              )}

            </div>
          </div>
        )}

        {/* ── Granular Module-Wise RBAC & Roles Modal ── */}
        <UserModuleAccessModal
          isOpen={moduleModalOpen}
          onClose={() => setModuleModalOpen(false)}
          onSuccess={() => {
            triggerToast("Module access and roles updated successfully.");
            fetchUsersDirectory();
          }}
          user={moduleModalUser}
          moduleRoles={moduleRoles}
          departments={departments}
          designProjects={designProjects}
          designTowers={designTowers}
          auditProjects={auditProjects}
          isCallerSuperAdmin={Boolean(isSuperAdmin || serverIsSuperAdmin)}
        />
      </div>
    </div>
  );
}

