import { DepartmentAuditScopeItem, FYAuditReportDraft } from '../types';

export const INITIAL_FY_AUDIT_SCOPE_ITEMS: DepartmentAuditScopeItem[] = [];

export const INITIAL_FY_DRAFT_REPORT: FYAuditReportDraft = {
  id: 'FY-REP-DRAFT-001',
  reportNumber: 'CAL/IAD/FY26-27/ANNUAL-DRAFT',
  financialYear: 'FY 2026-27',
  title: 'Annual Internal Audit Review & Process Assurance Draft',
  version: '0.1 Draft',
  status: 'DRAFT_UNDER_REVIEW',
  overallOpinion: 'SATISFACTORY',
  executiveSummary: 'Annual audit review draft initialized. Record test observations to compile department findings.',
  totalCheckpointsAudited: 0,
  gapsIdentifiedCount: 0,
  totalFinancialExposureINR: 0,
  positiveObservations: [],
  departmentSummaries: [],
  generatedAt: new Date().toISOString(),
  reviewedByLead: 'Rajesh Shenoy, FCA (Lead Auditor)',
  reviewedDate: '',
  leadAuditorComments: 'Draft initialized.'
};
