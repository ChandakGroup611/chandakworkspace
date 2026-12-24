import React, { useState, useEffect } from 'react';
import { useAudit } from '../../context/AuditContext';
import { Activity, Sparkles, AlertOctagon, CheckCircle2, ArrowRight } from 'lucide-react';

export const LiveAnomalyWaveform: React.FC = () => {
  const { anomalies, setActiveTab } = useAudit();
  const [pulseTick, setPulseTick] = useState(0);

  // Live heart-beat ticker animation simulation
  useEffect(() => {
    const timer = setInterval(() => {
      setPulseTick(prev => (prev + 1) % 60);
    }, 1500);
    return () => clearInterval(timer);
  }, []);

  const underInvestigation = anomalies.filter(a => a.status === 'UNDER_AUDIT_INVESTIGATION');

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 34,
            height: 34,
            borderRadius: 'var(--radius-sm)',
            background: 'color-mix(in srgb, var(--accent-teal) 15%, transparent)',
            border: '1px solid color-mix(in srgb, var(--accent-teal) 40%, transparent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <Activity size={18} color="var(--accent-teal)" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <h4 style={{ margin: 0, fontSize: '0.95rem' }}>AI Continuous Surveillance Telemetry</h4>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-teal)' }} className="pulse-glow-critical" />
            </div>
            <p style={{ margin: 0, fontSize: '0.725rem', color: 'var(--text-secondary)' }}>
              Live continuous audit across SAP S/4HANA & Biometrics
            </p>
          </div>
        </div>

        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setActiveTab('CONTINUOUS_ANALYTICS')}
          style={{ fontSize: '0.75rem', gap: 4 }}
        >
          <span>Live Ticker</span>
          <ArrowRight size={12} />
        </button>
      </div>

      {/* SVG Oscilloscope / Waveform Graphic */}
      <div style={{
        position: 'relative',
        background: 'var(--bg-surface-elevated)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-sm)',
        padding: '8px 12px',
        overflow: 'hidden',
        marginBottom: 14
      }}>
        {/* Background Grid Lines */}
        <div style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: 'linear-gradient(color-mix(in srgb, var(--accent-teal) 8%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--accent-teal) 8%, transparent) 1px, transparent 1px)',
          backgroundSize: '16px 16px',
          pointerEvents: 'none'
        }} />

        <svg viewBox="0 0 400 50" style={{ width: '100%', height: 42, overflow: 'visible' }}>
          <defs>
            <linearGradient id="waveGlow" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--status-pass)" />
              <stop offset="50%" stopColor="var(--accent-teal)" />
              <stop offset="85%" stopColor="var(--risk-medium)" />
              <stop offset="100%" stopColor="var(--risk-critical)" />
            </linearGradient>
          </defs>

          {/* Oscilloscope ECG path */}
          <path
            d={`M 0 25 L 50 25 L 60 25 L 70 8 L 80 44 L 90 20 L 98 28 L 105 25 L 180 25 L 190 25 L 200 4 L 212 46 L 220 18 L 228 29 L 235 25 L 310 25 L 320 25 L 330 10 L 340 42 L 348 22 L 355 25 L 400 25`}
            fill="none"
            stroke="url(#waveGlow)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              strokeDasharray: '400',
              strokeDashoffset: (pulseTick * 12) % 400,
              transition: 'stroke-dashoffset 0.8s linear'
            }}
          />

          {/* Current scanning ping circle */}
          <circle
            cx={(pulseTick * 8) % 380 + 10}
            cy="25"
            r="4"
            fill="var(--accent-gold)"
            stroke="var(--text-on-accent)"
            strokeWidth="1.5"
          />
        </svg>

        {/* Telemetry Stats Strip */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          justifyContent: 'space-between',
          fontSize: '0.675rem',
          color: 'var(--text-secondary)',
          fontFamily: 'var(--font-mono)',
          marginTop: 2
        }}>
          <span>SCAN RATE: 2,490 TXN/HR</span>
          <span>INTEGRITY: 99.82%</span>
          <span style={{ color: 'var(--risk-critical)', fontWeight: 700 }}>FLAGGED: {underInvestigation.length} ACTIVE</span>
        </div>
      </div>

      {/* Live Stream of Detected Anomalies */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto' }}>
        {underInvestigation.slice(0, 2).map(anom => (
          <div
            key={anom.id}
            style={{
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--risk-critical-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertOctagon size={14} color="var(--risk-critical)" />
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {anom.title.length > 36 ? anom.title.slice(0, 36) + '...' : anom.title}
                </div>
                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>
                  Entity / Party: {anom.entityName}
                </div>
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--risk-critical)', fontFamily: 'var(--font-mono)' }}>
                ₹{((anom.amountExposureINR || 0) / 100000).toFixed(2)} L
              </div>
              <div style={{ fontSize: '0.625rem', color: 'var(--accent-gold)' }}>
                {anom.ruleCode}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
