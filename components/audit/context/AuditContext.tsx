"use client";

// Chandak Audit Lens — Live Supabase Audit State, Portal RBAC & Workspace Context
import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { AuditPermission } from "@/lib/permissions/modules/audit";
import {
  fetchAuditBootstrapAction,
  saveAuditProjectAction,
  saveAuditSopAction,
  createAuditEngagementAction,
  advanceAuditStageAction,
  updateAuditTestResultAction,
  createAuditFindingAction,
  submitAuditManagementResponseAction,
  updateAuditFindingStatusAction,
  updateAuditCapaProgressAction,
  verifyAuditCapaClosureAction,
  createEvidenceRequestAction,
  updateEvidenceStatusAction,
  saveAuditReportAction,
  lockFinalAuditReportAction,
  saveAuditRbacPolicyAction,
} from "@/lib/actions/audit";
import {
  saveAuditControlAction,
  updateAuditControlAction,
  appendAuditSopClauseAction,
  saveAuditKraRecordAction,
  saveAuditReraRecordAction,
  saveAuditForm3SimulationAction,
  saveAuditContractorBillAction,
  saveAuditMaterialReconciliationAction,
  updateAuditAnomalyStatusAction,
  saveAuditRealEstateSubledgerAction,
  saveAuditScopeItemAction,
  saveAuditFrameworkRecordAction,
  type RealEstateSubledgerDomain,
  type FrameworkRecordType,
} from "@/lib/actions/audit-phase2";
import { getAuditLiveSummaryAction } from "@/lib/actions/audit-auto";
import type { AuditLiveSummaryResult } from "@/lib/audit/live-summary";
import type {
  RoleType,
  UserProfile,
  Department,
  RealEstateProject,
  ReraComplianceRecord,
  CopilotMessage,
  SOPDocument,
  ControlItem,
  AuditEngagement,
  EngagementStage,
  EvidenceRequest,
  EvidenceStatus,
  SampleTransactionItem,
  AuditFinding,
  CorrectiveAction,
  ActionStatus,
  ContinuousAnomalyItem,
  SystemAuditLog,
  AuditReportData,
  ContractorRABill,
  MaterialReconciliation,
  LandTitleAndJdaAudit,
  SalesIntegrityAudit,
  HandoverCamAudit,
  UserKRARecord,
  CostToCompleteAudit,
  RealEstateTaxAudit,
  LaborCampAndHseAudit,
  CustomerMilestoneDemandAudit,
  CommercialLeaseCamAudit,
  MahaReraForm3Calculation,
  DepartmentAuditScopeItem,
  FYAuditReportDraft,
  RBAPScheduleItem,
  RACMControlMatrixItem,
  AuditCommitteeKAM,
  RootCauseAnalysisItem,
  AuditControlTest,
  AuditTestRun,
  AuditExceptionRecord,
  AuditReraAccountItem,
} from "../types";

export type NavigationTab =
  | "EXECUTIVE_DASHBOARD"
  | "MY_WORK"
  | "AUDIT_UNIVERSE"
  | "REAL_ESTATE_HUB"
  | "RERA_COMPLIANCE"
  | "AUDIT_PLAN"
  | "ENGAGEMENTS"
  | "AI_PLANNER"
  | "SAMPLING_ENGINE"
  | "TESTING_WORKSPACE"
  | "EVIDENCE_VAULT"
  | "FINDINGS_MANAGER"
  | "REPORT_STUDIO"
  | "CORRECTIVE_ACTIONS"
  | "CONTINUOUS_ANALYTICS"
  | "LIVE_DATA_FEEDS"
  | "SOP_KNOWLEDGE_CENTER"
  | "PROCESS_CONTROL_LIBRARY"
  | "ADMINISTRATION";

export const TAB_TO_SECTION: Record<NavigationTab, string> = {
  EXECUTIVE_DASHBOARD: "",
  MY_WORK: "my-work",
  AUDIT_UNIVERSE: "universe",
  AUDIT_PLAN: "plan",
  ENGAGEMENTS: "engagements",
  AI_PLANNER: "ai-planner",
  SAMPLING_ENGINE: "sampling",
  TESTING_WORKSPACE: "testing",
  EVIDENCE_VAULT: "evidence",
  FINDINGS_MANAGER: "findings",
  REPORT_STUDIO: "reports",
  CORRECTIVE_ACTIONS: "capa",
  CONTINUOUS_ANALYTICS: "analytics",
  LIVE_DATA_FEEDS: "data-feeds",
  SOP_KNOWLEDGE_CENTER: "sops",
  PROCESS_CONTROL_LIBRARY: "controls",
  REAL_ESTATE_HUB: "real-estate",
  RERA_COMPLIANCE: "rera",
  ADMINISTRATION: "admin",
};

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: "CRITICAL" | "WARNING" | "INFO";
  timestamp: string;
  isRead: boolean;
  linkTab?: NavigationTab;
}

export interface ToastNotification {
  id: string;
  title: string;
  message: string;
  type: "SUCCESS" | "WARNING" | "ERROR" | "INFO";
  timestamp: string;
}

export interface AuditBootstrapPayload {
  auth: {
    userId: string;
    email?: string;
    fullName: string;
    roleCode: string;
    roleName: string;
    isSuperAdmin: boolean;
    isAuditAdmin: boolean;
    permissions: string[];
    moduleRole?: {
      scope?: {
        type?: string;
        department_ids?: string[];
        project_ids?: (string | number)[];
      };
    } | null;
  };
  departments: Array<{
    id: string;
    code: string;
    name: string;
    headName?: string;
    headEmail?: string;
    description?: string;
  }>;
  projects: RealEstateProject[];
  users: Array<{
    id: string;
    name: string;
    email: string;
    departmentId?: string | null;
    userCode?: string | null;
  }>;
  sops: SOPDocument[];
  controls: ControlItem[];
  engagements: AuditEngagement[];
  checklistItems: SampleTransactionItem[];
  findings: AuditFinding[];
  correctiveActions: CorrectiveAction[];
  evidenceRequests: EvidenceRequest[];
  reports: AuditReportData[];
  auditLogs: SystemAuditLog[];
  kraEntries: any[];
  rbacPolicies: any[];
  moduleAccessRows: any[];
  moduleRoles: any[];
  reraRecords?: ReraComplianceRecord[];
  form3Simulations?: MahaReraForm3Calculation[];
  contractorBills?: ContractorRABill[];
  materialReconciliations?: MaterialReconciliation[];
  anomalies?: ContinuousAnomalyItem[];
  landJdaAudits?: LandTitleAndJdaAudit[];
  salesAudits?: SalesIntegrityAudit[];
  handoverAudits?: HandoverCamAudit[];
  costToCompletes?: CostToCompleteAudit[];
  realEstateTaxes?: RealEstateTaxAudit[];
  laborAudits?: LaborCampAndHseAudit[];
  milestoneDemands?: CustomerMilestoneDemandAudit[];
  commercialLeases?: CommercialLeaseCamAudit[];
  scopeItems?: DepartmentAuditScopeItem[];
  rbapSchedules?: RBAPScheduleItem[];
  racmMatrix?: RACMControlMatrixItem[];
  auditCommitteeKams?: AuditCommitteeKAM[];
  rootCauseItems?: RootCauseAnalysisItem[];
  draftReport?: FYAuditReportDraft | null;
  controlTests?: AuditControlTest[];
  testRuns?: AuditTestRun[];
  auditExceptions?: AuditExceptionRecord[];
  reraAccounts?: AuditReraAccountItem[];
}

interface AuditContextType {
  currentUser: UserProfile;
  authContext: AuditBootstrapPayload["auth"];
  hasAuditPermission: (perm: AuditPermission) => boolean;
  switchUserRole: (userId: string) => void;
  allUsers: UserProfile[];
  rbacPolicies: any[];
  saveRbacPolicy: (roleCode: string, updates: Record<string, boolean>) => Promise<void>;
  moduleAccessRows: any[];
  moduleRoles: any[];

  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  selectedProjectId: string;
  setSelectedProjectId: (id: string) => void;
  selectedDepartmentId: string;
  setSelectedDepartmentId: (id: string) => void;
  theme: "light" | "dark";
  toggleTheme: () => void;
  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  isMobileSidebarOpen: boolean;
  setIsMobileSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;

  selectedEngagementId: string;
  setSelectedEngagementId: (id: string) => void;

  isCommandPaletteOpen: boolean;
  setIsCommandPaletteOpen: (open: boolean) => void;
  isQuickActionOpen: boolean;
  setIsQuickActionOpen: (open: boolean) => void;
  isSystemHealthOpen: boolean;
  setIsSystemHealthOpen: (open: boolean) => void;
  isFormulaInspectorOpen: boolean;
  setIsFormulaInspectorOpen: (open: boolean) => void;
  formulaInspectorDefault: "RERA_FORM3" | "RA_BILL_NET" | "STATISTICAL_SAMPLING" | "GST_RULE42" | "STEEL_BBS_YIELD";
  setFormulaInspectorDefault: (formula: "RERA_FORM3" | "RA_BILL_NET" | "STATISTICAL_SAMPLING" | "GST_RULE42" | "STEEL_BBS_YIELD") => void;
  openFormulaInspector: (formula?: "RERA_FORM3" | "RA_BILL_NET" | "STATISTICAL_SAMPLING" | "GST_RULE42" | "STEEL_BBS_YIELD") => void;

  toasts: ToastNotification[];
  addToast: (title: string, message: string, type?: ToastNotification["type"]) => void;
  removeToast: (id: string) => void;

  departments: Department[];
  addDepartment: (dept: Omit<Department, "id">) => void;

  projects: RealEstateProject[];
  addProject: (proj: Omit<RealEstateProject, "id">) => void;

  reraRecords: ReraComplianceRecord[];
  updateReraRecord: (id: string, updates: Partial<ReraComplianceRecord>) => void;

  contractorBills: ContractorRABill[];
  addContractorBill: (bill: Omit<ContractorRABill, "id">) => void;
  updateContractorBill: (id: string, updates: Partial<ContractorRABill>) => void;
  issueBillDebitNote: (billId: string, debitAmount: number, reason: string) => void;

  materialReconciliations: MaterialReconciliation[];
  updateMaterialReconciliation: (id: string, updates: Partial<MaterialReconciliation>) => void;

  landJdaAudits: LandTitleAndJdaAudit[];
  updateLandAudit: (id: string, updates: Partial<LandTitleAndJdaAudit>) => void;

  salesAudits: SalesIntegrityAudit[];
  updateSalesAudit: (id: string, updates: Partial<SalesIntegrityAudit>) => void;

  handoverAudits: HandoverCamAudit[];
  updateHandoverAudit: (id: string, updates: Partial<HandoverCamAudit>) => void;

  costToCompletes: CostToCompleteAudit[];
  updateCostToComplete: (id: string, updates: Partial<CostToCompleteAudit>) => void;

  realEstateTaxes: RealEstateTaxAudit[];
  updateRealEstateTax: (id: string, updates: Partial<RealEstateTaxAudit>) => void;

  laborAudits: LaborCampAndHseAudit[];
  addLaborAudit: (labor: Omit<LaborCampAndHseAudit, "id">) => void;
  updateLaborAudit: (id: string, updates: Partial<LaborCampAndHseAudit>) => void;
  issueGhostWorkerDebitNote: (laborId: string, debitAmount: number, reason: string) => void;

  milestoneDemands: CustomerMilestoneDemandAudit[];
  updateMilestoneDemand: (id: string, updates: Partial<CustomerMilestoneDemandAudit>) => void;

  commercialLeases: CommercialLeaseCamAudit[];
  updateCommercialLease: (id: string, updates: Partial<CommercialLeaseCamAudit>) => void;

  form3Simulations: MahaReraForm3Calculation[];
  addForm3Simulation: (sim: MahaReraForm3Calculation) => void;
  updateForm3Simulation: (projectId: string, updates: Partial<MahaReraForm3Calculation>) => void;

  scopeItems: DepartmentAuditScopeItem[];
  addScopeItem: (item: Omit<DepartmentAuditScopeItem, "id">) => void;
  updateScopeItem: (id: string, updates: Partial<DepartmentAuditScopeItem>) => void;
  draftReport: FYAuditReportDraft | null;
  updateDraftReport: (updates: Partial<FYAuditReportDraft>) => void;
  finalizeAuditReport: (signedBy: string) => void;

  userKras: UserKRARecord[];
  addUserKraRecord: (record: Omit<UserKRARecord, "id">) => void;
  updateUserKraRecord: (id: string, updates: Partial<UserKRARecord>) => void;
  finalizeUserScope: (kraRecordId: string, finalizedScope: string[]) => void;

  isCopilotOpen: boolean;
  setIsCopilotOpen: (open: boolean) => void;
  copilotMessages: CopilotMessage[];
  sendCopilotMessage: (text: string) => void;
  clearCopilotMessages: () => void;

  sops: SOPDocument[];
  addSOP: (sop: Omit<SOPDocument, "id">) => Promise<SOPDocument | null>;
  updateSOP: (id: string, updates: Partial<SOPDocument>) => void;
  refreshAuditData: () => Promise<void>;

  controls: ControlItem[];
  addControl: (ctrl: Omit<ControlItem, "id">) => void;
  updateControl: (id: string, updates: Partial<ControlItem>) => void;

  engagements: AuditEngagement[];
  advanceEngagementStage: (id: string, nextStage: EngagementStage) => void;
  createEngagement: (eng: Partial<AuditEngagement>) => void;

  evidenceRequests: EvidenceRequest[];
  submitEvidenceFile: (id: string, fileName: string, fileSizeBytes: number, file?: File) => Promise<boolean>;
  updateEvidenceStatus: (id: string, status: EvidenceStatus, notes?: string) => void;
  createEvidenceRequest: (req: Partial<EvidenceRequest>) => void;

  sampleTransactions: SampleTransactionItem[];
  setSampleTransactions: React.Dispatch<React.SetStateAction<SampleTransactionItem[]>>;
  updateTestResult: (
    id: string,
    status: "PASS" | "FAIL_EXCEPTION" | "INSUFFICIENT_EVIDENCE",
    notes?: string
  ) => void;
  bulkUpdateTestResults: (
    ids: string[],
    status: "PASS" | "FAIL_EXCEPTION" | "INSUFFICIENT_EVIDENCE"
  ) => void;

  findings: AuditFinding[];
  createFinding: (f: Partial<AuditFinding>) => Promise<boolean>;
  submitManagementResponse: (id: string, response: string) => void;
  updateFindingStatus: (id: string, status: AuditFinding["findingStatus"]) => void;

  correctiveActions: CorrectiveAction[];
  updateActionProgress: (id: string, progress: number, status: ActionStatus) => void;
  verifyActionClosure: (id: string, conclusion: string) => void;

  anomalies: ContinuousAnomalyItem[];
  updateAnomalyStatus: (id: string, status: ContinuousAnomalyItem["status"]) => void;

  auditLogs: SystemAuditLog[];
  logAction: (
    action: SystemAuditLog["action"],
    resourceType: SystemAuditLog["resourceType"],
    resourceId: string,
    resourceTitle: string,
    previousValue?: string,
    newValue?: string
  ) => void;

  reportData: AuditReportData;
  updateReportData: (data: Partial<AuditReportData>) => void;
  lockFinalReport: () => void;

  rbapSchedules: RBAPScheduleItem[];
  updateRbapSchedule: (id: string, updates: Partial<RBAPScheduleItem>) => void;
  racmMatrix: RACMControlMatrixItem[];
  updateRacmItem: (id: string, updates: Partial<RACMControlMatrixItem>) => void;
  auditCommitteeKams: AuditCommitteeKAM[];
  updateAuditCommitteeKam: (id: string, updates: Partial<AuditCommitteeKAM>) => void;
  rootCauseItems: RootCauseAnalysisItem[];

  controlTests: AuditControlTest[];
  setControlTests: React.Dispatch<React.SetStateAction<AuditControlTest[]>>;
  testRuns: AuditTestRun[];
  setTestRuns: React.Dispatch<React.SetStateAction<AuditTestRun[]>>;
  auditExceptions: AuditExceptionRecord[];
  setAuditExceptions: React.Dispatch<React.SetStateAction<AuditExceptionRecord[]>>;
  reraAccounts: AuditReraAccountItem[];
  setReraAccounts: React.Dispatch<React.SetStateAction<AuditReraAccountItem[]>>;
  setFindings: React.Dispatch<React.SetStateAction<AuditFinding[]>>;
  setCorrectiveActions: React.Dispatch<React.SetStateAction<CorrectiveAction[]>>;
  setSops: React.Dispatch<React.SetStateAction<SOPDocument[]>>;

  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  unreadCount: number;

  liveSummary: AuditLiveSummaryResult | null;
  liveSummaryLoading: boolean;
  liveSummaryError: string | null;
  refreshLiveSummary: () => Promise<void>;
}

const AuditContext = createContext<AuditContextType | undefined>(undefined);

const EMPTY_REPORT_DATA: AuditReportData = {
  id: "",
  engagementId: "",
  reportNumber: "CAL/IAD/DRAFT",
  title: "Internal Audit Assurance Report",
  version: "v1.0-DRAFT",
  classification: "STRICTLY_CONFIDENTIAL",
  overallOpinion: "SATISFACTORY",
  executiveSummary: "",
  positiveObservations: [],
  keyRisksIdentified: [],
  totalFindingsSummary: { critical: 0, high: 0, medium: 0, low: 0 },
  distributionList: ["Board Audit Committee", "Chief Audit Executive"],
  isLockedFinal: false,
};

function mapPortalRoleToUiRole(roleCode: string, isSuperAdmin: boolean): RoleType {
  if (isSuperAdmin || roleCode === "AUDIT_ADMIN") return "HEAD_AUDIT";
  if (roleCode === "AUDIT_LEAD" || roleCode === "LEAD_AUDITOR") return "LEAD_AUDITOR";
  if (roleCode === "STANDARD" || roleCode === "AUDITOR") return "AUDITOR";
  if (roleCode === "AUDITEE") return "PROCESS_OWNER";
  return "READ_ONLY";
}

function makeFallbackHash(input: string) {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return `sha256_${Math.abs(hash).toString(16).padStart(16, "0")}`;
}

export const AuditProvider: React.FC<{
  initialBootstrap: AuditBootstrapPayload;
  initialTab?: NavigationTab;
  portalThemeMode?: "light" | "dark";
  children: React.ReactNode;
}> = ({ initialBootstrap, initialTab = "EXECUTIVE_DASHBOARD", portalThemeMode = "light", children }) => {
  const router = useRouter();
  const auth = initialBootstrap.auth;

  const hasAuditPermission = useCallback(
    (perm: AuditPermission) => {
      if (auth.isSuperAdmin || auth.isAuditAdmin) return true;
      return auth.permissions.includes(perm);
    },
    [auth]
  );

  const [engagements, setEngagements] = useState<AuditEngagement[]>(initialBootstrap.engagements);
  const [controls, setControls] = useState<ControlItem[]>(initialBootstrap.controls);
  const [findings, setFindings] = useState<AuditFinding[]>(initialBootstrap.findings);
  const [sops, setSops] = useState<SOPDocument[]>(initialBootstrap.sops);
  const [projects, setProjects] = useState<RealEstateProject[]>(initialBootstrap.projects);
  const [sampleTransactions, setSampleTransactions] = useState<SampleTransactionItem[]>(initialBootstrap.checklistItems);
  const [evidenceRequests, setEvidenceRequests] = useState<EvidenceRequest[]>(initialBootstrap.evidenceRequests);
  const [correctiveActions, setCorrectiveActions] = useState<CorrectiveAction[]>(initialBootstrap.correctiveActions);
  const [auditLogs, setAuditLogs] = useState<SystemAuditLog[]>(initialBootstrap.auditLogs);
  const [rbacPolicies, setRbacPolicies] = useState<any[]>(initialBootstrap.rbacPolicies);
  const [reportData, setReportData] = useState<AuditReportData>(
    initialBootstrap.reports[0] || {
      ...EMPTY_REPORT_DATA,
      engagementId: initialBootstrap.engagements[0]?.id || "",
    }
  );

  const initialDepartments: Department[] = initialBootstrap.departments.map((d) => {
    const deptControls = controls.filter((c) => c.departmentId === d.id).length;
    const deptFindings = findings.filter((f) => f.departmentId === d.id && f.findingStatus !== "FINALIZED").length;
    const deptEngs = engagements.filter((e) => e.departmentId === d.id && e.currentStage !== "CLOSED").length;
    return {
      id: d.id,
      code: d.code,
      name: d.name,
      headName: d.headName || "Department Head",
      headEmail: d.headEmail || "",
      description: d.description || `${d.name} control & audit domain`,
      totalControls: deptControls,
      openFindingsCount: deptFindings,
      inherentRisk: deptFindings > 2 ? "CRITICAL" : deptFindings > 0 ? "HIGH" : "MEDIUM",
      residualRisk: deptFindings > 1 ? "HIGH" : "LOW",
      activeEngagementsCount: deptEngs,
      processesCount: Math.max(1, Math.ceil(deptControls / 3)),
    };
  });

  const [departments, setDepartments] = useState<Department[]>(initialDepartments);

  const allUsers: UserProfile[] = initialBootstrap.users.map((u) => {
    const uma = initialBootstrap.moduleAccessRows.find((r) => r.user_id === u.id);
    const scope = uma?.scope || { type: "all" };
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: mapPortalRoleToUiRole(uma?.role_code || "STANDARD", u.id === auth.userId && auth.isSuperAdmin),
      departmentId: u.departmentId || undefined,
      title: uma?.role_code ? `${uma.role_code} (Chandak Audit Lens)` : "Enterprise Member",
      avatar: (u.name || "U").slice(0, 2).toUpperCase(),
      permittedDepartments: Array.isArray(scope.department_ids) && scope.department_ids.length > 0 ? scope.department_ids : ["ALL"],
      permittedProjects: Array.isArray(scope.project_ids) && scope.project_ids.length > 0 ? scope.project_ids.map(String) : ["ALL"],
    };
  });

  const currentScope = auth.moduleRole?.scope;
  const currentUser: UserProfile = {
    id: auth.userId,
    name: auth.fullName,
    email: auth.email || "",
    role: mapPortalRoleToUiRole(auth.roleCode, auth.isSuperAdmin),
    title: auth.roleName || auth.roleCode,
    avatar: auth.fullName.slice(0, 2).toUpperCase(),
    permittedDepartments:
      currentScope?.department_ids && currentScope.department_ids.length > 0
        ? currentScope.department_ids
        : ["ALL"],
    permittedProjects:
      currentScope?.project_ids && currentScope.project_ids.length > 0
        ? currentScope.project_ids.map(String)
        : ["ALL"],
  };

  const [activeTab, setActiveTabState] = useState<NavigationTab>(initialTab);
  useEffect(() => {
    setActiveTabState(initialTab);
  }, [initialTab]);

  const setActiveTab = useCallback(
    (tab: NavigationTab) => {
      setActiveTabState(tab);
      const slug = TAB_TO_SECTION[tab];
      router.push(slug ? `/audit/${slug}` : "/audit");
    },
    [router]
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string>("ALL");
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>("ALL");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  const [isQuickActionOpen, setIsQuickActionOpen] = useState<boolean>(false);
  const [isSystemHealthOpen, setIsSystemHealthOpen] = useState<boolean>(false);
  const [isFormulaInspectorOpen, setIsFormulaInspectorOpen] = useState<boolean>(false);
  const [formulaInspectorDefault, setFormulaInspectorDefault] = useState<
    "RERA_FORM3" | "RA_BILL_NET" | "STATISTICAL_SAMPLING" | "GST_RULE42" | "STEEL_BBS_YIELD"
  >("RERA_FORM3");

  const openFormulaInspector = (
    formula: "RERA_FORM3" | "RA_BILL_NET" | "STATISTICAL_SAMPLING" | "GST_RULE42" | "STEEL_BBS_YIELD" = "RERA_FORM3"
  ) => {
    setFormulaInspectorDefault(formula);
    setIsFormulaInspectorOpen(true);
  };

  const [theme, setTheme] = useState<"light" | "dark">(portalThemeMode);
  useEffect(() => {
    setTheme(portalThemeMode);
  }, [portalThemeMode]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  const [selectedEngagementId, setSelectedEngagementId] = useState<string>(engagements[0]?.id || "");
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);

  // Persisted Phase 2 specialized workspace states (loaded from Supabase bootstrap)
  const [reraRecords, setReraRecords] = useState<ReraComplianceRecord[]>(initialBootstrap.reraRecords || []);
  const [anomalies, setAnomalies] = useState<ContinuousAnomalyItem[]>(initialBootstrap.anomalies || []);
  const [contractorBills, setContractorBills] = useState<ContractorRABill[]>(initialBootstrap.contractorBills || []);
  const [materialReconciliations, setMaterialReconciliations] = useState<MaterialReconciliation[]>(initialBootstrap.materialReconciliations || []);
  const [landJdaAudits, setLandJdaAudits] = useState<LandTitleAndJdaAudit[]>(initialBootstrap.landJdaAudits || []);
  const [salesAudits, setSalesAudits] = useState<SalesIntegrityAudit[]>(initialBootstrap.salesAudits || []);
  const [handoverAudits, setHandoverAudits] = useState<HandoverCamAudit[]>(initialBootstrap.handoverAudits || []);
  const [costToCompletes, setCostToCompletes] = useState<CostToCompleteAudit[]>(initialBootstrap.costToCompletes || []);
  const [realEstateTaxes, setRealEstateTaxes] = useState<RealEstateTaxAudit[]>(initialBootstrap.realEstateTaxes || []);
  const [laborAudits, setLaborAudits] = useState<LaborCampAndHseAudit[]>(initialBootstrap.laborAudits || []);
  const [milestoneDemands, setMilestoneDemands] = useState<CustomerMilestoneDemandAudit[]>(initialBootstrap.milestoneDemands || []);
  const [commercialLeases, setCommercialLeases] = useState<CommercialLeaseCamAudit[]>(initialBootstrap.commercialLeases || []);
  const [form3Simulations, setForm3Simulations] = useState<MahaReraForm3Calculation[]>(initialBootstrap.form3Simulations || []);
  const [scopeItems, setScopeItems] = useState<DepartmentAuditScopeItem[]>(initialBootstrap.scopeItems || []);
  const [draftReport, setDraftReport] = useState<FYAuditReportDraft | null>(initialBootstrap.draftReport || null);
  const [userKras, setUserKras] = useState<UserKRARecord[]>(
    initialBootstrap.kraEntries.map((k: any) => ({
      id: k.id,
      userId: k.user_id || auth.userId,
      userName: k.user_name || auth.fullName,
      userRole: k.user_role || auth.roleName,
      departmentId: k.department_id || "",
      financialYear: k.financial_year || "FY2026-27",
      uploadedDocumentName: k.uploaded_document_name || undefined,
      ocrConfidenceScore: k.ocr_confidence_score ? Number(k.ocr_confidence_score) : undefined,
      kras: Array.isArray(k.kras) ? k.kras : [],
      finalizedScope: Array.isArray(k.finalized_scope) ? k.finalized_scope : [],
      auditorAssigned: k.auditor_assigned || auth.fullName,
      status: k.status || "DRAFT_UPLOADED",
      lastUpdated: String(k.updated_at || k.created_at || "").slice(0, 10),
    }))
  );

  const [rbapSchedules, setRbapSchedules] = useState<RBAPScheduleItem[]>(
    initialBootstrap.rbapSchedules || []
  );
  const [racmMatrix, setRacmMatrix] = useState<RACMControlMatrixItem[]>(
    initialBootstrap.racmMatrix || []
  );
  const [auditCommitteeKams, setAuditCommitteeKams] = useState<AuditCommitteeKAM[]>(
    initialBootstrap.auditCommitteeKams || []
  );
  const [rootCauseItems] = useState<RootCauseAnalysisItem[]>(
    initialBootstrap.rootCauseItems || []
  );
  const [controlTests, setControlTests] = useState<AuditControlTest[]>(initialBootstrap.controlTests || []);
  const [testRuns, setTestRuns] = useState<AuditTestRun[]>(initialBootstrap.testRuns || []);
  const [auditExceptions, setAuditExceptions] = useState<AuditExceptionRecord[]>(initialBootstrap.auditExceptions || []);
  const [reraAccounts, setReraAccounts] = useState<AuditReraAccountItem[]>(initialBootstrap.reraAccounts || []);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [liveSummary, setLiveSummary] = useState<AuditLiveSummaryResult | null>(null);
  const [liveSummaryLoading, setLiveSummaryLoading] = useState<boolean>(true);
  const [liveSummaryError, setLiveSummaryError] = useState<string | null>(null);

  const refreshLiveSummary = useCallback(async () => {
    setLiveSummaryLoading(true);
    setLiveSummaryError(null);
    try {
      const summary = await getAuditLiveSummaryAction();
      setLiveSummary(summary);
    } catch (err) {
      setLiveSummaryError(err instanceof Error ? err.message : "Failed to load live tracking summary.");
    } finally {
      setLiveSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshLiveSummary();
  }, [refreshLiveSummary]);

  const [isCopilotOpen, setIsCopilotOpen] = useState(false);
  const [copilotMessages, setCopilotMessages] = useState<CopilotMessage[]>([
    {
      id: "MSG-INIT",
      sender: "COPILOT",
      text: `Signed in as ${auth.fullName} (${auth.roleName}). Ask about live findings, open CAPAs, RERA Form-3, or engagement progress.`,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);

  const addToast = useCallback((title: string, message: string, type: ToastNotification["type"] = "SUCCESS") => {
    const id = `TST-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ id, title, message, type, timestamp: "Just now" }, ...prev.slice(0, 4)]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const switchUserRole = useCallback(() => {
    addToast(
      "Enterprise Portal RBAC",
      "Role switching is governed by IAM. Configure module roles under Access & Roles.",
      "INFO"
    );
  }, [addToast]);

  const logAction = useCallback(
    (
      action: SystemAuditLog["action"],
      resourceType: SystemAuditLog["resourceType"],
      resourceId: string,
      resourceTitle: string,
      previousValue?: string,
      newValue?: string
    ) => {
      const entry: SystemAuditLog = {
        id: `LOG-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
        actorUserId: currentUser.id,
        actorName: currentUser.name,
        actorRole: currentUser.role,
        action,
        resourceType,
        resourceId,
        resourceTitle,
        previousValue,
        newValue,
        ipAddress: "portal",
        sha256Signature: makeFallbackHash(`${currentUser.id}:${action}:${resourceId}:${Date.now()}`),
      };
      setAuditLogs((prev) => [entry, ...prev]);
    },
    [currentUser]
  );

  // Domain mutations backed by live Supabase Server Actions
  const addDepartment = (dept: Omit<Department, "id">) => {
    const id = `DEPT-${Date.now().toString().slice(-4)}`;
    setDepartments((prev) => [...prev, { ...dept, id }]);
    addToast("Department Scoped", `${dept.name} added to working audit universe`, "INFO");
  };

  const addProject = (proj: Omit<RealEstateProject, "id">) => {
    if (!hasAuditPermission("AUDIT_PLAN_MANAGE")) {
      addToast("Permission Denied", "AUDIT_PLAN_MANAGE permission required.", "ERROR");
      return;
    }
    const tempId = `PRJ-${Date.now().toString().slice(-4)}`;
    setProjects((prev) => [...prev, { ...proj, id: tempId }]);
    void saveAuditProjectAction({
      name: proj.name,
      code: proj.code,
      location: proj.location,
      entityName: proj.entityName,
      reraNumber: proj.reraNumber,
      projectValueCr: proj.projectValueCr,
      status: proj.status,
      launchYear: proj.launchYear,
      riskRating: proj.riskRating,
    }).then((res) => {
      if (!res.success) {
        addToast("Save Failed", res.error || "Could not save project.", "ERROR");
      } else if (res.data) {
        setProjects((prev) => prev.map((p) => (p.id === tempId ? { ...p, id: res.data.id } : p)));
        addToast("Project Saved", `${proj.name} persisted to Supabase.`, "SUCCESS");
      }
    });
  };

  const refreshAuditData = useCallback(async () => {
    try {
      const fresh = await fetchAuditBootstrapAction();
      setSops(fresh.sops);
      setControls(fresh.controls);
      setFindings(fresh.findings);
      setCorrectiveActions(fresh.correctiveActions);
      setEvidenceRequests(fresh.evidenceRequests);
      setEngagements(fresh.engagements);
      setAuditLogs(fresh.auditLogs);
      if (fresh.controlTests) setControlTests(fresh.controlTests);
      if (fresh.testRuns) setTestRuns(fresh.testRuns);
      if (fresh.auditExceptions) setAuditExceptions(fresh.auditExceptions);
      if (fresh.reraAccounts) setReraAccounts(fresh.reraAccounts);
      router.refresh();
    } catch (err) {
      console.error("Failed refreshing Audit Lens state:", err);
    }
  }, [router]);

  const addSOP = async (sop: Omit<SOPDocument, "id">): Promise<SOPDocument | null> => {
    if (!hasAuditPermission("AUDIT_SOP_MANAGE")) {
      addToast("Permission Denied", "AUDIT_SOP_MANAGE permission required.", "ERROR");
      return null;
    }
    const tempId = `SOP-${Date.now()}`;
    setSops((prev) => [{ ...sop, id: tempId }, ...prev]);
    const res = await saveAuditSopAction({
      code: sop.code,
      title: sop.title,
      departmentId: sop.departmentId,
      version: sop.version,
      status: sop.status,
      effectiveDate: sop.effectiveDate,
      expiryDate: sop.expiryDate,
      ownerName: sop.ownerName,
      approverName: sop.approverName,
      fileName: sop.fileName,
      fileUrl: sop.fileUrl,
      storagePath: sop.storagePath,
      fileSizeBytes: sop.fileSizeBytes,
      summary: sop.summary,
      tags: sop.tags,
      clauses: sop.clauses,
    });
    if (!res.success) {
      setSops((prev) => prev.filter((s) => s.id !== tempId));
      addToast("Save Failed", res.error || "Could not save SOP.", "ERROR");
      return null;
    }
    if (res.data) {
      const mappedClauses = Array.isArray((res as any).clauses) && (res as any).clauses.length > 0
        ? (res as any).clauses.map((c: any) => ({
            id: c.id,
            clauseNumber: c.clause_number,
            title: c.title,
            content: c.content,
            mandatoryRequirement: Boolean(c.mandatory_requirement),
            delegationOfAuthority: c.delegation_of_authority || undefined,
            metadata: c.metadata || {},
          }))
        : sop.clauses;
      const savedDoc: SOPDocument = { ...sop, id: res.data.id, clauses: mappedClauses };
      setSops((prev) => prev.map((s) => (s.id === tempId ? savedDoc : s)));
      addToast("SOP Saved", `${sop.title} stored in Supabase.`, "SUCCESS");
      return savedDoc;
    }
    return null;
  };

  const updateSOP = (id: string, updates: Partial<SOPDocument>) => {
    const existing = sops.find((s) => s.id === id);
    setSops((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));
    if (updates.clauses && existing && updates.clauses.length > existing.clauses.length) {
      const added = updates.clauses[updates.clauses.length - 1];
      void appendAuditSopClauseAction(id, added).then((res) => {
        if (!res.success) addToast("Clause Save Failed", res.error || "Could not persist clause.", "ERROR");
        else addToast("Clause Appended", `${added.clauseNumber} stored in Supabase.`, "SUCCESS");
      });
    } else {
      addToast("SOP Updated", "SOP metadata updated.", "INFO");
    }
  };

  const addControl = (ctrl: Omit<ControlItem, "id">) => {
    if (!hasAuditPermission("AUDIT_PLAN_MANAGE")) {
      addToast("Permission Denied", "AUDIT_PLAN_MANAGE permission required.", "ERROR");
      return;
    }
    const tempId = `CTL-${Date.now()}`;
    setControls((prev) => [{ ...ctrl, id: tempId }, ...prev]);
    void saveAuditControlAction(ctrl).then((res) => {
      if (!res.success) {
        setControls((prev) => prev.filter((c) => c.id !== tempId));
        addToast("Control Save Failed", res.error || "Could not save control.", "ERROR");
      } else if (res.data) {
        setControls((prev) => prev.map((c) => (c.id === tempId ? { ...c, id: res.data.id } : c)));
        addToast("Control Added", `${ctrl.title} persisted to Supabase.`, "SUCCESS");
      }
    });
  };

  const updateControl = (id: string, updates: Partial<ControlItem>) => {
    setControls((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
    void updateAuditControlAction(id, {
      historicalEffectiveness: updates.historicalEffectiveness,
      residualRisk: updates.residualRisk,
      testProcedure: updates.testProcedure,
    }).then((res) => {
      if (!res.success) addToast("Control Update Failed", res.error || "Could not update control.", "ERROR");
    });
  };

  // Shared Phase 2 persistence helpers (avoid duplicated state + DB mutation boilerplate)
  const updateSubledger = <T extends { id: string }>(
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    domainType: RealEstateSubledgerDomain,
    id: string,
    updates: Partial<T>
  ) => {
    let updatedItem: T | null = null;
    setter((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          updatedItem = { ...item, ...updates };
          return updatedItem;
        }
        return item;
      })
    );
    if (updatedItem) {
      void saveAuditRealEstateSubledgerAction(domainType, updatedItem).then((res) => {
        if (!res.success) addToast("Save Failed", res.error || "Could not update record.", "ERROR");
      });
    }
  };

  const updateFrameworkItem = <T extends { id: string }>(
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    frameworkType: FrameworkRecordType,
    id: string,
    updates: Partial<T>
  ) => {
    let updatedItem: T | null = null;
    setter((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          updatedItem = { ...item, ...updates };
          return updatedItem;
        }
        return item;
      })
    );
    if (updatedItem) {
      void saveAuditFrameworkRecordAction(frameworkType, updatedItem).then((res) => {
        if (!res.success) addToast("Framework Save Failed", res.error || "Could not update record.", "ERROR");
      });
    }
  };

  const createEngagement = (eng: Partial<AuditEngagement>) => {
    if (!hasAuditPermission("AUDIT_ENGAGEMENTS_MANAGE")) {
      addToast("Permission Denied", "AUDIT_ENGAGEMENTS_MANAGE permission required.", "ERROR");
      return;
    }
    const tempId = `ENG-${Date.now()}`;
    const newEng: AuditEngagement = {
      id: tempId,
      engagementCode: eng.engagementCode || `AUD-2026-${Date.now().toString().slice(-3)}`,
      title: eng.title || "Untitled Audit Engagement",
      departmentId: eng.departmentId || departments[0]?.id || "",
      projectId: eng.projectId,
      financialYear: eng.financialYear || "FY2026-27",
      quarter: eng.quarter || "Q3",
      currentStage: "PROPOSED",
      stageProgressPercent: 5,
      leadAuditor: eng.leadAuditor || currentUser.name,
      auditManager: currentUser.name,
      headApprover: "Chief Audit Executive",
      plannedStartDate: eng.plannedStartDate || new Date().toISOString().slice(0, 10),
      plannedEndDate: eng.plannedEndDate || "2026-12-31",
      objectives: eng.objectives || ["Evaluate design & operating effectiveness of key controls."],
      scope: eng.scope || ["In-scope transactions and compliance records."],
      scopeExclusions: eng.scopeExclusions || [],
      materialityThresholdCr: eng.materialityThresholdCr || 0.5,
      overallRiskRating: eng.overallRiskRating || "HIGH",
      aiSuggestedScope: Boolean(eng.aiSuggestedScope),
      aiScopingRationale: eng.aiScopingRationale,
    };
    setEngagements((prev) => [newEng, ...prev]);
    void createAuditEngagementAction(newEng).then((res) => {
      if (!res.success) {
        setEngagements((prev) => prev.filter((e) => e.id !== tempId));
        addToast("Create Failed", res.error || "Could not create engagement.", "ERROR");
      } else if (res.data) {
        setEngagements((prev) => prev.map((e) => (e.id === tempId ? { ...e, id: res.data.id } : e)));
        setSelectedEngagementId(res.data.id);
        addToast("Engagement Created", `${newEng.title} persisted to Supabase.`, "SUCCESS");
      }
    });
  };

  const advanceEngagementStage = (id: string, nextStage: EngagementStage) => {
    if (!hasAuditPermission("AUDIT_ENGAGEMENTS_MANAGE")) {
      addToast("Permission Denied", "AUDIT_ENGAGEMENTS_MANAGE permission required.", "ERROR");
      return;
    }
    const stageOrder: EngagementStage[] = [
      "PROPOSED",
      "RISK_ASSESSMENT",
      "PLANNING",
      "SCOPE_APPROVAL",
      "FIELDWORK",
      "EVIDENCE_COLLECTION",
      "TESTING",
      "DRAFT_FINDINGS",
      "INTERNAL_REVIEW",
      "MANAGEMENT_DISCUSSION",
      "MANAGEMENT_RESPONSE",
      "DRAFT_REPORT_APPROVAL",
      "FINAL_REPORT_ISSUED",
      "ACTION_MONITORING",
      "CLOSED",
    ];
    const idx = stageOrder.indexOf(nextStage);
    const progress = idx >= 0 ? Math.min(100, Math.round(((idx + 1) / stageOrder.length) * 100)) : 50;
    setEngagements((prev) =>
      prev.map((e) => (e.id === id ? { ...e, currentStage: nextStage, stageProgressPercent: progress } : e))
    );
    void advanceAuditStageAction(id, nextStage, progress).then((res) => {
      if (!res.success) addToast("Stage Update Failed", res.error || "Failed to advance stage.", "ERROR");
      else addToast("Stage Advanced", `Engagement moved to ${nextStage.replace(/_/g, " ")}.`, "SUCCESS");
    });
  };

  const createEvidenceRequest = (req: Partial<EvidenceRequest>) => {
    if (!hasAuditPermission("AUDIT_EVIDENCE_UPLOAD")) {
      addToast("Permission Denied", "AUDIT_EVIDENCE_UPLOAD permission required.", "ERROR");
      return;
    }
    const tempId = `EV-${Date.now()}`;
    const newReq: EvidenceRequest = {
      id: tempId,
      requestCode: `EVR-${Date.now().toString().slice(-4)}`,
      engagementId: req.engagementId || selectedEngagementId,
      departmentId: req.departmentId || departments[0]?.id || "",
      title: req.title || "Evidence Request",
      description: req.description || "",
      requestedBy: currentUser.name,
      assignedOwner: req.assignedOwner || "Process Owner",
      assignedOwnerEmail: req.assignedOwnerEmail || "",
      dueDate: req.dueDate || new Date().toISOString().slice(0, 10),
      status: "REQUESTED",
      urgency: req.urgency || "NORMAL",
      commentsCount: 0,
    };
    setEvidenceRequests((prev) => [newReq, ...prev]);
    void createEvidenceRequestAction(newReq).then((res) => {
      if (!res.success) {
        setEvidenceRequests((prev) => prev.filter((r) => r.id !== tempId));
        addToast("Create Failed", res.error || "Could not create evidence request.", "ERROR");
      } else if (res.data) {
        setEvidenceRequests((prev) => prev.map((r) => (r.id === tempId ? { ...r, id: res.data.id, requestCode: res.data.request_code } : r)));
        addToast("Evidence Demand Issued", newReq.title, "SUCCESS");
      }
    });
  };

  const submitEvidenceFile = async (id: string, fileName: string, fileSizeBytes: number, file?: File): Promise<boolean> => {
    if (!hasAuditPermission("AUDIT_EVIDENCE_UPLOAD")) {
      addToast("Permission Denied", "AUDIT_EVIDENCE_UPLOAD permission required.", "ERROR");
      return false;
    }
    if (!file) {
      addToast("Select File", "Choose a file from disk to upload to the evidence vault.", "WARNING");
      return false;
    }
    const formData = new FormData();
    formData.append("file", file);
    formData.append("bucket", "evidence-vault");
    formData.append("entityId", id);

    try {
      const r = await fetch("/api/audit/upload", { method: "POST", body: formData });
      const raw = await r.text();
      let json: any = null;
      try {
        json = raw ? JSON.parse(raw) : null;
      } catch {
        json = null;
      }
      if (!r.ok || !json?.success) {
        addToast("Upload Failed", json?.error || `Could not upload evidence (HTTP ${r.status}).`, "ERROR");
        return false;
      }
      const resolvedUrl = json.viewUrl || json.fileUrl || "";
      setEvidenceRequests((prev) =>
        prev.map((ev) =>
          ev.id === id
            ? {
                ...ev,
                status: "SUBMITTED",
                submittedFileName: json.fileName || fileName,
                fileUrl: resolvedUrl,
                storagePath: json.storagePath,
                mimeType: json.mimeType || file.type,
                fileSizeBytes: json.fileSizeBytes || fileSizeBytes,
                sha256Hash: json.sha256Hash,
                submittedAt: new Date().toISOString().replace("T", " ").slice(0, 16),
              }
            : ev
        )
      );
      addToast("Evidence Uploaded", `${fileName} hashed & stored in Supabase Storage.`, "SUCCESS");
      return true;
    } catch (err: any) {
      addToast("Upload Error", err?.message || "Network error uploading file.", "ERROR");
      return false;
    }
  };

  const updateEvidenceStatus = (id: string, status: EvidenceStatus, notes?: string) => {
    if (!hasAuditPermission("AUDIT_FIELDWORK")) {
      addToast("Permission Denied", "AUDIT_FIELDWORK permission required to verify or reject evidence.", "ERROR");
      return;
    }
    const prevSnapshot = evidenceRequests.find((r) => r.id === id);
    setEvidenceRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status, auditReviewNotes: notes ?? r.auditReviewNotes } : r))
    );
    void updateEvidenceStatusAction(id, status, notes).then((res) => {
      if (!res.success) {
        if (prevSnapshot) {
          setEvidenceRequests((prev) => prev.map((r) => (r.id === id ? prevSnapshot : r)));
        }
        addToast("Update Failed", res.error || "Could not update evidence status.", "ERROR");
      } else {
        addToast("Evidence Updated", `Marked as ${status.replace(/_/g, " ")}.`, "SUCCESS");
      }
    });
  };

  const updateTestResult = (
    id: string,
    status: "PASS" | "FAIL_EXCEPTION" | "INSUFFICIENT_EVIDENCE",
    notes?: string
  ) => {
    if (!hasAuditPermission("AUDIT_FIELDWORK")) {
      addToast("Permission Denied", "AUDIT_FIELDWORK permission required to record test results.", "ERROR");
      return;
    }
    const prevSnapshot = sampleTransactions.find((t) => t.id === id);
    setSampleTransactions((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              testStatus: status,
              actualResult: notes !== undefined ? notes : t.actualResult,
              exceptionNotes: notes ?? t.exceptionNotes,
              testedBy: currentUser.name,
              testedAt: new Date().toISOString().slice(0, 10),
            }
          : t
      )
    );
    void updateAuditTestResultAction(id, status, notes).then((res) => {
      if (!res.success) {
        if (prevSnapshot) {
          setSampleTransactions((prev) => prev.map((t) => (t.id === id ? prevSnapshot : t)));
        }
        addToast("Test Update Failed", res.error || "Failed to update workpaper.", "ERROR");
      }
    });
  };

  const bulkUpdateTestResults = (
    ids: string[],
    status: "PASS" | "FAIL_EXCEPTION" | "INSUFFICIENT_EVIDENCE"
  ) => {
    if (!hasAuditPermission("AUDIT_FIELDWORK")) {
      addToast("Permission Denied", "AUDIT_FIELDWORK permission required.", "ERROR");
      return;
    }
    ids.forEach((id) => updateTestResult(id, status));
  };

  const createFinding = async (f: Partial<AuditFinding>): Promise<boolean> => {
    if (!hasAuditPermission("AUDIT_FINDINGS_MANAGE")) {
      addToast("Permission Denied", "AUDIT_FINDINGS_MANAGE permission required.", "ERROR");
      return false;
    }
    const tempId = `FND-${Date.now()}`;
    const newFinding: AuditFinding = {
      id: tempId,
      findingCode: `FND-AUD-${Date.now().toString().slice(-4)}`,
      engagementId: f.engagementId || selectedEngagementId,
      departmentId: f.departmentId || departments[0]?.id || "",
      projectId: f.projectId,
      title: f.title || "Untitled Audit Observation",
      riskRating: f.riskRating || "HIGH",
      criteria: f.criteria || "",
      condition: f.condition || "",
      cause: f.cause || "",
      consequence: f.consequence || "",
      correctiveAction: f.correctiveAction || "",
      affectedPopulationText: f.affectedPopulationText || "",
      sampleExceptionsCount: f.sampleExceptionsCount || 1,
      financialExposureINR: f.financialExposureINR || 0,
      exposureCategory: f.exposureCategory,
      actionOwnerName: f.actionOwnerName || "",
      targetClosureDate: f.targetClosureDate || "",
      findingStatus: "DRAFT",
      isAiGeneratedProposal: Boolean(f.isAiGeneratedProposal),
      aiSimilarityChecked: true,
    };
    setFindings((prev) => [newFinding, ...prev]);
    const res = await createAuditFindingAction(newFinding);
    if (!res.success) {
      setFindings((prev) => prev.filter((item) => item.id !== tempId));
      addToast("Save Failed", res.error || "Could not create finding.", "ERROR");
      return false;
    }
    if (res.data) {
      setFindings((prev) => prev.map((item) => (item.id === tempId ? { ...item, id: res.data.id, findingCode: res.data.finding_code } : item)));
      addToast("Finding Created", `${newFinding.title} persisted to Supabase.`, "SUCCESS");
    }
    return true;
  };

  const submitManagementResponse = (id: string, response: string) => {
    if (!hasAuditPermission("AUDIT_CAPA_RESPOND") && !hasAuditPermission("AUDIT_FINDINGS_MANAGE")) {
      addToast("Permission Denied", "AUDIT_CAPA_RESPOND permission required.", "ERROR");
      return;
    }
    const prevSnapshot = findings.find((f) => f.id === id);
    setFindings((prev) =>
      prev.map((f) =>
        f.id === id
          ? {
              ...f,
              managementResponse: response,
              managementResponseBy: currentUser.name,
              managementResponseDate: new Date().toISOString().slice(0, 10),
              findingStatus: "AGREED",
            }
          : f
      )
    );
    void submitAuditManagementResponseAction(id, response).then((res) => {
      if (!res.success) {
        if (prevSnapshot) setFindings((prev) => prev.map((f) => (f.id === id ? prevSnapshot : f)));
        addToast("Response Failed", res.error || "Could not submit response.", "ERROR");
      } else {
        addToast("Response Recorded", "Management response synced to Supabase.", "SUCCESS");
      }
    });
  };

  const updateFindingStatus = (id: string, status: AuditFinding["findingStatus"]) => {
    if (!hasAuditPermission("AUDIT_FINDINGS_MANAGE")) {
      addToast("Permission Denied", "AUDIT_FINDINGS_MANAGE permission required.", "ERROR");
      return;
    }
    const prevSnapshot = findings.find((f) => f.id === id);
    setFindings((prev) => prev.map((f) => (f.id === id ? { ...f, findingStatus: status } : f)));
    void updateAuditFindingStatusAction(id, status).then((res) => {
      if (!res.success) {
        if (prevSnapshot) setFindings((prev) => prev.map((f) => (f.id === id ? prevSnapshot : f)));
        addToast("Status Update Failed", res.error || "Failed to update status.", "ERROR");
      }
    });
  };

  const updateActionProgress = (id: string, progress: number, status: ActionStatus) => {
    if (!hasAuditPermission("AUDIT_CAPA_RESPOND") && !hasAuditPermission("AUDIT_CAPA_MANAGE")) {
      addToast("Permission Denied", "AUDIT_CAPA_RESPOND permission required.", "ERROR");
      return;
    }
    const prevSnapshot = correctiveActions.find((a) => a.id === id);
    setCorrectiveActions((prev) => prev.map((a) => (a.id === id ? { ...a, progressPercent: progress, status } : a)));
    void updateAuditCapaProgressAction(id, progress, status).then((res) => {
      if (!res.success) {
        if (prevSnapshot) setCorrectiveActions((prev) => prev.map((a) => (a.id === id ? prevSnapshot : a)));
        addToast("CAPA Update Failed", res.error || "Failed to update progress.", "ERROR");
      } else {
        addToast("CAPA Updated", `Progress set to ${progress}%.`, "SUCCESS");
      }
    });
  };

  const verifyActionClosure = (id: string, conclusion: string) => {
    if (!hasAuditPermission("AUDIT_CAPA_MANAGE")) {
      addToast("Permission Denied", "AUDIT_CAPA_MANAGE permission required to close CAPA.", "ERROR");
      return;
    }
    const prevSnapshot = correctiveActions.find((a) => a.id === id);
    setCorrectiveActions((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              status: "CLOSED",
              progressPercent: 100,
              validationConclusion: conclusion,
              validatedBy: currentUser.name,
              validatedAt: new Date().toISOString().slice(0, 10),
            }
          : a
      )
    );
    void verifyAuditCapaClosureAction(id, conclusion).then((res) => {
      if (!res.success) {
        if (prevSnapshot) setCorrectiveActions((prev) => prev.map((a) => (a.id === id ? prevSnapshot : a)));
        addToast("Closure Failed", res.error || "Could not close CAPA.", "ERROR");
      } else {
        addToast("CAPA Verified & Closed", conclusion, "SUCCESS");
      }
    });
  };

  const updateReportData = (data: Partial<AuditReportData>) => {
    const updated = { ...reportData, ...data };
    setReportData(updated);
    void saveAuditReportAction({
      id: updated.id || undefined,
      engagementId: updated.engagementId,
      title: updated.title,
      executiveSummary: updated.executiveSummary,
      overallOpinion: updated.overallOpinion,
      classification: updated.classification,
      reportData: updated,
    }).then((res) => {
      if (res.success && res.data?.id) setReportData((prev) => ({ ...prev, id: res.data.id }));
    });
  };

  const lockFinalReport = () => {
    if (!hasAuditPermission("AUDIT_REPORT_APPROVE")) {
      addToast("Permission Denied", "AUDIT_REPORT_APPROVE permission required to sign off.", "ERROR");
      return;
    }
    if (!reportData.id) {
      addToast("Save Draft First", "Save the audit report before locking final sign-off.", "WARNING");
      return;
    }
    setReportData((prev) => ({
      ...prev,
      isLockedFinal: true,
      issuedDate: new Date().toISOString().slice(0, 10),
      signedByHead: currentUser.name,
    }));
    void lockFinalAuditReportAction(reportData.id).then((res) => {
      if (!res.success) addToast("Lock Failed", res.error || "Could not lock final report.", "ERROR");
      else addToast("Final Report Locked", "Signed and frozen with cryptographic audit trail.", "SUCCESS");
    });
  };

  const saveRbacPolicy = async (roleCode: string, updates: Record<string, boolean>) => {
    const prevPolicies = rbacPolicies;
    setRbacPolicies((prev) => prev.map((p) => (p.role_code === roleCode ? { ...p, ...updates } : p)));
    const res = await saveAuditRbacPolicyAction(roleCode, updates);
    if (!res.success) {
      setRbacPolicies(prevPolicies);
      addToast("Policy Update Failed", res.error || "Could not update policy.", "ERROR");
    } else {
      addToast("Policy Saved", `Updated field-level policy for ${roleCode}.`, "SUCCESS");
    }
  };

  const sendCopilotMessage = async (text: string) => {
    const trimmed = String(text || "").trim();
    if (!trimmed) return;
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const msgId = `AI-${Date.now() + 1}`;
    setCopilotMessages((prev) => [
      ...prev,
      { id: `USR-${Date.now()}`, sender: "USER", text: trimmed, timestamp: now },
      { id: msgId, sender: "COPILOT", text: "Analyzing Audit Lens records…", timestamp: now },
    ]);

    try {
      const res = await fetch("/api/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          moduleCode: "AUDIT_LENS",
          contextPath: typeof window !== "undefined" ? window.location.pathname : "/audit",
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.message || `Copilot request failed (${res.status})`);
      }

      if (!res.body) {
        throw new Error("No response stream received.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const clean = line.trim();
          if (!clean) continue;
          if (clean.startsWith("data:")) {
            const raw = clean.slice(5).trim();
            if (raw === "[DONE]") continue;
            try {
              const parsed = JSON.parse(raw);
              const chunk = parsed?.delta || parsed?.token || parsed?.text || parsed?.content || "";
              if (chunk) accumulated += chunk;
            } catch {
              accumulated += raw;
            }
          } else {
            accumulated += line + "\n";
          }
        }

        if (accumulated.trim()) {
          setCopilotMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, text: accumulated.trim() } : m))
          );
        }
      }

      if (!accumulated.trim()) {
        setCopilotMessages((prev) =>
          prev.map((m) =>
            m.id === msgId ? { ...m, text: "No response was returned by the Copilot service." } : m
          )
        );
      }
    } catch (err: any) {
      setCopilotMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, text: `Unable to reach Copilot: ${err?.message || "Service error"}` }
            : m
        )
      );
    }
  };

  return (
    <AuditContext.Provider
      value={{
        currentUser,
        authContext: auth,
        hasAuditPermission,
        switchUserRole,
        allUsers,
        rbacPolicies,
        saveRbacPolicy,
        moduleAccessRows: initialBootstrap.moduleAccessRows,
        moduleRoles: initialBootstrap.moduleRoles,
        activeTab,
        setActiveTab,
        selectedProjectId,
        setSelectedProjectId,
        selectedDepartmentId,
        setSelectedDepartmentId,
        theme,
        toggleTheme,
        isSidebarCollapsed,
        setIsSidebarCollapsed,
        isMobileSidebarOpen,
        setIsMobileSidebarOpen,
        selectedEngagementId,
        setSelectedEngagementId,
        isCommandPaletteOpen,
        setIsCommandPaletteOpen,
        isQuickActionOpen,
        setIsQuickActionOpen,
        isSystemHealthOpen,
        setIsSystemHealthOpen,
        isFormulaInspectorOpen,
        setIsFormulaInspectorOpen,
        formulaInspectorDefault,
        setFormulaInspectorDefault,
        openFormulaInspector,
        toasts,
        addToast,
        removeToast,
        departments,
        addDepartment,
        projects,
        addProject,
        reraRecords,
        updateReraRecord: (id, u) => {
          let nextRec: ReraComplianceRecord | null = null;
          setReraRecords((p) =>
            p.map((r) => {
              if (r.id === id) {
                nextRec = { ...r, ...u };
                return nextRec;
              }
              return r;
            })
          );
          if (nextRec) {
            void saveAuditReraRecordAction(nextRec).then((res) => {
              if (!res.success) addToast("RERA Save Failed", res.error || "Failed to save RERA status.", "ERROR");
            });
          }
        },
        contractorBills,
        addContractorBill: (b) => {
          const tempId = `RAB-${Date.now()}`;
          const item = { ...b, id: tempId };
          setContractorBills((p) => [item, ...p]);
          void saveAuditContractorBillAction({ ...b }).then((res) => {
            if (!res.success) addToast("RA Bill Save Failed", res.error || "Could not create bill.", "ERROR");
            else if (res.data) setContractorBills((p) => p.map((x) => (x.id === tempId ? { ...x, id: res.data.id } : x)));
          });
        },
        updateContractorBill: (id, u) => {
          let nextBill: ContractorRABill | null = null;
          setContractorBills((p) =>
            p.map((b) => {
              if (b.id === id) {
                nextBill = { ...b, ...u };
                return nextBill;
              }
              return b;
            })
          );
          if (nextBill) {
            void saveAuditContractorBillAction(nextBill).then((res) => {
              if (!res.success) addToast("RA Bill Update Failed", res.error || "Failed to save bill.", "ERROR");
            });
          }
        },
        issueBillDebitNote: (id, amt, reason) => {
          const dnRef = `DN-${Date.now().toString().slice(-5)}`;
          let nextBill: ContractorRABill | null = null;
          setContractorBills((p) =>
            p.map((b) => {
              if (b.id === id) {
                nextBill = {
                  ...b,
                  debitNoteIssuedINR: amt,
                  debitNoteRef: dnRef,
                  auditConclusion: "HELD_RECOVERY_DEBIT_NOTE",
                  seniorAuditorNotes: reason,
                };
                return nextBill;
              }
              return b;
            })
          );
          if (nextBill) {
            void saveAuditContractorBillAction(nextBill).then((res) => {
              if (!res.success) addToast("Debit Note Failed", res.error || "Failed to issue debit note.", "ERROR");
              else addToast("Debit Note Persisted", `${dnRef} saved to Supabase.`, "SUCCESS");
            });
          }
        },
        materialReconciliations,
        updateMaterialReconciliation: (id, u) => {
          let nextRecon: MaterialReconciliation | null = null;
          setMaterialReconciliations((p) =>
            p.map((m) => {
              if (m.id === id) {
                nextRecon = { ...m, ...u };
                return nextRecon;
              }
              return m;
            })
          );
          if (nextRecon) {
            void saveAuditMaterialReconciliationAction(nextRecon).then((res) => {
              if (!res.success) addToast("Reconciliation Failed", res.error || "Failed to save.", "ERROR");
            });
          }
        },
        landJdaAudits,
        updateLandAudit: (id, u) => updateSubledger(setLandJdaAudits, "LAND_JDA", id, u),
        salesAudits,
        updateSalesAudit: (id, u) => updateSubledger(setSalesAudits, "SALES_INTEGRITY", id, u),
        handoverAudits,
        updateHandoverAudit: (id, u) => updateSubledger(setHandoverAudits, "HANDOVER_CAM", id, u),
        costToCompletes,
        updateCostToComplete: (id, u) => updateSubledger(setCostToCompletes, "COST_TO_COMPLETE", id, u),
        realEstateTaxes,
        updateRealEstateTax: (id, u) => updateSubledger(setRealEstateTaxes, "REAL_ESTATE_TAX", id, u),
        laborAudits,
        addLaborAudit: (l) => {
          const tempId = `LAB-${Date.now()}`;
          const item = { ...l, id: tempId };
          setLaborAudits((p) => [item, ...p]);
          void saveAuditRealEstateSubledgerAction("LABOR_HSE", item).then((res) => {
            if (!res.success) addToast("Labor Audit Save Failed", res.error || "Could not create.", "ERROR");
            else if (res.data) setLaborAudits((p) => p.map((x) => (x.id === tempId ? { ...x, id: res.data.id } : x)));
          });
        },
        updateLaborAudit: (id, u) => updateSubledger(setLaborAudits, "LABOR_HSE", id, u),
        issueGhostWorkerDebitNote: (id, amt, reason) =>
          updateSubledger(setLaborAudits, "LABOR_HSE", id, {
            auditConclusion: "GHOST_WORKER_DEBIT_ISSUED",
            uncollectedSafetyFinesINR: amt,
            seniorAuditorNotes: reason,
          } as Partial<LaborCampAndHseAudit>),
        milestoneDemands,
        updateMilestoneDemand: (id, u) => updateSubledger(setMilestoneDemands, "MILESTONE_DEMAND", id, u),
        commercialLeases,
        updateCommercialLease: (id, u) => updateSubledger(setCommercialLeases, "COMMERCIAL_LEASE", id, u),
        form3Simulations,
        addForm3Simulation: (s) => {
          setForm3Simulations((p) => [s, ...p.filter((x) => x.projectId !== s.projectId)]);
          void saveAuditForm3SimulationAction(s).then((res) => {
            if (!res.success) addToast("Form-3 Save Failed", res.error || "Could not persist simulation.", "ERROR");
          });
        },
        updateForm3Simulation: (pid, u) => {
          let nextSim: MahaReraForm3Calculation | null = null;
          setForm3Simulations((p) =>
            p.map((f) => {
              if (f.projectId === pid) {
                nextSim = { ...f, ...u };
                return nextSim;
              }
              return f;
            })
          );
          if (nextSim) {
            void saveAuditForm3SimulationAction(nextSim).then((res) => {
              if (!res.success) addToast("Form-3 Update Failed", res.error || "Could not save Form-3.", "ERROR");
            });
          }
        },
        scopeItems,
        addScopeItem: (i) => {
          const tempId = `SCP-${Date.now()}`;
          const item = { ...i, id: tempId };
          setScopeItems((p) => [item, ...p]);
          void saveAuditScopeItemAction(item).then((res) => {
            if (!res.success) addToast("Scope Item Save Failed", res.error || "Could not save checkpoint.", "ERROR");
            else if (res.data) setScopeItems((p) => p.map((x) => (x.id === tempId ? { ...x, id: res.data.id } : x)));
          });
        },
        updateScopeItem: (id, u) => {
          let nextItem: DepartmentAuditScopeItem | null = null;
          setScopeItems((p) =>
            p.map((s) => {
              if (s.id === id) {
                nextItem = { ...s, ...u };
                return nextItem;
              }
              return s;
            })
          );
          if (nextItem) {
            void saveAuditScopeItemAction(nextItem).then((res) => {
              if (!res.success) addToast("Scope Update Failed", res.error || "Failed to update checkpoint.", "ERROR");
            });
          }
        },
        draftReport,
        updateDraftReport: (u) => {
          const baseDraft: FYAuditReportDraft = draftReport || {
            id: "FY-REP-DRAFT",
            reportNumber: "CAL/IAD/FY26-27/DRAFT",
            financialYear: "FY 2026-27",
            title: "Internal Audit Review & Process Assurance Draft",
            version: "0.1 Draft",
            status: "DRAFT_UNDER_REVIEW",
            overallOpinion: "SATISFACTORY",
            executiveSummary: "",
            totalCheckpointsAudited: 0,
            gapsIdentifiedCount: 0,
            totalFinancialExposureINR: 0,
            positiveObservations: [],
            departmentSummaries: [],
            generatedAt: new Date().toISOString(),
          };
          const nextDraft: FYAuditReportDraft = { ...baseDraft, ...u };
          setDraftReport(nextDraft);
          void saveAuditFrameworkRecordAction("FY_DRAFT_REPORT", nextDraft).then((res) => {
            if (!res.success) addToast("Draft Report Save Failed", res.error || "Could not save draft.", "ERROR");
          });
        },
        finalizeAuditReport: (signedBy) => {
          if (!hasAuditPermission("AUDIT_REPORT_APPROVE")) {
            addToast("Permission Denied", "AUDIT_REPORT_APPROVE permission required to finalize.", "ERROR");
            return;
          }
          const prevDraft = draftReport;
          const baseDraft: FYAuditReportDraft = draftReport || {
            id: "FY-REP-DRAFT",
            reportNumber: "CAL/IAD/FY26-27/FINAL",
            financialYear: "FY 2026-27",
            title: "Internal Audit Assurance Report",
            version: "1.0 Final",
            status: "FINAL_LOCKED",
            overallOpinion: "SATISFACTORY",
            executiveSummary: "",
            totalCheckpointsAudited: 0,
            gapsIdentifiedCount: 0,
            totalFinancialExposureINR: 0,
            positiveObservations: [],
            departmentSummaries: [],
            generatedAt: new Date().toISOString(),
          };
          const nextDraft: FYAuditReportDraft = {
            ...baseDraft,
            status: "FINAL_LOCKED",
            finalSignedBy: signedBy,
            finalSignedDate: new Date().toISOString().slice(0, 10),
          };
          setDraftReport(nextDraft);
          void saveAuditFrameworkRecordAction("FY_DRAFT_REPORT", nextDraft).then((res) => {
            if (!res.success) {
              setDraftReport(prevDraft);
              addToast("Final Sign-Off Failed", res.error || "Could not lock draft report.", "ERROR");
            } else {
              const seal = res.data?.payload?.sha256Seal;
              if (seal) setDraftReport((prev) => (prev ? { ...prev, sha256Seal: seal } : prev));
              addToast("Consolidated Audit Report Locked", "Signed and frozen in Supabase.", "SUCCESS");
            }
          });
        },
        userKras,
        addUserKraRecord: (r) => {
          const tempId = `KRA-${Date.now()}`;
          const item = { ...r, id: tempId };
          setUserKras((p) => [item, ...p]);
          void saveAuditKraRecordAction(r).then((res) => {
            if (!res.success) addToast("KRA Save Failed", res.error || "Could not persist KRA.", "ERROR");
            else if (res.data) setUserKras((p) => p.map((x) => (x.id === tempId ? { ...x, id: res.data.id } : x)));
          });
        },
        updateUserKraRecord: (id, u) => {
          let nextKra: UserKRARecord | null = null;
          setUserKras((p) =>
            p.map((k) => {
              if (k.id === id) {
                nextKra = { ...k, ...u };
                return nextKra;
              }
              return k;
            })
          );
          if (nextKra) {
            void saveAuditKraRecordAction(nextKra).then((res) => {
              if (!res.success) addToast("KRA Update Failed", res.error || "Failed to update KRA.", "ERROR");
            });
          }
        },
        finalizeUserScope: (id, sc) => {
          let nextKra: UserKRARecord | null = null;
          setUserKras((p) =>
            p.map((k) => {
              if (k.id === id) {
                nextKra = { ...k, finalizedScope: sc, status: "SCOPE_FINALIZED" };
                return nextKra;
              }
              return k;
            })
          );
          if (nextKra) {
            void saveAuditKraRecordAction(nextKra).then((res) => {
              if (!res.success) addToast("Scope Finalize Failed", res.error || "Failed to persist scope.", "ERROR");
            });
          }
        },
        isCopilotOpen,
        setIsCopilotOpen,
        copilotMessages,
        sendCopilotMessage,
        clearCopilotMessages: () => setCopilotMessages([]),
        sops,
        addSOP,
        updateSOP,
        refreshAuditData,
        controls,
        addControl,
        updateControl,
        engagements,
        advanceEngagementStage,
        createEngagement,
        evidenceRequests,
        submitEvidenceFile,
        updateEvidenceStatus,
        createEvidenceRequest,
        sampleTransactions,
        setSampleTransactions,
        updateTestResult,
        bulkUpdateTestResults,
        findings,
        createFinding,
        submitManagementResponse,
        updateFindingStatus,
        correctiveActions,
        updateActionProgress,
        verifyActionClosure,
        anomalies,
        updateAnomalyStatus: (id, status) => {
          setAnomalies((p) => p.map((a) => (a.id === id ? { ...a, status } : a)));
          void updateAuditAnomalyStatusAction(id, status).then((res) => {
            if (!res.success) addToast("Anomaly Update Failed", res.error || "Could not persist anomaly status.", "ERROR");
          });
        },
        auditLogs,
        logAction,
        reportData,
        updateReportData,
        lockFinalReport,
        rbapSchedules,
        updateRbapSchedule: (id, u) => updateFrameworkItem(setRbapSchedules, "RBAP_SCHEDULE", id, u),
        racmMatrix,
        updateRacmItem: (id, u) => updateFrameworkItem(setRacmMatrix, "RACM_MATRIX", id, u),
        auditCommitteeKams,
        updateAuditCommitteeKam: (id, u) => updateFrameworkItem(setAuditCommitteeKams, "COMMITTEE_KAM", id, u),
        rootCauseItems,
        controlTests,
        setControlTests,
        testRuns,
        setTestRuns,
        auditExceptions,
        setAuditExceptions,
        reraAccounts,
        setReraAccounts,
        setFindings,
        setCorrectiveActions,
        setSops,
        notifications,
        markNotificationRead: (id) => setNotifications((p) => p.map((n) => (n.id === id ? { ...n, isRead: true } : n))),
        markAllNotificationsRead: () => setNotifications((p) => p.map((n) => ({ ...n, isRead: true }))),
        unreadCount: notifications.filter((n) => !n.isRead).length,
        liveSummary,
        liveSummaryLoading,
        liveSummaryError,
        refreshLiveSummary,
      }}
    >
      {children}
    </AuditContext.Provider>
  );
};

export const useAudit = () => {
  const ctx = useContext(AuditContext);
  if (!ctx) {
    throw new Error("useAudit must be used within AuditProvider");
  }
  return ctx;
};
