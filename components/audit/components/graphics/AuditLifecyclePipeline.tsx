import React from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  Globe2,
  CalendarCheck,
  FileCheck2,
  AlertOctagon,
  ListTodo,
  FileText,
  ChevronRight,
  Sparkles,
  ArrowRight
} from 'lucide-react';

export const AuditLifecyclePipeline: React.FC = () => {
  const {
    departments,
    projects,
    engagements,
    controls,
    findings,
    correctiveActions,
    setActiveTab
  } = useAudit();

  const completedEngagements = engagements.filter(
    e => e.currentStage === 'FINAL_REPORT_ISSUED' || e.currentStage === 'CLOSED'
  ).length;

  const activeEngagements = engagements.filter(
    e => !['PROPOSED', 'FINAL_REPORT_ISSUED', 'CLOSED'].includes(e.currentStage)
  ).length;

  const criticalFindings = findings.filter(f => f.riskRating === 'CRITICAL' || f.riskRating === 'HIGH').length;
  const overdueActions = correctiveActions.filter(a => a.status === 'OVERDUE').length;

  const totalExposureLakhs = (findings.reduce((s, f) => s + (f.financialExposureINR || 0), 0) / 100000).toFixed(2);
  const capaOnTrackPct = correctiveActions.length > 0 
    ? Math.round((correctiveActions.filter(a => a.status === 'CLOSED' || a.status === 'IN_PROGRESS').length / correctiveActions.length) * 100)
    : 100;

  const pipelineStages = [
    {
      id: 'UNIVERSE',
      title: '1. Universe Scoping',
      subtitle: `${departments.length} Depts • ${projects.length} Sites`,
      icon: <Globe2 size={16} />,
      count: departments.length + projects.length,
      unit: 'Auditable Units',
      status: `${departments.length + projects.length} Mapped`,
      color: 'var(--accent-teal)',
      tab: 'AUDIT_UNIVERSE' as const
    },
    {
      id: 'RBAP',
      title: '2. RBAP Scheduled',
      subtitle: 'Board Approved Scope',
      icon: <CalendarCheck size={16} />,
      count: engagements.length,
      unit: 'Engagements',
      status: `${engagements.length} Approved`,
      color: 'var(--accent-gold)',
      tab: 'AUDIT_PLAN' as const
    },
    {
      id: 'FIELDWORK',
      title: '3. Fieldwork & RACM',
      subtitle: 'Sample Testing Active',
      icon: <FileCheck2 size={16} />,
      count: activeEngagements,
      unit: 'In Progress',
      status: `${controls.length} Controls Tested`,
      color: 'var(--accent-cyan)',
      tab: 'TESTING_WORKSPACE' as const
    },
    {
      id: 'FINDINGS',
      title: '4. Findings & Issues',
      subtitle: `${criticalFindings} Critical/High`,
      icon: <AlertOctagon size={16} />,
      count: findings.length,
      unit: 'Observations',
      status: `₹${totalExposureLakhs} L Exposure`,
      color: 'var(--risk-critical)',
      tab: 'FINDINGS_MANAGER' as const
    },
    {
      id: 'CAPA',
      title: '5. Remediation (CAPA)',
      subtitle: `${overdueActions} Overdue Escalated`,
      icon: <ListTodo size={16} />,
      count: correctiveActions.length,
      unit: 'Action Plans',
      status: `${capaOnTrackPct}% On-Track`,
      color: 'var(--risk-medium)',
      tab: 'CORRECTIVE_ACTIONS' as const
    },
    {
      id: 'FINAL',
      title: '6. Committee Finalized',
      subtitle: 'Board Presentation Ready',
      icon: <FileText size={16} />,
      count: completedEngagements,
      unit: 'Reports Signed',
      status: `${completedEngagements} Sealed`,
      color: 'var(--status-pass)',
      tab: 'REPORT_STUDIO' as const
    }
  ];

  return (
    <div className="cal-glass-card" style={{ marginBottom: 24 }}>
      {/* Title Bar */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
        flexWrap: 'wrap',
        gap: 12
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Sparkles size={11} /> IIA IPPF Standards
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              End-to-End Governance Cadence
            </span>
          </div>
          <h3 style={{ fontSize: '1.15rem', margin: '4px 0 0 0' }}>
            Internal Audit Lifecycle Pipeline & Velocity Flow
          </h3>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Avg Fieldwork Cycle</div>
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>22 Days</div>
          </div>
          <div style={{ width: 1, height: 28, background: 'var(--border-subtle)' }} />
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Remediation Velocity</div>
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--status-pass)' }}>84.2%</div>
          </div>
        </div>
      </div>

      {/* Graphic Pipeline Chevron Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
        gap: 10,
        position: 'relative'
      }}>
        {pipelineStages.map((stage, idx) => {
          return (
            <div
              key={stage.id}
              onClick={() => setActiveTab(stage.tab)}
              style={{
                position: 'relative',
                background: 'linear-gradient(135deg, color-mix(in srgb, var(--text-primary) 4%, transparent) 0%, color-mix(in srgb, var(--text-primary) 1%, transparent) 100%)',
                border: '1px solid color-mix(in srgb, var(--text-primary) 8%, transparent)',
                borderTop: `3px solid ${stage.color}`,
                borderRadius: 'var(--radius-sm)',
                padding: '12px 14px',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
              onMouseEnter={e => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.borderColor = stage.color;
                e.currentTarget.style.background = 'color-mix(in srgb, var(--text-primary) 6%, transparent)';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--text-primary) 8%, transparent)';
                e.currentTarget.style.borderTop = `3px solid ${stage.color}`;
                e.currentTarget.style.background = 'linear-gradient(135deg, color-mix(in srgb, var(--text-primary) 4%, transparent) 0%, color-mix(in srgb, var(--text-primary) 1%, transparent) 100%)';
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ color: stage.color, display: 'flex' }}>
                    {stage.icon}
                  </span>
                  <span style={{
                    fontSize: '0.625rem',
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: 'color-mix(in srgb, var(--text-primary) 6%, transparent)',
                    color: 'var(--text-secondary)'
                  }}>
                    Step 0{idx + 1}
                  </span>
                </div>

                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {stage.title}
                </div>
                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  {stage.subtitle}
                </div>
              </div>

              <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid color-mix(in srgb, var(--text-primary) 5%, transparent)' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontSize: '1.4rem', fontWeight: 800, fontFamily: 'var(--font-heading)', color: stage.color }}>
                    {stage.count}
                  </span>
                  <span style={{ fontSize: '0.675rem', color: 'var(--text-secondary)' }}>
                    {stage.unit}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                  <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                    {stage.status}
                  </span>
                  <ChevronRight size={12} color="var(--text-muted)" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
