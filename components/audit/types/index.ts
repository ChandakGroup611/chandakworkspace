// Chandak Audit Lens — Enterprise Data Contracts & Domain Types

export type RoleType =
  | 'SUPER_ADMIN'
  | 'HEAD_AUDIT'
  | 'AUDIT_MGR'
  | 'LEAD_AUDITOR'
  | 'AUDITOR'
  | 'DEPT_HEAD'
  | 'PROCESS_OWNER'
  | 'EVIDENCE_CONTRIB'
  | 'REVIEWER_APPROVER'
  | 'EXEC_VIEWER'
  | 'EXT_AUDITOR'
  | 'READ_ONLY';

export interface UserKRAItem {
  id: string;
  kraCode: string;
  title: string;
  category: 'OPERATIONAL_EXECUTION' | 'STATUTORY_COMPLIANCE' | 'COMMERCIAL_GOVERNANCE' | 'QUALITY_SAFETY' | 'AUDIT_FIELDWORK';
  weightagePercent: number; // e.g. 25%
  targetMetric: string;
  linkedControls: string[];
  linkedSopClauses: string[];
  delegationLimitINR?: number;
  auditTestingFocus: string;
}

export interface UserKRARecord {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  departmentId: string;
  financialYear: string;
  uploadedDocumentName?: string;
  ocrConfidenceScore?: number;
  kras: UserKRAItem[];
  finalizedScope: string[];
  auditorAssigned: string;
  status: 'DRAFT_UPLOADED' | 'AI_EXTRACTED' | 'SCOPE_FINALIZED';
  lastUpdated: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: RoleType;
  departmentId?: string;
  title: string;
  avatar: string;
  permittedDepartments: string[]; // ['ALL'] or specific dept IDs
  permittedProjects: string[];     // ['ALL'] or specific project IDs
  kras?: UserKRAItem[];
}

export type RiskRating = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type ControlType = 'PREVENTIVE' | 'DETECTIVE' | 'CORRECTIVE';
export type ControlNature = 'MANUAL' | 'AUTOMATED' | 'HYBRID';
export type ControlFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | 'PER_TRANSACTION';

export interface Department {
  id: string;
  name: string;
  code: string;
  headName: string;
  headEmail: string;
  description: string;
  totalControls: number;
  openFindingsCount: number;
  inherentRisk: RiskRating;
  residualRisk: RiskRating;
  activeEngagementsCount: number;
  processesCount: number;
}

export interface AuditControlTest {
  id: string;
  controlId: string;
  departmentId?: string;
  projectId?: string;
  ruleKey: string;
  params: Record<string, unknown>;
  source: "IN4" | "SFDC" | "IN4+SFDC";
  frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY";
  lookback: string;
  status: "DRAFT" | "APPROVED" | "PAUSED";
  version: number;
  sopClauseId?: string;
  sopVersion?: string;
  toleranceCount: number;
  materialityInr: number;
  aiSuggested: boolean;
  approvedByName?: string;
  approvedAt?: string;
  nextRunAt?: string;
  lastRunAt?: string;
}

export interface AuditTestRun {
  id: string;
  testId: string;
  ruleKey: string;
  ruleVersion: string;
  periodFrom: string;
  periodTo: string;
  populationCount: number;
  exceptionCount: number;
  exceptionAmountInr: number;
  status: "RUNNING" | "DONE" | "FAILED";
  error?: string;
  startedAt: string;
  finishedAt?: string;
  triggeredBy: string;
}

export interface AuditExceptionRecord {
  id: string;
  runId: string;
  testId: string;
  recordKey: string;
  record: Record<string, unknown>;
  amountInr: number;
  partyName: string;
  project: string;
  company: string;
  txnDate?: string;
  state: "OPEN" | "CLEARED";
  aiTriage?: "LIKELY_BREACH" | "EXPLAINED" | "DATA_ISSUE" | null;
  aiReason?: string;
  aiCitations: string[];
  auditorDecision?: "CONFIRMED" | "DISMISSED" | null;
  findingId?: string;
}

export interface RealEstateProject {
  id: string;
  name: string;
  code: string;
  location: string;
  entityName: string; // e.g. Chandak Realtors Pvt Ltd
  reraNumber: string;
  projectValueCr: number; // in Crores INR
  status: 'PLANNING' | 'CONSTRUCTION' | 'OCCUPANCY' | 'HANDOVER';
  launchYear: number;
  riskRating: RiskRating;
  reraAccountStatus?: 'COMPLIANT' | 'NEEDS_RECONCILIATION' | 'NON_COMPLIANT';
  form1Certified?: boolean; // Architect Certification
  form2Certified?: boolean; // Engineer Certification
  form3Certified?: boolean; // CA 70% Escrow Certification
  lastReraFilingQuarter?: string;
  escrowDepositPercent?: number; // e.g., 70%
}

export interface ReraComplianceRecord {
  id: string;
  projectId: string;
  quarter: string;
  totalCollectionsCr: number;
  designatedAccountDepositCr: number;
  depositPercent: number; // Must be >= 70%
  architectCertDate: string;
  engineerCertDate: string;
  caCertDate: string;
  status: 'FULLY_COMPLIANT' | 'DEFICIENCY_FLAGGED' | 'UNDER_AUDIT';
  remarks: string;
}

export interface CopilotMessage {
  id: string;
  sender: 'USER' | 'COPILOT';
  text: string;
  timestamp: string;
  citations?: Array<{
    label: string;
    recordKey: string;
    ruleKey?: string;
    source: string;
  }>;
  dataAsOf?: string | null;
  provider?: 'ai' | 'deterministic';
  suggestedAction?: {
    label: string;
    tab?: string;
    payload?: any;
  };
}

export interface SOPClause {
  id: string;
  clauseNumber: string; // e.g., "SOP-SL-4.2.1"
  title: string;
  content: string;
  mandatoryRequirement: boolean;
  delegationOfAuthority?: string;
  metadata?: {
    parameters?: Record<string, unknown>;
    confirmed?: boolean;
    confirmedBy?: string;
    confirmedAt?: string;
    sopVersion?: string;
  };
}

export interface SOPDocument {
  id: string;
  code: string;
  title: string;
  departmentId: string;
  version: string;
  status: 'ACTIVE' | 'DRAFT' | 'UNDER_REVISION' | 'SUPERSEDED';
  effectiveDate: string;
  expiryDate: string;
  ownerName: string;
  approverName: string;
  fileName: string;
  fileUrl?: string;
  storagePath?: string;
  fileSizeBytes: number;
  ocrProcessed: boolean;
  confidenceScore: number;
  tags: string[];
  clauses: SOPClause[];
  summary: string;
  lastRevisedBy: string;
}

export interface ControlItem {
  id: string;
  code: string; // e.g. "CTL-ACC-012"
  title: string;
  departmentId: string;
  processId: string;
  subProcessName: string;
  objective: string;
  description: string;
  type: ControlType;
  nature: ControlNature;
  frequency: ControlFrequency;
  isKeyControl: boolean;
  controlOwner: string;
  requiredEvidenceText: string;
  linkedSopClauseIds: string[];
  inherentRisk: RiskRating;
  residualRisk: RiskRating;
  testProcedure: string;
  lastTestedDate?: string;
  historicalEffectiveness: 'EFFECTIVE' | 'PARTIALLY_EFFECTIVE' | 'INEFFECTIVE' | 'NOT_TESTED';
}

export type EngagementStage =
  | 'PROPOSED'
  | 'RISK_ASSESSMENT'
  | 'PLANNING'
  | 'SCOPE_APPROVAL'
  | 'FIELDWORK'
  | 'EVIDENCE_COLLECTION'
  | 'TESTING'
  | 'DRAFT_FINDINGS'
  | 'INTERNAL_REVIEW'
  | 'MANAGEMENT_DISCUSSION'
  | 'MANAGEMENT_RESPONSE'
  | 'DRAFT_REPORT_APPROVAL'
  | 'FINAL_REPORT_ISSUED'
  | 'ACTION_MONITORING'
  | 'CLOSED';

export interface AuditEngagement {
  id: string;
  engagementCode: string;
  title: string;
  departmentId: string;
  projectId?: string;
  financialYear: string;
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'AD_HOC';
  currentStage: EngagementStage;
  stageProgressPercent: number;
  leadAuditor: string;
  auditManager: string;
  headApprover: string;
  plannedStartDate: string;
  plannedEndDate: string;
  actualEndDate?: string;
  objectives: string[];
  scope: string[];
  scopeExclusions: string[];
  materialityThresholdCr: number; // e.g., 0.25 Cr (25 Lakhs)
  overallRiskRating: RiskRating;
  aiSuggestedScope: boolean;
  aiScopingRationale?: string;
  aiCitations?: {
    sopCode: string;
    clauseNumber: string;
    rationale: string;
    confidence: number;
  }[];
}

export type EvidenceStatus =
  | 'NOT_REQUESTED'
  | 'REQUESTED'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'CLARIFICATION_REQUIRED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'NOT_AVAILABLE'
  | 'OVERDUE';

export interface EvidenceRequest {
  id: string;
  requestCode: string;
  engagementId: string;
  departmentId: string;
  controlId?: string;
  title: string;
  description: string;
  requestedBy: string;
  assignedOwner: string; // Dept person
  assignedOwnerEmail: string;
  dueDate: string;
  status: EvidenceStatus;
  urgency: 'HIGH' | 'MEDIUM' | 'NORMAL';
  submittedFileName?: string;
  fileUrl?: string;
  storagePath?: string;
  submittedAt?: string;
  fileSizeBytes?: number;
  sha256Hash?: string;
  commentsCount: number;
  auditReviewNotes?: string;
}

export type SamplingMethod =
  | 'RANDOM'
  | 'SYSTEMATIC'
  | 'STRATIFIED'
  | 'MONETARY_UNIT'
  | 'ATTRIBUTE'
  | 'JUDGMENTAL'
  | 'HIGH_VALUE'
  | 'RISK_BASED'
  | 'ANOMALY_BASED'
  | 'FULL_POPULATION';

export interface SamplingParameter {
  id: string;
  engagementId: string;
  controlId: string;
  populationName: string;
  populationSize: number;
  method: SamplingMethod;
  confidenceLevelPercent: number; // e.g. 90, 95, 99
  tolerableDeviationPercent: number;
  expectedDeviationPercent: number;
  recommendedSampleSize: number;
  selectedSampleSize: number;
  justificationForDeviation?: string;
}

export interface SampleTransactionItem {
  id: string;
  sampleBatchId: string;
  engagementId: string;
  controlId: string;
  referenceNumber: string; // e.g., PO-2026-8841, CH-FLAT-402-BK
  transactionDate: string;
  partyName: string;
  amountINR: number;
  testProcedurePerformed: string;
  expectedResult: string;
  actualResult: string;
  testStatus: 'PASS' | 'FAIL_EXCEPTION' | 'INSUFFICIENT_EVIDENCE' | 'NOT_APPLICABLE';
  testedBy: string;
  testedAt: string;
  evidenceFileRef?: string;
  exceptionNotes?: string;
}

export interface AuditFinding {
  id: string;
  findingCode: string; // e.g., "FND-SALES-2026-003"
  engagementId: string;
  departmentId: string;
  projectId?: string;
  title: string;
  riskRating: RiskRating;
  // 5-Part Finding Architecture
  criteria: string;       // What should be (SOP/Policy)
  condition: string;      // What was found (Fact/Evidence)
  cause: string;          // Root cause why it happened
  consequence: string;    // Business/Financial/Reputational impact
  correctiveAction: string;// Proposed auditor recommendation
  affectedPopulationText: string;
  sampleExceptionsCount: number;
  financialExposureINR?: number;
  exposureCategory?: 'REVENUE_LEAKAGE' | 'COST_OVERRUN' | 'STATUTORY_PENALTY' | 'PROCESS_INEFFICIENCY';
  fiveWhysAnalysis?: string[];
  linkedSopClauseId?: string;
  linkedControlId?: string;
  managementResponse?: string;
  managementResponseBy?: string;
  managementResponseDate?: string;
  disputeRationale?: string;
  actionOwnerName?: string;
  actionOwnerEmail?: string;
  targetClosureDate?: string;
  findingStatus: 'DRAFT' | 'QUALITY_REVIEW' | 'MGMT_COMMUNICATED' | 'AGREED' | 'DISPUTED' | 'FINALIZED';
  reviewedByLead?: string;
  approvalDate?: string;
  isAiGeneratedProposal: boolean;
  aiSimilarityChecked: boolean;
}

export type ActionStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'EVIDENCE_SUBMITTED'
  | 'PENDING_VALIDATION'
  | 'CLOSED'
  | 'REOPENED'
  | 'OVERDUE'
  | 'RISK_ACCEPTED';

export interface CorrectiveAction {
  id: string;
  actionCode: string;
  findingId: string;
  findingTitle: string;
  departmentId: string;
  projectId?: string;
  description: string;
  assignedOwner: string;
  assignedOwnerEmail: string;
  auditorReviewer: string;
  priority: RiskRating;
  targetDate: string;
  status: ActionStatus;
  progressPercent: number;
  remediationEvidenceFile?: string;
  validationTestPerformed?: string;
  validationConclusion?: string;
  validatedBy?: string;
  validatedAt?: string;
  escalationLevel: 'NONE' | 'LEVEL_1_HEAD' | 'LEVEL_2_COMMITTEE' | 'CRITICAL_ALERT';
}

export interface ContinuousAnomalyItem {
  id: string;
  ruleCode: string;
  category:
  | 'DUPLICATE_PAYMENT'
  | 'SOD_CONFLICT'
  | 'GHOST_PAYROLL'
  | 'CRM_LEAKAGE'
  | 'DISCOUNT_OVERRIDE'
  | 'VENDOR_BANK_CHANGE'
  | 'MATERIAL_OVERCONSUMPTION'
  | 'CANCELLATION_FORFEITURE_LEAKAGE'
  | 'CONTRACTOR_OVER_CERTIFICATION';
  severity: RiskRating;
  title: string;
  description: string;
  entityName: string;
  detectedAt: string;
  anomalyScore: number; // 0 - 100
  status: 'DETECTED' | 'UNDER_AUDIT_INVESTIGATION' | 'CONFIRMED_EXCEPTION' | 'FALSE_POSITIVE' | 'REMEDIATED';
  involvedParties: string[];
  amountExposureINR?: number;
  classification: 'CONFIRMED_FACT' | 'RULE_BASED_EXCEPTION' | 'STATISTICAL_ANOMALY' | 'AI_HYPOTHESIS';
}

export interface SystemAuditLog {
  id: string;
  timestamp: string;
  actorUserId: string;
  actorName: string;
  actorRole: RoleType;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'VIEW' | 'APPROVE' | 'REJECT' | 'DOWNLOAD' | 'STAGE_CHANGE';
  resourceType: 'ENGAGEMENT' | 'FINDING' | 'EVIDENCE' | 'SOP' | 'CONTROL' | 'ACTION' | 'REPORT' | 'USER' | 'RA_BILL' | 'MATERIAL_RECON' | 'LAND_AUDIT' | 'SALES_AUDIT' | 'HANDOVER_AUDIT';
  resourceId: string;
  resourceTitle: string;
  previousValue?: string;
  newValue?: string;
  ipAddress: string;
  sha256Signature: string; // Chained tamper hash
}

export interface AuditReportData {
  id: string;
  engagementId: string;
  reportNumber: string;
  title: string;
  version: string;
  classification: 'STRICTLY_CONFIDENTIAL' | 'CONFIDENTIAL' | 'INTERNAL_MANAGEMENT';
  overallOpinion: 'SATISFACTORY' | 'NEEDS_IMPROVEMENT' | 'UNSATISFACTORY';
  executiveSummary: string;
  positiveObservations: string[];
  keyRisksIdentified: string[];
  totalFindingsSummary: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  distributionList: string[];
  issuedDate?: string;
  signedByHead?: string;
  isLockedFinal: boolean;
}

// ============================================================================
// REAL ESTATE INTERNAL AUDIT SPECIALIZED CONTRACTS & SUB-OBJECTS
// ============================================================================

export type BillPackageCategory =
  | 'CIVIL_STRUCTURE'
  | 'MEP'
  | 'FINISHING'
  | 'FACADE_ALUMINUM'
  | 'PILING_EARTHWORK'
  | 'LANDSCAPING';

export type RABillAuditStatus =
  | 'VERIFIED_CLEAR'
  | 'UNDER_AUDIT_QUERY'
  | 'HELD_RECOVERY_DEBIT_NOTE'
  | 'REJECTED';

export interface ContractorRABill {
  id: string;
  billNumber: string; // e.g. "RA-CH-NOS-014"
  projectId: string;
  contractorName: string; // e.g. "Capacit'e Infraprojects Ltd"
  workOrderRef: string; // e.g. "WO-2024-CIV-089"
  packageCategory: BillPackageCategory;
  billDate: string;
  grossAmountINR: number;
  previousBilledINR: number;
  currentBilledINR: number;
  advanceDeductionINR: number;
  retentionDeductionINR: number; // typically 5%
  statutoryTdsGstINR: number;
  labourCessINR: number; // 1% BOCW Act
  netPayableINR: number;

  // Detailed Audit Verification Sub-objects
  jmrVerification: {
    isVerified: boolean;
    measurementBookRef: string;
    discrepancyAreaSqM: number;
    surveyorSignOff: boolean;
    remarks: string;
  };
  rateBoqVerification: {
    deviationItemsCount: number;
    unapprovedExtraAmountINR: number;
    isBoqMatched: boolean;
  };
  materialReconStatus: 'RECONCILED' | 'UNRECONCILED' | 'EXCESS_DEBIT_ISSUED';
  statutoryCompliance: {
    pfChallanVerified: boolean;
    esicChallanVerified: boolean;
    labourLicenseValid: boolean;
    wagesBankTransferProof: boolean;
  };
  qualityClearance: {
    cubeTestReportPass: boolean;
    thirdPartyQaSignOff: boolean;
    nonConformanceCount: number;
  };
  auditConclusion: RABillAuditStatus;
  seniorAuditorNotes: string;
  debitNoteIssuedINR?: number;
  debitNoteRef?: string;
}

export type MaterialCategory =
  | 'TMT_REBAR_STEEL'
  | 'RMC_CONCRETE_M40'
  | 'CEMENT_OPC_53'
  | 'VITRIFIED_TILES'
  | 'STRUCTURAL_STEEL';

export interface MaterialReconciliation {
  id: string;
  projectId: string;
  materialType: MaterialCategory;
  structuralElement: string; // e.g., "Tower A - 15th to 22nd Slab", "Basement Raft"
  totalSuppliedIssued: number;
  theoreticalDesignQty: number; // Derived from BBS (Bar Bending Schedule) or Mix Design
  unitOfMeasure: 'MT' | 'CUM' | 'BAGS' | 'SQM';
  actualConsumption: number;
  varianceQty: number;
  variancePercent: number; // positive = excess consumption/wastage
  allowableTolerancePercent: number; // e.g., 2.5% for steel, 2.0% for cement
  excessWastageQty: number;
  financialExposureINR: number;
  scrapRealizedQty: number;
  scrapRealizedINR: number;
  recoveryDebitNoteRef?: string;
  auditStatus: 'PASS_WITHIN_TOLERANCE' | 'EXCESS_WASTAGE_FLAGGED' | 'DEBIT_NOTE_EXECUTED';
  seniorAuditorCommentary: string;
}

export interface LandTitleAndJdaAudit {
  id: string;
  parcelCode: string;
  location: string;
  surveyNumber: string;
  landAreaAcres: number;
  dealStructure: 'OUTRIGHT_PURCHASE' | 'JDA_AREA_SHARING' | 'JDA_REVENUE_SHARING' | 'SRA_REDEVELOPMENT' | 'SOCIETY_REDEVELOPMENT';
  totalConsiderationCr: number;
  paidToDateCr: number;
  titleSearchPeriodYears: number; // e.g. 30
  titleSearchAdvocate: string;
  titleClearCertificateIssued: boolean;
  publicNoticeObjectionsCount: number;
  mutationExtractStatus: 'CLEAR_7_12_EXTRACT' | 'PENDING_MUTATION' | 'ENCUMBRANCE_NOTICE';
  landownerShareUnitsCount: number;
  landownerAllotmentReconciled: boolean;
  approvalsTracker: {
    iodApproved: boolean;
    ccPlinthApproved: boolean;
    ccFullHeightApproved: boolean;
    ecClearanceCompliant: boolean;
    cfoNocActive: boolean;
    ocReceived: boolean;
  };
  seniorAuditorRiskLevel: RiskRating;
  auditObservation: string;
}

export interface SalesIntegrityAudit {
  id: string;
  bookingRef: string;
  projectId: string;
  unitNumber: string;
  towerWing: string;
  carpetAreaSqFt: number;
  agreementValueINR: number;
  cardRatePerSqFt: number;
  negotiatedRatePerSqFt: number;
  discountPerSqFt: number;
  totalDiscountGivenINR: number;
  discountApprovedBy: string;
  doaCompliance: 'STRICTLY_COMPLIANT' | 'UNAUTHORIZED_OVERRIDE' | 'SPECIAL_CHAIRMAN_APPROVAL';
  channelPartnerName: string;
  channelPartnerReraId: string;
  cpCommissionPercent: number;
  cpCommissionBilledINR: number;
  cpEligibilityVerified: boolean;
  delayInterestLeviedINR: number;
  delayInterestWaivedINR: number;
  waiverApprovalRef?: string;
  cancellationStatus: 'ACTIVE_BOOKING' | 'CANCELLED_EMD_FORFEITED' | 'CANCELLED_UNAUTHORIZED_FULL_REFUND';
  seniorAuditorFlag: boolean;
  auditRemarks: string;
}

export interface HandoverCamAudit {
  id: string;
  projectId: string;
  unitNumber: string;
  buyerName: string;
  possessionDate: string;
  snaggingItemsCount: number;
  deSnaggingSignedOff: boolean;
  fitoutDepositCollectedINR: number;
  advanceCamCollectedINR: number;
  sinkingFundCollectedINR: number;
  camEscrowSeparationCompliant: boolean;
  societyHandoverStatus: 'NOT_YET_FORMED' | 'PROVISIONAL_COMMITTEE' | 'LEGALLY_CONVEYED';
  auditStatus: 'VERIFIED' | 'IRREGULARITY_FLAGGED';
  notes: string;
}

// ----------------------------------------------------------------------------
// SENIOR AUDIT & FINANCE: COST-TO-COMPLETE (CTC) & CONTINGENCY GOVERNANCE
// ----------------------------------------------------------------------------

export interface CostToCompleteAudit {
  id: string;
  projectId: string;
  packageCategory: string; // e.g. "Civil Core & Shell", "HVAC & Electrical MEP", "Finishing & Marble"
  contractorName: string;
  sanctionedBudgetINR: number;
  revisedBudgetINR: number;
  actualIncurredINR: number;
  committedPoWoINR: number;
  estimateToCompleteINR: number; // ETC
  estimateAtCompletionINR: number; // EAC = Incurred + ETC
  varianceAtCompletionINR: number; // VAC = Revised Budget - EAC (negative = overrun)
  costPerformanceIndex: number; // CPI (Earned Value / Incurred); < 1.0 is overrun
  contingencyAllocatedINR: number;
  contingencyConsumedINR: number;
  unapprovedVariationClaimsINR: number;
  escalationClaimsPendingINR: number; // WPI/steel/cement price indexation claims
  scheduleDelayMonths: number;
  riskRating: RiskRating;
  auditObservations: string;
  seniorAuditorAction: 'BUDGET_FREEZE_RECOMMENDED' | 'VARIATION_AUDIT_ORDERED' | 'ON_TRACK' | 'ESCALATION_DISALLOWED';
}

// ----------------------------------------------------------------------------
// SENIOR AUDIT & FINANCE: STATUTORY TAXATION & WITHHOLDING COMPLIANCE
// ----------------------------------------------------------------------------

export type RealEstateTaxType =
  | 'GST_RULE_42_43_ITC_REVERSAL'
  | 'TDS_SEC_194_IA_PROPERTY'
  | 'TDS_SEC_194_IC_JDA'
  | 'JDA_TDR_GST_RCM'
  | 'BOCW_1_PERCENT_CESS';

export interface RealEstateTaxAudit {
  id: string;
  projectId: string;
  taxCategory: RealEstateTaxType;
  taxPeriod: string; // e.g. "Q1 FY27" or "FY 2026-27"
  applicableGrossValueINR: number;
  statutoryRatePercent: number;
  statutoryLiabilityINR: number;
  actualDepositedOrDeductedINR: number;
  varianceShortfallINR: number;
  penalInterestExposureINR: number;
  form16BOrChallanRef?: string;
  auditStatus: 'COMPLIANT' | 'SHORTFALL_IDENTIFIED' | 'DEMAND_NOTICE_RISK' | 'RECONCILED';
  seniorAuditorRecommendation: string;
  detailedSubNotes: string;
}

// ----------------------------------------------------------------------------
// SENIOR AUDIT & OPERATIONS: SUB-CONTRACTOR LABOR, GHOST WORKER & HSE AUDIT
// ----------------------------------------------------------------------------

export interface LaborCampAndHseAudit {
  id: string;
  projectId: string;
  contractorName: string;
  workOrderRef: string;
  auditMonth: string; // e.g. "September 2026"
  dailyAverageBilledHeadcount: number;
  biometricTurnstileHeadcount: number;
  ghostLaborVarianceCount: number; // Billed - Biometric
  ghostLaborWageExposureINR: number;
  carInsuranceValid: boolean; // Contractor All Risk
  carPolicyExpiryDate: string;
  carSumInsuredINR: number;
  workmenCompensationValid: boolean;
  pfEsicEcrVerified: boolean;
  bocwLaborCessPaidINR: number;
  safetyViolationsCount: number;
  uncollectedSafetyFinesINR: number;
  auditConclusion: 'CLEARED' | 'GHOST_WORKER_DEBIT_ISSUED' | 'WORK_STOPPAGE_HSE' | 'STATUTORY_WITHHOLDING';
  seniorAuditorNotes: string;
}

// ----------------------------------------------------------------------------
// SENIOR AUDIT & COMMERCIAL: CUSTOMER MILESTONE, DEMAND & INTEREST AUDIT
// ----------------------------------------------------------------------------

export interface CustomerMilestoneDemandAudit {
  id: string;
  projectId: string;
  milestoneName: string; // e.g., "18th Floor Slab Casting - Tower B"
  architectMilestoneCertDate: string;
  architectCertRef: string;
  demandNoticeIssueDate: string;
  isPrematureDemand: boolean; // Demand issued before Architect certification
  totalDemandedAmountINR: number;
  escrow70PercentAllocatedINR: number;
  delayedInterestBilledINR: number;
  delayedInterestWaivedINR: number;
  unauthorizedWaiverFlag: boolean;
  cancellationCount: number;
  emdForfeitedINR: number;
  emdRefundedWithoutForfeitureINR: number; // Leakage!
  auditRiskStatus: 'COMPLIANT' | 'MAHARERA_VIOLATION_FLAGGED' | 'INTEREST_LEAKAGE_DETECTED';
  seniorAuditorCommentary: string;
}

// ----------------------------------------------------------------------------
// SENIOR AUDIT & LEASING: COMMERCIAL / RETAIL LEASING & CAM TRUE-UP AUDIT
// ----------------------------------------------------------------------------

export interface CommercialLeaseCamAudit {
  id: string;
  assetName: string;
  tenantName: string;
  unitCode: string;
  leasedCarpetSqFt: number;
  leaseStructure: 'MINIMUM_GUARANTEE' | 'REVENUE_SHARE_PERCENT' | 'HYBRID_MG_PLUS_REV_SHARE';
  monthlyMgRentINR: number;
  revSharePercent: number;
  tenantReportedMonthlySalesINR: number;
  auditedTenantPosSalesINR: number;
  salesUnderReportingVarianceINR: number;
  additionalRevShareRecoverableINR: number;
  camAdvanceCollectedPerSqFt: number;
  actualAuditedCamCostPerSqFt: number;
  camTrueUpStatus: 'CREDIT_DUE_TO_TENANT' | 'DEBIT_RECOVERABLE' | 'BALANCED_RECONCILED';
  auditRemarks: string;
}

// ----------------------------------------------------------------------------
// MAHARERA FORM 3 CA CERTIFICATE SIMULATION ENGINE
// ----------------------------------------------------------------------------

export interface MahaReraForm3Calculation {
  projectId: string;
  projectName: string;
  reraRegistrationNumber: string;
  asOfQuarter: string;

  // Land Costs (INR Cr)
  acquisitionCostCr: number;
  stampDutyRegistrationCr: number;
  legalLiaisonApprovalsCr: number;
  totalLandCostEstimatedCr: number;
  totalLandCostIncurredCr: number;

  // Development / Construction Costs (INR Cr)
  estimatedConstructionCostCr: number;
  actualConstructionCostIncurredCr: number;
  machineryAndConsultantCostCr: number;
  interestDuringConstructionCr: number;
  totalDevelopmentCostEstimatedCr: number;
  totalDevelopmentCostIncurredCr: number;

  // Aggregate Calculations
  totalProjectCostEstimatedCr: number;
  totalProjectCostIncurredCr: number;
  proportionOfIncurredToEstimatedPercent: number;

  // Escrow Realization & Withdrawal Analysis
  cumulativeSalesCollectionsCr: number;
  statutory70PercentEscrowShareCr: number;
  eligibleCumulativeWithdrawalCr: number; // Cumulative Collections * Proportion%
  actualCumulativeWithdrawnCr: number;
  balanceInDesignatedEscrowCr: number;
  overdrawnEscrowExcessCr: number; // >0 means violation of Sec 4(2)(l)(D)
  caComplianceStatus: 'CERTIFIED_CLEAR' | 'OVERDRAWN_VIOLATION' | 'EXCESS_RETAINED_IN_ESCROW';
  seniorCaAuditObservations: string;
}

// ----------------------------------------------------------------------------
// FY 2026-27 ENTERPRISE AUDIT SCOPE, CHECKLIST & REPORTING ENGINE
// ----------------------------------------------------------------------------

export interface RemediationPlan {
  actionOwner: string;
  actionOwnerEmail: string;
  targetDate: string;
  priority: RiskRating;
  milestones: string[];
}

export interface DepartmentAuditScopeItem {
  id: string;
  departmentId: string;
  departmentName: string;
  itemNumber: number;
  category: string;
  checkpointTitle: string;
  auditObjective: string;
  sopReference: string;
  riskLevel: RiskRating;
  samplingMethodology: SamplingMethod;
  populationSize: number;
  recommendedSampleSize: number;
  testProcedure: string;

  // Fieldwork & Gap Evaluation
  recordsTestedCount: number;
  exceptionsFoundCount: number;
  auditStatus: 'PENDING_TESTING' | 'IN_PROGRESS' | 'COMPLIANT' | 'GAP_IDENTIFIED';
  sampleReferenceVouchers: string[];

  // Dynamic Gap & Issue Synthesis
  identifiedGapTitle?: string;
  conditionDescription?: string;
  rootCause5Whys?: string[];
  financialExposureINR?: number;
  suggestedCorrectiveAction?: string;
  remediationPlan?: RemediationPlan;
  auditorNotes?: string;
  auditorSignOffDate?: string;
  managementResponse?: string;
  managementStatus?: 'AGREED' | 'DISPUTED' | 'UNDER_REVIEW';
}

export interface FYAuditReportDraft {
  id: string;
  reportNumber: string;
  financialYear: string;
  title: string;
  version: string;
  status: 'DRAFT_UNDER_REVIEW' | 'REVIEWED_PENDING_APPROVAL' | 'FINAL_LOCKED';
  overallOpinion: 'SATISFACTORY' | 'NEEDS_IMPROVEMENT' | 'UNSATISFACTORY';
  executiveSummary: string;
  totalCheckpointsAudited: number;
  gapsIdentifiedCount: number;
  totalFinancialExposureINR: number;
  positiveObservations: string[];
  departmentSummaries: {
    departmentId: string;
    departmentName: string;
    testedCount: number;
    gapsCount: number;
    exposureINR: number;
    status: 'CLEARED' | 'HIGH_RISK_GAPS';
  }[];
  generatedAt: string;
  reviewedByLead?: string;
  reviewedDate?: string;
  leadAuditorComments?: string;
  finalSignedBy?: string;
  finalSignedDate?: string;
  sha256Seal?: string;
}

// ---------------------------------------------------------------------------
// Advanced Internal Audit Framework (IIA / ICAI SIA Standards)
// ---------------------------------------------------------------------------

export interface RBAPScheduleItem {
  id: string;
  auditTitle: string;
  departmentId: string;
  departmentName: string;
  projectId?: string;
  projectName?: string;
  riskTier: 'TIER_1_CRITICAL' | 'TIER_2_HIGH' | 'TIER_3_MEDIUM';
  plannedQuarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  budgetedMandays: number;
  actualMandaysUtilized: number;
  leadAuditor: string;
  coAuditor?: string;
  status: 'SCHEDULED' | 'FIELDWORK_ACTIVE' | 'DRAFT_REPORT' | 'COMMITTEE_REVIEW' | 'COMPLETED';
  committeeApproved: boolean;
  charterRationale: string;
  financialExposureINR?: number;
}

export interface RACMControlMatrixItem {
  id: string;
  controlCode: string;
  departmentId: string;
  processName: string;
  subProcess: string;
  riskDescription: string;
  controlObjective: string;
  assertion: 'EXISTENCE' | 'COMPLETENESS' | 'VALUATION' | 'ACCURACY' | 'RIGHTS_OBLIGATIONS' | 'CUT_OFF' | 'PRESENTATION';
  controlType: ControlType;
  nature: ControlNature;
  frequency: ControlFrequency;
  owner: string;
  designAdequacy: 'ADEQUATE' | 'DEFICIENT' | 'NEEDS_MODIFICATION';
  operatingEffectiveness: 'EFFECTIVE' | 'OPERATING_DEFICIENCY' | 'NOT_TESTED' | 'FAILED';
  sampleSizeTested: number;
  exceptionsCount: number;
  testedBy: string;
  testDate: string;
  keyFindingRef?: string;
}

export interface AuditCommitteeKAM {
  id: string;
  itemNumber: number;
  title: string;
  category: 'REVENUE_RECOGNITION' | 'RERA_ESCROW' | 'EPC_OVERRUN' | 'AP_DUPLICATE_PAYMENT' | 'LAND_TITLE_JDA' | 'TAX_TDR';
  severity: RiskRating;
  financialExposureINR: number;
  description: string;
  auditProceduresPerformed: string[];
  auditorConclusion: string;
  managementCommitment: string;
  targetRemediationQuarter: string;
  bacEscalationRequired: boolean;
  status: 'OPEN_HIGH_SCRUTINY' | 'REMEDIATION_UNDERWAY' | 'CLEARED_SATISFACTORY';
}

export interface RootCauseAnalysisItem {
  id: string;
  findingCode: string;
  findingTitle: string;
  departmentName: string;
  category: 'PEOPLE_TRAINING' | 'PROCESS_SOP_GAP' | 'SYSTEM_AUTOMATION_GAP' | 'GOVERNANCE_OVERRIDE' | 'VENDOR_CONTRACT_AMBIGUITY';
  isRepeatFinding: boolean;
  priorAuditAppearanceYear?: string;
  why1: string;
  why2: string;
  why3: string;
  why4: string;
  why5: string;
  preventiveSolution: string;
}

export interface AuditReraAccountItem {
  id: string;
  bankAccountId: number;
  bankAccountName: string;
  projectId?: string;
  projectName?: string;
  accountRole: "TRANSACTION" | "SEPARATE";
  allowedVendorTypes: number[];
  confirmedBy?: string;
  confirmedAt?: string;
  isActive: boolean;
}


