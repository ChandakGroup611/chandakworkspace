import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { Building, ShieldAlert, AlertTriangle, CheckCircle2, HardHat, Eye, Wrench, Sparkles, Filter } from 'lucide-react';

interface FloorDefect {
  floorLevel: string;
  floorNumber: number;
  label: string;
  structuralDefects: number;
  mepIssues: number;
  waterproofingFlags: number;
  safetyObservations: number;
  financialExposureINR: number;
  status: 'AUDITED_CLEAN' | 'MINOR_SNAGS' | 'MAJOR_DEFICIENCIES' | 'CRITICAL_HOLD';
  contractor: string;
  milestoneCertified: boolean;
}

export const SiteDigitalTwinFloorHeatmap: React.FC = () => {
  const { projects, selectedProjectId, setSelectedProjectId, setActiveTab } = useAudit();
  const [selectedFloor, setSelectedFloor] = useState<FloorDefect | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<'ALL' | 'STRUCTURAL' | 'MEP' | 'WATERPROOFING' | 'SAFETY'>('ALL');

  const floorData: FloorDefect[] = [
    {
      floorLevel: 'Terrace & OHT',
      floorNumber: 37,
      label: 'Terrace Water-proofing & Solar Plant',
      structuralDefects: 0,
      mepIssues: 2,
      waterproofingFlags: 3,
      safetyObservations: 1,
      financialExposureINR: 340000,
      status: 'MAJOR_DEFICIENCIES',
      contractor: 'AquaShield Technologies',
      milestoneCertified: false
    },
    {
      floorLevel: 'Floors 30 - 36',
      floorNumber: 34,
      label: 'Upper Penthouse & Luxury Duplexes',
      structuralDefects: 0,
      mepIssues: 1,
      waterproofingFlags: 0,
      safetyObservations: 0,
      financialExposureINR: 120000,
      status: 'MINOR_SNAGS',
      contractor: 'Star MEP Solutions',
      milestoneCertified: true
    },
    {
      floorLevel: 'Floors 21 - 29',
      floorNumber: 25,
      label: 'High-Rise Typical Residential (2BHK / 3BHK)',
      structuralDefects: 1,
      mepIssues: 3,
      waterproofingFlags: 2,
      safetyObservations: 0,
      financialExposureINR: 580000,
      status: 'MAJOR_DEFICIENCIES',
      contractor: 'Larsen & Toubro Infra',
      milestoneCertified: false
    },
    {
      floorLevel: 'Floors 11 - 20',
      floorNumber: 15,
      label: 'Mid-Rise Typical Residential Floors',
      structuralDefects: 0,
      mepIssues: 0,
      waterproofingFlags: 0,
      safetyObservations: 0,
      financialExposureINR: 0,
      status: 'AUDITED_CLEAN',
      contractor: 'Larsen & Toubro Infra',
      milestoneCertified: true
    },
    {
      floorLevel: 'Floors 01 - 10',
      floorNumber: 5,
      label: 'Lower Residential Podium Wings',
      structuralDefects: 0,
      mepIssues: 1,
      waterproofingFlags: 0,
      safetyObservations: 1,
      financialExposureINR: 85000,
      status: 'MINOR_SNAGS',
      contractor: 'Shapoorji Civil Works',
      milestoneCertified: true
    },
    {
      floorLevel: 'Podium 1 - 4',
      floorNumber: 0,
      label: 'Multi-Level Car Parking & Clubhouse Deck',
      structuralDefects: 2,
      mepIssues: 4,
      waterproofingFlags: 4,
      safetyObservations: 2,
      financialExposureINR: 1450000,
      status: 'CRITICAL_HOLD',
      contractor: 'Apex MEP Engineers',
      milestoneCertified: false
    },
    {
      floorLevel: 'Basement P1 - P3',
      floorNumber: -2,
      label: 'Deep Basement, Diaphragm Wall & Sump Tanks',
      structuralDefects: 1,
      mepIssues: 2,
      waterproofingFlags: 5,
      safetyObservations: 3,
      financialExposureINR: 2100000,
      status: 'CRITICAL_HOLD',
      contractor: 'Keller Ground Engineering',
      milestoneCertified: false
    }
  ];

  const totalStructural = floorData.reduce((s, f) => s + f.structuralDefects, 0);
  const totalMep = floorData.reduce((s, f) => s + f.mepIssues, 0);
  const totalWaterproofing = floorData.reduce((s, f) => s + f.waterproofingFlags, 0);
  const totalSafety = floorData.reduce((s, f) => s + f.safetyObservations, 0);
  const totalExposureLakhs = floorData.reduce((s, f) => s + f.financialExposureINR, 0) / 100000;

  const activeFloor = selectedFloor || floorData[5]; // Default to Podium

  const getDefectCountForFilter = (floor: FloorDefect) => {
    if (activeCategoryFilter === 'STRUCTURAL') return floor.structuralDefects;
    if (activeCategoryFilter === 'MEP') return floor.mepIssues;
    if (activeCategoryFilter === 'WATERPROOFING') return floor.waterproofingFlags;
    if (activeCategoryFilter === 'SAFETY') return floor.safetyObservations;
    return floor.structuralDefects + floor.mepIssues + floor.waterproofingFlags + floor.safetyObservations;
  };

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
              <HardHat size={12} /> Real Estate Site Digital Twin
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Project: <strong style={{ color: 'var(--accent-gold)' }}>34 Park Estate, Goregaon West</strong>
            </span>
          </div>
          <h3 style={{ fontSize: '1.2rem', margin: 0 }}>
            Tower Vertical Quality & Snagging Defect Heatmap
          </h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Multi-floor structural, MEP, and water-proofing quality telemetry mapped against contractor RA bill hold-backs
          </p>
        </div>

        {/* Category Filters */}
        <div className="graphic-tab-bar" style={{ padding: 2 }}>
          <button
            className={`graphic-tab-btn ${activeCategoryFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter('ALL')}
            style={{ fontSize: '0.725rem', padding: '5px 10px' }}
          >
            All Disciplines
          </button>
          <button
            className={`graphic-tab-btn ${activeCategoryFilter === 'WATERPROOFING' ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter('WATERPROOFING')}
            style={{ fontSize: '0.725rem', padding: '5px 10px' }}
          >
            💧 Waterproofing ({totalWaterproofing})
          </button>
          <button
            className={`graphic-tab-btn ${activeCategoryFilter === 'MEP' ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter('MEP')}
            style={{ fontSize: '0.725rem', padding: '5px 10px' }}
          >
            ⚡ MEP & Fire ({totalMep})
          </button>
          <button
            className={`graphic-tab-btn ${activeCategoryFilter === 'STRUCTURAL' ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter('STRUCTURAL')}
            style={{ fontSize: '0.725rem', padding: '5px 10px' }}
          >
            🏗️ Structural ({totalStructural})
          </button>
          <button
            className={`graphic-tab-btn ${activeCategoryFilter === 'SAFETY' ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter('SAFETY')}
            style={{ fontSize: '0.725rem', padding: '5px 10px' }}
          >
            🦺 HSE Safety ({totalSafety})
          </button>
        </div>
      </div>

      {/* Main Visual Layout: Left Tower Cutaway SVG + Right Interactive Floor Inspector */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(320px, 1.1fr) minmax(360px, 1.3fr)',
        gap: 20,
        alignItems: 'stretch'
      }}>
        {/* Left: Tower Vertical Cutaway Schematic */}
        <div style={{
          background: 'rgba(8, 14, 28, 0.7)',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-subtle)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8
        }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.725rem',
            color: 'var(--text-muted)',
            marginBottom: 4
          }}>
            <span>Elevation: +142.0m to -12.5m</span>
            <span>Click floor slab to inspect</span>
          </div>

          {/* Slabs */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {floorData.map((floor, idx) => {
              const count = getDefectCountForFilter(floor);
              const isSelected = activeFloor.floorLevel === floor.floorLevel;

              let slabBg = 'rgba(16, 185, 129, 0.12)';
              let slabBorder = 'rgba(16, 185, 129, 0.3)';
              let statusColor = '#34D399';

              if (floor.status === 'CRITICAL_HOLD') {
                slabBg = 'rgba(244, 63, 94, 0.2)';
                slabBorder = 'rgba(244, 63, 94, 0.6)';
                statusColor = '#F43F5E';
              } else if (floor.status === 'MAJOR_DEFICIENCIES') {
                slabBg = 'rgba(245, 158, 11, 0.18)';
                slabBorder = 'rgba(245, 158, 11, 0.5)';
                statusColor = '#F59E0B';
              } else if (floor.status === 'MINOR_SNAGS') {
                slabBg = 'rgba(6, 182, 212, 0.14)';
                slabBorder = 'rgba(6, 182, 212, 0.4)';
                statusColor = '#06B6D4';
              }

              return (
                <div
                  key={floor.floorLevel}
                  onClick={() => setSelectedFloor(floor)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: isSelected ? 'linear-gradient(90deg, rgba(212, 175, 55, 0.22), rgba(212, 175, 55, 0.08))' : slabBg,
                    border: isSelected ? '1.5px solid var(--accent-gold)' : `1px solid ${slabBorder}`,
                    cursor: 'pointer',
                    transition: 'all var(--transition-fast)',
                    transform: isSelected ? 'scale(1.01)' : 'none',
                    boxShadow: isSelected ? '0 0 12px rgba(212, 175, 55, 0.25)' : 'none'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: statusColor
                    }} />
                    <div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {floor.floorLevel}
                      </div>
                      <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>
                        {floor.label}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {count > 0 ? (
                      <span style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 12,
                        background: statusColor,
                        color: '#080D1A'
                      }}>
                        {count} Flags
                      </span>
                    ) : (
                      <span style={{
                        fontSize: '0.7rem',
                        color: 'var(--status-pass)',
                        fontWeight: 600
                      }}>
                        ✓ Clean
                      </span>
                    )}

                    {floor.financialExposureINR > 0 && (
                      <span style={{
                        fontSize: '0.725rem',
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--accent-gold)',
                        fontWeight: 700
                      }}>
                        ₹{(floor.financialExposureINR / 100000).toFixed(1)} L
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Summary Bar */}
          <div style={{
            marginTop: 'auto',
            paddingTop: 10,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.725rem'
          }}>
            <span style={{ color: 'var(--text-muted)' }}>Tower Quality Exposure:</span>
            <strong style={{ color: 'var(--risk-critical)', fontFamily: 'var(--font-mono)' }}>
              ₹{totalExposureLakhs.toFixed(2)} Lakhs
            </strong>
          </div>
        </div>

        {/* Right: Detailed Floor Inspector */}
        <div style={{
          background: 'rgba(15, 23, 42, 0.85)',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-medium)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between'
        }}>
          <div>
            {/* Top Inspector Title */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <span className="badge badge-gold" style={{ fontSize: '0.675rem' }}>
                  Floorplate Telemetry & Snags
                </span>
                <h4 style={{ fontSize: '1.25rem', margin: '4px 0 0', color: 'var(--text-primary)' }}>
                  {activeFloor.floorLevel}
                </h4>
                <p style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                  {activeFloor.label} • Primary Contractor: <strong style={{ color: 'var(--accent-gold)' }}>{activeFloor.contractor}</strong>
                </p>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span style={{
                  display: 'inline-block',
                  padding: '4px 10px',
                  borderRadius: 4,
                  fontSize: '0.725rem',
                  fontWeight: 700,
                  background: activeFloor.status === 'CRITICAL_HOLD' ? 'rgba(244, 63, 94, 0.2)' : 'rgba(245, 158, 11, 0.2)',
                  color: activeFloor.status === 'CRITICAL_HOLD' ? '#FB7185' : '#FBBF24',
                  border: `1px solid ${activeFloor.status === 'CRITICAL_HOLD' ? '#F43F5E' : '#F59E0B'}`
                }}>
                  {activeFloor.status.replace(/_/g, ' ')}
                </span>
              </div>
            </div>

            {/* 4 Metric Cards */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: 12,
              marginBottom: 16
            }}>
              <div style={{
                background: 'rgba(255, 255, 255, 0.03)',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)'
              }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>💧 Waterproofing Snags</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: activeFloor.waterproofingFlags > 0 ? '#FB7185' : 'var(--status-pass)', marginTop: 2 }}>
                  {activeFloor.waterproofingFlags} Deficiencies
                </div>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Sub-slab ponding test failed
                </div>
              </div>

              <div style={{
                background: 'rgba(255, 255, 255, 0.03)',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)'
              }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>⚡ MEP & Fire Routing</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: activeFloor.mepIssues > 0 ? '#FBBF24' : 'var(--status-pass)', marginTop: 2 }}>
                  {activeFloor.mepIssues} Discrepancies
                </div>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Conduit clash with HVAC duct
                </div>
              </div>

              <div style={{
                background: 'rgba(255, 255, 255, 0.03)',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)'
              }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>🏗️ Rebar / Concrete NDT</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: activeFloor.structuralDefects > 0 ? '#F43F5E' : 'var(--status-pass)', marginTop: 2 }}>
                  {activeFloor.structuralDefects > 0 ? `${activeFloor.structuralDefects} Honeycombing` : 'Pass (Rebound Hammer)'}
                </div>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  M40 core compressive strength verified
                </div>
              </div>

              <div style={{
                background: 'rgba(255, 255, 255, 0.03)',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)'
              }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>💰 Withheld RA Bill Amount</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--accent-gold)', marginTop: 2 }}>
                  ₹{(activeFloor.financialExposureINR / 100000).toFixed(2)} Lakhs
                </div>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Debit note issued against retention
                </div>
              </div>
            </div>

            {/* Audit Finding & Remedy Note */}
            <div style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(212, 175, 55, 0.06)',
              border: '1px solid rgba(212, 175, 55, 0.3)',
              fontSize: '0.775rem',
              lineHeight: 1.5,
              color: 'var(--text-primary)'
            }}>
              <strong style={{ color: 'var(--accent-gold)' }}>Senior Auditor Observation:</strong>{' '}
              {activeFloor.waterproofingFlags > 0
                ? `Polymer membrane lap joints on ${activeFloor.floorLevel} failed 72-hr hydrostatic standing water pressure test. Concrete slurry remedial grouting mandated before Form 1 Architect sign-off.`
                : `Floor inspected and verified against structural BBS drawing rev 4.2. Workmanship meets Chandak Group Quality Matrix standards.`}
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button
              className="btn btn-primary"
              style={{ flex: 1, fontSize: '0.8rem' }}
              onClick={() => setActiveTab('REAL_ESTATE_HUB')}
            >
              <Wrench size={14} />
              <span>Raise Site Debit Note</span>
            </button>
            <button
              className="btn btn-secondary"
              style={{ fontSize: '0.8rem' }}
              onClick={() => setActiveTab('FINDINGS_MANAGER')}
            >
              <Eye size={14} />
              <span>View Evidence Vault Photos</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
