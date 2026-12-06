import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { sampleManualControlFromEngineAction } from '@/lib/actions/audit-auto';
import { SamplingMethod, RiskRating } from '../../types';
import { RiskBadge } from '../common/Badge';
import { AuditMaterialitySamplingCurve } from '../graphics/AuditMaterialitySamplingCurve';
import {
  Calculator,
  Sliders,
  CheckCircle,
  HelpCircle,
  FileSpreadsheet,
  ArrowRight,
  Sparkles,
  Layers,
  LineChart,
  Percent,
  Sigma,
  Database,
  Loader2
} from 'lucide-react';

const MANUAL_POPULATION_FEEDS = [
  { queryKey: 'in4.expense_bills', label: 'IN4 Expense Bills (EXPENSE_REQUEST)' },
  { queryKey: 'in4.payments', label: 'IN4 Bank Disbursements (Finance_Part_Payment_Details)' },
  { queryKey: 'in4.ra_bills', label: 'IN4 Contractor RA Certificates (ENGG_WO_PAYMENT_AUTHORISATION)' },
  { queryKey: 'sfdc.bookings', label: 'Salesforce Bookings Register (Booking__c)' },
  { queryKey: 'sfdc.receipts', label: 'Salesforce Customer Receipts (Receipt__c)' },
];

export const SamplingEngine: React.FC = () => {
  const { sampleTransactions, setSampleTransactions, controls, engagements, setActiveTab, hasAuditPermission, addToast } = useAudit();
  const canFieldwork = hasAuditPermission('AUDIT_FIELDWORK');

  const [populationSize, setPopulationSize] = useState<number>(1250);
  const [method, setMethod] = useState<SamplingMethod>('STRATIFIED');
  const [confidenceLevel, setConfidenceLevel] = useState<number>(95);
  const [tolerableDeviation, setTolerableDeviation] = useState<number>(5);
  const [expectedDeviation, setExpectedDeviation] = useState<number>(1.5);
  const [riskRating, setRiskRating] = useState<RiskRating>('HIGH');
  const [materialityINR, setMaterialityINR] = useState<number>(2500000); // 25 Lakhs
  const [auditorOverrideReason, setAuditorOverrideReason] = useState<string>('');
  const [manualSampleSize, setManualSampleSize] = useState<number | null>(null);
  const [selectedFeedKey, setSelectedFeedKey] = useState<string>('in4.expense_bills');
  const [selectedControlId, setSelectedControlId] = useState<string>(controls[0]?.id || '');
  const [selectedPlanId, setSelectedPlanId] = useState<string>(engagements[0]?.id || '');
  const [sampleMode, setSampleMode] = useState<'risk_weighted' | 'random'>('risk_weighted');
  const [isPullingSample, setIsPullingSample] = useState<boolean>(false);

  const handlePullPopulationSample = async () => {
    setIsPullingSample(true);
    try {
      const res = await sampleManualControlFromEngineAction({
        queryKey: selectedFeedKey,
        controlId: selectedControlId || undefined,
        planId: selectedPlanId || undefined,
        sampleSize: Math.min(100, Math.max(5, manualSampleSize ?? calculatedSize)),
        mode: sampleMode,
      });
      if (!res.success) {
        addToast('Population Pull Failed', res.error || 'Could not draw sample from engine.', 'ERROR');
      } else {
        setPopulationSize(Math.max(1, Number(res.populationCount || populationSize)));
        if (Array.isArray(res.items) && res.items.length > 0) {
          setSampleTransactions((prev) => [...res.items!, ...prev]);
        }
        addToast(
          'Live Sample Drawn & Persisted',
          `${res.sampleCount} ${sampleMode === 'risk_weighted' ? 'risk-weighted' : 'random'} records added to Testing Workspace from population of ${res.populationCount}.`,
          'SUCCESS'
        );
      }
    } finally {
      setIsPullingSample(false);
    }
  };

  // Industry Standard Audit Sample Size Calculation
  const getZFactor = (confidence: number) => {
    if (confidence >= 99) return 2.58;
    if (confidence >= 95) return 1.96;
    return 1.64;
  };

  const calculateSample = () => {
    const z = getZFactor(confidenceLevel);
    const p = expectedDeviation / 100;
    const e = tolerableDeviation / 100;
    const riskMultiplier = riskRating === 'CRITICAL' ? 1.4 : riskRating === 'HIGH' ? 1.2 : riskRating === 'MEDIUM' ? 1.0 : 0.8;
    const baseN = (Math.pow(z, 2) * p * (1 - p)) / Math.pow(e, 2);
    const finiteN = (baseN * populationSize) / (baseN + (populationSize - 1));
    const finalCalc = Math.round(finiteN * riskMultiplier);
    return Math.max(15, Math.min(populationSize, finalCalc || 45));
  };

  const calculatedSize = calculateSample();
  const activeSampleSize = manualSampleSize !== null ? manualSampleSize : calculatedSize;

  // Monetary-Unit Sampling (MUS) Interval calculation
  const musSamplingInterval = Math.round(materialityINR / 3.0); // Factor for 95% confidence zero errors

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold">
              <Calculator size={12} /> AICPA & IIA Audit Standards
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Statistical, Monetary-Unit & Anomaly Selection
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Statistical Audit Sampling Engine</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Calculates mathematically defensible sample sizes based on population size, tolerable error, and control risk
          </p>
        </div>
      </div>

      {/* Interactive Materiality & Sampling Curve Visualizer */}
      <div style={{ marginBottom: 24 }}>
        <AuditMaterialitySamplingCurve />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-7">
        {/* Left: Input Parameters Card */}
        <div className="cal-card">
          <h3 style={{ fontSize: '1.1rem', marginBottom: 18, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sliders size={18} color="var(--accent-gold)" />
            Statistical Parameter Configuration
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="form-group">
              <label className="form-label">Sampling Methodology</label>
              <select
                value={method}
                onChange={e => setMethod(e.target.value as SamplingMethod)}
                className="form-select"
              >
                <option value="STRATIFIED">Stratified Sampling (Recommended for Real Estate)</option>
                <option value="MONETARY_UNIT">Monetary-Unit Sampling (MUS)</option>
                <option value="RANDOM">Random Statistical Selection</option>
                <option value="SYSTEMATIC">Systematic Interval (Every Nth item)</option>
                <option value="ATTRIBUTE">Attribute Sampling (Control Testing)</option>
                <option value="HIGH_VALUE">High-Value Item Selection (&gt; Materiality)</option>
                <option value="ANOMALY_BASED">AI Anomaly-Driven Sampling</option>
                <option value="FULL_POPULATION">100% Full-Population Testing</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Total Population Size (N items)</label>
              <input
                type="number"
                value={populationSize}
                onChange={e => setPopulationSize(Math.max(1, Number(e.target.value)))}
                className="form-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="form-group">
              <label className="form-label">Confidence Level</label>
              <select
                value={confidenceLevel}
                onChange={e => setConfidenceLevel(Number(e.target.value))}
                className="form-select"
              >
                <option value={90}>90% (Moderate Risk)</option>
                <option value={95}>95% (Standard Enterprise)</option>
                <option value={99}>99% (High / Fraud Risk)</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Tolerable Deviation (%)</label>
              <input
                type="number"
                step="0.5"
                value={tolerableDeviation}
                onChange={e => setTolerableDeviation(Number(e.target.value))}
                className="form-input"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Expected Deviation (%)</label>
              <input
                type="number"
                step="0.5"
                value={expectedDeviation}
                onChange={e => setExpectedDeviation(Number(e.target.value))}
                className="form-input"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div className="form-group">
              <label className="form-label">Assessed Control Risk Rating</label>
              <select
                value={riskRating}
                onChange={e => setRiskRating(e.target.value as RiskRating)}
                className="form-select"
              >
                <option value="CRITICAL">Critical Risk (1.4x Factor)</option>
                <option value="HIGH">High Risk (1.2x Factor)</option>
                <option value="MEDIUM">Medium Risk (1.0x Factor)</option>
                <option value="LOW">Low Risk (0.8x Factor)</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Materiality Threshold (INR)</label>
              <input
                type="number"
                value={materialityINR}
                onChange={e => setMaterialityINR(Number(e.target.value))}
                className="form-input"
              />
            </div>
          </div>

          {/* Manual Sample Size Override */}
          <div style={{
            marginTop: 12,
            padding: '12px 14px',
            background: 'var(--bg-surface-elevated)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)'
          }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, marginBottom: 8, color: 'var(--accent-gold)' }}>
              Professional Auditor Judgment Override:
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 12 }}>
              <input
                type="number"
                placeholder={`Calc: ${calculatedSize}`}
                value={manualSampleSize ?? ''}
                onChange={e => setManualSampleSize(e.target.value ? Number(e.target.value) : null)}
                className="form-input"
              />
              <input
                type="text"
                placeholder="Mandatory justification reason for deviating from statistical model..."
                value={auditorOverrideReason}
                onChange={e => setAuditorOverrideReason(e.target.value)}
                className="form-input"
              />
            </div>
          </div>
        </div>

        {/* Right: Calculation Output & Normal Distribution Visualizer */}
        <div className="cal-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: 16 }}>Recommended Sample Size Output</h3>

            <div style={{
              background: 'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 15%, transparent), color-mix(in srgb, var(--accent-teal) 10%, transparent))',
              border: '1.5px solid var(--accent-gold)',
              borderRadius: 'var(--radius-md)',
              padding: '24px',
              textAlign: 'center',
              marginBottom: 16
            }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Statistical Recommended Sample
              </span>
              <div style={{
                fontSize: '3.5rem',
                fontWeight: 800,
                fontFamily: 'var(--font-heading)',
                color: 'var(--accent-gold)',
                lineHeight: 1.1,
                margin: '8px 0'
              }}>
                {activeSampleSize}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Units selected from population of <strong>{populationSize.toLocaleString()}</strong> ({((activeSampleSize / populationSize) * 100).toFixed(1)}% coverage)
              </span>
            </div>

            {/* Normal Distribution SVG Graphic */}
            <div style={{
              background: 'var(--bg-surface-elevated)',
              padding: '12px',
              borderRadius: 'var(--radius-sm)',
              marginBottom: 14,
              textAlign: 'center'
            }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
                <span>Confidence Bell Curve ({confidenceLevel}% Precision)</span>
                <span style={{ color: 'var(--accent-gold)', fontWeight: 600 }}>Z = {getZFactor(confidenceLevel)}</span>
              </div>
              <svg viewBox="0 0 240 60" style={{ width: '100%', height: 48 }}>
                <path
                  d="M 10 55 Q 60 55, 90 35 Q 120 5, 150 35 Q 180 55, 230 55"
                  fill="none"
                  stroke="var(--accent-gold)"
                  strokeWidth="2.5"
                />
                <path
                  d="M 60 55 L 60 48 Q 90 35, 120 5 Q 150 35, 180 48 L 180 55 Z"
                  fill="color-mix(in srgb, var(--accent-gold) 15%, transparent)"
                />
                <line x1="120" y1="5" x2="120" y2="55" stroke="var(--accent-teal)" strokeDasharray="3,3" strokeWidth="1.5" />
              </svg>
            </div>

            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <div>• <strong>Method:</strong> {method.replace(/_/g, ' ')}</div>
              <div>• <strong>MUS Sampling Interval:</strong> ₹{musSamplingInterval.toLocaleString('en-IN')}</div>
              <div>• <strong>Precision:</strong> ±{tolerableDeviation}% Tolerable Error at {confidenceLevel}% Confidence</div>
              <div>• <strong>High-Value Cutoff:</strong> 100% inspection for items &ge; ₹{Math.round(materialityINR / 100000)} Lakhs</div>
            </div>
          </div>

          <div style={{ marginTop: 20 }}>
            <button
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => setActiveTab('TESTING_WORKSPACE')}
            >
              <span>Transfer Sample to Testing Workspace</span>
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Pull Population from Live IN4 / Salesforce Engine */}
      <div className="cal-card" style={{ marginBottom: 24 }}>
        <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Database size={17} color="var(--accent-teal)" />
            <h3 style={{ margin: 0, fontSize: '1rem' }}>Pull Live Population Sample for Manual Control</h3>
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Draws deterministic random or risk-weighted sample directly into Testing Workspace
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Data Feed Population</label>
            <select
              value={selectedFeedKey}
              onChange={(e) => setSelectedFeedKey(e.target.value)}
              className="form-select"
            >
              {MANUAL_POPULATION_FEEDS.map((f) => (
                <option key={f.queryKey} value={f.queryKey}>{f.label}</option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Target Control</label>
            <select
              value={selectedControlId}
              onChange={(e) => setSelectedControlId(e.target.value)}
              className="form-select"
            >
              <option value="">General Audit Sample</option>
              {controls.map((c) => (
                <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Active Engagement</label>
            <select
              value={selectedPlanId}
              onChange={(e) => setSelectedPlanId(e.target.value)}
              className="form-select"
            >
              {engagements.map((eng) => (
                <option key={eng.id} value={eng.id}>{eng.engagementCode} — {eng.title}</option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Selection Basis</label>
            <div className="flex flex-wrap gap-2">
              <select
                value={sampleMode}
                onChange={(e) => setSampleMode(e.target.value as 'risk_weighted' | 'random')}
                className="form-select"
                style={{ flex: 1 }}
              >
                <option value="risk_weighted">Risk-Weighted (Monetary)</option>
                <option value="random">Simple Random</option>
              </select>
              {canFieldwork ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm min-h-11 sm:min-h-0"
                  disabled={isPullingSample}
                  onClick={handlePullPopulationSample}
                >
                  {isPullingSample ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                  <span>{isPullingSample ? 'Drawing...' : `Pull ${Math.min(100, Math.max(5, activeSampleSize))}`}</span>
                </button>
              ) : (
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>AUDIT_FIELDWORK required</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Generated Sample Items Preview */}
      <div className="cal-card">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-3.5">
          <div>
            <h3 style={{ fontSize: '1.05rem', margin: 0 }}>Sample Batch Generated for Audit Testing</h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: 0 }}>
              Stratified sample items ready for 2-way/3-way matching and substantive fieldwork
            </p>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => setActiveTab('TESTING_WORKSPACE')}>
            Open Full Testing Suite <ArrowRight size={14} />
          </button>
        </div>

        <div className="cal-table-wrapper">
          <table className="cal-table">
            <thead>
              <tr>
                <th>Sample ID</th>
                <th>Reference #</th>
                <th>Transaction Date</th>
                <th>Customer / Vendor Party</th>
                <th>Amount (INR)</th>
                <th>Testing Procedure</th>
                <th>Current Status</th>
              </tr>
            </thead>
            <tbody>
              {sampleTransactions.map(item => (
                <tr key={item.id}>
                  <td>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                      {item.id}
                    </span>
                  </td>
                  <td>
                    <strong>{item.referenceNumber}</strong>
                  </td>
                  <td>{item.transactionDate}</td>
                  <td>{item.partyName}</td>
                  <td>
                    <strong style={{ fontFamily: 'var(--font-mono)' }}>
                      ₹{item.amountINR.toLocaleString('en-IN')}
                    </strong>
                  </td>
                  <td style={{ fontSize: '0.75rem', maxWidth: 280 }}>
                    {item.testProcedurePerformed}
                  </td>
                  <td>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 10,
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        background: item.testStatus === 'PASS' ? 'var(--status-pass-subtle)' :
                                   item.testStatus === 'FAIL_EXCEPTION' ? 'var(--status-fail-subtle)' : 'var(--bg-surface-elevated)',
                        color: item.testStatus === 'PASS' ? 'var(--status-pass)' :
                               item.testStatus === 'FAIL_EXCEPTION' ? 'var(--risk-critical)' : 'var(--text-secondary)'
                      }}
                    >
                      {item.testStatus}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
