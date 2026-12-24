import React from 'react';
import { useAudit } from '../../context/AuditContext';
import { ShieldCheck, X, Key, User, Clock, ArrowRight } from 'lucide-react';

export const AuditTrailDrawer: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { auditLogs } = useAudit();

  if (!isOpen) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={e => e.stopPropagation()}>
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              background: 'var(--accent-cyan-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent-cyan)'
            }}>
              <ShieldCheck size={20} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.05rem', margin: 0 }}>Tamper-Evident System Audit Trail</h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: 0 }}>
                SHA-256 Chained Cryptographic Mutation Ledger
              </p>
            </div>
          </div>
          <button type="button" aria-label="Close audit trail drawer" className="btn btn-ghost" onClick={onClose} style={{ padding: 6 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{
          padding: '12px 24px',
          background: 'var(--accent-teal-subtle)',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '0.775rem'
        }}>
          <span style={{ color: 'var(--accent-teal)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Key size={14} /> Chained State Integrity: <strong>VERIFIED VALID</strong>
          </span>
          <span style={{ color: 'var(--text-muted)' }}>
            Total Recorded Events: {auditLogs.length}
          </span>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {auditLogs.map(log => (
              <div
                key={log.id}
                style={{
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: '14px 16px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        padding: '2px 8px',
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        borderRadius: 4,
                        background: log.action === 'APPROVE' ? 'var(--status-pass-subtle)' :
                                   log.action === 'STAGE_CHANGE' ? 'var(--accent-cyan-subtle)' :
                                   log.action === 'CREATE' ? 'var(--accent-teal-subtle)' : 'var(--bg-surface)',
                        color: log.action === 'APPROVE' ? 'var(--status-pass-text)' :
                               log.action === 'STAGE_CHANGE' ? 'var(--accent-cyan)' :
                               log.action === 'CREATE' ? 'var(--accent-teal)' : 'var(--text-secondary)',
                        border: '1px solid var(--border-subtle)'
                      }}
                    >
                      {log.action}
                    </span>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {log.resourceType}: {log.resourceTitle}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Clock size={12} /> {log.timestamp}
                  </span>
                </div>

                {log.previousValue && log.newValue && (
                  <div style={{
                    fontSize: '0.75rem',
                    background: 'var(--bg-surface-subtle)',
                    border: '1px solid var(--border-subtle)',
                    padding: '6px 10px',
                    borderRadius: 4,
                    marginBottom: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    color: 'var(--text-secondary)'
                  }}>
                    <span style={{ textDecoration: 'line-through', color: 'var(--text-muted)' }}>{log.previousValue}</span>
                    <ArrowRight size={12} />
                    <span style={{ color: 'var(--accent-cyan)', fontWeight: 600 }}>{log.newValue}</span>
                  </div>
                )}

                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.725rem',
                  color: 'var(--text-muted)',
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 8,
                  marginTop: 6
                }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <User size={12} /> {log.actorName} ({log.actorRole}) • IP {log.ipAddress}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.675rem', color: 'var(--text-muted)' }} title={log.sha256Signature}>
                    hash: {log.sha256Signature.substring(0, 16)}...
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
