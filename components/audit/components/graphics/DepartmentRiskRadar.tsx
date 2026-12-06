import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ShieldCheck, Info, ExternalLink } from 'lucide-react';

interface RadarAxis {
  label: string;
  departmentId: string;
  inherentScore: number; // 0 to 100
  residualScore: number; // 0 to 100
  controlsCount: number;
  openFindings: number;
}

export const DepartmentRiskRadar: React.FC = () => {
  const { setActiveTab, setSelectedDepartmentId, departments, controls, findings } = useAudit();
  const [hoveredAxisIndex, setHoveredAxisIndex] = useState<number | null>(null);

  const axes: RadarAxis[] = departments.slice(0, 6).map(d => {
    const deptControls = controls.filter(c => c.departmentId === d.id);
    const deptFindings = findings.filter(f => f.departmentId === d.id);
    const inherent = d.inherentRisk === 'CRITICAL' ? 95 : d.inherentRisk === 'HIGH' ? 80 : d.inherentRisk === 'MEDIUM' ? 60 : 40;
    const residual = d.residualRisk === 'CRITICAL' ? 85 : d.residualRisk === 'HIGH' ? 65 : d.residualRisk === 'MEDIUM' ? 45 : 25;
    return {
      label: d.name,
      departmentId: d.id,
      inherentScore: inherent,
      residualScore: residual,
      controlsCount: deptControls.length,
      openFindings: deptFindings.length
    };
  });

  const size = 320;
  const center = size / 2;
  const radius = 110;
  const numAxes = axes.length;

  if (numAxes === 0) {
    return (
      <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', minHeight: 260, gap: 10 }}>
        <h3 style={{ fontSize: '1.05rem', margin: 0 }}>Departmental Risk Spider Radar</h3>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
          No departments available in current audit scope.
        </p>
      </div>
    );
  }

  // Compute coordinate on radar
  const getCoordinates = (value: number, index: number) => {
    const angle = (Math.PI * 2 / numAxes) * index - Math.PI / 2;
    const r = (value / 100) * radius;
    const x = center + r * Math.cos(angle);
    const y = center + r * Math.sin(angle);
    return { x, y, angle };
  };

  // Inherent polygon points
  const inherentPoints = axes.map((a, i) => {
    const { x, y } = getCoordinates(a.inherentScore, i);
    return `${x},${y}`;
  }).join(' ');

  // Residual polygon points
  const residualPoints = axes.map((a, i) => {
    const { x, y } = getCoordinates(a.residualScore, i);
    return `${x},${y}`;
  }).join(' ');

  const hoveredAxis = hoveredAxisIndex !== null ? axes[hoveredAxisIndex] : null;

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              Risk Topology
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Inherent vs Residual Control Effectiveness
            </span>
          </div>
          <h3 style={{ fontSize: '1.15rem', margin: 0 }}>Departmental Risk Spider Radar</h3>
        </div>

        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setActiveTab('AUDIT_UNIVERSE')}
          style={{ fontSize: '0.75rem' }}
        >
          <span>Audit Universe</span>
          <ExternalLink size={12} />
        </button>
      </div>

      {/* SVG Spider Radar */}
      <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', margin: 'auto 0' }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <defs>
            <radialGradient id="radarRadialGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="color-mix(in srgb, var(--accent-teal) 20%, transparent)" />
              <stop offset="100%" stopColor="transparent" />
            </radialGradient>
          </defs>

          {/* Web concentric circles */}
          {[25, 50, 75, 100].map(level => {
            const r = (level / 100) * radius;
            return (
              <polygon
                key={level}
                points={axes.map((_, i) => {
                  const angle = (Math.PI * 2 / numAxes) * i - Math.PI / 2;
                  return `${center + r * Math.cos(angle)},${center + r * Math.sin(angle)}`;
                }).join(' ')}
                fill="none"
                stroke="var(--chart-grid-stroke)"
                strokeWidth="1"
              />
            );
          })}

          {/* Axis Spoke Lines */}
          {axes.map((axis, i) => {
            const { x, y } = getCoordinates(100, i);
            const isHovered = hoveredAxisIndex === i;
            return (
              <g key={axis.departmentId}>
                <line
                  x1={center}
                  y1={center}
                  x2={x}
                  y2={y}
                  stroke={isHovered ? 'var(--accent-cyan)' : 'var(--chart-grid-stroke)'}
                  strokeWidth={isHovered ? 2 : 1}
                />
              </g>
            );
          })}

          {/* Inherent Risk Polygon (Red Outer) */}
          <polygon
            points={inherentPoints}
            fill="color-mix(in srgb, var(--risk-critical) 15%, transparent)"
            stroke="var(--risk-critical)"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Residual Risk Polygon (Teal Inner) */}
          <polygon
            points={residualPoints}
            fill="color-mix(in srgb, var(--accent-teal) 35%, transparent)"
            stroke="var(--accent-teal)"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Data Points and Interactivity */}
          {axes.map((axis, i) => {
            const inCoord = getCoordinates(axis.inherentScore, i);
            const resCoord = getCoordinates(axis.residualScore, i);
            const labelCoord = getCoordinates(124, i);
            const isHovered = hoveredAxisIndex === i;

            return (
              <g
                key={axis.departmentId}
                onMouseEnter={() => setHoveredAxisIndex(i)}
                onMouseLeave={() => setHoveredAxisIndex(null)}
                style={{ cursor: 'pointer' }}
              >
                {/* Inherent Vertex */}
                <circle
                  cx={inCoord.x}
                  cy={inCoord.y}
                  r={isHovered ? 6 : 4}
                  fill="var(--risk-critical)"
                  stroke="var(--bg-surface)"
                  strokeWidth="2"
                />

                {/* Residual Vertex */}
                <circle
                  cx={resCoord.x}
                  cy={resCoord.y}
                  r={isHovered ? 6 : 4}
                  fill="var(--accent-teal)"
                  stroke="var(--bg-surface)"
                  strokeWidth="2"
                />

                {/* Axis Label */}
                <text
                  x={labelCoord.x}
                  y={labelCoord.y}
                  fill={isHovered ? 'var(--accent-gold)' : 'var(--text-secondary)'}
                  fontSize="8.5"
                  fontWeight={isHovered ? '700' : '500'}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {axis.label.split(' ')[0]}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Hover Tooltip Overlay */}
        {hoveredAxis && (
          <div
            className="chart-tooltip"
            style={{
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              pointerEvents: 'none',
              minWidth: 180
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
              {hoveredAxis.label}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: '0.725rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--risk-critical)' }}>
                <span>Inherent Risk:</span>
                <strong>{hoveredAxis.inherentScore}/100</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent-teal)' }}>
                <span>Residual Risk:</span>
                <strong>{hoveredAxis.residualScore}/100</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent-gold)', marginTop: 2, paddingTop: 2, borderTop: '1px dashed var(--border-subtle)' }}>
                <span>Control Mitigation:</span>
                <strong>-{hoveredAxis.inherentScore - hoveredAxis.residualScore} pts</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
                <span>Key Controls:</span>
                <span>{hoveredAxis.controlsCount} items</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Legend */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 'auto',
        paddingTop: 10,
        borderTop: '1px solid var(--border-subtle)',
        fontSize: '0.725rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: 'color-mix(in srgb, var(--risk-critical) 40%, transparent)', border: '1px solid var(--risk-critical)' }} />
          <span style={{ color: 'var(--risk-critical)' }}>Inherent Risk (Pre-Controls)</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: 'color-mix(in srgb, var(--accent-teal) 60%, transparent)', border: '1px solid var(--accent-teal)' }} />
          <span style={{ color: 'var(--accent-teal)' }}>Residual Risk (Post-Controls)</span>
        </div>
      </div>
    </div>
  );
};
