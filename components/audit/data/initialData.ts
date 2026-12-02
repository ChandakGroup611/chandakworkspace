import {
  Department,
  RealEstateProject,
  ReraComplianceRecord,
  SOPDocument,
  ControlItem,
  AuditEngagement,
  EvidenceRequest,
  SampleTransactionItem,
  AuditFinding,
  CorrectiveAction,
  ContinuousAnomalyItem,
  UserProfile,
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
  MahaReraForm3Calculation
} from '../types';

export const INITIAL_USERS: UserProfile[] = [
  {
    id: 'USR-001',
    name: 'Vikram Chandak',
    email: 'vikram.c@chandakgroup.com',
    role: 'HEAD_AUDIT',
    title: 'Chief Audit Executive (CAE)',
    avatar: 'VC',
    permittedDepartments: ['ALL'],
    permittedProjects: ['ALL']
  },
  {
    id: 'USR-002',
    name: 'Pooja Iyer',
    email: 'pooja.iyer@chandakgroup.com',
    role: 'AUDIT_MGR',
    title: 'Senior Audit Manager',
    avatar: 'PI',
    permittedDepartments: ['ALL'],
    permittedProjects: ['ALL']
  },
  {
    id: 'USR-003',
    name: 'Rajesh Shenoy',
    email: 'rajesh.s@chandakgroup.com',
    role: 'LEAD_AUDITOR',
    title: 'Lead Auditor',
    avatar: 'RS',
    permittedDepartments: ['ALL'],
    permittedProjects: ['ALL']
  },
  {
    id: 'USR-004',
    name: 'Ananya Deshmukh',
    email: 'ananya.d@chandakgroup.com',
    role: 'AUDITOR',
    title: 'Internal Auditor',
    avatar: 'AD',
    permittedDepartments: ['ALL'],
    permittedProjects: ['ALL']
  },
  {
    id: 'USR-005',
    name: 'Suresh Mehta',
    email: 'suresh.mehta@chandakgroup.com',
    role: 'DEPT_HEAD',
    departmentId: 'DEPT-SALES',
    title: 'Chief Sales Officer (CSO)',
    avatar: 'SM',
    permittedDepartments: ['DEPT-SALES', 'DEPT-CRM'],
    permittedProjects: ['ALL']
  },
  {
    id: 'USR-006',
    name: 'Kavita Rao',
    email: 'kavita.rao@chandakgroup.com',
    role: 'PROCESS_OWNER',
    departmentId: 'DEPT-ACC',
    title: 'General Manager — Accounts Payable',
    avatar: 'KR',
    permittedDepartments: ['DEPT-ACC'],
    permittedProjects: ['ALL']
  },
  {
    id: 'USR-007',
    name: 'Arjun Singhania',
    email: 'arjun.s@chandakgroup.com',
    role: 'EXEC_VIEWER',
    title: 'Audit Committee Member',
    avatar: 'AS',
    permittedDepartments: ['ALL'],
    permittedProjects: ['ALL']
  }
];

export const INITIAL_DEPARTMENTS: Department[] = [
  {
    id: 'DEPT-SALES',
    name: 'Sales & Marketing',
    code: 'SALES',
    headName: 'Suresh Mehta',
    headEmail: 'suresh.mehta@chandakgroup.com',
    description: 'Residential sales tariff, DoA discount approvals & broker payouts',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  },
  {
    id: 'DEPT-ACC',
    name: 'Finance & Accounts Payable',
    code: 'F&A',
    headName: 'Kavita Rao',
    headEmail: 'kavita.rao@chandakgroup.com',
    description: 'Vendor invoices, 3-way matching, statutory deductions and disbursements',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  },
  {
    id: 'DEPT-CIVIL',
    name: 'Civil Construction & Projects',
    code: 'CIVIL',
    headName: 'Sunil Patil',
    headEmail: 'sunil.patil@chandakgroup.com',
    description: 'Contractor RA bills, laser JMR measurements and material reconciliations',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  },
  {
    id: 'DEPT-PROC',
    name: 'Procurement & Contracts',
    code: 'PROC',
    headName: 'Dinesh Solanki',
    headEmail: 'dinesh.solanki@chandakgroup.com',
    description: 'Vendor master governance, purchase orders and tender evaluation',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  },
  {
    id: 'DEPT-LEG',
    name: 'Legal, Title & Land Due Diligence',
    code: 'LEGAL',
    headName: 'Manisha Trivedi',
    headEmail: 'manisha.trivedi@chandakgroup.com',
    description: '30-year title search, public notices and JDA entitlement verification',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  },
  {
    id: 'DEPT-CRM',
    name: 'Customer Relations & Handover',
    code: 'CRM',
    headName: 'Ritu Sharma',
    headEmail: 'ritu.sharma@chandakgroup.com',
    description: 'Customer milestones, demand notices, interest waivers and possession handovers',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  },
  {
    id: 'DEPT-HR',
    name: 'Human Resources & HSE Compliance',
    code: 'HR',
    headName: 'Prakash Nair',
    headEmail: 'prakash.nair@chandakgroup.com',
    description: 'Site labor camp health, safety, BOCW cess and subcontractor PF/ESIC ECR compliance',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  },
  {
    id: 'DEPT-CORP',
    name: 'Corporate Governance & Secretarial',
    code: 'CORP',
    headName: 'Vikram Chandak',
    headEmail: 'vikram.c@chandakgroup.com',
    description: 'Board audit committee reporting, RACM governance and regulatory compliance',
    totalControls: 0,
    openFindingsCount: 0,
    inherentRisk: 'LOW',
    residualRisk: 'LOW',
    activeEngagementsCount: 0,
    processesCount: 0
  }
];

export const INITIAL_PROJECTS: RealEstateProject[] = [];
export const INITIAL_RERA_RECORDS: ReraComplianceRecord[] = [];
export const INITIAL_SOPS: SOPDocument[] = [];
export const INITIAL_CONTROLS: ControlItem[] = [];
export const INITIAL_ENGAGEMENTS: AuditEngagement[] = [];
export const INITIAL_EVIDENCE_REQUESTS: EvidenceRequest[] = [];
export const INITIAL_TRANSACTION_SAMPLES: SampleTransactionItem[] = [];
export const INITIAL_FINDINGS: AuditFinding[] = [];
export const INITIAL_CORRECTIVE_ACTIONS: CorrectiveAction[] = [];
export const INITIAL_ANOMALIES: ContinuousAnomalyItem[] = [];
export const INITIAL_AUDIT_LOGS: SystemAuditLog[] = [];

export const INITIAL_REPORT_DATA: AuditReportData = {
  id: 'RPT-DRAFT-001',
  engagementId: '',
  reportNumber: 'CAL/IAD/DRAFT-001',
  title: 'Draft Audit Report',
  version: '0.1 Draft',
  classification: 'STRICTLY_CONFIDENTIAL',
  overallOpinion: 'SATISFACTORY',
  executiveSummary: 'Audit review initialized. Execute audit test steps to generate report findings.',
  positiveObservations: [],
  keyRisksIdentified: [],
  totalFindingsSummary: {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  },
  distributionList: [
    'Board Audit Committee',
    'Chief Audit Executive',
    'Process Owner'
  ],
  issuedDate: new Date().toISOString().split('T')[0],
  signedByHead: '',
  isLockedFinal: false
};

export const INITIAL_CONTRACTOR_BILLS: ContractorRABill[] = [];
export const INITIAL_MATERIAL_RECONCILIATIONS: MaterialReconciliation[] = [];
export const INITIAL_LAND_JDA_AUDITS: LandTitleAndJdaAudit[] = [];
export const INITIAL_SALES_AUDITS: SalesIntegrityAudit[] = [];
export const INITIAL_HANDOVER_AUDITS: HandoverCamAudit[] = [];
export const INITIAL_USER_KRAS: UserKRARecord[] = [];
export const INITIAL_COST_TO_COMPLETE_AUDITS: CostToCompleteAudit[] = [];
export const INITIAL_REAL_ESTATE_TAX_AUDITS: RealEstateTaxAudit[] = [];
export const INITIAL_LABOR_CAMP_AUDITS: LaborCampAndHseAudit[] = [];
export const INITIAL_CUSTOMER_MILESTONE_AUDITS: CustomerMilestoneDemandAudit[] = [];
export const INITIAL_COMMERCIAL_LEASE_AUDITS: CommercialLeaseCamAudit[] = [];
export const INITIAL_FORM3_SIMULATIONS: MahaReraForm3Calculation[] = [];
