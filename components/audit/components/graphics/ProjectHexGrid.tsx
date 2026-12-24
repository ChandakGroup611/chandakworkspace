import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  Building2,
  HardHat,
  ShieldAlert,
  Coins,
  CheckCircle,
  AlertTriangle,
  ArrowRight,
  TrendingDown,
  Layers,
  Sparkles
} from 'lucide-react';

interface ProjectMatrixItem {
  id: string;
  name: string;
  location: string;
  grossValueCr: number;
  overallScore: number; // 0-100 (higher = healthier)
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  metrics: {
    raBillIntegrity: number; // %
    steelScrapNorm: number; // actual % (target <3%)
    ctcVarianceCr: number;
    laborHseCompliance: number; // %
    reraEscrowHealth: number; // %
    qaCubePassRate: number; // %
  };
  openFindingsCount: number;
  highlightedDeficiency: string;
}

export const ProjectHexGrid: React.FC = () => {
  const { projects, setSelectedProjectId, setActiveTab } = useAudit();
  const [activeProjectId, setActiveProjectId] = useState<string>(projects[0]?.id || '');

  const projectMatrices: ProjectMatrixItem[] = projects.map(p => ({
    id: p.id,
    name: p.name,
    location: p.location,
    grossValueCr: p.projectValueCr,
    overallScore: p.riskRating === 'LOW' ? 92 : p.riskRating === 'MEDIUM' ? 80 : 65,
    riskLevel: p.riskRating,
    metrics: {
      raBillIntegrity: 95,
      steelScrapNorm: 2.8,
      ctcVarianceCr: 0,
      laborHseCompliance: 90,
      reraEscrowHealth: p.reraAccountStatus === 'COMPLIANT' ? 100 : 80,
      qaCubePassRate: 98
    },
    openFindingsCount: 0,
    highlightedDeficiency: 'No open deficiencies recorded.'
  }));

  const activeProject = projectMatrices.find(p => p.id === activeProjectId) || projectMatrices[0];

  if (!activeProject) {
    return (
      <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', minHeight: 220, gap: 10 }}>
        <HardHat size={24} color="var(--accent-gold)" />
        <h3 style={{ fontSize: '1.05rem', margin: 0 }}>Project Site Risk Matrix</h3>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
          No active real estate projects found in scope.
        </p>
      </div>
    );
  }

  const getRiskBadgeColor = (level: ProjectMatrixItem['riskLevel']) => {
    switch (level) {
      case 'CRITICAL': return { bg: 'var(--risk-critical-subtle)', text: 'var(--risk-critical)' };
      case 'HIGH': return { bg: 'var(--risk-high-subtle)', text: 'var(--risk-high)' };
      case 'MEDIUM': return { bg: 'var(--risk-medium-subtle)', text: 'var(--risk-medium)' };
      default: return { bg: 'var(--status-pass-subtle)', text: 'var(--status-pass)' };
    }
  };

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Building2 size={12} /> Project Portfolio Surveillance
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Real Estate Development Site Quality & Risk Hex-Matrix
            </span>
          </div>
          <h3 style={{ fontSize: '1.25rem', margin: 0 }}>Project Governance & Site Audit Matrix</h3>
          <p style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Comparative audit scorecards tracking civil execution, scrap norms, CTC variances, and labor compliance
          </p>
        </div>

        <button
          className="btn btn-secondary btn-sm"
          onClick={() => {
            setSelectedProjectId(activeProjectId);
            setActiveTab('REAL_ESTATE_HUB');
          }}
          style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6 }}
        >
          <HardHat size={14} color="var(--accent-gold)" />
          <span>Drill into {activeProject.name}</span>
          <ArrowRight size={13} />
        </button>
      </div>

      {/* 5 Project Interactive Hex Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        {projectMatrices.map(proj => {
          const isSelected = activeProjectId === proj.id;
          const badgeStyle = getRiskBadgeColor(proj.riskLevel);
          return (
            <div
              key={proj.id}
              onClick={() => setActiveProjectId(proj.id)}
              style={{
                background: isSelected ? 'color-mix(in srgb, var(--accent-gold) 12%, transparent)' : 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                border: isSelected ? '1.5px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                padding: '14px',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {proj.name}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                    {proj.location} • ₹{proj.grossValueCr} Cr
                  </div>
                </div>
                <span className="badge" style={{ background: badgeStyle.bg, color: badgeStyle.text, fontSize: '0.625rem' }}>
                  {proj.riskLevel}
                </span>
              </div>

              {/* Circular Health Dial / Bar */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, fontFamily: 'var(--font-heading)', color: isSelected ? 'var(--accent-gold)' : 'var(--text-primary)' }}>
                  {proj.overallScore}
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>/100</span>
                </div>
                <div style={{ fontSize: '0.7rem', color: proj.openFindingsCount > 3 ? 'var(--risk-critical)' : 'var(--text-secondary)' }}>
                  {proj.openFindingsCount} Open Issues
                </div>
              </div>

              <div style={{ width: '100%', height: 4, background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)', borderRadius: 2, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${proj.overallScore}%`,
                    height: '100%',
                    background: proj.overallScore > 85 ? 'var(--status-pass)' : proj.overallScore > 70 ? 'var(--risk-medium)' : 'var(--risk-critical)',
                    borderRadius: 2
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Project 6-Metric Deep Dive Bar */}
      <div style={{
        background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {activeProject.name} — Comprehensive Site Audit Telemetry
            </span>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--risk-high)', fontWeight: 600 }}>
            ⚠️ {activeProject.highlightedDeficiency}
          </div>
        </div>

        {/* 6 Key Operational Gauges */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>RA Bill JMR Match</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: activeProject.metrics.raBillIntegrity > 90 ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
              {activeProject.metrics.raBillIntegrity}%
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Steel Scrap Rate</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: activeProject.metrics.steelScrapNorm <= 3.0 ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
              {activeProject.metrics.steelScrapNorm}% <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>(Max 3%)</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>CTC Variance</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: activeProject.metrics.ctcVarianceCr >= 0 ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
              {activeProject.metrics.ctcVarianceCr >= 0 ? `+₹${activeProject.metrics.ctcVarianceCr} Cr` : `-₹${Math.abs(activeProject.metrics.ctcVarianceCr)} Cr`}
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Labor HSE Compliance</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: activeProject.metrics.laborHseCompliance > 85 ? 'var(--status-pass)' : 'var(--risk-medium)' }}>
              {activeProject.metrics.laborHseCompliance}%
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>RERA 70% Escrow</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: activeProject.metrics.reraEscrowHealth >= 70 ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
              {activeProject.metrics.reraEscrowHealth}%
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>QA Cube Test Pass</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: activeProject.metrics.qaCubePassRate >= 95 ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
              {activeProject.metrics.qaCubePassRate}%
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
