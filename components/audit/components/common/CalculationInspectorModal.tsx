import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  X,
  Sigma
} from 'lucide-react';

interface CalculationInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFormula?: 'RERA_FORM3' | 'RA_BILL_NET' | 'STATISTICAL_SAMPLING' | 'GST_RULE42' | 'STEEL_BBS_YIELD';
}

export const CalculationInspectorModal: React.FC<CalculationInspectorModalProps> = ({
  isOpen,
  onClose,
  defaultFormula = 'RERA_FORM3'
}) => {
  const { form3Simulations, contractorBills, materialReconciliations } = useAudit();
  const [selectedFormula, setSelectedFormula] = useState<
    'RERA_FORM3' | 'RA_BILL_NET' | 'STATISTICAL_SAMPLING' | 'GST_RULE42' | 'STEEL_BBS_YIELD'
  >(defaultFormula);

  if (!isOpen) return null;

  const currentSim = form3Simulations[0] || {
    projectName: 'Chandak Nostalgia',
    totalLandCostIncurredCr: 84.5,
    actualConstructionCostIncurredCr: 42.1,
    machineryAndConsultantCostCr: 6.8,
    interestDuringConstructionCr: 4.2,
    totalProjectCostEstimatedCr: 215.0,
    cumulativeSalesCollectionsCr: 120.0,
    actualCumulativeWithdrawnCr: 68.5
  };

  const sampleBill = contractorBills[0] || {
    billNumber: 'RA-CH-NOS-014',
    grossAmountINR: 14500000,
    advanceDeductionINR: 1450000,
    retentionDeductionINR: 725000,
    statutoryTdsGstINR: 290000,
    labourCessINR: 145000,
    debitNoteIssuedINR: 480000,
    netPayableINR: 11410000
  };

  const sampleRecon = materialReconciliations[0] || {
    materialType: 'TMT_REBAR_STEEL' as const,
    theoreticalDesignQty: 1850,
    actualConsumption: 1980,
    allowableTolerancePercent: 2.5,
    unitOfMeasure: 'MT' as const,
    financialExposureINR: 2356000
  };

  // Calculations for Form 3
  const totalLand = currentSim.totalLandCostIncurredCr;
  const totalDev = currentSim.actualConstructionCostIncurredCr + currentSim.machineryAndConsultantCostCr + currentSim.interestDuringConstructionCr;
  const totalIncurred = totalLand + totalDev;
  const completionPercent = Number(((totalIncurred / currentSim.totalProjectCostEstimatedCr) * 100).toFixed(2));
  const statutory70Share = Number((currentSim.cumulativeSalesCollectionsCr * 0.70).toFixed(2));
  const eligibleWithdrawal = Number((statutory70Share * (completionPercent / 100)).toFixed(2));
  const overdrawn = Number(Math.max(0, currentSim.actualCumulativeWithdrawnCr - eligibleWithdrawal).toFixed(2));

  // Calculations for Steel Wastage
  const allowableWastageMT = sampleRecon.theoreticalDesignQty * (sampleRecon.allowableTolerancePercent / 100);
  const maxAllowableTotalMT = sampleRecon.theoreticalDesignQty + allowableWastageMT;
  const excessWastageMT = Math.max(0, sampleRecon.actualConsumption - maxAllowableTotalMT);
  const standardSteelRateINR = 62000;
  const debitAmountINR = Math.round(excessWastageMT * standardSteelRateINR);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={e => e.stopPropagation()}
        style={{ width: 880, maxWidth: '96vw', maxHeight: '92vh' }}
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 38,
              height: 38,
              borderRadius: 'var(--radius-sm)',
              background: 'linear-gradient(135deg, var(--brand-cyan), var(--brand-teal))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'var(--shadow-cyan)'
            }}>
              <Sigma size={20} color="var(--brand-navy-dark)" />
            </div>
            <div>
              <h3 style={{ fontSize: '1.1rem', margin: 0, fontWeight: 700 }}>
                Audit Formula & Calculation Inspector
              </h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0, marginTop: 2 }}>
                Step-by-step mathematical proof, statutory formulas, and ICAI / MahaRERA audit algorithms.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close calculation inspector"
            onClick={onClose}
            className="btn btn-ghost"
            style={{ padding: 6, borderRadius: '50%' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Formula Selection Tabs */}
        <div style={{
          display: 'flex',
          gap: 6,
          padding: '12px 24px',
          background: 'var(--bg-surface-subtle)',
          borderBottom: '1px solid var(--border-subtle)',
          overflowX: 'auto'
        }}>
          <button
            className={`filter-pill ${selectedFormula === 'RERA_FORM3' ? 'active' : ''}`}
            onClick={() => setSelectedFormula('RERA_FORM3')}
          >
            MahaRERA Form 3 Escrow
          </button>
          <button
            className={`filter-pill ${selectedFormula === 'RA_BILL_NET' ? 'active' : ''}`}
            onClick={() => setSelectedFormula('RA_BILL_NET')}
          >
            RA Bill Net & Recoveries
          </button>
          <button
            className={`filter-pill ${selectedFormula === 'STEEL_BBS_YIELD' ? 'active' : ''}`}
            onClick={() => setSelectedFormula('STEEL_BBS_YIELD')}
          >
            Steel BBS Wastage Yield
          </button>
          <button
            className={`filter-pill ${selectedFormula === 'STATISTICAL_SAMPLING' ? 'active' : ''}`}
            onClick={() => setSelectedFormula('STATISTICAL_SAMPLING')}
          >
            AICPA Statistical Sampling
          </button>
          <button
            className={`filter-pill ${selectedFormula === 'GST_RULE42' ? 'active' : ''}`}
            onClick={() => setSelectedFormula('GST_RULE42')}
          >
            GST Rule 42 ITC Reversal
          </button>
        </div>

        {/* Formula Content Body */}
        <div style={{ padding: '24px', overflowY: 'auto', flex: 1 }}>
          {selectedFormula === 'RERA_FORM3' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px 20px'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', marginBottom: 6 }}>
                  Statutory Reference: Section 4(2)(l)(D) & MahaRERA Form 3 CA Certificate
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.875rem', background: 'var(--bg-surface)', padding: '12px 16px', borderRadius: 6, border: '1px solid var(--border-subtle)', lineHeight: 1.6 }}>
                  1. Total Incurred Cost = Land Cost + Const. Cost + IDC + Consultants<br />
                  2. Incurred Proportion % = (Total Incurred Cost / Total Estimated Project Cost) × 100<br />
                  3. Statutory 70% Escrow Pool = Realized Sales Collections × 70%<br />
                  4. Maximum Statutory Eligible Withdrawal = Statutory 70% Pool × (Incurred Proportion % / 100)<br />
                  5. Escrow Overdrawn Violation = Max(0, Actual Cumulative Withdrawn - Maximum Eligible Withdrawal)
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="cal-card">
                  <h4 style={{ fontSize: '0.9rem', marginBottom: 12, color: 'var(--text-secondary)' }}>Live Variables ({currentSim.projectName})</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.8rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Land Cost Incurred:</span>
                      <strong>₹{totalLand.toFixed(2)} Cr</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Development Cost Incurred:</span>
                      <strong>₹{totalDev.toFixed(2)} Cr</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border-subtle)', paddingTop: 6 }}>
                      <span>Total Costs Incurred:</span>
                      <strong style={{ color: 'var(--accent-cyan)' }}>₹{totalIncurred.toFixed(2)} Cr</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Estimated Total Cost:</span>
                      <strong>₹{currentSim.totalProjectCostEstimatedCr.toFixed(2)} Cr</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Realized Customer Collections:</span>
                      <strong>₹{currentSim.cumulativeSalesCollectionsCr.toFixed(2)} Cr</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Actual Cumulative Withdrawn:</span>
                      <strong>₹{currentSim.actualCumulativeWithdrawnCr.toFixed(2)} Cr</strong>
                    </div>
                  </div>
                </div>

                <div className="cal-card" style={{ background: 'var(--bg-surface-elevated)' }}>
                  <h4 style={{ fontSize: '0.9rem', marginBottom: 12, color: 'var(--text-secondary)' }}>Computed Audit Conclusion</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Proportion of Cost Incurred:</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)' }}>{completionPercent}%</div>
                    </div>
                    <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Maximum Statutory Eligible Withdrawal:</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--status-pass-text)' }}>₹{eligibleWithdrawal.toFixed(2)} Cr</div>
                    </div>
                    {overdrawn > 0 ? (
                      <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--risk-critical-subtle)', border: '1px solid var(--risk-critical-border)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--risk-critical-text)', fontWeight: 700 }}>⚠️ STATUTORY ESCROW OVERDRAWN:</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--risk-critical-text)' }}>₹{overdrawn.toFixed(2)} Cr Excess</div>
                      </div>
                    ) : (
                      <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--status-pass-subtle)', border: '1px solid var(--status-pass-border)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--status-pass-text)', fontWeight: 700 }}>✓ COMPLIANT WITHDRAWAL CERTIFIED</div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {selectedFormula === 'RA_BILL_NET' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px 20px'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', marginBottom: 6 }}>
                  Standard EPC Contract Bill Verification Algorithm (CPWD & Chandak DoA)
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.875rem', background: 'var(--bg-surface)', padding: '12px 16px', borderRadius: 6, border: '1px solid var(--border-subtle)', lineHeight: 1.6 }}>
                  Net Certified Payable = Gross Certified Amount<br />
                  &nbsp;&nbsp;- Mobilization Advance Recovery (10%)<br />
                  &nbsp;&nbsp;- Retention Money Hold (5%)<br />
                  &nbsp;&nbsp;- Statutory Income Tax TDS (2%)<br />
                  &nbsp;&nbsp;- BOCW Act Labour Welfare Cess (1%)<br />
                  &nbsp;&nbsp;- Technical Audit Debit Notes (JMR / Test Failures / Material Excess)
                </div>
              </div>

              <div className="cal-card">
                <h4 style={{ fontSize: '0.9rem', marginBottom: 12 }}>Sample RA Bill Proof ({sampleBill.billNumber})</h4>
                <table className="cal-table">
                  <thead>
                    <tr>
                      <th>Line Item Description</th>
                      <th>Computation Rule</th>
                      <th style={{ textAlign: 'right' }}>Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Gross Certified Measurement Value</td>
                      <td>JMR Certified Qty × Approved BOQ Rate</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>₹{sampleBill.grossAmountINR.toLocaleString('en-IN')}</td>
                    </tr>
                    <tr>
                      <td>Less: Advance Recovery (10%)</td>
                      <td>Gross × 10%</td>
                      <td style={{ textAlign: 'right', color: 'var(--risk-critical-text)' }}>- ₹{sampleBill.advanceDeductionINR.toLocaleString('en-IN')}</td>
                    </tr>
                    <tr>
                      <td>Less: Retention Guarantee (5%)</td>
                      <td>Gross × 5%</td>
                      <td style={{ textAlign: 'right', color: 'var(--risk-critical-text)' }}>- ₹{sampleBill.retentionDeductionINR.toLocaleString('en-IN')}</td>
                    </tr>
                    <tr>
                      <td>Less: Statutory TDS + GST TDS (2%)</td>
                      <td>Sec 194C + Sec 51 CGST</td>
                      <td style={{ textAlign: 'right', color: 'var(--risk-critical-text)' }}>- ₹{sampleBill.statutoryTdsGstINR.toLocaleString('en-IN')}</td>
                    </tr>
                    <tr>
                      <td>Less: Labour Welfare Cess (1%)</td>
                      <td>BOCW Act 1996</td>
                      <td style={{ textAlign: 'right', color: 'var(--risk-critical-text)' }}>- ₹{sampleBill.labourCessINR.toLocaleString('en-IN')}</td>
                    </tr>
                    <tr>
                      <td>Less: Audit Recovery Debit Notes</td>
                      <td>Wastage / Unapproved Items</td>
                      <td style={{ textAlign: 'right', color: 'var(--risk-critical-text)', fontWeight: 700 }}>- ₹{(sampleBill.debitNoteIssuedINR || 0).toLocaleString('en-IN')}</td>
                    </tr>
                    <tr style={{ background: 'var(--bg-surface-elevated)' }}>
                      <td><strong>Final Authorized Net Payment</strong></td>
                      <td><strong>Disbursement Mandate</strong></td>
                      <td style={{ textAlign: 'right', fontWeight: 800, fontSize: '1rem', color: 'var(--accent-cyan)' }}>
                        ₹{sampleBill.netPayableINR.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {selectedFormula === 'STEEL_BBS_YIELD' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px 20px'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', marginBottom: 6 }}>
                  Bar Bending Schedule (BBS) Steel Yield & Wastage Reconciliation Rule
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.875rem', background: 'var(--bg-surface)', padding: '12px 16px', borderRadius: 6, border: '1px solid var(--border-subtle)', lineHeight: 1.6 }}>
                  1. Allowable Wastage MT = Theoretical BBS Quantity × 3.0% (IS 2502 Standard)<br />
                  2. Maximum Authorized Material = Theoretical BBS Quantity + Allowable Wastage MT<br />
                  3. Unallowable Excess Wastage MT = Max(0, Actual Issued/Consumed MT - Maximum Authorized Material)<br />
                  4. Contractor Recovery Debit Note INR = Unallowable Excess Wastage MT × Contract Material Rate INR/MT
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="cal-card">
                  <h4 style={{ fontSize: '0.9rem', marginBottom: 12 }}>Parameters for {sampleRecon.materialType.replace(/_/g, ' ')}</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.8rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Theoretical BBS Quantity:</span>
                      <strong>{sampleRecon.theoreticalDesignQty} {sampleRecon.unitOfMeasure}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Allowable Wastage Limit ({sampleRecon.allowableTolerancePercent}%):</span>
                      <strong>{allowableWastageMT.toFixed(2)} {sampleRecon.unitOfMeasure}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Maximum Authorized Limit:</span>
                      <strong style={{ color: 'var(--status-pass-text)' }}>{maxAllowableTotalMT.toFixed(2)} {sampleRecon.unitOfMeasure}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Actual Consumed Material:</span>
                      <strong style={{ color: 'var(--risk-critical-text)' }}>{sampleRecon.actualConsumption} {sampleRecon.unitOfMeasure}</strong>
                    </div>
                  </div>
                </div>

                <div className="cal-card" style={{ background: 'var(--bg-surface-elevated)' }}>
                  <h4 style={{ fontSize: '0.9rem', marginBottom: 12 }}>Debit Note Calculation</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Excess Unallowable Wastage:</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--risk-critical-text)' }}>{excessWastageMT.toFixed(2)} {sampleRecon.unitOfMeasure}</div>
                    </div>
                    <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Material Standard Rate:</div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 600 }}>₹{standardSteelRateINR.toLocaleString('en-IN')} / {sampleRecon.unitOfMeasure}</div>
                    </div>
                    <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--risk-critical-subtle)', border: '1px solid var(--risk-critical-border)' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--risk-critical-text)', fontWeight: 700 }}>STATUTORY RECOVERY DEBIT:</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--risk-critical-text)' }}>₹{debitAmountINR.toLocaleString('en-IN')}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {selectedFormula === 'STATISTICAL_SAMPLING' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px 20px'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', marginBottom: 6 }}>
                  AICPA & IIA Standard Attribute Sample Size Formula
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.875rem', background: 'var(--bg-surface)', padding: '12px 16px', borderRadius: 6, border: '1px solid var(--border-subtle)', lineHeight: 1.6 }}>
                  1. Infinite Population Sample: n₀ = (Z² × p × (1 - p)) / E²<br />
                  &nbsp;&nbsp;&nbsp;where Z = 1.96 (for 95% Confidence Level)<br />
                  &nbsp;&nbsp;&nbsp;p = Expected Population Deviation Rate (e.g. 1.5%)<br />
                  &nbsp;&nbsp;&nbsp;E = Tolerable Deviation Rate (e.g. 5.0%)<br />
                  2. Finite Population Correction Factor: n_adj = (n₀ × N) / (n₀ + (N - 1))<br />
                  3. Risk Multiplier: Final Sample = Round(n_adj × Risk Weight)
                </div>
              </div>
            </div>
          )}

          {selectedFormula === 'GST_RULE42' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px 20px'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', marginBottom: 6 }}>
                  CGST Rules 2017 — Rule 42 & 43 Proportionate Common Credit Reversal on OC
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.875rem', background: 'var(--bg-surface)', padding: '12px 16px', borderRadius: 6, border: '1px solid var(--border-subtle)', lineHeight: 1.6 }}>
                  Common Input Tax Credit Reversal (D₁) = C₂ × (E / F)<br />
                  &nbsp;&nbsp;&nbsp;where C₂ = Common Input Tax Credit attributable to the project<br />
                  &nbsp;&nbsp;&nbsp;E = Aggregate Carpet Area of Apartments remaining UNSOLD on date of Occupancy Certificate (OC)<br />
                  &nbsp;&nbsp;&nbsp;F = Total Carpet Area of all apartments in the project
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
