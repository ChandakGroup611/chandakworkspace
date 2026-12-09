"use client";
import "./design-refresh.css";

import React, { useState, useMemo, useEffect } from "react";
import { type ActiveTabType, DESIGN_ROUTE_TABS, SCREEN_TITLE } from "./designScreens";

// Pages where uploading a drawing is the main job; elsewhere the button stays but is not the purple
// main button, so each page has one main action (shared standard §6, 7 Dec 2026).
const UPLOAD_IS_MAIN_ACTION = new Set<ActiveTabType>(["MATRIX", "DRAWINGS", "TRACKER"]);
import { usePathname, useRouter } from "next/navigation";
import { 
  Compass, 
  Layers, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Upload, 
  Building2, 
  ShieldCheck, 
  FileText, 
  Users, 
  Calendar,
  Sparkles,
  Search,
  ArrowUpRight,
  TrendingUp, 
  FileSpreadsheet, 
  Activity, 
  Plus, 
  Settings2, 
  Database,
  RotateCcw,
  LineChart,
  Send,
  HelpCircle,
  BookOpen
} from "lucide-react";
import dynamic from "next/dynamic";
import { useFlashHighlight } from "@/components/ui/record";
import { AppTableSkeleton } from "@/components/ui/AppSkeleton";
import { toast } from "react-toastify";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchDrawingDetailAction } from "@/lib/actions/dmac-drawings";
import type { UploadDrawingPrefill } from "../../Design_Tracking/src/components/UploadDrawingModal";
import type { DrawingCommentItem } from "../../Design_Tracking/src/components/DrawingMarkupViewer";

const BuildingSectionMatrix = dynamic(() => import("../../Design_Tracking/src/components/BuildingSectionMatrix").then(m => m.BuildingSectionMatrix), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DmsFolderRepository = dynamic(() => import("../../Design_Tracking/src/components/DmsFolderRepository").then(m => m.DmsFolderRepository), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DmsApprovalsPage = dynamic(() => import("../../Design_Tracking/src/components/DmsApprovalsPage").then(m => m.DmsApprovalsPage), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DmsTransferView = dynamic(() => import("../../Design_Tracking/src/components/DmsTransferView").then(m => m.DmsTransferView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DmsReportsView = dynamic(() => import("../../Design_Tracking/src/components/DmsReportsView").then(m => m.DmsReportsView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DrawingCoordinationTracker = dynamic(() => import("../../Design_Tracking/src/components/DrawingCoordinationTracker").then(m => m.DrawingCoordinationTracker), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const ExpectedDeliverablesView = dynamic(() => import("../../Design_Tracking/src/components/ExpectedDeliverablesView").then(m => m.ExpectedDeliverablesView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DesignCockpitView = dynamic(() => import("../../Design_Tracking/src/components/DesignCockpitView").then(m => m.DesignCockpitView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const TenderDesignMatrix = dynamic(() => import("../../Design_Tracking/src/components/TenderDesignMatrix").then(m => m.TenderDesignMatrix), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const LiaisoningTracker = dynamic(() => import("../../Design_Tracking/src/components/LiaisoningTracker").then(m => m.LiaisoningTracker), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DrawingRegister = dynamic(() => import("../../Design_Tracking/src/components/DrawingRegister").then(m => m.DrawingRegister), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={10} />
});
const ApprovalsReviewQueue = dynamic(() => import("../../Design_Tracking/src/components/ApprovalsReviewQueue").then(m => m.ApprovalsReviewQueue), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const RevisionHistoryLogs = dynamic(() => import("../../Design_Tracking/src/components/RevisionHistoryLogs").then(m => m.RevisionHistoryLogs), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const GfcHandoverView = dynamic(() => import("../../Design_Tracking/src/components/GfcHandoverView").then(m => m.GfcHandoverView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const LiveTransmittalHandoverView = dynamic(() => import("../../Design_Tracking/src/components/LiveTransmittalHandoverView").then(m => m.LiveTransmittalHandoverView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const ApprovalChainsView = dynamic(() => import("../../Design_Tracking/src/components/ApprovalChainsView").then(m => m.ApprovalChainsView), {
  ssr: false,
});
const SlaCalendarDashboardView = dynamic(() => import("../../Design_Tracking/src/components/SlaCalendarDashboardView").then(m => m.SlaCalendarDashboardView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DesignNotificationCenterView = dynamic(() => import("../../Design_Tracking/src/components/DesignNotificationCenterView").then(m => m.DesignNotificationCenterView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const ConsultantPerformanceView = dynamic(() => import("../../Design_Tracking/src/components/ConsultantPerformanceView").then(m => m.ConsultantPerformanceView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DesignIntelligenceView = dynamic(() => import("../../Design_Tracking/src/components/DesignIntelligenceView").then(m => m.DesignIntelligenceView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DesignRfiTracker = dynamic(() => import("../../Design_Tracking/src/components/DesignRfiTracker").then(m => m.DesignRfiTracker), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const ConsultantMasterView = dynamic(() => import("../../Design_Tracking/src/components/masters/ConsultantMasterView").then(m => m.ConsultantMasterView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DesignReportsAnalytics = dynamic(() => import("../../Design_Tracking/src/components/DesignReportsAnalytics").then(m => m.DesignReportsAnalytics), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={6} />
});
const UploadDrawingModal = dynamic(() => import("../../Design_Tracking/src/components/UploadDrawingModal").then(m => m.UploadDrawingModal), {
  ssr: false
});
const ReviewApprovalModal = dynamic(() => import("../../Design_Tracking/src/components/ReviewApprovalModal").then(m => m.ReviewApprovalModal), {
  ssr: false
});
const DrawingMarkupViewer = dynamic(() => import("../../Design_Tracking/src/components/DrawingMarkupViewer").then(m => m.DrawingMarkupViewer), {
  ssr: false
});
const MastersSetupView = dynamic(() => import("../../Design_Tracking/src/components/MastersSetupView").then(m => m.MastersSetupView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DesignRbacGovernance = dynamic(() => import("../../Design_Tracking/src/components/DesignRbacGovernance").then(m => m.DesignRbacGovernance), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DesignTrashView = dynamic(() => import("../../Design_Tracking/src/components/DesignTrashView").then(m => m.DesignTrashView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
const DmsIndexGroupsMasterView = dynamic(() => import("../../Design_Tracking/src/components/DmsIndexGroupsMasterView").then(m => m.DmsIndexGroupsMasterView), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={6} />
});
const DataEntryFormsModal = dynamic(() => import("../../Design_Tracking/src/components/DataEntryFormsModal").then(m => m.DataEntryFormsModal), {
  ssr: false
});
const DesignLearningGuide = dynamic(() => import("./DesignLearningGuide"), {
  ssr: false,
  loading: () => <AppTableSkeleton rows={8} />
});
import { DesignMasterStore } from "../../Design_Tracking/src/services/designMasterStore";
import { DrawingItem, DrawingStatus, ConsultantPartner, GfcRelease } from "../../Design_Tracking/src/types";

import { fetchDesignWorkspaceUsersAction, fetchRbacPoliciesAction, fetchFullDesignTrackingState } from "@/lib/actions/designTracking";

interface DesignTrackingHostProps {
  initialSlug?: string[];
  currentUser?: {
    id: string;
    email: string;
    fullName: string;
    roleCode: string;
    isAdmin: boolean;
  };
}


// In-memory cache timestamp to prevent redundant database hydration on tab switching
let lastDesignAccessHydratedTimestamp = 0;
const DESIGN_ACCESS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes


export default function DesignTrackingHost({ initialSlug, currentUser }: DesignTrackingHostProps) {
  const pathname = usePathname() || "/design";
  const router = useRouter();

  // Set user context in master store and active_module cookie
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.cookie = "active_module=DESIGN_TRACKING; path=/; max-age=2592000; SameSite=Lax";
    }
    if (currentUser) {
      DesignMasterStore.setCurrentUser(
        currentUser.id,
        currentUser.roleCode || (currentUser.isAdmin ? "SUPER_ADMIN" : null)
      );
    }
  }, [currentUser]);

  // Force re-render when master store notifies of changes
  const [, setTick] = useState(0);
  useEffect(() => {
    return DesignMasterStore.subscribe(() => {
      setTick(t => t + 1);
    });
  }, []);

  // Hydrate full tracking state, user access list & policies from database
  useEffect(() => {
    const hydrateAccess = async () => {
      try {
        const [usersRes, policiesRes, fullStateRes] = await Promise.all([
          fetchDesignWorkspaceUsersAction(),
          fetchRbacPoliciesAction(),
          fetchFullDesignTrackingState()
        ]);

        if (fullStateRes.success && fullStateRes.data) {
          DesignMasterStore.hydrateFromDatabase(fullStateRes.data);
        }

        if (usersRes.success && usersRes.users) {
          const accessRecords = usersRes.users
            .filter(u => !!u.designAccess)
            .map(u => u.designAccess!);
          if (accessRecords.length > 0) {
            DesignMasterStore.saveBulkUserAccess(accessRecords);
          }
        }
        if (policiesRes.success && policiesRes.policies) {
          DesignMasterStore.bulkSaveRbacPolicies(policiesRes.policies);
        }
      } catch (err) {
        console.warn("Could not background hydrate design state/access/policies:", err);
      }
    };
    hydrateAccess();
  }, []);

  // Compute active tab seamlessly from URL path and initialSlug
  const activeTab = useMemo<ActiveTabType>(() => {
    // Exact path segments. Matching words anywhere in the URL sent new routes containing
    // "report", "query" or "access" to the wrong screen.
    const fromPath = (pathname || "/design").toLowerCase().split("/").filter(Boolean);
    const segs = fromPath[0] === "design" ? fromPath.slice(1) : (initialSlug || []).map((x) => x.toLowerCase());
    const first = segs[0] || "";
    if (first === "settings" && segs[1] === "rbac") return "RBAC";
    return DESIGN_ROUTE_TABS[first] || "MATRIX";
  }, [pathname, initialSlug]);

  const screenTitle = SCREEN_TITLE[activeTab] ?? "Design and Drawing";
  // Browser tab names each screen (was "Design & Drawing" on all 30 pages), 1 Dec 2026
  useEffect(() => {
    // An open design task names the tab itself (DrawingCoordinationTracker)
    if (activeTab === "TRACKER" && new URLSearchParams(window.location.search).get("task")) return;
    document.title = `${screenTitle} · Chandak Workspace`;
  }, [screenTitle, activeTab]);

  const handleTabChange = (tab: ActiveTabType) => {
    const routeMap: Record<ActiveTabType, string> = {
      MATRIX: "/design/matrix",
      BUILDING_MATRIX: "/design/building-matrix",
      DMS: "/design/dms",
      DMS_TRANSFER: "/design/dms-transfer",
      DMS_REPORTS: "/design/dms-reports",
      DMS_APPROVALS: "/design/dms-approvals",
      TRACKER: "/design/tracker",
      EXPECTED: "/design/expected",
      COCKPIT: "/design/cockpit",
      INTELLIGENCE: "/design/intelligence",
      SLA_CALENDAR: "/design/sla-calendar",
      APPROVAL_CHAINS: "/design/approval-chains",
      NOTIFICATIONS: "/design/notifications",
      CONSULTANT_PERFORMANCE: "/design/consultant-performance",
      LIAISONING: "/design/liaisoning",
      DRAWINGS: "/design/drawings",
      APPROVALS: "/design/approvals",
      REVISIONS: "/design/revisions",
      GFC_HANDOVER: "/design/handover",
      TRANSMITTALS: "/design/transmittals",
      RFIS: "/design/rfis",
      CONSULTANTS: "/design/consultants",
      PACKAGES: "/design/packages",
      SUB_PACKAGES: "/design/sub-packages",
      CATEGORIES: "/design/packages",
      SUB_PROJECTS: "/design/sub-projects",
      PROJECTS: "/design/projects",
      AUTHORITIES: "/design/authorities",
      INDEX_GROUPS: "/design/index-groups",
      TEMPLATES: "/design/templates",
      REPORTS: "/design/reports",
      RBAC: "/design/rbac",
      MASTERS: "/design/masters",
      TRASH: "/design/trash",
      LEARNING: "/design/learning"
    };
    router.push(routeMap[tab]);
  };

  // Dynamic Master Store State
  const [storeState, setStoreState] = useState(() => DesignMasterStore.getState());
  const [isDataEntryOpen, setIsDataEntryOpen] = useState(false);

  // Subscribe to DesignMasterStore for real-time live synchronization
  useEffect(() => {
    const unsubscribe = DesignMasterStore.subscribe(() => {
      setStoreState({ ...DesignMasterStore.getState() });
    });
    return unsubscribe;
  }, []);

  // Accessible Projects Scoped to Active User
  const accessibleProjects = useMemo(() => {
    return DesignMasterStore.getUserAccessibleProjects(currentUser?.id);
  }, [storeState.projects, storeState.userAccessList, currentUser?.id]);

  const isRestrictedProjectScope = accessibleProjects.length < storeState.projects.length;

  // Drawings filtered to Accessible Projects
  const accessibleDrawings = useMemo(() => {
    const allDrawings = storeState.drawings || [];
    if (!isRestrictedProjectScope) return allDrawings;
    const allowedNames = new Set(accessibleProjects.map(p => p.name.toLowerCase()));
    const allowedIds = new Set(accessibleProjects.map(p => p.id.toLowerCase()));
    return allDrawings.filter(d => 
      allowedNames.has((d.project || "").toLowerCase()) ||
      allowedIds.has((d.project || "").toLowerCase())
    );
  }, [storeState.drawings, accessibleProjects, isRestrictedProjectScope]);

  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadPrefill, setUploadPrefill] = useState<UploadDrawingPrefill | null>(null);
  const [selectedDrawingForReview, setSelectedDrawingForReview] = useState<DrawingItem | null>(null);
  const [markupViewerState, setMarkupViewerState] = useState<{
    isOpen: boolean;
    drawing: any;
    revisions: any[];
    comments: DrawingCommentItem[];
  } | null>(null);

  const { hasPermission, roleCode: liveRoleCode } = usePermissions();

  const isCurrentUserSuperAdmin = useMemo(() => {
    const codeUpper = String(liveRoleCode || currentUser?.roleCode || "").toUpperCase();
    return (
      ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(codeUpper) ||
      hasPermission("SUPER_ADMIN") ||
      hasPermission("SUPER_ADMIN_ACCESS")
    );
  }, [liveRoleCode, currentUser?.roleCode, hasPermission]);

  const isCurrentUserDesignAdmin = useMemo(() => {
    if (isCurrentUserSuperAdmin || currentUser?.isAdmin) return true;
    const roleUpper = String(currentUser?.roleCode || "").toUpperCase();
    if (roleUpper === "DESIGN_ADMIN" || roleUpper === "SUPER_ADMIN") return true;
    const access = (storeState.userAccessList || []).find((u) => u.userId === currentUser?.id);
    return access?.designRole === "DESIGN_ADMIN" || access?.designRole === "SUPER_ADMIN";
  }, [isCurrentUserSuperAdmin, currentUser?.id, currentUser?.isAdmin, currentUser?.roleCode, storeState.userAccessList]);

  const handleOpenUploadWithPrefill = (prefill?: UploadDrawingPrefill | null) => {
    setUploadPrefill(prefill || null);
    setIsUploadOpen(true);
  };

  const handleOpenReviewByRef = (drawingRef: string) => {
    const found = accessibleDrawings.find(d => d.id === drawingRef || d.code === drawingRef);
    if (found) {
      setSelectedDrawingForReview(found);
    } else {
      toast.info("Refreshing drawing list before opening review…");
      void DesignMasterStore.refreshDrawings();
    }
  };

  const handleOpenMarkupStudio = async (drawingRef: {
    id: string;
    code?: string;
    drawingNumber?: string;
    title: string;
    discipline: string;
    project?: string;
    revision?: string;
    status?: string;
  }) => {
    const lookupKey = drawingRef.id || drawingRef.code || drawingRef.drawingNumber || "";
    try {
      const res = await fetchDrawingDetailAction(lookupKey);
      if (!res.success) {
        toast.error(res.error || "Could not load drawing detail for Markup Studio.");
        return;
      }
      const dInfo = res.data.drawing;
      setMarkupViewerState({
        isOpen: true,
        drawing: {
          id: dInfo.drawing_id || drawingRef.id,
          drawingNumber: dInfo.drawing_number || drawingRef.code || drawingRef.drawingNumber || "",
          title: dInfo.title || drawingRef.title,
          discipline: dInfo.department_name || drawingRef.discipline,
          project: dInfo.project_name || drawingRef.project,
          currentStatus: dInfo.current_status || drawingRef.status,
          currentHolder: dInfo.current_holder,
          latestRevNo: dInfo.latest_rev_no ?? 0,
        },
        revisions: res.data.revisions || [],
        comments: res.data.comments || [],
      });
      return;
    } catch (err: any) {
      toast.error(err?.message || "Failed to open Markup Studio.");
    }
  };

  const handleConsultantAdded = (newC: Omit<ConsultantPartner, "id">) => {
    DesignMasterStore.addConsultant(newC);
  };

  const handleConsultantUpdated = (id: string, updates: Partial<ConsultantPartner>) => {
    DesignMasterStore.updateConsultant(id, updates);
  };

  const handleConsultantDeleted = (id: string) => {
    DesignMasterStore.deleteConsultant(id);
  };

  // Dynamic KPI Metrics derived on the fly from accessible masters
  const totalProjects = accessibleProjects.length;
  const accessibleProjectIds = useMemo(() => new Set(accessibleProjects.map(p => p.id)), [accessibleProjects]);
  const totalTowers = useMemo(() => {
    return storeState.towers.filter(t => accessibleProjectIds.has(t.projectId)).length;
  }, [storeState.towers, accessibleProjectIds]);
  const totalWorkPackages = storeState.packages.length;

  const totalReceivedPackages = useMemo(() => {
    return Object.values(storeState.packageStatuses).filter(s => {
      if (!accessibleProjectIds.has(s.projectId)) return false;
      const lower = s.status.toLowerCase();
      return lower.includes("received") || lower.includes("cleared") || lower.includes("done");
    }).length;
  }, [storeState.packageStatuses, accessibleProjectIds]);

  const totalPossiblePackageCells = totalWorkPackages * totalTowers;
  const overallDeliveryRate = totalPossiblePackageCells > 0 
    ? Math.min(100, Math.round((totalReceivedPackages / totalPossiblePackageCells) * 100))
    : 0;

  // Derived GFC releases from accessible drawings
  const gfcReleases = useMemo<GfcRelease[]>(() => {
    return accessibleDrawings
      .filter(d => d.status === "Approved (GFC)" || d.status === "Site Handed Over")
      .map((d, i) => ({
        id: `GFC-${d.code}-${i + 1}`,
        drawingId: d.id,
        drawingCode: d.code,
        drawingTitle: d.title,
        revisionNumber: d.revision,
        certifiedDate: d.approvedDate || d.submittedDate,
        // Only what was recorded (7 Dec 2026). These used to be filled with a made-up recipient,
        // contractor, "3 physical copies", "digital stamp verified" and today's date.
        siteEngineerName: "",
        contractorFirm: "",
        physicalCopiesIssued: 0,
        handoverDate: "",
        status: "Active GFC" as const
      }));
  }, [accessibleDrawings]);

  // Record standard: the drawing just registered is highlighted in the register.
  const [newDrawingId, setNewDrawingId] = useFlashHighlight();
  // The drawing is saved on the server (register + R0 submission); reload the register and highlight it.
  const handleDrawingUploaded = async (drawingRef: string) => {
    await DesignMasterStore.refreshDrawings();
    setNewDrawingId(drawingRef);
  };

  // A review step was recorded on the server; reload so every screen shows the new state.
  const handleReviewRecorded = () => {
    void DesignMasterStore.refreshDrawings();
  };

  const isAnyHostTransactionOpen = isDataEntryOpen || isUploadOpen || Boolean(selectedDrawingForReview);

  return (
    <div className="design-desk w-full flex-1 flex flex-col space-y-5 min-w-0">
      {/* Quick Data Entry Transaction Canvas */}
      {isDataEntryOpen && (
        <DataEntryFormsModal
          isOpen={isDataEntryOpen}
          onClose={() => setIsDataEntryOpen(false)}
        />
      )}

      {/* Upload Drawing Transaction Canvas */}
      {isUploadOpen && (
        <UploadDrawingModal
          isOpen={isUploadOpen}
          onClose={() => {
            setIsUploadOpen(false);
            setUploadPrefill(null);
          }}
          onDrawingUploaded={handleDrawingUploaded}
          initialPrefill={uploadPrefill}
        />
      )}

      {/* Review & GFC Stamp Working Document Canvas */}
      {selectedDrawingForReview && (
        <ReviewApprovalModal
          drawing={selectedDrawingForReview}
          isOpen={!!selectedDrawingForReview}
          onClose={() => setSelectedDrawingForReview(null)}
          onReviewRecorded={handleReviewRecorded}
          onOpenMarkupStudio={(drw) => {
            setSelectedDrawingForReview(null);
            void handleOpenMarkupStudio(drw);
          }}
        />
      )}

      {/* Shared In-Browser Vector Markup Studio & Revision Compare */}
      {markupViewerState?.isOpen && markupViewerState.drawing && (
        <DrawingMarkupViewer
          key={markupViewerState.drawing.id}
          isOpen={markupViewerState.isOpen}
          onClose={() => setMarkupViewerState(null)}
          drawing={markupViewerState.drawing}
          revisions={markupViewerState.revisions}
          initialComments={markupViewerState.comments}
          onDecisionCommitted={() => {
            setMarkupViewerState(null);
            void DesignMasterStore.refreshDrawings();
          }}
        />
      )}

      {/* Standard Module View (When No Host Transaction Canvas is Open) */}
      {!isAnyHostTransactionOpen && (
        <>
          {/* Top Header & Actions Bar */}
          {/* Stacks until xl: on tablets the open side menu left too little room and the buttons covered the title */}
          <div className="design-module-header flex flex-col xl:flex-row xl:items-center justify-between gap-3 sm:gap-4 border-b border-border pb-3 sm:pb-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden sm:flex h-10 w-10 rounded-lg bg-accent-soft text-accent-soft-text items-center justify-center border border-border-active shrink-0">
                <Compass className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="hidden sm:block text-[12.5px] text-muted mb-0.5">Design and drawing</p>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading">
                    {screenTitle}
                  </h1>
                  {isRestrictedProjectScope ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-sunken text-subtle">
                      <Building2 className="h-3 w-3" />
                      <span>Scoped: {accessibleProjects.map(p => p.name).join(", ")} ({accessibleProjects.length} Project{accessibleProjects.length > 1 ? "s" : ""})</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-sunken text-subtle">
                      <ShieldCheck className="h-3 w-3" />
                      <span>All {accessibleProjects.length} projects</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Action Buttons on Right */}
            <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
              <button
                type="button"
                onClick={() => handleTabChange("LEARNING")}
                className={`flex items-center gap-1.5 h-10 sm:h-9 px-3 rounded-[var(--radius-button)] border text-[13px] font-medium transition-colors cursor-pointer ${
                  activeTab === "LEARNING"
                    ? "bg-accent-soft border-transparent text-accent-soft-text"
                    : "border-border-active bg-surface hover:bg-surface-hover text-foreground"
                }`}
                title="View end-to-end workflow & lifecycle guide"
                aria-label="Learning & playbook"
              >
                <BookOpen className="h-3.5 w-3.5 text-accent-soft-text" />
                <span className="hidden sm:inline">Guide</span>
              </button>

              <button
                type="button"
                onClick={() => setIsDataEntryOpen(true)}
                className="flex items-center gap-1.5 h-10 sm:h-9 px-3 rounded-[var(--radius-button)] border border-border-active bg-surface hover:bg-surface-hover text-foreground text-[13px] font-medium transition-colors cursor-pointer"
                title="Open quick data entry form"
                aria-label="Quick entry"
              >
                <Plus className="h-3.5 w-3.5 text-accent-soft-text" />
                <span className="hidden sm:inline">Quick entry</span>
              </button>

              <button
                type="button"
                onClick={() => setIsUploadOpen(true)}
                className={`flex items-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-[var(--radius-button)] text-[13px] font-semibold transition-colors cursor-pointer ${
                  UPLOAD_IS_MAIN_ACTION.has(activeTab)
                    ? "bg-primary hover:bg-primary-hover text-primary-foreground"
                    : "border border-border-active bg-surface hover:bg-surface-hover text-foreground"
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload drawing</span>
              </button>
            </div>
          </div>

          {/* Tab 0: Building Section Heat Matrix */}
          {activeTab === "BUILDING_MATRIX" && (
            <BuildingSectionMatrix 
              onOpenReviewModal={(drawingId) => {
                const found = accessibleDrawings.find(
                  (d: any) => d.id === drawingId || d.code === drawingId || d.dmacId === drawingId || d.legacyDrawingId === drawingId
                );
                if (found) setSelectedDrawingForReview(found);
              }}
              onOpenUploadModal={() => setIsUploadOpen(true)}
            />
          )}

          {/* Tab DMS: Enterprise DMS Folder Repository & Split Indexing */}
          {activeTab === "DMS" && (
            <DmsFolderRepository currentUser={currentUser} />
          )}

          {/* DMS Folder & Document Transfer */}
          {activeTab === "DMS_TRANSFER" && (
            <DmsTransferView />
          )}

          {/* DMS Folders & Documents Analytics Report */}
          {activeTab === "DMS_REPORTS" && (
            <DmsReportsView />
          )}

          {/* Dedicated DMS Folder & Document Approval Page */}
          {activeTab === "DMS_APPROVALS" && (
            <DmsApprovalsPage />
          )}

          {/* Drawing Register Tracker & Design Coordination */}
          {activeTab === "TRACKER" && (
            <DrawingCoordinationTracker />
          )}

          {/* Expected Drawing Deliverables Register */}
          {activeTab === "EXPECTED" && (
            <ExpectedDeliverablesView
              onOpenUploadModal={(prefill) => handleOpenUploadWithPrefill(prefill)}
              onOpenReviewModal={(drawingId) => handleOpenReviewByRef(drawingId)}
            />
          )}

          {/* Design Management Cockpit */}
          {activeTab === "COCKPIT" && (
            <DesignCockpitView />
          )}

          {/* Design Intelligence (Release 4) */}
          {activeTab === "INTELLIGENCE" && (
            <DesignIntelligenceView />
          )}

          {/* SLA & Holiday Calendar (Release 3) */}
          {activeTab === "SLA_CALENDAR" && (
            <SlaCalendarDashboardView />
          )}

          {activeTab === "APPROVAL_CHAINS" && (
            <ApprovalChainsView />
          )}

          {/* Design Notifications (Release 3) */}
          {activeTab === "NOTIFICATIONS" && (
            <DesignNotificationCenterView />
          )}

          {/* Consultant Performance Scorecard (Release 3) */}
          {activeTab === "CONSULTANT_PERFORMANCE" && (
            <ConsultantPerformanceView />
          )}

          {/* Tab 1: Master Tender Design Matrix */}
          {activeTab === "MATRIX" && (
            <TenderDesignMatrix />
          )}

          {/* Tab 3: Liaisoning Tracker */}
          {activeTab === "LIAISONING" && (
            <LiaisoningTracker />
          )}

          {/* Tab 5: Drawing Sheet Register */}
          {activeTab === "DRAWINGS" && (
            <DrawingRegister 
              drawings={accessibleDrawings}
              onOpenReviewModal={(drawing) => setSelectedDrawingForReview(drawing)}
              onOpenUploadModal={() => handleOpenUploadWithPrefill(null)}
              onOpenMarkupStudio={(drawing) => void handleOpenMarkupStudio(drawing)}
              canDelete={isCurrentUserSuperAdmin}
              highlightId={newDrawingId}
            />
          )}

          {/* Tab 6: Approvals & Review Queue */}
          {activeTab === "APPROVALS" && (
            <ApprovalsReviewQueue 
              drawings={accessibleDrawings}
              onOpenReviewModal={(drawing) => setSelectedDrawingForReview(drawing)}
              onOpenMarkupStudio={(drawing) => void handleOpenMarkupStudio(drawing)}
              onRefreshDrawings={() => DesignMasterStore.refreshDrawings()}
              canDelete={isCurrentUserSuperAdmin}
            />
          )}

          {/* Tab 7: Revision History Logs */}
          {activeTab === "REVISIONS" && (
            <RevisionHistoryLogs 
              drawings={accessibleDrawings}
              onOpenMarkupStudio={(drawing) => void handleOpenMarkupStudio(drawing)}
            />
          )}

          {/* Tab 8: Site Handover & GFC View */}
          {activeTab === "GFC_HANDOVER" && (
            <GfcHandoverView releases={gfcReleases} />
          )}

          {/* Tab 9: Live Drawing Transmittals */}
          {activeTab === "TRANSMITTALS" && (
            <LiveTransmittalHandoverView />
          )}

          {/* Tab 10: RFI & Site Query Tracker */}
          {activeTab === "RFIS" && (
            <DesignRfiTracker />
          )}

          {/* Tab 11: Consultant Directory / Dictionary */}
          {activeTab === "CONSULTANTS" && (
            <ConsultantMasterView />
          )}

          {/* Tab 12: Package Master Direct View */}
          {(activeTab === "PACKAGES" || activeTab === "CATEGORIES") && (
            <MastersSetupView initialSubTab="PACKAGES" />
          )}

          {/* Tab 12b: Sub Package Master Direct View */}
          {activeTab === "SUB_PACKAGES" && (
            <MastersSetupView initialSubTab="SUB_PACKAGES" />
          )}

          {/* Direct Project Master View */}
          {activeTab === "PROJECTS" && (
            <MastersSetupView initialSubTab="PROJECTS" />
          )}

          {/* Direct Sub-Project Master View */}
          {activeTab === "SUB_PROJECTS" && (
            <MastersSetupView initialSubTab="SUB_PROJECTS" />
          )}

          {/* Direct Statutory Authorities View */}
          {activeTab === "AUTHORITIES" && (
            <MastersSetupView initialSubTab="AUTHORITIES" />
          )}

          {activeTab === "INDEX_GROUPS" && (
            <DmsIndexGroupsMasterView />
          )}

          {/* Direct Backup & Templates View */}
          {activeTab === "TEMPLATES" && (
            <MastersSetupView initialSubTab="TEMPLATES" />
          )}

          {/* Tab 13: Design Reports & Analytics */}
          {activeTab === "REPORTS" && (
            <DesignReportsAnalytics 
              drawings={accessibleDrawings}
              consultants={storeState.consultants}
            />
          )}

          {/* Tab 14: RBAC & User Access Governance */}
          {activeTab === "RBAC" && (
            <DesignRbacGovernance />
          )}

          {/* Tab 15: Masters Setup View */}
          {activeTab === "MASTERS" && (
            <MastersSetupView initialSubTab="PROJECTS" />
          )}

          {/* Tab 15b: Super-Admin Drawing Trash Bin */}
          {activeTab === "TRASH" && (
            <DesignTrashView onChanged={() => DesignMasterStore.refreshAll()} />
          )}

          {/* Tab 16: Learning, Architecture & Lifecycle Guide */}
          {activeTab === "LEARNING" && (
            <DesignLearningGuide onNavigateTab={(tabRoute) => router.push(tabRoute)} />
          )}
        </>
      )}
    </div>
  );
}
