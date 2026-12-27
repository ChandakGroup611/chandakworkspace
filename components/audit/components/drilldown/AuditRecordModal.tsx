"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileWarning,
  Layers,
  Loader2,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  fetchAuditChainAction,
  fetchAuditRecordAction,
  type AuditChainResult,
  type AuditRecordDetail,
} from "@/lib/actions/audit-drilldown";
import { useAudit } from "../../context/AuditContext";

function formatInrFull(val: unknown): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function formatDisplayDate(raw: unknown): string {
  if (!raw) return "—";
  const s = String(raw).trim();
  if (!s) return "—";
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 16);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function formatFieldLabel(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

const SKIP_KEYS = new Set([
  "cp_leakage_flag",
  "paid_without_cleared_bank",
]);

function isCurrencyField(key: string): boolean {
  return /amount|value|tds|gross|payable|outstanding|collection|received|variance|retention|debit|advance/i.test(key);
}

function isDateField(key: string): boolean {
  return /date$|_at$|_date$/i.test(key);
}

export const AuditRecordModal: React.FC = () => {
  const { recordModalTarget, closeRecordModal, setActiveTab, addToast } = useAudit();

  const [stack, setStack] = useState<Array<{ kind: string; id: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<AuditRecordDetail | null>(null);
  const [chain, setChain] = useState<AuditChainResult | null>(null);

  useEffect(() => {
    if (!recordModalTarget) {
      setStack([]);
      setRecord(null);
      setChain(null);
      setError(null);
      return;
    }
    setStack([{ kind: recordModalTarget.kind, id: recordModalTarget.id }]);
  }, [recordModalTarget]);

  const currentTarget = stack.length > 0 ? stack[stack.length - 1] : null;

  useEffect(() => {
    if (!currentTarget) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      fetchAuditRecordAction(currentTarget.kind, currentTarget.id),
      fetchAuditChainAction(currentTarget.kind, currentTarget.id),
    ])
      .then(([recRes, chRes]) => {
        if (cancelled) return;
        if (!recRes.ok || !recRes.record) {
          setError(recRes.error || "Record not found");
          setRecord(null);
        } else {
          setRecord(recRes.record);
        }
        setChain(chRes.ok && chRes.chain ? chRes.chain : null);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || "Failed to load record");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentTarget]);

  const pushTarget = (kind: string, id: string) => {
    if (!kind || !id) return;
    if (currentTarget && currentTarget.kind === kind && currentTarget.id === id) return;
    setStack((prev) => [...prev, { kind, id }]);
  };

  const popBack = () => {
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  };

  const fieldEntries = useMemo(() => {
    if (!record?.fields) return [];
    return Object.entries(record.fields).filter(([k, v]) => {
      if (SKIP_KEYS.has(k)) return false;
      return v !== null && v !== undefined && String(v).trim() !== "";
    });
  }, [record]);

  if (!recordModalTarget) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      style={{ background: "color-mix(in srgb, var(--foreground, var(--cal-text)) 45%, transparent)" }}
      onClick={closeRecordModal}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="modal-card w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{ background: "var(--cal-surface)", borderColor: "var(--cal-border)", color: "var(--cal-text)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex flex-wrap items-start justify-between gap-2 px-4 sm:px-6 py-3.5 border-b shrink-0"
          style={{ borderColor: "var(--cal-border)" }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-wider text-muted theme-label">
              {stack.length > 1 && (
                <button
                  type="button"
                  onClick={popBack}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border text-[11px] font-semibold hover:bg-sunken transition-colors"
                >
                  <ArrowLeft className="w-3 h-3" /> Back ({stack.length - 1})
                </button>
              )}
              <span>{record?.kicker || `${currentTarget?.kind} · ${currentTarget?.id}`}</span>
            </div>
            <h2 className="mt-1 text-base sm:text-lg font-bold tracking-tight truncate">
              {loading && !record ? "Loading record details..." : record?.title || `${currentTarget?.kind} ${currentTarget?.id}`}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {record?.parent && (
              <button
                type="button"
                onClick={() => pushTarget(record.parent!.kind, record.parent!.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border hover:bg-sunken transition-colors min-h-[var(--control-h,36px)]"
                style={{ color: "var(--accent-teal, var(--accent-gold))" }}
              >
                <span>Open Parent: {record.parent.title}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={closeRecordModal}
              aria-label="Close record card"
              className="inline-flex items-center justify-center w-9 h-[var(--control-h,36px)] rounded-lg border border-border hover:bg-sunken transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
          {loading && !record ? (
            <div className="flex flex-col items-center justify-center py-14 gap-3 text-sm text-muted">
              <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Fetching full record chain from Audit Lens cache…" /></div>
            </div>
          ) : error ? (
            <div
              className="rounded-lg border p-4 text-sm flex items-start gap-2.5"
              style={{
                borderColor: "var(--status-fail, #dc2626)",
                background: "color-mix(in srgb, var(--status-fail, #dc2626) 8%, transparent)",
                color: "var(--status-fail, #dc2626)",
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Unable to open record</p>
                <p className="text-xs opacity-90 mt-0.5">{error}</p>
              </div>
            </div>
          ) : record ? (
            <>
              {/* 1. KPI Summary Tiles */}
              {record.metrics && record.metrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {record.metrics.map((m, idx) => (
                    <div
                      key={`${m.label}-${idx}`}
                      className="rounded-lg border border-border px-3 py-2.5"
                      style={{ background: "var(--bg-surface-elevated)" }}
                    >
                      <div className="text-[11px] font-medium text-muted truncate">
                        {m.label}
                      </div>
                      <div className="mt-1 text-sm sm:text-base font-bold tabular-nums truncate">
                        {m.is_currency ? formatInrFull(m.value) : String(m.value ?? "—")}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 2. Lifecycle Step Tracker */}
              {chain && chain.tracker && chain.tracker.length > 0 && (
                <div className="rounded-lg border border-border p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="text-[11px] font-bold tracking-wider text-muted flex items-center gap-1.5 theme-label">
                      <Layers className="w-3.5 h-3.5" /> Lifecycle stage · Root: {chain.root.title}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {chain.tracker.map((st, idx) => {
                      const isDone = st.state === "done";
                      const isCurr = st.state === "current";
                      const tone = isDone
                        ? {
                            borderColor: "color-mix(in srgb, var(--status-pass, #16a34a) 35%, transparent)",
                            background: "color-mix(in srgb, var(--status-pass, #16a34a) 10%, transparent)",
                            color: "var(--status-pass, #16a34a)",
                          }
                        : isCurr
                        ? {
                            borderColor: "color-mix(in srgb, var(--status-warn, #d97706) 35%, transparent)",
                            background: "color-mix(in srgb, var(--status-warn, #d97706) 10%, transparent)",
                            color: "var(--status-warn, #d97706)",
                          }
                        : {
                            borderColor: "var(--cal-border)",
                            color: "var(--text-muted)",
                          };
                      return (
                        <div
                          key={`${st.step}-${idx}`}
                          className="flex items-center gap-2 px-2.5 py-2 rounded-md border text-xs"
                          style={tone}
                        >
                          {isDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{st.step}</div>
                            <div className="text-[10px] opacity-80">{st.date ? formatDisplayDate(st.date) : "—"}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Flagged Audit Findings */}
              {record.audit_findings && record.audit_findings.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      className="text-[11px] font-bold tracking-wider flex items-center gap-1.5 theme-label"
                      style={{ color: "var(--status-fail, #dc2626)" }}
                    >
                      <ShieldAlert className="w-3.5 h-3.5" /> Flagged audit checks ({record.audit_findings.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        closeRecordModal();
                        setActiveTab("FINDINGS_MANAGER");
                        addToast(
                          "Ready to raise finding",
                          `Opened Findings & CAPA for ${record.title}.`,
                          "INFO"
                        );
                      }}
                      className="btn btn-secondary btn-sm"
                    >
                      Open Findings &amp; CAPA
                    </button>
                  </div>
                  <div className="space-y-2">
                    {record.audit_findings.map((f, idx) => (
                      <div
                        key={`${f.rule_key}-${idx}`}
                        className="rounded-lg border px-3.5 py-2.5 flex flex-wrap items-start justify-between gap-2"
                        style={{
                          borderColor: "color-mix(in srgb, var(--status-fail, #dc2626) 30%, transparent)",
                          background: "color-mix(in srgb, var(--status-fail, #dc2626) 6%, transparent)",
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                            <FileWarning className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--status-fail, #dc2626)" }} />
                            <span>{f.rule_key}</span>
                            <span className="badge badge-critical">{f.severity}</span>
                            {typeof f.ai_risk_score === "number" && (
                              <span className="badge badge-high">AI Score {f.ai_risk_score}/100</span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-muted">{f.reason}</p>
                        </div>
                        <div className="text-xs font-bold tabular-nums shrink-0" style={{ color: "var(--status-fail, #dc2626)" }}>
                          {formatInrFull(f.amount_at_risk)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Two-Column Key-Value Metadata */}
              <div>
                <h3 className="text-[11px] font-bold tracking-wider text-muted mb-2 theme-label">
                  Record details
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 border border-border rounded-lg px-3.5 py-2">
                  {fieldEntries.map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-baseline justify-between gap-3 py-1.5 border-b border-border last:border-b-0 text-xs"
                    >
                      <span className="text-muted shrink-0">{formatFieldLabel(k)}</span>
                      <span className="font-semibold text-right break-all">
                        {isCurrencyField(k)
                          ? formatInrFull(v)
                          : isDateField(k)
                          ? formatDisplayDate(v)
                          : String(v)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 5. Approval / Audit History */}
              {record.history && record.history.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-bold tracking-wider text-muted mb-2 theme-label">
                    Approval &amp; revision history ({record.history.length})
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="cal-table w-full text-xs">
                      <thead>
                        <tr>
                          <th className="text-left px-3 py-2">#</th>
                          <th className="text-left px-3 py-2">Date</th>
                          <th className="text-left px-3 py-2">Action</th>
                          <th className="text-left px-3 py-2">Actor</th>
                          <th className="text-left px-3 py-2">Remarks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {record.history.map((h, i) => (
                          <tr key={i} className="border-t border-border">
                            <td className="px-3 py-2 tabular-nums text-muted">{i + 1}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(h.action_at)}</td>
                            <td className="px-3 py-2 font-semibold">{String(h.action || "—")}</td>
                            <td className="px-3 py-2">{String(h.actor || "—")}</td>
                            <td className="px-3 py-2 text-muted">{String(h.remarks || "—")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 6. Payment Lines (Clickable) */}
              {record.payments && record.payments.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-bold tracking-wider text-muted mb-2 theme-label">
                    Bank payments against this document ({record.payments.length})
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="cal-table w-full text-xs">
                      <thead>
                        <tr>
                          <th className="text-left px-3 py-2">Date</th>
                          <th className="text-left px-3 py-2">UTR / Instrument</th>
                          <th className="text-left px-3 py-2">Bank A/C</th>
                          <th className="text-left px-3 py-2">Status</th>
                          <th className="text-right px-3 py-2">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {record.payments.map((p, i) => {
                          const pid = String(p.payment_line_id || "");
                          return (
                            <tr
                              key={pid || i}
                              onClick={() => pid && pushTarget("payment", pid)}
                              className="border-t border-border cursor-pointer hover:bg-sunken transition-colors"
                            >
                              <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(p.payment_date)}</td>
                              <td className="px-3 py-2 font-semibold" style={{ color: "var(--accent-teal, var(--accent-gold))" }}>
                                {String(p.instrument_no || p.payment_batch_no || pid)}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px]">{String(p.bank_account || "—")}</td>
                              <td className="px-3 py-2">{String(p.payment_status || "—")}</td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums">{formatInrFull(p.amount)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 7. Linked Child / Sibling Records (Clickable) */}
              {record.related && record.related.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-bold tracking-wider text-muted mb-2 theme-label">
                    Linked documents · Click any row to drill down ({record.related.length})
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="cal-table w-full text-xs">
                      <thead>
                        <tr>
                          <th className="text-left px-3 py-2">#</th>
                          <th className="text-left px-3 py-2">Document</th>
                          <th className="text-left px-3 py-2">Date</th>
                          <th className="text-left px-3 py-2">Status</th>
                          <th className="text-right px-3 py-2">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {record.related.map((rel, idx) => (
                          <tr
                            key={`${rel.kind}-${rel.id}-${idx}`}
                            onClick={() => pushTarget(rel.kind, rel.id)}
                            className="border-t border-border cursor-pointer hover:bg-sunken transition-colors"
                          >
                            <td className="px-3 py-2 tabular-nums text-muted">{idx + 1}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold" style={{ color: "var(--accent-teal, var(--accent-gold))" }}>
                                {rel.title}
                              </div>
                              {rel.subtitle && <div className="text-[11px] text-muted">{rel.subtitle}</div>}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(rel.date)}</td>
                            <td className="px-3 py-2">{rel.status || "—"}</td>
                            <td className="px-3 py-2 text-right font-bold tabular-nums">
                              {rel.amount !== null && rel.amount !== undefined ? formatInrFull(rel.amount) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-border font-bold">
                          <td className="px-3 py-2" colSpan={4}>
                            Total {record.related.length} linked records
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatInrFull(
                              record.related.reduce((acc, r) => acc + Number(r.amount || 0), 0)
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
