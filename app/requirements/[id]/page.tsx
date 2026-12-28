"use client";
import { toast } from 'react-toastify';

import React, { useState, useEffect, useRef, Suspense } from "react";
import { AppCard, AppCardHeader, AppCardTitle, AppCardContent } from "@/components/ui/AppCard";
import { AppTable, AppTableContainer, AppTableHeader, AppTableRow, AppTableHead, AppTableBody, AppTableCell } from "@/components/ui/AppTable";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppBadge } from "@/components/ui/AppBadge";
import { Users, Plus, RefreshCw, ArrowLeft, ArrowUp, ArrowDown, ShieldAlert, Trash2, Paperclip, Eye, Download, CheckCircle, PauseCircle, XCircle, FilePlus, Save, Edit2, AlertTriangle, Briefcase, Server, Calendar, Shield, Clock, FileText, Target, Hourglass, ChevronDown, ChevronRight, X, Printer, RotateCcw } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { formatDate, formatDateTime, formatCount, StatusBadge, PriorityIndicator } from "@/components/ui/data";

import { PageContainer } from "@/components/layout/PageContainer";
import { usePermissions } from "@/hooks/usePermissions";
import Link from "next/link";
import dynamic from "next/dynamic";

const TaskCreationWizard = dynamic(() => import("@/components/tasks/TaskCreationWizard"), {
  ssr: false
});

import SafeHtml from "@/components/ui/SafeHtml";
import { sanitizeErrorMessage, cn } from "@/lib/utils";
import { addDaysYYYYMMDD, diffDaysInclusiveYYYYMMDD, toISTDateString, todayIST } from "@/lib/utils/date-utils";
import { addDaysCalendar, diffDaysCalendar, extractDateExtension } from "@/lib/utils/date-extension";
import { LazyQuill } from "@/components/ui/LazyQuill";
import { EnterpriseUploader } from "@/components/ui/EnterpriseUploader";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { BACK_BUTTON_CLASS, getSafeReturnTo, markReturningBack } from "@/lib/navigation/list-state";
import { RequirementPrintModal } from "@/components/requirements/RequirementPrintModal";
import { IntakeRecordForm, requirementToFormData, scopeCodeOf } from "@/components/tickets/TicketRecordForm";
import { buildWorkspaceTreeIndex } from "@/lib/utils/workspace-tree";
import { fetchModuleScopedUsersAction } from "@/lib/actions/module-users";
import { EntityExtensionBanners, ExtensionRoutingHint } from "@/components/approvals/EntityExtensionBanners";
import { fetchEntityExtensionGovernanceAction, decideModuleExtensionAction } from "@/lib/actions/extension-approvals";

const RequirementAnalyzePageContent = ({ params }: { params: Promise<{ id: string }> }) => {
  const [reqId, setReqId] = useState<string>("");
  const router = useRouter();
  const supabase = createClient();
  
  useEffect(() => {
    if (params && typeof (params as any).then === 'function') {
      (params as any).then((p: any) => setReqId(p.id));
    } else {
      setReqId((params as any).id);
    }
  }, [params]);
  
  const [requirement, setRequirement] = useState<any>(null);
  const [assetName, setAssetName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [currentUserDepartmentId, setCurrentUserDepartmentId] = useState<string | null>(null);
  const [isCurrentApprover, setIsCurrentApprover] = useState(false);
  const [showManualOverride, setShowManualOverride] = useState(false);
  const [isPendingForOther, setIsPendingForOther] = useState(false);
  const [approvalRemarks, setApprovalRemarks] = useState("");
  const [savingApproval, setSavingApproval] = useState(false);
  const [showTaskWizard, setShowTaskWizard] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [reopening, setReopening] = useState(false);
  const [isExtendingDate, setIsExtendingDate] = useState(false);
  const [extendDueDateValue, setExtendDueDateValue] = useState("");
  const [extendReason, setExtendReason] = useState("");
  const [extendingSubmitting, setExtendingSubmitting] = useState(false);
  const [extGov, setExtGov] = useState<any>(null);
  const [decidingExtId, setDecidingExtId] = useState<string | null>(null);
  const { hasPermission } = usePermissions();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || "details");
  const [baTab, setBaTab] = useState('classification');
  const initialTabSelectedRef = useRef(false);
  const lastSyncRef = useRef<{ status: string | null; updatedAt: string | null; flowSig: string }>({
    status: null,
    updatedAt: null,
    flowSig: "",
  });

  useEffect(() => {
    if (initialTabSelectedRef.current) return;
    if (requirement && isSuperAdmin && (requirement.approval_status === 'Pending' || requirement.approval_status === 'Draft' || !requirement.approval_status) && !searchParams.get('tab')) {
      initialTabSelectedRef.current = true;
      setActiveTab("analysis");
    } else if (requirement) {
      initialTabSelectedRef.current = true;
    }
  }, [requirement, isSuperAdmin, searchParams]);
  const [attachments, setAttachments] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [showRemarksHistory, setShowRemarksHistory] = useState(false);
  const [approvalFlow, setApprovalFlow] = useState<any[]>([]);
  const [linkedTasks, setLinkedTasks] = useState<any[]>([]);
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [subWorkspaces, setSubWorkspaces] = useState<any[]>([]);
  const [showWorkspaceSelector, setShowWorkspaceSelector] = useState(false);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>("");
  const [selectedSubWorkspaceId, setSelectedSubWorkspaceId] = useState<string>("");

  const [showPutToUseDialog, setShowPutToUseDialog] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [putToUseDate, setPutToUseDate] = useState("");
  const [submittingPutToUse, setSubmittingPutToUse] = useState(false);
  const [showReadyNotification, setShowReadyNotification] = useState(false);
  const [isRemarksHistoryMinimized, setIsRemarksHistoryMinimized] = useState(true);

  const [showAmendmentDialog, setShowAmendmentDialog] = useState(false);
  const [amendmentDetails, setAmendmentDetails] = useState("");
  const [needsReapproval, setNeedsReapproval] = useState(false);
  const [submittingAmendment, setSubmittingAmendment] = useState(false);
  const [amendmentFile, setAmendmentFile] = useState<File | null>(null);
  const [uatComment, setUatComment] = useState("");
  const [submittingUat, setSubmittingUat] = useState(false);
  const [showUatFailDialog, setShowUatFailDialog] = useState(false);
  const [selectedReopenTaskIds, setSelectedReopenTaskIds] = useState<string[]>([]);
  const [formData, setFormData] = useState({
    objective: "",
    requirement_reason: "",
    requirement_details: "",
    business_impact: "",
    business_value_id: "",
    business_criticality_id: "",
    functional_scope: "",
    technical_scope: "",
    budget_impact: "",
    estimated_effort: "",
    estimated_cost: "",
    estimated_resources: "",
    dependency_notes: "",
    department_id: "",
    requester_id: "",
    requested_by_name: "",
    start_date: "",
    due_date: "",
    expected_completion_date: "",
    requirement_type_id: "",
    requirement_domain: "General Business",
    target_system: "",
    data_privacy: "",
    integrations: "",
    software_cost: "",
    dev_cost: "",
    target_environment: "",
    hardware_needs: "",
    capex_amount: "",
    opex_amount: "",
    impacted_departments: [] as string[],
    department_approvers: {} as Record<string, string[]>,
    signoff_approver_id: "",
    custom_approval_sequence: [] as Array<{ department_id: string; department_name: string; user_id?: string; user_name: string }>,
    analysis_remarks: ""
  });

  const [masters, setMasters] = useState<any>({
    departments: [],
    issue_types: [],
    priority_master: [],
    users: [],
    business_values: []
  });

  const [showAddMasterModal, setShowAddMasterModal] = useState(false);
  const [masterModalType, setMasterModalType] = useState<"issue_type" | "business_value">("issue_type");
  const [newMasterName, setNewMasterName] = useState("");
  const [isAddingMaster, setIsAddingMaster] = useState(false);

  useEffect(() => {
    const fetchUserRole = async () => {
       const { data: { user } } = await supabase.auth.getUser();
       if (!user) return;
       const { data: userRoles } = await supabase
         .from('user_roles')
         .select('roles(code)')
         .eq('user_id', user.id);
       
       const { data: userData } = await supabase.from('user_master').select('department_id, role:roles(code)').eq('id', user.id).single();

       const primaryRoleCode = (userData as any)?.role?.code;
       
       const isSuper = primaryRoleCode === 'SUPER_ADMIN' || primaryRoleCode === 'ROLE_SUPER_ADMIN' || 
                       (userRoles?.some((ur: any) => ur.roles?.code === 'SUPER_ADMIN' || ur.roles?.code === 'ROLE_SUPER_ADMIN') ?? false);
       
       const isAdminRole = primaryRoleCode === 'ADMIN_ROLE' || primaryRoleCode === 'ROLE_ADMIN' || 
                           (userRoles?.some((ur: any) => ur.roles?.code === 'ADMIN_ROLE' || ur.roles?.code === 'ROLE_ADMIN') ?? false);
       
       setIsAdmin(isSuper || isAdminRole);
       setIsSuperAdmin(isSuper);
       setCurrentUserId(user.id);

       if (userData) {
           setCurrentUserDepartmentId(userData.department_id);
       }
    };
    fetchUserRole();
  }, []);

  useEffect(() => {
    if (requirement && currentUserId) {
       const pendingFlows = approvalFlow.filter(f => f.status === 'Pending');
       const isApproverInFlow = pendingFlows.some(f => f.approver_id === currentUserId);
       
       const isExplicitApprover = requirement.current_assignee_id === currentUserId || (currentUserDepartmentId && requirement.current_assignee_id === currentUserDepartmentId) || isApproverInFlow;
       
       if (approvalFlow.length === 0) {
         setIsCurrentApprover(false);
         setIsPendingForOther(false);
       } else if (requirement.approval_status === 'Pending SignOff') {
         setIsCurrentApprover(isExplicitApprover);
         setIsPendingForOther((isAdmin || isSuperAdmin) && !isExplicitApprover);
       } else {
         const isPending = requirement.approval_status === 'Pending' || requirement.approval_status === 'Pending Approval';
         setIsCurrentApprover(!!isExplicitApprover && isPending);
         setIsPendingForOther(isSuperAdmin && !isExplicitApprover && isPending);
       }
    }
  }, [requirement, currentUserId, currentUserDepartmentId, isAdmin, isSuperAdmin, approvalFlow]);

  const showApprovalControls = isCurrentApprover || (isPendingForOther && showManualOverride);


  const loadData = async (options?: { silent?: boolean }) => {
    if (!reqId) return;
    if (!options?.silent) setLoading(true);
    try {
      const { fetchRequirement } = await import("@/lib/actions/requirements");
      const data = await fetchRequirement(reqId);
      setRequirement(data);
      if (data) {
        if (data.scope === 'INFRA' && data.custom_fields?.intake_snapshot?.assetId) {
          try {
            const { data: assetData } = await supabase.from('assets').select('name').eq('id', data.custom_fields.intake_snapshot.assetId).single();
            if (assetData) setAssetName(assetData.name);
          } catch (e) {
            console.error("Failed to fetch asset name", e);
          }
        }

        setFormData({
          objective: data.objective || "",
          requirement_reason: data.requirement_reason || data.custom_fields?.business_reason || data.custom_fields?.custom_fields?.business_reason || data.objective || "",
          requirement_details: data.requirement_details || data.custom_fields?.requirement_details || data.custom_fields?.requirement_description || data.custom_fields?.custom_fields?.requirement_description || data.functional_scope || "",
          business_impact: data.business_impact || data.custom_fields?.business_impact || "",
          business_value_id: data.custom_fields?.business_value || "",
          business_criticality_id: data.business_criticality_id || "",
          functional_scope: data.functional_scope || "",
          technical_scope: data.technical_scope || "",
          budget_impact: data.budget_impact || data.custom_fields?.budget_impact || "",
          estimated_effort: data.estimated_effort || "",
          estimated_cost: data.custom_fields?.estimated_cost || "",
          estimated_resources: data.estimated_resources || data.custom_fields?.estimated_resources || "",
          dependency_notes: data.dependency_notes || "",
          department_id: data.department_id || "",
          requester_id: data.requester_id || "",
          requested_by_name: data.custom_fields?.requested_by_name || data.requester?.full_name || "",
          start_date: toISTDateString(data.start_date) || "",
          due_date: toISTDateString(data.due_date) || "",
          expected_completion_date: toISTDateString(data.expected_completion_date) || "",
          requirement_type_id: data.requirement_type_id || "",
          requirement_domain: data.custom_fields?.requirement_domain || "General Business",
          target_system: data.custom_fields?.target_system || "",
          data_privacy: data.custom_fields?.data_privacy || "",
          integrations: data.custom_fields?.integrations || "",
          software_cost: data.custom_fields?.software_cost || "",
          dev_cost: data.custom_fields?.dev_cost || "",
          target_environment: data.custom_fields?.target_environment || "",
          hardware_needs: data.custom_fields?.hardware_needs || "",
          capex_amount: data.custom_fields?.capex_amount || "",
          opex_amount: data.custom_fields?.opex_amount || "",
          impacted_departments: data.custom_fields?.impacted_departments || [],
          department_approvers: data.custom_fields?.department_approvers || {},
          signoff_approver_id: data.custom_fields?.signoff_approver_id || "",
          custom_approval_sequence: Array.isArray(data.custom_fields?.custom_approval_sequence) ? data.custom_fields.custom_approval_sequence : [],
          analysis_remarks: ""
        });

        const { fetchAttachments } = await import("@/lib/actions/attachments");
        let allAttachments: any[] = [];
        
        const attRes = await fetchAttachments('requirement', data.id, Date.now());
        if (attRes) allAttachments = [...allAttachments, ...attRes];

        const { data: linkedTickets } = await supabase
          .from('ticket_requirements')
          .select('ticket_id')
          .eq('requirement_id', data.id);
          
        if (linkedTickets && linkedTickets.length > 0) {
          for (const link of linkedTickets) {
            const ticketAtts = await fetchAttachments('ticket', link.ticket_id, Date.now());
            if (ticketAtts) {
              allAttachments = [...allAttachments, ...ticketAtts];
            }
          }
        }
        
        const { fetchRequirementApprovalFlow } = await import("@/lib/actions/requirements");
        const [flowData, govRes] = await Promise.all([
          fetchRequirementApprovalFlow(data.id),
          fetchEntityExtensionGovernanceAction("REQUIREMENT", data.id),
        ]);
        if (govRes?.ok) setExtGov(govRes);
        setApprovalFlow(flowData || []);
        setAttachments(allAttachments);
        lastSyncRef.current = {
          status: data.approval_status ?? null,
          updatedAt: data.updated_at ?? null,
          flowSig: (flowData || [])
            .map((f: any) => `${f.id}:${f.status}:${f.level}:${f.updated_at || ''}`)
            .join('|'),
        };
        setEditingSection(null);
      }

      try {
        const { fetchRequirementAuditLogs } = await import("@/lib/actions/requirements");
        const logs = await fetchRequirementAuditLogs(reqId);
        setAuditLogs(logs || []);
      } catch(e) {
        console.error("Failed to fetch audit logs", e);
      }

      try {
        const { fetchLinkedTasks } = await import("@/lib/actions/requirements");
        const lTasks = await fetchLinkedTasks(reqId);
        setLinkedTasks(lTasks || []);
        
        const { fetchWorkspaces } = await import("@/lib/actions/workspaces");
        const allWs = await fetchWorkspaces();
        setWorkspaces(allWs.filter((w: any) => !w.parent_workspace_id));
        setSubWorkspaces(allWs.filter((w: any) => w.parent_workspace_id));
      } catch(e) {
        console.error("Failed to fetch workspaces or linked tasks", e);
      }

      const scopeMap: Record<string, string> = {
        'INFRA': 'e1f8e8e8-e1e1-4e1e-a1e1-e1e1e1e1e1e1',
        'IT INFRA': 'e1f8e8e8-e1e1-4e1e-a1e1-e1e1e1e1e1e1',
        'ERP': 'e2f8e8e8-e2e2-4e2e-a2e2-e2e2e2e2e2e2',
        'ERP/SOFTWARE': 'e2f8e8e8-e2e2-4e2e-a2e2-e2e2e2e2e2e2',
        'OTHERS': 'e3f8e8e8-e3e3-4e3e-a3e3-e3e3e3e3e3e3'
      };
      const normalizedScopeKey = String(data?.scope || '').toUpperCase();
      const scopeIdToUse = scopeMap[normalizedScopeKey] || null;
      let priQuery = supabase.from('priority_master').select('id, name:priority_name, scope_id').eq('is_deleted', false);
      if (scopeIdToUse) {
        priQuery = priQuery.or(`scope_id.eq.${scopeIdToUse},scope_id.is.null`);
      }

      let issueQuery = supabase.from('issue_types').select('id, name, scope_id').eq('is_deleted', false);
      if (scopeIdToUse) {
        issueQuery = issueQuery.or(`scope_id.eq.${scopeIdToUse},scope_id.is.null`);
      }

      const [deptRes, issueRes, priRes, scopedUsersRes, bvRes] = await Promise.all([
        supabase.from('departments').select('id, name').eq('is_deleted', false),
        issueQuery,
        priQuery,
        fetchModuleScopedUsersAction("TASK_WORKFLOW"),
        supabase.from('business_values').select('id, name').eq('is_deleted', false).order('name')
      ]);

      const scopedUsersList = (scopedUsersRes?.users || []).map((u) => ({
        id: u.id,
        full_name: u.full_name,
        department_id: u.department_id,
        email: u.email,
        designation_id: u.designation_id,
        designation: null,
      }));

      setMasters({
        departments: deptRes.data || [],
        issue_types: issueRes.data || [],
        priority_master: priRes.data || [],
        users: scopedUsersList,
        business_values: bvRes.data || []
      });
      setError(null);
    } catch (err: any) {
      console.error(err);
      setError(sanitizeErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    if (!reqId) return;
    
    // Real-time subscription to ensure the UI updates instantly when another user modifies the requirement or its approval flow
    const channel = supabase
      .channel(`requirement-updates-${reqId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'requirements', filter: `id=eq.${reqId}` },
        () => {
          loadData({ silent: true });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'requirement_approval_flow', filter: `requirement_id=eq.${reqId}` },
        () => {
          loadData({ silent: true });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [reqId]);

  // Reliable auto-refresh fallback while waiting for approval (handles Realtime/RLS gaps or background tabs)
  useEffect(() => {
    if (!reqId || !requirement?.approval_status) return;
    const isWaitingApproval = ['Pending', 'Pending Approval', 'Pending SignOff'].includes(requirement.approval_status);
    if (!isWaitingApproval) return;

    let cancelled = false;
    const checkSync = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        const { fetchRequirementSyncState } = await import("@/lib/actions/requirements");
        const sync = await fetchRequirementSyncState(reqId);
        if (!sync || cancelled) return;

        const prev = lastSyncRef.current;
        const statusChanged = sync.approval_status !== prev.status;
        const flowChanged = sync.flowSignature !== prev.flowSig;
        const updatedChanged = sync.updated_at !== prev.updatedAt;

        if (statusChanged || flowChanged || updatedChanged) {
          if (statusChanged && sync.approval_status) {
            toast.info(`Requirement status updated to ${sync.approval_status}`);
          }
          await loadData({ silent: true });
          router.refresh();
        }
      } catch {
        // Non-blocking background sync
      }
    };

    const intervalId = window.setInterval(() => {
      if (!document.hidden) checkSync();
    }, 30000);
    window.addEventListener('focus', checkSync);
    document.addEventListener('visibilitychange', checkSync);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', checkSync);
      document.removeEventListener('visibilitychange', checkSync);
    };
  }, [reqId, requirement?.approval_status]);

  const allTasksResolvedOrClosed = linkedTasks && linkedTasks.length > 0 && linkedTasks.every(lt => {
    const statusName = lt.task?.status?.name || lt.task?.status?.status_name;
    return Boolean(lt.task?.status?.is_closed) || statusName === 'Resolved' || statusName === 'Closed';
  });

  const isReadyToPutToUse = requirement?.approval_status === 'Ready to Put to Use' || 
    (allTasksResolvedOrClosed && requirement?.approval_status !== 'Closed');

  useEffect(() => {
    if (isReadyToPutToUse) {
      const notifiedKey = `req-ready-notified-${requirement?.id}`;
      if (!localStorage.getItem(notifiedKey)) {
        setShowReadyNotification(true);
        localStorage.setItem(notifiedKey, 'true');
      }
    }
  }, [requirement, isReadyToPutToUse]);

  const handleUpdateField = (field: string, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handlePutToUse = async () => {
    if (!putToUseDate) return toast.warning("Please select a put to use date");
    setSubmittingPutToUse(true);
    try {
      const { markRequirementPutToUse } = await import("@/lib/actions/requirements");
      const res = await markRequirementPutToUse(reqId, putToUseDate);
      if (res.error) throw new Error(res.error);
      setShowPutToUseDialog(false);
      loadData();
    } catch (e: any) {
      toast.error(sanitizeErrorMessage(e));
    } finally {
      setSubmittingPutToUse(false);
    }
  };

  const handleUAT = async (result: 'PASS' | 'FAIL', tasksToReopen?: string[]) => {
    if (result === 'FAIL' && !uatComment.trim()) return toast.warning("Please provide a reason for failing UAT.");
    setSubmittingUat(true);
    try {
      const { handleRequirementUAT } = await import("@/lib/actions/requirements");
      const res = await handleRequirementUAT(reqId as string, result, uatComment, currentUserId, tasksToReopen);
      if (res && (res as any).error) throw new Error((res as any).error);
      toast.success(`UAT ${result === 'PASS' ? 'Approved' : 'Failed'} Successfully`);
      setUatComment("");
      setShowUatFailDialog(false);
      setSelectedReopenTaskIds([]);
      loadData();
    } catch (e: any) {
      toast.error(sanitizeErrorMessage(e));
    } finally {
      setSubmittingUat(false);
    }
  };

  const handleAmendment = async () => {
    if (!amendmentDetails.trim()) return toast.warning("Please enter the revised details.");
    setSubmittingAmendment(true);
    try {
      let attachmentData = undefined;
      if (amendmentFile) {
        const { initializeAttachmentUpload } = await import("@/lib/actions/attachments");
        const uploadRes = await initializeAttachmentUpload({
          module_type: 'requirement',
          record_id: reqId,
          file_name: amendmentFile.name,
          mime_type: amendmentFile.type || 'application/octet-stream',
          file_size: amendmentFile.size
        });

        const { error: uploadError } = await supabase.storage
          .from('requirement-files')
          .uploadToSignedUrl(uploadRes.path, uploadRes.token, amendmentFile);

        if (uploadError) throw new Error("Failed to upload attachment: " + uploadError.message);
        
        attachmentData = {
          file_name: amendmentFile.name,
          file_size: amendmentFile.size,
          mime_type: amendmentFile.type,
          storage_path: uploadRes.path
        };
      }

      const { amendRequirement } = await import("@/lib/actions/requirements");
      const res = await amendRequirement(reqId, amendmentDetails, needsReapproval, attachmentData);
      if (res.error) throw new Error(res.error);
      setShowAmendmentDialog(false);
      setAmendmentDetails("");
      setNeedsReapproval(false);
      setAmendmentFile(null);
      loadData();
    } catch (e: any) {
      toast.error(sanitizeErrorMessage(e));
    } finally {
      setSubmittingAmendment(false);
    }
  };

  const handleChangeRequirementStatus = async (action: 'HOLD' | 'CANCEL') => {
    if (!amendmentDetails.trim()) {
      return toast.warning("Please enter the reason in 'What has changed'.");
    }
    setSubmittingAmendment(true);
    try {
      const { holdOrCancelRequirement } = await import("@/lib/actions/requirements");
      const res: any = await holdOrCancelRequirement(reqId, action, amendmentDetails);
      if (res?.error) throw new Error(res.error);
      toast.success(action === 'HOLD' ? "Requirement placed on hold" : "Requirement cancelled");
      setShowAmendmentDialog(false);
      setAmendmentDetails("");
      setNeedsReapproval(false);
      setAmendmentFile(null);
      await loadData({ silent: true });
    } catch (e: any) {
      toast.error(sanitizeErrorMessage(e));
    } finally {
      setSubmittingAmendment(false);
    }
  };

  const handleEffortChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    const newFormData = { ...formData, estimated_effort: val };
    const isAlreadyExtended = Boolean(extractDateExtension(requirement)?.isExtended);

    const days = parseInt(val, 10);
    if (!isAlreadyExtended && !isNaN(days) && days > 0) {
      const startStr = formData.start_date || todayIST();
      if (!formData.start_date) {
        newFormData.start_date = startStr;
      }
      newFormData.due_date = addDaysYYYYMMDD(startStr, days - 1) || startStr;
    }
    setFormData(newFormData);
  };

  const handleDateChange = (field: 'start_date' | 'due_date', val: string) => {
    const newFormData = { ...formData, [field]: val };
    const diffDays = diffDaysInclusiveYYYYMMDD(newFormData.start_date, newFormData.due_date);
    if (diffDays !== null && diffDays > 0) {
      newFormData.estimated_effort = String(diffDays);
    }
    setFormData(newFormData);
  };

  const handleSaveSection = async (section: 'classification' | 'scope' | 'domain' | 'timelines' | 'approval' | 'custom_sequence') => {
    setSavingSection(section);
    setError(null);
    try {
      const { saveRequirementSection } = await import("@/lib/actions/requirements");
      const sectionData =
        section === 'domain'
          ? { ...(requirement?.custom_fields || {}), ...formData }
          : formData;
      const res: any = await saveRequirementSection(requirement.id, section, sectionData);
      if (res?.error) throw new Error(res.error);
      toast.success("Section updated");
      setEditingSection(null);
      await loadData();
    } catch (err: any) {
      toast.error(sanitizeErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleReopen = async () => {
    setReopening(true);
    setError(null);
    try {
      const { reopenRequirement } = await import("@/lib/actions/requirements");
      const res: any = await reopenRequirement(requirement.id);
      if (res?.error) throw new Error(res.error);
      toast.success("Requirement reopened as draft");
      await loadData();
      setActiveTab('analysis');
    } catch (err: any) {
      toast.error(sanitizeErrorMessage(err));
    } finally {
      setReopening(false);
    }
  };

  const handleAction = async (action: 'ACCEPT' | 'HOLD' | 'CANCEL' | 'SAVE') => {
      const currentRemarks = approvalRemarks?.trim() || formData.analysis_remarks?.trim() || (action === 'SAVE' ? 'Draft saved.' : '');
      const payload = { ...formData, analysis_remarks: currentRemarks };

      if (action === 'ACCEPT') {
        const missingFields = [];
        if (!payload.requirement_type_id) missingFields.push("Business classification");
        if (!payload.business_criticality_id) missingFields.push("Business criticality");
        if (!payload.dependency_notes?.trim()) missingFields.push("Dependency notes");
        if (!payload.technical_scope?.trim()) missingFields.push("Technical scope / architecture");
        if (!payload.start_date) missingFields.push("Start date");
        if (!payload.due_date) missingFields.push("Due date");
        if (!String(payload.estimated_effort || '').trim()) missingFields.push("Estimated effort");
        if (!payload.impacted_departments || !payload.impacted_departments.length) missingFields.push("Impacted departments");

        if (missingFields.length > 0) {
            toast.warning(`Please fill all mandatory fields: ${missingFields.join(", ")}`);
            return;
        }

        for (const deptId of payload.impacted_departments) {
            if (!payload.department_approvers[deptId] || payload.department_approvers[deptId].length === 0) {
                toast.warning("Please select at least one approver for each impacted department.");
                return;
            }
        }

        if (formData.due_date < formData.start_date) {
            toast.error("Due date cannot be less than start date.");
            return;
        }
      }

      setSaving(true);
      setError(null);
      try {
        const { submitRequirementAnalysis } = await import("@/lib/actions/requirements");
        const { data: { user } } = await supabase.auth.getUser();
        const res: any = await submitRequirementAnalysis(requirement.id, payload, user?.id || currentUserId, action);
        if (res?.error) throw new Error(res.error);
        const msg =
          action === 'SAVE'
            ? 'Requirement saved as draft'
            : action === 'ACCEPT'
            ? 'Requirement saved and approval workflow initiated'
            : action === 'HOLD'
            ? 'Requirement placed on hold'
            : 'Requirement rejected';
        toast.success(msg);
        setApprovalRemarks("");
        setEditingSection(null);
        await loadData();
      } catch (err: any) {
        const msg = sanitizeErrorMessage(err);
        setError(msg);
        toast.error(msg);
      } finally {
        setSaving(false);
      }
  };

  const submitApproval = async (action: 'Approve' | 'Reject' | 'Hold' | 'SignOff') => {
    const cleanRemark = approvalRemarks.trim();
    if ((action === 'Reject' || action === 'Hold') && !cleanRemark) {
      toast.warning(`Please enter remarks in the decision box before choosing ${action.toLowerCase()}.`);
      return;
    }
    setSavingApproval(true);
    try {
      const { processApprovalAction } = await import("@/lib/actions/requirements");
      const res: any = await processApprovalAction(requirement.id, action, cleanRemark || `${action}ed`, currentUserId);
      if (res?.error) throw new Error(res.error);
      setApprovalRemarks("");
      await loadData();
      const actionLabel = action === 'SignOff' ? 'signed off' : action === 'Approve' ? 'approved' : action === 'Reject' ? 'rejected' : 'placed on hold';
      toast.success(`Requirement ${actionLabel}`);
      if (searchParams.get('from') === 'approvals') {
        router.push('/requirements/approvals');
      }
    } catch (err: any) {
      console.error(err);
      toast.error(sanitizeErrorMessage(err));
    } finally {
      setSavingApproval(false);
    }
  };

  const isApprovalFlowChanged = () => {
    if (!requirement || !requirement.custom_fields) return false;
    const oldDepts = requirement.custom_fields.impacted_departments || [];
    const newDepts = formData.impacted_departments || [];
    if (oldDepts.length !== newDepts.length) return true;
    for (let d of newDepts) {
      if (!oldDepts.includes(d)) return true;
    }
    
    const oldApprovers = requirement.custom_fields.department_approvers || {};
    const newApprovers = formData.department_approvers || {};
    
    const allKeys = new Set([...Object.keys(oldApprovers), ...Object.keys(newApprovers)]);
    for (let key of allKeys) {
      const oldArr = oldApprovers[key] || [];
      const newArr = newApprovers[key] || [];
      if (oldArr.length !== newArr.length) return true;
      for (let i = 0; i < oldArr.length; i++) {
        if (oldArr[i] !== newArr[i]) return true;
      }
    }
    return false;
  };

  const handleDepartmentToggle = (id: string) => {
    setFormData(prev => {
      const exists = prev.impacted_departments.includes(id);
      if (exists) {
        const newApprovers = { ...prev.department_approvers };
        delete newApprovers[id];
        return { ...prev, impacted_departments: prev.impacted_departments.filter(d => d !== id), department_approvers: newApprovers };
      } else {
        return { ...prev, impacted_departments: [...prev.impacted_departments, id] };
      }
    });
  };

  const handleApprovalAction = async (action: 'Approve' | 'Reject' | 'Hold') => {
    if (!approvalRemarks.trim()) {
      toast.warning("Please provide mandatory analysis remarks before proceeding.");
      return;
    }
    setSavingApproval(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const m = await import("@/lib/actions/requirements");
      await m.processApprovalAction(requirement.id, action, approvalRemarks, user!.id);
      setApprovalRemarks("");
      await loadData();
      router.push('/requirements/approvals');
    } catch (err: any) {
      toast.error(sanitizeErrorMessage(err));
    } finally {
      setSavingApproval(false);
    }
  };

  const handleDelete = async () => {
    try {
      const { deleteRequirement } = await import("@/lib/actions/requirements");
      const { data: { user } } = await supabase.auth.getUser();
      await deleteRequirement(requirement.id, user!.id);
      router.push('/requirements');
    } catch (err: any) {
      toast.error(sanitizeErrorMessage(err));
    } finally {
      setShowDeleteConfirm(false);
    }
  };

  const handleAttachmentAction = (attId: string, action: 'view' | 'download') => {
    try {
      const isDownload = action === 'download';
      const targetUrl = isDownload 
        ? `/api/proxy-attachment/${attId}?download=1` 
        : `/api/proxy-attachment/${attId}`;
      
      if (isDownload) {
        const link = document.createElement('a');
        link.href = targetUrl;
        link.setAttribute('download', '');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (e: any) {
      toast.error(`Failed to ${action} attachment: ` + sanitizeErrorMessage(e));
    }
  };

  const handleAddMasterSubmit = async () => {
    if (!newMasterName.trim()) return;
    setIsAddingMaster(true);
    try {
      if (masterModalType === 'issue_type') {
        const { createIssueType } = await import("@/lib/actions/masters");
        const newIssue = await createIssueType(newMasterName.trim());
        setMasters((prev: any) => ({ ...prev, issue_types: [...prev.issue_types, newIssue] }));
        setFormData(prev => ({ ...prev, requirement_type_id: newIssue.id }));
      } else {
        const { createBusinessValue } = await import("@/lib/actions/masters");
        const newBV = await createBusinessValue(newMasterName.trim());
        setMasters((prev: any) => ({ ...prev, business_values: [...prev.business_values, newBV].sort((a,b) => a.name.localeCompare(b.name)) }));
        setFormData(prev => ({ ...prev, business_value_id: newBV.id }));
      }
      setShowAddMasterModal(false);
      setNewMasterName("");
    } catch (e: any) {
      toast.error("Failed to add master: " + sanitizeErrorMessage(e));
    } finally {
      setIsAddingMaster(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center">
        <ChandakLoader size="lg" title="Loading requirement…" />
      </div>
    );
  }

  if (!requirement) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center text-center text-foreground">
        <h2 className="text-[17px] font-semibold text-heading">We couldn&apos;t find that requirement</h2>
        <p className="mt-1 text-[13.5px] text-muted">It may have been deleted, or you may not have access to it.</p>
        <AppButton variant="secondary" onClick={() => router.push('/requirements')} className="mt-4" leftIcon={<ArrowLeft className="h-4 w-4" />}>Back to requirements</AppButton>
      </div>
    );
  }

  const isViewMode = searchParams.get('mode') === 'view';
  const canManageRequirements = isSuperAdmin || isAdmin || hasPermission("REQUIREMENTS_UPDATE") || hasPermission("REQUIREMENTS_MANAGE") || hasPermission("REQUIREMENTS_EDIT");
  const isClosedOrTerminal = requirement.approval_status === 'Closed' || requirement.approval_status === 'Rejected' || requirement.approval_status === 'Cancelled';
  const hasApprovedStage = Boolean(
    requirement?.approval_status &&
    ['Approved', 'In Progress', 'Pending UAT', 'Pending SignOff', 'Ready to Put to Use', 'Closed'].includes(requirement.approval_status)
  ) || (approvalFlow && approvalFlow.some((f: any) => f.status === 'Approved'));
  const isDraftOrReviewStatus = (
    !requirement.approval_status || 
    requirement.approval_status === 'Draft' || 
    requirement.approval_status === 'On Hold' || 
    requirement.approval_status === 'Clarification' ||
    (requirement.approval_status === 'Pending' && approvalFlow.length === 0)
  );
  const isEditable = !isViewMode && !isClosedOrTerminal && (canManageRequirements || isDraftOrReviewStatus || requirement.creator_id === currentUserId || requirement.requester_id === currentUserId);
  const canEditSections = !isViewMode && (
    (!isClosedOrTerminal && (canManageRequirements || isDraftOrReviewStatus || requirement.creator_id === currentUserId || requirement.requester_id === currentUserId)) ||
    (requirement.approval_status === 'Closed' && canManageRequirements)
  );
  const canReopen = !isViewMode && (canManageRequirements || requirement.creator_id === currentUserId || requirement.requester_id === currentUserId) && (
    requirement.approval_status === 'Closed' ||
    requirement.approval_status === 'Rejected' ||
    requirement.approval_status === 'Cancelled' ||
    requirement.approval_status === 'On Hold' ||
    requirement.approval_status === 'Pending Approval'
  );
  const snap = requirement.intake_snapshot || {};

  return (
    <PageContainer strict={true} className="bg-background px-3 pt-4 sm:px-4 md:px-6 md:pt-5 lg:px-8">
      <div className="flex-1 overflow-y-auto pb-12">
      <div className="mb-5 flex shrink-0 flex-col gap-3 border-b border-border pb-4">
        {(() => {
          const returnTo = getSafeReturnTo(searchParams);
          const fromParam = searchParams.get('from');
          const backTarget = returnTo
            ? returnTo
            : fromParam === 'reports'
            ? '/requirements/reports'
            : fromParam === 'approvals'
            ? '/requirements/approvals'
            : '/requirements';
          const backLabel = returnTo
            ? 'Back'
            : fromParam === 'reports'
            ? 'Back to Reports'
            : fromParam === 'approvals'
            ? 'Back to Approvals'
            : 'Back to Requirements';

          return (
            <button
              type="button"
              onClick={() => {
                markReturningBack(backTarget);
                router.push(backTarget);
              }}
              className={BACK_BUTTON_CLASS}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> {backLabel}
            </button>
          );
        })()}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[12.5px] font-medium text-accent-soft-text">{requirement.code || reqId}</span>
              <StatusBadge
                status={
                  requirement.approval_status === 'In Progress' && (approvalFlow?.some((f: any) => f.status === 'Approved') || linkedTasks.length > 0)
                    ? 'Approved'
                    : (requirement.approval_status || requirement.status?.name || "Draft")
                }
              />
              {requirement.amendment_version > 0 && (
                <span className="rounded bg-sunken px-1.5 text-[12px] leading-5 text-subtle" title="Amendment version">v{requirement.amendment_version}</span>
              )}
            </div>
            <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading mt-1 break-words leading-snug">
              {requirement.title || 'Untitled requirement'}
            </h1>
            <dl className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">
              <div className="flex items-center gap-1.5">
                <dt className="text-muted">Priority</dt>
                <dd>
                  {isEditable && masters.priority_master?.length > 0 ? (
                    <select
                      aria-label="Requirement Priority"
                      value={requirement.priority_id || requirement.priority?.id || ""}
                      onChange={async (e) => {
                        const newPrioId = e.target.value;
                        if (!newPrioId) return;
                        try {
                          const { updateRequirementIntake } = await import("@/lib/actions/requirements");
                          const { data: { user } } = await supabase.auth.getUser();
                          const res = await updateRequirementIntake(requirement.id, { priority_id: newPrioId }, user?.id || "");
                          if (res && (res as any).error) {
                            toast.error((res as any).error);
                          } else {
                            toast.success("Requirement priority updated successfully.");
                            await loadData();
                          }
                        } catch (err: any) {
                          toast.error(err.message || "Failed to update priority.");
                        }
                      }}
                      className="h-6 rounded border border-border bg-surface px-1.5 text-[12px] font-medium text-foreground outline-none focus:ring-1 focus:ring-ring cursor-pointer"
                    >
                      {masters.priority_master.map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.name || p.priority_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <PriorityIndicator priority={requirement.priority?.name || requirement.priority?.priority_name || null} className="text-[13px]" />
                  )}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="text-muted">Raised</dt>
                <dd className="text-foreground tabular">{formatDate(requirement.created_at)}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="text-muted">Requested department</dt>
                <dd className="font-medium text-foreground">{requirement.department?.name || '-'}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="text-muted">Requested by</dt>
                <dd className="font-medium text-foreground">{requirement.custom_fields?.requested_by_name || requirement.requester?.full_name || requirement.creator?.full_name || '-'}</dd>
              </div>
              {requirement.put_to_use_date && (
                <div className="flex items-center gap-1.5">
                  <dt className="text-muted">Put to use</dt>
                  <dd className="text-success-text tabular">{formatDate(requirement.put_to_use_date)}</dd>
                </div>
              )}
            </dl>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <AppButton
              variant="secondary"
              leftIcon={<Printer className="h-4 w-4"/>}
              onClick={() => setShowPrintModal(true)}
              title="Print Change Order Document"
            >
              Print
            </AppButton>
            {!isViewMode && (isSuperAdmin || hasPermission('REQUIREMENTS_DELETE')) && (
              <details className="relative">
                <summary aria-label="More requirement actions" className="list-none inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-3 text-[13px] font-medium text-foreground hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
                  More
                </summary>
                <div className="absolute right-0 z-30 mt-1 w-44 rounded-md border border-border bg-elevated p-1 shadow-lg">
                  <button
                    type="button"
                    onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); setShowDeleteConfirm(true); }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[13px] text-danger-text hover:bg-danger-soft"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden /> Delete requirement
                  </button>
                </div>
              </details>
            )}
            {!isViewMode && (requirement.approval_status === 'Approved' || requirement.approval_status === 'In Progress') && (isSuperAdmin || requirement.creator_id === currentUserId) && (
              <AppButton variant="secondary" leftIcon={<Edit2 className="h-4 w-4"/>} onClick={() => setShowAmendmentDialog(true)}>
                Change requirement
              </AppButton>
            )}
            {!isViewMode && (requirement.approval_status === 'Approved' || requirement.approval_status === 'In Progress' || requirement.approval_status === 'Pending UAT') && (isSuperAdmin || hasPermission('TASKS_CREATE') || requirement.creator_id === currentUserId || requirement.current_assignee_id === currentUserId) && (
              <AppButton variant={isReadyToPutToUse ? "secondary" : "primary"} leftIcon={<FilePlus className="h-4 w-4"/>} onClick={() => setShowWorkspaceSelector(true)}>
                Assign task
              </AppButton>
            )}
            {canReopen && (
              <AppButton variant="secondary" leftIcon={<RotateCcw className="h-4 w-4"/>} onClick={handleReopen} isLoading={reopening}>
                Reopen as draft
              </AppButton>
            )}
            {!isViewMode && isReadyToPutToUse && (
              <AppButton variant="primary" leftIcon={<CheckCircle className="h-4 w-4"/>} onClick={() => setShowPutToUseDialog(true)}>
                Put to use
              </AppButton>
            )}
          </div>
        </div>
      </div>

      <Dialog open={showAmendmentDialog} onOpenChange={setShowAmendmentDialog}>
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden">
          <DialogHeader className="px-6 py-4 border-b border-border">
            <DialogTitle>Amend requirement</DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-subtle">What has changed <span className="text-danger-text" aria-hidden>*</span></label>
              <textarea 
                className="min-h-[100px] w-full resize-y px-3 py-2 text-[13.5px]"
                placeholder="Describe what has changed in the requirement…"
                value={amendmentDetails}
                onChange={(e) => setAmendmentDetails(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-subtle">Attachment (optional)</label>
              {!amendmentFile ? (
                <input 
                  type="file" 
                  className="w-full text-[13px] text-muted file:mr-3 file:h-8 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:text-[13px] file:font-medium file:text-foreground hover:file:bg-surface-hover"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      setAmendmentFile(e.target.files[0]);
                    }
                  }}
                />
              ) : (
                <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-surface">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-2">
                    <Paperclip className="h-4 w-4 text-theme-icon shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold truncate text-foreground" title={amendmentFile.name}>
                        {amendmentFile.name}
                      </p>
                      <p className="text-[11px] text-muted">
                        {(amendmentFile.size / 1024).toFixed(1)} KB • staged for amendment
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <AppButton
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => {
                        const url = URL.createObjectURL(amendmentFile);
                        window.open(url, '_blank');
                      }}
                      className="px-2 py-1 text-xs text-accent hover:bg-accent-soft rounded flex items-center gap-1 font-semibold"
                      title="View document"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>View</span>
                    </AppButton>
                    <AppButton
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => {
                        const url = URL.createObjectURL(amendmentFile);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = amendmentFile.name;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                      }}
                      className="px-2 py-1 text-xs text-theme-icon hover:bg-accent-soft rounded flex items-center gap-1 font-semibold"
                      title="Download document"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                    </AppButton>
                    <AppButton aria-label="Remove file"
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => setAmendmentFile(null)}
                      className="p-1 h-7 w-7 text-muted hover:text-danger hover:bg-danger/10 rounded flex items-center justify-center"
                      title="Remove file"
                    >
                      <X className="h-3.5 w-3.5" />
                    </AppButton>
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center space-x-2">
              <input 
                type="checkbox" 
                id="needsReapproval" 
                checked={needsReapproval}
                onChange={(e) => setNeedsReapproval(e.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
              />
              <label htmlFor="needsReapproval" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                Send for re-approval
              </label>
            </div>
            <p className="text-[12.5px] text-muted">
              If ticked, the requirement goes back to pending approval and a new approval flow starts. If not, the change is approved straight away and everyone on the linked tasks is notified.
            </p>
          </div>
          <DialogFooter className="px-6 py-4 bg-surface border-t border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AppButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => handleChangeRequirementStatus('HOLD')}
                isLoading={submittingAmendment}
                disabled={!amendmentDetails.trim()}
                leftIcon={<PauseCircle className="h-4 w-4" />}
              >
                Hold
              </AppButton>
              <AppButton
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => handleChangeRequirementStatus('CANCEL')}
                isLoading={submittingAmendment}
                disabled={!amendmentDetails.trim()}
                leftIcon={<XCircle className="h-4 w-4" />}
              >
                Cancel requirement
              </AppButton>
            </div>
            <div className="flex items-center gap-2">
              <AppButton variant="ghost" onClick={() => setShowAmendmentDialog(false)} disabled={submittingAmendment}>Close</AppButton>
              <AppButton variant="primary" onClick={handleAmendment} isLoading={submittingAmendment} disabled={!amendmentDetails.trim()}>Save change</AppButton>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showReadyNotification} onOpenChange={setShowReadyNotification}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden">
          <DialogHeader className="border-b border-border px-6 py-4">
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-success" aria-hidden />
              All linked tasks are complete
            </DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <p className="text-sm text-subtle">
              Every task linked to this requirement is closed. It&apos;s now ready to put to use.
            </p>
          </div>
          <DialogFooter className="px-6 py-4 bg-surface border-t border-border">
            <AppButton variant="ghost" onClick={() => setShowReadyNotification(false)}>Later</AppButton>
            <AppButton variant="primary" onClick={() => {
              setShowReadyNotification(false);
              setShowPutToUseDialog(true);
            }}>
              Put to use
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showPutToUseDialog} onOpenChange={setShowPutToUseDialog}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden">
          <DialogHeader className="px-6 py-4 border-b border-border">
            <DialogTitle>Put requirement to use</DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-subtle">Put to use on <span className="text-danger-text" aria-hidden>*</span></label>
              <AppInput type="date" value={putToUseDate} onChange={(e) => setPutToUseDate(e.target.value)} />
            </div>
            <p className="text-[12.5px] text-muted">
              The requirement is marked as closed from this date.
            </p>
          </div>
          <DialogFooter className="px-6 py-4 bg-surface border-t border-border">
            <AppButton variant="ghost" onClick={() => setShowPutToUseDialog(false)}>Cancel</AppButton>
            <AppButton variant="primary" onClick={handlePutToUse} isLoading={submittingPutToUse} disabled={!putToUseDate}>Put to use</AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* UAT FAIL & SELECTIVE TASK REOPEN DIALOG (Item 3.3 & Decision D6) */}
      <Dialog open={showUatFailDialog} onOpenChange={setShowUatFailDialog}>
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden">
          <DialogHeader className="px-6 py-4 border-b border-border">
            <DialogTitle className="flex items-center gap-2 text-danger">
              <XCircle className="w-5 h-5 text-danger" />
              Fail UAT & Select Tasks to Reopen
            </DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-subtle">
                Feedback & Rejection Reason <span className="text-danger" aria-hidden>*</span>
              </label>
              <textarea
                className="w-full bg-surface border border-border rounded-xl p-3 text-sm text-foreground focus:outline-none focus:border-primary min-h-[90px]"
                placeholder="Describe the defect or reason for UAT failure (Required)…"
                value={uatComment}
                onChange={e => setUatComment(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-subtle">
                Tasks to Reopen (Decision D6: none pre-selected)
              </label>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {linkedTasks.length === 0 ? (
                  <p className="text-xs text-muted">No linked tasks found for this requirement.</p>
                ) : (
                  linkedTasks.map((item: any) => {
                    const task = item.task || item;
                    const taskId = task.id || item.task_id;
                    const isSelected = selectedReopenTaskIds.includes(taskId);
                    return (
                      <label
                        key={taskId}
                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                          isSelected ? 'border-primary bg-primary/5' : 'border-border bg-surface hover:bg-elevated'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 rounded border-border text-primary focus:ring-primary h-4 w-4"
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedReopenTaskIds(prev => [...prev, taskId]);
                            } else {
                              setSelectedReopenTaskIds(prev => prev.filter(id => id !== taskId));
                            }
                          }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{task.subject || "Untitled Task"}</p>
                          <p className="text-xs text-muted">Current Status: {task.status?.name || "Unknown"}</p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </div>
          <DialogFooter className="px-6 py-4 bg-surface border-t border-border">
            <AppButton variant="ghost" onClick={() => setShowUatFailDialog(false)}>Cancel</AppButton>
            <AppButton
              variant="destructive"
              disabled={!uatComment.trim() || submittingUat}
              isLoading={submittingUat}
              onClick={() => handleUAT('FAIL', selectedReopenTaskIds)}
              leftIcon={<XCircle className="w-4 h-4" />}
            >
              {selectedReopenTaskIds.length > 0
                ? `Fail UAT & Reopen (${selectedReopenTaskIds.length} tasks)`
                : "Fail UAT (No tasks reopened)"}
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showWorkspaceSelector} onOpenChange={setShowWorkspaceSelector}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden">
          <DialogHeader className="px-6 py-4 border-b border-border">
            <DialogTitle>Where should the task go?</DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-subtle">Workspace <span className="text-danger-text" aria-hidden>*</span></label>
              <select
                value={selectedWorkspaceId}
                onChange={(e) => {
                  setSelectedWorkspaceId(e.target.value);
                  setSelectedSubWorkspaceId("");
                }}
                className="h-9 w-full px-3 text-[13.5px]"
              >
                <option value="">Select a workspace</option>
                {workspaces.map(w => <option key={w.id} value={w.id}>{w.workspace_name || w.name || w.workspace_code || w.code}</option>)}
              </select>
            </div>
            
            {selectedWorkspaceId && (
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-subtle">Sub-workspace (optional)</label>
                <select
                  value={selectedSubWorkspaceId}
                  onChange={(e) => setSelectedSubWorkspaceId(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="">None</option>
                  {buildWorkspaceTreeIndex([...workspaces, ...subWorkspaces])
                    .buildSubWorkspaceTreeOptions([selectedWorkspaceId])
                    .map(sw => (
                      <option key={sw.id} value={sw.id}>{sw.label}</option>
                    ))}
                </select>
              </div>
            )}
          </div>
          <DialogFooter className="px-6 py-4 border-t border-border bg-surface">
            <AppButton variant="ghost" onClick={() => setShowWorkspaceSelector(false)}>Cancel</AppButton>
            <AppButton 
              variant="primary" 
              disabled={!selectedWorkspaceId} 
              onClick={() => {
                setShowWorkspaceSelector(false);
                setShowTaskWizard(true);
              }}
            >
              Continue
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {showTaskWizard && (
        <TaskCreationWizard 
           workspaceId={selectedSubWorkspaceId || selectedWorkspaceId}
           initialTaskName={requirement.title || requirement.code}
           initialDescription={`Requirement Reason:\n${requirement.requirement_reason || requirement.custom_fields?.business_reason || requirement.custom_fields?.custom_fields?.business_reason || '-'}\n\nRequirement Details:\n${requirement.requirement_details || requirement.custom_fields?.requirement_details || requirement.custom_fields?.requirement_description || requirement.custom_fields?.custom_fields?.requirement_description || requirement.functional_scope || '-'}`}
           initialAttachments={attachments.map(att => ({
             file_name: att.original_file_name || att.file_name,
             file_url: "storage:requirement-files:" + (att.storage_path || att.file_name),
             file_type: att.mime_type || "file",
             size: att.file_size || 0
           }))}
           onClose={() => setShowTaskWizard(false)}
           onSuccess={async (data) => {
             setShowTaskWizard(false);
             setSaving(true);
             try {
               const { createTaskFromRequirement } = await import("@/lib/actions/requirements");
               const taskRes: any = await createTaskFromRequirement(reqId, selectedWorkspaceId, selectedSubWorkspaceId || null, data);
               if (taskRes?.error) throw new Error(taskRes.error);
               toast.success("Implementation task created and linked.");
               await loadData();
             } catch (err: any) {
               toast.error(sanitizeErrorMessage(err));
             } finally {
               setSaving(false);
             }
           }}
        />
      )}

      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto pb-12">
        {showApprovalControls && (
          <div role="region" aria-label="Your decision" className="mb-5 rounded-[10px] border border-warning-border bg-warning-soft p-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning-text" aria-hidden />
              <div className="flex-1 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-warning-text">
                    {requirement.approval_status === 'Pending SignOff' ? 'Your sign-off is needed' : isPendingForOther ? 'Override approval as Super Admin' : 'Your approval is needed'}
                  </h3>
                  {isPendingForOther && (
                    <AppButton variant="ghost" size="sm" onClick={() => setShowManualOverride(false)}>Cancel override</AppButton>
                  )}
                </div>

                <div className="space-y-3 rounded-md bg-surface p-3 border border-border">
                  <textarea
                    value={approvalRemarks}
                    onChange={(e) => setApprovalRemarks(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary resize-y"
                    placeholder={requirement.approval_status === 'Pending SignOff' ? "Sign-off remarks (optional)" : "Decision remarks (required for Hold or Reject, optional for Approve)"}
                  />
                  <div className="flex flex-wrap gap-2">
                    <AppButton variant="secondary" onClick={() => submitApproval('Hold')} isLoading={savingApproval} leftIcon={<PauseCircle className="h-4 w-4"/>}>Hold</AppButton>
                    <AppButton variant="destructive" onClick={() => submitApproval('Reject')} isLoading={savingApproval} leftIcon={<XCircle className="h-4 w-4"/>}>Reject</AppButton>
                    {requirement.approval_status === 'Pending SignOff' ? (
                      <AppButton variant="primary" onClick={() => submitApproval('SignOff' as any)} isLoading={savingApproval} leftIcon={<CheckCircle className="h-4 w-4"/>}>Sign off</AppButton>
                    ) : (
                      <AppButton variant="primary" onClick={() => submitApproval('Approve')} isLoading={savingApproval} leftIcon={<CheckCircle className="h-4 w-4"/>}>Approve</AppButton>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {isPendingForOther && !showManualOverride && (
           <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-info-border bg-info-soft p-4">
             <div className="flex items-center gap-3">
               <ShieldAlert className="h-5 w-5 shrink-0 text-info-text" aria-hidden />
               <div>
                 <h3 className="text-[14px] font-semibold text-info-text">
                   Waiting for another approver
                 </h3>
                 <p className="mt-0.5 text-[13px] text-info-text">As a Super Admin, you can override and decide on their behalf.</p>
               </div>
             </div>
             <AppButton variant="secondary" onClick={() => setShowManualOverride(true)}>Override approval</AppButton>
           </div>
        )}

        <div className="mb-5">
          <EntityExtensionBanners
            requests={extGov?.requests}
            currentUid={extGov?.currentUid || currentUserId || ""}
            isAdmin={isSuperAdmin || hasPermission("REQUIREMENTS_MANAGE")}
            todayStr={todayIST()}
            decidingId={decidingExtId}
            queueHref="/requirements/approvals?tab=extensions"
            onDecide={async ({ requestId, decision, decisionNote, approvedEndDate }) => {
              setDecidingExtId(requestId);
              try {
                const res = await decideModuleExtensionAction({
                  requestId,
                  decision,
                  decisionNote,
                  approvedEndDate,
                });
                if (res.error) {
                  toast.error(res.error);
                  return;
                }
                const revised = decision === "Approved" && res.request?.date_modified_by_approver;
                toast.success(
                  decision === "Approved"
                    ? revised
                      ? "Approved with revised due date"
                      : "Due-date extension approved"
                    : "Extension request rejected"
                );
                await loadData({ silent: true });
                router.refresh();
              } finally {
                setDecidingExtId(null);
              }
            }}
          />
        </div>

        {/* Where the requirement is (approved preview, 28 Dec 2026): read from its status, display only */}
        {(() => {
          const code = String(requirement.status?.code || "").toUpperCase();
          const steps = ["Registration", "Business analysis", "Approvals", "Sign-off", "Development", "UAT", "Put to use"];
          const at =
            code === "REQ_CLOSED" || requirement.put_to_use_date ? 7
            : code === "REQ_UAT" || code === "REQ_DEPLOYED" ? 5
            : code === "REQ_APPROVED" || code === "REQ_PLANNING" || code === "REQ_DEVELOPMENT" ? 4
            : requirement.approval_status === "Pending SignOff" ? 3
            : code === "REQ_PENDING" ? 2
            : code === "REQ_ANALYSIS" || code === "REQ_CLARIFICATION" ? 1
            : 0;
          const paused = code === "REQ_HOLD" ? "On hold" : code === "REQ_REJECTED" ? "Rejected" : null;
          return (
            <nav aria-label="Requirement progress" className="mb-4 overflow-x-auto rounded-xl border border-border bg-surface px-4 py-3 shadow-xs hide-scrollbar">
              <ol className="flex items-center gap-2 max-lg:min-w-max">
                {steps.map((label, i) => {
                  const done = i < at;
                  const current = i === at && !paused;
                  return (
                    <li key={label} className="flex flex-1 items-center gap-2 last:flex-none" aria-current={current ? "step" : undefined}>
                      <span className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11.5px] font-semibold",
                        done ? "border-success bg-success text-primary-foreground" : current ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-muted"
                      )}>
                        {done ? <CheckCircle className="h-3.5 w-3.5" aria-hidden /> : i + 1}
                      </span>
                      <span className={cn("whitespace-nowrap text-[13px]", done ? "text-success-text" : current ? "font-semibold text-accent-soft-text" : "text-muted")}>{label}</span>
                      {i < steps.length - 1 && <span aria-hidden className={cn("h-px min-w-3 flex-1", done ? "bg-success" : "bg-border")} />}
                    </li>
                  );
                })}
                {paused && <li><AppBadge variant={paused === "Rejected" ? "danger" : "warning"}>{paused}</AppBadge></li>}
              </ol>
            </nav>
          );
        })()}

        {/* Navigation Tabs - Accessible Active State per Theme */}
        <div
          role="tablist"
          aria-label="Requirement sections"
          className="mb-6 flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-sunken/50 p-1.5 shadow-2xs"
        >
          {[
            { id: 'details', label: 'Details', icon: FileText },
            { id: 'analysis', label: 'Business analysis', icon: Target },
            { id: 'approval', label: 'Approvals', icon: Shield },
            { id: 'tasks', label: 'Tasks', icon: Briefcase, count: linkedTasks.length },
            { id: 'audit', label: 'History', icon: Clock, count: auditLogs.length }
          ].map(tab => {
            const isActive = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "group relative inline-flex h-9.5 shrink-0 items-center gap-2 rounded-lg px-4 text-[13px] transition-all select-none",
                  isActive
                    ? "bg-accent-soft text-accent-soft-text font-semibold border border-primary/30 shadow-xs ring-1 ring-primary/20"
                    : "text-muted hover:text-foreground hover:bg-surface/70 border border-transparent font-medium"
                )}
              >
                <Icon className={cn("h-4 w-4 transition-colors", isActive ? "text-primary" : "text-muted group-hover:text-foreground")} aria-hidden />
                <span>{tab.label}</span>
                {isActive && (
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary" aria-label="Active section" />
                )}
                {tab.count !== undefined && tab.count > 0 && (
                  <span className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular transition-colors",
                    isActive ? "bg-accent-soft text-accent-soft-text" : "bg-elevated text-subtle"
                  )}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTab === 'details' && (
          <div className="flex flex-col space-y-6 pb-12 animate-in fade-in duration-300">
            {/* Record standard: the requirement in the intake form it was raised with. */}
            <IntakeRecordForm
              scopeCode={scopeCodeOf(requirement)}
              initialData={requirementToFormData(requirement)}
              version={requirement.updated_at}
              canEdit={isEditable}
              initialMode={searchParams.get('mode') === 'edit' ? 'edit' : 'view'}
              title="Requirement as raised"
              onSave={async (form) => {
                const { updateRequirementIntakeForm } = await import("@/lib/actions/requirements");
                const res: any = await updateRequirementIntakeForm(requirement.id, form);
                if (res?.error) throw new Error(res.error);
                toast.success(`${requirement.code || 'Requirement'} saved`);
                await loadData();
              }}
            />
            {(requirement.requirement_reason || requirement.requirement_details || requirement.objective || requirement.functional_scope || requirement.custom_fields?.business_reason || requirement.custom_fields?.requirement_details) && (
            <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4">
              <div className="bg-surface px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-accent-soft-text" />
                  <h3 className="text-[14px] font-semibold text-heading">Functional &amp; technical scope details</h3>
                </div>
                {canEditSections && (
                  <AppButton
                    variant="outline"
                    size="sm"
                    leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setActiveTab('analysis');
                      setEditingSection('scope');
                    }}
                  >
                    Edit section
                  </AppButton>
                )}
              </div>
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-accent" /> Issue description
                    </span>
                    <div className="theme-data-value text-foreground whitespace-pre-wrap leading-relaxed break-words">
                      {requirement.objective || requirement.custom_fields?.description || snap.description || '-'}
                    </div>
                  </div>

                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-accent" /> Requirement reason
                    </span>
                    <div className="theme-data-value text-foreground whitespace-pre-wrap leading-relaxed break-words">
                      {requirement.requirement_reason || requirement.custom_fields?.business_reason || requirement.custom_fields?.custom_fields?.business_reason || requirement.objective || '-'}
                    </div>
                  </div>

                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-accent" /> Requirement details
                    </span>
                    <div className="theme-data-value text-foreground whitespace-pre-wrap leading-relaxed break-words">
                      {requirement.requirement_details || requirement.custom_fields?.requirement_details || requirement.custom_fields?.requirement_description || requirement.custom_fields?.custom_fields?.requirement_description || requirement.functional_scope || '-'}
                    </div>
                  </div>
                </div>
              </div>
            </AppCard>
            )}

            {requirement.scope === 'INFRA' && snap.infraSpecifications && snap.infraSpecifications.length > 0 && (
            <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4 animate-in fade-in duration-150">
              <div className="bg-surface px-5 py-3.5 border-b border-border flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Server className="w-4 h-4 text-theme-btn-primary" />
                  <h3 className="text-[14px] font-semibold text-heading">Infrastructure specifications</h3>
                </div>
              </div>
              <div className="p-0">
                <AppTable>
                  <AppTableHeader>
                    <AppTableRow>
                      <AppTableHead className="w-[50%]">Item description</AppTableHead>
                      <AppTableHead className="text-right">Unit cost</AppTableHead>
                      <AppTableHead className="text-right">Quantity</AppTableHead>
                      <AppTableHead className="text-right">Total</AppTableHead>
                    </AppTableRow>
                  </AppTableHeader>
                  <AppTableBody>
                    {snap.infraSpecifications.map((spec: any, idx: number) => (
                      <AppTableRow key={idx}>
                        <AppTableCell className="font-medium text-foreground">{spec.item}</AppTableCell>
                        <AppTableCell className="text-right">₹{formatCount(spec.cost || 0)}</AppTableCell>
                        <AppTableCell className="text-right">{spec.qty || 1}</AppTableCell>
                        <AppTableCell className="text-right font-semibold text-accent-soft-text">
                          ₹{formatCount((spec.cost || 0) * (spec.qty || 1))}
                        </AppTableCell>
                      </AppTableRow>
                    ))}
                    <AppTableRow className="bg-elevated/30 border-t-2 border-border">
                      <AppTableCell colSpan={3} className="text-right font-bold text-muted">Total estimated cost</AppTableCell>
                      <AppTableCell className="text-right font-bold text-lg text-accent-soft-text">
                        ₹{formatCount(snap.infraSpecifications.reduce((sum: number, spec: any) => sum + ((spec.cost || 0) * (spec.qty || 1)), 0))}
                      </AppTableCell>
                    </AppTableRow>
                  </AppTableBody>
                </AppTable>
              </div>
            </AppCard>
            )}

            {(requirement.business_classification?.name || snap.business_classification || requirement.requirement_type?.name || requirement.business_criticality?.name || requirement.priority?.name || requirement.business_value?.name || requirement.custom_fields?.business_value || requirement.business_impact || requirement.custom_fields?.business_impact || requirement.dependency_notes || requirement.custom_fields?.dependency_notes || requirement.technical_scope || requirement.custom_fields?.technical_scope || snap.technical_scope) && (
            <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4">
              <div className="bg-surface px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Target className="w-4 h-4 text-accent-soft-text" />
                  <h3 className="text-[14px] font-semibold text-heading">Business classification</h3>
                </div>
                {canEditSections && (
                  <AppButton
                    variant="outline"
                    size="sm"
                    leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setActiveTab('analysis');
                      setEditingSection('classification');
                    }}
                  >
                    Edit section
                  </AppButton>
                )}
              </div>

              <div className="p-5 space-y-4">
                {((requirement.business_classification?.name || snap.business_classification || requirement.requirement_type?.name) ||
                  (requirement.business_criticality?.name || requirement.priority?.name) ||
                  (requirement.business_value?.name || masters.business_values?.find((b: any) => b.id === requirement.custom_fields?.business_value)?.name || requirement.custom_fields?.business_value) ||
                  (requirement.business_impact || requirement.custom_fields?.business_impact)) && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                  {(requirement.business_classification?.name || snap.business_classification || requirement.requirement_type?.name) && (
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-2 text-muted flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-accent" /> Business classification
                    </span>
                    <div>
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md theme-data-value bg-surface text-foreground border border-border/60">
                        {requirement.business_classification?.name || snap.business_classification || requirement.requirement_type?.name}
                      </span>
                    </div>
                  </div>
                  )}

                  {(requirement.business_criticality?.name || requirement.priority?.name) && (
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-2 text-muted flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-accent" /> Business criticality <span className="text-danger">*</span>
                    </span>
                    <div>
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md theme-data-value bg-surface text-foreground border border-border/60">
                        {requirement.business_criticality?.name || requirement.priority?.name}
                      </span>
                    </div>
                  </div>
                  )}

                  {(requirement.business_value?.name || masters.business_values?.find((b: any) => b.id === requirement.custom_fields?.business_value)?.name || requirement.custom_fields?.business_value) && (
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-accent" /> Business value
                    </span>
                    <span className="theme-data-value text-foreground break-all">
                      {requirement.business_value?.name || masters.business_values?.find((b: any) => b.id === requirement.custom_fields?.business_value)?.name || requirement.custom_fields?.business_value}
                    </span>
                  </div>
                  )}

                  {(requirement.business_impact || requirement.custom_fields?.business_impact) && (
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-accent" /> Business impact
                    </span>
                    <span className="theme-data-value text-foreground break-all">
                      {requirement.business_impact || requirement.custom_fields?.business_impact}
                    </span>
                  </div>
                  )}
                </div>
                )}

                {((requirement.dependency_notes || requirement.custom_fields?.dependency_notes) || (requirement.technical_scope || requirement.custom_fields?.technical_scope || snap.technical_scope)) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {(requirement.dependency_notes || requirement.custom_fields?.dependency_notes) && (
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-accent" /> Dependency notes <span className="text-danger">*</span>
                    </span>
                    <div className="theme-data-value text-foreground whitespace-pre-wrap leading-relaxed break-words">
                      {requirement.dependency_notes || requirement.custom_fields?.dependency_notes}
                    </div>
                  </div>
                  )}

                  {(requirement.technical_scope || requirement.custom_fields?.technical_scope || snap.technical_scope) && (
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                      <Server className="w-3.5 h-3.5 text-accent" /> Technical scope / architecture <span className="text-danger">*</span>
                    </span>
                    <div 
                      className="theme-data-value text-foreground leading-relaxed break-words quill-rendered-content"
                      dangerouslySetInnerHTML={{ __html: requirement.technical_scope || requirement.custom_fields?.technical_scope || snap.technical_scope }}
                    />
                  </div>
                  )}
                </div>
                )}
              </div>
            </AppCard>
            )}

            <AppCard className="overflow-hidden border border-border p-5 mb-4">
              <div className="text-xs font-semibold text-muted mb-3 flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-accent" /> Scope & system classification
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 shrink-0">
                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">
                    <Target className="w-3 h-3 text-theme-icon" /> Scope
                  </span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.scope || '-'}>{requirement.scope || '-'}</span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">
                    <Server className="w-3 h-3 text-theme-icon" /> {requirement.scope === 'INFRA' ? 'Affected Asset' : 'System'}
                  </span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.scope === 'INFRA' ? (assetName || snap.assetId || '-') : (requirement.software_system?.name || snap.system || '-')}>
                    {requirement.scope === 'INFRA' ? (assetName || snap.assetId || '-') : (requirement.software_system?.name || snap.system || '-')}
                  </span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">
                    <Briefcase className="w-3 h-3 text-theme-icon" /> Module
                  </span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.module?.name || snap.module || '-'}>{requirement.module?.name || snap.module || '-'}</span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">
                    <FileText className="w-3 h-3 text-theme-icon" /> Submodule
                  </span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.sub_module?.name || snap.submodule || '-'}>{requirement.sub_module?.name || snap.submodule || '-'}</span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">Category</span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.category?.name || snap.category || '-'}>{requirement.category?.name || snap.category || '-'}</span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">Sub category</span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.sub_category?.name || snap.subcategory || '-'}>{requirement.sub_category?.name || snap.subcategory || '-'}</span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">Requested by</span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.custom_fields?.requested_by_name || requirement.requester?.full_name || requirement.creator?.full_name || '-'}>
                    {requirement.custom_fields?.requested_by_name || requirement.requester?.full_name || requirement.creator?.full_name || '-'}
                  </span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">Requested department</span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.department?.name || '-'}>{requirement.department?.name || '-'}</span>
                </div>

                <div className="flex flex-col p-3 rounded-xl bg-surface border border-border">
                  <span className="text-[12.5px] font-medium tracking-normal mb-1 text-muted flex items-center gap-1">Created by</span>
                  <span className="theme-data-value text-foreground truncate" title={requirement.creator?.full_name || '-'}>{requirement.creator?.full_name || '-'}</span>
                </div>
              </div>
            </AppCard>

            <AppCard className="overflow-hidden border border-border p-5 mb-4">
              <div className="text-xs font-semibold text-muted mb-3 flex items-center gap-2">
                <Paperclip className="h-4 w-4 text-theme-icon" /> Associated files & attachments ({attachments.length})
              </div>
              <div className="mb-4">
                <EnterpriseUploader 
                  moduleType="requirement"
                  recordId={reqId as string}
                  onUploadComplete={() => {
                    loadData();
                    toast.success("Attachment uploaded successfully");
                  }}
                />
              </div>
            </AppCard>

            {(requirement.status?.status_name === 'UAT' || requirement.status?.code === 'REQ_UAT' || requirement.approval_status === 'Pending UAT') && (
              <section className="bg-warning-soft rounded-2xl p-6 border border-warning-border shadow-sm">
                <h3 className="text-[15px] font-semibold text-warning-text mb-2 flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5" />
                  User acceptance testing (UAT)
                </h3>
                <textarea 
                  className="w-full bg-surface border border-border rounded-xl p-3 text-sm text-foreground mb-4 focus:outline-none focus:border-primary min-h-[100px]"
                  placeholder="Enter UAT feedback or rejection reasons (Required for Failure)…"
                  value={uatComment}
                  onChange={e => setUatComment(e.target.value)}
                />
                <div className="flex gap-3">
                  <AppButton 
                    onClick={() => handleUAT('PASS')}
                    disabled={submittingUat}
                    isLoading={submittingUat}
                    variant="primary"
                    leftIcon={<CheckCircle className="w-4 h-4" />}
                  >
                    Approve & close requirement
                  </AppButton>
                  <AppButton 
                    onClick={() => { setSelectedReopenTaskIds([]); setShowUatFailDialog(true); }}
                    disabled={submittingUat}
                    isLoading={submittingUat}
                    variant="destructive"
                    leftIcon={<XCircle className="w-4 h-4" />}
                  >
                    Fail & reopen task
                  </AppButton>
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: Business Analysis */}
        {activeTab === 'analysis' && (() => {
          const isSectionEditable = (sec: string) =>
            canEditSections && (!hasApprovedStage || editingSection === sec || editingSection === 'ALL');
          const renderSectionControls = (sec: 'classification' | 'scope' | 'domain' | 'timelines' | 'approval', extraDisabled = false) => {
            if (!canEditSections || !hasApprovedStage || extraDisabled) return null;
            const open = editingSection === sec || editingSection === 'ALL';
            return (
              <div className="flex flex-wrap items-center gap-2">
                {open ? (
                  <>
                    <AppButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingSection(null);
                        loadData();
                      }}
                      disabled={savingSection === sec}
                    >
                      Cancel
                    </AppButton>
                    <AppButton
                      type="button"
                      variant="primary"
                      size="sm"
                      isLoading={savingSection === sec}
                      onClick={() => handleSaveSection(sec)}
                      leftIcon={<Save className="h-3.5 w-3.5" />}
                    >
                      Save section
                    </AppButton>
                  </>
                ) : (
                  <AppButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingSection(sec)}
                    leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                  >
                    Edit
                  </AppButton>
                )}
              </div>
            );
          };

          const editClassification = isSectionEditable('classification');
          const editScope = isSectionEditable('scope');
          const editDomain = isSectionEditable('domain');
          const editTimelines = isSectionEditable('timelines');
          const editApproval = isSectionEditable('approval') && (!approvalFlow || !approvalFlow.some((f: any) => f.status === 'Approved'));

          return (
          <div className="flex flex-col space-y-5 animate-in fade-in duration-300">
            {canEditSections && hasApprovedStage && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-2.5">
                <div className="text-xs text-muted">
                  Click <span className="font-semibold text-foreground">Edit</span> on any section to update it independently, or edit all sections at once.
                </div>
                <AppButton
                  type="button"
                  variant={editingSection === 'ALL' ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => setEditingSection(editingSection === 'ALL' ? null : 'ALL')}
                >
                  {editingSection === 'ALL' ? 'Done editing all' : 'Edit all sections'}
                </AppButton>
              </div>
            )}

            {(() => {
              const showDomain = editDomain || formData.requirement_domain === 'IT & Software System' || formData.requirement_domain === 'Infrastructure & Hardware';
              const baTabs = [
                { id: 'classification', label: 'Business classification' },
                { id: 'scope', label: 'Functional & technical scope' },
                ...(showDomain ? [{ id: 'domain', label: 'Domain scope' }] : []),
                { id: 'timelines', label: 'Timelines & resources' },
                { id: 'approval', label: 'Approval sequence' },
              ];
              return (
                <div role="tablist" aria-label="Business analysis sections" className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-1.5 shadow-xs">
                  {baTabs.map((t, i) => {
                    const on = baTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setBaTab(t.id)}
                        className={cn("inline-flex items-center gap-2 rounded-md px-3 py-2 text-[13px] transition-colors", on ? "bg-accent-soft font-semibold text-accent-soft-text" : "text-subtle hover:bg-surface-hover hover:text-foreground")}
                      >
                        <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular", on ? "bg-primary text-primary-foreground" : "bg-sunken text-subtle")}>{i + 1}</span>
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            {/* 1. CARD: Business Classification */}
            {baTab === 'classification' && (<>
            <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4">
              <div className="bg-surface px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Target className="w-4 h-4 text-accent-soft-text" />
                  <h3 className="text-[14px] font-semibold text-heading">Business classification</h3>
                  <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${editClassification ? 'bg-accent-soft text-accent-soft-text' : 'bg-sunken text-muted'}`}>
                    {editClassification ? 'Editing' : 'Saved'}
                  </span>
                </div>
                {renderSectionControls('classification')}
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-accent-soft-text" /> Requested department
                    </label>
                    {editClassification ? (
                      <select
                        aria-label="Requested department"
                        className="flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        value={formData.department_id || ""}
                        onChange={(e) => handleUpdateField('department_id', e.target.value)}
                      >
                        <option value="">Select requested department…</option>
                        {(masters.departments || []).map((d: any) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                    ) : (
                      <div className="p-2.5 rounded-lg border border-border bg-surface text-foreground text-sm font-medium">
                        {masters.departments?.find((d: any) => d.id === formData.department_id)?.name || requirement.department?.name || '—'}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-accent-soft-text" /> Requested by
                    </label>
                    {editClassification ? (
                      <>
                        <input
                          type="text"
                          list="req-ba-users"
                          aria-label="Requested by"
                          placeholder="Select or type requested by person…"
                          className="flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary"
                          value={
                            formData.requested_by_name ||
                            masters.users?.find((u: any) => u.id === formData.requester_id)?.full_name ||
                            ""
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            const trimmed = val.trim().toLowerCase();
                            const matched = (masters.users || []).find(
                              (u: any) => (u.full_name || u.name || "").trim().toLowerCase() === trimmed
                            );
                            setFormData((prev: any) => ({
                              ...prev,
                              requested_by_name: val,
                              requester_id: matched ? matched.id : "",
                            }));
                          }}
                        />
                        <datalist id="req-ba-users">
                          {(masters.users || []).map((u: any) => (
                            <option key={u.id} value={u.full_name || u.name || ''} />
                          ))}
                        </datalist>
                      </>
                    ) : (
                      <div className="p-2.5 rounded-lg border border-border bg-surface text-foreground text-sm font-medium">
                        {formData.requested_by_name || requirement.custom_fields?.requested_by_name || masters.users?.find((u: any) => u.id === formData.requester_id)?.full_name || requirement.requester?.full_name || '—'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><Briefcase className="w-3.5 h-3.5 text-accent-soft-text" /> Business classification <span className="text-danger">*</span></span>
                      {editClassification && (
                        <AppButton aria-label="Add" variant="ghost" type="button" onClick={() => { setMasterModalType('issue_type'); setShowAddMasterModal(true); }} className="text-accent-soft-text p-0.5 rounded-full hover:bg-accent-soft h-auto min-h-0 min-w-0">
                          <Plus className="w-3.5 h-3.5" />
                        </AppButton>
                      )}
                    </label>
                    {editClassification ? (
                      <select
                        className="flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                        value={formData.requirement_type_id || ""}
                        onChange={(e) => handleUpdateField('requirement_type_id', e.target.value)}
                      >
                        <option value="">Select classification…</option>
                        {masters.issue_types?.map((t: any) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    ) : (
                      <div className="p-2.5 rounded-lg border border-border bg-surface text-foreground text-sm font-medium">
                        {masters.issue_types?.find((t: any) => t.id === formData.requirement_type_id)?.name || requirement.business_classification?.name || requirement.requirement_type?.name || '—'}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 text-accent-soft-text" /> Business criticality <span className="text-danger">*</span></span>
                    </label>
                    {editClassification ? (
                      <select
                        className="flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                        value={formData.business_criticality_id || ""}
                        onChange={(e) => handleUpdateField('business_criticality_id', e.target.value)}
                      >
                        <option value="">Select criticality…</option>
                        {masters.priority_master?.map((p: any) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    ) : (
                      <div className="p-2.5 rounded-lg border border-border bg-surface text-foreground text-sm font-medium">
                        {masters.priority_master?.find((p: any) => p.id === formData.business_criticality_id)?.name || requirement.business_criticality?.name || requirement.priority?.name || '—'}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><Target className="w-3.5 h-3.5 text-accent-soft-text" /> Business value</span>
                      {editClassification && (
                        <AppButton aria-label="Add" variant="ghost" type="button" onClick={() => { setMasterModalType('business_value'); setShowAddMasterModal(true); }} className="text-accent-soft-text p-0.5 rounded-full hover:bg-accent-soft h-auto min-h-0 min-w-0">
                          <Plus className="w-3.5 h-3.5" />
                        </AppButton>
                      )}
                    </label>
                    {editClassification ? (
                      <select
                        className="flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                        value={formData.business_value_id || ""}
                        onChange={(e) => handleUpdateField('business_value_id', e.target.value)}
                      >
                        <option value="">Select value…</option>
                        {masters.business_values?.map((bv: any) => (
                          <option key={bv.id} value={bv.id}>{bv.name}</option>
                        ))}
                      </select>
                    ) : (
                      <div className="p-2.5 rounded-lg border border-border bg-surface text-foreground text-sm font-medium">
                        {masters.business_values?.find((b: any) => b.id === formData.business_value_id)?.name || requirement.business_value?.name || requirement.custom_fields?.business_value || '—'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><Target className="w-3.5 h-3.5 text-accent-soft-text" /> Business impact</span>
                    </label>
                    {editClassification ? (
                      <textarea
                        className="flex min-h-[80px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                        value={formData.business_impact}
                        onChange={(e) => handleUpdateField('business_impact', e.target.value)}
                        placeholder="Enter business impact details…"
                      />
                    ) : (
                      <div className="p-3 rounded-lg border border-border bg-surface text-foreground text-sm whitespace-pre-wrap">
                        {formData.business_impact || '—'}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 text-accent-soft-text" /> Dependency notes <span className="text-danger">*</span></span>
                    </label>
                    {editClassification ? (
                      <textarea
                        className="flex min-h-[80px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                        value={formData.dependency_notes}
                        onChange={(e) => handleUpdateField('dependency_notes', e.target.value)}
                        placeholder="Enter dependency notes…"
                      />
                    ) : (
                      <div className="p-3 rounded-lg border border-border bg-surface text-foreground text-sm whitespace-pre-wrap">
                        {formData.dependency_notes || '—'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </AppCard>
            </>)}

            {/* 2. CARD: Functional & Technical Scope */}
            {baTab === 'scope' && (<>
            <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4">
              <div className="bg-surface px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-accent-soft-text" />
                  <h3 className="text-[14px] font-semibold text-heading">Functional &amp; technical scope</h3>
                  <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${editScope ? 'bg-accent-soft text-accent-soft-text' : 'bg-sunken text-muted'}`}>
                    {editScope ? 'Editing' : 'Saved'}
                  </span>
                </div>
                {renderSectionControls('scope')}
              </div>
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><FileText className="w-3.5 h-3.5 text-accent-soft-text" /> Issue description</span>
                    </label>
                    {editScope ? (
                      <textarea
                        className="flex min-h-[90px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary"
                        value={formData.objective}
                        onChange={(e) => handleUpdateField('objective', e.target.value)}
                        placeholder="Enter issue or objective summary…"
                      />
                    ) : (
                      <div className="p-3.5 rounded-xl bg-surface border border-border h-full">
                        <div className="theme-data-value text-foreground whitespace-pre-wrap leading-relaxed break-words">
                          {formData.objective || requirement.custom_fields?.description || snap.description || '—'}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><FileText className="w-3.5 h-3.5 text-accent-soft-text" /> Requirement reason</span>
                    </label>
                    {editScope ? (
                      <textarea
                        className="flex min-h-[90px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary"
                        value={formData.requirement_reason}
                        onChange={(e) => handleUpdateField('requirement_reason', e.target.value)}
                        placeholder="Enter requirement reason…"
                      />
                    ) : (
                      <div className="p-3.5 rounded-xl bg-surface border border-border h-full">
                        <div className="theme-data-value text-foreground whitespace-pre-wrap leading-relaxed break-words">
                          {formData.requirement_reason || '—'}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                      <span className="flex items-center gap-1.5"><FileText className="w-3.5 h-3.5 text-accent-soft-text" /> Functional scope &amp; details</span>
                    </label>
                    {editScope ? (
                      <textarea
                        className="flex min-h-[90px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary"
                        value={formData.functional_scope || formData.requirement_details}
                        onChange={(e) => {
                          const v = e.target.value;
                          setFormData((prev: any) => ({ ...prev, functional_scope: v, requirement_details: v }));
                        }}
                        placeholder="Enter functional requirements and expected behaviour…"
                      />
                    ) : (
                      <div className="p-3.5 rounded-xl bg-surface border border-border h-full">
                        <div className="theme-data-value text-foreground whitespace-pre-wrap leading-relaxed break-words">
                          {formData.functional_scope || formData.requirement_details || '—'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col space-y-1.5 mt-4">
                  <label className="text-[12.5px] font-medium tracking-normal text-muted flex items-center justify-between">
                    <span className="flex items-center gap-1.5"><Server className="w-3.5 h-3.5 text-accent-soft-text" /> Technical scope / architecture details <span className="text-danger">*</span></span>
                  </label>
                  {editScope ? (
                    <LazyQuill
                      value={formData.technical_scope}
                      onChange={(v) => handleUpdateField('technical_scope', v)}
                      placeholder="Enter technical architecture, database/API design, and implementation notes…"
                    />
                  ) : (
                    <div className="p-3 rounded-lg border border-border bg-surface text-foreground text-sm prose dark:prose-invert max-w-none">
                      {formData.technical_scope ? <SafeHtml html={formData.technical_scope} /> : <span className="text-muted">Not specified</span>}
                    </div>
                  )}
                </div>
              </div>
            </AppCard>
            </>)}

            {/* 3. CARD: Domain Scope (IT & Software / Infrastructure) */}
            {baTab === 'domain' && (editDomain || formData.requirement_domain === 'IT & Software System' || formData.requirement_domain === 'Infrastructure & Hardware') && (
              <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4">
                <div className="bg-surface px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Server className="w-4 h-4 text-accent-soft-text" />
                    <h3 className="text-[14px] font-semibold text-heading">
                      {formData.requirement_domain === 'Infrastructure & Hardware' ? 'Infrastructure & hardware scope' : 'IT & software system scope'}
                    </h3>
                    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${editDomain ? 'bg-accent-soft text-accent-soft-text' : 'bg-sunken text-muted'}`}>
                      {editDomain ? 'Editing' : 'Saved'}
                    </span>
                  </div>
                  {renderSectionControls('domain')}
                </div>
                <div className="p-5 space-y-4">
                  {editDomain && (
                    <div className="max-w-sm">
                      <label className="mb-1 block text-[12.5px] font-medium text-muted">Requirement domain</label>
                      <select
                        className="flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        value={formData.requirement_domain || 'General Business'}
                        onChange={(e) => handleUpdateField('requirement_domain', e.target.value)}
                      >
                        <option value="General Business">General business</option>
                        <option value="IT & Software System">IT &amp; software system</option>
                        <option value="Infrastructure & Hardware">Infrastructure &amp; hardware</option>
                      </select>
                    </div>
                  )}

                  {formData.requirement_domain === 'Infrastructure & Hardware' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      <div className="flex flex-col space-y-1.5">
                        <label className="text-[12.5px] font-medium text-muted">Target environment</label>
                        {editDomain ? (
                          <AppInput value={formData.target_environment} onChange={(e) => handleUpdateField('target_environment', e.target.value)} placeholder="e.g. AWS, On-prem" />
                        ) : (
                          <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground">{formData.target_environment || '—'}</div>
                        )}
                      </div>
                      <div className="flex flex-col space-y-1.5">
                        <label className="text-[12.5px] font-medium text-muted">Hardware &amp; capacity needs</label>
                        {editDomain ? (
                          <AppInput value={formData.hardware_needs} onChange={(e) => handleUpdateField('hardware_needs', e.target.value)} placeholder="e.g. 2TB storage" />
                        ) : (
                          <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground">{formData.hardware_needs || '—'}</div>
                        )}
                      </div>
                      <div className="flex flex-col space-y-1.5">
                        <label className="text-[12.5px] font-medium text-muted">CAPEX amount (₹)</label>
                        {editDomain ? (
                          <AppInput type="number" value={formData.capex_amount} onChange={(e) => handleUpdateField('capex_amount', e.target.value)} placeholder="0" />
                        ) : (
                          <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground tabular">{formData.capex_amount ? `₹${formData.capex_amount}` : '—'}</div>
                        )}
                      </div>
                      <div className="flex flex-col space-y-1.5">
                        <label className="text-[12.5px] font-medium text-muted">OPEX amount (₹)</label>
                        {editDomain ? (
                          <AppInput type="number" value={formData.opex_amount} onChange={(e) => handleUpdateField('opex_amount', e.target.value)} placeholder="0" />
                        ) : (
                          <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground tabular">{formData.opex_amount ? `₹${formData.opex_amount}` : '—'}</div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        <div className="flex flex-col space-y-1.5">
                          <label className="text-[12.5px] font-medium text-muted">Target system / application</label>
                          {editDomain ? (
                            <AppInput value={formData.target_system} onChange={(e) => handleUpdateField('target_system', e.target.value)} placeholder="e.g. SFDC, ERP" />
                          ) : (
                            <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground">{formData.target_system || '—'}</div>
                          )}
                        </div>
                        <div className="flex flex-col space-y-1.5">
                          <label className="text-[12.5px] font-medium text-muted">Data privacy &amp; security</label>
                          {editDomain ? (
                            <AppInput value={formData.data_privacy} onChange={(e) => handleUpdateField('data_privacy', e.target.value)} placeholder="e.g. Handles PII" />
                          ) : (
                            <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground">{formData.data_privacy || '—'}</div>
                          )}
                        </div>
                        <div className="flex flex-col space-y-1.5">
                          <label className="text-[12.5px] font-medium text-muted">Software license cost (₹)</label>
                          {editDomain ? (
                            <AppInput type="number" value={formData.software_cost} onChange={(e) => handleUpdateField('software_cost', e.target.value)} placeholder="0" />
                          ) : (
                            <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground tabular">{formData.software_cost ? `₹${formData.software_cost}` : '—'}</div>
                          )}
                        </div>
                        <div className="flex flex-col space-y-1.5">
                          <label className="text-[12.5px] font-medium text-muted">Development cost (₹)</label>
                          {editDomain ? (
                            <AppInput type="number" value={formData.dev_cost} onChange={(e) => handleUpdateField('dev_cost', e.target.value)} placeholder="0" />
                          ) : (
                            <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground tabular">{formData.dev_cost ? `₹${formData.dev_cost}` : '—'}</div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col space-y-1.5">
                        <label className="text-[12.5px] font-medium text-muted">Integration dependencies</label>
                        {editDomain ? (
                          <textarea
                            className="flex min-h-[70px] w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            value={formData.integrations}
                            onChange={(e) => handleUpdateField('integrations', e.target.value)}
                            placeholder="List APIs or 3rd party systems…"
                          />
                        ) : (
                          <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground whitespace-pre-wrap">{formData.integrations || '—'}</div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col space-y-1.5">
                    <label className="text-[12.5px] font-medium text-muted">Budget impact</label>
                    {editDomain ? (
                      <AppInput value={formData.budget_impact} onChange={(e) => handleUpdateField('budget_impact', e.target.value)} placeholder="e.g. Approved OPEX or numeric value" />
                    ) : (
                      <div className="p-3 rounded-xl bg-surface border border-border text-sm text-foreground">{formData.budget_impact || '—'}</div>
                    )}
                  </div>
                </div>
              </AppCard>
            )}

            {/* 4. CARD: Timelines & Resources */}
            {baTab === 'timelines' && (<>
            <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4">
              <div className="bg-surface px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-accent-soft-text" />
                  <h3 className="text-[14px] font-semibold text-heading">Timelines &amp; resources</h3>
                  <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${editTimelines ? 'bg-accent-soft text-accent-soft-text' : 'bg-sunken text-muted'}`}>
                    {editTimelines ? 'Editing' : 'Saved'}
                  </span>
                </div>
                {renderSectionControls('timelines')}
              </div>

              <div className="p-5 space-y-4">
                {(() => {
                  const extInfo = extractDateExtension(requirement);
                  const isAlreadyExtended = Boolean(extInfo?.isExtended);
                  const hasSavedStartDate = Boolean(toISTDateString(requirement.start_date));
                  const hasSavedDueDate = Boolean(toISTDateString(requirement.due_date || requirement.expected_completion_date));
                  const displayStartDate = isAlreadyExtended
                    ? (extInfo?.originalStartDate || requirement.start_date)
                    : (formData.start_date || requirement.start_date);
                  const displayOrigEndDate = isAlreadyExtended
                    ? (extInfo?.originalEndDate || requirement.due_date || requirement.expected_completion_date)
                    : (formData.due_date || requirement.due_date || requirement.expected_completion_date);
                  const todayStr = todayIST();
                  const currentActiveDueStr = toISTDateString(requirement.due_date || requirement.expected_completion_date);
                  const minExtendedDue =
                    currentActiveDueStr && currentActiveDueStr >= todayStr
                      ? addDaysCalendar(currentActiveDueStr, 1)
                      : todayStr;
                  const origDueCompareStr = toISTDateString(displayOrigEndDate) || todayStr;
                  const previewDaysAdded = extendDueDateValue
                    ? Math.max(0, diffDaysCalendar(origDueCompareStr, extendDueDateValue))
                    : null;

                  return (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                        <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border justify-center min-h-[76px]">
                          <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-accent-soft-text" />
                            {isAlreadyExtended ? "Original start date" : "Start date"} <span className="text-danger">*</span>
                          </span>
                          {editTimelines && !isAlreadyExtended && !hasSavedStartDate ? (
                            <AppInput type="date" value={formData.start_date} onChange={(e) => handleDateChange('start_date', e.target.value)} className="w-full" />
                          ) : (
                            <span className="theme-data-value text-foreground truncate tabular">
                              {formatDate(displayStartDate, 'Not set')}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border justify-center min-h-[76px]">
                          <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                            <Calendar className="w-3.5 w-3.5 text-accent-soft-text" />
                            {isAlreadyExtended ? "Original due date" : "Due date"} <span className="text-danger">*</span>
                          </span>
                          {editTimelines && !isAlreadyExtended && !hasSavedDueDate ? (
                            <AppInput type="date" min={formData.start_date || undefined} value={formData.due_date} onChange={(e) => handleDateChange('due_date', e.target.value)} className="w-full" />
                          ) : (
                            <span className="theme-data-value text-foreground truncate tabular">
                              {formatDate(displayOrigEndDate, 'Not set')}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border justify-center min-h-[76px]">
                          <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                            <Hourglass className="w-3.5 h-3.5 text-accent-soft-text" /> Estimated effort (days) <span className="text-danger">*</span>
                          </span>
                          {editTimelines ? (
                            <AppInput type="number" min="1" value={formData.estimated_effort} onChange={handleEffortChange} className="w-full" placeholder="e.g. 5" />
                          ) : (
                            <span className="theme-data-value text-foreground truncate tabular">
                              {formData.estimated_effort ? `${formData.estimated_effort} days` : '—'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border justify-center min-h-[76px]">
                          <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                            <Briefcase className="w-3.5 h-3.5 text-accent-soft-text" /> Estimated cost (₹)
                          </span>
                          {editTimelines ? (
                            <AppInput type="number" placeholder="e.g. 50000" value={formData.estimated_cost} onChange={(e) => handleUpdateField('estimated_cost', e.target.value)} className="w-full" />
                          ) : (
                            <span className="theme-data-value text-foreground truncate tabular">
                              {formData.estimated_cost ? `₹${formData.estimated_cost}` : '—'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border justify-center min-h-[76px]">
                          <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-accent-soft-text" /> Estimated resources
                          </span>
                          {editTimelines ? (
                            <AppInput placeholder="e.g. 2 Developers" value={formData.estimated_resources} onChange={(e) => handleUpdateField('estimated_resources', e.target.value)} className="w-full" />
                          ) : (
                            <span className="theme-data-value text-foreground truncate">
                              {formData.estimated_resources || '—'}
                            </span>
                          )}
                        </div>
                      </div>

                      {isAlreadyExtended && extInfo && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-border bg-warning-soft/35 px-4 py-3 text-xs">
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                            <span className="font-semibold text-warning-text">Extended schedule</span>
                            <span className="text-muted">
                              Extended start date:{" "}
                              <strong className="font-medium text-foreground tabular-nums">
                                {extInfo.extendedStartDate ? formatDate(extInfo.extendedStartDate) : "—"}
                              </strong>
                            </span>
                            <span className="text-muted">
                              Extended due date:{" "}
                              <strong className="font-semibold text-warning-text tabular-nums">
                                {extInfo.extendedEndDate ? formatDate(extInfo.extendedEndDate) : "—"}
                              </strong>
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded border border-warning-border bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-text tabular-nums">
                              Extended by +{extInfo.extendedDays} {extInfo.extendedDays === 1 ? "day" : "days"}
                            </span>
                            {extInfo.lastExtendedByName && (
                              <span className="text-[11px] text-muted">By {extInfo.lastExtendedByName}</span>
                            )}
                          </div>
                        </div>
                      )}

                      {canEditSections && !isClosedOrTerminal && (
                        <div className="pt-1 space-y-3">
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[13px] font-medium text-foreground">
                            <input
                              type="checkbox"
                              checked={isExtendingDate}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setIsExtendingDate(checked);
                                if (checked) {
                                  setExtendDueDateValue(minExtendedDue);
                                } else {
                                  setExtendDueDateValue("");
                                  setExtendReason("");
                                }
                              }}
                              className="h-4 w-4 rounded border-border accent-primary shrink-0"
                            />
                            <span>Extend due date</span>
                          </label>

                          {isExtendingDate && (
                            <div className="rounded-xl border border-warning-border bg-warning-soft/35 p-4 space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="flex flex-col justify-center rounded-lg border border-border bg-surface px-3 py-2">
                                  <span className="text-[11.5px] font-medium text-muted">New extended start date</span>
                                  <span className="mt-1 text-[13px] font-medium text-foreground tabular-nums">
                                    {formatDate(todayStr)} <span className="text-[11px] text-muted">(Today)</span>
                                  </span>
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-[11.5px] font-medium text-subtle">
                                    Extended due date <span className="text-danger-text">*</span>
                                  </label>
                                  <AppInput
                                    type="date"
                                    min={minExtendedDue}
                                    value={extendDueDateValue}
                                    onChange={(e) => setExtendDueDateValue(e.target.value)}
                                    className="w-full tabular-nums"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-[11.5px] font-medium text-subtle">
                                    Reason (optional)
                                  </label>
                                  <AppInput
                                    type="text"
                                    value={extendReason}
                                    onChange={(e) => setExtendReason(e.target.value)}
                                    placeholder="Reason for extending due date…"
                                    className="w-full"
                                  />
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <div className="space-y-0.5">
                                  <span className="block text-[12px] font-medium text-warning-text tabular-nums">
                                    {previewDaysAdded !== null
                                      ? `Will extend by +${previewDaysAdded} ${previewDaysAdded === 1 ? "day" : "days"} vs original (${displayOrigEndDate ? formatDate(displayOrigEndDate) : "today"})`
                                      : "Select the new extended due date"}
                                  </span>
                                  <ExtensionRoutingHint
                                    currentDueStr={currentActiveDueStr}
                                    extendDueDateValue={extendDueDateValue}
                                    todayStr={todayStr}
                                    policy={extGov?.policy}
                                    reportingLevel={extGov?.reportingLevel}
                                    tlUser={extGov?.tlUser}
                                    headUser={extGov?.headUser}
                                    execUser={extGov?.execUser}
                                    wsOwnerUser={extGov?.wsOwnerUser}
                                    currentUid={extGov?.currentUid || currentUserId || ""}
                                    canBypassPolicy={Boolean(extGov?.canBypassPolicy)}
                                  />
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <AppButton
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={extendingSubmitting}
                                    onClick={() => {
                                      setIsExtendingDate(false);
                                      setExtendDueDateValue("");
                                      setExtendReason("");
                                    }}
                                  >
                                    Cancel
                                  </AppButton>
                                  <AppButton
                                    type="button"
                                    size="sm"
                                    variant="primary"
                                    disabled={!extendDueDateValue || extendingSubmitting}
                                    onClick={async () => {
                                      setExtendingSubmitting(true);
                                      try {
                                        const { extendRequirementDueDate, fetchRequirementAuditLogs } = await import("@/lib/actions/requirements");
                                        const res = await extendRequirementDueDate({
                                          reqId: requirement.id,
                                          extendedEndDate: extendDueDateValue,
                                          reason: extendReason,
                                        });
                                        if (res?.error) {
                                          toast.error(res.error);
                                          return;
                                        }
                                        setIsExtendingDate(false);
                                        setExtendDueDateValue("");
                                        setExtendReason("");
                                        if (res?.pendingApproval) {
                                          toast.info(`Extension request sent for ${res.tier === "MANAGER" ? "Manager" : "TL"} approval (${res.approverName || "Approver"}).`);
                                          await loadData({ silent: true });
                                          return;
                                        }
                                        if (res?.requirement) {
                                          setRequirement((prev: any) => ({ ...prev, ...res.requirement }));
                                          const newDueStr = toISTDateString(res.requirement.due_date || res.requirement.extended_end_date) || "";
                                          setFormData((prev: any) => ({
                                            ...prev,
                                            due_date: newDueStr,
                                            expected_completion_date: newDueStr,
                                          }));
                                        }
                                        const updatedLogs = await fetchRequirementAuditLogs(requirement.id);
                                        if (Array.isArray(updatedLogs)) setAuditLogs(updatedLogs);
                                        toast.success("Due date extended");
                                        await loadData({ silent: true });
                                        router.refresh();
                                      } catch (err: any) {
                                        toast.error(sanitizeErrorMessage(err) || "Failed to extend due date");
                                      } finally {
                                        setExtendingSubmitting(false);
                                      }
                                    }}
                                  >
                                    {extendingSubmitting ? "Saving…" : "Extend date"}
                                  </AppButton>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </AppCard>
            </>)}

            {/* 5. CARD: Impacted Departments & Define Approval Sequence */}
            {baTab === 'approval' && (<>
            <AppCard className="overflow-hidden border border-border bg-surface p-0 mb-4">
              <div className="bg-surface px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Shield className="w-4 h-4 text-accent-soft-text" />
                  <h3 className="text-[14px] font-semibold text-heading">Impacted departments &amp; approval sequence</h3>
                  <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${editApproval ? 'bg-accent-soft text-accent-soft-text' : 'bg-sunken text-muted'}`}>
                    {editApproval ? 'Editing' : 'Configured'}
                  </span>
                </div>
                {renderSectionControls('approval', Boolean(approvalFlow && approvalFlow.some((f: any) => f.status === 'Approved')))}
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted">
                      Primary impacted department
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="px-3 py-1 rounded-full text-xs font-semibold bg-accent-soft text-accent-soft-text">
                        {masters.departments?.find((d: any) => d.id === formData.department_id)?.name || requirement.department?.name || snap.department || '—'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col p-3.5 rounded-xl bg-surface border border-border">
                    <span className="text-[12.5px] font-medium tracking-normal mb-1.5 text-muted">
                      Configured approval sequence
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {approvalFlow && approvalFlow.length > 0 ? (
                        approvalFlow.map((flow: any, idx: number) => (
                          <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-surface border border-border text-foreground">
                            <span className="w-4 h-4 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold flex items-center justify-center">{idx + 1}</span>
                            {flow.approver?.full_name || flow.user?.full_name || `Approver ${idx + 1}`} · {flow.department?.name || '—'}
                          </span>
                        ))
                      ) : (formData.impacted_departments?.length > 0 && Object.values(formData.department_approvers).some((arr: any) => arr.length > 0)) ? (
                        formData.impacted_departments.flatMap((deptId: string) => {
                          const dept = masters.departments?.find((d: any) => d.id === deptId);
                          const approvers = formData.department_approvers[deptId] || [];
                          return approvers.map((userId: string) => {
                            const user = masters.users?.find((u: any) => u.id === userId);
                            return { approver: user, department: dept };
                          });
                        }).map((flow: any, idx: number) => (
                          <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-surface border border-border text-foreground">
                            <span className="w-4 h-4 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold flex items-center justify-center">{idx + 1}</span>
                            {flow.approver?.full_name || `Approver ${idx + 1}`} · {flow.department?.name || '—'}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-muted">No approvers selected yet. Click Edit to configure departments and approvers.</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Define Approval Sequence Selector Matrix */}
                {editApproval && (
                <div className="p-4 rounded-xl bg-surface border border-border space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-accent-soft-text" /> Select impacted departments &amp; approver order <span className="text-danger">*</span>
                    </span>
                    <span className="text-[11px] text-muted">Click departments, then select approvers in approval order.</span>
                  </div>

                  {/* 1. Impacted Department Buttons */}
                  <div className="flex flex-wrap gap-2">
                    {(masters.departments || []).map((d: any) => {
                      const isSelected = formData.impacted_departments.includes(d.id);
                      return (
                        <AppButton
                          type="button"
                          variant={isSelected ? "primary" : "outline"}
                          size="sm"
                          key={d.id}
                          onClick={() => handleDepartmentToggle(d.id)}
                          className="h-8 rounded-lg text-xs"
                        >
                          <span>{d.name}</span>
                        </AppButton>
                      );
                    })}
                  </div>

                  {/* 2. Interactive Approval Sequence Builder per Selected Department */}
                  {formData.impacted_departments.length > 0 && (
                    <div className="mt-4 space-y-4 pt-3 border-t border-border">
                      <label className="block text-[12.5px] font-medium text-muted">
                        Configure department approval sequence <span className="text-danger">*</span>
                      </label>
                      {formData.impacted_departments.map((deptId: string) => {
                        const dept = masters.departments?.find((d: any) => d.id === deptId);
                        const deptName = dept?.name || '—';
                        const deptUsers = (masters.users || []).filter((u: any) => u.department_id === deptId || u.department === deptName);
                        const selectedApprovers = formData.department_approvers[deptId] || [];

                        return (
                          <div key={deptId} className="p-4 rounded-xl border border-border bg-elevated/40 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-foreground">
                                {deptName} approvers
                              </span>
                              <span className="text-[11.5px] text-muted">Select users in order (1st, 2nd…)</span>
                            </div>

                            <div className="flex flex-wrap gap-2 pt-1">
                              {deptUsers.length === 0 ? (
                                <div className="text-xs text-muted p-2 border border-border rounded-lg w-full text-center">
                                  No users assigned to the {deptName} department.
                                </div>
                              ) : (
                                deptUsers.map((u: any) => {
                                  const isUserSelected = selectedApprovers.includes(u.id);
                                  const orderIndex = selectedApprovers.indexOf(u.id) + 1;

                                  return (
                                    <AppButton
                                      type="button"
                                      variant={isUserSelected ? "primary" : "outline"}
                                      size="sm"
                                      key={u.id}
                                      onClick={() => {
                                        setFormData((prev: any) => {
                                          const current = prev.department_approvers[deptId] || [];
                                          if (current.includes(u.id)) {
                                            return { 
                                              ...prev, 
                                              department_approvers: { 
                                                ...prev.department_approvers, 
                                                [deptId]: current.filter((id: string) => id !== u.id) 
                                              } 
                                            };
                                          } else {
                                            return { 
                                              ...prev, 
                                              department_approvers: { 
                                                ...prev.department_approvers, 
                                                [deptId]: [...current, u.id] 
                                              } 
                                            };
                                          }
                                        });
                                      }}
                                      className="h-8 rounded-lg text-xs gap-1.5"
                                    >
                                      {isUserSelected && (
                                        <span className="bg-surface/25 w-4 h-4 rounded-full inline-flex items-center justify-center text-[11px] font-semibold">
                                          {orderIndex}
                                        </span>
                                      )}
                                      <span>{u.full_name || u.name || 'User'} {u.designation?.name ? `(${u.designation.name})` : ''}</span>
                                    </AppButton>
                                  );
                                })
                              )}
                            </div>

                            {selectedApprovers.length > 0 && (
                              <div className="mt-2 p-2.5 rounded-lg bg-surface border border-border">
                                <div className="text-[12px] font-semibold text-foreground mb-1">
                                  {deptName} sequence
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
                                  {selectedApprovers.map((id: string, index: number) => {
                                    const user = (masters.users || []).find((u: any) => u.id === id);
                                    const roleLabel = `Level ${index + 1}`;
                                    return (
                                      <div key={id} className="flex items-center gap-1.5">
                                        <span className="text-accent-soft-text font-semibold">{roleLabel}:</span>
                                        <span className="bg-elevated px-2 py-0.5 rounded border border-border">{user?.full_name || user?.name || 'User'}</span>
                                        {index < selectedApprovers.length - 1 && <span className="text-muted">→</span>}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 3. Sign-Off Approver Selection (Optional) */}
                  <div className="mt-4 pt-4 border-t border-border">
                    <label className="block text-[12.5px] font-medium text-muted mb-2">
                      Designated sign-off approver (optional)
                    </label>
                    <select 
                      className="flex h-10 w-full md:w-1/2 rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                      value={formData.signoff_approver_id}
                      onChange={(e) => handleUpdateField('signoff_approver_id', e.target.value)}
                    >
                      <option value="">None (auto-approve after final level)</option>
                      {(masters.users || []).map((u: any) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name || u.name || 'User'} {u.designation?.name ? `(${u.designation.name})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                </div>
                )}

                {/* Custom Department & User Name Sequence (Print Sign-Off) */}
                {(() => {
                  const customSeq: Array<{ department_id: string; department_name: string; user_id?: string; user_name: string }> =
                    Array.isArray(formData.custom_approval_sequence) ? formData.custom_approval_sequence : [];
                  const editCustomSeq =
                    canEditSections && (!hasApprovedStage || editingSection === 'custom_sequence' || editingSection === 'ALL');

                  const updateCustomSeq = (next: typeof customSeq) =>
                    setFormData((prev: any) => ({ ...prev, custom_approval_sequence: next }));

                  return (
                    <div className="p-4 rounded-xl bg-surface border border-border space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-accent-soft-text" /> Custom department &amp; user sequence (print sign-off)
                          </span>
                          <p className="text-[11.5px] text-muted mt-0.5">
                            Appended after the impacted departments sequence on the printed Change Order table.
                          </p>
                        </div>
                        {canEditSections && hasApprovedStage && (
                          <div className="flex items-center gap-2">
                            {editCustomSeq ? (
                              <>
                                <AppButton
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setEditingSection(null);
                                    loadData({ silent: true });
                                  }}
                                  disabled={savingSection === 'custom_sequence'}
                                >
                                  Cancel
                                </AppButton>
                                <AppButton
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  isLoading={savingSection === 'custom_sequence'}
                                  onClick={() => handleSaveSection('custom_sequence')}
                                  leftIcon={<Save className="h-3.5 w-3.5" />}
                                >
                                  Save sequence
                                </AppButton>
                              </>
                            ) : (
                              <AppButton
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setEditingSection('custom_sequence')}
                                leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                              >
                                Edit
                              </AppButton>
                            )}
                          </div>
                        )}
                      </div>

                      <datalist id="req-custom-seq-users">
                        {(masters.users || []).map((u: any) => (
                          <option key={u.id} value={u.full_name || u.name || ''} />
                        ))}
                      </datalist>

                      {customSeq.length === 0 ? (
                        <div className="text-xs text-muted py-2">
                          No custom department/user rows added.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {customSeq.map((row, idx) => (
                            <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-2.5 rounded-lg bg-elevated/40 border border-border">
                              <div className="md:col-span-1 text-xs font-semibold text-accent-soft-text tabular">
                                #{idx + 1}
                              </div>
                              <div className="md:col-span-5">
                                {editCustomSeq ? (
                                  <select
                                    aria-label={`Custom sequence ${idx + 1} department`}
                                    value={row.department_id || ""}
                                    onChange={(e) => {
                                      const deptId = e.target.value;
                                      const dept = (masters.departments || []).find((d: any) => d.id === deptId);
                                      const next = [...customSeq];
                                      next[idx] = {
                                        ...row,
                                        department_id: deptId,
                                        department_name: dept?.name || "",
                                      };
                                      updateCustomSeq(next);
                                    }}
                                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground"
                                  >
                                    <option value="">Select department</option>
                                    {(masters.departments || []).map((d: any) => (
                                      <option key={d.id} value={d.id}>{d.name}</option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-xs font-medium text-foreground">{row.department_name || '—'}</span>
                                )}
                              </div>
                              <div className="md:col-span-4">
                                {editCustomSeq ? (
                                  <input
                                    type="text"
                                    list="req-custom-seq-users"
                                    aria-label={`Custom sequence ${idx + 1} user name`}
                                    placeholder="Select or enter user name"
                                    value={row.user_name || ""}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const matched = (masters.users || []).find(
                                        (u: any) => (u.full_name || u.name || "").toLowerCase() === val.trim().toLowerCase()
                                      );
                                      const next = [...customSeq];
                                      next[idx] = {
                                        ...row,
                                        user_id: matched?.id || undefined,
                                        user_name: val,
                                      };
                                      updateCustomSeq(next);
                                    }}
                                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted"
                                  />
                                ) : (
                                  <span className="text-xs text-foreground">{row.user_name || '—'}</span>
                                )}
                              </div>
                              {editCustomSeq && (
                                <div className="md:col-span-2 flex items-center justify-end gap-1">
                                  <AppButton
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Move row up"
                                    disabled={idx === 0}
                                    onClick={() => {
                                      const next = [...customSeq];
                                      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                      updateCustomSeq(next);
                                    }}
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </AppButton>
                                  <AppButton
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Move row down"
                                    disabled={idx === customSeq.length - 1}
                                    onClick={() => {
                                      const next = [...customSeq];
                                      [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                      updateCustomSeq(next);
                                    }}
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </AppButton>
                                  <AppButton
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Remove row"
                                    onClick={() => updateCustomSeq(customSeq.filter((_, i) => i !== idx))}
                                    className="text-danger-text hover:bg-danger-soft"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </AppButton>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {editCustomSeq && (
                        <div>
                          <AppButton
                            type="button"
                            variant="outline"
                            size="sm"
                            leftIcon={<Plus className="h-3.5 w-3.5" />}
                            onClick={() =>
                              updateCustomSeq([
                                ...customSeq,
                                { department_id: "", department_name: "", user_id: undefined, user_name: "" },
                              ])
                            }
                          >
                            Add department &amp; user
                          </AppButton>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </AppCard>
            </>)}

          </div>
          );
        })()}



        <div className={`rounded-lg mb-10 ${['approval', 'tasks', 'audit'].includes(activeTab) ? 'bg-surface border border-border p-3 shadow-sm' : ''}`}>
          {activeTab === 'approval' && (
            <div className="space-y-6 animate-in fade-in duration-300">
              {approvalFlow.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 opacity-50 mt-4 border border-border rounded-lg">
                  <Shield className="h-8 w-8 mb-2 text-theme-icon" />
                  <p className="text-xs text-muted">No approval workflow has been initiated yet.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <h3 className="text-[15px] font-semibold text-heading">Approval levels</h3>
                    <p className="text-[12.5px] text-muted">
                      {approvalFlow.filter((f: any) => f.status === 'Approved' || f.status === 'Bypassed').length} of {approvalFlow.length} done. Bypassed means another approver completed that level.
                    </p>
                  </div>
                  <AppTableContainer>
                    <AppTable>
                      <AppTableHeader>
                        <AppTableRow>
                          <AppTableHead>Level</AppTableHead>
                          <AppTableHead>Department</AppTableHead>
                          <AppTableHead>Approver</AppTableHead>
                          <AppTableHead>Status</AppTableHead>
                          <AppTableHead>Remarks</AppTableHead>
                          <AppTableHead>Actioned on</AppTableHead>
                        </AppTableRow>
                      </AppTableHeader>
                      <AppTableBody>
                        {[...approvalFlow]
                          .sort((a: any, b: any) => (Number(a.level) || 0) - (Number(b.level) || 0))
                          .map((flow: any) => {
                            const st = String(flow.status || '');
                            const variant = st === 'Approved' ? 'success' : st === 'Rejected' ? 'danger' : st === 'Pending' || st === 'On Hold' ? 'warning' : 'neutral';
                            return (
                              <AppTableRow key={flow.id}>
                                <AppTableCell className="tabular">{flow.level}</AppTableCell>
                                <AppTableCell>{flow.department?.name || '-'}</AppTableCell>
                                <AppTableCell>{flow.approver?.full_name || '-'}</AppTableCell>
                                <AppTableCell><AppBadge variant={variant as any}>{st || '-'}</AppBadge></AppTableCell>
                                <AppTableCell className="max-w-[22rem] text-[13px] text-subtle">
                                  {flow.remarks ? <SafeHtml html={flow.remarks} /> : <span className="text-muted">—</span>}
                                </AppTableCell>
                                <AppTableCell className="whitespace-nowrap">{flow.actioned_at ? formatDateTime(flow.actioned_at) : <span className="text-muted">—</span>}</AppTableCell>
                              </AppTableRow>
                            );
                          })}
                      </AppTableBody>
                    </AppTable>
                  </AppTableContainer>
                </div>
              )}
            

          </div>
        )}

        {activeTab === 'tasks' && (() => {
          const closedCount = linkedTasks.filter((lt: any) => {
            const st = lt.task?.status?.name || lt.task?.status?.status_name;
            return Boolean(lt.task?.status?.is_closed) || st === 'Resolved' || st === 'Closed';
          }).length;
          const pct = linkedTasks.length > 0 ? Math.round((closedCount / linkedTasks.length) * 100) : 0;
          const canAssignHere = !isViewMode && (requirement.approval_status === 'Approved' || requirement.approval_status === 'In Progress' || requirement.approval_status === 'Pending UAT') && (isSuperAdmin || hasPermission('TASKS_CREATE') || requirement.creator_id === currentUserId || requirement.current_assignee_id === currentUserId);
          return (
            <div className="space-y-4 animate-in fade-in duration-300 pt-2 pb-10">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold text-heading">Implementation tasks</h2>
                  <p className="text-[12.5px] text-muted">Tasks can be added while the requirement is approved or in UAT.</p>
                </div>
                <div className="flex items-center gap-3">
                  {canAssignHere && (
                    <AppButton variant="primary" size="sm" leftIcon={<FilePlus className="h-4 w-4" />} onClick={() => setShowWorkspaceSelector(true)}>
                      Assign task
                    </AppButton>
                  )}
                </div>
              </div>
              
              {linkedTasks.length > 0 && (
                <div className="space-y-2 border-b border-border pb-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12px] text-muted">Completion</span>
                    <span className="text-[14px] font-semibold text-foreground tabular">{pct}% · {closedCount} of {linkedTasks.length} tasks closed</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Tasks closed">
                    <div className="h-full rounded-full bg-success transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}
              {linkedTasks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 mt-2 rounded-lg border border-border bg-elevated/30">
                  <Server className="h-7 w-7 mb-2 text-muted" />
                  <p className="text-sm font-medium text-foreground">No linked tasks yet</p>
                  <p className="text-xs text-muted mt-0.5">
                    {canAssignHere ? "Assign a task to start execution and track progress here." : "Implementation tasks appear here once approved and assigned."}
                  </p>
                </div>
              ) : (
                <AppTableContainer>
                  <AppTable>
                    <AppTableHeader>
                      <AppTableRow>
                        <AppTableHead>Task</AppTableHead>
                        <AppTableHead>Assignee</AppTableHead>
                        <AppTableHead>Status</AppTableHead>
                        <AppTableHead>Due date</AppTableHead>
                        <AppTableHead>Linked on</AppTableHead>
                      </AppTableRow>
                    </AppTableHeader>
                    <AppTableBody>
                      {linkedTasks.map((link: any) => (
                        <AppTableRow key={link.task_id} className="hover:bg-surface-hover transition-colors cursor-pointer" onClick={() => router.push(`/tasks/${link.task_id}`)}>
                          <AppTableCell className="font-medium text-foreground">
                            {link.task?.task_code && (
                              <span className="font-mono text-xs text-muted mr-2">{link.task.task_code}</span>
                            )}
                            {link.task?.subject || 'Untitled Task'}
                          </AppTableCell>
                          <AppTableCell className="text-subtle">
                            {link.task?.assigned_to_user?.full_name || 'Unassigned'}
                          </AppTableCell>
                          <AppTableCell>
                            <StatusBadge status={link.task?.status?.name || 'New'} size="sm" />
                          </AppTableCell>
                          <AppTableCell className="text-subtle tabular">
                            {link.task?.end_date ? formatDate(link.task.end_date) : '—'}
                          </AppTableCell>
                          <AppTableCell className="text-muted text-xs tabular">
                            {formatDate(link.linked_at)}
                          </AppTableCell>
                        </AppTableRow>
                      ))}
                    </AppTableBody>
                  </AppTable>
                </AppTableContainer>
              )}
            </div>
          );
        })()}

          {activeTab === 'audit' && (
            <div className="space-y-4 animate-in fade-in duration-300 pt-2 pb-10">
              <div className="flex items-center gap-2 mb-4 pb-2 border-b border-border">
                <Clock className="h-5 w-5 text-theme-icon" />
                <h2 className="text-sm font-bold text-foreground">Audit trail & lifecycle history</h2>
              </div>
              
              {auditLogs.length === 0 ? (
                <div className="p-8 text-center text-muted text-sm bg-surface rounded-lg border border-border">
                  No activity recorded yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {auditLogs.map((log: any) => (
                    <AppCard key={log.id} className="p-3 flex flex-col gap-1 shadow-sm">
                      <div className="flex justify-between items-start">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-theme-icon">
                            <Clock className="w-3 h-3" />
                          </div>
                          <span className="font-bold text-sm text-foreground">{log.event_type.replace(/_/g, ' ')}</span>
                        </div>
                        <span className="text-xs text-muted">{formatDateTime(log.performed_at)}</span>
                      </div>
                      <div className="ml-8 text-xs text-subtle">
                        Performed by <span className="font-semibold text-foreground">{log.user?.full_name || 'System'}</span>
                      </div>
                      {log.event_type === 'DATE_EXTENDED' && log.new_value ? (
                        <div className="ml-8 mt-2 p-3 bg-warning-soft/35 rounded-md text-xs border border-warning-border space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-foreground">
                            <span>
                              Due date changed from{' '}
                              <span className="font-medium line-through text-muted">
                                {formatDate(log.old_value?.previous_due_date || log.old_value?.original_end_date)}
                              </span>{' '}
                              to{' '}
                              <span className="font-semibold text-warning-text">
                                {formatDate(log.new_value?.extended_end_date)}
                              </span>
                            </span>
                            {Number(log.new_value?.extended_days || 0) > 0 && (
                              <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning-text tabular-nums">
                                +{log.new_value.extended_days}d vs original ({formatDate(log.old_value?.original_end_date)})
                              </span>
                            )}
                          </div>
                          {log.new_value?.remark && (
                            <p className="italic text-subtle">&ldquo;{String(log.new_value.remark)}&rdquo;</p>
                          )}
                        </div>
                      ) : log.new_value && (
                        <div className="ml-8 mt-2 p-3 bg-surface rounded-md text-xs text-subtle border border-border font-mono">
                          {typeof log.new_value === 'string' ? (
                            <span className="whitespace-pre-wrap">{log.new_value}</span>
                          ) : (
                            <ul className="space-y-1">
                              {Object.entries(log.new_value)
                                .filter(([key]) => !['task_id', 'workspace_id', 'sub_workspace_id', 'override'].includes(key.toLowerCase()))
                                .map(([key, value]) => (
                                <li key={key} className="flex gap-2">
                                  <span className="text-muted font-bold min-w-[100px] truncate">{key.replace(/_/g, ' ').toUpperCase()}:</span>
                                  <span className="flex-1 text-foreground whitespace-pre-wrap">{String(value)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </AppCard>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <Dialog open={showAddMasterModal} onOpenChange={setShowAddMasterModal}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden border-border bg-surface shadow-lg">
          <DialogHeader className="px-6 py-4 border-b border-border bg-surface">
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <FilePlus className="h-5 w-5 text-theme-icon" />
              Add {masterModalType === 'issue_type' ? 'Requirement Type' : 'Business Value'}
            </DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div>
              <label className="block theme-data-value text-muted mb-1">Name <span className="text-danger">*</span></label>
              <AppInput
                autoFocus
                placeholder="Enter name…"
                value={newMasterName}
                onChange={(e) => setNewMasterName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAddMasterSubmit(); }}
              />
            </div>
          </div>
          <DialogFooter className="px-6 py-4 border-t border-border bg-surface">
            <AppButton variant="outline" onClick={() => setShowAddMasterModal(false)}>Cancel</AppButton>
            <AppButton 
              variant="primary" 
              disabled={!newMasterName.trim() || isAddingMaster} 
              isLoading={isAddingMaster}
              onClick={handleAddMasterSubmit}
            >
              Add
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </div> {/* End flex-1 scrollable area */}

      {/* GLOBAL STATIC FOOTERS */}
      <div className="shrink-0 bg-background/95 border-t border-border shadow-sm z-30 empty:hidden px-6 md:px-8 max-sm:px-0 max-sm:pb-[env(safe-area-inset-bottom)] max-sm:shadow-[0_-6px_24px_rgba(16,24,40,0.10)] max-sm:[&>div]:flex-wrap max-sm:[&>div]:gap-2 max-sm:[&>div]:p-3 max-sm:[&>div>button]:flex-1 max-sm:[&>div>button:last-child]:basis-full max-sm:[&>div>button:last-child]:h-12">
        {activeTab === 'analysis' && (
          <div className="p-4 flex flex-wrap items-center justify-end gap-3">
            {((!isViewMode && (isEditable || canManageRequirements || isSuperAdmin || canReopen)) || showApprovalControls) && (
              <>
                {showApprovalControls ? (
                  <>
                    <span className="text-sm font-semibold text-warning-text mr-auto flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4" />
                      {requirement.approval_status === 'Pending SignOff'
                        ? 'Pending your sign-off'
                        : isPendingForOther
                        ? 'Override approval as Super Admin'
                        : 'Pending your approval'}
                    </span>
                    <AppButton variant="secondary" onClick={() => submitApproval('Hold')} isLoading={savingApproval} leftIcon={<PauseCircle className="h-4 w-4"/>}>Hold</AppButton>
                    <AppButton variant="destructive" onClick={() => submitApproval('Reject')} isLoading={savingApproval} leftIcon={<XCircle className="h-4 w-4"/>}>Reject</AppButton>
                    {requirement.approval_status === 'Pending SignOff' ? (
                      <AppButton variant="primary" onClick={() => submitApproval('SignOff')} isLoading={savingApproval} leftIcon={<CheckCircle className="h-4 w-4"/>}>Sign off</AppButton>
                    ) : (
                      <AppButton variant="primary" onClick={() => submitApproval('Approve')} isLoading={savingApproval} leftIcon={<CheckCircle className="h-4 w-4"/>}>Approve</AppButton>
                    )}
                  </>
                ) : isEditable && !hasApprovedStage && requirement.approval_status !== 'Closed' ? (
                    <>
                      <AppButton
                        type="button"
                        variant="outline"
                        isLoading={saving}
                        onClick={() => handleAction('SAVE')}
                        leftIcon={<Save className="w-4 h-4" />}
                      >
                        Save as draft
                      </AppButton>
                      
                      {requirement.approval_status !== 'On Hold' && (
                        <AppButton
                          type="button"
                          variant="secondary"
                          isLoading={saving}
                          onClick={() => handleAction('HOLD')}
                          leftIcon={<PauseCircle className="w-4 h-4" />}
                        >
                          Hold
                        </AppButton>
                      )}

                      <AppButton
                        type="button"
                        variant="destructive"
                        isLoading={saving}
                        onClick={() => handleAction('CANCEL')}
                        leftIcon={<XCircle className="w-4 h-4" />}
                      >
                        Reject
                      </AppButton>

                      <AppButton
                        type="button"
                        variant="primary"
                        isLoading={saving}
                        onClick={() => handleAction('ACCEPT')}
                        leftIcon={<CheckCircle className="w-4 h-4" />}
                      >
                        Save for approval
                      </AppButton>
                    </>
                  ) : canReopen ? (
                    <AppButton
                      type="button"
                      variant="primary"
                      isLoading={reopening}
                      onClick={handleReopen}
                      leftIcon={<RotateCcw className="w-4 h-4" />}
                    >
                      Reopen as draft
                    </AppButton>
                  ) : null}
              </>
            )}
          </div>
        )}
        
        {activeTab === 'approval' && (
          <div className="p-4 flex flex-wrap items-center justify-end gap-3">
            {showApprovalControls && (
              <>
                <span className="text-sm font-semibold text-warning-text mr-auto flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  {requirement.approval_status === 'Pending SignOff'
                    ? 'Pending your sign-off'
                    : isPendingForOther
                    ? 'Override approval as Super Admin'
                    : 'Pending your approval'}
                </span>
                <AppButton variant="secondary" onClick={() => submitApproval('Hold')} isLoading={savingApproval} leftIcon={<PauseCircle className="h-4 w-4"/>}>Hold</AppButton>
                <AppButton variant="destructive" onClick={() => submitApproval('Reject')} isLoading={savingApproval} leftIcon={<XCircle className="h-4 w-4"/>}>Reject</AppButton>
                {requirement.approval_status === 'Pending SignOff' ? (
                  <AppButton variant="primary" onClick={() => submitApproval('SignOff')} isLoading={savingApproval} leftIcon={<CheckCircle className="h-4 w-4"/>}>Sign off</AppButton>
                ) : (
                  <AppButton variant="primary" onClick={() => submitApproval('Approve')} isLoading={savingApproval} leftIcon={<CheckCircle className="h-4 w-4"/>}>Approve</AppButton>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <RequirementPrintModal
        isOpen={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        requirement={requirement}
      />

      <ConfirmDialog
        open={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Delete requirement"
        description="Are you sure you want to permanently delete this requirement? This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
      />

    </PageContainer>
  );
}

export default function RequirementAnalyzePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <React.Suspense fallback={<div className="flex h-[calc(100vh-100px)] items-center justify-center"><ChandakLoader size="lg" title="Loading requirement…" /></div>}>
      <RequirementAnalyzePageContent params={params} />
    </React.Suspense>
  );
}
