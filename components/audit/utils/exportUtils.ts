// Chandak Audit Lens — Universal CSV & Report Data Exporter
import { toast } from "react-toastify";

export const downloadCSV = (filename: string, rows: Record<string, any>[]) => {
  if (!rows || rows.length === 0) {
    toast.warn("No data available to export.");
    return;
  }

  const headers = Object.keys(rows[0]);
  const csvContent = [
    headers.join(','),
    ...rows.map(row =>
      headers
        .map(header => {
          let cell = row[header];
          if (cell === null || cell === undefined) cell = '';
          if (typeof cell === 'object') cell = JSON.stringify(cell);
          const cellStr = String(cell).replace(/"/g, '""');
          return `"${cellStr}"`;
        })
        .join(',')
    )
  ].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const exportFindingsToCSV = (findings: any[]) => {
  const exportData = findings.map(f => ({
    'Finding Code': f.findingCode,
    'Title': f.title,
    'Severity': f.riskRating,
    'Status': f.findingStatus,
    'Project ID': f.projectId || 'Corporate',
    'Department': f.departmentId,
    'Financial Exposure (INR)': f.financialExposureINR || 0,
    'Criteria': f.criteria,
    'Condition': f.condition,
    'Root Cause': f.cause,
    'Consequence': f.consequence,
    'Corrective Action': f.correctiveAction,
    'Action Owner': f.actionOwnerName || 'Unassigned',
    'Target Closure Date': f.targetClosureDate || 'TBD'
  }));
  downloadCSV('Chandak_Audit_Findings_Register', exportData);
};

export const exportContractorBillsToCSV = (bills: any[]) => {
  const exportData = bills.map(b => ({
    'Bill Number': b.billNumber,
    'Project ID': b.projectId,
    'Contractor Name': b.contractorName,
    'Package Category': b.packageCategory,
    'Bill Date': b.billDate,
    'Gross Amount (INR)': b.grossAmountINR,
    'Advance Deduction (INR)': b.advanceDeductionINR,
    'Retention (INR)': b.retentionDeductionINR,
    'Statutory TDS/GST (INR)': b.statutoryTdsGstINR,
    'Labour Cess (INR)': b.labourCessINR,
    'Net Payable (INR)': b.netPayableINR,
    'Debit Note Issued (INR)': b.debitNoteIssuedINR || 0,
    'Audit Status': b.auditConclusion,
    'JMR Verified': b.jmrVerification?.isVerified ? 'YES' : 'NO',
    'Auditor Notes': b.seniorAuditorNotes
  }));
  downloadCSV('Chandak_Contractor_RA_Bills_Audit', exportData);
};

export const exportReraEscrowToCSV = (records: any[]) => {
  const exportData = records.map(r => ({
    'Record ID': r.id,
    'Project ID': r.projectId,
    'Quarter': r.quarter,
    'Total Collections (Cr)': r.totalCollectionsCr,
    'Designated 70% Deposit (Cr)': r.designatedAccountDepositCr,
    'Deposit Ratio (%)': r.depositPercent,
    'Statutory Benchmark': '>= 70%',
    'Status': r.status,
    'Architect Cert Date': r.architectCertDate,
    'Engineer Cert Date': r.engineerCertDate,
    'CA Cert Date': r.caCertDate,
    'Audit Remarks': r.remarks
  }));
  downloadCSV('Chandak_MahaRERA_70_30_Escrow_Register', exportData);
};

export const exportRacmMatrixToCSV = (matrix: any[]) => {
  const exportData = matrix.map(m => ({
    'Control ID': m.id,
    'Code': m.controlCode,
    'Process Name': m.processName,
    'Sub-Process': m.subProcess,
    'Control Objective': m.controlObjective,
    'Risk Description': m.riskDescription,
    'Control Description': m.controlDescription,
    'Control Type': m.controlType,
    'Frequency': m.frequency,
    'Control Owner': m.owner,
    'Inherent Risk': m.inherentRisk,
    'Residual Risk': m.residualRisk,
    'Testing Conclusion': m.testConclusion,
    'Sample Size Tested': m.sampleTestedCount,
    'Deficiencies Count': m.deficienciesCount
  }));
  downloadCSV('Chandak_RACM_Internal_Control_Matrix', exportData);
};

/**
 * Resolves a real Supabase UUID for an Audit department from live department records
 * by matching name/code hints, falling back to the first available department ID.
 */
export const resolveAuditDepartmentId = (
  departments: Array<{ id: string; name?: string; code?: string }>,
  ...hints: string[]
): string => {
  if (!departments || departments.length === 0) return '';
  for (const hint of hints) {
    const normalized = hint.trim().toLowerCase();
    if (!normalized) continue;
    const match = departments.find(
      d =>
        d.code?.toLowerCase() === normalized ||
        d.name?.toLowerCase().includes(normalized) ||
        d.id.toLowerCase() === normalized
    );
    if (match) return match.id;
  }
  return departments[0].id;
};
