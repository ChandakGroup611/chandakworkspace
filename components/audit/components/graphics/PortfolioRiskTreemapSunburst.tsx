import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { Layers, ZoomIn, ArrowUpRight, Sparkles, Filter, ShieldAlert, Coins } from 'lucide-react';

interface TreemapItem {
  id: string;
  name: string;
  category: string;
  valueLakhs: number;
  riskLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  department: string;
  project: string;
  controlsDeficient: number;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const PortfolioRiskTreemapSunburst: React.FC = () => {
  const { setActiveTab, setSelectedProjectId, projects, findings } = useAudit();
  const [activeItem, setActiveItem] = useState<TreemapItem | null>(null);
  const [filterMode, setFilterMode] = useState<'ALL' | 'CRITICAL_HIGH' | 'CIVIL_MEP' | 'COMMERCIAL'>('ALL');
  const [viewStyle, setViewStyle] = useState<'TREEMAP' | 'SUNBURST'>('TREEMAP');

  // Dynamic Treemap Data Partitioning from Findings
  const rawItems: Omit<TreemapItem, 'x' | 'y' | 'width' | 'height'>[] = findings.map(f => ({
    id: f.id,
    name: f.title,
    category: f.criteria || 'Internal Financial Control',
    valueLakhs: (f.financialExposureINR || 0) / 100000,
    riskLevel: f.riskRating,
    department: f.departmentId,
    project: f.projectId || 'Corporate',
    controlsDeficient: 1,
    color: f.riskRating === 'CRITICAL' ? 'var(--risk-critical)' : f.riskRating === 'HIGH' ? 'var(--risk-high)' : f.riskRating === 'MEDIUM' ? 'var(--risk-medium)' : 'var(--status-pass)'
  }));

  const filteredItems = rawItems.filter(item => {
    if (filterMode === 'CRITICAL_HIGH') return item.riskLevel === 'CRITICAL' || item.riskLevel === 'HIGH';
    if (filterMode === 'CIVIL_MEP') return item.department === 'Civil Contracts' || item.department === 'Engineering & QA';
    if (filterMode === 'COMMERCIAL') return item.department === 'Sales & CRM' || item.department === 'Finance & Accounts';
    return true;
  });

  const totalFilteredValue = filteredItems.reduce((acc, it) => acc + it.valueLakhs, 0);

  // Layout computed coordinates for SVG Treemap (Squarified simulation)
  const svgWidth = 840;
  const svgHeight = 360;

  let currentX = 0;
  let currentY = 0;

  const positionedItems: TreemapItem[] = filteredItems.map((item, idx) => {
    const fraction = item.valueLakhs / totalFilteredValue;
    let w = 0;
    let h = 0;
    let x = 0;
    let y = 0;

    if (idx === 0) {
      w = svgWidth * 0.42;
      h = svgHeight;
      x = 0;
      y = 0;
      currentX = w;
    } else if (idx === 1) {
      w = svgWidth * 0.32;
      h = svgHeight * 0.58;
      x = currentX;
      y = 0;
      currentY = h;
    } else if (idx === 2) {
      w = svgWidth * 0.32;
      h = svgHeight * 0.42;
      x = currentX;
      y = currentY;
    } else if (idx === 3) {
      w = svgWidth * 0.26;
      h = svgHeight * 0.5;
      x = currentX + svgWidth * 0.32;
      y = 0;
    } else if (idx === 4) {
      w = svgWidth * 0.26;
      h = svgHeight * 0.25;
      x = currentX + svgWidth * 0.32;
      y = svgHeight * 0.5;
    } else {
      const remainingCount = Math.max(1, filteredItems.length - 5);
      const subIdx = idx - 5;
      w = (svgWidth * 0.26) / remainingCount;
      h = svgHeight * 0.25;
      x = currentX + svgWidth * 0.32 + subIdx * w;
      y = svgHeight * 0.75;
    }

    return {
      ...item,
      x: Math.max(0, x),
      y: Math.max(0, y),
      width: Math.max(40, w),
      height: Math.max(30, h)
    };
  });

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header & Controls */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 12,
        borderBottom: '1px solid var(--border-subtle)',
        paddingBottom: 12
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Layers size={11} /> Portfolio Exposure Topology
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Total Portfolio Leakage: <strong style={{ color: 'var(--accent-gold)' }}>₹{totalFilteredValue.toFixed(2)} Lakhs</strong>
            </span>
          </div>
          <h3 style={{ fontSize: '1.2rem', margin: 0 }}>
            Hierarchical Audit Risk & Exposure Treemap
          </h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Interactive proportional mapping of audit risk weight across business processes and construction packages
          </p>
        </div>

        {/* View Switcher & Filters */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="graphic-tab-bar" style={{ padding: 2 }}>
            <button
              className={`graphic-tab-btn ${filterMode === 'ALL' ? 'active' : ''}`}
              onClick={() => setFilterMode('ALL')}
              style={{ fontSize: '0.725rem', padding: '5px 10px' }}
            >
              All Items ({rawItems.length})
            </button>
            <button
              className={`graphic-tab-btn ${filterMode === 'CRITICAL_HIGH' ? 'active' : ''}`}
              onClick={() => setFilterMode('CRITICAL_HIGH')}
              style={{ fontSize: '0.725rem', padding: '5px 10px' }}
            >
              Critical & High Only
            </button>
            <button
              className={`graphic-tab-btn ${filterMode === 'CIVIL_MEP' ? 'active' : ''}`}
              onClick={() => setFilterMode('CIVIL_MEP')}
              style={{ fontSize: '0.725rem', padding: '5px 10px' }}
            >
              Civil & QA Sites
            </button>
            <button
              className={`graphic-tab-btn ${filterMode === 'COMMERCIAL' ? 'active' : ''}`}
              onClick={() => setFilterMode('COMMERCIAL')}
              style={{ fontSize: '0.725rem', padding: '5px 10px' }}
            >
              Sales & Commercial
            </button>
          </div>
        </div>
      </div>

      {/* SVG Treemap Canvas */}
      <div style={{ position: 'relative', width: '100%', overflow: 'hidden', borderRadius: 'var(--radius-sm)' }}>
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          style={{ width: '100%', height: 'auto', display: 'block', background: 'color-mix(in srgb, var(--bg-app) 60%, transparent)' }}
        >
          <defs>
            <linearGradient id="goldGlowGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--accent-gold)" stopOpacity="0.8" />
              <stop offset="100%" stopColor="var(--accent-gold)" stopOpacity="0.9" />
            </linearGradient>
            <filter id="tileGlow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="var(--accent-gold)" floodOpacity="0.4" />
            </filter>
          </defs>

          {positionedItems.map(item => {
            const isHovered = activeItem?.id === item.id;
            const percentage = ((item.valueLakhs / totalFilteredValue) * 100).toFixed(1);

            return (
              <g
                key={item.id}
                transform={`translate(${item.x}, ${item.y})`}
                style={{ cursor: 'pointer', transition: 'all 0.2s ease' }}
                onMouseEnter={() => setActiveItem(item)}
                onClick={() => {
                  if (item.department === 'Sales & CRM') setActiveTab('REAL_ESTATE_HUB');
                  else if (item.department === 'Civil Contracts') setActiveTab('REAL_ESTATE_HUB');
                  else setActiveTab('FINDINGS_MANAGER');
                }}
              >
                {/* Tile Background */}
                <rect
                  width={Math.max(10, item.width - 4)}
                  height={Math.max(10, item.height - 4)}
                  rx={6}
                  fill={item.color}
                  fillOpacity={isHovered ? 0.9 : 0.22}
                  stroke={item.color}
                  strokeWidth={isHovered ? 2.5 : 1}
                  style={{
                    filter: isHovered ? 'url(#tileGlow)' : 'none',
                    transition: 'all 0.2s ease'
                  }}
                />

                {/* Inner Gradient Shade */}
                <rect
                  width={Math.max(10, item.width - 4)}
                  height={Math.max(10, item.height - 4)}
                  rx={6}
                  fill="url(#goldGlowGrad)"
                  fillOpacity={isHovered ? 0.15 : 0.04}
                  pointerEvents="none"
                />

                {/* Content inside Tile if large enough */}
                {item.width > 90 && item.height > 60 && (
                  <g transform="translate(12, 18)" pointerEvents="none">
                    {/* Risk Tag */}
                    <rect
                      x="0"
                      y="0"
                      width={item.riskLevel.length * 6 + 16}
                      height="15"
                      rx="3"
                      fill="color-mix(in srgb, var(--bg-app) 50%, transparent)"
                      stroke={item.color}
                      strokeWidth="0.8"
                    />
                    <text
                      x="6"
                      y="11"
                      fill={item.color}
                      fontSize="8"
                      fontWeight="700"
                      fontFamily="var(--font-sans)"
                    >
                      {item.riskLevel}
                    </text>

                    {/* Title */}
                    <text
                      x="0"
                      y="32"
                      fill="var(--text-on-accent)"
                      fontSize={item.width > 200 ? '13' : '10'}
                      fontWeight="700"
                      fontFamily="var(--font-heading)"
                    >
                      {item.name.length > 28 && item.width < 250
                        ? item.name.substring(0, 26) + '...'
                        : item.name}
                    </text>

                    {/* Financial Amount */}
                    <text
                      x="0"
                      y="52"
                      fill="var(--accent-gold)"
                      fontSize={item.width > 200 ? '16' : '12'}
                      fontWeight="800"
                      fontFamily="var(--font-mono)"
                    >
                      ₹{item.valueLakhs.toFixed(2)} L
                      <tspan fill="var(--text-muted)" fontSize="9" dx="6">
                        ({percentage}%)
                      </tspan>
                    </text>

                    {/* Project & Dept Subtitle */}
                    {item.height > 100 && (
                      <text
                        x="0"
                        y="72"
                        fill="var(--text-secondary)"
                        fontSize="9"
                        fontFamily="var(--font-sans)"
                      >
                        📍 {item.project} • {item.department}
                      </text>
                    )}
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Interactive Detail Strip */}
      {activeItem ? (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          padding: '12px 16px',
          borderRadius: 'var(--radius-sm)',
          background: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
          border: '1px solid var(--accent-gold)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{
              width: 12,
              height: 12,
              borderRadius: 3,
              background: activeItem.color
            }} />
            <div>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {activeItem.name} — <span style={{ color: 'var(--accent-gold)' }}>₹{activeItem.valueLakhs.toFixed(2)} Lakhs Exposure</span>
              </div>
              <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                Category: <strong>{activeItem.category}</strong> • Scope Project: <strong>{activeItem.project}</strong> • {activeItem.controlsDeficient} Control Deficiencies Found
              </div>
            </div>
          </div>

          <button
            className="btn btn-primary btn-sm"
            onClick={() => setActiveTab('FINDINGS_MANAGER')}
            style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <span>Open Working Paper & Evidence</span>
            <ArrowUpRight size={13} />
          </button>
        </div>
      ) : (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          borderRadius: 'var(--radius-sm)',
          background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
          border: '1px solid var(--border-subtle)',
          fontSize: '0.75rem',
          color: 'var(--text-muted)'
        }}>
          <span>💡 Hover over any segment in the treemap to inspect live leakage metrics and audit working papers.</span>
          <span style={{ color: 'var(--accent-gold)', fontWeight: 600 }}>Click block to drill down</span>
        </div>
      )}
    </div>
  );
};
