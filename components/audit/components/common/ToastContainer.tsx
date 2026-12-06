import React from 'react';
import { useAudit } from '../../context/AuditContext';
import { CheckCircle2, AlertTriangle, AlertOctagon, Info, X } from 'lucide-react';

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useAudit();

  if (toasts.length === 0) return null;

  const getToastIcon = (type: string) => {
    switch (type) {
      case 'SUCCESS':
        return <CheckCircle2 size={18} color="var(--status-pass)" />;
      case 'WARNING':
        return <AlertTriangle size={18} color="var(--risk-medium)" />;
      case 'ERROR':
        return <AlertOctagon size={18} color="var(--risk-critical)" />;
      case 'INFO':
      default:
        return <Info size={18} color="var(--accent-gold)" />;
    }
  };

  const getBorderColor = (type: string) => {
    switch (type) {
      case 'SUCCESS': return 'var(--status-pass-border)';
      case 'WARNING': return 'var(--risk-medium-border)';
      case 'ERROR': return 'var(--status-fail-border)';
      case 'INFO':
      default: return 'var(--accent-gold-border)';
    }
  };

  return (
    <div style={{
      position: 'fixed',
      bottom: 24,
      right: 28,
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
      zIndex: 2500,
      maxWidth: 380,
      pointerEvents: 'none'
    }}>
      {toasts.map(toast => (
        <div
          key={toast.id}
          style={{
            pointerEvents: 'auto',
            background: 'var(--bg-surface)',
            border: `1px solid ${getBorderColor(toast.type)}`,
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-lg)',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            animation: 'toastSlideIn 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
          }}
        >
          <div style={{ marginTop: 2, flexShrink: 0 }}>
            {getToastIcon(toast.type)}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {toast.title}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2, lineHeight: 1.4 }}>
              {toast.message}
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => removeToast(toast.id)}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: 2,
              marginTop: 1
            }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
};
