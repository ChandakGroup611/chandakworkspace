import React from 'react';
import { RiskRating, EvidenceStatus, ActionStatus } from '../../types';

export const RiskBadge: React.FC<{ rating: RiskRating; size?: 'sm' | 'md' }> = ({ rating, size = 'sm' }) => {
  const map: Record<RiskRating, { label: string; className: string }> = {
    CRITICAL: { label: 'Critical Risk', className: 'badge-critical' },
    HIGH: { label: 'High Risk', className: 'badge-high' },
    MEDIUM: { label: 'Medium Risk', className: 'badge-medium' },
    LOW: { label: 'Low Risk', className: 'badge-low' }
  };
  const config = map[rating] || map.MEDIUM;
  return (
    <span className={`badge ${config.className} ${size === 'md' ? 'badge-md' : ''}`}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: 'currentColor', display: 'inline-block' }} />
      {config.label}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: string; label?: string }> = ({ status, label }) => {
  let badgeClass = 'badge-gold';
  const displayLabel = label || status.replace(/_/g, ' ');

  if (['PASS', 'ACCEPTED', 'CLOSED', 'FINAL_REPORT_ISSUED', 'FINALIZED', 'ACTIVE'].includes(status)) {
    badgeClass = 'badge-pass';
  } else if (['FAIL_EXCEPTION', 'REJECTED', 'OVERDUE', 'CRITICAL'].includes(status)) {
    badgeClass = 'badge-fail';
  } else if (['UNDER_REVIEW', 'IN_PROGRESS', 'PENDING_VALIDATION', 'FIELDWORK', 'TESTING'].includes(status)) {
    badgeClass = 'badge-medium';
  } else if (['SUBMITTED', 'REQUESTED', 'PROPOSED'].includes(status)) {
    badgeClass = 'badge-gold';
  }

  return <span className={`badge ${badgeClass}`}>{displayLabel}</span>;
};
