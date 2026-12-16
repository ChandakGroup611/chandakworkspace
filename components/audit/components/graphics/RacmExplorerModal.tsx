import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  Layers,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  X,
  Search,
  Filter,
  ArrowRight,
  Sparkles
} from 'lucide-react';
import { RACMControlMatrixItem } from '../../types';

interface RacmExplorerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RacmExplorerModal: React.FC<RacmExplorerModalProps> = ({ isOpen, onClose }) => {
  const { racmMatrix, departments, updateRacmItem, setActiveTab, addToast } = useAudit();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [selectedEffectiveness, setSelectedEffectiveness] = useState<string>('ALL');
  const [activeItem, setActiveItem] = useState<RACMControlMatrixItem | null>(null);

  if (!isOpen) return null;

  const filteredItems = racmMatrix.filter(item => {
    const matchesSearch =
      item.controlCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.processName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.riskDescription.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.controlObjective.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesDept = selectedDept === 'ALL' || item.departmentId === selectedDept;
    const matchesEffectiveness = selectedEffectiveness === 'ALL' || item.operatingEffectiveness === selectedEffectiveness;

    return matchesSearch && matchesDept && matchesEffectiveness;
  });

  const handleUpdateStatus = (id: string, newStatus: RACMControlMatrixItem['operatingEffectiveness']) => {
    updateRacmItem(id, { operatingEffectiveness: newStatus });
    addToast('RACM Testing Conclusion Updated', `Control status set to ${newStatus}.`, 'SUCCESS');
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ width: '100%', maxWidth: 1100, maxHeight: '92dvh' }}>
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'linear-gradient(135deg, color-mix(in srgb, var(--accent-teal) 10%, transparent) 0%, color-mix(in srgb, var(--bg-app) 95%, transparent) 100%)'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-gold" style={{ fontSize: '0.675rem' }}>
                ICAI SIA 310 Aligned
              </span>
              <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                Internal Financial Controls (IFC-FR) & RACM Repository
              </span>
            </div>
            <h2 style={{ fontSize: '1.25rem', margin: 0 }}>
              Risk & Control Matrix (RACM) & Walkthrough Testing Workbench
            </h2>
          </div>

          <button type="button" aria-label="Close RACM explorer modal" className="btn btn-ghost" onClick={onClose} style={{ padding: 6, borderRadius: '50%' }}>
            <X size={20} />
          </button>
        </div>

        {/* Filter Bar */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 24px',
          borderBottom: '1px solid var(--border-subtle)',
          flexWrap: 'wrap',
          gap: 12
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {/* Search */}
            <div style={{ position: 'relative', width: 280 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Search control code, risk, or objective..."
                className="form-input"
                style={{ paddingLeft: 32, fontSize: '0.8rem', height: 34 }}
              />
            </div>

            {/* Dept Filter */}
            <select
              value={selectedDept}
              onChange={e => setSelectedDept(e.target.value)}
              className="form-select"
              style={{ fontSize: '0.8rem', height: 34 }}
            >
              <option value="ALL">All Departments</option>
              {departments.map(dept => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>

            {/* Effectiveness Filter */}
            <select
              value={selectedEffectiveness}
              onChange={e => setSelectedEffectiveness(e.target.value)}
              className="form-select"
              style={{ fontSize: '0.8rem', height: 34 }}
            >
              <option value="ALL">All Test Outcomes</option>
              <option value="EFFECTIVE">Effective (Passed)</option>
              <option value="OPERATING_DEFICIENCY">Operating Deficiency</option>
              <option value="FAILED">Failed Control</option>
            </select>
          </div>

          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Showing {filteredItems.length} of {racmMatrix.length} RACM Controls
          </div>
        </div>

        {/* Matrix Table */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Control ID & Objective</th>
                  <th>Process & Sub-Process</th>
                  <th>Assertion</th>
                  <th>Type & Nature</th>
                  <th>Design Adequacy</th>
                  <th>Operating Effectiveness</th>
                  <th>Sample Tested</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                      No risk &amp; control matrix items recorded yet. Add controls in the Controls Library or adjust filters.
                    </td>
                  </tr>
                ) : filteredItems.map(item => (
                  <tr key={item.id}>
                    <td style={{ maxWidth: 280 }}>
                      <div style={{ fontWeight: 700, color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)' }}>
                        {item.controlCode}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-primary)', marginTop: 2, fontWeight: 500 }}>
                        {item.controlObjective}
                      </div>
                      <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        Risk: {item.riskDescription}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: '0.8rem' }}>{item.processName}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{item.subProcess}</div>
                    </td>
                    <td>
                      <span className="badge badge-secondary" style={{ fontSize: '0.675rem' }}>
                        {item.assertion}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontSize: '0.75rem', fontWeight: 600 }}>{item.controlType}</div>
                      <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>{item.nature} • {item.frequency}</div>
                    </td>
                    <td>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: 10,
                        fontSize: '0.675rem',
                        fontWeight: 700,
                        background: item.designAdequacy === 'ADEQUATE' ? 'var(--status-pass-subtle)' : 'var(--risk-critical-subtle)',
                        color: item.designAdequacy === 'ADEQUATE' ? 'var(--status-pass)' : 'var(--risk-critical)'
                      }}>
                        {item.designAdequacy}
                      </span>
                    </td>
                    <td>
                      <select
                        value={item.operatingEffectiveness}
                        onChange={e => handleUpdateStatus(item.id, e.target.value as any)}
                        style={{
                          padding: '3px 8px',
                          fontSize: '0.725rem',
                          fontWeight: 600,
                          borderRadius: 4,
                          background: item.operatingEffectiveness === 'EFFECTIVE'
                            ? 'color-mix(in srgb, var(--status-pass) 15%, transparent)'
                            : 'color-mix(in srgb, var(--risk-critical) 15%, transparent)',
                          color: item.operatingEffectiveness === 'EFFECTIVE' ? 'var(--status-pass)' : 'var(--risk-critical)',
                          border: '1px solid var(--border-medium)',
                          cursor: 'pointer'
                        }}
                      >
                        <option value="EFFECTIVE">EFFECTIVE</option>
                        <option value="OPERATING_DEFICIENCY">DEFICIENCY</option>
                        <option value="FAILED">FAILED</option>
                        <option value="NOT_TESTED">NOT TESTED</option>
                      </select>
                    </td>
                    <td>
                      <div style={{ fontSize: '0.8rem', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                        {item.sampleSizeTested} items
                      </div>
                      <div style={{ fontSize: '0.675rem', color: item.exceptionsCount > 0 ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
                        {item.exceptionsCount} exceptions
                      </div>
                    </td>
                    <td>
                      {item.keyFindingRef ? (
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            onClose();
                            setActiveTab('FINDINGS_MANAGER');
                          }}
                          style={{ fontSize: '0.7rem', color: 'var(--risk-critical)', display: 'flex', alignItems: 'center', gap: 4 }}
                        >
                          <span>{item.keyFindingRef}</span>
                          <ArrowRight size={11} />
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Clean</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div style={{
          padding: '14px 24px',
          borderTop: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Controls map to Companies Act 2013 Sec 134(5)(e) Internal Financial Controls (IFC)
          </div>
          <button className="btn btn-secondary" onClick={onClose}>
            Close RACM Explorer
          </button>
        </div>
      </div>
    </div>
  );
};
