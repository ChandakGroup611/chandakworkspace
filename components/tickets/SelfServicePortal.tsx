"use client";

import React, { useState, useEffect } from "react";
import { AppButton } from "@/components/ui/AppButton";
import { Plus, Search, MessageSquare, Clock, ArrowRight, Server, Monitor, Layers } from "lucide-react";
import { useRouter } from "next/navigation";
import { fetchTicketDashboardData } from "@/lib/actions/tickets";
import { TicketCreationWizard } from "@/components/tickets/TicketCreationWizard";
import { AppTable, AppTableBody, AppTableCell, AppTableContainer, AppTableHead, AppTableHeader, AppTableRow } from "@/components/ui/AppTable";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { formatDate } from "@/components/ui/data";

interface SelfServicePortalProps {
  initialData?: any;
}

export function SelfServicePortal({ initialData }: SelfServicePortalProps = {}) {
  const router = useRouter();

  const mapTicketsFromData = (data: any) => {
    const finalTicketData = data?.tickets || [];
    const activeStates = data?.states || [];
    const activePrios = data?.priorities || [];

    return finalTicketData.map((t: any) => ({
      ...t,
      dbId: t.id,
      id: t.code || `INC-${t.id.slice(0, 8)}`,
      priorityObj: activePrios.find((p: any) => p.id === t.priority_id),
      statusObj: activeStates.find((s: any) => s.id === t.status_id),
    }));
  };

  const [tickets, setTickets] = useState<any[]>(() => {
    if (initialData?.tickets) {
      return mapTicketsFromData(initialData);
    }
    return [];
  });
  const [loading, setLoading] = useState(!initialData?.tickets);
  const [showWizard, setShowWizard] = useState(false);
  const [wizardScope, setWizardScope] = useState<any | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusView, setStatusView] = useState<"OPEN" | "RESOLVED" | "ALL">("ALL");
  // The same request categories as step 1 of New request, shown up front (30 Nov 2026)
  const [scopes, setScopes] = useState<any[]>([]);
  useEffect(() => {
    let alive = true;
    fetch("/api/masters/scopes")
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (!alive || !Array.isArray(data)) return;
        setScopes(data.filter((s: any) => ["INFRA", "ERP", "OTHERS"].includes(String(s?.code || "").toUpperCase())));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const scopeIcon = (code: string) => (code === "INFRA" ? Server : code === "ERP" ? Monitor : Layers);
  const isResolved = (t: any) => /resolv|clos/i.test(t.statusObj?.name || "");
  const visibleTickets = tickets.filter((t) => statusView === "ALL" ? true : statusView === "RESOLVED" ? isResolved(t) : !isResolved(t));

  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Try fast REST API first
      const params = new URLSearchParams();
      if (searchQuery) params.set("searchQuery", searchQuery);
      const res = await fetch(`/api/tickets${params.toString() ? `?${params.toString()}` : ""}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setTickets(mapTicketsFromData(data));
        return;
      }

      // 2. Fallback to Server Action
      const data = await fetchTicketDashboardData({ searchQuery: searchQuery || undefined });
      setTickets(mapTicketsFromData(data));
    } catch (err) {
      console.error("Failed to load your tickets:", err);
      if (!initialData?.tickets) setTickets([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handler = setTimeout(fetchData, 300);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  const getStatusColor = (statusName: string) => {
    const lower = statusName?.toLowerCase() || '';
    if (lower.includes('resolv') || lower.includes('clos')) return "bg-success/10 text-success border-success-border";
    if (lower.includes('progress') || lower.includes('doing')) return "bg-accent-soft text-theme-icon border-theme-btn-primary/20";
    return "bg-sunken text-subtle border-border";
  };

  return (
    <PageContainer>
      <PageHeader
        title="My IT support"
        description="Ask for help and follow your requests in one place."
        actions={
          <AppButton
            variant="primary"
            size="sm"
            onClick={() => { setWizardScope(null); setShowWizard(true); }}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            New request
          </AppButton>
        }
      />
      <div className="flex-1 flex flex-col max-w-5xl mx-auto w-full gap-5">

        {scopes.length > 0 && (
          <section aria-label="Start a request" className="theme-card-structural rounded-xl border-border p-4 sm:p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-heading">What do you need help with?</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {scopes.map((sc: any) => {
                const Icon = scopeIcon(sc.code);
                return (
                  <button
                    key={sc.id || sc.code}
                    type="button"
                    onClick={() => { setWizardScope(sc); setShowWizard(true); }}
                    className="flex items-start gap-3 rounded-lg border border-border bg-surface p-3.5 text-left transition-colors hover:border-border-active hover:bg-surface-hover"
                  >
                    <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-soft-text"><Icon className="h-4 w-4" aria-hidden /></span>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-foreground">{sc.name || sc.code}</span>
                      {sc.description && <span className="mt-0.5 block text-[12.5px] leading-snug text-muted line-clamp-2">{sc.description}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <div className="flex-1 min-h-0 theme-card-structural rounded-xl border-border overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4 border-b border-border">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-sunken p-0.5" role="radiogroup" aria-label="Show requests">
              {([["OPEN", "Open"], ["RESOLVED", "Resolved"], ["ALL", "All"]] as const).map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={statusView === k} onClick={() => setStatusView(k)}
                  className={`h-8 rounded-md px-3 text-[13px] font-medium transition-colors ${statusView === k ? "bg-surface text-foreground font-semibold shadow-sm" : "text-muted hover:text-foreground"}`}>
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" aria-hidden />
              <input
                type="search"
                aria-label="Search your requests"
                placeholder="Search your requests"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full pl-9 pr-3 text-[13.5px]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading && tickets.length === 0 ? (
              <div className="flex items-center justify-center h-48">
                <ChandakLoader size="sm" title="Loading requests…" />
              </div>
            ) : visibleTickets.length > 0 ? (
              <AppTableContainer>
                <AppTable>
                  <AppTableHeader>
                    <AppTableRow>
                      <AppTableHead>Request ID</AppTableHead>
                      <AppTableHead>Subject</AppTableHead>
                      <AppTableHead>Status</AppTableHead>
                      <AppTableHead>Submitted</AppTableHead>
                      <AppTableHead className="text-right">Action</AppTableHead>
                    </AppTableRow>
                  </AppTableHeader>
                  <AppTableBody>
                    {visibleTickets.map(ticket => (
                      <AppTableRow key={ticket.dbId} onClick={() => router.push(`/tickets/${ticket.dbId}`)} className="cursor-pointer group hover:bg-surface dark:hover:bg-surface/5">
                        <AppTableCell className="font-mono text-xs font-bold text-theme-icon dark:text-theme-icon">
                          {ticket.id}
                        </AppTableCell>
                        <AppTableCell className="font-semibold text-sm max-w-xs truncate">
                          {ticket.title}
                        </AppTableCell>
                        <AppTableCell>
                          <span className={`px-2 py-1 rounded-md text-[11px] font-bold border ${getStatusColor(ticket.statusObj?.name)}`}>
                            {ticket.statusObj?.name || "Unknown"}
                          </span>
                        </AppTableCell>
                        <AppTableCell className="text-xs text-muted flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDate(ticket.created_at)}
                        </AppTableCell>
                        <AppTableCell className="text-right">
                          <AppButton aria-label="Next" variant="ghost" size="sm" className="h-8 w-8 p-0 group-hover:bg-surface-hover dark:group-hover:opacity-90/20 text-theme-icon">
                            <ArrowRight className="h-4 w-4" />
                          </AppButton>
                        </AppTableCell>
                      </AppTableRow>
                    ))}
                  </AppTableBody>
                </AppTable>
              </AppTableContainer>
            ) : (
              <div className="flex flex-col items-center justify-center h-48 text-muted gap-3">
                <MessageSquare className="h-8 w-8 opacity-20" />
                <span className="text-sm">{tickets.length === 0 ? "You haven't submitted any requests yet." : "No requests in this view."}</span>
                {tickets.length === 0 && <AppButton variant="outline" size="sm" onClick={() => { setWizardScope(null); setShowWizard(true); }}>New request</AppButton>}
              </div>
            )}
          </div>
        </div>
      </div>

      {showWizard && (
        <TicketCreationWizard
          initialScope={wizardScope}
          onClose={() => setShowWizard(false)}
          onSuccess={(code) => {
            setShowWizard(false);
            if (code && code.includes("-REQ-")) {
              router.push(`/requirements?created=${encodeURIComponent(code)}`);
              return;
            }
            fetchData();
          }}
        />
      )}
    </PageContainer>
  );
}
