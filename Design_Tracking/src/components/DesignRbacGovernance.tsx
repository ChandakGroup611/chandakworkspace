"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import { 
  ShieldCheck, 
  ShieldAlert, 
  Key, 
  Users, 
  Building2, 
  Search, 
  CheckCircle2, 
  XCircle, 
  Edit3, 
  Trash2, 
  RefreshCw, 
  FileText, 
  Check, 
  Layers, 
  Globe, 
  Sparkles, 
  AlertCircle,
  Send,
  HelpCircle,
  Settings,
  X,
  UserCheck,
  Briefcase,
  Sliders,
  ChevronRight,
  Copy,
  Download,
  Shield,
  Plus,
  Play,
  Target,
  FolderTree,
  Calendar,
  LineChart,
  BookOpen
} from "lucide-react";
import { 
  DesignMasterStore, 
  MasterStoreState,
  STANDARD_DESIGN_ROLES
} from "../services/designMasterStore";
import { 
  DesignWorkspaceUser, 
  DesignUserAccessRecord, 
  DesignRoleCode, 
  DesignRoleDefinition,
  DesignTicketAccessScope,
  DesignProjectAccessType, 
  DesignRbacPolicy,
  ProjectMaster 
} from "../types/masterTypes";
import { 
  fetchDesignWorkspaceUsersAction, 
  saveDesignUserAccessAction, 
  deleteDesignUserAccessAction,
  fetchDesignAccessAuditAction,
  toggleUserDesignModuleAccessAction,
  saveRbacPoliciesAction,
  fetchRbacPoliciesAction,
  saveSingleDesignRbacPolicyAction
} from "@/lib/actions/designTracking";
import { useConfirmDialog } from "@/components/ui/useConfirmDialog";
import { resetTwoFactorAction } from "@/lib/actions/two-factor-admin";
import { TransactionFormLayout } from "./DesignTransactionLayout";
import { EmptyState } from "@/components/ui/feedback/States";

// Clean badge colors
const ROLE_BADGE_COLORS = [
  { id: "amber", label: "Amber", class: "bg-warning-soft text-warning-text border-warning-border" },
  { id: "indigo", label: "Indigo", class: "bg-surface text-accent-soft-text dark:text-muted-foreground border-border" },
  { id: "blue", label: "Sky Blue", class: "bg-info-soft text-info-text border-info-border" },
  { id: "emerald", label: "Emerald", class: "bg-success-soft text-success-text border-success-border" },
  { id: "cyan", label: "Cyan", class: "bg-surface text-accent-soft-text dark:text-muted-foreground border-border" },
  { id: "orange", label: "Orange", class: "bg-warning-soft text-warning-text border-warning-border" },
  { id: "purple", label: "Purple", class: "bg-surface text-accent-soft-text dark:text-muted-foreground border-border" },
  { id: "slate", label: "Slate", class: "bg-sunken text-subtle border-border" },
  { id: "rose", label: "Rose", class: "bg-danger-soft text-danger-text border-danger-border" }
];

const TICKET_SCOPE_OPTIONS: Array<{ value: DesignTicketAccessScope; label: string }> = [
  { value: "ALL", label: "All items (global)" },
  { value: "ASSIGNED_ONLY", label: "Assigned to me / consultant" },
  { value: "CREATED_ONLY", label: "Created by me only" },
  { value: "PROJECT_ONLY", label: "Project scoped" },
  { value: "DEPARTMENT_ONLY", label: "Department Scoped" },
  { value: "NONE", label: "No access" }
];

type FunctionalModuleCode = Exclude<DesignRbacPolicy["module"], "ALL">;

const MODULE_LIST: Array<{ code: FunctionalModuleCode; label: string; icon: any }> = [
  { code: "BUILDING_MATRIX", label: "Building section matrix", icon: Building2 },
  { code: "DESIGN_MATRIX", label: "Tender matrix", icon: Layers },
  { code: "DMS", label: "DMS folders", icon: FolderTree },
  { code: "LOOK_AHEAD", label: "Look-Ahead Forecast", icon: Sparkles },
  { code: "LIAISON", label: "Statutory Liaisoning", icon: ShieldCheck },
  { code: "STAGES", label: "Design stages roadmap", icon: Calendar },
  { code: "DRAWINGS", label: "Drawing Register", icon: FileText },
  { code: "TRANSMITTALS", label: "Transmittals & GFC handover", icon: Send },
  { code: "RFIS", label: "RFI & site queries (tickets)", icon: HelpCircle },
  { code: "CONSULTANTS", label: "Consultant Directory", icon: Users },
  { code: "REPORTS", label: "Design reports & analytics", icon: LineChart },
  { code: "LEARNING", label: "Learning & lifecycle guide", icon: BookOpen },
  { code: "MASTERS", label: "Masters Setup", icon: Settings }
];

interface ModulePermRow {
  module: FunctionalModuleCode;
  canCreate: boolean;
  canRead: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canApprove: boolean;
  canExport: boolean;
  ticketAccessScope: DesignTicketAccessScope;
}

const DEFAULT_MODULE_PERMS: Record<FunctionalModuleCode, ModulePermRow> = {
  BUILDING_MATRIX: { module: "BUILDING_MATRIX", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  DESIGN_MATRIX: { module: "DESIGN_MATRIX", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  DMS: { module: "DMS", canCreate: true, canRead: true, canUpdate: true, canDelete: true, canApprove: true, canExport: true, ticketAccessScope: "ALL" },
  LOOK_AHEAD: { module: "LOOK_AHEAD", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  LIAISON: { module: "LIAISON", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  STAGES: { module: "STAGES", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  DRAWINGS: { module: "DRAWINGS", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: true, canExport: true, ticketAccessScope: "ALL" },
  TRANSMITTALS: { module: "TRANSMITTALS", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  RFIS: { module: "RFIS", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: true, canExport: true, ticketAccessScope: "ASSIGNED_ONLY" },
  CONSULTANTS: { module: "CONSULTANTS", canCreate: true, canRead: true, canUpdate: true, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  REPORTS: { module: "REPORTS", canCreate: false, canRead: true, canUpdate: false, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" },
  LEARNING: { module: "LEARNING", canCreate: false, canRead: true, canUpdate: false, canDelete: false, canApprove: false, canExport: false, ticketAccessScope: "ALL" },
  MASTERS: { module: "MASTERS", canCreate: true, canRead: true, canUpdate: true, canDelete: true, canApprove: false, canExport: true, ticketAccessScope: "NONE" }
};

export const DesignRbacGovernance: React.FC = () => {
  const [askConfirm, confirmDialog] = useConfirmDialog();
  const [storeState, setStoreState] = useState<MasterStoreState>(DesignMasterStore.getState());
  const [workspaceUsers, setWorkspaceUsers] = useState<DesignWorkspaceUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Active View Tabs
  const [activeTab, setActiveTab] = useState<"ROLES_BUILDER" | "PERSONNEL" | "POLICY_MATRIX" | "SIMULATOR">("PERSONNEL");

  // Filters for Personnel Tab
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [scopeFilter, setScopeFilter] = useState<string>("ALL");
  const [moduleAccessFilter, setModuleAccessFilter] = useState<string>("ALL");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [projectFilter, setProjectFilter] = useState<string>("ALL");
  const [subProjectFilter, setSubProjectFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [grantUserId, setGrantUserId] = useState<string>("");
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Slide-Over Permission Drawer state (User-wise)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [drawerUserId, setDrawerUserId] = useState<string>("");
  const [drawerDesignRole, setDrawerDesignRole] = useState<DesignRoleCode>("DESIGN_COORDINATOR");
  const [drawerProjectAccessType, setDrawerProjectAccessType] = useState<DesignProjectAccessType>("ALL");
  const [drawerAssignedProjectIds, setDrawerAssignedProjectIds] = useState<string[]>([]);
  const [drawerAssignedSubProjectIds, setDrawerAssignedSubProjectIds] = useState<string[]>([]);
  const [drawerProjectSearch, setDrawerProjectSearch] = useState("");
  const [drawerTicketScope, setDrawerTicketScope] = useState<DesignTicketAccessScope>("ALL");
  
  // Drawer Granular permissions
  const [permMatrixEdit, setPermMatrixEdit] = useState(true);
  const [permDrawingsUpload, setPermDrawingsUpload] = useState(true);
  const [permGfcApproval, setPermGfcApproval] = useState(false);
  const [permTransmittalsCreate, setPermTransmittalsCreate] = useState(true);
  const [permRfisManage, setPermRfisManage] = useState(true);
  const [permMastersManage, setPermMastersManage] = useState(false);

  // Dynamic Role Management
  const [selectedBuilderRoleCode, setSelectedBuilderRoleCode] = useState<string>("DESIGN_ADMIN");
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"CREATE" | "EDIT" | "CLONE">("CREATE");
  const [roleToDelete, setRoleToDelete] = useState<DesignRoleDefinition | null>(null);

  // All-in-One Role Form State
  const [roleFormCode, setRoleFormCode] = useState("");
  const [roleFormLabel, setRoleFormLabel] = useState("");
  const [roleFormDesc, setRoleFormDesc] = useState("");
  const [roleFormBadgeColor, setRoleFormBadgeColor] = useState(ROLE_BADGE_COLORS[1].class);
  const [roleFormModules, setRoleFormModules] = useState<Record<FunctionalModuleCode, ModulePermRow>>(DEFAULT_MODULE_PERMS);
  const [roleFormProjectType, setRoleFormProjectType] = useState<DesignProjectAccessType>("ALL");
  const [roleFormProjectIds, setRoleFormProjectIds] = useState<string[]>([]);
  const [roleFormProjectSearch, setRoleFormProjectSearch] = useState("");
  const [roleFormAssignedUserIds, setRoleFormAssignedUserIds] = useState<string[]>([]);
  const [roleFormUserSearch, setRoleFormUserSearch] = useState("");

  // Policy Matrix State
  const [matrixRole, setMatrixRole] = useState<string>("DESIGN_COORDINATOR");
  const [matrixProject, setMatrixProject] = useState<string>("ALL");
  const [policyRecords, setPolicyRecords] = useState<DesignRbacPolicy[]>(() => DesignMasterStore.getRbacPolicies());
  const [isSavingPolicies, setIsSavingPolicies] = useState(false);

  // Permission Simulator State
  const [simUserId, setSimUserId] = useState<string>("");
  const [simProjectId, setSimProjectId] = useState<string>("ALL");
  const [simModule, setSimModule] = useState<DesignRbacPolicy["module"]>("RFIS");
  const [simIsAssignee, setSimIsAssignee] = useState(false);
  const [simIsCreator, setSimIsCreator] = useState(false);

  // Subscribe to store
  useEffect(() => {
    const unsubscribe = DesignMasterStore.subscribe(() => {
      setStoreState({ ...DesignMasterStore.getState() });
      setPolicyRecords(DesignMasterStore.getRbacPolicies());
    });
    return () => unsubscribe();
  }, []);

  // Fetch workspace users & RBAC policies
  const loadWorkspaceUsers = async () => {
    setIsLoading(true);
    try {
      const [usersRes, policiesRes] = await Promise.all([
        fetchDesignWorkspaceUsersAction(),
        fetchRbacPoliciesAction()
      ]);

      if (usersRes.success && usersRes.users) {
        setWorkspaceUsers(usersRes.users);
        const accessRecords = usersRes.users
          .filter(u => !!u.designAccess)
          .map(u => u.designAccess!);
        if (accessRecords.length > 0) {
          DesignMasterStore.saveBulkUserAccess(accessRecords);
        }
      } else {
        const storeAccess = DesignMasterStore.getUserAccessList();
        const fallbackUsers: DesignWorkspaceUser[] = storeAccess.map(a => ({
          id: a.userId,
          fullName: `Personnel (${a.userId.slice(0, 8)})`,
          email: `${a.userId}@chandakgroup.com`,
          isActive: true,
          hasModuleAccess: true,
          designAccess: a
        }));
        setWorkspaceUsers(fallbackUsers);
      }

      if (policiesRes.success && policiesRes.policies) {
        setPolicyRecords(policiesRes.policies);
        DesignMasterStore.bulkSaveRbacPolicies(policiesRes.policies);
      }
    } catch (err: any) {
      console.warn("Could not fetch workspace users or policies:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspaceUsers();
  }, []);

  const allRoles = useMemo(() => {
    return DesignMasterStore.getRoles();
  }, [storeState.customRoles]);

  const roleMap = useMemo(() => {
    return new Map(allRoles.map(r => [r.code, r]));
  }, [allRoles]);

  const projects = storeState.projects || [];
  const projectMap = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    workspaceUsers.forEach(u => {
      if (u.departmentName) set.add(u.departmentName);
    });
    return Array.from(set).sort();
  }, [workspaceUsers]);

  const mergedUsers = useMemo(() => {
    const storeAccessMap = new Map(DesignMasterStore.getUserAccessList().map(a => [a.userId, a]));
    return workspaceUsers.map(u => {
      const localAccess = storeAccessMap.get(u.id);
      const effectiveAccess = localAccess || u.designAccess;
      return {
        ...u,
        hasModuleAccess: u.hasModuleAccess || !!effectiveAccess,
        designAccess: effectiveAccess
      };
    });
  }, [workspaceUsers, storeState.userAccessList]);

  const selectedDrawerUser = useMemo(() => {
    return mergedUsers.find(u => u.id === drawerUserId);
  }, [mergedUsers, drawerUserId]);

  useEffect(() => {
    if (!simUserId && mergedUsers.length > 0) {
      setSimUserId(mergedUsers[0].id);
    }
  }, [mergedUsers, simUserId]);

  const filteredUsers = useMemo(() => {
    return mergedUsers.filter(u => {
      // Users & Access lists only users granted Design & Tracking access (or revoked from it)
      if (!u.hasModuleAccess && u.inviteStatus !== "REVOKED") return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = u.fullName.toLowerCase().includes(q);
        const matchEmail = u.email.toLowerCase().includes(q);
        const matchDept = u.departmentName?.toLowerCase().includes(q);
        const matchDesig = u.designationName?.toLowerCase().includes(q);
        const matchCode = u.userCode?.toLowerCase().includes(q);
        if (!matchName && !matchEmail && !matchDept && !matchDesig && !matchCode) return false;
      }

      if (roleFilter !== "ALL") {
        if (roleFilter === "UNASSIGNED") {
          if (u.designAccess?.designRole) return false;
        } else {
          if (u.designAccess?.designRole !== roleFilter) return false;
        }
      }

      if (scopeFilter !== "ALL") {
        if (scopeFilter === "GLOBAL") {
          if (u.designAccess?.projectAccessType !== "ALL") return false;
        } else if (scopeFilter === "SPECIFIC") {
          if (u.designAccess?.projectAccessType !== "SPECIFIC") return false;
        } else if (scopeFilter === "UNASSIGNED") {
          if (u.designAccess) return false;
        }
      }

      if (moduleAccessFilter !== "ALL") {
        if (moduleAccessFilter === "ENABLED" && !u.hasModuleAccess) return false;
        if (moduleAccessFilter === "RESTRICTED" && u.hasModuleAccess) return false;
      }

      if (deptFilter !== "ALL" && u.departmentName !== deptFilter) return false;
      if (statusFilter !== "ALL" && (u.inviteStatus || "ACTIVE") !== statusFilter) return false;
      if (projectFilter !== "ALL") {
        if (u.designAccess?.projectAccessType === "SPECIFIC" && !(u.designAccess.assignedProjectIds || []).includes(projectFilter)) {
          return false;
        }
      }
      if (subProjectFilter !== "ALL") {
        const subs = u.designAccess?.assignedSubProjectIds || [];
        if (subs.length > 0 && !subs.includes(subProjectFilter)) return false;
      }

      return true;
    });
  }, [mergedUsers, searchQuery, roleFilter, scopeFilter, moduleAccessFilter, deptFilter, statusFilter, projectFilter, subProjectFilter]);

  const totalPersonnel = mergedUsers.length;
  const activeTrackingUsers = mergedUsers.filter(u => u.hasModuleAccess).length;
  const specificScopeUsers = mergedUsers.filter(u => u.designAccess?.projectAccessType === "SPECIFIC").length;

  // Selected Role in Builder
  const currentBuilderRole = useMemo(() => {
    return roleMap.get(selectedBuilderRoleCode) || allRoles[0];
  }, [roleMap, selectedBuilderRoleCode, allRoles]);

  // Role Modal Handlers
  const handleOpenCreateRole = () => {
    setModalMode("CREATE");
    setRoleFormCode("");
    setRoleFormLabel("");
    setRoleFormDesc("");
    setRoleFormBadgeColor(ROLE_BADGE_COLORS[1].class);
    setRoleFormModules(JSON.parse(JSON.stringify(DEFAULT_MODULE_PERMS)));
    setRoleFormProjectType("ALL");
    setRoleFormProjectIds([]);
    setRoleFormProjectSearch("");
    setRoleFormAssignedUserIds([]);
    setRoleFormUserSearch("");
    setIsRoleModalOpen(true);
  };

  const handleOpenEditRole = (role: DesignRoleDefinition) => {
    setModalMode("EDIT");
    setRoleFormCode(role.code);
    setRoleFormLabel(role.label);
    setRoleFormDesc(role.description || "");
    setRoleFormBadgeColor(role.badgeColor || ROLE_BADGE_COLORS[1].class);

    // Populate module permissions from existing policies
    const policies = DesignMasterStore.getRbacPolicies().filter(p => p.roleCode === role.code && p.projectId === "ALL");
    const modMap: Record<FunctionalModuleCode, ModulePermRow> = JSON.parse(JSON.stringify(DEFAULT_MODULE_PERMS));

    policies.forEach(p => {
      if (p.module !== "ALL" && modMap[p.module as FunctionalModuleCode]) {
        modMap[p.module as FunctionalModuleCode] = {
          module: p.module as FunctionalModuleCode,
          canCreate: p.canCreate,
          canRead: p.canRead,
          canUpdate: p.canUpdate,
          canDelete: p.canDelete,
          canApprove: !!p.canApprove,
          canExport: !!p.canExport,
          ticketAccessScope: p.ticketAccessScope || role.ticketAccessScope || "ALL"
        };
      }
    });
    setRoleFormModules(modMap);

    // Find users currently assigned this role
    const assignedUsers = mergedUsers.filter(u => u.designAccess?.designRole === role.code);
    const assignedIds = assignedUsers.map(u => u.id);
    setRoleFormAssignedUserIds(assignedIds);

    // If assigned users share specific project scope, reflect it
    const specificScopeUser = assignedUsers.find(u => u.designAccess?.projectAccessType === "SPECIFIC");
    if (specificScopeUser?.designAccess?.assignedProjectIds) {
      setRoleFormProjectType("SPECIFIC");
      setRoleFormProjectIds(specificScopeUser.designAccess.assignedProjectIds);
    } else {
      setRoleFormProjectType("ALL");
      setRoleFormProjectIds([]);
    }

    setRoleFormProjectSearch("");
    setRoleFormUserSearch("");
    setIsRoleModalOpen(true);
  };

  const handleOpenCloneRole = (role: DesignRoleDefinition) => {
    setModalMode("CLONE");
    setRoleFormCode(`${role.code}_COPY`);
    setRoleFormLabel(`${role.label} (Copy)`);
    setRoleFormDesc(`Cloned from ${role.label}. ${role.description || ""}`);
    setRoleFormBadgeColor(ROLE_BADGE_COLORS[6].class);

    const policies = DesignMasterStore.getRbacPolicies().filter(p => p.roleCode === role.code && p.projectId === "ALL");
    const modMap: Record<FunctionalModuleCode, ModulePermRow> = JSON.parse(JSON.stringify(DEFAULT_MODULE_PERMS));
    policies.forEach(p => {
      if (p.module !== "ALL" && modMap[p.module as FunctionalModuleCode]) {
        modMap[p.module as FunctionalModuleCode] = {
          module: p.module as FunctionalModuleCode,
          canCreate: p.canCreate,
          canRead: p.canRead,
          canUpdate: p.canUpdate,
          canDelete: p.canDelete,
          canApprove: !!p.canApprove,
          canExport: !!p.canExport,
          ticketAccessScope: p.ticketAccessScope || role.ticketAccessScope || "ALL"
        };
      }
    });
    setRoleFormModules(modMap);
    setRoleFormProjectType("ALL");
    setRoleFormProjectIds([]);
    setRoleFormAssignedUserIds([]);
    setIsRoleModalOpen(true);
  };

  const handleApplyPreset = (preset: "READ_ONLY" | "FULL_ACCESS" | "CONSULTANT" | "SITE_ENGINEER") => {
    const next: Record<FunctionalModuleCode, ModulePermRow> = JSON.parse(JSON.stringify(roleFormModules));
    MODULE_LIST.forEach(m => {
      if (preset === "READ_ONLY") {
        next[m.code] = { module: m.code, canCreate: false, canRead: true, canUpdate: false, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "ALL" };
      } else if (preset === "FULL_ACCESS") {
        next[m.code] = { module: m.code, canCreate: true, canRead: true, canUpdate: true, canDelete: true, canApprove: true, canExport: true, ticketAccessScope: "ALL" };
      } else if (preset === "CONSULTANT") {
        const isRfi = m.code === "RFIS" || m.code === "DRAWINGS";
        next[m.code] = { module: m.code, canCreate: isRfi, canRead: true, canUpdate: isRfi, canDelete: false, canApprove: false, canExport: false, ticketAccessScope: "ASSIGNED_ONLY" };
      } else if (preset === "SITE_ENGINEER") {
        const isExec = m.code === "TRANSMITTALS" || m.code === "RFIS";
        next[m.code] = { module: m.code, canCreate: isExec, canRead: true, canUpdate: isExec, canDelete: false, canApprove: false, canExport: true, ticketAccessScope: "PROJECT_ONLY" };
      }
    });
    setRoleFormModules(next);
  };

  const handleSaveRoleModal = async () => {
    if (!roleFormLabel.trim()) {
      toast.error("Please enter a role name.");
      return;
    }
    const cleanCode = roleFormCode.trim() || roleFormLabel.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
    setIsSaving(true);

    try {
      let savedRole: DesignRoleDefinition;
      if (modalMode === "CREATE" || modalMode === "CLONE") {
        savedRole = DesignMasterStore.addCustomRole({
          code: cleanCode,
          label: roleFormLabel.trim(),
          description: roleFormDesc.trim(),
          badgeColor: roleFormBadgeColor,
          ticketAccessScope: roleFormModules.RFIS?.ticketAccessScope || "ASSIGNED_ONLY",
          defaultPermissions: {
            canMatrixEdit: roleFormModules.DESIGN_MATRIX?.canUpdate ?? true,
            canDrawingsUpload: roleFormModules.DRAWINGS?.canCreate ?? true,
            canDrawingsApproveGfc: roleFormModules.DRAWINGS?.canApprove ?? false,
            canTransmittalsCreate: roleFormModules.TRANSMITTALS?.canCreate ?? true,
            canRfisManage: roleFormModules.RFIS?.canUpdate ?? true,
            canMastersManage: roleFormModules.MASTERS?.canUpdate ?? false
          }
        });
      } else {
        savedRole = DesignMasterStore.updateCustomRole(cleanCode, {
          label: roleFormLabel.trim(),
          description: roleFormDesc.trim(),
          badgeColor: roleFormBadgeColor,
          ticketAccessScope: roleFormModules.RFIS?.ticketAccessScope || "ASSIGNED_ONLY",
          defaultPermissions: {
            canMatrixEdit: roleFormModules.DESIGN_MATRIX?.canUpdate ?? true,
            canDrawingsUpload: roleFormModules.DRAWINGS?.canCreate ?? true,
            canDrawingsApproveGfc: roleFormModules.DRAWINGS?.canApprove ?? false,
            canTransmittalsCreate: roleFormModules.TRANSMITTALS?.canCreate ?? true,
            canRfisManage: roleFormModules.RFIS?.canUpdate ?? true,
            canMastersManage: roleFormModules.MASTERS?.canUpdate ?? false
          }
        });
      }

      // Save all module policies
      const policiesToSave: DesignRbacPolicy[] = MODULE_LIST.map(m => {
        const conf = roleFormModules[m.code] || DEFAULT_MODULE_PERMS[m.code];
        return {
          id: `rbac-${cleanCode.toLowerCase()}-all-${m.code.toLowerCase()}`,
          roleCode: cleanCode,
          roleName: savedRole.label,
          projectId: "ALL",
          projectName: "All Development Projects",
          module: m.code,
          canCreate: conf.canCreate,
          canRead: conf.canRead,
          canUpdate: conf.canUpdate,
          canDelete: conf.canDelete,
          canApprove: conf.canApprove,
          canExport: conf.canExport,
          ticketAccessScope: conf.ticketAccessScope,
          updatedAt: new Date().toISOString()
        };
      });

      policiesToSave.forEach(p => DesignMasterStore.saveRbacPolicy(p));
      await saveRbacPoliciesAction(policiesToSave);

      // Assign selected users
      if (roleFormAssignedUserIds.length > 0) {
        for (const uId of roleFormAssignedUserIds) {
          const userPayload = {
            userId: uId,
            designRole: cleanCode as DesignRoleCode,
            projectAccessType: roleFormProjectType,
            assignedProjectIds: roleFormProjectType === "SPECIFIC" ? roleFormProjectIds : [],
            canMatrixEdit: roleFormModules.DESIGN_MATRIX?.canUpdate ?? true,
            canDrawingsUpload: roleFormModules.DRAWINGS?.canCreate ?? true,
            canDrawingsApproveGfc: roleFormModules.DRAWINGS?.canApprove ?? false,
            canTransmittalsCreate: roleFormModules.TRANSMITTALS?.canCreate ?? true,
            canRfisManage: roleFormModules.RFIS?.canUpdate ?? true,
            canMastersManage: roleFormModules.MASTERS?.canUpdate ?? false,
            ticketAccessScope: roleFormModules.RFIS?.ticketAccessScope || "ALL",
            updatedBy: "Design Administrator"
          };
          DesignMasterStore.saveUserAccess(userPayload);
          await saveDesignUserAccessAction(userPayload);
        }
      }

      setSelectedBuilderRoleCode(cleanCode);
      setIsRoleModalOpen(false);
      setFeedbackMessage({
        type: "success",
        text: `Role '${savedRole.label}' and its module permissions saved successfully.`
      });
      toast.success(`Role '${savedRole.label}' saved successfully!`);
      loadWorkspaceUsers();
    } catch (err: any) {
      toast.error(err.message || "Failed to save role");
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDeleteRole = () => {
    if (!roleToDelete) return;
    try {
      DesignMasterStore.deleteCustomRole(roleToDelete.code);
      setSelectedBuilderRoleCode("DESIGN_ADMIN");
      setFeedbackMessage({
        type: "success",
        text: `Role '${roleToDelete.label}' has been deleted.`
      });
      toast.success(`Role '${roleToDelete.label}' has been deleted.`);
      setRoleToDelete(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to delete role");
    }
  };

  // User Drawer Handlers
  const handleOpenDrawer = (user: DesignWorkspaceUser) => {
    setDrawerUserId(user.id);
    const access = user.designAccess;
    const assignedRole = access?.designRole || "DESIGN_COORDINATOR";
    setDrawerDesignRole(assignedRole);
    setDrawerProjectAccessType(access?.projectAccessType || "ALL");
    setDrawerAssignedProjectIds(access?.assignedProjectIds || []);
    setDrawerAssignedSubProjectIds(access?.assignedSubProjectIds || []);
    setDrawerProjectSearch("");
    setDrawerTicketScope(access?.ticketAccessScope || "ALL");

    if (access) {
      setPermMatrixEdit(access.canMatrixEdit);
      setPermDrawingsUpload(access.canDrawingsUpload);
      setPermGfcApproval(access.canDrawingsApproveGfc);
      setPermTransmittalsCreate(access.canTransmittalsCreate);
      setPermRfisManage(access.canRfisManage);
      setPermMastersManage(access.canMastersManage);
    } else {
      const def = roleMap.get(assignedRole)?.defaultPermissions;
      setPermMatrixEdit(def?.canMatrixEdit ?? true);
      setPermDrawingsUpload(def?.canDrawingsUpload ?? true);
      setPermGfcApproval(def?.canDrawingsApproveGfc ?? false);
      setPermTransmittalsCreate(def?.canTransmittalsCreate ?? true);
      setPermRfisManage(def?.canRfisManage ?? true);
      setPermMastersManage(def?.canMastersManage ?? false);
    }
    setIsDrawerOpen(true);
  };

  const handleSaveDrawerAccess = async () => {
    if (!drawerUserId) return;
    setIsSaving(true);
    try {
      const payload = {
        userId: drawerUserId,
        designRole: drawerDesignRole,
        projectAccessType: drawerProjectAccessType,
        assignedProjectIds: drawerProjectAccessType === "SPECIFIC" ? drawerAssignedProjectIds : [],
        assignedSubProjectIds: drawerProjectAccessType === "SPECIFIC" ? drawerAssignedSubProjectIds : [],
        canMatrixEdit: permMatrixEdit,
        canDrawingsUpload: permDrawingsUpload,
        canDrawingsApproveGfc: permGfcApproval,
        canTransmittalsCreate: permTransmittalsCreate,
        canRfisManage: permRfisManage,
        canMastersManage: permMastersManage,
        ticketAccessScope: drawerTicketScope,
        updatedBy: "Design Administrator"
      };

      DesignMasterStore.saveUserAccess(payload);
      const res = await saveDesignUserAccessAction(payload);
      if (res.success) {
        setFeedbackMessage({ type: "success", text: "User access updated successfully." });
        toast.success("User access permissions updated successfully!");
        setIsDrawerOpen(false);
        loadWorkspaceUsers();
      } else {
        setFeedbackMessage({ type: "error", text: res.error || "Failed to update." });
        toast.error(res.error || "Failed to update user access.");
      }
    } catch (err: any) {
      setFeedbackMessage({ type: "error", text: err.message });
      toast.error(err.message || "Failed to update user access.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleModuleAccess = async (user: DesignWorkspaceUser, e: React.MouseEvent) => {
    e.stopPropagation();
    const newStatus = !user.hasModuleAccess;
    setTogglingUserId(user.id);
    try {
      const res = await toggleUserDesignModuleAccessAction(user.id, newStatus);
      if (res.success) {
        if (!newStatus) {
          DesignMasterStore.deleteUserAccess(user.id);
        } else {
          DesignMasterStore.saveUserAccess({
            userId: user.id,
            designRole: "DESIGN_COORDINATOR",
            projectAccessType: "ALL",
            assignedProjectIds: [],
            canMatrixEdit: true,
            canDrawingsUpload: true,
            canDrawingsApproveGfc: false,
            canTransmittalsCreate: true,
            canRfisManage: true,
            canMastersManage: false,
            ticketAccessScope: "ALL"
          });
        }
        setFeedbackMessage({ type: "success", text: `${user.fullName} access ${newStatus ? "enabled" : "disabled"}.` });
        toast.success(`${user.fullName} access ${newStatus ? "enabled" : "disabled"}.`);
        loadWorkspaceUsers();
      }
    } catch (err: any) {
      setFeedbackMessage({ type: "error", text: err.message });
      toast.error(err.message || "Failed to toggle module access.");
    } finally {
      setTogglingUserId(null);
    }
  };

  // Policy Matrix Helper
  const getPolicy = (moduleCode: DesignRbacPolicy["module"]) => {
    const match = policyRecords.find(p => p.roleCode === matrixRole && p.projectId === matrixProject && p.module === moduleCode);
    if (match) return match;
    const fallback = policyRecords.find(p => p.roleCode === matrixRole && p.projectId === "ALL" && p.module === moduleCode);
    if (fallback) return fallback;

    const roleObj = roleMap.get(matrixRole);
    return {
      id: `rbac-${matrixRole.toLowerCase()}-${moduleCode.toLowerCase()}`,
      roleCode: matrixRole,
      roleName: roleObj?.label || matrixRole,
      projectId: matrixProject,
      projectName: matrixProject === "ALL" ? "All Development Projects" : (projectMap.get(matrixProject)?.name || matrixProject),
      module: moduleCode,
      canCreate: true,
      canRead: true,
      canUpdate: true,
      canDelete: false,
      canApprove: false,
      canExport: true,
      ticketAccessScope: roleObj?.ticketAccessScope || "ALL",
      updatedAt: new Date().toISOString()
    };
  };

  const handlePolicyToggle = (moduleCode: DesignRbacPolicy["module"], field: "canCreate" | "canRead" | "canUpdate" | "canDelete" | "canApprove" | "canExport") => {
    const current = getPolicy(moduleCode);
    const roleObj = roleMap.get(matrixRole);
    const updated: DesignRbacPolicy = {
      ...current,
      id: `rbac-${matrixRole.toLowerCase()}-${matrixProject.toLowerCase()}-${moduleCode.toLowerCase()}`,
      roleCode: matrixRole,
      roleName: roleObj?.label || matrixRole,
      projectId: matrixProject,
      projectName: matrixProject === "ALL" ? "All Development Projects" : (projectMap.get(matrixProject)?.name || matrixProject),
      [field]: !current[field],
      updatedAt: new Date().toISOString()
    };
    DesignMasterStore.saveRbacPolicy(updated);
    setPolicyRecords(DesignMasterStore.getRbacPolicies());

    // Instantly commit single toggle to Supabase Postgres in background
    saveSingleDesignRbacPolicyAction(updated).catch(err => {
      console.error("Failed to save design policy toggle to database:", err);
    });
  };

  const handlePolicyTicketScopeChange = (moduleCode: DesignRbacPolicy["module"], newScope: DesignTicketAccessScope) => {
    const current = getPolicy(moduleCode);
    const roleObj = roleMap.get(matrixRole);
    const updated: DesignRbacPolicy = {
      ...current,
      id: `rbac-${matrixRole.toLowerCase()}-${matrixProject.toLowerCase()}-${moduleCode.toLowerCase()}`,
      roleCode: matrixRole,
      roleName: roleObj?.label || matrixRole,
      projectId: matrixProject,
      projectName: matrixProject === "ALL" ? "All Development Projects" : (projectMap.get(matrixProject)?.name || matrixProject),
      ticketAccessScope: newScope,
      updatedAt: new Date().toISOString()
    };
    DesignMasterStore.saveRbacPolicy(updated);
    setPolicyRecords(DesignMasterStore.getRbacPolicies());

    // Instantly commit single scope change to Supabase Postgres in background
    saveSingleDesignRbacPolicyAction(updated).catch(err => {
      console.error("Failed to save design policy scope to database:", err);
    });
  };

  const handleSaveAllPolicies = async () => {
    setIsSavingPolicies(true);
    try {
      const allPolicies = DesignMasterStore.getRbacPolicies();
      await saveRbacPoliciesAction(allPolicies);
      setFeedbackMessage({ type: "success", text: `Policies committed successfully for ${roleMap.get(matrixRole)?.label || matrixRole}.` });
    } catch (err: any) {
      setFeedbackMessage({ type: "error", text: err.message });
    } finally {
      setIsSavingPolicies(false);
    }
  };

  return (
    <div className="w-full space-y-5 pb-12 animate-in fade-in duration-200">
      {confirmDialog}
      {!isRoleModalOpen && !isDrawerOpen && (
        <div className="space-y-5">
          {/* 1. Platform Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface border border-border rounded-lg p-4 sm:p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-accent-soft text-accent-soft-text flex items-center justify-center border border-border-active shrink-0">
            <Key className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading">
              Design & tracking RBAC governance
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadWorkspaceUsers}
            disabled={isLoading}
            className="px-3 py-2 text-xs font-semibold text-foreground bg-surface hover:bg-sunken border border-border rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-accent-soft-text" : ""}`} />
            <span>Sync</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreateRole}
            className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:bg-theme-btn-primary-secondary rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Create role</span>
          </button>
        </div>
      </div>

      {/* Toast */}
      {feedbackMessage && (
        <div className={`p-3.5 rounded-lg border flex items-center justify-between text-xs animate-in slide-in-from-top-2 duration-200 ${
          feedbackMessage.type === "success" 
            ? "bg-success-soft border-success-border text-success-text"
            : "bg-danger-soft border-danger-border text-danger-text"
        }`}>
          <div className="flex items-center gap-2">
            {feedbackMessage.type === "success" ? <CheckCircle2 className="h-4 w-4 text-success-text" /> : <AlertCircle className="h-4 w-4 text-danger-text" />}
            <span className="font-semibold">{feedbackMessage.text}</span>
          </div>
          <button aria-label="Close" type="button" onClick={() => setFeedbackMessage(null)} className="hover:opacity-75 p-1">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Tab Switcher */}
      <div className="border-b border-border flex items-center gap-2 overflow-x-auto custom-scrollbar">
        <button
          type="button"
          onClick={() => setActiveTab("ROLES_BUILDER")}
          className={`py-2.5 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "ROLES_BUILDER"
              ? "border-primary text-accent-soft-text bg-accent-soft rounded-t-lg"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <Shield className="h-4 w-4" />
          <span>Roles & permissions</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-surface text-muted font-semibold">
            {allRoles.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("PERSONNEL")}
          className={`py-2.5 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "PERSONNEL"
              ? "border-primary text-accent-soft-text bg-accent-soft rounded-t-lg"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Personnel directory</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-surface text-muted font-semibold">
            {filteredUsers.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("POLICY_MATRIX")}
          className={`py-2.5 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "POLICY_MATRIX"
              ? "border-primary text-accent-soft-text bg-accent-soft rounded-t-lg"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          <span>Policy matrix</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("SIMULATOR")}
          className={`py-2.5 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "SIMULATOR"
              ? "border-primary text-accent-soft-text bg-accent-soft rounded-t-lg"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <Play className="h-4 w-4" />
          <span>Permission tester</span>
        </button>
      </div>

      {/* ======================================================================= */}
      {/* TAB 1: ROLES & PERMISSIONS BUILDER                                      */}
      {/* ======================================================================= */}
      {activeTab === "ROLES_BUILDER" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Roles List */}
          <div className="lg:col-span-4 space-y-2">
            <div className="flex items-center justify-between px-1 mb-2">
              <span className="text-xs font-semibold text-muted">Defined roles</span>
              <button
                type="button"
                onClick={handleOpenCreateRole}
                className="text-xs font-semibold text-accent-soft-text hover:underline flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" /> New role
              </button>
            </div>

            <div className="space-y-1.5">
              {allRoles.map(role => {
                const isSelected = selectedBuilderRoleCode === role.code;
                const userCount = mergedUsers.filter(u => u.designAccess?.designRole === role.code).length;

                return (
                  <div
                    key={role.code}
                    onClick={() => setSelectedBuilderRoleCode(role.code)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                    className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? "bg-accent-soft border-border-active ring-1 ring-ring shadow-xs"
                        : "bg-surface border-border hover:border-border hover:bg-surface/80"
                    }`}
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground truncate">{role.label}</span>
                        {role.isSystem ? (
                          <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-sunken text-subtle border border-border">
                            System
                          </span>
                        ) : (
                          <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border ${role.badgeColor || "bg-surface text-accent-soft-text"}`}>
                            Custom
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-subtle truncate mt-0.5">{role.code}</p>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-muted shrink-0">
                      <Users className="h-3.5 w-3.5" />
                      <span className="font-semibold">{userCount}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Selected Role Overview & Permissions */}
          <div className="lg:col-span-8 space-y-4">
            {currentBuilderRole && (
              <div className="bg-surface border border-border rounded-lg p-5 shadow-xs space-y-5">
                {/* Role Header & Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-semibold text-foreground">{currentBuilderRole.label}</h2>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${currentBuilderRole.badgeColor || "bg-surface text-accent-soft-text"}`}>
                        {currentBuilderRole.code}
                      </span>
                    </div>
                    {currentBuilderRole.description && (
                      <p className="text-xs text-muted">{currentBuilderRole.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenCloneRole(currentBuilderRole)}
                      className="px-3 py-1.5 text-xs font-semibold text-foreground bg-surface hover:bg-sunken border border-border rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                      title="Clone role into a new custom role"
                    >
                      <Copy className="h-3.5 w-3.5 text-accent-soft-text" />
                      <span>Clone</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditRole(currentBuilderRole)}
                      className="px-3 py-1.5 text-xs font-semibold text-foreground bg-surface hover:bg-sunken border border-border rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-warning-text" />
                      <span>Edit</span>
                    </button>

                    {!currentBuilderRole.isSystem && (
                      <button aria-label="Delete custom role"
                        type="button"
                        onClick={() => setRoleToDelete(currentBuilderRole)}
                        className="p-1.5 text-xs text-danger-text hover:bg-danger-soft rounded-lg transition-all cursor-pointer"
                        title="Delete custom role"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Module Permissions Matrix */}
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-foreground">Module permissions & ticket scopes</span>
                  <div className="border border-border rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-sunken border-b border-border text-[11px] font-semibold text-muted">
                          <th className="py-2.5 px-3">Module</th>
                          <th className="py-2.5 px-2 text-center">View</th>
                          <th className="py-2.5 px-2 text-center">Create</th>
                          <th className="py-2.5 px-2 text-center">Edit</th>
                          <th className="py-2.5 px-2 text-center">Delete</th>
                          <th className="py-2.5 px-2 text-center">Approve</th>
                          <th className="py-2.5 px-2 text-center">Export</th>
                          <th className="py-2.5 px-3">Ticket scope</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {MODULE_LIST.map(m => {
                          const pol = policyRecords.find(p => p.roleCode === currentBuilderRole.code && p.projectId === "ALL" && p.module === m.code);
                          const canR = pol ? pol.canRead : true;
                          const canC = pol ? pol.canCreate : false;
                          const canU = pol ? pol.canUpdate : false;
                          const canD = pol ? pol.canDelete : false;
                          const canA = pol ? !!pol.canApprove : false;
                          const canE = pol ? !!pol.canExport : true;
                          const tScope = pol?.ticketAccessScope || currentBuilderRole.ticketAccessScope || "ALL";

                          return (
                            <tr key={m.code} className="hover:bg-sunken">
                              <td className="py-2.5 px-3 font-semibold text-foreground flex items-center gap-2">
                                <m.icon className="h-3.5 w-3.5 text-muted" />
                                <span>{m.label}</span>
                              </td>
                              <td className="py-2.5 px-2 text-center">{canR ? <Check className="h-3.5 w-3.5 text-success-text mx-auto" /> : <X className="h-3.5 w-3.5 text-muted mx-auto" />}</td>
                              <td className="py-2.5 px-2 text-center">{canC ? <Check className="h-3.5 w-3.5 text-success-text mx-auto" /> : <X className="h-3.5 w-3.5 text-muted mx-auto" />}</td>
                              <td className="py-2.5 px-2 text-center">{canU ? <Check className="h-3.5 w-3.5 text-success-text mx-auto" /> : <X className="h-3.5 w-3.5 text-muted mx-auto" />}</td>
                              <td className="py-2.5 px-2 text-center">{canD ? <Check className="h-3.5 w-3.5 text-success-text mx-auto" /> : <X className="h-3.5 w-3.5 text-muted mx-auto" />}</td>
                              <td className="py-2.5 px-2 text-center">{canA ? <Check className="h-3.5 w-3.5 text-success-text mx-auto" /> : <X className="h-3.5 w-3.5 text-muted mx-auto" />}</td>
                              <td className="py-2.5 px-2 text-center">{canE ? <Check className="h-3.5 w-3.5 text-success-text mx-auto" /> : <X className="h-3.5 w-3.5 text-muted mx-auto" />}</td>
                              <td className="py-2.5 px-3">
                                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                                  tScope === "ALL" ? "bg-info-soft text-info-text" :
                                  tScope === "ASSIGNED_ONLY" ? "bg-warning-soft text-warning-text" :
                                  tScope === "NONE" ? "bg-danger-soft text-danger-text" :
                                  "bg-surface text-accent-soft-text"
                                }`}>
                                  {TICKET_SCOPE_OPTIONS.find(o => o.value === tScope)?.label || tScope}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Assigned Users List */}
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      Assigned personnel ({mergedUsers.filter(u => u.designAccess?.designRole === currentBuilderRole.code).length})
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {mergedUsers.filter(u => u.designAccess?.designRole === currentBuilderRole.code).length === 0 ? (
                      <p className="text-xs text-muted italic">No personnel currently assigned to this role.</p>
                    ) : (
                      mergedUsers.filter(u => u.designAccess?.designRole === currentBuilderRole.code).map(u => (
                        <div key={u.id} className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface border border-border text-xs font-semibold">
                          <span className="text-foreground">{u.fullName}</span>
                          <span className="text-[11px] text-muted font-normal">({u.designAccess?.projectAccessType === "SPECIFIC" ? "Specific Projects" : "Global"})</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* TAB 2: PERSONNEL DIRECTORY                                              */}
      {/* ======================================================================= */}
      {activeTab === "PERSONNEL" && (
        <div className="space-y-4">
          {/* Grant Existing User / Central Invite Bar */}
          <div className="bg-surface border border-border rounded-lg p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full flex-1">
              <select
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                aria-label="Select existing Workspace user"
                className="text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground w-full sm:w-auto sm:min-w-56 max-w-full min-w-0"
              >
                <option value="">Grant access to existing Workspace user…</option>
                {mergedUsers
                  .filter((u) => !u.hasModuleAccess && u.isActive)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.email})
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!grantUserId}
                onClick={() => {
                  const target = mergedUsers.find((u) => u.id === grantUserId);
                  if (target) {
                    handleOpenDrawer(target);
                    setGrantUserId("");
                  }
                }}
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground disabled:opacity-50 cursor-pointer"
              >
                Grant &amp; Configure
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await fetchDesignAccessAuditAction();
                  if (res.success) setAuditLogs(res.logs || []);
                  setAuditOpen((o) => !o);
                }}
                className="px-3 py-2 text-xs font-semibold rounded-lg border border-border bg-surface hover:bg-sunken cursor-pointer"
              >
                {auditOpen ? "Hide Access History" : "Access History"}
              </button>
              <Link
                href="/users"
                className="px-3 py-2 text-xs font-semibold rounded-lg border border-border bg-surface hover:bg-sunken"
              >
                Invite via Central Workspace
              </Link>
            </div>
          </div>

          {auditOpen && (
            <div className="bg-surface border border-border rounded-lg p-3.5 space-y-2 max-h-60 overflow-y-auto text-xs">
              <div className="font-semibold text-foreground">Design &amp; Tracking Access Audit History</div>
              {auditLogs.length === 0 ? (
                <p className="text-muted-foreground">No access audit events recorded yet.</p>
              ) : (
                auditLogs.map((l) => (
                  <div key={l.id} className="p-2 rounded border border-border bg-sunken/40 flex flex-wrap justify-between gap-2">
                    <span>
                      <strong>{l.operation}</strong> &bull; {l.userName} (by {l.performedByName})
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(l.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="bg-surface border border-border rounded-lg p-3.5 shadow-2xs flex flex-col gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted pointer-events-none" />
              <input
                type="text"
                placeholder="Search by name, employee ID, email, department…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 text-xs bg-background border border-border rounded-lg focus:outline-none text-foreground"
              />
              {searchQuery && (
                <button aria-label="Close" type="button" onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none cursor-pointer"
              >
                <option value="ALL">All roles</option>
                {allRoles.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
              </select>

              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none cursor-pointer"
              >
                <option value="ALL">All departments</option>
                {Array.from(new Set(mergedUsers.map(u => u.departmentName).filter(Boolean) as string[])).sort().map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>

              <select
                value={projectFilter}
                onChange={(e) => { setProjectFilter(e.target.value); setSubProjectFilter("ALL"); }}
                className="text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none cursor-pointer"
              >
                <option value="ALL">All projects</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>

              <select
                value={subProjectFilter}
                onChange={(e) => setSubProjectFilter(e.target.value)}
                className="text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none cursor-pointer"
              >
                <option value="ALL">All sub-projects</option>
                {storeState.towers
                  .filter(t => projectFilter === "ALL" || t.projectId === projectFilter)
                  .map(t => <option key={t.id} value={t.id}>{t.towerName}</option>)}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none cursor-pointer"
              >
                <option value="ALL">All statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="PENDING_INVITE">Pending Invite</option>
                <option value="DEACTIVATED">Deactivated</option>
                <option value="REVOKED">Revoked</option>
              </select>
            </div>
          </div>

          <div className="bg-surface border border-border rounded-lg shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-sunken border-b border-border text-[11px] font-semibold text-muted">
                  <th className="py-3 px-4">Personnel</th>
                  <th className="py-3 px-3">Department</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Project &amp; Sub-project Scope</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Assigned</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-0"><EmptyState compact kind="no-results" title="No Design & Tracking users found" /></td>
                  </tr>
                ) : (
                  filteredUsers.map(user => {
                    const access = user.designAccess;
                    const roleMeta = access?.designRole ? roleMap.get(access.designRole) : null;
                    const towerById = new Map(storeState.towers.map(t => [t.id, t.towerName]));

                    return (
                      <tr key={user.id} className="hover:bg-sunken">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-foreground">{user.fullName}</div>
                          <div className="text-[11px] text-muted">{user.email} {user.userCode ? `• ${user.userCode}` : ""}</div>
                        </td>
                        <td className="py-3 px-3 text-muted-foreground">{user.departmentName || "—"}</td>
                        <td className="py-3 px-3">
                          {roleMeta ? (
                            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${roleMeta.badgeColor || "bg-surface text-accent-soft-text"}`}>
                              {roleMeta.label}
                            </span>
                          ) : (
                            <span className="text-muted text-[11px]">Unassigned</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {access?.projectAccessType === "SPECIFIC" ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-warning-soft text-warning-text border border-warning-border">
                                <Building2 className="h-3 w-3 shrink-0" />
                                <span className="max-w-[180px] truncate">
                                  {access.assignedProjectIds?.length
                                    ? access.assignedProjectIds.map(pid => projectMap.get(pid)?.name || pid).join(", ")
                                    : "No Projects"}
                                </span>
                              </span>
                              {(access.assignedSubProjectIds || []).length > 0 && (
                                <div className="text-xs text-muted-foreground truncate max-w-[200px]">
                                  Sub: {access.assignedSubProjectIds!.map(sid => towerById.get(sid) || sid).join(", ")}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-success-soft text-success-text border border-success-border">
                              <ShieldCheck className="h-3 w-3 shrink-0" />
                              <span>All Projects</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded-full border text-xs font-semibold ${
                            user.inviteStatus === "ACTIVE"
                              ? "bg-success-soft text-success-text border-success-border"
                              : user.inviteStatus === "PENDING_INVITE"
                              ? "bg-warning-soft text-warning-text border-warning-border"
                              : "bg-danger-soft text-danger-text border-danger-border"
                          }`}>
                            {user.inviteStatus === "PENDING_INVITE"
                              ? "Pending Invite"
                              : user.inviteStatus === "DEACTIVATED"
                              ? "Deactivated"
                              : user.inviteStatus === "REVOKED"
                              ? "Revoked"
                              : "Active"}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-[11px] text-muted-foreground">
                          <div>{user.assignedAt ? new Date(user.assignedAt).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }) : "—"}</div>
                          {user.assignedByName && <div className="text-xs">by {user.assignedByName}</div>}
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDrawer(user)}
                            className="px-2.5 py-1 text-xs font-semibold text-foreground bg-surface hover:bg-sunken border border-border rounded-lg cursor-pointer"
                          >
                            Configure
                          </button>
                          {user.hasModuleAccess && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!(await askConfirm({ title: `Revoke Design & Tracking access for ${user.fullName}?`, tone: "danger", confirmLabel: "Revoke access" }))) return;
                                const res = await deleteDesignUserAccessAction(user.id);
                                if (res.success) {
                                  toast.success("Design & Tracking access revoked.");
                                  loadWorkspaceUsers();
                                } else {
                                  toast.error(res.error || "Could not revoke access.");
                                }
                              }}
                              className="px-2.5 py-1 text-xs font-semibold text-danger-text bg-surface hover:bg-danger-soft border border-border rounded-lg cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* TAB 3: POLICY MATRIX                                                    */}
      {/* ======================================================================= */}
      {activeTab === "POLICY_MATRIX" && (
        <div className="space-y-4">
          <div className="bg-surface border border-border rounded-lg p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted">Role:</span>
                <select
                  value={matrixRole}
                  onChange={(e) => setMatrixRole(e.target.value)}
                  className="text-xs bg-background border border-border rounded-lg px-3 py-1.5 text-foreground font-semibold"
                >
                  {allRoles.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted">Project:</span>
                <select
                  value={matrixProject}
                  onChange={(e) => setMatrixProject(e.target.value)}
                  className="text-xs bg-background border border-border rounded-lg px-3 py-1.5 text-foreground font-semibold"
                >
                  <option value="ALL">Global (All Projects)</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveAllPolicies}
              disabled={isSavingPolicies}
              className="px-4 py-1.5 text-xs font-semibold text-primary-foreground bg-primary hover:bg-theme-btn-primary-secondary rounded-lg shadow-xs transition-all flex items-center gap-1.5"
            >
              <Check className="h-4 w-4" />
              <span>{isSavingPolicies ? "Saving..." : "Commit Policies"}</span>
            </button>
          </div>

          <div className="bg-surface border border-border rounded-lg shadow-xs overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-sunken border-b border-border text-[11px] font-semibold text-muted">
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-3 text-center">View</th>
                  <th className="py-3 px-3 text-center">Create</th>
                  <th className="py-3 px-3 text-center">Edit</th>
                  <th className="py-3 px-3 text-center">Delete</th>
                  <th className="py-3 px-3 text-center">Approve</th>
                  <th className="py-3 px-3 text-center">Export</th>
                  <th className="py-3 px-4">Ticket access scope</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {MODULE_LIST.map(m => {
                  const pol = getPolicy(m.code);
                  return (
                    <tr key={m.code} className="hover:bg-sunken">
                      <td className="py-3 px-4 font-semibold text-foreground flex items-center gap-2">
                        <m.icon className="h-4 w-4 text-muted" />
                        <span>{m.label}</span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input type="checkbox" checked={pol.canRead} onChange={() => handlePolicyToggle(m.code, "canRead")} className="rounded text-accent-soft-text h-4 w-4" />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input type="checkbox" checked={pol.canCreate} onChange={() => handlePolicyToggle(m.code, "canCreate")} className="rounded text-accent-soft-text h-4 w-4" />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input type="checkbox" checked={pol.canUpdate} onChange={() => handlePolicyToggle(m.code, "canUpdate")} className="rounded text-accent-soft-text h-4 w-4" />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input type="checkbox" checked={pol.canDelete} onChange={() => handlePolicyToggle(m.code, "canDelete")} className="rounded text-accent-soft-text h-4 w-4" />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input type="checkbox" checked={!!pol.canApprove} onChange={() => handlePolicyToggle(m.code, "canApprove")} className="rounded text-accent-soft-text h-4 w-4" />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input type="checkbox" checked={!!pol.canExport} onChange={() => handlePolicyToggle(m.code, "canExport")} className="rounded text-accent-soft-text h-4 w-4" />
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={pol.ticketAccessScope || "ALL"}
                          onChange={(e) => handlePolicyTicketScopeChange(m.code, e.target.value as DesignTicketAccessScope)}
                          className="text-xs bg-background border border-border rounded-lg px-2 py-1 text-foreground"
                        >
                          {TICKET_SCOPE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* TAB 4: PERMISSION TESTER (SIMULATOR)                                    */}
      {/* ======================================================================= */}
      {activeTab === "SIMULATOR" && (
        <div className="bg-surface border border-border rounded-lg p-5 shadow-xs space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted">Test user</label>
              <select
                value={simUserId}
                onChange={(e) => setSimUserId(e.target.value)}
                className="w-full text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground font-semibold"
              >
                {mergedUsers.map(u => <option key={u.id} value={u.id}>{u.fullName} ({u.designAccess?.designRole || "No Role"})</option>)}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted">Target project</label>
              <select
                value={simProjectId}
                onChange={(e) => setSimProjectId(e.target.value)}
                className="w-full text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground font-semibold"
              >
                <option value="ALL">Global (All Projects)</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted">Target module</label>
              <select
                value={simModule}
                onChange={(e) => setSimModule(e.target.value as any)}
                className="w-full text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground font-semibold"
              >
                {MODULE_LIST.map(m => <option key={m.code} value={m.code}>{m.label}</option>)}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-4 pt-2">
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input type="checkbox" checked={simIsAssignee} onChange={e => setSimIsAssignee(e.target.checked)} className="rounded text-accent-soft-text" />
              <span>Simulate user as ticket assignee</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input type="checkbox" checked={simIsCreator} onChange={e => setSimIsCreator(e.target.checked)} className="rounded text-accent-soft-text" />
              <span>Simulate user as ticket creator</span>
            </label>
          </div>

          {(() => {
            const simUser = mergedUsers.find((u) => u.id === simUserId);
            const acc = simUser?.designAccess;
            const role = acc?.designRole || (simUser?.hasModuleAccess ? "STANDARD" : "NONE");
            const isAdmin = role === "DESIGN_ADMIN" || role === "SUPER_ADMIN";
            const projAllowed =
              !simUser?.hasModuleAccess
                ? false
                : isAdmin || !acc || acc.projectAccessType !== "SPECIFIC"
                ? true
                : simProjectId === "ALL" || (acc.assignedProjectIds || []).includes(simProjectId);
            const simPol =
              policyRecords.find((p) => p.roleCode === role && p.projectId === simProjectId && p.module === simModule) ||
              policyRecords.find((p) => p.roleCode === role && p.projectId === "ALL" && p.module === simModule);
            const scopeMode = acc?.ticketAccessScope || simPol?.ticketAccessScope || "ALL";
            const ownershipAllowed =
              scopeMode === "ALL" ||
              scopeMode === "PROJECT_ONLY" ||
              scopeMode === "DEPARTMENT_ONLY" ||
              (scopeMode === "ASSIGNED_ONLY" && simIsAssignee) ||
              (scopeMode === "CREATED_ONLY" && simIsCreator);

            const caps = [
              { label: "Module Access", ok: Boolean(simUser?.hasModuleAccess) },
              { label: "Project Scope", ok: projAllowed },
              { label: "Record / Ticket Ownership", ok: ownershipAllowed },
              { label: "Matrix Edit", ok: Boolean(isAdmin || acc?.canMatrixEdit) },
              { label: "Drawings Upload", ok: Boolean(isAdmin || acc?.canDrawingsUpload) },
              { label: "GFC Approval", ok: Boolean(isAdmin || acc?.canDrawingsApproveGfc) },
              { label: "Create Transmittals", ok: Boolean(isAdmin || acc?.canTransmittalsCreate) },
              { label: "Manage RFIs", ok: Boolean(isAdmin || acc?.canRfisManage) },
              { label: "Manage Masters", ok: Boolean(isAdmin || acc?.canMastersManage) },
            ];

            return (
              <div className="pt-4 border-t border-border space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    Effective Result for {simUser?.fullName || "Selected User"} · Role:{" "}
                    <span className="font-mono text-primary">{role}</span>
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-semibold border ${
                      simUser?.hasModuleAccess && projAllowed && ownershipAllowed
                        ? "bg-success-soft text-success-text border-success-border"
                        : "bg-danger-soft text-danger-text border-danger-border"
                    }`}
                  >
                    {simUser?.hasModuleAccess && projAllowed && ownershipAllowed ? "ACCESS GRANTED" : "ACCESS RESTRICTED"}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {caps.map((c) => (
                    <div
                      key={c.label}
                      className={`p-2 rounded-lg border flex items-center justify-between ${
                        c.ok ? "bg-success-soft/50 border-success-border text-success-text" : "bg-sunken border-border text-muted"
                      }`}
                    >
                      <span className="font-medium">{c.label}</span>
                      <span className="font-mono font-semibold">{c.ok ? "ALLOW" : "DENY"}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* ======================================================================= */}
        </div>
      )}

      {/* ALL-IN-ONE CREATE / EDIT ROLE MODAL                                     */}
      {/* ======================================================================= */}
      {/* ALL-IN-ONE CREATE / EDIT ROLE TRANSACTION FORM LAYOUT */}
      {isRoleModalOpen && (
        <TransactionFormLayout
          title={modalMode === "CREATE" ? "Create new design role" : modalMode === "CLONE" ? "Clone Design Role" : `Edit Role: ${roleFormLabel}`}
          icon={Shield}
          description="Configure enterprise permissions, ticket lifecycle authority, and assign user rosters"
          onBack={() => setIsRoleModalOpen(false)}
          backLabel="Back to RBAC Matrix"
          breadcrumbs={[
            { label: "Design Tracking", onClick: () => setIsRoleModalOpen(false) },
            { label: "RBAC governance", onClick: () => setIsRoleModalOpen(false) },
            { label: modalMode === "CREATE" ? "Create Role" : roleFormLabel }
          ]}
          onSave={handleSaveRoleModal}
          saveLabel={isSaving ? "Saving..." : "Save Role & Permissions"}
          isSubmitting={isSaving}
          onReset={() => {
            setRoleFormLabel("");
            setRoleFormCode("");
            setRoleFormDesc("");
          }}
        >
          <div className="space-y-6">
            <div className="p-5 overflow-y-auto space-y-6 custom-scrollbar">
              {/* 1. Basic Info */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1 sm:col-span-1">
                  <label className="text-xs font-semibold text-foreground">Role name *</label>
                  <input
                    type="text"
                    placeholder="e.g. Façade consultant"
                    value={roleFormLabel}
                    onChange={(e) => {
                      setRoleFormLabel(e.target.value);
                      if (modalMode === "CREATE") {
                        setRoleFormCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"));
                      }
                    }}
                    className="w-full text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none"
                  />
                </div>

                <div className="space-y-1 sm:col-span-1">
                  <label className="text-xs font-semibold text-foreground">Role code *</label>
                  <input
                    type="text"
                    placeholder="e.g. FACADE_CONSULTANT"
                    value={roleFormCode}
                    onChange={(e) => setRoleFormCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
                    disabled={modalMode === "EDIT" && currentBuilderRole.isSystem}
                    className="w-full text-xs font-mono bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1 sm:col-span-1">
                  <label className="text-xs font-semibold text-foreground">Description</label>
                  <input
                    type="text"
                    placeholder="Brief description…"
                    value={roleFormDesc}
                    onChange={(e) => setRoleFormDesc(e.target.value)}
                    className="w-full text-xs bg-background border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none"
                  />
                </div>
              </div>

              {/* Badge Theme */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Badge theme</label>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_BADGE_COLORS.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setRoleFormBadgeColor(c.class)}
                      className={`text-[11px] font-semibold px-2 py-1 rounded-md border transition-all ${c.class} ${roleFormBadgeColor === c.class ? "ring-2 ring-ring" : "opacity-75"}`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Module Permissions & Ticket Scopes */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Module permissions & ticket scopes</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-muted mr-1">Presets:</span>
                    <button type="button" onClick={() => handleApplyPreset("READ_ONLY")} className="text-[11px] font-semibold px-2 py-0.5 rounded bg-surface border hover:bg-sunken">
                      Read only
                    </button>
                    <button type="button" onClick={() => handleApplyPreset("FULL_ACCESS")} className="text-[11px] font-semibold px-2 py-0.5 rounded bg-surface border hover:bg-sunken">
                      Full access
                    </button>
                    <button type="button" onClick={() => handleApplyPreset("CONSULTANT")} className="text-[11px] font-semibold px-2 py-0.5 rounded bg-surface border hover:bg-sunken">
                      Consultant
                    </button>
                    <button type="button" onClick={() => handleApplyPreset("SITE_ENGINEER")} className="text-[11px] font-semibold px-2 py-0.5 rounded bg-surface border hover:bg-sunken">
                      Site engineer
                    </button>
                  </div>
                </div>

                <div className="border border-border rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-sunken border-b border-border text-[11px] font-semibold text-muted">
                        <th className="py-2.5 px-3">Module</th>
                        <th className="py-2.5 px-2 text-center">View</th>
                        <th className="py-2.5 px-2 text-center">Create</th>
                        <th className="py-2.5 px-2 text-center">Edit</th>
                        <th className="py-2.5 px-2 text-center">Delete</th>
                        <th className="py-2.5 px-2 text-center">Approve</th>
                        <th className="py-2.5 px-2 text-center">Export</th>
                        <th className="py-2.5 px-3">Ticket / item scope</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {MODULE_LIST.map(m => {
                        const conf = roleFormModules[m.code] || DEFAULT_MODULE_PERMS[m.code];
                        const updateConf = (field: keyof ModulePermRow, val: any) => {
                          setRoleFormModules(prev => ({
                            ...prev,
                            [m.code]: { ...prev[m.code], [field]: val }
                          }));
                        };

                        return (
                          <tr key={m.code} className="hover:bg-sunken">
                            <td className="py-2.5 px-3 font-semibold text-foreground flex items-center gap-2">
                              <m.icon className="h-3.5 w-3.5 text-muted" />
                              <span>{m.label}</span>
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input type="checkbox" checked={conf.canRead} onChange={e => updateConf("canRead", e.target.checked)} className="rounded text-accent-soft-text h-4 w-4" />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input type="checkbox" checked={conf.canCreate} onChange={e => updateConf("canCreate", e.target.checked)} className="rounded text-accent-soft-text h-4 w-4" />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input type="checkbox" checked={conf.canUpdate} onChange={e => updateConf("canUpdate", e.target.checked)} className="rounded text-accent-soft-text h-4 w-4" />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input type="checkbox" checked={conf.canDelete} onChange={e => updateConf("canDelete", e.target.checked)} className="rounded text-accent-soft-text h-4 w-4" />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input type="checkbox" checked={conf.canApprove} onChange={e => updateConf("canApprove", e.target.checked)} className="rounded text-accent-soft-text h-4 w-4" />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input type="checkbox" checked={conf.canExport} onChange={e => updateConf("canExport", e.target.checked)} className="rounded text-accent-soft-text h-4 w-4" />
                            </td>
                            <td className="py-2.5 px-3">
                              <select
                                value={conf.ticketAccessScope}
                                onChange={e => updateConf("ticketAccessScope", e.target.value as DesignTicketAccessScope)}
                                className="text-xs bg-background border border-border rounded-lg px-2 py-1 text-foreground"
                              >
                                {TICKET_SCOPE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 3. Project Governance Scope */}
              <div className="space-y-2.5 pt-2 border-t border-border">
                <span className="text-xs font-semibold text-foreground">Project access scope</span>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="radio"
                      name="projectScope"
                      checked={roleFormProjectType === "ALL"}
                      onChange={() => setRoleFormProjectType("ALL")}
                      className="text-accent-soft-text"
                    />
                    <span>All projects (global)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="radio"
                      name="projectScope"
                      checked={roleFormProjectType === "SPECIFIC"}
                      onChange={() => setRoleFormProjectType("SPECIFIC")}
                      className="text-accent-soft-text"
                    />
                    <span>Specific projects</span>
                  </label>
                </div>

                {roleFormProjectType === "SPECIFIC" && (
                  <div className="space-y-2 border border-border rounded-lg p-3 bg-background">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        placeholder="Search projects…"
                        value={roleFormProjectSearch}
                        onChange={e => setRoleFormProjectSearch(e.target.value)}
                        className="text-xs bg-surface border border-border rounded-lg px-2.5 py-1 text-foreground flex-1 focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => setRoleFormProjectIds(projects.map(p => p.id))} className="text-[11px] font-semibold text-accent-soft-text hover:underline">
                          Select all
                        </button>
                        <button type="button" onClick={() => setRoleFormProjectIds([])} className="text-[11px] font-semibold text-muted hover:underline">
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="max-h-36 overflow-y-auto space-y-1 custom-scrollbar">
                      {projects
                        .filter(p => !roleFormProjectSearch || p.name.toLowerCase().includes(roleFormProjectSearch.toLowerCase()) || p.code.toLowerCase().includes(roleFormProjectSearch.toLowerCase()))
                        .map(p => {
                          const isAssigned = roleFormProjectIds.includes(p.id);
                          return (
                            <label key={p.id} className="flex items-center gap-2 p-1 rounded text-xs font-medium cursor-pointer hover:bg-surface">
                              <input
                                type="checkbox"
                                checked={isAssigned}
                                onChange={() => {
                                  setRoleFormProjectIds(prev => isAssigned ? prev.filter(id => id !== p.id) : [...prev, p.id]);
                                }}
                                className="rounded text-accent-soft-text h-3.5 w-3.5"
                              />
                              <span className="truncate">{p.name} ({p.code})</span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Assign Personnel (Optional) */}
              <div className="space-y-2.5 pt-2 border-t border-border">
                <span className="text-xs font-semibold text-foreground">Assign users to this role</span>
                <input
                  type="text"
                  placeholder="Search users…"
                  value={roleFormUserSearch}
                  onChange={e => setRoleFormUserSearch(e.target.value)}
                  className="text-xs bg-background border border-border rounded-lg px-2.5 py-1.5 text-foreground w-full focus:outline-none"
                />

                <div className="max-h-36 overflow-y-auto space-y-1 custom-scrollbar border border-border rounded-lg p-2 bg-background">
                  {mergedUsers
                    .filter(u => !roleFormUserSearch || u.fullName.toLowerCase().includes(roleFormUserSearch.toLowerCase()) || u.email.toLowerCase().includes(roleFormUserSearch.toLowerCase()))
                    .map(u => {
                      const isAssigned = roleFormAssignedUserIds.includes(u.id);
                      return (
                        <label key={u.id} className="flex items-center gap-2 p-1 rounded text-xs font-medium cursor-pointer hover:bg-surface">
                          <input
                            type="checkbox"
                            checked={isAssigned}
                            onChange={() => {
                              setRoleFormAssignedUserIds(prev => isAssigned ? prev.filter(id => id !== u.id) : [...prev, u.id]);
                            }}
                            className="rounded text-accent-soft-text h-3.5 w-3.5"
                          />
                          <span className="font-semibold text-foreground truncate">{u.fullName}</span>
                          <span className="text-[11px] text-muted truncate">({u.email})</span>
                        </label>
                      );
                    })}
                </div>
              </div>
            </div>
            {/* Bottom Form Action Buttons */}
            <div className="pt-4 border-t border-border flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsRoleModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-foreground hover:bg-sunken rounded-lg border border-border cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveRoleModal}
                disabled={isSaving}
                className="px-5 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:bg-theme-btn-primary-secondary rounded-lg shadow-xs cursor-pointer transition-all disabled:opacity-60"
              >
                {isSaving ? "Saving..." : "Save Role & Permissions"}
              </button>
            </div>
          </div>
        </TransactionFormLayout>
      )}

      {/* Slide-Over Drawer for Individual User Configuration */}
      {/* USER ACCESS SCOPE CONFIGURATION TRANSACTION FORM */}
      {isDrawerOpen && (
        <TransactionFormLayout
          title={`Configure Access Scope: ${selectedDrawerUser?.fullName || "User"}`}
          icon={Users}
          description="Assign role, granular item scopes, and multi-project visibility"
          onBack={() => setIsDrawerOpen(false)}
          backLabel="Back to User Governance"
          breadcrumbs={[
            { label: "Design Tracking", onClick: () => setIsDrawerOpen(false) },
            { label: "User governance", onClick: () => setIsDrawerOpen(false) },
            { label: selectedDrawerUser?.fullName || "Configure Access" }
          ]}
          onSave={handleSaveDrawerAccess}
          saveLabel={isSaving ? "Saving..." : "Save Access Scope"}
          isSubmitting={isSaving}
        >
          <div className="space-y-6 max-w-3xl">
            <div className="p-4 rounded-lg bg-surface border border-border space-y-4">
              <div className="space-y-1">
                <label className="font-semibold text-foreground">Role</label>
                <select
                  value={drawerDesignRole}
                  onChange={(e) => {
                    setDrawerDesignRole(e.target.value as DesignRoleCode);
                    const def = roleMap.get(e.target.value)?.defaultPermissions;
                    if (def) {
                      setPermMatrixEdit(def.canMatrixEdit);
                      setPermDrawingsUpload(def.canDrawingsUpload);
                      setPermGfcApproval(def.canDrawingsApproveGfc);
                      setPermTransmittalsCreate(def.canTransmittalsCreate);
                      setPermRfisManage(def.canRfisManage);
                      setPermMastersManage(def.canMastersManage);
                    }
                  }}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-foreground font-semibold"
                >
                  {allRoles.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground">Ticket scope</label>
                <select
                  value={drawerTicketScope}
                  onChange={(e) => setDrawerTicketScope(e.target.value as DesignTicketAccessScope)}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-foreground"
                >
                  {TICKET_SCOPE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>
              </div>

              <div className="space-y-2 pt-2 border-t border-border">
                <span className="font-semibold text-foreground">Project scope</span>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" name="drProj" checked={drawerProjectAccessType === "ALL"} onChange={() => setDrawerProjectAccessType("ALL")} />
                    <span>Global</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" name="drProj" checked={drawerProjectAccessType === "SPECIFIC"} onChange={() => setDrawerProjectAccessType("SPECIFIC")} />
                    <span>Specific</span>
                  </label>
                </div>

                {drawerProjectAccessType === "SPECIFIC" && (
                  <div className="space-y-2">
                    <div className="max-h-36 overflow-y-auto space-y-1 custom-scrollbar border border-border rounded-lg p-2 bg-background">
                      {projects.map(p => (
                        <label key={p.id} className="flex items-center gap-2 p-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={drawerAssignedProjectIds.includes(p.id)}
                            onChange={() => {
                              setDrawerAssignedProjectIds(prev => prev.includes(p.id) ? prev.filter(id => id !== p.id) : [...prev, p.id]);
                            }}
                            className="rounded text-accent-soft-text h-3.5 w-3.5"
                          />
                          <span className="truncate">{p.name}</span>
                        </label>
                      ))}
                    </div>
                    {drawerAssignedProjectIds.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-muted-foreground">
                          Sub-project / Tower Scope (leave empty for all sub-projects in selected projects)
                        </div>
                        <div className="max-h-32 overflow-y-auto space-y-1 custom-scrollbar border border-border rounded-lg p-2 bg-background">
                          {storeState.towers
                            .filter(t => drawerAssignedProjectIds.includes(t.projectId))
                            .map(t => (
                              <label key={t.id} className="flex items-center gap-2 p-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={drawerAssignedSubProjectIds.includes(t.id)}
                                  onChange={() => {
                                    setDrawerAssignedSubProjectIds(prev => prev.includes(t.id) ? prev.filter(id => id !== t.id) : [...prev, t.id]);
                                  }}
                                  className="rounded text-accent-soft-text h-3.5 w-3.5"
                                />
                                <span className="truncate">{t.towerName}</span>
                              </label>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            {/* Bottom Action Triggers */}
            <div className="pt-4 border-t border-border flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={async () => {
                  if (!drawerUserId) return;
                  const ok = await askConfirm({
                    title: "Reset two-step sign-in?",
                    description: "Their authenticator app is removed. If they need two-step sign-in, they set it up again the next time they sign in.",
                    confirmLabel: "Reset",
                    tone: "danger",
                  });
                  if (!ok) return;
                  const res = await resetTwoFactorAction(drawerUserId);
                  if (!res.success) toast.error(res.error);
                  else toast.success(res.removed ? "Two-step sign-in reset." : "This person has no authenticator set up.");
                }}
                className="mr-auto px-3 py-2 text-xs font-semibold text-foreground hover:bg-sunken rounded-lg border border-border cursor-pointer transition-colors"
              >
                Reset two-step sign-in
              </button>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-foreground hover:bg-sunken rounded-lg border border-border cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveDrawerAccess}
                disabled={isSaving}
                className="px-5 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:bg-theme-btn-primary-secondary rounded-lg shadow-xs cursor-pointer transition-all disabled:opacity-60"
              >
                {isSaving ? "Saving..." : "Save Access Scope"}
              </button>
            </div>
          </div>
        </TransactionFormLayout>
      )}

      {/* Delete Confirmation */}
      {roleToDelete && (
        <div className="fixed inset-0 z-50 bg-[var(--overlay)] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-surface border border-danger-border rounded-lg w-full max-w-sm p-5 space-y-4 shadow-lg">
            <h3 className="text-sm font-semibold text-foreground">Delete custom role?</h3>
            <p className="text-xs text-muted">This will remove '{roleToDelete.label}' ({roleToDelete.code}) and its policies.</p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button type="button" onClick={() => setRoleToDelete(null)} className="px-4 py-2 text-xs font-semibold rounded-lg">Cancel</button>
              <button type="button" onClick={handleConfirmDeleteRole} className="px-4 py-2 text-xs font-semibold text-white bg-danger-solid hover:bg-danger-solid rounded-lg">Confirm delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
