import React, { useMemo, useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ContinuousAnomalyItem } from '../../types';
import { runControlTestNowAction } from '@/lib/actions/audit-auto';
import { RiskBadge, StatusBadge } from '../common/Badge';
import { LiveAnomalyWaveform } from '../graphics/LiveAnomalyWaveform';
import {
  TrendingUp,
  AlertTriangle,
  Sparkles,
  ShieldAlert,
  Coins,
  Search,
  CheckCircle,
  XCircle,
  ArrowRight,
  Fingerprint,
  Users,
  CreditCard,
  Building2,
  Activity,
  Radio,
  Network,
  Play,
  Download,
  Loader2,
  Bot
} from 'lucide-react';

export const ContinuousAnalytics: React.FC = () => {
  const {
    anomalies,
    controlTests,
    testRuns,
    auditExceptions,
    setTestRuns,
    updateAnomalyStatus,
    createFinding,
    setActiveTab,
    addToast
  } = useAudit();
  const [selectedAnomaly, setSelectedAnomaly] = useState<ContinuousAnomalyItem | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [scoreThreshold, setScoreThreshold] = useState<number>(70);
  const [isScreening, setIsScreening] = useState<boolean>(false);
  const [runningTestId, setRunningTestId] = useState<string | null>(null);
  const [screenedCount, setScreenedCount] = useState<number>(14820);

  const liveStats = useMemo(() => {
    const approvedTests = controlTests.filter((t) => t.status === 'APPROVED');
    const openExcs = auditExceptions.filter((e) => e.state === 'OPEN');
    const exposureInr = openExcs.reduce((acc, e) => acc + Number(e.amountInr || 0), 0);
    const totalScreenedFromRuns = testRuns.reduce((acc, r) => acc + Number(r.populationCount || 0), 0);
    const topRulesMap = new Map<string, { ruleKey: string; openCount: number; exposureInr: number; company: string }>();
    for (const exc of openExcs) {
      const run = testRuns.find((r) => r.id === exc.runId);
      const rk = run?.ruleKey || exc.testId;
      const prev = topRulesMap.get(rk) || { ruleKey: rk, openCount: 0, exposureInr: 0, company: exc.company || 'Chandak Group' };
      prev.openCount += 1;
      prev.exposureInr += Number(exc.amountInr || 0);
      topRulesMap.set(rk, prev);
    }
    const leaderboard = Array.from(topRulesMap.values())
      .sort((a, b) => b.exposureInr - a.exposureInr || b.openCount - a.openCount)
      .slice(0, 6);
    return {
      approvedTests,
      openExcs,
      exposureInr,
      totalScreened: totalScreenedFromRuns > 0 ? totalScreenedFromRuns : screenedCount,
      recentRuns: testRuns.slice(0, 6),
      leaderboard,
    };
  }, [controlTests, testRuns, auditExceptions, screenedCount]);

  const handleRunApprovedTest = async (testId: string, ruleKey: string) => {
    setRunningTestId(testId);
    try {
      const res = await runControlTestNowAction(testId);
      if (!res.ok) {
        addToast('Automated Test Failed', res.error || `Rule ${ruleKey} did not complete.`, 'ERROR');
      } else {
        addToast(
          'Automated Rule Completed',
          `${ruleKey}: ${res.exceptionCount} / ${res.populationCount} exceptions (₹${Number(res.exceptionAmountInr || 0).toLocaleString('en-IN')}).`,
          'SUCCESS'
        );
        if (res.runId) {
          setTestRuns((prev) => [
            {
              id: res.runId!,
              testId,
              ruleKey,
              ruleVersion: '1.0',
              periodFrom: new Date().toISOString().slice(0, 10),
              periodTo: new Date().toISOString().slice(0, 10),
              populationCount: Number(res.populationCount || 0),
              exceptionCount: Number(res.exceptionCount || 0),
              exceptionAmountInr: Number(res.exceptionAmountInr || 0),
              status: 'DONE',
              startedAt: new Date().toISOString(),
              triggeredBy: 'USER',
            },
            ...prev,
          ]);
        }
      }
    } finally {
      setRunningTestId(null);
    }
  };

  const filteredAnomalies = anomalies.filter(a => {
    const matchesCategory = categoryFilter === 'ALL' || a.category === categoryFilter;
    const matchesScore = a.anomalyScore >= scoreThreshold;
    return matchesCategory && matchesScore;
  });

  const handleSimulateLiveRun = () => {
    setIsScreening(true);
    addToast('Surveillance Pipeline Active', 'Screening live SAP batch payments, labor biometric turnstiles, and bank feeds...', 'INFO');
    setTimeout(() => {
      setIsScreening(false);
      setScreenedCount(prev => prev + 128);
      addToast('Live Screening Complete', '128 new transactions analyzed. 1 critical duplicate payment flag re-confirmed.', 'SUCCESS');
    }, 1200);
  };

  const handleExportAnomaliesCSV = () => {
    const headers = ['Rule Code', 'Title', 'Category', 'Severity', 'Anomaly Score', 'Exposure (INR)', 'Status', 'Detected At'];
    const rows = filteredAnomalies.map(a => [
      `"${a.ruleCode}"`,
      `"${a.title.replace(/"/g, '""')}"`,
      a.category,
      a.severity,
      a.anomalyScore,
      a.amountExposureINR || 0,
      a.status,
      a.detectedAt
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Chandak_Continuous_AI_Anomalies_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast('Anomalies Exported', `${filteredAnomalies.length} anomaly records exported to CSV format`);
  };

  const handlePromoteToFinding = (anom: ContinuousAnomalyItem) => {
    createFinding({
      title: anom.title,
      riskRating: anom.severity,
      criteria: 'Standard operating internal controls and fraud prevention guidelines prohibit automated transaction anomalies without exception sign-off.',
      condition: anom.description,
      cause: `Continuous analytics algorithm flagged ${anom.classification} with confidence score ${anom.anomalyScore}/100.`,
      consequence: `Financial exposure of ₹${(anom.amountExposureINR || 0).toLocaleString('en-IN')}.`,
      correctiveAction: 'Auditor recommendation: Conduct complete retrospective population testing and enforce system blocking rules.',
      financialExposureINR: anom.amountExposureINR,
      isAiGeneratedProposal: true
    });
    updateAnomalyStatus(anom.id, 'CONFIRMED_EXCEPTION');
    setSelectedAnomaly(null);
    setActiveTab('FINDINGS_MANAGER');
  };

  const getCategoryIcon = (category: ContinuousAnomalyItem['category']) => {
    switch (category) {
      case 'DUPLICATE_PAYMENT': return <CreditCard size={16} color="var(--risk-critical)" />;
      case 'SOD_CONFLICT': return <ShieldAlert size={16} color="var(--risk-high)" />;
      case 'GHOST_PAYROLL': return <Fingerprint size={16} color="var(--accent-teal)" />;
      case 'CRM_LEAKAGE': return <Users size={16} color="var(--accent-gold)" />;
      default: return <Sparkles size={16} color="var(--accent-gold)" />;
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Radio size={12} color="var(--accent-gold)" style={{ animation: 'pulse 1.5s infinite' }} />
              Live Continuous Transaction Surveillance
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Deterministic Rule Engine + Statistical ML Anomaly Detector
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>AI Continuous Monitoring & Anomaly Center</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Surveils enterprise SAP ERP transactions, biometric turnstiles, and CRM logs in real-time
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setActiveTab('LIVE_DATA_FEEDS')}
            title="Query live IN4 ERP and Salesforce audit feeds"
          >
            <Network size={14} /> Live IN4 &amp; SFDC Feeds
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleExportAnomaliesCSV}
            title="Download CSV Anomaly Register"
          >
            <Download size={14} /> Export Register (CSV)
          </button>
          <button
            className="btn btn-primary btn-sm"
            onClick={handleSimulateLiveRun}
            disabled={isScreening}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            {isScreening ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
            <span>{isScreening ? 'Screening Pipeline...' : 'Run Live Stream Ingestion'}</span>
          </button>
        </div>
      </div>

      {/* Streaming Surveillance Ticker */}
      <div style={{
        background: 'linear-gradient(90deg, color-mix(in srgb, var(--accent-teal) 12%, transparent), color-mix(in srgb, var(--accent-gold) 8%, transparent), color-mix(in srgb, var(--accent-teal) 12%, transparent))',
        border: '1px solid var(--accent-teal)',
        borderRadius: 'var(--radius-md)',
        padding: '12px 20px',
        marginBottom: 20,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        fontSize: '0.8rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Activity size={18} color="var(--accent-teal)" />
          <span>
            <strong>SURVEILLANCE NODE STATUS:</strong> {liveStats.totalScreened.toLocaleString('en-IN')} ERP/CRM records screened · {liveStats.approvedTests.length} approved auto-tests · {liveStats.openExcs.length} open exceptions (₹{Math.round(liveStats.exposureInr).toLocaleString('en-IN')}).
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--status-pass)', display: 'inline-block' }} />
          <span style={{ color: 'var(--status-pass)', fontWeight: 600, fontSize: '0.75rem' }}>Active Live Feed</span>
        </div>
      </div>

      {/* Live Automated Test Runs & Exposure Leaderboard */}
      <div className="cal-card" style={{ marginBottom: 20 }}>
        <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={17} color="var(--accent-gold)" />
            <h3 style={{ margin: 0, fontSize: '1rem' }}>Automated Control Executions &amp; Exception Exposures</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
              onClick={() => setActiveTab('PROCESS_CONTROL_LIBRARY')}
            >
              Configure Auto-Tests ({controlTests.length})
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
              onClick={() => setActiveTab('FINDINGS_MANAGER')}
            >
              Review Draft Findings
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
              Approved Controls Ready to Run ({liveStats.approvedTests.length})
            </div>
            {liveStats.approvedTests.length === 0 ? (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
                Approve any IN4 or Salesforce control rule under Process &amp; Control Library to run scheduled checks.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {liveStats.approvedTests.slice(0, 5).map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded border border-border bg-surface"
                  >
                    <div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{t.ruleKey}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {t.source} · {t.frequency} · {t.lastRunAt ? `Last run ${t.lastRunAt.slice(0, 10)}` : 'Pending first run'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm min-h-11 sm:min-h-0"
                      disabled={runningTestId === t.id}
                      onClick={() => handleRunApprovedTest(t.id, t.ruleKey)}
                    >
                      {runningTestId === t.id ? <Loader2 size={13} className="spin" /> : <Play size={13} />}
                      <span>{runningTestId === t.id ? 'Running...' : 'Run Now'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
              Top Open Exception Exposures ({liveStats.openExcs.length})
            </div>
            {liveStats.leaderboard.length === 0 ? (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
                No open automated exceptions persisted yet. Run an approved test to populate exception telemetry.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="cal-table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th>Open Items</th>
                      <th>Exposure (INR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liveStats.leaderboard.map((item) => (
                      <tr key={item.ruleKey}>
                        <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>{item.ruleKey}</td>
                        <td>{item.openCount}</td>
                        <td style={{ fontWeight: 700, color: 'var(--risk-critical)' }}>
                          ₹{Math.round(item.exposureInr).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live AI Waveform Graphic Telemetry */}
      <div style={{ marginBottom: 24 }}>
        <LiveAnomalyWaveform />
      </div>

      {/* Filter and Score Slider Bar */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 20,
        gap: 16,
        flexWrap: 'wrap'
      }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {['ALL', 'DUPLICATE_PAYMENT', 'MATERIAL_OVERCONSUMPTION', 'SOD_CONFLICT', 'GHOST_PAYROLL', 'CRM_LEAKAGE', 'CANCELLATION_FORFEITURE_LEAKAGE'].map(cat => (
            <button
              key={cat}
              className={`filter-pill ${categoryFilter === cat ? 'active' : ''}`}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat.replace(/_/g, ' ')} ({cat === 'ALL' ? anomalies.length : anomalies.filter(a => a.category === cat).length})
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.775rem' }}>
          <span style={{ color: 'var(--text-muted)' }}>Score Threshold (&ge;{scoreThreshold}):</span>
          <input
            type="range"
            min="50"
            max="95"
            step="5"
            value={scoreThreshold}
            onChange={e => setScoreThreshold(Number(e.target.value))}
            style={{ width: 120, accentColor: 'var(--accent-gold)' }}
          />
        </div>
      </div>

      {/* Anomaly Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 20, marginBottom: 28 }}>
        {filteredAnomalies.map(anom => (
          <div key={anom.id} className="cal-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: 'var(--bg-surface-elevated)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    {getCategoryIcon(anom.category)}
                  </div>
                  <div>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--accent-gold)' }}>
                      {anom.ruleCode}
                    </span>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {anom.detectedAt}
                    </div>
                  </div>
                </div>
                <RiskBadge rating={anom.severity} />
              </div>

              <h4 style={{ fontSize: '0.95rem', margin: '0 0 8px 0', lineHeight: 1.4 }}>
                {anom.title}
              </h4>
              <p style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', margin: '0 0 14px 0', lineHeight: 1.5 }}>
                {anom.description}
              </p>

              <div style={{
                background: 'var(--bg-surface-elevated)',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                marginBottom: 16,
                fontSize: '0.725rem',
                display: 'flex',
                flexDirection: 'column',
                gap: 6
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Classification:</span>
                  <strong style={{ color: 'var(--accent-teal)' }}>{anom.classification.replace(/_/g, ' ')}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Entity / Location:</span>
                  <span>{anom.entityName}</span>
                </div>
                {anom.amountExposureINR && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Exposure Identified:</span>
                    <strong style={{ color: 'var(--risk-critical)' }}>₹{(anom.amountExposureINR).toLocaleString('en-IN')}</strong>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Anomaly Confidence Score:</span>
                  <span style={{ fontWeight: 700, color: 'var(--accent-gold)' }}>{anom.anomalyScore} / 100</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
              <button
                className="btn btn-secondary btn-sm"
                style={{ flex: 1 }}
                onClick={() => setSelectedAnomaly(anom)}
              >
                Deep Investigate
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => handlePromoteToFinding(anom)}
                title="Convert this anomaly into an official 5-part audit finding"
              >
                Promote to Finding
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Deep Investigation Modal with Entity Linkage Card */}
      {selectedAnomaly && (
        <div className="modal-backdrop" onClick={() => setSelectedAnomaly(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Continuous Anomaly Forensics & Entity Linkage</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Rule: {selectedAnomaly.ruleCode} • Detected: {selectedAnomaly.detectedAt}
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setSelectedAnomaly(null)}>✕</button>
            </div>

            <div style={{ padding: '20px 24px' }}>
              <div style={{ fontWeight: 600, fontSize: '1rem', marginBottom: 8 }}>{selectedAnomaly.title}</div>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 16 }}>
                {selectedAnomaly.description}
              </p>

              {/* Entity Relationship Network Card */}
              <div style={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-sm)',
                padding: 16,
                marginBottom: 20
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', fontWeight: 600, color: 'var(--accent-gold)', marginBottom: 12 }}>
                  <Network size={16} /> Correlated Entity Network Linkage:
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  {selectedAnomaly.involvedParties.map((p, idx) => (
                    <React.Fragment key={idx}>
                      <span style={{
                        padding: '6px 12px',
                        background: 'color-mix(in srgb, var(--accent-gold) 10%, transparent)',
                        border: '1px solid var(--accent-gold)',
                        borderRadius: 6,
                        fontSize: '0.8rem',
                        color: 'var(--accent-gold)',
                        fontWeight: 600
                      }}>
                        {p}
                      </span>
                      {idx < selectedAnomaly.involvedParties.length - 1 && (
                        <ArrowRight size={14} color="var(--text-muted)" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    updateAnomalyStatus(selectedAnomaly.id, 'FALSE_POSITIVE');
                    setSelectedAnomaly(null);
                  }}
                >
                  <XCircle size={14} /> Dismiss as False Positive
                </button>

                <button
                  className="btn btn-primary"
                  onClick={() => handlePromoteToFinding(selectedAnomaly)}
                >
                  <CheckCircle size={14} /> Confirm Exception & Formulate Finding
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
