"use client";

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
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/55 backdrop-blur-xs"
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
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {stack.length > 1 && (
                <button
                  type="button"
                  onClick={popBack}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  style={{ borderColor: "var(--cal-border)", color: "var(--cal-text)" }}
                >
                  <ArrowLeft className="w-3 h-3" /> Back ({stack.length - 1})
                </button>
              )}
              <span>{record?.kicker || `${currentTarget?.kind.toUpperCase()} · ${currentTarget?.id}`}</span>
            </div>
            <h2 className="mt-1 text-base sm:text-lg font-extrabold tracking-tight truncate">
              {loading && !record ? "Loading record details..." : record?.title || `${currentTarget?.kind} ${currentTarget?.id}`}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {record?.parent && (
              <button
                type="button"
                onClick={() => pushTarget(record.parent!.kind, record.parent!.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-9"
                style={{ borderColor: "var(--cal-border)", color: "var(--cal-accent, #4f46e5)" }}
              >
                <span>Open Parent: {record.parent.title}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={closeRecordModal}
              aria-label="Close record card"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              style={{ borderColor: "var(--cal-border)" }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
          {loading && !record ? (
            <div className="flex flex-col items-center justify-center py-14 gap-3 text-sm text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span>Fetching full record chain from Audit Lens cache...</span>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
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
                      className="rounded-lg border px-3 py-2.5"
                      style={{ background: "var(--cal-bg-subtle, rgba(148,163,184,0.06))", borderColor: "var(--cal-border)" }}
                    >
                      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {m.label}
                      </div>
                      <div className="mt-1 text-sm sm:text-base font-extrabold tabular-nums truncate">
                        {m.is_currency ? formatInrFull(m.value) : String(m.value ?? "—")}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 2. Lifecycle Step Tracker */}
              {chain && chain.tracker && chain.tracker.length > 0 && (
                <div className="rounded-lg border p-3.5" style={{ borderColor: "var(--cal-border)" }}>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" /> Lifecycle stage · Root: {chain.root.title}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {chain.tracker.map((st, idx) => {
                      const isDone = st.state === "done";
                      const isCurr = st.state === "current";
                      return (
                        <div
                          key={`${st.step}-${idx}`}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-md border text-xs ${
                            isDone
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : isCurr
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "border-slate-300/60 dark:border-slate-700 text-slate-500"
                          }`}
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
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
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
                      className="text-xs font-semibold px-2.5 py-1 rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors"
                    >
                      Open Findings & CAPA
                    </button>
                  </div>
                  <div className="space-y-2">
                    {record.audit_findings.map((f, idx) => (
                      <div
                        key={`${f.rule_key}-${idx}`}
                        className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-3.5 py-2.5 flex flex-wrap items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                            <FileWarning className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span>{f.rule_key}</span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-600 text-white">
                              {f.severity}
                            </span>
                            {typeof f.ai_risk_score === "number" && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] border border-amber-500/40 text-amber-700 dark:text-amber-300">
                                AI Score {f.ai_risk_score}/100
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{f.reason}</p>
                        </div>
                        <div className="text-xs font-extrabold tabular-nums text-rose-700 dark:text-rose-300 shrink-0">
                          {formatInrFull(f.amount_at_risk)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Two-Column Key-Value Metadata */}
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Record details
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 border rounded-lg px-3.5 py-2" style={{ borderColor: "var(--cal-border)" }}>
                  {fieldEntries.map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-baseline justify-between gap-3 py-1.5 border-b last:border-b-0 text-xs"
                      style={{ borderColor: "var(--cal-border)" }}
                    >
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">{formatFieldLabel(k)}</span>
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
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Approval & revision history ({record.history.length})
                  </h3>
                  <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--cal-border)" }}>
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
                          <tr key={i} className="border-t" style={{ borderColor: "var(--cal-border)" }}>
                            <td className="px-3 py-2 tabular-nums text-slate-500">{i + 1}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(h.action_at)}</td>
                            <td className="px-3 py-2 font-semibold">{String(h.action || "—")}</td>
                            <td className="px-3 py-2">{String(h.actor || "—")}</td>
                            <td className="px-3 py-2 text-slate-500">{String(h.remarks || "—")}</td>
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
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Bank payments against this document ({record.payments.length})
                  </h3>
                  <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--cal-border)" }}>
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
                              className="border-t cursor-pointer hover:bg-indigo-500/5 transition-colors"
                              style={{ borderColor: "var(--cal-border)" }}
                            >
                              <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(p.payment_date)}</td>
                              <td className="px-3 py-2 font-semibold text-indigo-600 dark:text-indigo-400">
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
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Linked documents · Click any row to drill down ({record.related.length})
                  </h3>
                  <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--cal-border)" }}>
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
                            className="border-t cursor-pointer hover:bg-indigo-500/5 transition-colors"
                            style={{ borderColor: "var(--cal-border)" }}
                          >
                            <td className="px-3 py-2 tabular-nums text-slate-500">{idx + 1}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-indigo-600 dark:text-indigo-400">{rel.title}</div>
                              {rel.subtitle && <div className="text-[11px] text-slate-500">{rel.subtitle}</div>}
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
                        <tr className="border-t font-bold" style={{ borderColor: "var(--cal-border)" }}>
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
