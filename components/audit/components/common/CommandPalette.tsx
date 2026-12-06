import React, { useState, useEffect, useRef } from 'react';
import { useAudit, NavigationTab } from '../../context/AuditContext';
import {
  Search,
  LayoutDashboard,
  Briefcase,
  Sparkles,
  Calculator,
  FileCheck2,
  FolderLock,
  AlertOctagon,
  FileText,
  ListTodo,
  TrendingUp,
  BookOpen,
  Layers,
  Settings,
  ShieldCheck,
  UserCheck,
  ArrowRight,
  Command,
  Sun,
  Moon,
  Clock
} from 'lucide-react';

interface CommandItem {
  id: string;
  category: 'MODULES' | 'ACTIONS' | 'ENGAGEMENTS' | 'PERSONAS';
  label: string;
  subLabel?: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    isCommandPaletteOpen,
    setIsCommandPaletteOpen,
    setActiveTab,
    engagements,
    setSelectedEngagementId,
    allUsers,
    switchUserRole,
    toggleTheme,
    theme,
    addToast
  } = useAudit();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isCommandPaletteOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
      setSelectedIndex(0);
      setQuery('');
    }
  }, [isCommandPaletteOpen]);

  if (!isCommandPaletteOpen) return null;

  const allItems: CommandItem[] = [
    // Modules
    {
      id: 'mod-dash',
      category: 'MODULES',
      label: 'Executive Risk Dashboard',
      subLabel: 'Enterprise heatmaps, financial exposure, top control failures',
      icon: <LayoutDashboard size={18} />,
      action: () => setActiveTab('EXECUTIVE_DASHBOARD')
    },
    {
      id: 'mod-re-hub',
      category: 'MODULES',
      label: 'Real Estate Specialized Audit Hub',
      subLabel: 'Contractor RA bills, JMR checks, BBS steel yield, land due diligence & sales audit',
      icon: <ShieldCheck size={18} color="var(--accent-gold)" />,
      action: () => setActiveTab('REAL_ESTATE_HUB')
    },
    {
      id: 'mod-rera-hub',
      category: 'MODULES',
      label: 'MahaRERA 70:30 Escrow Governance Hub',
      subLabel: 'Section 4(2)(l)(D) escrow shortfall & Form 1/2/3 CA withdrawal surveillance',
      icon: <ShieldCheck size={18} color="var(--status-pass)" />,
      action: () => setActiveTab('RERA_COMPLIANCE')
    },
    {
      id: 'mod-eng',
      category: 'MODULES',
      label: 'Engagements Command Center',
      subLabel: '15-stage audit lifecycle workspace',
      icon: <Briefcase size={18} />,
      action: () => setActiveTab('ENGAGEMENTS')
    },
    {
      id: 'mod-ai',
      category: 'MODULES',
      label: 'AI Audit Scoping Assistant',
      subLabel: 'SOP clause synthesis & RAG program generator',
      icon: <Sparkles size={18} color="var(--accent-teal)" />,
      action: () => setActiveTab('AI_PLANNER')
    },
    {
      id: 'mod-sample',
      category: 'MODULES',
      label: 'Statistical Sampling Calculator',
      subLabel: 'MUS, stratified & attribute sample size engine',
      icon: <Calculator size={18} />,
      action: () => setActiveTab('SAMPLING_ENGINE')
    },
    {
      id: 'mod-test',
      category: 'MODULES',
      label: 'Substantive Testing & Working Papers',
      subLabel: '2-way/3-way matching and electronic auditor sign-offs',
      icon: <FileCheck2 size={18} />,
      action: () => setActiveTab('TESTING_WORKSPACE')
    },
    {
      id: 'mod-evd',
      category: 'MODULES',
      label: 'Evidence Management Vault',
      subLabel: 'SHA-256 digital custody & request registry',
      icon: <FolderLock size={18} />,
      action: () => setActiveTab('EVIDENCE_VAULT')
    },
    {
      id: 'mod-fnd',
      category: 'MODULES',
      label: '5-Part Findings Management',
      subLabel: 'Criteria, Condition, Cause, Consequence, Corrective Action',
      icon: <AlertOctagon size={18} color="var(--risk-critical)" />,
      action: () => setActiveTab('FINDINGS_MANAGER')
    },
    {
      id: 'mod-rpt',
      category: 'MODULES',
      label: 'Board-Ready Report Studio',
      subLabel: 'Executive document sheet & immutable sign-off lock',
      icon: <FileText size={18} />,
      action: () => setActiveTab('REPORT_STUDIO')
    },
    {
      id: 'mod-act',
      category: 'MODULES',
      label: 'Corrective Action Tracking',
      subLabel: 'Aging analysis, remediation validation & escalations',
      icon: <ListTodo size={18} />,
      action: () => setActiveTab('CORRECTIVE_ACTIONS')
    },
    {
      id: 'mod-anom',
      category: 'MODULES',
      label: 'Continuous AI Analytics Surveillance',
      subLabel: 'Real-time duplicate payments, SoD conflicts & ghost payroll',
      icon: <TrendingUp size={18} color="var(--accent-teal)" />,
      action: () => setActiveTab('CONTINUOUS_ANALYTICS')
    },
    {
      id: 'mod-sop',
      category: 'MODULES',
      label: 'SOP & Knowledge Center',
      subLabel: 'OCR parsing, semantic clause search & version diffs',
      icon: <BookOpen size={18} />,
      action: () => setActiveTab('SOP_KNOWLEDGE_CENTER')
    },
    {
      id: 'mod-rcm',
      category: 'MODULES',
      label: 'Process & Control Library (RCM)',
      subLabel: 'Hierarchical control architecture & test procedures',
      icon: <Layers size={18} />,
      action: () => setActiveTab('PROCESS_CONTROL_LIBRARY')
    },
    {
      id: 'mod-adm',
      category: 'MODULES',
      label: 'Tenant Security & Administration',
      subLabel: 'Zero-code hierarchy builder, RBAC & AI governance',
      icon: <Settings size={18} />,
      action: () => setActiveTab('ADMINISTRATION')
    },

    // Quick Actions
    {
      id: 'act-theme',
      category: 'ACTIONS',
      label: `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`,
      subLabel: 'Toggle high-contrast enterprise theme',
      icon: theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />,
      action: () => toggleTheme()
    },
    {
      id: 'act-draft',
      category: 'ACTIONS',
      label: 'Quick Draft 5-Part Finding',
      subLabel: 'Create new evidence-backed observation',
      icon: <AlertOctagon size={18} color="var(--accent-gold)" />,
      action: () => setActiveTab('FINDINGS_MANAGER')
    },

    // Engagements
    ...engagements.map(eng => ({
      id: `eng-${eng.id}`,
      category: 'ENGAGEMENTS' as const,
      label: `${eng.engagementCode}: ${eng.title}`,
      subLabel: `Stage: ${eng.currentStage.replace(/_/g, ' ')} • Lead: ${eng.leadAuditor}`,
      icon: <Briefcase size={18} color="var(--accent-gold)" />,
      action: () => {
        setSelectedEngagementId(eng.id);
        setActiveTab('ENGAGEMENTS');
      }
    })),

    // Personas
    ...allUsers.map(u => ({
      id: `usr-${u.id}`,
      category: 'PERSONAS' as const,
      label: `Switch Persona: ${u.name}`,
      subLabel: `${u.title} (${u.role.replace(/_/g, ' ')})`,
      icon: <UserCheck size={18} color="var(--accent-teal)" />,
      action: () => switchUserRole(u.id)
    }))
  ];

  const filteredItems = allItems.filter(item =>
    item.label.toLowerCase().includes(query.toLowerCase()) ||
    (item.subLabel && item.subLabel.toLowerCase().includes(query.toLowerCase())) ||
    item.category.toLowerCase().includes(query.toLowerCase())
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].action();
        setIsCommandPaletteOpen(false);
      }
    } else if (e.key === 'Escape') {
      setIsCommandPaletteOpen(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={() => setIsCommandPaletteOpen(false)}
      style={{ alignItems: 'flex-start', paddingTop: '12vh' }}
    >
      <div
        className="modal-card"
        onClick={e => e.stopPropagation()}
        style={{
          width: 660,
          background: 'var(--bg-surface)',
          border: '1.5px solid var(--accent-gold)',
          boxShadow: '0 20px 50px color-mix(in srgb, var(--bg-app) 60%, transparent), 0 0 30px color-mix(in srgb, var(--accent-gold) 15%, transparent)',
          overflow: 'hidden'
        }}
      >
        {/* Search Input Bar */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '16px 20px',
          borderBottom: '1px solid var(--border-medium)',
          background: 'var(--bg-surface-elevated)'
        }}>
          <Command size={20} color="var(--accent-cyan)" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Type a command, search audits, controls, SOPs, or switch persona..."
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            style={{
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: '1rem',
              fontFamily: 'var(--font-sans)',
              width: '100%'
            }}
          />
          <span style={{
            fontSize: '0.7rem',
            padding: '2px 6px',
            borderRadius: 4,
            background: 'var(--accent-cyan-subtle)',
            color: 'var(--accent-cyan)',
            border: '1px solid var(--accent-cyan-border)'
          }}>
            ESC
          </span>
        </div>

        {/* Results List */}
        <div style={{ maxHeight: 420, overflowY: 'auto', padding: '8px' }}>
          {filteredItems.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              No commands or entities found matching "{query}"
            </div>
          ) : (
            filteredItems.map((item, index) => {
              const isSelected = index === selectedIndex;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    item.action();
                    setIsCommandPaletteOpen(false);
                  }}
                  onMouseEnter={() => setSelectedIndex(index)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-sm)',
                    background: isSelected ? 'var(--accent-cyan-subtle)' : 'transparent',
                    border: isSelected ? '1px solid var(--accent-cyan)' : '1px solid transparent',
                    cursor: 'pointer',
                    transition: 'all var(--transition-fast)'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span style={{ color: isSelected ? 'var(--accent-cyan)' : 'var(--text-secondary)' }}>
                      {item.icon}
                    </span>
                    <div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {item.label}
                      </div>
                      {item.subLabel && (
                        <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          {item.subLabel}
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{
                      fontSize: '0.65rem',
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: 4,
                      background: 'var(--bg-surface-elevated)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-subtle)'
                    }}>
                      {item.category}
                    </span>
                    {isSelected && <ArrowRight size={14} color="var(--accent-cyan)" />}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts */}
        <div style={{
          padding: '10px 16px',
          borderTop: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface-elevated)',
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '0.7rem',
          color: 'var(--text-muted)'
        }}>
          <span>Navigation: ↑ ↓ arrows to select</span>
          <span>Execute: ↵ Enter</span>
          <span>Close: Esc</span>
        </div>
      </div>
    </div>
  );
};
