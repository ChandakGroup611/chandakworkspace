import React, { useState, useRef, useEffect } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  Sparkles,
  X,
  Send,
  Trash2,
  HelpCircle,
  Building,
  FileCheck2,
  AlertTriangle,
  Scale,
  TrendingUp,
  ArrowRight,
  ShieldCheck,
  Bot
} from 'lucide-react';

export const ChandakAICopilot: React.FC = () => {
  const {
    isCopilotOpen,
    setIsCopilotOpen,
    copilotMessages,
    sendCopilotMessage,
    clearCopilotMessages,
    setActiveTab,
    selectedProjectId,
    projects
  } = useAudit();

  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activeProject = projects.find(p => p.id === selectedProjectId);

  useEffect(() => {
    if (isCopilotOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [copilotMessages, isCopilotOpen]);

  if (!isCopilotOpen) return null;

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    sendCopilotMessage(input);
    setInput('');
  };

  const handlePromptClick = (promptText: string) => {
    sendCopilotMessage(promptText);
  };

  return (
    <div className="drawer-backdrop" onClick={() => setIsCopilotOpen(false)}>
      <div
        className="drawer-panel"
        onClick={e => e.stopPropagation()}
        style={{
          width: 520,
          background: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          borderLeft: '1px solid var(--border-medium)',
          boxShadow: 'var(--shadow-lg)'
        }}
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 38,
              height: 38,
              borderRadius: 'var(--radius-sm)',
              background: 'linear-gradient(135deg, var(--brand-cyan), var(--brand-teal))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'var(--shadow-cyan)'
            }}>
              <Sparkles size={20} color="var(--brand-navy-dark)" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h3 style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>
                  Chandak AI Lens Copilot
                </h3>
                <span className="badge badge-teal" style={{ fontSize: '0.625rem', padding: '1px 6px' }}>
                  Enterprise RAG v4.2
                </span>
              </div>
              <p style={{ fontSize: '0.725rem', color: 'var(--text-muted)', margin: 0, marginTop: 2 }}>
                Trained on Chandak Group SOPs, MahaRERA rules & RCM matrices
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={clearCopilotMessages}
              className="btn btn-ghost"
              style={{ padding: 6, borderRadius: 'var(--radius-sm)' }}
              title="Clear chat history"
            >
              <Trash2 size={16} color="var(--text-muted)" />
            </button>
            <button
              onClick={() => setIsCopilotOpen(false)}
              className="btn btn-ghost"
              style={{ padding: 6, borderRadius: 'var(--radius-sm)' }}
              title="Close Copilot (Esc / Cmd+J)"
            >
              <X size={18} color="var(--text-secondary)" />
            </button>
          </div>
        </div>

        {/* Active Context Banner */}
        <div style={{
          padding: '8px 24px',
          background: 'var(--accent-cyan-subtle)',
          borderBottom: '1px solid var(--accent-cyan-border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '0.75rem',
          color: 'var(--accent-cyan)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Building size={14} />
            <span>Scope Context: <strong>{activeProject ? activeProject.name : 'All Chandak Developments'}</strong></span>
          </div>
          <span style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Shortcut: ⌘J / Ctrl+J</span>
        </div>

        {/* Quick Suggestion Chips */}
        <div style={{
          padding: '12px 24px',
          display: 'flex',
          gap: 6,
          flexWrap: 'wrap',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)'
        }}>
          <button
            onClick={() => handlePromptClick('Explain RERA 70% Escrow Rule and our Nostalgia project status')}
            className="filter-pill"
            style={{ fontSize: '0.725rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <ShieldCheck size={12} color="var(--accent-cyan)" />
            <span>RERA 70% Escrow Status</span>
          </button>
          <button
            onClick={() => handlePromptClick('What are the SOP rules for sales discounts exceeding 2%?')}
            className="filter-pill"
            style={{ fontSize: '0.725rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <Scale size={12} color="var(--accent-teal)" />
            <span>SOP Discount DoA</span>
          </button>
          <button
            onClick={() => handlePromptClick('How do I structure a 5-Part Finding for unapproved procurement variance?')}
            className="filter-pill"
            style={{ fontSize: '0.725rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <AlertTriangle size={12} color="var(--risk-critical)" />
            <span>Draft 5-Part Finding</span>
          </button>
          <button
            onClick={() => handlePromptClick('Review UltraTech duplicate invoice anomaly')}
            className="filter-pill"
            style={{ fontSize: '0.725rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <TrendingUp size={12} color="var(--risk-high)" />
            <span>AI Anomaly Check</span>
          </button>
        </div>

        {/* Chat Message Stream */}
        <div style={{
          flex: 1,
          overflowY: 'auto',
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16
        }}>
          {copilotMessages.map(msg => {
            const isUser = msg.sender === 'USER';
            return (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: isUser ? 'flex-end' : 'flex-start'
                }}
              >
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  marginBottom: 4,
                  fontSize: '0.7rem',
                  color: 'var(--text-muted)'
                }}>
                  {isUser ? (
                    <span>You • {msg.timestamp}</span>
                  ) : (
                    <>
                      <Bot size={13} color="var(--accent-cyan)" />
                      <span style={{ color: 'var(--accent-cyan)', fontWeight: 600 }}>AI Audit Copilot</span>
                      <span>• {msg.timestamp}</span>
                    </>
                  )}
                </div>

                <div
                  style={{
                    maxWidth: '88%',
                    padding: '12px 16px',
                    borderRadius: varBorderRadius(isUser),
                    background: isUser ? 'linear-gradient(135deg, var(--brand-cyan), var(--brand-teal))' : 'var(--bg-surface-elevated)',
                    color: isUser ? 'var(--brand-navy-dark)' : 'var(--text-primary)',
                    fontWeight: isUser ? 600 : 400,
                    fontSize: '0.825rem',
                    lineHeight: 1.5,
                    border: isUser ? 'none' : '1px solid var(--border-medium)',
                    boxShadow: 'var(--shadow-sm)'
                  }}
                >
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{msg.text}</p>

                  {/* Interactive Action Link from Copilot */}
                  {msg.suggestedAction && (
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
                      <button
                        onClick={() => {
                          if (msg.suggestedAction?.tab) {
                            setActiveTab(msg.suggestedAction.tab as any);
                            setIsCopilotOpen(false);
                          }
                        }}
                        className="btn btn-secondary btn-sm"
                        style={{
                          background: 'var(--accent-cyan-subtle)',
                          borderColor: 'var(--accent-cyan-border)',
                          color: 'var(--accent-cyan)',
                          fontSize: '0.75rem',
                          padding: '4px 10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6
                        }}
                      >
                        <span>{msg.suggestedAction.label}</span>
                        <ArrowRight size={13} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <form
          onSubmit={handleSend}
          style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface-elevated)',
            display: 'flex',
            gap: 10,
            alignItems: 'center'
          }}
        >
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Ask about SOP clauses, RERA rules, 3-way match, or sample size..."
            style={{
              flex: 1,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-medium)',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 14px',
              color: 'var(--text-primary)',
              fontSize: '0.825rem',
              outline: 'none'
            }}
          />
          <button
            type="submit"
            disabled={!input.trim()}
            className="btn btn-primary"
            style={{ padding: '10px 16px', opacity: input.trim() ? 1 : 0.6 }}
          >
            <Send size={15} />
            <span>Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
};

function varBorderRadius(isUser: boolean) {
  return isUser ? '12px 12px 2px 12px' : '12px 12px 12px 2px';
}
