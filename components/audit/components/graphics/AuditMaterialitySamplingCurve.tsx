import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { Calculator, Sparkles, Scale, Sliders, CheckCircle2, AlertTriangle, ArrowUpRight, HelpCircle } from 'lucide-react';

export const AuditMaterialitySamplingCurve: React.FC = () => {
  const { setActiveTab } = useAudit();

  // Materiality Parameters (ISA 320 / ICAI Guidance)
  const [benchmarkType, setBenchmarkType] = useState<'TURNOVER' | 'CAPEX' | 'TOTAL_ASSETS' | 'PBT'>('TURNOVER');
  const [benchmarkValueCr, setBenchmarkValueCr] = useState<number>(450); // ₹450 Cr
  const [overallMaterialityPct, setOverallMaterialityPct] = useState<number>(1.5); // 1.5%
  const [performanceMaterialityPct, setPerformanceMaterialityPct] = useState<number>(65); // 65% of OM
  const [clearlyTrivialPct, setClearlyTrivialPct] = useState<number>(4); // 4% of OM

  // Sampling Parameters (ISA 530 / ICAI SIA 5)
  const [confidenceLevel, setConfidenceLevel] = useState<90 | 95 | 99>(95);
  const [populationSize, setPopulationSize] = useState<number>(3420); // 3,420 invoice line items
  const [expectedErrorPct, setExpectedErrorPct] = useState<number>(1.2); // 1.2%
  const [samplingMethod, setSamplingMethod] = useState<'MUS' | 'STRATIFIED_RANDOM' | 'ATTRIBUTE'>('MUS');

  // Calculations
  const overallMaterialityINR = (benchmarkValueCr * 10000000 * overallMaterialityPct) / 100;
  const overallMaterialityLakhs = overallMaterialityINR / 100000;
  const performanceMaterialityINR = (overallMaterialityINR * performanceMaterialityPct) / 100;
  const performanceMaterialityLakhs = performanceMaterialityINR / 100000;
  const clearlyTrivialINR = (overallMaterialityINR * clearlyTrivialPct) / 100;
  const clearlyTrivialLakhs = clearlyTrivialINR / 100000;

  // ISA 530 Reliability Factors (R-Factor for zero errors)
  const rFactor = confidenceLevel === 99 ? 4.61 : confidenceLevel === 95 ? 3.0 : 2.31;
  const sampleIntervalINR = performanceMaterialityINR / rFactor;
  const computedSampleSize = Math.min(
    populationSize,
    Math.max(25, Math.round((populationSize * rFactor * (1 + expectedErrorPct / 10)) / 120))
  );

  // SVG Sampling Distribution Curve Simulation
  const svgWidth = 600;
  const svgHeight = 220;
  const meanX = svgWidth / 2;
  const stdDev = 65;

  // Build Gaussian Bell Curve Points
  const curvePoints: string[] = [];
  for (let x = 40; x <= svgWidth - 40; x += 6) {
    const exponent = -Math.pow(x - meanX, 2) / (2 * Math.pow(stdDev, 2));
    const y = svgHeight - 30 - 150 * Math.exp(exponent);
    curvePoints.push(`${x},${y}`);
  }
  const curvePath = `M ${curvePoints.join(' L ')}`;
  const areaPath = `M 40,${svgHeight - 30} L ${curvePoints.join(' L ')} L ${svgWidth - 40},${svgHeight - 30} Z`;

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
              <Scale size={11} /> ICAI & ISA 320 / 530 Standards
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Statistical Audit Materiality & Monetary Unit Sampling (MUS) Modeler
            </span>
          </div>
          <h3 style={{ fontSize: '1.2rem', margin: 0 }}>
            Audit Materiality Thresholds & Statistical Sample Curve
          </h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Determine tolerable misstatement (TM), audit posting thresholds, and statistical sample depth for field execution
          </p>
        </div>

        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setActiveTab('SAMPLING_ENGINE')}
          style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6 }}
        >
          <span>Full Sampling Engine</span>
          <ArrowUpRight size={13} />
        </button>
      </div>

      {/* 2-Column Split: Controls + Visual Gauges */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Left Column: Interactive Audit Sliders */}
        <div style={{
          background: 'var(--bg-surface-elevated)',
          padding: '16px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14
        }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Materiality Benchmarking (ISA 320)
          </div>

          {/* Benchmark Selector */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>Selected Financial Benchmark:</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
              {[
                { id: 'TURNOVER', label: 'Gross Turnover', val: 450 },
                { id: 'CAPEX', label: 'Real Estate CapEx', val: 320 },
                { id: 'TOTAL_ASSETS', label: 'Total Assets', val: 820 },
                { id: 'PBT', label: 'Profit Before Tax', val: 68 }
              ].map(b => (
                <button
                  key={b.id}
                  onClick={() => {
                    setBenchmarkType(b.id as any);
                    setBenchmarkValueCr(b.val);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.725rem',
                    fontWeight: 600,
                    background: benchmarkType === b.id ? 'var(--accent-gold-subtle)' : 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
                    border: benchmarkType === b.id ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                    color: benchmarkType === b.id ? 'var(--accent-gold)' : 'var(--text-secondary)',
                    cursor: 'pointer'
                  }}
                >
                  {b.label} (₹{b.val} Cr)
                </button>
              ))}
            </div>
          </div>

          {/* OM Slider */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem', marginBottom: 4 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Overall Materiality (OM %):</span>
              <strong style={{ color: 'var(--accent-gold)' }}>{overallMaterialityPct}% = ₹{overallMaterialityLakhs.toFixed(2)} Lakhs</strong>
            </div>
            <input
              type="range"
              min="0.5"
              max="3.0"
              step="0.1"
              value={overallMaterialityPct}
              onChange={e => setOverallMaterialityPct(parseFloat(e.target.value))}
              style={{ width: '100%', accentColor: 'var(--accent-gold)', cursor: 'pointer' }}
            />
          </div>

          {/* PM Slider */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem', marginBottom: 4 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Performance Materiality (PM % of OM):</span>
              <strong style={{ color: 'var(--status-pass)' }}>{performanceMaterialityPct}% = ₹{performanceMaterialityLakhs.toFixed(2)} Lakhs</strong>
            </div>
            <input
              type="range"
              min="50"
              max="75"
              step="5"
              value={performanceMaterialityPct}
              onChange={e => setPerformanceMaterialityPct(parseInt(e.target.value))}
              style={{ width: '100%', accentColor: 'var(--status-pass)', cursor: 'pointer' }}
            />
          </div>

          {/* Confidence Level Radio */}
          <div style={{ paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
            <label style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>
              Sampling Confidence Level (ISA 530):
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              {([90, 95, 99] as const).map(lvl => (
                <button
                  key={lvl}
                  onClick={() => setConfidenceLevel(lvl)}
                  style={{
                    flex: 1,
                    padding: '6px 0',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    background: confidenceLevel === lvl ? 'linear-gradient(135deg, var(--accent-gold), var(--accent-gold))' : 'color-mix(in srgb, var(--text-primary) 4%, transparent)',
                    color: confidenceLevel === lvl ? 'var(--brand-navy-dark)' : 'var(--text-primary)',
                    border: '1px solid var(--border-medium)',
                    cursor: 'pointer'
                  }}
                >
                  {lvl}% (R={lvl === 99 ? '4.61' : lvl === 95 ? '3.00' : '2.31'})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Visual Materiality Ladder & SVG Distribution Curve */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* 3 Materiality Metric Boxes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div style={{
              background: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
              border: '1px solid color-mix(in srgb, var(--accent-gold) 30%, transparent)',
              borderRadius: 'var(--radius-sm)',
              padding: '12px'
            }}>
              <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Overall (OM)
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-gold)', margin: '4px 0 2px' }}>
                ₹{overallMaterialityLakhs.toFixed(1)} L
              </div>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>
                Board Audit Threshold
              </div>
            </div>

            <div style={{
              background: 'color-mix(in srgb, var(--status-pass) 8%, transparent)',
              border: '1px solid color-mix(in srgb, var(--status-pass) 30%, transparent)',
              borderRadius: 'var(--radius-sm)',
              padding: '12px'
            }}>
              <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Performance (PM)
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--status-pass)', margin: '4px 0 2px' }}>
                ₹{performanceMaterialityLakhs.toFixed(1)} L
              </div>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>
                Fieldwork Testing Cap
              </div>
            </div>

            <div style={{
              background: 'color-mix(in srgb, var(--accent-cyan) 8%, transparent)',
              border: '1px solid color-mix(in srgb, var(--accent-cyan) 30%, transparent)',
              borderRadius: 'var(--radius-sm)',
              padding: '12px'
            }}>
              <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Trivial (CTT / SUM)
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--risk-low)', margin: '4px 0 2px' }}>
                ₹{clearlyTrivialLakhs.toFixed(2)} L
              </div>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>
                Passed Misstatements
              </div>
            </div>
          </div>

          {/* SVG Statistical Distribution Bell Curve */}
          <div style={{
            background: 'var(--bg-surface-elevated)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)',
            padding: '12px 16px',
            position: 'relative'
          }}>
            <div className="flex flex-wrap justify-between items-center gap-2 mb-1.5">
              <span style={{ fontSize: '0.725rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Statistical Substantive Sample: <strong style={{ color: 'var(--accent-gold)' }}>{computedSampleSize} Items</strong> of {populationSize.toLocaleString()}
              </span>
              <span style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>
                Sampling Interval: ₹{(sampleIntervalINR / 100000).toFixed(2)} L
              </span>
            </div>

            <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
              <defs>
                <linearGradient id="bellCurveGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="var(--accent-gold)" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="var(--bg-surface)" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Area Fill */}
              <path d={areaPath} fill="url(#bellCurveGrad)" />

              {/* Curve Line */}
              <path d={curvePath} fill="none" stroke="var(--accent-gold)" strokeWidth="2.5" />

              {/* Threshold Marker Vertical Lines */}
              {/* CTT Line */}
              <line x1="200" y1="30" x2="200" y2={svgHeight - 30} stroke="var(--risk-low)" strokeWidth="1.5" strokeDasharray="4 3" />
              <text x="200" y="22" fill="var(--risk-low)" fontSize="9" fontWeight="700" textAnchor="middle">CTT: ₹{clearlyTrivialLakhs.toFixed(1)}L</text>

              {/* PM Line */}
              <line x1="380" y1="30" x2="380" y2={svgHeight - 30} stroke="var(--status-pass)" strokeWidth="1.5" strokeDasharray="4 3" />
              <text x="380" y="22" fill="var(--status-pass)" fontSize="9" fontWeight="700" textAnchor="middle">PM: ₹{performanceMaterialityLakhs.toFixed(1)}L</text>

              {/* OM Line */}
              <line x1="500" y1="30" x2="500" y2={svgHeight - 30} stroke="var(--risk-critical)" strokeWidth="1.5" strokeDasharray="4 3" />
              <text x="500" y="22" fill="var(--risk-critical)" fontSize="9" fontWeight="700" textAnchor="middle">OM: ₹{overallMaterialityLakhs.toFixed(1)}L</text>

              {/* Base Axis */}
              <line x1="30" y1={svgHeight - 30} x2={svgWidth - 30} y2={svgHeight - 30} stroke="var(--border-medium)" strokeWidth="1" />
            </svg>

            {/* Bottom Citation */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[0.675rem] text-[var(--text-muted)] mt-1.5">
              <span>Standard: ICAI SIA 530 Audit Sampling</span>
              <span>Sample Error Extrapolation Risk: <strong style={{ color: 'var(--status-pass)' }}>&lt; 5.0%</strong></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
