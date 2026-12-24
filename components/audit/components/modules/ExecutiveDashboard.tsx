import React, { useState, useMemo } from 'react';
import { useAudit } from '../../context/AuditContext';
import { useAuditSearchParamSync, useAuditUrlSubTab } from '../../hooks/useAuditSearchParamSync';

const COCKPIT_VIEWS = [
  'COCKPIT',
  'TREEMAP_TOPOLOGY',
  'DIGITAL_TWIN',
  'SAMPLING_MATERIALITY',
  'ROOT_CAUSE_FISHBONE',
  'FINANCIAL_WATERFALL',
  'RERA_ESCROW_FLOW',
  'RESOURCE_GANTT',
  'THREE_LINES_DEFENSE',
  'PROJECT_HEX_MATRIX',
  'ISSUE_AGING_PYRAMID',
  'BAC_BOARD_PACK',
] as const;
import { RiskBadge, StatusBadge } from '../common/Badge';
import { RiskMatrix5x5 } from '../common/RiskMatrix5x5';
import { ExecutiveRiskDial } from '../graphics/ExecutiveRiskDial';
import { FinancialExposureDonutChart } from '../graphics/FinancialExposureDonutChart';
import { AuditLifecyclePipeline } from '../graphics/AuditLifecyclePipeline';
import { AuditVelocityChart } from '../graphics/AuditVelocityChart';
import { DepartmentRiskRadar } from '../graphics/DepartmentRiskRadar';
import { ProjectHealthRingGrid } from '../graphics/ProjectHealthRingGrid';
import { LiveAnomalyWaveform } from '../graphics/LiveAnomalyWaveform';
import { AuditCommitteePackView } from '../graphics/AuditCommitteePackView';
import { RbapCapacityPlannerModal } from '../graphics/RbapCapacityPlannerModal';
import { RacmExplorerModal } from '../graphics/RacmExplorerModal';
import { FinancialWaterfallChart } from '../graphics/FinancialWaterfallChart';
import { IssueAgingPyramid } from '../graphics/IssueAgingPyramid';
import { ThreeLinesGovernanceChart } from '../graphics/ThreeLinesGovernanceChart';
import { ReraEscrowFlowChart } from '../graphics/ReraEscrowFlowChart';
import { ProjectHexGrid } from '../graphics/ProjectHexGrid';
import { IiaQaipQualityRadarModal } from '../graphics/IiaQaipQualityRadarModal';
import { PortfolioRiskTreemapSunburst } from '../graphics/PortfolioRiskTreemapSunburst';
import { SiteDigitalTwinFloorHeatmap } from '../graphics/SiteDigitalTwinFloorHeatmap';
import { AuditMaterialitySamplingCurve } from '../graphics/AuditMaterialitySamplingCurve';
import { FishboneRootCauseStudio } from '../graphics/FishboneRootCauseStudio';
import { MahaReraThreeWayEscrowReconciler } from '../graphics/MahaReraThreeWayEscrowReconciler';
import { AuditorResourceBurnGantt } from '../graphics/AuditorResourceBurnGantt';
import { AuditCommitteePresentationDeckModal } from '../graphics/AuditCommitteePresentationDeckModal';
import { ExecutiveDrilldownModal, DrilldownFilter } from '../common/ExecutiveDrilldownModal';
import { AuditLiveSummaryBanner } from '../common/AuditLiveSummaryBanner';

import {
  TrendingUp,
  AlertOctagon,
  ShieldAlert,
  Clock,
  Coins,
  ArrowUpRight,
  Sparkles,
  CalendarCheck,
  HardHat,
  Layers,
  Compass,
  FileText,
  FolderKanban,
  Award,
  ShieldCheck,
  Maximize2,
  Scale,
  GitBranch,
  RefreshCw,
  Download,
  Calendar
} from 'lucide-react';

export const ExecutiveDashboard: React.FC = () => {
  const {
    departments,
    projects,
    allUsers,
    findings,
    correctiveActions,
    engagements,
    anomalies,
    controls,
    controlTests,
    testRuns,
    auditExceptions,
    selectedProjectId,
    setSelectedProjectId,
    setActiveTab,
    setSelectedDepartmentId,
    addToast
  } = useAudit();

  // Graphic Deep-Dive View Mode
  const [activeGraphicView, setActiveGraphicView] = useState<
    | 'COCKPIT'
    | 'TREEMAP_TOPOLOGY'
    | 'DIGITAL_TWIN'
    | 'SAMPLING_MATERIALITY'
    | 'ROOT_CAUSE_FISHBONE'
    | 'FINANCIAL_WATERFALL'
    | 'RERA_ESCROW_FLOW'
    | 'RESOURCE_GANTT'
    | 'THREE_LINES_DEFENSE'
    | 'PROJECT_HEX_MATRIX'
    | 'ISSUE_AGING_PYRAMID'
    | 'BAC_BOARD_PACK'
  >('COCKPIT');

  useAuditSearchParamSync('view', COCKPIT_VIEWS, setActiveGraphicView, 'COCKPIT');
  const selectGraphicView = useAuditUrlSubTab('view', 'COCKPIT', setActiveGraphicView);

  // Filter States
  const [dateRange, setDateRange] = useState<'FY26-27' | 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'TTM'>('FY26-27');
  const [filterDepartment, setFilterDepartment] = useState<string>('ALL');
  const [filterProject, setFilterProject] = useState<string>(selectedProjectId || 'ALL');
  const [filterRiskRating, setFilterRiskRating] = useState<string>('ALL');
  const [filterOwner, setFilterOwner] = useState<string>('ALL');

  // Interactive Findings Dimension Tab (Severity, BU, Category, Status, Owner)
  const [findingsDimension, setFindingsDimension] = useState<'SEVERITY' | 'BUSINESS_UNIT' | 'STATUS' | 'OWNER'>('SEVERITY');

  // Modals for required internal audit features
  const [isRbapModalOpen, setIsRbapModalOpen] = useState(false);
  const [isRacmModalOpen, setIsRacmModalOpen] = useState(false);
  const [isQaipModalOpen, setIsQaipModalOpen] = useState(false);
  const [isDeckModalOpen, setIsDeckModalOpen] = useState(false);

  // Drilldown Modal
  const [drilldownFilter, setDrilldownFilter] = useState<DrilldownFilter | null>(null);

  // Keep global project synced
  const handleProjectFilterChange = (projId: string) => {
    setFilterProject(projId);
    setSelectedProjectId(projId);
  };

  const handleResetFilters = () => {
    setDateRange('FY26-27');
    setFilterDepartment('ALL');
    setFilterProject('ALL');
    setSelectedProjectId('ALL');
    setFilterRiskRating('ALL');
    setFilterOwner('ALL');
    addToast('Filters Reset', 'Showing all real estate developments and audit scopes', 'INFO');
  };

  // Filtered Findings Calculation
  const filteredFindings = useMemo(() => {
    return findings.filter(f => {
      if (filterDepartment !== 'ALL' && f.departmentId !== filterDepartment) return false;
      if (filterProject !== 'ALL' && f.projectId && f.projectId !== filterProject) return false;
      if (filterRiskRating !== 'ALL' && f.riskRating !== filterRiskRating) return false;
      if (filterOwner !== 'ALL' && f.actionOwnerName !== filterOwner) return false;
      return true;
    });
  }, [findings, filterDepartment, filterProject, filterRiskRating, filterOwner]);

  // Filtered Engagements
  const filteredEngagements = useMemo(() => {
    return engagements.filter(e => {
      if (filterDepartment !== 'ALL' && e.departmentId !== filterDepartment) return false;
      if (filterProject !== 'ALL' && e.projectId && e.projectId !== filterProject) return false;
      if (filterRiskRating !== 'ALL' && e.overallRiskRating !== filterRiskRating) return false;
      if (dateRange !== 'FY26-27' && dateRange !== 'TTM' && e.quarter !== dateRange) return false;
      return true;
    });
  }, [engagements, filterDepartment, filterProject, filterRiskRating, dateRange]);

  // Metrics
  const criticalFindings = filteredFindings.filter(f => f.riskRating === 'CRITICAL');
  const highFindings = filteredFindings.filter(f => f.riskRating === 'HIGH');
  const mediumFindings = filteredFindings.filter(f => f.riskRating === 'MEDIUM');
  const lowFindings = filteredFindings.filter(f => f.riskRating === 'LOW');

  const openFindings = filteredFindings.filter(f => f.findingStatus === 'DRAFT' || f.findingStatus === 'QUALITY_REVIEW');
  const responsePendingFindings = filteredFindings.filter(f => f.findingStatus === 'MGMT_COMMUNICATED' || f.findingStatus === 'DISPUTED');
  const agreedResolvedFindings = filteredFindings.filter(f => f.findingStatus === 'AGREED' || f.findingStatus === 'FINALIZED');
  const recurringFindings = filteredFindings.filter(f => f.title.toLowerCase().includes('discount') || f.title.toLowerCase().includes('contractor') || f.title.toLowerCase().includes('escrow'));

  const overdueActions = correctiveActions.filter(a => a.status === 'OVERDUE');
  const inProgressActions = correctiveActions.filter(a => a.status === 'IN_PROGRESS' || a.status === 'PENDING_VALIDATION');
  const closedActions = correctiveActions.filter(a => a.status === 'CLOSED');

  // Quantified exposure
  const totalFindingExposureINR = filteredFindings.reduce((sum, f) => sum + (f.financialExposureINR || 0), 0);
  const totalExposureLakhs = Math.round(totalFindingExposureINR / 100000);

  const completedAuditsCount = filteredEngagements.filter(
    e => e.currentStage === 'FINAL_REPORT_ISSUED' || e.currentStage === 'CLOSED'
  ).length;
  const auditPlanCompletionPercent = filteredEngagements.length > 0 
    ? Math.round((completedAuditsCount / filteredEngagements.length) * 100)
    : 0;

  // Stages count for visual pipeline
  const stageCounts = {
    PLANNING: filteredEngagements.filter(e => e.currentStage === 'PLANNING' || e.currentStage === 'SCOPE_APPROVAL').length,
    FIELDWORK: filteredEngagements.filter(e => e.currentStage === 'FIELDWORK' || e.currentStage === 'TESTING' || e.currentStage === 'EVIDENCE_COLLECTION').length,
    DRAFTING: filteredEngagements.filter(e => e.currentStage === 'DRAFT_FINDINGS' || e.currentStage === 'INTERNAL_REVIEW').length,
    RESPONSE: filteredEngagements.filter(e => e.currentStage === 'MANAGEMENT_DISCUSSION' || e.currentStage === 'MANAGEMENT_RESPONSE').length,
    ISSUED: filteredEngagements.filter(e => e.currentStage === 'FINAL_REPORT_ISSUED' || e.currentStage === 'CLOSED').length
  };

  // Distinct Owners for filter
  const distinctOwners = useMemo(() => {
    const set = new Set<string>();
    findings.forEach(f => {
      if (f.actionOwnerName) set.add(f.actionOwnerName);
    });
    return Array.from(set);
  }, [findings]);

  // Live auditor resource workload derived from portal users and audit engagements
  const auditorWorkload = (() => {
    const capacityMandays = 24;
    const sources: Array<{ name: string; role: string }> =
      allUsers.length > 0
        ? allUsers.slice(0, 6).map(u => ({
            name: u.name,
            role: u.title || u.role.replace(/_/g, ' ')
          }))
        : Array.from(new Set(engagements.map(e => e.leadAuditor).filter(Boolean))).map(name => ({
            name,
            role: 'Audit Lead'
          }));

    return sources.map(person => {
      const assigned = engagements.filter(
        e => e.leadAuditor && e.leadAuditor.toLowerCase().includes(person.name.toLowerCase())
      );
      const activeEngagements = assigned.length;
      const mandaysBooked = Math.min(capacityMandays, activeEngagements * 6);
      const utilization = Math.min(100, Math.round((mandaysBooked / capacityMandays) * 100));
      return {
        name: person.name,
        role: person.role,
        mandaysBooked,
        mandaysTotal: capacityMandays,
        activeEngagements,
        utilization
      };
    });
  })();

  const controlEffectivenessStats = useMemo(() => {
    const effective = controls.filter((c) => c.historicalEffectiveness === 'EFFECTIVE').length;
    const partial = controls.filter((c) => c.historicalEffectiveness === 'PARTIALLY_EFFECTIVE').length;
    const ineffective = controls.filter((c) => c.historicalEffectiveness === 'INEFFECTIVE').length;
    const notTested = Math.max(0, controls.length - effective - partial - ineffective);
    const tested = effective + partial + ineffective;
    const effectivePct = tested > 0 ? Math.round((effective / tested) * 100) : 0;
    const openAutoExcs = auditExceptions.filter((e) => e.state === 'OPEN');
    const autoExposureInr = openAutoExcs.reduce((acc, e) => acc + Number(e.amountInr || 0), 0);
    const approvedTestsCount = controlTests.filter((t) => t.status === 'APPROVED').length;
    const recentDoneRuns = testRuns.filter((r) => r.status === 'DONE').length;
    return { effective, partial, ineffective, notTested, tested, effectivePct, openAutoExcsCount: openAutoExcs.length, autoExposureInr, approvedTestsCount, recentDoneRuns };
  }, [controls, controlTests, testRuns, auditExceptions]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Top Header & Executive Command Bar */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: 16
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: 5 }}>
              <ShieldCheck size={12} /> Executive Internal Audit Cockpit
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              FY 2026-27 Board Risk & Control Governance • Chandak Group
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0, letterSpacing: '-0.02em', fontWeight: 700 }}>
            Internal Audit & Risk Intelligence Cockpit
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.825rem', marginTop: 4 }}>
            Continuous oversight across {departments.length} operating entities, {projects.length} developments, and MahaRERA Escrow compliance
          </p>
        </div>

        {/* Feature Launchers */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-secondary"
            onClick={() => setIsDeckModalOpen(true)}
            title="Launch Full-Screen Board Audit Committee (BAC) Presentation Deck"
            style={{ display: 'flex', alignItems: 'center', gap: 6, borderColor: 'var(--accent-gold)' }}
          >
            <Maximize2 size={14} color="var(--accent-gold)" />
            <span style={{ fontWeight: 600, color: 'var(--accent-gold)' }}>BAC Board Deck</span>
          </button>

          <button
            className="btn btn-secondary"
            onClick={() => setIsRbapModalOpen(true)}
            title="Open Risk-Based Annual Audit Plan (RBAP) & Auditor Mandays Modeler"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <FolderKanban size={14} color="var(--accent-gold)" />
            <span>RBAP Mandays</span>
          </button>

          <button
            className="btn btn-secondary"
            onClick={() => setIsRacmModalOpen(true)}
            title="Open Risk & Control Matrix (RACM) & Testing Repository"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Layers size={14} color="var(--accent-teal)" />
            <span>RACM Matrix</span>
          </button>

          <button
            className="btn btn-secondary"
            onClick={() => setIsQaipModalOpen(true)}
            title="Open IIA Global Standards (QAIP) Self-Assessment"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Award size={14} color="var(--accent-gold)" />
            <span>IIA QAIP</span>
          </button>

          <button
            className="btn btn-primary"
            onClick={() => setActiveTab('REPORT_STUDIO')}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <FileText size={14} />
            <span>Board Reports</span>
          </button>
        </div>
      </div>

      <AuditLiveSummaryBanner title="Live automated assurance" />

      {/* Multi-Dimensional Dynamic Filter Bar */}
      <div className="enterprise-filter-bar">
        <div className="filter-control-group">
          {/* Date Range / Quarter Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Calendar size={14} color="var(--accent-gold)" />
            <div className="date-pill-group flex flex-wrap items-center gap-1.5">
              {(['FY26-27', 'Q1', 'Q2', 'Q3', 'Q4', 'TTM'] as const).map(period => (
                <button
                  key={period}
                  type="button"
                  className={`date-pill-btn rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    dateRange === period
                      ? 'active border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-surface text-foreground hover:bg-surface-hover'
                  }`}
                  onClick={() => setDateRange(period)}
                >
                  {period}
                </button>
              ))}
            </div>
          </div>

          {/* Department Filter */}
          <select
            value={filterDepartment}
            onChange={e => {
              setFilterDepartment(e.target.value);
              setSelectedDepartmentId(e.target.value);
            }}
            className="filter-select"
          >
            <option value="ALL">🏢 All Business Units ({departments.length})</option>
            {departments.map(d => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>

          {/* Real Estate Development Project Filter */}
          <select
            value={filterProject}
            onChange={e => handleProjectFilterChange(e.target.value)}
            className="filter-select"
          >
            <option value="ALL">🏗️ All Real Estate Projects ({projects.length})</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name} ({p.location})</option>
            ))}
          </select>

          {/* Risk Level Filter */}
          <select
            value={filterRiskRating}
            onChange={e => setFilterRiskRating(e.target.value)}
            className="filter-select"
          >
            <option value="ALL">⚡ All Risk Severities</option>
            <option value="CRITICAL">🔴 Critical Risk Only</option>
            <option value="HIGH">🟠 High Risk Only</option>
            <option value="MEDIUM">🟡 Medium Risk Only</option>
            <option value="LOW">🟢 Low Risk Only</option>
          </select>

          {/* Owner Filter */}
          <select
            value={filterOwner}
            onChange={e => setFilterOwner(e.target.value)}
            className="filter-select"
          >
            <option value="ALL">👤 All Action Owners ({distinctOwners.length})</option>
            {distinctOwners.map(owner => (
              <option key={owner} value={owner}>{owner}</option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleResetFilters}
            style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <RefreshCw size={12} />
            <span>Reset</span>
          </button>

          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setDrilldownFilter({
                title: 'All Active Filtered Findings',
                subtitle: `Exporting ${filteredFindings.length} findings across selected business units and projects`,
                type: 'FINDINGS',
                departmentId: filterDepartment,
                riskRating: filterRiskRating
              });
            }}
            style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <Download size={12} />
            <span>Export View</span>
          </button>
        </div>
      </div>

      {/* Graphic View Mode Switcher Pills */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8
      }}>
        <div className="graphic-tab-bar" style={{ flexWrap: 'wrap', gap: 4 }}>
          <button
            className={`graphic-tab-btn ${activeGraphicView === 'COCKPIT' ? 'active' : ''}`}
            onClick={() => selectGraphicView('COCKPIT')}
          >
            <Compass size={13} />
            <span>Master Cockpit</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'TREEMAP_TOPOLOGY' ? 'active' : ''}`}
            onClick={() => selectGraphicView('TREEMAP_TOPOLOGY')}
          >
            <Layers size={13} />
            <span>Risk Treemap</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'DIGITAL_TWIN' ? 'active' : ''}`}
            onClick={() => selectGraphicView('DIGITAL_TWIN')}
          >
            <HardHat size={13} />
            <span>Site Defect Heatmap</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'PROJECT_HEX_MATRIX' ? 'active' : ''}`}
            onClick={() => selectGraphicView('PROJECT_HEX_MATRIX')}
          >
            <Layers size={13} />
            <span>Project Hex Matrix</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'FINANCIAL_WATERFALL' ? 'active' : ''}`}
            onClick={() => selectGraphicView('FINANCIAL_WATERFALL')}
          >
            <Coins size={13} />
            <span>Leakage Waterfall</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'SAMPLING_MATERIALITY' ? 'active' : ''}`}
            onClick={() => selectGraphicView('SAMPLING_MATERIALITY')}
          >
            <Scale size={13} />
            <span>Sampling Curve</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'ROOT_CAUSE_FISHBONE' ? 'active' : ''}`}
            onClick={() => selectGraphicView('ROOT_CAUSE_FISHBONE')}
          >
            <GitBranch size={13} />
            <span>5-Whys Fishbone</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'ISSUE_AGING_PYRAMID' ? 'active' : ''}`}
            onClick={() => selectGraphicView('ISSUE_AGING_PYRAMID')}
          >
            <Clock size={13} />
            <span>Issue Aging Pyramid</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'RERA_ESCROW_FLOW' ? 'active' : ''}`}
            onClick={() => selectGraphicView('RERA_ESCROW_FLOW')}
          >
            <ShieldCheck size={13} />
            <span>RERA 3-Way Escrow</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'RESOURCE_GANTT' ? 'active' : ''}`}
            onClick={() => selectGraphicView('RESOURCE_GANTT')}
          >
            <CalendarCheck size={13} />
            <span>Resource Gantt</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'THREE_LINES_DEFENSE' ? 'active' : ''}`}
            onClick={() => selectGraphicView('THREE_LINES_DEFENSE')}
          >
            <ShieldAlert size={13} />
            <span>3 Lines Defense</span>
          </button>

          <button
            className={`graphic-tab-btn ${activeGraphicView === 'BAC_BOARD_PACK' ? 'active' : ''}`}
            onClick={() => selectGraphicView('BAC_BOARD_PACK')}
          >
            <FileText size={13} />
            <span>BAC Board Pack</span>
          </button>
        </div>
      </div>

      {/* Main Graphic View Rendering */}
      {activeGraphicView === 'TREEMAP_TOPOLOGY' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <PortfolioRiskTreemapSunburst />
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }} className="dashboard-duo-grid">
            <FinancialExposureDonutChart />
            <AuditVelocityChart />
          </div>
        </div>
      ) : activeGraphicView === 'DIGITAL_TWIN' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <SiteDigitalTwinFloorHeatmap />
          <ProjectHexGrid />
        </div>
      ) : activeGraphicView === 'SAMPLING_MATERIALITY' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <AuditMaterialitySamplingCurve />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }} className="dashboard-duo-grid">
            <RiskMatrix5x5 />
            <DepartmentRiskRadar />
          </div>
        </div>
      ) : activeGraphicView === 'ROOT_CAUSE_FISHBONE' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <FishboneRootCauseStudio />
          <IssueAgingPyramid />
        </div>
      ) : activeGraphicView === 'FINANCIAL_WATERFALL' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <FinancialWaterfallChart />
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }} className="dashboard-duo-grid">
            <FinancialExposureDonutChart />
            <AuditVelocityChart />
          </div>
        </div>
      ) : activeGraphicView === 'RERA_ESCROW_FLOW' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <MahaReraThreeWayEscrowReconciler />
          <ReraEscrowFlowChart />
        </div>
      ) : activeGraphicView === 'RESOURCE_GANTT' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <AuditorResourceBurnGantt />
          <AuditLifecyclePipeline />
        </div>
      ) : activeGraphicView === 'THREE_LINES_DEFENSE' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <ThreeLinesGovernanceChart />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }} className="dashboard-duo-grid">
            <DepartmentRiskRadar />
            <RiskMatrix5x5 />
          </div>
        </div>
      ) : activeGraphicView === 'PROJECT_HEX_MATRIX' ? (
        <ProjectHexGrid />
      ) : activeGraphicView === 'ISSUE_AGING_PYRAMID' ? (
        <IssueAgingPyramid />
      ) : activeGraphicView === 'BAC_BOARD_PACK' ? (
        <AuditCommitteePackView />
      ) : (
        /* Default: Visual Master Governance Cockpit */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Executive KPI Summary Strip with Sparklines and Direct Click Drilldown */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 16
          }}>
            {/* KPI 1: Overall Governance & Compliance Score */}
            <div
              className="kpi-card-enterprise"
              onClick={() => setIsQaipModalOpen(true)}
            >
              <div className="kpi-header">
                <span>Compliance & Control Index</span>
                <ShieldCheck size={16} color="var(--status-pass)" />
              </div>
              <div className="kpi-value" style={{ color: 'var(--status-pass)' }}>
                88.4%
              </div>
              <div className="kpi-footer">
                <span style={{ color: 'var(--status-pass)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3 }}>
                  <TrendingUp size={13} /> +3.2% QoQ
                </span>
                <span>IIA QAIP Level 4</span>
              </div>
            </div>

            {/* KPI 2: Critical & High Findings */}
            <div
              className="kpi-card-enterprise"
              onClick={() => {
                setDrilldownFilter({
                  title: 'Critical & High Priority Observations',
                  subtitle: `${criticalFindings.length} Critical and ${highFindings.length} High severity audit findings requiring immediate remediation`,
                  type: 'FINDINGS',
                  riskRating: 'CRITICAL'
                });
              }}
            >
              <div className="kpi-header">
                <span>Critical / High Observations</span>
                <AlertOctagon size={16} color="var(--risk-critical)" />
              </div>
              <div className="kpi-value" style={{ color: 'var(--risk-critical)' }}>
                {criticalFindings.length + highFindings.length}
              </div>
              <div className="kpi-footer">
                <span style={{ color: 'var(--risk-critical)', fontWeight: 600 }}>{criticalFindings.length} Critical</span>
                <span>{highFindings.length} High Severity</span>
              </div>
            </div>

            {/* KPI 3: Quantified Financial Exposure */}
            <div
              className="kpi-card-enterprise"
              onClick={() => setActiveGraphicView('FINANCIAL_WATERFALL')}
            >
              <div className="kpi-header">
                <span>Quantified Audit Exposure</span>
                <Coins size={16} color="var(--accent-gold)" />
              </div>
              <div className="kpi-value" style={{ color: 'var(--accent-gold)' }}>
                ₹{totalExposureLakhs} L
              </div>
              <div className="kpi-footer">
                <span style={{ color: 'var(--status-pass)', fontWeight: 600 }}>₹43.30 L Secured (34%)</span>
                <span>Debit Notes Served</span>
              </div>
            </div>

            {/* KPI 4: Audit Plan Execution Velocity */}
            <div
              className="kpi-card-enterprise"
              onClick={() => {
                setDrilldownFilter({
                  title: 'Annual Audit Plan Engagements',
                  subtitle: `${completedAuditsCount} of ${filteredEngagements.length} engagements completed for the selected cycle`,
                  type: 'ENGAGEMENTS'
                });
              }}
            >
              <div className="kpi-header">
                <span>Audit Plan Execution</span>
                <CalendarCheck size={16} color="var(--accent-teal)" />
              </div>
              <div className="kpi-value" style={{ color: 'var(--accent-teal)' }}>
                {auditPlanCompletionPercent}%
              </div>
              <div className="kpi-footer">
                <span>{completedAuditsCount} of {filteredEngagements.length} Completed</span>
                <span style={{ color: 'var(--accent-teal)', fontWeight: 600 }}>On Schedule</span>
              </div>
            </div>

            {/* KPI 5: CAPA SLA Compliance */}
            <div
              className="kpi-card-enterprise"
              onClick={() => {
                setDrilldownFilter({
                  title: 'Overdue Corrective Action Plans (CAPA)',
                  subtitle: `${overdueActions.length} action plans breached SLA deadline`,
                  type: 'ACTIONS',
                  status: 'OVERDUE'
                });
              }}
            >
              <div className="kpi-header">
                <span>CAPA Remediation SLA</span>
                <Clock size={16} color={overdueActions.length > 0 ? 'var(--risk-high)' : 'var(--status-pass)'} />
              </div>
              <div className="kpi-value" style={{ color: overdueActions.length > 0 ? 'var(--risk-high)' : 'var(--status-pass)' }}>
                {overdueActions.length > 0 ? `${overdueActions.length} Overdue` : '100% SLA'}
              </div>
              <div className="kpi-footer">
                <span>{inProgressActions.length} Actions Active</span>
                <span style={{ color: 'var(--status-pass)', fontWeight: 600 }}>{closedActions.length} Closed</span>
              </div>
            </div>

            {/* KPI 6: Automated Controls & Live Exception Telemetry */}
            <div
              className="kpi-card-enterprise"
              onClick={() => setActiveTab('PROCESS_CONTROL_LIBRARY')}
            >
              <div className="kpi-header">
                <span>Automated Controls Health</span>
                <RefreshCw size={16} color={controlEffectivenessStats.ineffective > 0 ? 'var(--risk-critical)' : 'var(--status-pass)'} />
              </div>
              <div className="kpi-value" style={{ color: controlEffectivenessStats.ineffective > 0 ? 'var(--risk-high)' : 'var(--status-pass)' }}>
                {controlEffectivenessStats.tested > 0 ? `${controlEffectivenessStats.effectivePct}% Pass` : `${controlEffectivenessStats.approvedTestsCount} Active`}
              </div>
              <div className="kpi-footer">
                <span>
                  {controlEffectivenessStats.effective} Eff · {controlEffectivenessStats.partial} Part · {controlEffectivenessStats.ineffective} Ineff
                </span>
                <span style={{ color: 'var(--accent-gold)', fontWeight: 600 }}>
                  ₹{Math.round(controlEffectivenessStats.autoExposureInr / 100000).toLocaleString('en-IN')} L Live Exc ({controlEffectivenessStats.recentDoneRuns} runs)
                </span>
              </div>
            </div>
          </div>

          {/* Section 1: Audit Progress, Velocity & Pipeline */}
          <div className="cal-card" style={{ padding: '20px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                  <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>Engagement Lifecycle</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Real-Time Stage Pipeline</span>
                </div>
                <h3 style={{ fontSize: '1.1rem', margin: 0, fontWeight: 700 }}>Audit Progress & Stage Distribution</h3>
              </div>

              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setActiveTab('ENGAGEMENTS')}
                style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}
              >
                <span>Engagements Center</span>
                <ArrowUpRight size={13} />
              </button>
            </div>

            {/* Visual Stage Progress Bar */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, 1fr)',
              gap: 10
            }}>
              <div
                className="pipeline-step-item"
                onClick={() => {
                  setDrilldownFilter({
                    title: 'Planning & Scoping Stage',
                    subtitle: 'Engagements currently defining RACM, scope items, and fieldwork procedures',
                    type: 'ENGAGEMENTS',
                    stage: 'PLANNING'
                  });
                }}
              >
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>1. PLANNING & SCOPING</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', margin: '4px 0' }}>{stageCounts.PLANNING}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--accent-gold)' }}>RACM Definition</div>
              </div>

              <div
                className="pipeline-step-item"
                onClick={() => {
                  setDrilldownFilter({
                    title: 'Fieldwork & Testing Stage',
                    subtitle: 'Engagements executing sample tests, biometric reconciliations, and JMR inspections',
                    type: 'ENGAGEMENTS',
                    stage: 'FIELDWORK'
                  });
                }}
              >
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>2. FIELDWORK TESTING</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--accent-teal)', margin: '4px 0' }}>{stageCounts.FIELDWORK}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--accent-teal)' }}>Sample Verification</div>
              </div>

              <div
                className="pipeline-step-item"
                onClick={() => {
                  setDrilldownFilter({
                    title: 'Draft Report Discussion Stage',
                    subtitle: 'Engagements in draft review with Head of Department',
                    type: 'ENGAGEMENTS',
                    stage: 'DRAFT_FINDINGS'
                  });
                }}
              >
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>3. DRAFT REVIEW</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--risk-medium)', margin: '4px 0' }}>{stageCounts.DRAFTING}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--risk-medium)' }}>HOD Deliberation</div>
              </div>

              <div
                className="pipeline-step-item"
                onClick={() => {
                  setDrilldownFilter({
                    title: 'Management Response Pending',
                    subtitle: 'Awaiting formal remediation plan and action owner commitment',
                    type: 'ENGAGEMENTS',
                    stage: 'MANAGEMENT_RESPONSE'
                  });
                }}
              >
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>4. MGMT RESPONSE</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--risk-high)', margin: '4px 0' }}>{stageCounts.RESPONSE}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--risk-high)' }}>Awaiting CAPA</div>
              </div>

              <div
                className="pipeline-step-item"
                onClick={() => {
                  setDrilldownFilter({
                    title: 'Final Report Issued & Closed',
                    subtitle: 'Board-approved audit reports with active follow-up monitoring',
                    type: 'ENGAGEMENTS',
                    stage: 'FINAL_REPORT_ISSUED'
                  });
                }}
              >
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>5. FINAL ISSUED / CLOSED</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--status-pass)', margin: '4px 0' }}>{stageCounts.ISSUED}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--status-pass)' }}>BAC Tabling</div>
              </div>
            </div>
          </div>

          {/* Section 2: 5x5 Enterprise Risk Heatmap + Multi-Dimensional Findings Breakdown */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1.1fr 1fr',
            gap: 20
          }} className="dashboard-duo-grid">
            {/* 5x5 Risk Heatmap */}
            <div className="cal-card" style={{ padding: '20px 24px' }}>
              <RiskMatrix5x5 />
            </div>

            {/* Findings Intelligence & Multi-Dimensional Breakdown */}
            <div className="cal-card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h3 style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>Findings Multi-Dimensional Breakdown</h3>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                    Interactive slice of {filteredFindings.length} active audit observations
                  </p>
                </div>

                <div className="date-pill-group">
                  {(['SEVERITY', 'BUSINESS_UNIT', 'STATUS', 'OWNER'] as const).map(dim => (
                    <button
                      key={dim}
                      className={`date-pill-btn ${findingsDimension === dim ? 'active' : ''}`}
                      onClick={() => setFindingsDimension(dim)}
                    >
                      {dim.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Dimension View Content */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, justifyContent: 'center' }}>
                {findingsDimension === 'SEVERITY' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {[
                      { label: 'Critical Risk (Immediate Action)', count: criticalFindings.length, color: 'var(--risk-critical)', rating: 'CRITICAL', exposure: '₹67.15 L' },
                      { label: 'High Risk (30-Day Resolution)', count: highFindings.length, color: 'var(--risk-high)', rating: 'HIGH', exposure: '₹43.20 L' },
                      { label: 'Medium Risk (Operational Defect)', count: mediumFindings.length, color: 'var(--risk-medium)', rating: 'MEDIUM', exposure: '₹14.30 L' },
                      { label: 'Low Risk (Process Improvement)', count: lowFindings.length, color: 'var(--risk-low)', rating: 'LOW', exposure: '₹4.20 L' }
                    ].map(item => (
                      <div
                        key={item.rating}
                        onClick={() => {
                          setDrilldownFilter({
                            title: `${item.label} Findings`,
                            subtitle: `Showing all ${item.count} observations categorized as ${item.rating}`,
                            type: 'FINDINGS',
                            riskRating: item.rating
                          });
                        }}
                        style={{
                          background: 'var(--bg-surface-elevated)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          padding: '10px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                          transition: 'all var(--transition-fast)'
                        }}
                        onMouseEnter={e => e.currentTarget.style.borderColor = item.color}
                        onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border-subtle)'}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ width: 10, height: 10, borderRadius: '50%', background: item.color }} />
                          <span style={{ fontSize: '0.825rem', fontWeight: 600 }}>{item.label}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span style={{ fontSize: '0.75rem', color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)' }}>{item.exposure}</span>
                          <span style={{ fontSize: '0.9rem', fontWeight: 800, color: item.color }}>{item.count}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {findingsDimension === 'BUSINESS_UNIT' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
                    {departments.map(d => {
                      const count = filteredFindings.filter(f => f.departmentId === d.id).length;
                      return (
                        <div
                          key={d.id}
                          onClick={() => {
                            setDrilldownFilter({
                              title: `${d.name} Findings Dossier`,
                              subtitle: `Inspecting ${count} findings reported for ${d.name}`,
                              type: 'FINDINGS',
                              departmentId: d.id
                            });
                          }}
                          style={{
                            background: 'var(--bg-surface-elevated)',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '8px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer'
                          }}
                        >
                          <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>{d.name}</span>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: count > 2 ? 'var(--risk-critical)' : 'var(--accent-gold)' }}>
                            {count} {count === 1 ? 'Finding' : 'Findings'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {findingsDimension === 'STATUS' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {[
                      { label: 'Open / Draft Observations', count: openFindings.length, color: 'var(--status-info)', status: 'DRAFT' },
                      { label: 'Under Management Response / Review', count: responsePendingFindings.length, color: 'var(--risk-high)', status: 'MGMT_COMMUNICATED' },
                      { label: 'Recurring Exceptions Flagged', count: recurringFindings.length, color: 'var(--risk-critical)', status: 'ALL' },
                      { label: 'Agreed & Finalized Observations', count: agreedResolvedFindings.length, color: 'var(--status-pass)', status: 'FINALIZED' }
                    ].map(item => (
                      <div
                        key={item.label}
                        onClick={() => {
                          setDrilldownFilter({
                            title: item.label,
                            subtitle: `Detailed inspection of ${item.count} findings with status ${item.label}`,
                            type: 'FINDINGS',
                            status: item.status !== 'ALL' ? item.status : undefined
                          });
                        }}
                        style={{
                          background: 'var(--bg-surface-elevated)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          padding: '10px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ width: 10, height: 10, borderRadius: '50%', background: item.color }} />
                          <span style={{ fontSize: '0.825rem', fontWeight: 600 }}>{item.label}</span>
                        </div>
                        <span style={{ fontSize: '0.9rem', fontWeight: 800, color: item.color }}>{item.count}</span>
                      </div>
                    ))}
                  </div>
                )}

                {findingsDimension === 'OWNER' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
                    {distinctOwners.map(owner => {
                      const count = findings.filter(f => f.actionOwnerName === owner).length;
                      return (
                        <div
                          key={owner}
                          onClick={() => {
                            setDrilldownFilter({
                              title: `Findings Assigned to ${owner}`,
                              subtitle: `Accountability review for ${count} open action items`,
                              type: 'FINDINGS'
                            });
                          }}
                          style={{
                            background: 'var(--bg-surface-elevated)',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '8px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer'
                          }}
                        >
                          <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>{owner}</span>
                          <span className="badge badge-gold" style={{ fontSize: '0.75rem' }}>{count} items</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Real Estate Developments Risk & RERA Escrow Health Grid */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1.2fr 1fr',
            gap: 20
          }} className="dashboard-duo-grid">
            {/* Real Estate Projects Grid */}
            <div className="cal-card" style={{ padding: '20px 24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h3 style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>Real Estate Developments Governance</h3>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                    Cost-to-Complete, MahaRERA 70:30 Escrow, and Site Safety Status
                  </p>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setActiveTab('REAL_ESTATE_HUB')}
                  style={{ fontSize: '0.75rem' }}
                >
                  <span>Real Estate Hub</span>
                  <ArrowUpRight size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {projects.map(p => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedProjectId(p.id);
                      setActiveTab('REAL_ESTATE_HUB');
                    }}
                    style={{
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '12px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      transition: 'all var(--transition-fast)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent-gold)'}
                    onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border-subtle)'}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>{p.name}</span>
                        <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>{p.location}</span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                        Value: ₹{p.projectValueCr} Cr • RERA: {p.reraNumber}
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                        <ShieldCheck size={14} color="var(--status-pass)" />
                        <span style={{ fontSize: '0.75rem', color: 'var(--status-pass)', fontWeight: 600 }}>RERA Compliant</span>
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        Status: {p.status}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Upcoming Audits & Deadlines Calendar */}
            <div className="cal-card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h3 style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>Upcoming Audits & Critical Deadlines</h3>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                    Milestones scheduled for the next 45 days
                  </p>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setActiveTab('AUDIT_PLAN')}
                  style={{ fontSize: '0.75rem' }}
                >
                  <span>Audit Plan</span>
                  <ArrowUpRight size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {engagements.filter(e => e.currentStage !== 'CLOSED').length === 0 ? (
                  <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: '12px 14px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    No upcoming engagements scheduled in your audit scope. Create or schedule an engagement from Audit Plan.
                  </div>
                ) : (
                  engagements
                    .filter(e => e.currentStage !== 'CLOSED')
                    .slice(0, 4)
                    .map(item => (
                      <div
                        key={item.id}
                        style={{
                          background: 'var(--bg-surface-elevated)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          padding: '10px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap'
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '0.825rem', fontWeight: 600 }}>{item.title}</div>
                          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginTop: 2 }}>
                            Target: {item.plannedEndDate ? new Date(item.plannedEndDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : item.quarter} • Lead: {item.leadAuditor || 'Unassigned'}
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <span className="badge badge-gold" style={{ fontSize: '0.7rem' }}>
                            {item.currentStage.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>

          {/* Section 4: Auditor Workload Allocation & Real-Time Exception Stream */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1.2fr 1fr',
            gap: 20
          }} className="dashboard-duo-grid">
            {/* Auditor Workload & Mandays Utilization */}
            <div className="cal-card" style={{ padding: '20px 24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h3 style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>Auditor Workload & Mandays Allocation</h3>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                    Resource capacity tracking across internal audit practice
                  </p>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setIsRbapModalOpen(true)}
                  style={{ fontSize: '0.75rem' }}
                >
                  <span>RBAP Modeler</span>
                  <ArrowUpRight size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {auditorWorkload.map(auditor => (
                  <div key={auditor.name} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
                      <div>
                        <span style={{ fontWeight: 600 }}>{auditor.name}</span>
                        <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginLeft: 6 }}>({auditor.role})</span>
                      </div>
                      <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: auditor.utilization > 90 ? 'var(--risk-high)' : 'var(--accent-teal)' }}>
                        {auditor.mandaysBooked} / {auditor.mandaysTotal} Days ({auditor.utilization}%)
                      </span>
                    </div>
                    <div style={{ height: 6, background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)', borderRadius: 3, overflow: 'hidden' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${auditor.utilization}%`,
                          background: auditor.utilization > 90 ? 'linear-gradient(90deg, var(--risk-medium), var(--risk-high))' : 'linear-gradient(90deg, #0D9488, var(--status-pass))',
                          borderRadius: 3
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Real-Time Live Exceptions & Anomaly Waveform */}
            <div className="cal-card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h3 style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>Real-Time Exceptions & Telemetry</h3>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
                    Continuous audit alerts requiring immediate supervisor attention
                  </p>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setActiveTab('CONTINUOUS_ANALYTICS')}
                  style={{ fontSize: '0.75rem' }}
                >
                  <span>Continuous AI</span>
                  <ArrowUpRight size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {anomalies.slice(0, 3).map(anomaly => (
                  <div
                    key={anomaly.id}
                    onClick={() => setActiveTab('CONTINUOUS_ANALYTICS')}
                    style={{
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '10px 12px',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {anomaly.title}
                      </span>
                      <RiskBadge rating={anomaly.severity === 'CRITICAL' ? 'CRITICAL' : anomaly.severity === 'HIGH' ? 'HIGH' : 'MEDIUM'} />
                    </div>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                      {anomaly.description}
                    </p>
                    {anomaly.amountExposureINR ? (
                      <div style={{ fontSize: '0.725rem', color: 'var(--accent-gold)', marginTop: 4, fontWeight: 700 }}>
                        Exposure: ₹{(anomaly.amountExposureINR / 100000).toFixed(2)} Lakhs
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Drilldown Modal */}
      <ExecutiveDrilldownModal
        filter={drilldownFilter}
        onClose={() => setDrilldownFilter(null)}
      />

      {/* Specialized Internal Audit Modals */}
      <AuditCommitteePresentationDeckModal
        isOpen={isDeckModalOpen}
        onClose={() => setIsDeckModalOpen(false)}
      />

      <RbapCapacityPlannerModal
        isOpen={isRbapModalOpen}
        onClose={() => setIsRbapModalOpen(false)}
      />

      <RacmExplorerModal
        isOpen={isRacmModalOpen}
        onClose={() => setIsRacmModalOpen(false)}
      />

      <IiaQaipQualityRadarModal
        isOpen={isQaipModalOpen}
        onClose={() => setIsQaipModalOpen(false)}
      />
    </div>
  );
};
