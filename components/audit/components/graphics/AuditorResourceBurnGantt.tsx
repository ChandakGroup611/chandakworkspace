import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { Calendar, UserCheck, Clock, CheckCircle2, AlertCircle, ArrowUpRight, BarChart2 } from 'lucide-react';

interface EngagementSchedule {
  id: string;
  code: string;
  title: string;
  leadAuditor: string;
  plannedMandays: number;
  consumedMandays: number;
  startMonth: number; // 0 for Jan, 11 for Dec
  durationMonths: number;
  status: 'COMPLETED' | 'IN_FIELDWORK' | 'IN_REVIEW' | 'NOT_STARTED';
  risk: 'CRITICAL' | 'HIGH' | 'MEDIUM';
}

export const AuditorResourceBurnGantt: React.FC = () => {
  const { setActiveTab, engagements } = useAudit();
  const [selectedEng, setSelectedEng] = useState<EngagementSchedule | null>(null);

  const months = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];

  const schedules: EngagementSchedule[] = engagements.map((eng, idx) => ({
    id: eng.id,
    code: eng.engagementCode || `ENG-${eng.id}`,
    title: eng.title,
    leadAuditor: eng.leadAuditor,
    plannedMandays: 30,
    consumedMandays: Math.round((30 * (eng.stageProgressPercent || 0)) / 100),
    startMonth: (idx * 2) % 12,
    durationMonths: 2,
    status: eng.currentStage === 'CLOSED' ? 'COMPLETED' : eng.currentStage === 'FIELDWORK' ? 'IN_FIELDWORK' : 'NOT_STARTED',
    risk: eng.overallRiskRating === 'CRITICAL' ? 'CRITICAL' : eng.overallRiskRating === 'HIGH' ? 'HIGH' : 'MEDIUM'
  }));

  const totalPlannedMandays = schedules.reduce((s, e) => s + e.plannedMandays, 0);
  const totalConsumedMandays = schedules.reduce((s, e) => s + e.consumedMandays, 0);
  const burnRatePct = totalPlannedMandays > 0 ? Math.round((totalConsumedMandays / totalPlannedMandays) * 100) : 0;

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: 12,
        borderBottom: '1px solid var(--border-subtle)',
        paddingBottom: 14
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Calendar size={11} /> RBAP Mandays & Engagement Velocity
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              FY 2026-27 Audit Resource Allocation & Burndown
            </span>
          </div>
          <h3 style={{ fontSize: '1.2rem', margin: 0 }}>
            Audit Engagement Roadmap & Capacity Gantt
          </h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Resource velocity tracking across {schedules.length} internal audit missions: <strong style={{ color: 'var(--accent-gold)' }}>{totalConsumedMandays}</strong> of {totalPlannedMandays} mandays utilized ({burnRatePct}%)
          </p>
        </div>

        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setActiveTab('ENGAGEMENTS')}
          style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6 }}
        >
          <span>Engagements Center</span>
          <ArrowUpRight size={13} />
        </button>
      </div>

      {/* Interactive Visual Gantt Grid */}
      <div style={{
        background: 'color-mix(in srgb, var(--bg-app) 75%, transparent)',
        borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border-subtle)',
        padding: '16px',
        overflowX: 'auto'
      }}>
        {/* Month Header Columns */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '260px repeat(12, 1fr)',
          gap: 6,
          borderBottom: '1px solid var(--border-subtle)',
          paddingBottom: 8,
          marginBottom: 10,
          fontSize: '0.7rem',
          fontWeight: 700,
          color: 'var(--text-muted)'
        }}>
          <div>ENGAGEMENT / AUDITOR</div>
          {months.map((m, idx) => (
            <div key={m} style={{ textAlign: 'center', color: idx === 5 ? 'var(--accent-gold)' : 'inherit' }}>
              {m} {idx === 5 && '●'}
            </div>
          ))}
        </div>

        {/* Schedule Rows */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {schedules.map(eng => {
            const isSelected = selectedEng?.id === eng.id;
            let barColor = 'linear-gradient(90deg, var(--status-pass), #059669)';
            if (eng.status === 'IN_FIELDWORK') barColor = 'linear-gradient(90deg, var(--risk-medium), #D97706)';
            if (eng.status === 'IN_REVIEW') barColor = 'linear-gradient(90deg, var(--risk-low), #0891B2)';
            if (eng.status === 'NOT_STARTED') barColor = 'linear-gradient(90deg, color-mix(in srgb, var(--text-primary) 10%, transparent), color-mix(in srgb, var(--text-primary) 5%, transparent))';

            return (
              <div
                key={eng.id}
                onClick={() => setSelectedEng(eng)}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '260px repeat(12, 1fr)',
                  gap: 6,
                  alignItems: 'center',
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-sm)',
                  background: isSelected ? 'color-mix(in srgb, var(--accent-gold) 12%, transparent)' : 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                  border: isSelected ? '1px solid var(--accent-gold)' : '1px solid transparent',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
              >
                {/* Left Title & Lead */}
                <div>
                  <div style={{ fontSize: '0.775rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {eng.title}
                  </div>
                  <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>
                    👤 {eng.leadAuditor} • {eng.consumedMandays}/{eng.plannedMandays} Mandays
                  </div>
                </div>

                {/* 12-Month Gantt Bar Span */}
                <div style={{
                  gridColumn: `${eng.startMonth + 2} / span ${eng.durationMonths}`,
                  height: 22,
                  borderRadius: 4,
                  background: barColor,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.65rem',
                  fontWeight: 700,
                  color: eng.status === 'NOT_STARTED' ? 'var(--text-muted)' : 'var(--brand-navy-dark)',
                  padding: '0 6px',
                  boxShadow: eng.status === 'IN_FIELDWORK' ? '0 0 8px color-mix(in srgb, var(--risk-medium) 40%, transparent)' : 'none'
                }}>
                  {eng.status.replace(/_/g, ' ')}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Engagement Snapshot */}
      {selectedEng && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '10px 14px',
          borderRadius: 'var(--radius-sm)',
          background: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
          border: '1px solid var(--accent-gold)',
          fontSize: '0.775rem'
        }}>
          <div>
            <strong style={{ color: 'var(--text-primary)' }}>{selectedEng.title}</strong> — Lead Auditor:{' '}
            <span style={{ color: 'var(--accent-gold)' }}>{selectedEng.leadAuditor}</span> ({selectedEng.consumedMandays} of {selectedEng.plannedMandays} Mandays utilized)
          </div>

          <button
            className="btn btn-primary btn-sm"
            onClick={() => setActiveTab('ENGAGEMENTS')}
            style={{ fontSize: '0.725rem' }}
          >
            Open Working Papers
          </button>
        </div>
      )}
    </div>
  );
};
