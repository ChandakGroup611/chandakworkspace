"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { ShieldCheck, Search, Zap, Bot, Key } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  AuditProvider,
  useAudit,
  type AuditBootstrapPayload,
  type NavigationTab,
} from "./context/AuditContext";
import "./audit-lens.css";

import { ExecutiveDashboard } from "./components/modules/ExecutiveDashboard";
import { MyWork } from "./components/modules/MyWork";
import { AuditUniverse } from "./components/modules/AuditUniverse";
import { RealEstateAuditHub } from "./components/modules/RealEstateAuditHub";
import { ReraComplianceHub } from "./components/modules/ReraComplianceHub";
import { AuditPlan } from "./components/modules/AuditPlan";
import { Engagements } from "./components/modules/Engagements";
import { AIAuditPlanner } from "./components/modules/AIAuditPlanner";
import { SamplingEngine } from "./components/modules/SamplingEngine";
import { TestingWorkspace } from "./components/modules/TestingWorkspace";
import { EvidenceVault } from "./components/modules/EvidenceVault";
import { FindingsManager } from "./components/modules/FindingsManager";
import { ReportStudio } from "./components/modules/ReportStudio";
import { CorrectiveActions } from "./components/modules/CorrectiveActions";
import { ContinuousAnalytics } from "./components/modules/ContinuousAnalytics";
import { LiveDataFeeds } from "./components/modules/LiveDataFeeds";
import { SOPKnowledgeCenter } from "./components/modules/SOPKnowledgeCenter";
import { ProcessControlLibrary } from "./components/modules/ProcessControlLibrary";
import { Administration } from "./components/modules/Administration";

import { CommandPalette } from "./components/common/CommandPalette";
import { ToastContainer } from "./components/common/ToastContainer";
import { QuickActionModal } from "./components/common/QuickActionModal";
import { SystemHealthModal } from "./components/common/SystemHealthModal";
import { CalculationInspectorModal } from "./components/common/CalculationInspectorModal";
import { AuditRecordModal } from "./components/drilldown/AuditRecordModal";
import { ChandakAICopilot } from "./components/common/ChandakAICopilot";

const SECTION_LABELS: Record<NavigationTab, string> = {
  EXECUTIVE_DASHBOARD: "Executive Cockpit",
  MY_WORK: "My Work & Requests",
  AUDIT_UNIVERSE: "Audit Universe",
  AUDIT_PLAN: "Annual Audit Plan",
  ENGAGEMENTS: "Audit Engagements",
  AI_PLANNER: "AI Program Planner",
  SAMPLING_ENGINE: "Transaction Sampling",
  TESTING_WORKSPACE: "Audit Workpapers",
  EVIDENCE_VAULT: "Evidence Vault",
  FINDINGS_MANAGER: "Findings & CAPA",
  REPORT_STUDIO: "Audit Reports",
  CORRECTIVE_ACTIONS: "CAPA Tracker",
  CONTINUOUS_ANALYTICS: "Analytics & Fraud",
  LIVE_DATA_FEEDS: "Live tracking",
  SOP_KNOWLEDGE_CENTER: "SOP Repository",
  PROCESS_CONTROL_LIBRARY: "Controls Library",
  REAL_ESTATE_HUB: "Real Estate Projects",
  RERA_COMPLIANCE: "RERA Compliance",
  ADMINISTRATION: "Audit Governance",
};

function AuditInnerShell() {
  const {
    activeTab,
    theme,
    departments,
    projects,
    selectedDepartmentId,
    setSelectedDepartmentId,
    selectedProjectId,
    setSelectedProjectId,
    setIsCommandPaletteOpen,
    isQuickActionOpen,
    setIsQuickActionOpen,
    isSystemHealthOpen,
    setIsSystemHealthOpen,
    isFormulaInspectorOpen,
    setIsFormulaInspectorOpen,
    formulaInspectorDefault,
    isCopilotOpen,
    setIsCopilotOpen,
    authContext,
    hasAuditPermission,
  } = useAudit();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCommandPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setIsCommandPaletteOpen]);

  const scopeType = authContext.moduleRole?.scope?.type || "all";
  const scopeLabel =
    authContext.isAuditAdmin || scopeType === "all"
      ? "All Entities"
      : scopeType === "departments_projects"
        ? "Dept & Project Scoped"
        : scopeType === "projects"
          ? "Project Scoped"
          : "Dept Scoped";

  const renderModule = () => {
    switch (activeTab) {
      case "EXECUTIVE_DASHBOARD":
        return <ExecutiveDashboard />;
      case "MY_WORK":
        return <MyWork />;
      case "AUDIT_UNIVERSE":
        return <AuditUniverse />;
      case "REAL_ESTATE_HUB":
        return <RealEstateAuditHub />;
      case "RERA_COMPLIANCE":
        return <ReraComplianceHub />;
      case "AUDIT_PLAN":
        return <AuditPlan />;
      case "ENGAGEMENTS":
        return <Engagements />;
      case "AI_PLANNER":
        return <AIAuditPlanner />;
      case "SAMPLING_ENGINE":
        return <SamplingEngine />;
      case "TESTING_WORKSPACE":
        return <TestingWorkspace />;
      case "EVIDENCE_VAULT":
        return <EvidenceVault />;
      case "FINDINGS_MANAGER":
        return <FindingsManager />;
      case "REPORT_STUDIO":
        return <ReportStudio />;
      case "CORRECTIVE_ACTIONS":
        return <CorrectiveActions />;
      case "CONTINUOUS_ANALYTICS":
        return <ContinuousAnalytics />;
      case "LIVE_DATA_FEEDS":
        return <LiveDataFeeds />;
      case "SOP_KNOWLEDGE_CENTER":
        return <SOPKnowledgeCenter />;
      case "PROCESS_CONTROL_LIBRARY":
        return <ProcessControlLibrary />;
      case "ADMINISTRATION":
        return <Administration />;
      default:
        return <ExecutiveDashboard />;
    }
  };

  return (
    <div className="audit-module-root w-full" data-audit-mode={theme}>
      {/* Compact Workspace Utility Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-soft-text">
            <ShieldCheck className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-heading">
                Chandak Audit Lens
              </span>
              <span className="text-xs text-muted">/ {SECTION_LABELS[activeTab]}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
              <span>{authContext.roleName}</span>
              <span>•</span>
              <span>{scopeLabel}</span>
            </div>
          </div>
        </div>

        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto">
          <select
            aria-label="Filter Department"
            value={selectedDepartmentId}
            onChange={(e) => setSelectedDepartmentId(e.target.value)}
            className="filter-select w-full min-w-0 max-w-full text-xs sm:w-auto sm:max-w-[210px]"
          >
            <option value="ALL">All Permitted Depts ({departments.length})</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Project"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="filter-select w-full min-w-0 max-w-full text-xs sm:w-auto sm:max-w-[210px]"
          >
            <option value="ALL">All Permitted Projects ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-secondary btn-sm min-h-11 sm:min-h-9"
            onClick={() => setIsCommandPaletteOpen(true)}
          >
            <Search className="h-3.5 w-3.5" aria-hidden />
            <span>Search</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm min-h-11 sm:min-h-9"
            onClick={() => setIsQuickActionOpen(true)}
          >
            <Zap className="h-3.5 w-3.5" aria-hidden />
            <span>Quick</span>
          </button>

          <button
            type="button"
            className="btn btn-primary btn-sm min-h-11 sm:min-h-9"
            onClick={() => setIsCopilotOpen(!isCopilotOpen)}
          >
            <Bot className="h-3.5 w-3.5" aria-hidden />
            <span>AI Copilot</span>
          </button>

          {hasAuditPermission("AUDIT_SETTINGS") && (
            <Link
              href="/audit/settings/rbac"
              className="btn btn-secondary btn-sm min-h-11 sm:min-h-9"
            >
              <Key className="h-3.5 w-3.5" aria-hidden />
              <span>Access &amp; Roles</span>
            </Link>
          )}
        </div>
      </div>

      {/* Active Audit Module */}
      <div className="min-w-0">{renderModule()}</div>

      {/* Global Overlays */}
      <CommandPalette />
      <QuickActionModal isOpen={isQuickActionOpen} onClose={() => setIsQuickActionOpen(false)} />
      <SystemHealthModal isOpen={isSystemHealthOpen} onClose={() => setIsSystemHealthOpen(false)} />
      <CalculationInspectorModal
        isOpen={isFormulaInspectorOpen}
        onClose={() => setIsFormulaInspectorOpen(false)}
        defaultFormula={formulaInspectorDefault}
      />
      <ChandakAICopilot />
      <AuditRecordModal />
      <ToastContainer />
    </div>
  );
}

export default function AuditWorkspaceShell({
  initialBootstrap,
  initialTab = "EXECUTIVE_DASHBOARD",
}: {
  initialBootstrap: AuditBootstrapPayload;
  initialTab?: NavigationTab;
}) {
  const { isLight } = useTheme();
  return (
    <AuditProvider
      initialBootstrap={initialBootstrap}
      initialTab={initialTab}
      portalThemeMode={isLight ? "light" : "dark"}
    >
      <React.Suspense fallback={null}>
        <AuditInnerShell />
      </React.Suspense>
    </AuditProvider>
  );
}
