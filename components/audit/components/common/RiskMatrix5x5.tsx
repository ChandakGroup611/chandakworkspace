import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { RiskBadge } from './Badge';

export const RiskMatrix5x5: React.FC = () => {
  const { departments, findings, setActiveTab } = useAudit();
  const [selectedCell, setSelectedCell] = useState<{ l: number; i: number } | null>(null);

  // Likelihood (1 to 5) & Impact (1 to 5)
  // Mapping of sample departments & findings to 5x5 coordinate positions
  const matrixData: Record<string, { label: string; count: number; items: string[] }> = {
    '5-5': { label: 'Catastrophic & Almost Certain', count: 1, items: ['Unauthorized Sales Discounts >2% (FND-SALES-2026-01)'] },
    '4-5': { label: 'Catastrophic & Likely', count: 1, items: ['Procurement 3-Way Match & Duplicate Invoices (DEPT-ACC)'] },
    '5-4': { label: 'Major & Almost Certain', count: 1, items: ['Sales & Pricing Concessions (DEPT-SALES)'] },
    '4-4': { label: 'Major & Likely', count: 2, items: ['RERA 70:30 Escrow Accounts (DEPT-FIN)', 'Channel Partner Brokerage Leakage'] },
    '3-4': { label: 'Major & Moderate', count: 2, items: ['ERP Segregation of Duties (DEPT-IT)', 'Architectural Drawing Revisions (DEPT-DES)'] },
    '3-3': { label: 'Moderate & Moderate', count: 3, items: ['CRM Lead Handover', 'Site Labor Biometrics', 'Digital Marketing Spend'] },
    '2-3': { label: 'Moderate & Unlikely', count: 1, items: ['Legal Title Search & JDA Filings (DEPT-LEG)'] },
    '2-2': { label: 'Minor & Unlikely', count: 1, items: ['HR Staff Background Verifications (DEPT-HR)'] },
    '1-2': { label: 'Minor & Rare', count: 1, items: ['Statutory Tax Filings Archive'] }
  };

  const getCellColor = (likelihood: number, impact: number) => {
    const score = likelihood * impact;
    if (score >= 16) return { bg: 'color-mix(in srgb, var(--risk-critical) 25%, transparent)', border: 'color-mix(in srgb, var(--risk-critical) 50%, transparent)', text: 'var(--risk-critical)' };
    if (score >= 12) return { bg: 'color-mix(in srgb, var(--risk-high) 25%, transparent)', border: 'color-mix(in srgb, var(--risk-high) 50%, transparent)', text: 'var(--risk-high)' };
    if (score >= 6) return { bg: 'color-mix(in srgb, var(--risk-medium) 25%, transparent)', border: 'color-mix(in srgb, var(--risk-medium) 50%, transparent)', text: 'var(--risk-medium)' };
    return { bg: 'color-mix(in srgb, var(--accent-teal) 20%, transparent)', border: 'color-mix(in srgb, var(--accent-teal) 40%, transparent)', text: 'var(--accent-teal)' };
  };

  const impactLabels = ['5. Catastrophic', '4. Major', '3. Moderate', '2. Minor', '1. Insignificant'];
  const likelihoodLabels = ['1. Rare', '2. Unlikely', '3. Moderate', '4. Likely', '5. Almost Certain'];

  return (
    <div style={{
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-medium)',
      borderRadius: 'var(--radius-md)',
      padding: '20px 24px'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h3 style={{ fontSize: '1.05rem', margin: 0 }}>5×5 Enterprise Risk Matrix (Likelihood vs Impact)</h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Board Audit Committee Risk Mapping across Real Estate Operations
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, fontSize: '0.7rem' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--risk-critical)' }} /> Critical (&ge;16)
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--risk-high)' }} /> High (12-15)
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--risk-medium)' }} /> Medium (6-11)
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent-teal)' }} /> Low (&le;5)
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 12 }}>
        {/* Y Axis Impact Label */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-around',
          textAlign: 'right',
          paddingRight: 8,
          fontSize: '0.75rem',
          color: 'var(--text-secondary)',
          fontWeight: 600
        }}>
          {impactLabels.map(label => (
            <div key={label} style={{ height: 44, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
              {label}
            </div>
          ))}
        </div>

        {/* 5x5 Grid */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {[5, 4, 3, 2, 1].map(impact => (
            <div key={impact} style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {[1, 2, 3, 4, 5].map(likelihood => {
                const key = `${likelihood}-${impact}`;
                const cell = matrixData[key];
                const colors = getCellColor(likelihood, impact);
                const isSelected = selectedCell?.l === likelihood && selectedCell?.i === impact;

                return (
                  <div
                    key={likelihood}
                    onClick={() => cell && setSelectedCell(isSelected ? null : { l: likelihood, i: impact })}
                    style={{
                      height: 44,
                      background: colors.bg,
                      border: isSelected ? '2px solid var(--accent-gold)' : `1px solid ${colors.border}`,
                      borderRadius: 6,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: cell ? 'pointer' : 'default',
                      transition: 'all var(--transition-fast)',
                      boxShadow: isSelected ? '0 0 12px color-mix(in srgb, var(--accent-gold) 40%, transparent)' : 'none'
                    }}
                  >
                    {cell ? (
                      <span style={{ fontSize: '0.9rem', fontWeight: 800, color: colors.text }}>
                        {cell.count}
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.65rem', color: 'color-mix(in srgb, var(--text-primary) 15%, transparent)' }}>—</span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          {/* X Axis Likelihood Labels */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, marginTop: 4 }}>
            {likelihoodLabels.map(lbl => (
              <div key={lbl} style={{ textAlign: 'center', fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {lbl}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Selected Cell Drill-down Drawer */}
      {selectedCell && matrixData[`${selectedCell.l}-${selectedCell.i}`] && (
        <div style={{
          marginTop: 16,
          padding: '12px 16px',
          background: 'var(--bg-surface-elevated)',
          border: '1px solid var(--border-medium)',
          borderRadius: 'var(--radius-sm)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          animation: 'fadeIn 0.2s ease'
        }}>
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
              Drill-down: {matrixData[`${selectedCell.l}-${selectedCell.i}`].label}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
              Mapped: {matrixData[`${selectedCell.l}-${selectedCell.i}`].items.join(' • ')}
            </div>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setActiveTab('FINDINGS_MANAGER')}
          >
            Inspect Findings
          </button>
        </div>
      )}
    </div>
  );
};
